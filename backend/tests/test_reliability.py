from __future__ import annotations

import json

import httpx
import pytest

from app.compiler.romanizer import looks_like_sentence, romanize_korean
from app.config import get_settings
from app.parser import llm_adapter
from app.parser.llm_adapter import LLMMemoParser
from app.parser.sanitizer import auto_sanitize_release
from app.schemas.release import CanonicalRelease, ExtractedField

GOOD_JSON = {
    "album": {"title_kr": {"value": "NIGHT SHIFT", "mode": "EXPLICIT", "confidence": 0.9}},
    "tracks": [
        {"track_no": 1, "title_kr": {"value": "NIGHT SHIFT", "mode": "EXPLICIT", "confidence": 0.9}},
    ],
}


def _resp(status: int, body: dict | None = None) -> httpx.Response:
    req = httpx.Request("POST", "https://generativelanguage.googleapis.com/x")
    if status == 200:
        payload = {"candidates": [{"content": {"parts": [{"text": json.dumps(body or GOOD_JSON)}]}}]}
        return httpx.Response(200, json=payload, request=req)
    return httpx.Response(status, json={"error": {"code": status}}, request=req)


def _parser(model: str = "model-a") -> LLMMemoParser:
    st = get_settings().model_copy(
        update={
            "llm_provider": "gemini",
            "llm_model": model,
            "gemini_api_key": "test-key",
            "openai_api_key": "",
            "anthropic_api_key": "",
        }
    )
    return LLMMemoParser(st)


@pytest.fixture(autouse=True)
def _enable_llm_for_reliability_tests(monkeypatch):
    # These tests exercise the LLM retry/fallback path, which is disabled by default (Zero-LLM mode).
    monkeypatch.setenv("KKIRI_ENABLE_LLM", "1")


@pytest.fixture(autouse=True)
def _no_sleep(monkeypatch):
    monkeypatch.setattr(llm_adapter.time, "sleep", lambda *_: None)


def test_gemini_retries_503_then_falls_back_to_next_model(monkeypatch):
    calls: list[str] = []

    def fake_post(self, url, **kw):
        calls.append(url.split("/models/")[1].split(":")[0])
        # 설정 모델(model-a)과 1차 폴백은 503, 마지막 폴백 모델(gemini-flash-latest)은 성공
        return _resp(200) if calls[-1] == "gemini-flash-latest" else _resp(503)

    monkeypatch.setattr(httpx.Client, "post", fake_post)
    p = _parser("model-a")
    rel = p.parse("앨범명 NIGHT SHIFT", {})
    assert p.last_provider_used == "gemini"
    assert p.llm_attempted is True
    assert p.last_error is None
    fb1 = llm_adapter._GEMINI_FALLBACK_MODELS[0]
    assert calls[:4] == ["model-a", "model-a", fb1, fb1]  # 모델당 재시도 1회
    assert p.last_model_used == "gemini-flash-latest"
    assert rel.tracks[0].title_kr.value == "NIGHT SHIFT"


def test_configured_model_tried_first_and_empty_result_falls_back(monkeypatch):
    calls: list[str] = []

    def fake_post(self, url, **kw):
        calls.append(url.split("/models/")[1].split(":")[0])
        # 설정 모델이 빈 결과를 주면 실패로 보고 폴백 모델에게 다시 물어봐야 한다
        if calls[-1] == "model-a":
            return _resp(200, {"album": {}, "tracks": []})
        return _resp(200)

    monkeypatch.setattr(httpx.Client, "post", fake_post)
    p = _parser("model-a")
    rel = p.parse("음원 정보", {})
    fb1 = llm_adapter._GEMINI_FALLBACK_MODELS[0]
    assert calls == ["model-a", fb1]
    assert p.last_provider_used == "gemini"
    assert p.last_model_used == fb1
    assert rel.tracks[0].title_kr.value == "NIGHT SHIFT"


def test_gemini_4_hydrogen_uses_low_thinking_and_skips_thought_parts(monkeypatch):
    seen_payloads: list[dict] = []

    def fake_post(self, url, **kw):
        seen_payloads.append(kw.get("json", {}))
        req = httpx.Request("POST", url)
        payload = {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {"thought": True, "text": "internal reasoning..."},
                            {"text": json.dumps(GOOD_JSON)},
                        ]
                    }
                }
            ]
        }
        return httpx.Response(200, json=payload, request=req)

    monkeypatch.setattr(httpx.Client, "post", fake_post)
    p = _parser("gemini-4-hydrogen")
    rel = p.parse("앨범명 NIGHT SHIFT", {})
    assert len(seen_payloads) == 1
    assert seen_payloads[0]["generationConfig"]["thinkingConfig"] == {"thinkingLevel": "LOW"}
    assert p.last_provider_used == "gemini"
    assert p.last_model_used == "gemini-4-hydrogen"
    assert rel.tracks[0].title_kr.value == "NIGHT SHIFT"


def test_gemini_all_503_falls_back_to_rule_and_reports_reason(monkeypatch):
    monkeypatch.setattr(httpx.Client, "post", lambda self, url, **kw: _resp(503))
    p = _parser()
    p.parse("아무 메모", {})
    assert p.last_provider_used == "rule"
    assert p.llm_attempted is True
    assert p.last_error == "AI 서버 과부하(503)"


