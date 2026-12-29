from __future__ import annotations

import json
import os
import time
from typing import Literal, Optional

from dotenv import load_dotenv
import httpx

from app.config import ENV_FILE, Settings, get_settings
from app.parser.base import BaseMemoParser
from app.parser.rule_parser import RuleMemoParser
from app.schemas.release import CanonicalRelease, RiskGates, TargetMarket


# 일시적 장애로 보고 재시도할 HTTP 상태코드
_RETRYABLE_STATUS = {429, 500, 502, 503, 504, 529}
# 기본 모델 및 장애 시 폴백 순서 (설정 모델 → 아래 순서, 중복 제외)
_GEMINI_DEFAULT_MODEL = "gemini-helium"
_GEMINI_FALLBACK_MODELS = ["gemini-flash-lite-latest", "gemini-flash-latest"]
_ANTHROPIC_DEFAULT_MODEL = "claude-haiku-5-5"
_ANTHROPIC_FALLBACK_MODEL = "claude-haiku-4-5-20251001"
_ANTHROPIC_API_URL = "https://api.anthropic.com/v1/messages"
_ANTHROPIC_API_VERSION = "2023-06-01"
_OPENAI_DEFAULT_MODEL = "gpt-6-luna"
_LLM_DEADLINE_SEC = 45.0
_LLM_REQUEST_TIMEOUT_SEC = 28.0


def llm_enabled() -> bool:
    """Auto-enable LLM when a provider API key is configured, unless explicitly disabled or under pytest."""
    val = os.environ.get("KKIRI_ENABLE_LLM")
    if val is None and ENV_FILE.exists() and not os.environ.get("PYTEST_CURRENT_TEST"):
        load_dotenv(ENV_FILE, override=False)
        val = os.environ.get("KKIRI_ENABLE_LLM")
    if val is not None and val.strip() != "":
        return val.strip().lower() in ("1", "true", "yes", "on")
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return False
    s = get_settings()
    return (
        (s.llm_provider == "gemini" and bool(s.gemini_api_key or s.anthropic_api_key))
        or (s.llm_provider == "anthropic" and bool(s.anthropic_api_key))
        or (s.llm_provider == "openai" and bool(s.openai_api_key))
    )


def should_escalate_to_llm(raw_text: str, rule_release: CanonicalRelease) -> bool:
    """Return True when rule-based parsing left low completeness and LLM precision boost helps."""
    stripped = (raw_text or "").strip()
    if len(stripped) < 15 or len(raw_text) > 12_000:
        return False

    has_album_title = bool(rule_release.album.title_kr.value or rule_release.album.title_en.value)
    has_artists = bool(rule_release.album.primary_artists.value)
    if not has_album_title or not has_artists:
        return True

    tracks = rule_release.tracks or []
    if len(tracks) == 0 and len(stripped) >= 30:
        return True

    if tracks:
        missing_credit_tracks = sum(
            1
            for tr in tracks
            if not (tr.lyricist.value or tr.composer.value or tr.producer.value)
        )
        if missing_credit_tracks * 2 > len(tracks):
            return True

    unmapped = rule_release.unmapped_spans or []
    if len(unmapped) >= 3 or sum(len(u.text or "") for u in unmapped) >= 60:
        return True

    return False


def extract_gemini_text(data: dict) -> str:
    """Gemini 응답 parts 중 thought 블록을 건너뛰고 실제 텍스트를 추출한다."""
    parts = data["candidates"][0]["content"]["parts"]
    for part in parts:
        if not part.get("thought") and isinstance(part.get("text"), str):
            return part["text"]
    return parts[0]["text"]


def build_gemini_generation_config(model: str) -> dict[str, object]:
    """모델에 맞는 JSON generationConfig 생성 (Gemini 4 / Helium 계열은 thinkingLevel=LOW 적용)."""
    config: dict[str, object] = {
        "temperature": 0,
        "responseMimeType": "application/json",
    }
    if model.startswith(("gemini-4-", "gemini-helium")):
        config["thinkingConfig"] = {"thinkingLevel": "LOW"}
    return config


