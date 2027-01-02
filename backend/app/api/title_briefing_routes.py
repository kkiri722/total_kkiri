"""Zero-Retention AI A&R comparative briefing endpoint for Title Picker (`타이틀 선정`)."""

from __future__ import annotations

import json
from typing import Any, Literal

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.config import get_settings
from app.core.security import (
    HUB_CIRCUIT_BREAKER,
    LLM_RATE_LIMITER,
    extract_bearer_token,
    get_client_ip,
    verify_supabase_access_token,
)
from app.parser.llm_adapter import (
    build_gemini_generation_config,
    call_anthropic_json_async,
    extract_gemini_text,
)
from app.support_bot.llm_client import support_llm_enabled

title_briefing_router = APIRouter(prefix="/api/hub/title", tags=["hub-title"])

_BRIEFING_PRIMARY_MODEL = "gemini-flash-lite-latest"
_BRIEFING_FALLBACK_MODEL = "gemini-flash-latest"
_BRIEFING_TIMEOUT_SEC = 10.0
_ESTIMATED_BRIEFING_USD = 0.0004
_RETRYABLE_STATUS = {429, 500, 502, 503, 504}


class TitleCandidateSummary(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    genre: str = Field(default="POP", max_length=32)
    title_score: float = Field(ge=0.0, le=100.0)
    release_score: float = Field(ge=0.0, le=100.0)
    hook_score: float = Field(ge=0.0, le=100.0)
    chart_trend_fit: float = Field(ge=0.0, le=100.0)
    bpm: int = Field(default=120, ge=30, le=300)
    loudness: float = Field(default=-10.0, ge=-60.0, le=6.0)
    is_rough_demo: bool = False
    top_fix: str = Field(default="", max_length=140)


class TitleBriefingRequest(BaseModel):
    lang: Literal["ko", "en"] = "ko"
    strategy: Literal["balanced", "viral", "sound"] = "balanced"
    candidates: list[TitleCandidateSummary] = Field(min_length=2, max_length=10)


class TitleBriefingResponse(BaseModel):
    status: Literal["ok"] = "ok"
    source: Literal["llm", "rule"]
    strategy: Literal["balanced", "viral", "sound"]
    headline: str
    why_winner: str
    runner_up_role: str
    pre_release_fix: str


def _clamp_line(text: Any, fallback: str, max_len: int = 220) -> str:
    cleaned = " ".join(str(text or "").strip().split())
    if not cleaned:
        return fallback
    return cleaned[:max_len]


def build_fallback_title_briefing(req: TitleBriefingRequest) -> TitleBriefingResponse:
    """Deterministic A&R briefing used when LLM is disabled, unavailable, or halted."""
    ranked = sorted(req.candidates, key=lambda c: c.title_score, reverse=True)
    w = ranked[0]
    r = ranked[1]
    gap = round(w.title_score - r.title_score, 1)

    if req.lang == "en":
        mode_map = {
            "balanced": "Balanced A&R",
            "viral": "Short-Form / Viral",
            "sound": "Sound Polish First",
        }
        mode_label = mode_map[req.strategy]
        headline = f"[{mode_label}] Lead with 「{w.title}」 — ahead by +{gap:.1f} pts"
        if req.strategy == "viral":
            why_winner = (
                f"「{w.title}」 delivers the strongest 15s hook momentum ({w.hook_score:.1f}) "
                f"and trend fit ({w.chart_trend_fit:.1f}) to grab attention fast on Reels and Shorts."
            )
        elif req.strategy == "sound":
            why_winner = (
                f"「{w.title}」 leads in release-ready sound quality (RELEASE SCORE {w.release_score:.1f}) "
                f"with balanced dynamics at {w.loudness:.1f} LUFS."
            )
        else:
            why_winner = (
                f"「{w.title}」 holds the cleanest balance across hook ({w.hook_score:.1f}), "
                f"latest chart fit ({w.chart_trend_fit:.1f}), and overall song strength ({w.title_score:.1f})."
            )
        runner_up_role = (
            f"Use 「{r.title}」 ({r.title_score:.1f}) as a pre-release or double title — "
            f"it sits at {r.bpm} BPM ({r.genre}) to broaden your album's contrast."
        )
        if w.is_rough_demo:
            fix_hint = f" ({w.top_fix})" if w.top_fix else ""
            pre_release_fix = (
                f"「{w.title}」 scored as a high-potential rough demo{fix_hint}. "
                "Run 1-Track Polish or 2-Track Mix first, then finish in AI Mastering before release."
            )
        elif w.top_fix:
            pre_release_fix = (
                f"Top tweak before release: {w.top_fix}. Finish with a quick AI Mastering A/B check."
            )
        else:
            pre_release_fix = (
                f"「{w.title}」 is already close to release-ready — run a final AI Mastering A/B check and move to Cover & Release."
            )
        return TitleBriefingResponse(
            source="rule",
            strategy=req.strategy,
            headline=headline,
            why_winner=why_winner,
            runner_up_role=runner_up_role,
            pre_release_fix=pre_release_fix,
        )

    mode_map_ko = {
        "balanced": "밸런스 추천",
        "viral": "숏폼·바이럴",
        "sound": "사운드·완성도",
    }
    mode_label_ko = mode_map_ko[req.strategy]
    headline = f"[{mode_label_ko}] 「{w.title}」로 밀어보세요 (2위 대비 +{gap:.1f}점)"
    if req.strategy == "viral":
        why_winner = (
            f"「{w.title}」이 15초 훅 임팩트({w.hook_score:.1f}점)와 최신 차트 정렬({w.chart_trend_fit:.1f}점)에서 가장 앞서는 곡이에요. "
            "릴스·쇼츠에서 초반 몇 초 안에 시선을 잡기 제일 유리해요."
        )
    elif req.strategy == "sound":
        why_winner = (
            f"「{w.title}」이 RELEASE SCORE {w.release_score:.1f}점으로 당장 발매 가능한 사운드 완성도가 가장 높아요. "
            f"음압({w.loudness:.1f} LUFS)과 밸런스 안정감이 후보곡 중 1순위예요."
        )
    else:
        why_winner = (
            f"「{w.title}」이 훅 임팩트({w.hook_score:.1f}점)·최신 차트 정렬({w.chart_trend_fit:.1f}점)·곡 완성도({w.title_score:.1f}점) "
            "전부 고르게 좋아서 첫인상 타율이 가장 안정적이에요."
        )
    runner_up_role = (
        f"2위 「{r.title}」({r.title_score:.1f}점 · {r.bpm} BPM {r.genre})은 선공개나 더블 타이틀로 딱이에요. "
        "1위와 템포·무드 대비를 살려 앨범 앞부분에 배치하면 몰입도가 올라가요."
    )
    if w.is_rough_demo:
        fix_hint = f" ({w.top_fix})" if w.top_fix else ""
        pre_release_fix = (
            f"「{w.title}」은 곡 잠재력이 큰 원석 데모예요{fix_hint}. "
            "스튜디오에서 사운드 보정이나 2트랙 믹스부터 잡고 AI 마스터링으로 마무리해 보세요."
        )
    elif w.top_fix:
        pre_release_fix = (
            f"발매 전 1순위 체크는 '{w.top_fix}'예요. 다듬은 뒤 AI 마스터링 30초 A/B로 최종 톤만 확인해 보세요."
        )
    else:
        pre_release_fix = (
            f"「{w.title}」은 이미 사운드가 꽤 잘 잡혔어요! AI 마스터링 30초 A/B만 가볍게 확인하고 커버·릴리즈로 넘어가세요."
        )

    return TitleBriefingResponse(
        source="rule",
        strategy=req.strategy,
        headline=headline,
        why_winner=why_winner,
        runner_up_role=runner_up_role,
        pre_release_fix=pre_release_fix,
    )


async def _call_briefing_llm(req: TitleBriefingRequest) -> dict[str, Any]:
    settings = get_settings()
    api_key = (settings.gemini_api_key or "").strip()
    anthropic_key = (getattr(settings, "anthropic_api_key", "") or "").strip()
    if not api_key and not anthropic_key:
        raise RuntimeError("No LLM API key configured")

    ranked = sorted(req.candidates, key=lambda c: c.title_score, reverse=True)
    lang_desc = (
        "English (concise, warm, decisive A&R producer tone)"
        if req.lang == "en"
        else "Korean (따뜻하고 단호한 A&R 매니저 '해요체', 딱딱한 스펙 나열 금지)"
    )
    system_prompt = (
        "You are KKIRI's decisive A&R producer summarizing a multi-track title-picking comparison. "
        f"Respond in {lang_desc}.\n"
        "STRICT RULES:\n"
        "1. Use ONLY the candidate JSON provided below. NEVER invent external artist names, songs, prices, or unprovided stats.\n"
        "2. Explain concisely why #1 wins under the chosen strategy (`balanced`, `viral`, or `sound`).\n"
        "3. Suggest a crisp role for #2 (pre-release / double title / B-side contrast).\n"
        "4. Give ONE concrete pre-release studio action for #1 (1-Track Polish / 2-Track Mix / AI Mastering based on is_rough_demo and top_fix).\n"
        "5. Keep each field concise (1-2 sentences, <= 180 chars).\n"
        "6. Return strictly JSON: {\"headline\": \"...\", \"why_winner\": \"...\", \"runner_up_role\": \"...\", \"pre_release_fix\": \"...\"}."
    )
    user_prompt = json.dumps(
        {
            "strategy": req.strategy,
            "candidates_ranked": [c.model_dump() for c in ranked],
        },
        ensure_ascii=False,
    )

    last_exc: Exception | None = None
    if api_key:
        async with httpx.AsyncClient(timeout=_BRIEFING_TIMEOUT_SEC) as client:
            for model in (_BRIEFING_PRIMARY_MODEL, _BRIEFING_FALLBACK_MODEL):
                gen_cfg = build_gemini_generation_config(model)
                gen_cfg["temperature"] = 0.2
                gen_cfg["maxOutputTokens"] = 550
                payload = {
                    "systemInstruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": gen_cfg,
                }
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                try:
                    resp = await client.post(url, params={"key": api_key}, json=payload)
                    if resp.status_code in _RETRYABLE_STATUS:
                        last_exc = httpx.HTTPStatusError(
                            f"HTTP {resp.status_code}", request=resp.request, response=resp
                        )
                        continue
                    resp.raise_for_status()
                    raw_text = extract_gemini_text(resp.json()).strip()
                    parsed = json.loads(raw_text)
                    if not isinstance(parsed, dict):
                        raise ValueError("LLM returned non-object JSON")
                    return parsed
                except Exception as exc:  # noqa: BLE001
                    last_exc = exc
                    continue

    if anthropic_key:
        try:
            raw_text, _ = await call_anthropic_json_async(
                anthropic_key,
                system_prompt=system_prompt,
                user_prompt=user_prompt,
                model=getattr(settings, "anthropic_model", "") or "",
                max_tokens=550,
                timeout_sec=_BRIEFING_TIMEOUT_SEC,
            )
            parsed = json.loads(raw_text)
            if not isinstance(parsed, dict):
                raise ValueError("LLM returned non-object JSON")
            return parsed
        except Exception as exc:  # noqa: BLE001
            last_exc = exc

    if last_exc is not None:
        raise last_exc
    raise RuntimeError("Title briefing LLM failed")


@title_briefing_router.post("/briefing", response_model=TitleBriefingResponse)
async def create_title_briefing(
    request: Request,
    req: TitleBriefingRequest,
) -> TitleBriefingResponse:
    """Return a concise A&R comparative briefing (LLM with instant deterministic rule fallback)."""
    token = extract_bearer_token(request)
    if not token:
        raise HTTPException(status_code=401, detail="로그인이 필요합니다.")
    user = await verify_supabase_access_token(token)
    user_id = str(user.get("id") or "")
    if not user_id:
        raise HTTPException(status_code=401, detail="유효하지 않은 로그인 세션입니다.")

    client_ip = get_client_ip(request)
    allowed, retry_after = LLM_RATE_LIMITER.check(f"title_brief:{user_id}:{client_ip}")
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"브리핑 요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요.",
        )

    fallback = build_fallback_title_briefing(req)
    can_call_llm = (
        support_llm_enabled()
        and HUB_CIRCUIT_BREAKER.status().get("state") != "halted"
    )
    if not can_call_llm:
        return fallback

    try:
        parsed = await _call_briefing_llm(req)
        HUB_CIRCUIT_BREAKER.record_spend(_ESTIMATED_BRIEFING_USD)
        headline = _clamp_line(parsed.get("headline"), "")
        why_winner = _clamp_line(parsed.get("why_winner"), "")
        runner_up_role = _clamp_line(parsed.get("runner_up_role"), "")
        pre_release_fix = _clamp_line(parsed.get("pre_release_fix"), "")
        if not (headline and why_winner and runner_up_role and pre_release_fix):
            return fallback
        return TitleBriefingResponse(
            source="llm",
            strategy=req.strategy,
            headline=headline,
            why_winner=why_winner,
            runner_up_role=runner_up_role,
            pre_release_fix=pre_release_fix,
        )
    except Exception:  # noqa: BLE001
        return fallback
