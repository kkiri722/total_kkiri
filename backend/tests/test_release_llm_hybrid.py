from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api.routes import clear_memo_llm_cache
from app.compiler.layout_mapper import _tier_c_gemini_map
from app.config import Settings
from app.core.security import HUB_CIRCUIT_BREAKER, LLM_RATE_LIMITER
from app.main import app
from app.parser.llm_adapter import LLMMemoParser
from app.schemas.release import (
    AlbumMetadata,
    CanonicalRelease,
    ExtractedField,
    RiskGates,
    TrackMetadata,
)


client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_llm_test_state(monkeypatch: pytest.MonkeyPatch):
    clear_memo_llm_cache()
    LLM_RATE_LIMITER.reset()
    with HUB_CIRCUIT_BREAKER._lock:
        HUB_CIRCUIT_BREAKER._spent_usd = 0.0
    monkeypatch.setenv("KKIRI_ENABLE_LLM", "1")
    monkeypatch.setenv("KKIRI_LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-gemini-key")
    yield
    clear_memo_llm_cache()
    LLM_RATE_LIMITER.reset()
    with HUB_CIRCUIT_BREAKER._lock:
        HUB_CIRCUIT_BREAKER._spent_usd = 0.0


def _fake_gemini_release(raw_text: str) -> CanonicalRelease:
    return CanonicalRelease(
        album=AlbumMetadata(
            title_kr=ExtractedField(value="새벽 공원", mode="EXPLICIT", confidence=0.95),
            primary_artists=ExtractedField(value=["끼리밴드"], mode="EXPLICIT", confidence=0.95),
        ),
        tracks=[
            TrackMetadata(
                track_no=1,
                is_title_track=True,
                title_kr=ExtractedField(value="첫걸음", mode="EXPLICIT", confidence=0.95),
                lyricist=ExtractedField(value=["홍길동"], mode="EXPLICIT", confidence=0.9),
                composer=ExtractedField(value=["홍길동"], mode="EXPLICIT", confidence=0.9),
            )
        ],
        raw_memo=raw_text,
    )