def _strip_json_code_fence(text: str) -> str:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.split("\n", 1)[1] if "\n" in cleaned else cleaned[3:]
        if cleaned.rstrip().endswith("```"):
            cleaned = cleaned.rstrip()[:-3]
    return cleaned.strip()


def extract_anthropic_text(data: dict) -> str:
    """Anthropic Messages API 응답 content 배열에서 text 블록을 합치고 코드펜스를 정리한다."""
    chunks = [
        block["text"]
        for block in (data.get("content") or [])
        if isinstance(block, dict) and block.get("type") == "text" and isinstance(block.get("text"), str)
    ]
    return _strip_json_code_fence("".join(chunks))


def _anthropic_model_candidates(model: str = "") -> list[str]:
    primary = (model or "").strip() or _ANTHROPIC_DEFAULT_MODEL
    candidates: list[str] = []
    for m in (primary, _ANTHROPIC_DEFAULT_MODEL, _ANTHROPIC_FALLBACK_MODEL):
        if m and m not in candidates:
            candidates.append(m)
    return candidates


def call_anthropic_json_sync(
    api_key: str,
    *,
    system_prompt: str,
    user_prompt: str,
    model: str = "",
    max_tokens: int = 2048,
    timeout_sec: float = 20.0,
) -> tuple[str, str]:
    """Call Anthropic Messages API synchronously (omitting deprecated `temperature` for Haiku 5.5)."""
    headers = {
        "x-api-key": api_key,
        "anthropic-version": _ANTHROPIC_API_VERSION,
        "content-type": "application/json",
    }
    models = _anthropic_model_candidates(model)
    last_exc: Optional[Exception] = None
    with httpx.Client(timeout=timeout_sec) as client:
        for m in models:
            payload: dict[str, object] = {
                "model": m,
                "max_tokens": max_tokens,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
            }
            try:
                resp = client.post(_ANTHROPIC_API_URL, json=payload, headers=headers)
                if resp.status_code in (401, 403):
                    resp.raise_for_status()
                if resp.status_code in (400, 404, 429, 500, 502, 503, 504, 529) and m != models[-1]:
                    last_exc = httpx.HTTPStatusError(
                        f"HTTP {resp.status_code}", request=resp.request, response=resp
                    )
                    continue
                resp.raise_for_status()
                return extract_anthropic_text(resp.json()), m
            except httpx.HTTPStatusError as exc:
                last_exc = exc
                if exc.response.status_code in (401, 403):
                    raise
                if exc.response.status_code in (400, 404, 429, 500, 502, 503, 504, 529) and m != models[-1]:
                    continue
                raise
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                if m == models[-1]:
                    raise
    raise last_exc or RuntimeError("anthropic: no response")


async def call_anthropic_json_async(
    api_key: str,
    *,
    system_prompt: str,
    user_prompt: str,
    model: str = "",
    max_tokens: int = 1200,
    timeout_sec: float = 16.0,
) -> tuple[str, str]:
    """Call Anthropic Messages API asynchronously (omitting deprecated `temperature` for Haiku 5.5)."""
    headers = {
        "x-api-key": api_key,
        "anthropic-version": _ANTHROPIC_API_VERSION,
        "content-type": "application/json",
    }
    models = _anthropic_model_candidates(model)
    last_exc: Optional[Exception] = None
    async with httpx.AsyncClient(timeout=timeout_sec) as client:
        for m in models:
            payload: dict[str, object] = {
                "model": m,
                "max_tokens": max_tokens,
                "system": system_prompt,
                "messages": [{"role": "user", "content": user_prompt}],
            }
            try:
                resp = await client.post(_ANTHROPIC_API_URL, json=payload, headers=headers)
                if resp.status_code in (401, 403):
                    resp.raise_for_status()
                if resp.status_code in (400, 404, 429, 500, 502, 503, 504, 529) and m != models[-1]:
                    last_exc = httpx.HTTPStatusError(
                        f"HTTP {resp.status_code}", request=resp.request, response=resp
                    )
                    continue
                resp.raise_for_status()
                return extract_anthropic_text(resp.json()), m
            except httpx.HTTPStatusError as exc:
                last_exc = exc
                if exc.response.status_code in (401, 403):
                    raise
                if exc.response.status_code in (400, 404, 429, 500, 502, 503, 504, 529) and m != models[-1]:
                    continue
                raise
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                if m == models[-1]:
                    raise
    raise last_exc or RuntimeError("anthropic: no response")