def test_gemini_auth_error_stops_immediately_without_trying_other_models(monkeypatch):
    calls: list[str] = []

    def fake_post(self, url, **kw):
        calls.append(url)
        return _resp(403)

    monkeypatch.setattr(httpx.Client, "post", fake_post)
    p = _parser()
    p.parse("아무 메모", {})
    assert len(calls) == 1
    assert p.last_provider_used == "rule"
    assert "API 키" in (p.last_error or "")


def test_empty_ai_result_is_not_accepted_as_success(monkeypatch):
    monkeypatch.setattr(
        httpx.Client, "post", lambda self, url, **kw: _resp(200, {"album": {}, "tracks": []})
    )
    p = _parser()
    p.parse("음원 4개 보냅니다", {})
    assert p.last_provider_used == "rule"
    assert p.last_error == "AI가 앨범·곡 정보를 찾지 못함"


def test_sentence_like_text_is_never_romanized_as_title():
    msg = "음원 4개랑 커버 보냅니다. 3번은 Luma 리믹스 버전이고 4번은 연주곡이에요."
    assert looks_like_sentence(msg)
    assert romanize_korean(msg) == ""
    assert not looks_like_sentence("새벽 세 시의 편지")
    assert romanize_korean("새벽 세 시의 편지") != ""


def test_label_suffix_romanization():
    assert romanize_korean("도하레코드") == "Doha Records"
    assert romanize_korean("서율뮤직") == "Seoyul Music"
    assert romanize_korean("블루문엔터테인먼트") == "Beulrumun Entertainment"


def test_sanitizer_fills_empty_kr_title_from_english_title():
    rel = CanonicalRelease()
    rel.album.title_en = ExtractedField[str](value="NIGHT SHIFT", mode="EXPLICIT", confidence=0.9)
    rel.tracks = [CanonicalRelease.model_validate(GOOD_JSON).tracks[0]]
    rel.tracks[0].title_kr = ExtractedField[str]()
    rel.tracks[0].title_en = ExtractedField[str](value="RUN IT BACK", mode="EXPLICIT", confidence=0.9)
    fixes = auto_sanitize_release(rel)
    assert rel.album.title_kr.value == "NIGHT SHIFT"
    assert rel.tracks[0].title_kr.value == "RUN IT BACK"
    assert {f.rule_id for f in fixes} >= {"TTL-AUTO"}


def test_empty_memo_skips_llm_without_timeout(monkeypatch):
    def fail_if_called(*args, **kwargs):
        raise AssertionError("httpx.Client.post should not be called on empty memo")

    monkeypatch.setattr(httpx.Client, "post", fail_if_called)
    assert "gemini-3-flash-preview" not in llm_adapter._GEMINI_FALLBACK_MODELS

    p = _parser()
    rel = p.parse("   \n  ", {})
    assert p.last_provider_used == "rule"
    assert p.llm_attempted is False
    assert p.last_error is None
    assert rel.tracks == []


def test_candid_docx_artist_type_and_romanizer_and_prompt_fixes():
    from app.compiler.docx_compiler import _match_docx_kv_label
    from app.compiler.romanizer import romanize_person_name

    # 아티스트 신규등록 신청서의 '유형'(솔로/그룹 등)이 'album.album_type(미니)'으로 오인되지 않아야 함
    assert _match_docx_kv_label("유형") is None
    assert _match_docx_kv_label("앨범타입") == "album.album_type"

    # 2음절 예명('하늘')은 성씨 분리하지 않고 한 단어로, 3음절 실명은 성+이름 분리
    assert romanize_person_name("하늘") == "Haneul"
    assert romanize_person_name("윤도하") == "Yoon Doha"

    # 영문 아티스트명 혼동 방지 프롬프트 확인
    prompt = LLMMemoParser()._build_prompt("아티스트: 푸른여름 (Blue Summer)", "BOTH")
    assert "primary_artists_en" in prompt
    assert "Prod by" in prompt


def test_sanitizer_backfills_composer_from_producer_preventing_crd01():
    from app.qa.engine import QARuleEngine

    rel = CanonicalRelease()
    rel.album.primary_artists = ExtractedField[list[str]](value=["BAKKIRI"], mode="EXPLICIT", confidence=1.0)
    tr = CanonicalRelease.model_validate(GOOD_JSON).tracks[0]
    tr.primary_artists = ExtractedField[list[str]](value=["BAKKIRI"], mode="EXPLICIT", confidence=1.0)
    tr.producer = ExtractedField[list[str]](value=["TRAP Anti-hero"], mode="EXPLICIT", confidence=1.0)
    tr.lyricist = ExtractedField[list[str]](value=["BAKKIRI"], mode="EXPLICIT", confidence=1.0)
    tr.composer = ExtractedField[list[str]](value=[], mode="MISSING", confidence=0.0)
    rel.tracks = [tr]

    fixes = auto_sanitize_release(rel)
    assert rel.tracks[0].composer.value == ["TRAP Anti-hero"]
    assert rel.tracks[0].arranger.value == ["TRAP Anti-hero"]
    assert {f.rule_id for f in fixes} >= {"CRD-AUTO"}

    issues, _ = QARuleEngine().run(rel, "BOTH")
    assert not any(iss.rule_id == "CRD-01" for iss in issues)
