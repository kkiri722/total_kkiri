from __future__ import annotations

import pytest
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
        assert "explanation" not in q
        assert len(q["options"]) == 4
        assert isinstance(q.get("hint"), str) and len(q["hint"].strip()) >= 10

    first_q = payload["questions"][0]
    life_res = client.post(
        "/api/hub/daily-quiz/lifeline",
        json={"question_id": first_q["id"]},
    )
    assert life_res.status_code == 200
    life_body = life_res.json()
    assert life_body["question_id"] == first_q["id"]
    assert 0 <= life_body["eliminated_index"] <= 3
    from app.data.quiz_bank import QUIZ_BANK

    bank_by_id = {item["id"]: item for item in QUIZ_BANK}
    assert life_body["eliminated_index"] != bank_by_id[first_q["id"]]["correct_index"]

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
    from collections import Counter
    from app.api.hub_routes import _pick_daily_questions
    from app.data.quiz_bank import QUIZ_BANK

    assert len(QUIZ_BANK) == 120
    assert Counter(q["correct_index"] for q in QUIZ_BANK) == {0: 30, 1: 30, 2: 30, 3: 30}
    seen_ids: set[str] = set()
    for q in QUIZ_BANK:
        assert q["id"] not in seen_ids
        seen_ids.add(q["id"])
        assert q["category"]
        assert q["prompt"]
        assert len(q["options"]) == 4
        assert len(set(q["options"])) == 4
        assert 0 <= q["correct_index"] <= 3
        hint = q.get("hint", "")
        assert isinstance(hint, str) and len(hint.strip()) >= 10
        correct_opt = q["options"][q["correct_index"]].strip().lower()
        if len(correct_opt) >= 4:
            assert correct_opt not in hint.strip().lower(), f"Hint spoils {q['id']}"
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
    assert "ARTISTIC USER MOTIF INSPIRATION" in person_prompt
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
    assert "ARTISTIC USER MOTIF INSPIRATION" in long_prompt
    assert "투명 크리스탈 카세트테이프" in long_prompt
    assert long_prompt.count("투명 크리스탈 카세트테이프") == 3


def test_hub_cover_auto_direction_jazz_and_signature_colors() -> None:
    from app.api.hub_routes import _build_hub_cover_prompt

    prompt = _build_hub_cover_prompt(
        genre="jazz",
        album_title="Midnight Brass",
        artist_name="KKIRI",
        art_style="auto",
        user_prompt="비 오는 재즈바 유리잔",
        market="KR",
        include_typography=True,
        signature_colors=["#8C6239", "#2B3A4A", "#D4A373"],
    )
    assert "Visual direction mode (auto)" in prompt
    assert "liquid-metal 3D chrome" not in prompt
    assert "Blue Note" in prompt
    assert "#8C6239" in prompt
    assert "#2B3A4A" in prompt
    assert "#D4A373" in prompt