def describe_llm_error(exc: Exception) -> str:
    """사용자에게 보여줄 짧은 한국어 실패 사유 (키·본문은 포함하지 않음)."""
    if isinstance(exc, httpx.HTTPStatusError):
        code = exc.response.status_code
        if code in (503, 529):
            return f"AI 서버 과부하({code})"
        if code == 429:
            return "AI 호출 한도 초과(429)"
        if code in (401, 403):
            return f"API 키 오류 또는 권한 없음({code})"
        if code == 404:
            return "사용 가능한 AI 모델 없음(404)"
        return f"AI 서버 오류({code})"
    if isinstance(exc, (httpx.TimeoutException,)):
        return "AI 응답 지연(시간 초과)"
    if isinstance(exc, httpx.HTTPError):
        return "AI 서버 연결 실패"
    if isinstance(exc, (json.JSONDecodeError, ValueError, KeyError, IndexError)):
        return "AI 응답 형식 오류"
    return "AI 분석 실패"


class LLMMemoParser(BaseMemoParser):
    """Structured-output LLM parser with retry, model fallback, deterministic fallback and span verification."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()
        self.fallback = RuleMemoParser()
        self.last_provider_used: Literal["rule", "openai", "gemini", "anthropic"] = "rule"
        self.llm_attempted: bool = False
        self.last_error: Optional[str] = None
        self.last_model_used: Optional[str] = None

    @staticmethod
    def _is_empty_release(release: CanonicalRelease) -> bool:
        return not release.tracks and not (release.album.title_kr.value or release.album.title_en.value)

    def _resolve_openai_model(self) -> str:
        if self.settings.openai_model:
            return self.settings.openai_model
        if (
            self.settings.llm_provider == "openai"
            and self.settings.llm_model
            and not self.settings.llm_model.startswith("gemini-")
        ):
            return self.settings.llm_model
        return _OPENAI_DEFAULT_MODEL

    def _resolve_anthropic_model(self) -> str:
        configured = getattr(self.settings, "anthropic_model", "") or ""
        if configured:
            return configured
        if (
            self.settings.llm_provider == "anthropic"
            and self.settings.llm_model
            and self.settings.llm_model.startswith("claude-")
        ):
            return self.settings.llm_model
        return _ANTHROPIC_DEFAULT_MODEL

    def parse(
        self,
        raw_text: str,
        lyrics_files: Optional[dict[str, str]] = None,
        target_market: TargetMarket = "BOTH",
        risk_gates: Optional[RiskGates] = None,
        force_rule: bool = False,
        hybrid: bool = False,
    ) -> CanonicalRelease:
        self.llm_attempted = False
        self.last_error = None
        self.last_model_used = None
        if not raw_text or not raw_text.strip():
            self.last_provider_used = "rule"
            return self.fallback.parse(raw_text, lyrics_files, target_market, risk_gates)
        provider = self.settings.llm_provider
        # Zero-LLM lock: the local RuleMemoParser is used unless KKIRI_ENABLE_LLM=1 is set explicitly.
        if force_rule or provider == "none" or not llm_enabled():
            self.last_provider_used = "rule"
            return self.fallback.parse(raw_text, lyrics_files, target_market, risk_gates)

        cached_rule_release: Optional[CanonicalRelease] = None
        if hybrid:
            cached_rule_release = self.fallback.parse(
                raw_text, lyrics_files, target_market, risk_gates
            )
            if not should_escalate_to_llm(raw_text, cached_rule_release):
                self.last_provider_used = "rule"
                return cached_rule_release

        if provider == "openai" and self.settings.openai_api_key:
            self.llm_attempted = True
            try:
                release = self._call_openai(raw_text, target_market, risk_gates)
                self._post_verify(release, raw_text, lyrics_files)
                if self._is_empty_release(release):
                    self.last_error = "AI가 앨범·곡 정보를 찾지 못함"
                else:
                    self.last_provider_used = "openai"
                    self.last_model_used = self.last_model_used or self._resolve_openai_model()
                    return release
            except Exception as exc:  # noqa: BLE001
                self.last_error = describe_llm_error(exc)

        elif provider == "anthropic":
            anthropic_key = getattr(self.settings, "anthropic_api_key", "")
            if anthropic_key:
                self.llm_attempted = True
                try:
                    release = self._call_anthropic(raw_text, target_market, risk_gates)
                    self._post_verify(release, raw_text, lyrics_files)
                    if self._is_empty_release(release):
                        self.last_error = "AI가 앨범·곡 정보를 찾지 못함"
                    else:
                        self.last_provider_used = "anthropic"
                        self.last_model_used = self.last_model_used or self._resolve_anthropic_model()
                        return release
                except Exception as exc:  # noqa: BLE001
                    self.last_error = describe_llm_error(exc)
            else:
                self.last_error = "API 키가 설정되지 않았습니다"

        elif provider == "gemini":
            gemini_handled = False
            gemini_failed = False
            if self.settings.gemini_api_key:
                self.llm_attempted = True
                gemini_handled = True
                try:
                    release = self._call_gemini(raw_text, target_market, risk_gates)
                    self._post_verify(release, raw_text, lyrics_files)
                    if self._is_empty_release(release):
                        self.last_error = "AI가 앨범·곡 정보를 찾지 못함"
                    else:
                        self.last_provider_used = "gemini"
                        return release
                except Exception as exc:  # noqa: BLE001
                    gemini_failed = True
                    self.last_error = describe_llm_error(exc)

            anthropic_key = getattr(self.settings, "anthropic_api_key", "")
            if (gemini_failed or not gemini_handled) and anthropic_key:
                self.llm_attempted = True
                try:
                    release = self._call_anthropic(raw_text, target_market, risk_gates)
                    self._post_verify(release, raw_text, lyrics_files)
                    if self._is_empty_release(release):
                        if not self.last_error:
                            self.last_error = "AI가 앨범·곡 정보를 찾지 못함"
                    else:
                        self.last_provider_used = "anthropic"
                        self.last_error = None
                        self.last_model_used = self.last_model_used or self._resolve_anthropic_model()
                        return release
                except Exception as exc:  # noqa: BLE001
                    self.last_error = describe_llm_error(exc)
            elif not gemini_handled:
                self.last_error = "API 키가 설정되지 않았습니다"

        elif provider == "openai":
            self.last_error = "API 키가 설정되지 않았습니다"

        self.last_provider_used = "rule"
        if cached_rule_release is not None:
            return cached_rule_release
        return self.fallback.parse(raw_text, lyrics_files, target_market, risk_gates)

    def _build_prompt(self, raw_text: str, target_market: TargetMarket) -> str:
        return (
            "Extract Korean/English music release metadata from the unstructured memo into JSON "
            "matching this exact top-level structure:\n"
            "{\n"
            '  "album": {\n'
            '    "title_kr": {"value": str|null, "source_quote": str|null, "mode": "EXPLICIT"|"INFERRED"|"MISSING", "confidence": float},\n'
            '    "title_en": {"value": str|null, "source_quote": str|null, "mode": ..., "confidence": ...},\n'
            '    "primary_artists": {"value": [str], "source_quote": str|null, "mode": ..., "confidence": ...},\n'
            '    "primary_artists_en": {"value": [str], "source_quote": str|null, "mode": ..., "confidence": ...},\n'
            '    "album_type": {"value": "싱글"|"미니"|"정규"|null, ...},\n'
            '    "release_date": {"value": "YYYY-MM-DD"|str|null, ...},\n'
            '    "release_time": {"value": "12:00"|"18:00"|"00:00"|null, ...},\n'
            '    "label_name": {"value": str|null, ...},\n'
            '    "genre_primary": {"value": str|null, ...},\n'
            '    "description": {"value": str|null, ...},\n'
            '    "cover_designer": {"value": str|null, ...}\n'
            "  },\n"
            '  "tracks": [\n'
            "    {\n"
            '      "disc_no": 1, "track_no": int, "is_title_track": bool,\n'
            '      "title_kr": {"value": str|null, "source_quote": str|null, "mode": ..., "confidence": ...},\n'
            '      "title_en": {"value": str|null, ...},\n'
            '      "primary_artists": {"value": [str], ...},\n'
            '      "featured_artists": {"value": [str], ...},\n'
            '      "lyricist": {"value": [str], ...},\n'
            '      "composer": {"value": [str], ...},\n'
            '      "arranger": {"value": [str], ...},\n'
            '      "producer": {"value": [str], ...},\n'
            '      "mixer": {"value": [str], ...},\n'
            '      "masterer": {"value": [str], ...},\n'
            '      "explicit": "NOT_EXPLICIT"|"EXPLICIT"|"CLEAN",\n'
            '      "is_instrumental": bool\n'
            "    }\n"
            "  ]\n"
            "}\n"
            "Rules:\n"
            "- Copy `source_quote` verbatim as an exact substring of INPUT MEMO.\n"
            "- If writer is written as '나'/'본인', resolve to artist name with mode='INFERRED' and confidence=0.65.\n"
            "- If track title contains (feat. X) or (피처링 X), put X in featured_artists.\n"
            "- For credits like 'Prod by X' without a separate composer line, fill producer=X, composer=X (mode='INFERRED'), and arranger=X (mode='INFERRED').\n"
            "- If artist is written as '한글명 (English Name)' (e.g. '푸른여름 (Blue Summer)'), put '한글명' in album.primary_artists and 'English Name' in album.primary_artists_en — NEVER put the English artist name into album.title_en.\n"
            "- Hybrid English naming rule: For `album.title_en` and each `tracks[i].title_en`, if an explicit English title is given in the memo, keep it verbatim. If NOT given and `title_kr` is Korean, provide a natural, idiomatic English translation (mode='INFERRED', confidence=0.8) instead of mechanical romanization (e.g., '밤산책' -> 'Night Walk', '비 오는 날의 창가' -> 'Window on a Rainy Day', '도시의 온기' -> 'Warmth of the City').\n"
            "- For person names (`album.primary_artists_en` and credit names), do NOT translate names into English words — only use explicit English stage names if given, otherwise leave `primary_artists_en` empty so standard Korean romanization is applied.\n"
            f"Target market: {target_market}.\n\nINPUT MEMO:\n{raw_text}"
        )

    def _call_openai(
        self,
        raw_text: str,
        target_market: TargetMarket,
        risk_gates: Optional[RiskGates],
    ) -> CanonicalRelease:
        model = self._resolve_openai_model()
        schema = CanonicalRelease.model_json_schema()
        payload: dict[str, object] = {
            "model": model,
            "messages": [
                {"role": "system", "content": "You are a precision music release metadata extractor."},
                {"role": "user", "content": self._build_prompt(raw_text, target_market)},
            ],
            "response_format": {
                "type": "json_schema",
                "json_schema": {
                    "name": "canonical_release",
                    "schema": schema,
                },
            },
        }
        if not model.startswith(("gpt-5", "gpt-6", "o1", "o3", "o4")):
            payload["temperature"] = 0
        headers = {"Authorization": f"Bearer {self.settings.openai_api_key}"}
        with httpx.Client(timeout=30.0) as client:
            resp = client.post("https://api.openai.com/v1/chat/completions", json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
        content = data["choices"][0]["message"]["content"]
        release = CanonicalRelease.model_validate_json(content)
        self.last_model_used = model
        if risk_gates:
            release.risk_gates = risk_gates
        release.raw_memo = raw_text
        return release

    def _call_anthropic(
        self,
        raw_text: str,
        target_market: TargetMarket,
        risk_gates: Optional[RiskGates],
    ) -> CanonicalRelease:
        anthropic_key = getattr(self.settings, "anthropic_api_key", "")
        text, used_model = call_anthropic_json_sync(
            anthropic_key,
            system_prompt=(
                "You are a precision music release metadata extractor. "
                "Return ONLY a single valid JSON object matching the requested schema with no markdown code fences or commentary."
            ),
            user_prompt=self._build_prompt(raw_text, target_market),
            model=self._resolve_anthropic_model(),
            max_tokens=4096,
            timeout_sec=25.0,
        )
        release = CanonicalRelease.model_validate(json.loads(text))
        self.last_model_used = used_model
        if risk_gates:
            release.risk_gates = risk_gates
        release.raw_memo = raw_text
        return release

    def _call_gemini(
        self,
        raw_text: str,
        target_market: TargetMarket,
        risk_gates: Optional[RiskGates],
    ) -> CanonicalRelease:
        configured = self.settings.llm_model or _GEMINI_DEFAULT_MODEL
        # .env 설정 모델(기본 gemini-helium, thinkingLevel=LOW)을 1순위로 호출하고,
        # 장애·빈 결과일 때만 Flash-Lite / Flash 폴백으로 넘어간다.
        models: list[str] = []
        for m in [configured, *_GEMINI_FALLBACK_MODELS]:
            if m and m not in models:
                models.append(m)
        headers = {"x-goog-api-key": self.settings.gemini_api_key}
        prompt_text = self._build_prompt(raw_text, target_market)
        deadline = time.monotonic() + _LLM_DEADLINE_SEC
        last_exc: Optional[Exception] = None
        empty_seen = False
        with httpx.Client(timeout=_LLM_REQUEST_TIMEOUT_SEC) as client:
            for model in models:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                payload = {
                    "contents": [{"parts": [{"text": prompt_text}]}],
                    "generationConfig": build_gemini_generation_config(model),
                }
                for attempt in range(2):  # 모델당 최대 2회(재시도 1회)
                    if time.monotonic() > deadline:
                        break
                    try:
                        resp = client.post(url, json=payload, headers=headers)
                        resp.raise_for_status()
                        text = extract_gemini_text(resp.json())
                        release = CanonicalRelease.model_validate(json.loads(text))
                    except httpx.HTTPStatusError as exc:
                        last_exc = exc
                        code = exc.response.status_code
                        if code in (401, 403):
                            raise  # 키/권한 문제는 다른 모델로도 해결되지 않음
                        if code in _RETRYABLE_STATUS and attempt == 0:
                            time.sleep(1.5)
                            continue
                        break  # 404 등: 다음 모델로
                    except httpx.TimeoutException as exc:
                        last_exc = exc
                        break
                    except httpx.HTTPError as exc:
                        last_exc = exc
                        if attempt == 0:
                            time.sleep(1.5)
                            continue
                        break
                    except (json.JSONDecodeError, ValueError, KeyError, IndexError) as exc:
                        last_exc = exc  # 응답 형식 오류 → 다음 모델로
                        break
                    if self._is_empty_release(release):
                        empty_seen = True  # 빈 결과는 성공으로 보지 않고 다음 모델에게 물어봄
                        break
                    self.last_model_used = model
                    if risk_gates:
                        release.risk_gates = risk_gates
                    release.raw_memo = raw_text
                    return release
                if time.monotonic() > deadline:
                    break
        if empty_seen and last_exc is None:
            return CanonicalRelease(raw_memo=raw_text)  # 모든 모델이 "찾지 못함"
        raise last_exc or RuntimeError("gemini: no response")

    @staticmethod
    def _post_verify(
        release: CanonicalRelease,
        raw_text: str,
        lyrics_files: Optional[dict[str, str]],
    ) -> None:
        """Verify char_start..char_end offsets against raw_text so provenance is always exact."""
        def verify_field(f: object) -> None:
            quote = getattr(f, "source_quote", None)
            if not quote:
                return
            cs = getattr(f, "char_start", None)
            ce = getattr(f, "char_end", None)
            if cs is not None and ce is not None and raw_text[cs:ce] == quote:
                return
            idx = raw_text.find(quote)
            if idx != -1:
                setattr(f, "char_start", idx)
                setattr(f, "char_end", idx + len(quote))
            else:
                setattr(f, "char_start", None)
                setattr(f, "char_end", None)

        for field_name in type(release.album).model_fields:
            val = getattr(release.album, field_name)
            if hasattr(val, "source_quote"):
                verify_field(val)

        for tr in release.tracks:
            for field_name in type(tr).model_fields:
                val = getattr(tr, field_name)
                if hasattr(val, "source_quote"):
                    verify_field(val)

        if lyrics_files and release.tracks:
            RuleMemoParser._attach_lyrics_files(release.tracks, lyrics_files)
