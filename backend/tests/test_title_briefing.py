"""Tests for POST /api/hub/title/briefing (auth, rule fallback, LLM path, error fallback)."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

from fastapi.testclient import TestClient

from app.core import security
from app.main import app


def _sample_payload(strategy: str = "balanced") -> dict:
    return {
        "lang": "ko",
        "strategy": strategy,
        "candidates": [
            {
                "title": "Neon Rush",
                "genre": "K-POP",
                "title_score": 86.4,
                "release_score": 71.2,
                "hook_score": 90.0,
                "chart_trend_fit": 84.5,
                "bpm": 126,
                "loudness": -11.8,
                "is_rough_demo": True,
                "top_fix": "음압 보강 권장",
            },
            {
                "title": "Midnight Call",
                "genre": "R&B",
                "title_score": 81.1,
                "release_score": 83.4,
                "hook_score": 82.0,
                "chart_trend_fit": 79.0,
                "bpm": 96,
                "loudness": -8.9,
                "is_rough_demo": False,
                "top_fix": "",
            },
        ],
    }


def test_title_briefing_requires_auth() -> None:
    client = TestClient(app)
    r = client.post("/api/hub/title/briefing", json=_sample_payload())
    assert r.status_code == 401


def test_title_briefing_returns_rule_fallback_when_llm_disabled() -> None:
    client = TestClient(app)
    fake_user = {"id": "u-tb-1", "email": "artist@example.com"}
    with patch(
        "app.api.title_briefing_routes.verify_supabase_access_token",
        new=AsyncMock(return_value=fake_user),
    ):
        r = client.post(
            "/api/hub/title/briefing",
            headers={"Authorization": "Bearer valid-token"},
            json=_sample_payload("viral"),
        )
    assert r.status_code == 200
    body = r.json()
    assert body["source"] == "rule"
    assert body["strategy"] == "viral"
    assert "Neon Rush" in body["headline"]
    assert "원석 데모" in body["pre_release_fix"]


def test_title_briefing_uses_llm_and_falls_back_on_error() -> None:
    client = TestClient(app)
    fake_user = {"id": "u-tb-2", "email": "artist@example.com"}
    security.HUB_CIRCUIT_BREAKER._spent_usd = 0.0

    mock_llm_ok = AsyncMock(
        return_value={
            "headline": "「Neon Rush」로 밀고 「Midnight Call」을 선공개로 두세요",
            "why_winner": "15초 훅과 최신 차트 정렬이 가장 좋아요.",
            "runner_up_role": "템포 대비가 뚜렷해서 선공개 싱글로 잘 어울려요.",
            "pre_release_fix": "음압 보강 후 AI 마스터링 30초 A/B로 마감해 보세요.",
        }
    )
    with (
        patch(
            "app.api.title_briefing_routes.verify_supabase_access_token",
            new=AsyncMock(return_value=fake_user),
        ),
        patch("app.api.title_briefing_routes.support_llm_enabled", return_value=True),
        patch("app.api.title_briefing_routes._call_briefing_llm", new=mock_llm_ok),
    ):
        r_ok = client.post(
            "/api/hub/title/briefing",
            headers={"Authorization": "Bearer valid-token"},
            json=_sample_payload("balanced"),
        )
    assert r_ok.status_code == 200
    assert r_ok.json()["source"] == "llm"
    assert security.HUB_CIRCUIT_BREAKER._spent_usd > 0.0

    # Malformed / failing LLM gracefully returns HTTP 200 rule fallback
    with (
        patch(
            "app.api.title_briefing_routes.verify_supabase_access_token",
            new=AsyncMock(return_value=fake_user),
        ),
        patch("app.api.title_briefing_routes.support_llm_enabled", return_value=True),
        patch(
            "app.api.title_briefing_routes._call_briefing_llm",
            new=AsyncMock(side_effect=RuntimeError("boom")),
        ),
    ):
        r_fb = client.post(
            "/api/hub/title/briefing",
            headers={"Authorization": "Bearer valid-token"},
            json=_sample_payload("sound"),
        )
    assert r_fb.status_code == 200
    assert r_fb.json()["source"] == "rule"


def test_title_briefing_enforces_llm_rate_limiter() -> None:
    client = TestClient(app)
    fake_user = {"id": "u-tb-rl", "email": "artist@example.com"}
    with (
        patch(
            "app.api.title_briefing_routes.verify_supabase_access_token",
            new=AsyncMock(return_value=fake_user),
        ),
        patch(
            "app.api.title_briefing_routes.LLM_RATE_LIMITER.check",
            return_value=(False, 42),
        ),
    ):
        r = client.post(
            "/api/hub/title/briefing",
            headers={"Authorization": "Bearer valid-token"},
            json=_sample_payload("balanced"),
        )
    assert r.status_code == 429
    assert "42초" in r.json()["detail"]