def test_hub_cover_nano_banana_3_fallback_chain(monkeypatch: pytest.MonkeyPatch) -> None:
    import types
    import httpx
    from app.api import hub_routes

    tiny_png_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC"
    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key")
    monkeypatch.delenv("GEMINI_IMAGE_MODEL", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setattr(
        hub_routes,
        "get_settings",
        lambda: types.SimpleNamespace(gemini_api_key="fake-gemini-key", openai_api_key=""),
    )

    called_urls: list[str] = []
    seen_bodies: list[dict] = []

    class _FakeResponse:
        def __init__(self, status_code: int, body: dict) -> None:
            self.status_code = status_code
            self._body = body

        def json(self) -> dict:
            return self._body

        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                req = httpx.Request("POST", "https://example.com")
                resp = httpx.Response(self.status_code, request=req)
                raise httpx.HTTPStatusError("err", request=req, response=resp)

    def _fake_post(self, url: str, headers=None, json=None):
        called_urls.append(url)
        seen_bodies.append(json)
        if "gemini-nano-banana-3:" in url:
            return _FakeResponse(404, {"error": {"message": "not found"}})
        return _FakeResponse(
            200,
            {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {"inlineData": {"mimeType": "image/png", "data": tiny_png_b64}}
                            ]
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    monkeypatch.setattr(hub_routes, "_direct_hub_cover_prompt_with_gemini", lambda *a, **kw: None)

    data_uri, model_used = hub_routes._call_gemini_single_cover(
        genre="jazz",
        album_title="Midnight Brass",
        artist_name="KKIRI",
        art_style="auto",
        user_prompt="비 오는 재즈바 유리잔",
        market="KR",
        include_typography=True,
        signature_colors=["#8C6239", "#2B3A4A", "#D4A373"],
    )

    assert len(called_urls) == 2
    assert "gemini-nano-banana-3:generateContent" in called_urls[0]
    assert "gemini-nano-banana-2.1:generateContent" in called_urls[1]
    assert seen_bodies[0]["generationConfig"]["imageConfig"]["aspectRatio"] == "1:1"
    assert seen_bodies[0]["generationConfig"]["thinkingConfig"]["thinkingLevel"] == "MINIMAL"
    assert "thinkingConfig" not in seen_bodies[1]["generationConfig"]
    assert model_used == "gemini-nano-banana-2.1"
    assert data_uri.startswith(("data:image/jpeg;base64,", "data:image/png;base64,"))


def test_hub_direct_cover_prompt_uses_helium_and_preserves_long_prompt(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import json
    import httpx
    from app.api import hub_routes

    monkeypatch.delenv("GEMINI_ART_DIRECTOR_MODEL", raising=False)
    long_prompt = (
        "Candid 35mm medium-format film photograph of a rain-damp Seoul rooftop terrace at twilight, "
        "matte terracotta plant pots beside a weathered wooden chair, soft muted coral reflection on wet concrete "
        "under deep slate-blue evening clouds, warm tungsten light spilling from a nearby doorway, authentic "
        "silver-halide film grain, poised editorial framing with generous uncluttered sky space, refined textures, "
        "and quiet nocturnal atmosphere captured with a natural 50mm lens at shallow depth of field."
    )
    assert len(long_prompt) > 450

    seen_calls: list[tuple[str, dict]] = []

    class _FakeResp:
        status_code = 200
        text = ""

        def json(self) -> dict:
            return {
                "candidates": [
                    {"content": {"parts": [{"text": json.dumps({"A": long_prompt})}]}}
                ]
            }

        def raise_for_status(self) -> None:
            return None

    def _fake_post(self, url: str, headers=None, json=None):
        seen_calls.append((url, json))
        return _FakeResp()

    monkeypatch.setattr(httpx.Client, "post", _fake_post)

    result = hub_routes._direct_hub_cover_prompt_with_gemini(
        "fake-gemini-key",
        genre="k-pop",
        valence=0.45,
        energy=0.72,
        acousticness=0.2,
        tempo=128.0,
        user_prompt="",
        art_style="auto",
        album_title="Rooftop Dusk",
        artist_name="KKIRI",
        include_typography=True,
        market="KR",
        signature_colors=["#334155", "#E07A5F", "#F4F1DE"],
    )

    assert result is not None
    assert seen_calls[0][0].endswith("gemini-helium:generateContent")
    assert seen_calls[0][1]["generationConfig"]["thinkingConfig"]["thinkingLevel"] == "MINIMAL"
    assert "shallow depth of field." in result
    assert len(result) > 550
    assert "Absolutely NO text" in result

    def _fake_fail(self, url: str, headers=None, json=None):
        raise RuntimeError("boom")

    monkeypatch.setattr(httpx.Client, "post", _fake_fail)
    assert (
        hub_routes._direct_hub_cover_prompt_with_gemini(
            "fake-gemini-key",
            genre="k-pop",
            valence=0.5,
            energy=0.6,
            acousticness=0.2,
            tempo=120.0,
            user_prompt="",
            art_style="auto",
            album_title="",
            artist_name="",
            include_typography=False,
            market="KR",
        )
        is None
    )


def test_hub_cover_falls_back_to_openai_when_gemini_image_fails(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import types
    import httpx
    from app.api import hub_routes

    tiny_png_b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC"
    monkeypatch.setenv("GEMINI_API_KEY", "fake-gemini-key")
    monkeypatch.setenv("OPENAI_API_KEY", "fake-openai-key")
    monkeypatch.delenv("GEMINI_IMAGE_MODEL", raising=False)
    monkeypatch.delenv("OPENAI_IMAGE_MODEL", raising=False)
    monkeypatch.setattr(
        hub_routes,
        "get_settings",
        lambda: types.SimpleNamespace(
            gemini_api_key="fake-gemini-key",
            openai_api_key="fake-openai-key",
            anthropic_api_key="",
        ),
    )
    monkeypatch.setattr(hub_routes, "_direct_hub_cover_prompt_with_gemini", lambda *a, **kw: None)

    seen_urls: list[str] = []

    class _FakeResp:
        def __init__(self, status_code: int, body: dict) -> None:
            self.status_code = status_code
            self._body = body
            self.request = httpx.Request("POST", "https://example.com")

        def json(self) -> dict:
            return self._body

        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                raise httpx.HTTPStatusError("err", request=self.request, response=httpx.Response(self.status_code, request=self.request))

    def _fake_post(self, url: str, headers=None, json=None):
        seen_urls.append(url)
        if "generativelanguage.googleapis.com" in url:
            return _FakeResp(503, {"error": "down"})
        return _FakeResp(200, {"data": [{"b64_json": tiny_png_b64}]})

    monkeypatch.setattr(httpx.Client, "post", _fake_post)

    data_uri, model_used = hub_routes._call_gemini_single_cover(
        genre="pop",
        album_title="Fallback",
        artist_name="KKIRI",
        art_style="auto",
        user_prompt="",
        market="KR",
        include_typography=False,
    )
    assert model_used == "gpt-image-1"
    assert data_uri.startswith(("data:image/jpeg;base64,", "data:image/png;base64,"))
    assert any("api.openai.com/v1/images/generations" in u for u in seen_urls)


def test_hub_cover_art_director_works_with_anthropic_only_and_openai_url_fallback(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import types
    import base64
    import httpx
    from app.api import hub_routes

    tiny_png = base64.b64decode(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGNgYGAAAAAEAAH2FzhVAAAAAElFTkSuQmCC"
    )
    monkeypatch.setattr(
        hub_routes,
        "get_settings",
        lambda: types.SimpleNamespace(
            gemini_api_key="",
            openai_api_key="fake-openai-key",
            anthropic_api_key="sk-ant-test",
            anthropic_model="",
        ),
    )

    class _FakeResp:
        def __init__(self, status_code: int, body: dict | None = None, content: bytes = b"") -> None:
            self.status_code = status_code
            self._body = body or {}
            self.content = content
            self.request = httpx.Request("GET", "https://example.com")

        def json(self) -> dict:
            return self._body

        def raise_for_status(self) -> None:
            if self.status_code >= 400:
                raise httpx.HTTPStatusError("err", request=self.request, response=self)

    def _fake_post(self, url: str, headers=None, json=None):
        if "api.anthropic.com" in url:
            return _FakeResp(
                200,
                {
                    "content": [
                        {
                            "type": "text",
                            "text": '{"A": "Minimal matte ceramic cup photographed on textured linen under soft overcast window light for calm editorial sleeve."}',
                        }
                    ]
                },
            )
        return _FakeResp(200, {"data": [{"url": "https://cdn.example.com/out.png"}]})

    def _fake_get(self, url: str, timeout=30.0):
        return _FakeResp(200, content=tiny_png)

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    monkeypatch.setattr(httpx.Client, "get", _fake_get)

    directed = hub_routes._direct_hub_cover_prompt_with_gemini(
        "",
        genre="indie-pop",
        valence=0.5,
        energy=0.5,
        acousticness=0.6,
        tempo=100.0,
        user_prompt="",
        art_style="auto",
        album_title="Tea",
        artist_name="KKIRI",
        include_typography=False,
        market="KR",
    )
    assert directed is not None
    assert "ceramic cup" in directed

    monkeypatch.setenv("GEMINI_API_KEY", "")
    monkeypatch.setenv("OPENAI_API_KEY", "fake-openai-key")
    data_uri, model_used = hub_routes._call_gemini_single_cover(
        genre="indie-pop",
        album_title="Tea",
        artist_name="KKIRI",
        art_style="auto",
        user_prompt="",
        market="KR",
        include_typography=False,
    )
    assert model_used == "gpt-image-1"
    assert data_uri.startswith(("data:image/jpeg;base64,", "data:image/png;base64,"))


def test_hub_cover_prompt_strength_and_composition(monkeypatch) -> None:
    import httpx
    from app.api import hub_routes

    artistic_prompt = hub_routes._build_hub_cover_prompt(
        genre="indie-pop",
        album_title="Cup",
        artist_name="KKIRI",
        art_style="auto",
        user_prompt="컵",
        market="KR",
        include_typography=True,
        prompt_strength="artistic",
        composition="wide_scene",
    )
    assert "NEVER a plain isolated product shot" in artistic_prompt
    assert "Expansive wide atmospheric environment shot" in artistic_prompt
    assert "컵" in artistic_prompt

    balanced_prompt = hub_routes._build_hub_cover_prompt(
        genre="indie-pop",
        album_title="Cup",
        artist_name="KKIRI",
        art_style="auto",
        user_prompt="컵",
        market="KR",
        include_typography=True,
        prompt_strength="balanced",
        composition="minimal_space",
    )
    assert "cinematic album-cover world" in balanced_prompt
    assert "Minimalist gallery composition" in balanced_prompt

    strict_prompt = hub_routes._build_hub_cover_prompt(
        genre="indie-pop",
        album_title="Cup",
        artist_name="KKIRI",
        art_style="auto",
        user_prompt="컵",
        market="KR",
        include_typography=True,
        prompt_strength="strict",
        composition="auto",
    )
    assert "MUST FOLLOW FAITHFULLY" in strict_prompt
    assert "Composition Framing" not in strict_prompt

    captured_payloads: list[dict] = []

    class _FakeResp:
        def __init__(self, body: dict) -> None:
            self._body = body
            self.status_code = 200
            self.request = httpx.Request("POST", "https://example.com")

        def json(self) -> dict:
            return self._body

        def raise_for_status(self) -> None:
            return None

    def _fake_post(self, url: str, headers=None, json=None):
        captured_payloads.append(json)
        return _FakeResp(
            {
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "text": '{"A": "Moody twilight café table holding a weathered ceramic cup reflected in rain-streaked glass for poetic album cover art."}'
                                }
                            ]
                        }
                    }
                ]
            }
        )

    monkeypatch.setattr(httpx.Client, "post", _fake_post)
    directed = hub_routes._direct_hub_cover_prompt_with_gemini(
        "fake-gemini-key",
        genre="indie-pop",
        valence=0.5,
        energy=0.4,
        acousticness=0.6,
        tempo=92.0,
        user_prompt="컵",
        art_style="auto",
        album_title="Cup",
        artist_name="KKIRI",
        include_typography=True,
        market="KR",
        prompt_strength="artistic",
        composition="macro_detail",
    )
    assert directed is not None
    sent_text = captured_payloads[0]["contents"][0]["parts"][0]["text"]
    assert "NEVER render a plain isolated product photo" in sent_text
    assert "Prompt Fidelity Mode: artistic" in sent_text
    assert "Composition Framing (macro_detail)" in sent_text