def test_structured_memo_stays_rule_only_zero_cost(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    def fake_gemini(self, raw_text: str, target_market, risk_gates):
        nonlocal calls
        calls += 1
        self.last_model_used = "gemini-4-hydrogen"
        return _fake_gemini_release(raw_text)

    monkeypatch.setattr(LLMMemoParser, "_call_gemini", fake_gemini)

    structured_memo = (
        "앨범명: 도시의 온기\n"
        "아티스트: 바끼리\n"
        "발매일: 2026-12-20\n"
        "1. 밤산책\n"
        "작사: 바끼리 / 작곡: 김철수 / 편곡: 김철수\n"
    )
    res = client.post(
        "/api/parse-memo",
        json={"raw_memo": structured_memo, "use_llm": True, "force_llm": False},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["parser_used"] == "rule"
    assert body["llm_attempted"] is False
    assert body["cache_hit"] is False
    assert calls == 0
    assert HUB_CIRCUIT_BREAKER.status()["spent_usd"] == 0.0


def test_messy_memo_escalates_to_gemini_records_spend_and_hits_cache(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    calls = 0

    def fake_gemini(self, raw_text: str, target_market, risk_gates):
        nonlocal calls
        calls += 1
        self.last_model_used = "gemini-4-hydrogen"
        return _fake_gemini_release(raw_text)

    monkeypatch.setattr(LLMMemoParser, "_call_gemini", fake_gemini)

    messy_memo = (
        "야 이번 달 말에 낼 신곡 제목은 새벽 공원이고 "
        "우리가 녹음한 데모는 첫걸음이야 길동이가 가사 다 씀"
    )
    res1 = client.post(
        "/api/parse-memo",
        json={"raw_memo": messy_memo, "use_llm": True, "force_llm": False},
    )
    assert res1.status_code == 200
    b1 = res1.json()
    assert b1["parser_used"] == "gemini"
    assert b1["llm_attempted"] is True
    assert b1["llm_model"] == "gemini-4-hydrogen"
    assert b1["cache_hit"] is False
    assert b1["release"]["album"]["title_kr"]["value"] == "새벽 공원"
    assert calls == 1
    assert HUB_CIRCUIT_BREAKER.status()["spent_usd"] > 0.0

    # Repeat identical request -> SHA-256 cache hit, zero second Gemini call
    res2 = client.post(
        "/api/parse-memo",
        json={"raw_memo": messy_memo, "use_llm": True, "force_llm": False},
    )
    assert res2.status_code == 200
    b2 = res2.json()
    assert b2["parser_used"] == "gemini"
    assert b2["llm_attempted"] is False
    assert b2["cache_hit"] is True
    assert calls == 1


def test_force_llm_and_circuit_breaker_fallback(monkeypatch: pytest.MonkeyPatch) -> None:
    calls = 0

    def fake_gemini(self, raw_text: str, target_market, risk_gates):
        nonlocal calls
        calls += 1
        self.last_model_used = "gemini-4-hydrogen"
        return _fake_gemini_release(raw_text)

    monkeypatch.setattr(LLMMemoParser, "_call_gemini", fake_gemini)

    structured_memo = (
        "앨범명: 도시의 온기\n"
        "아티스트: 바끼리\n"
        "1. 밤산책\n"
        "작사: 바끼리 / 작곡: 김철수\n"
    )

    # Halted circuit breaker -> graceful fallback to rule with clear Korean error
    HUB_CIRCUIT_BREAKER.record_spend(HUB_CIRCUIT_BREAKER.daily_hard_cap_usd + 1.0)
    res_halted = client.post(
        "/api/parse-memo",
        json={"raw_memo": structured_memo, "use_llm": True, "force_llm": True},
    )
    assert res_halted.status_code == 200
    b_halted = res_halted.json()
    assert b_halted["parser_used"] == "rule"
    assert b_halted["llm_attempted"] is True
    assert "쿼터" in (b_halted["llm_error"] or "")
    assert calls == 0

    # Reset circuit breaker -> force_llm=True calls Gemini even on structured memo
    with HUB_CIRCUIT_BREAKER._lock:
        HUB_CIRCUIT_BREAKER._spent_usd = 0.0
    res_forced = client.post(
        "/api/parse-memo",
        json={"raw_memo": structured_memo, "use_llm": True, "force_llm": True},
    )
    assert res_forced.status_code == 200
    b_forced = res_forced.json()
    assert b_forced["parser_used"] == "gemini"
    assert b_forced["llm_attempted"] is True
    assert calls == 1


def test_tier_c_header_map_respects_enable_flag(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("KKIRI_ENABLE_LLM", "0")
    res = _tier_c_gemini_map(
        [{"ref": "A1", "text": "작품타이틀", "kind": "table_col"}],
        "Sheet1",
    )
    assert res == {}


def test_hybrid_parser_direct_helper(monkeypatch: pytest.MonkeyPatch) -> None:
    called = False

    def fake_gemini(self, raw_text: str, target_market: str, risk_gates: RiskGates | None):
        nonlocal called
        called = True
        self.last_model_used = "gemini-4-hydrogen"
        return _fake_gemini_release(raw_text)

    monkeypatch.setattr(LLMMemoParser, "_call_gemini", fake_gemini)

    parser = LLMMemoParser(
        settings=Settings(llm_provider="gemini", gemini_api_key="test-key", llm_model="gemini-4-hydrogen")
    )
    clean_memo = (
        "앨범명: 테스트\n"
        "아티스트: 아티스트A\n"
        "1. 트랙원\n"
        "작사: 아티스트A / 작곡: 프로듀서B\n"
    )
    rel = parser.parse(clean_memo, hybrid=True)
    assert parser.last_provider_used == "rule"
    assert parser.llm_attempted is False
    assert called is False
    assert rel.album.title_kr.value == "테스트"


def test_gemini_failure_falls_back_to_openai_when_key_present(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    seen_models: list[str] = []

    def fail_gemini(self, raw_text: str, target_market: str, risk_gates: RiskGates | None):
        raise RuntimeError("gemini temporary outage")

    def fake_openai(self, raw_text: str, target_market: str, risk_gates: RiskGates | None):
        model = self._resolve_openai_model()
        seen_models.append(model)
        self.last_model_used = model
        return _fake_gemini_release(raw_text)

    monkeypatch.setattr(LLMMemoParser, "_call_gemini", fail_gemini)
    monkeypatch.setattr(LLMMemoParser, "_call_openai", fake_openai)

    parser = LLMMemoParser(
        settings=Settings(
            llm_provider="gemini",
            llm_model="gemini-4-hydrogen",
            gemini_api_key="test-gemini-key",
            openai_api_key="test-openai-key",
        )
    )
    messy_memo = (
        "야 이번 달 말에 낼 신곡 제목은 새벽 공원이고 "
        "우리가 녹음한 데모는 첫걸음이야 길동이가 가사 다 씀"
    )
    rel = parser.parse(messy_memo, hybrid=True)
    assert parser.llm_attempted is True
    assert parser.last_provider_used == "openai"
    assert parser.last_model_used == "gpt-6-luna"
    assert parser.last_error is None
    assert seen_models == ["gpt-6-luna"]
    assert rel.album.title_kr.value == "새벽 공원"


def test_llm_enabled_auto_activates_in_production_and_respects_explicit_disable(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from app.parser.llm_adapter import llm_enabled

    # Under pytest with KKIRI_ENABLE_LLM unset -> stays disabled for test safety
    monkeypatch.delenv("KKIRI_ENABLE_LLM", raising=False)
    assert llm_enabled() is False

    # Outside pytest (production runtime) with Gemini key configured -> auto-enabled!
    monkeypatch.delenv("PYTEST_CURRENT_TEST", raising=False)
    monkeypatch.setenv("KKIRI_LLM_PROVIDER", "gemini")
    monkeypatch.setenv("GEMINI_API_KEY", "test-fake-gemini-key")
    assert llm_enabled() is True

    # Explicit opt-out overrides auto-enable
    monkeypatch.setenv("KKIRI_ENABLE_LLM", "0")
    assert llm_enabled() is False
