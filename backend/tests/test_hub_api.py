from __future__ import annotations

from fastapi.testclient import TestClient

from app.core.security import DailySpendCircuitBreaker, HUB_RATE_LIMITER, SlidingWindowRateLimiter
from app.main import app


client = TestClient(app)


def test_hub_overview_returns_chart_benchmarks() -> None:
    res = client.get("/api/hub/overview")
    assert res.status_code == 200
    data = res.json()
    assert data["service"]["name"] == "KKIRI the plug"
    assert data["service"]["billing_enabled"] is False
    assert len(data["genres"]) >= 5
    first = data["genres"][0]
    assert "avg_lufs" in first
    assert "avg_bpm" in first
    assert len(first["cover_palette"]) == 3


def test_daily_quiz_get_and_submit() -> None:
    HUB_RATE_LIMITER.reset()
    q_res = client.get("/api/hub/daily-quiz")
    assert q_res.status_code == 200
    payload = q_res.json()
    assert len(payload["questions"]) == 3
    for q in payload["questions"]:
        assert "correct_index" not in q
        assert len(q["options"]) == 4

    submit_res = client.post(
        "/api/hub/daily-quiz/submit",
        json={
            "answers": [
                {"question_id": q["id"], "selected_index": 0}
                for q in payload["questions"]
            ]
        },
    )
    assert submit_res.status_code == 200
    graded = submit_res.json()
    assert graded["total"] == 3
    assert len(graded["results"]) == 3
    assert isinstance(graded["passed"], bool)


def test_defense_status_and_rate_limiter_and_circuit_breaker() -> None:
    res = client.get("/api/hub/defense-status")
    assert res.status_code == 200
    body = res.json()
    assert body["circuit_breaker"]["state"] in ("ok", "degraded", "halted")
    assert len(body["tiers"]) == 3

    limiter = SlidingWindowRateLimiter(max_requests=2, window_seconds=60)
    assert limiter.check("u1", now=100.0) == (True, 0)
    assert limiter.check("u1", now=101.0) == (True, 0)
    allowed, retry = limiter.check("u1", now=102.0)
    assert allowed is False
    assert retry >= 1

    cb = DailySpendCircuitBreaker(daily_hard_cap_usd=1.0, soft_ratio=0.8)
    assert cb.status()["state"] == "ok"
    assert cb.record_spend(0.85)["state"] == "degraded"
    assert cb.record_spend(0.20)["state"] == "halted"


def test_quiz_bank_120_and_40_day_non_repeating() -> None:
    import datetime
    from app.api.hub_routes import _pick_daily_questions
    from app.data.quiz_bank import QUIZ_BANK

    assert len(QUIZ_BANK) == 120
    seen_ids: set[str] = set()
    for q in QUIZ_BANK:
        assert q["id"] not in seen_ids
        seen_ids.add(q["id"])
        assert q["category"]
        assert q["prompt"]
        assert len(q["options"]) == 4
        assert len(set(q["options"])) == 4
        assert 0 <= q["correct_index"] <= 3
        assert q["explanation"]

    start = datetime.date(2026, 1, 1)
    cycle_ids: list[str] = []
    for offset in range(40):
        day = (start + datetime.timedelta(days=offset)).isoformat()
        picked = _pick_daily_questions(day)
        assert len(picked) == 3
        cycle_ids.extend(item["id"] for item in picked)

    assert len(cycle_ids) == 120
    assert len(set(cycle_ids)) == 120


def test_hub_cover_prompt_guards_against_unrequested_portraits() -> None:
    from app.api.hub_routes import _build_hub_cover_prompt

    obj_prompt = _build_hub_cover_prompt(
        genre="k-pop",
        album_title="Midnight Chrome",
        artist_name="KKIRI",
        art_style="y2k_chrome",
        user_prompt="",
        market="KR",
        include_typography=True,
        valence=0.72,
        energy=0.84,
        acousticness=0.12,
        tempo=128.0,
    )
    assert "NO people, NO human faces" in obj_prompt
    assert "liquid-metal 3D chrome" in obj_prompt
    assert "NO text" in obj_prompt

    person_prompt = _build_hub_cover_prompt(
        genre="k-pop",
        album_title="Rainy Night",
        artist_name="KKIRI",
        art_style="analog_film",
        user_prompt="비 오는 밤 우산 쓴 소녀",
        market="KR",
        include_typography=False,
    )
    assert "NO people, NO human faces" not in person_prompt
    assert "PRIMARY USER SUBJECT & SCENE" in person_prompt
    assert "비 오는 밤 우산 쓴 소녀" in person_prompt

    long_scene = "빗방울이 맺힌 어두운 차창 너머로 흐릿하게 번지는 도심 네온사인 야경과 투명 크리스탈 카세트테이프, " * 3
    long_prompt = _build_hub_cover_prompt(
        genre="r-n-b",
        album_title="Late Night",
        artist_name="KKIRI",
        art_style="dark_cyberpunk",
        user_prompt=long_scene,
        market="GLOBAL",
        include_typography=True,
    )
    assert "PRIMARY USER SUBJECT & SCENE" in long_prompt
    assert "투명 크리스탈 카세트테이프" in long_prompt
    assert long_prompt.count("투명 크리스탈 카세트테이프") == 3
