from __future__ import annotations

from datetime import datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.api import hub_routes
from app.core.hub_economy import (
    EconomyError,
    HubEconomyStore,
    KST,
    MAX_MISSION_SHELLS,
)
from app.core.security import HUB_CIRCUIT_BREAKER, HUB_RATE_LIMITER, LLM_RATE_LIMITER
from app.main import app

client = TestClient(app)


@pytest.fixture()
def store(tmp_path: Path) -> HubEconomyStore:
    return HubEconomyStore(db_path=tmp_path / "test_economy.sqlite3")


@pytest.fixture()
def isolated_api_economy(tmp_path: Path, monkeypatch: pytest.MonkeyPatch):
    test_store = HubEconomyStore(db_path=tmp_path / "api_economy.sqlite3")
    monkeypatch.setattr(hub_routes, "HUB_ECONOMY", test_store)
    HUB_RATE_LIMITER.reset()
    LLM_RATE_LIMITER.reset()
    with HUB_CIRCUIT_BREAKER._lock:
        HUB_CIRCUIT_BREAKER._spent_usd = 0.0

    async def fake_verify(token: str | None):
        if token == "valid-token":
            return {"id": "user-123", "email": "artist@kkiri.app"}
        if token == "admin-token":
            return {"id": "admin-436", "email": "436dus@gmail.com"}
        return None

    monkeypatch.setattr(hub_routes, "verify_supabase_access_token", fake_verify)
    return test_store


def test_daily_pass_single_10_limit_and_mastering_mission_bonus(store: HubEconomyStore) -> None:
    day1 = datetime(2026, 12, 11, 10, 0, tzinfo=KST)
    uid = "u-single"

    # 1곡 기본 분석 10회 허용 후 11번째 차단
    for _ in range(10):
        res = store.consume_feature(uid, "single_analysis", now_dt=day1)
        assert res["allowed"] is True
        assert res["shells_spent"] == 0

    with pytest.raises(EconomyError) as exc:
        store.consume_feature(uid, "single_analysis", now_dt=day1)
    assert exc.value.code == "daily_limit_reached"
    assert exc.value.status_code == 429

    # 다음날 KST 자정 이후 자동 리셋
    day2 = datetime(2026, 12, 12, 0, 5, tzinfo=KST)
    res_day2 = store.consume_feature(uid, "single_analysis", now_dt=day2)
    assert res_day2["economy"]["daily_pass"]["single_remaining"] == 9

    # 미션 완료 시 마스터링 보너스 +1회 & 조개 +1 적립
    m_single = store.complete_mission(uid, "single_analysis", now_dt=day2)
    assert m_single["newly_completed"] is True
    assert m_single["shells_awarded"] == 1
    assert m_single["master_bonus_awarded"] == 1

    m_comm = store.complete_mission(uid, "community_activity", now_dt=day2)
    assert m_comm["master_bonus_awarded"] == 1
    assert m_comm["economy"]["daily_pass"]["master_free_total"] == 3

    # 기본 1 + 보너스 2 = 3회 무료 마스터링 후 4번째는 조개 2개 차감
    for _ in range(3):
        c = store.consume_feature(uid, "mastering", now_dt=day2)
        assert c["shells_spent"] == 0
    c4 = store.consume_feature(uid, "mastering", now_dt=day2)
    assert c4["shells_spent"] == 2
    assert c4["economy"]["mission_shells"] == 0


def test_deep_coach_1_free_3_daily_cap_and_cover_1_daily_cap(store: HubEconomyStore) -> None:
    day = datetime(2026, 12, 11, 14, 0, tzinfo=KST)
    uid = "u-caps"

    # 출석+미션으로 조개 6개 모음 (+추가로 다음날 10개 채움)
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile", "daily_quiz"):
        store.complete_mission(uid, k, now_dt=day)

    assert store.get_status(uid, now_dt=day)["mission_shells"] == 6

    # Deep Coach: 1번째 무료, 2번째 3조개, 3번째 3조개 -> 4번째는 조개 더 있어도 일일 한도(3회) 차단
    d1 = store.consume_feature(uid, "deep_coach", now_dt=day)
    assert d1["shells_spent"] == 0
    assert d1["used_source"] == "daily_pass"

    d2 = store.consume_feature(uid, "deep_coach", now_dt=day)
    assert d2["shells_spent"] == 3

    d3 = store.consume_feature(uid, "deep_coach", now_dt=day)
    assert d3["shells_spent"] == 3
    assert d3["economy"]["mission_shells"] == 0

    # 조개 다시 5개 채워도 Deep Coach 4회째는 일일 한도(3회)로 차단
    day_next = day + timedelta(days=1)
    for idx in range(5):
        store.complete_mission(
            uid,
            ["attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile"][idx],
            now_dt=day_next,
        )
    # day_next에서 Deep Coach 3회 모두 사용
    assert store.consume_feature(uid, "deep_coach", now_dt=day_next)["shells_spent"] == 0
    assert store.consume_feature(uid, "deep_coach", now_dt=day_next)["shells_spent"] == 3
    # 남은 조개가 2개여도 그 전에 한도를 확인해 daily_limit_reached는 3회 소진 뒤 발생
    with pytest.raises(EconomyError):
        store.consume_feature(uid, "deep_coach", now_dt=day_next)

    # 앨범 커버: 조개 10개를 채워도 하루 1회만 허용
    day_cover = day + timedelta(days=3)
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile", "daily_quiz"):
        store.complete_mission(uid, k, now_dt=day_cover)
    # 4일차·5일차로 조개 14개 -> 추가 1일(+6)로 최대 상한 20개 도달 확인 후 하루 1회만 허용 검증
    day_cover2 = day + timedelta(days=4)
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile", "daily_quiz"):
        store.complete_mission(uid, k, now_dt=day_cover2)
    day_cover3 = day + timedelta(days=5)
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile", "daily_quiz"):
        store.complete_mission(uid, k, now_dt=day_cover3)

    assert MAX_MISSION_SHELLS == 20
    assert store.get_status(uid, now_dt=day_cover3)["mission_shells"] == MAX_MISSION_SHELLS

    c1 = store.consume_feature(uid, "album_cover", now_dt=day_cover3)
    assert c1["shells_spent"] == 5
    assert c1["economy"]["mission_shells"] == 15

    # 잔여 조개 15개가 남았지만 같은 날 2회차 커버 생성 차단
    with pytest.raises(EconomyError) as exc_cov:
        store.consume_feature(uid, "album_cover", now_dt=day_cover3)
    assert exc_cov.value.code == "daily_limit_reached"


def test_attendance_streak_3d_7d_cap_and_30d_expiry(store: HubEconomyStore) -> None:
    uid = "u-streak"
    start = datetime(2026, 11, 1, 9, 0, tzinfo=KST)

    # 1~2일차 각 +1, 3일차 +1 + 2 = +3 (누적 5)
    assert store.complete_mission(uid, "attendance", now_dt=start)["shells_awarded"] == 1
    assert store.complete_mission(uid, "attendance", now_dt=start + timedelta(days=1))["shells_awarded"] == 1
    d3 = store.complete_mission(uid, "attendance", now_dt=start + timedelta(days=2))
    assert d3["streak_bonus_shells"] == 2
    assert d3["shells_awarded"] == 3
    assert d3["economy"]["mission_shells"] == 5

    # 4~6일차 각 +1 (누적 8), 7일차 +1 + 4 -> 누적 13개, 이후 20개 상한 캡 확인
    for offset in (3, 4, 5):
        store.complete_mission(uid, "attendance", now_dt=start + timedelta(days=offset))
    d7 = store.complete_mission(uid, "attendance", now_dt=start + timedelta(days=6))
    assert d7["streak_bonus_shells"] == 4
    assert d7["economy"]["mission_shells"] == 13
    assert d7["economy"]["streak"]["current"] == 7

    # 동일 날짜 중복 클릭 시 멱등 (0 지급)
    dup = store.complete_mission(uid, "attendance", now_dt=start + timedelta(days=6))
    assert dup["newly_completed"] is False
    assert dup["shells_awarded"] == 0

    # 추가 적립으로 20개 하드 캡 도달 검증
    day8 = start + timedelta(days=7)
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile", "daily_quiz"):
        store.complete_mission(uid, k, now_dt=day8)
    day9 = start + timedelta(days=8)
    final_cap = store.complete_mission(uid, "single_analysis", now_dt=day9)
    assert final_cap["economy"]["mission_shells"] == 20
    extra = store.complete_mission(uid, "rhyme_checker", now_dt=day9)
    assert extra["shells_awarded"] == 0
    assert extra["capped_at_max"] is True
    assert extra["economy"]["mission_shells"] == 20

    # 전체 로트가 30일 지난 시점(12/10)에 모두 자동 소멸
    after_31d = day9 + timedelta(days=31)
    expired_status = store.get_status(uid, now_dt=after_31d)
    assert expired_status["mission_shells"] == 0
    assert expired_status["expired_recently"] is True


def test_rolling_lot_fifo_expiry_nov1_dec1_nov7_dec7(store: HubEconomyStore) -> None:
    uid = "u-fifo"
    nov1 = datetime(2026, 11, 1, 15, 0, tzinfo=KST)
    nov7 = datetime(2026, 11, 7, 15, 0, tzinfo=KST)

    # 11/1에 3개 획득 (-> 12/1 만료 예정)
    for k in ("single_analysis", "rhyme_checker", "release_compile"):
        store.complete_mission(uid, k, now_dt=nov1)
    # 11/7에 3개 획득 (-> 12/7 만료 예정)
    for k in ("single_analysis", "rhyme_checker", "release_compile"):
        store.complete_mission(uid, k, now_dt=nov7)

    s_nov7 = store.get_status(uid, now_dt=nov7)
    assert s_nov7["mission_shells"] == 6
    assert s_nov7["next_expiry_date"] == "2026-12-01"
    assert s_nov7["next_expiry_amount"] == 3

    # 11/10에 타이틀 선정(3조개) 대신 마스터링 무료 1회 후 추가 1회(2조개) 사용 -> 11/1 로트에서 선입선출 2개 차감, 11/1분 1개만 남음
    nov10 = datetime(2026, 11, 10, 12, 0, tzinfo=KST)
    store.consume_feature(uid, "mastering", now_dt=nov10)
    m_extra = store.consume_feature(uid, "mastering", now_dt=nov10)
    assert m_extra["shells_spent"] == 2
    assert m_extra["economy"]["mission_shells"] == 4
    assert m_extra["economy"]["next_expiry_date"] == "2026-12-01"
    assert m_extra["economy"]["next_expiry_amount"] == 1

    # 11/30 자정 직전까지는 아직 유지
    nov30 = datetime(2026, 11, 30, 23, 59, tzinfo=KST)
    assert store.get_status(uid, now_dt=nov30)["mission_shells"] == 4

    # 12/1 도래 시 11/1 잔여 1개만 소멸, 11/7 획득 3개는 12/7까지 유지
    dec1 = datetime(2026, 12, 1, 0, 1, tzinfo=KST)
    s_dec1 = store.get_status(uid, now_dt=dec1)
    assert s_dec1["mission_shells"] == 3
    assert s_dec1["expired_recently"] is True
    assert s_dec1["expired_shells_recently"] == 1
    assert s_dec1["next_expiry_date"] == "2026-12-07"
    assert s_dec1["next_expiry_amount"] == 3

    # 12/7 도래 시 11/7 획득분 3개 순차 소멸
    dec7 = datetime(2026, 12, 7, 0, 1, tzinfo=KST)
    s_dec7 = store.get_status(uid, now_dt=dec7)
    assert s_dec7["mission_shells"] == 0
    assert s_dec7["expired_recently"] is True
    assert s_dec7["expired_shells_recently"] == 3


def test_hub_economy_endpoints_and_cover_refund_on_failure(
    isolated_api_economy: HubEconomyStore,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # 미인증 401
    r_unauth = client.get("/api/hub/economy")
    assert r_unauth.status_code == 401

    headers = {"Authorization": "Bearer valid-token"}

    # 미션으로 조개 5개 적립
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile"):
        r_m = client.post(f"/api/hub/missions/{k}/complete", headers=headers)
        assert r_m.status_code == 200
        assert r_m.json()["newly_completed"] is True

    r_econ = client.get("/api/hub/economy", headers=headers)
    assert r_econ.status_code == 200
    assert r_econ.json()["mission_shells"] == 5

    # Gemini 이미지 호출 실패 시 502 반환 + 조개 5개 및 일일 커버 횟수 즉시 환불 확인
    def failing_cover(**_kwargs):
        raise RuntimeError("mocked gemini failure")

    monkeypatch.setattr(hub_routes, "_call_gemini_single_cover", failing_cover)
    r_fail = client.post(
        "/api/hub/generate-cover-single",
        headers=headers,
        data={"genre": "k-pop", "album_title": "Test", "art_style": "y2k_chrome"},
    )
    assert r_fail.status_code == 502
    assert isolated_api_economy.get_status("user-123")["mission_shells"] == 5
    assert isolated_api_economy.get_status("user-123")["daily_pass"]["cover_used"] == 0

    # 정상 생성 시 1장 반환 + 5조개 차감 + cover_used == 1
    def ok_cover(**_kwargs):
        return "data:image/png;base64,iVBORw0KGgo=", "gemini-3.1-flash-image"

    monkeypatch.setattr(hub_routes, "_call_gemini_single_cover", ok_cover)
    r_ok = client.post(
        "/api/hub/generate-cover-single",
        headers=headers,
        data={"genre": "k-pop", "album_title": "Test", "art_style": "y2k_chrome"},
    )
    assert r_ok.status_code == 200
    body = r_ok.json()
    assert body["status"] == "success"
    assert len(body["covers"]) == 1
    assert body["covers"][0]["image"].startswith("data:image/png;base64,")
    assert body["tokens_remaining"] == 0
    assert body["economy"]["daily_pass"]["cover_used"] == 1


def test_admin_account_unlimited_bypass(
    isolated_api_economy: HubEconomyStore,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    admin_headers = {"Authorization": "Bearer admin-token"}

    r_econ = client.get("/api/hub/economy", headers=admin_headers)
    assert r_econ.status_code == 200
    econ_json = r_econ.json()
    assert econ_json["is_admin"] is True
    assert econ_json["max_shells"] == 20
    assert econ_json["mission_shells"] == 0

    # 일일 한도(10회) 초과해도 관리자 계정은 모두 200 통과
    for _ in range(12):
        r_single = client.post(
            "/api/hub/passes/consume",
            headers=admin_headers,
            json={"feature": "single_analysis"},
        )
        assert r_single.status_code == 200
        assert r_single.json()["used_source"] == "admin"
        assert r_single.json()["shells_spent"] == 0

    # 조개 0개여도 Deep Coach(5회), Title Picker 모두 통과
    for _ in range(5):
        r_deep = client.post(
            "/api/hub/passes/consume",
            headers=admin_headers,
            json={"feature": "deep_coach"},
        )
        assert r_deep.status_code == 200
        assert r_deep.json()["used_source"] == "admin"

    r_title = client.post(
        "/api/hub/passes/consume",
        headers=admin_headers,
        json={"feature": "title_picker"},
    )
    assert r_title.status_code == 200
    assert r_title.json()["used_source"] == "admin"

    # 앨범 커버도 조개 0개 & 일 2회 이상 연속 생성 가능
    monkeypatch.setattr(
        hub_routes,
        "_call_gemini_single_cover",
        lambda **_kw: ("data:image/png;base64,iVBORw0KGgo=", "gemini-3.1-flash-image"),
    )
    for _ in range(2):
        r_cov = client.post(
            "/api/hub/generate-cover-single",
            headers=admin_headers,
            data={"genre": "k-pop", "album_title": "AdminTest", "art_style": "y2k_chrome"},
        )
        assert r_cov.status_code == 200
        assert r_cov.json()["economy"]["is_admin"] is True


def test_supabase_rest_repo_persists_across_store_restarts(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """When SUPABASE_SERVICE_ROLE_KEY is set, economy state survives container/store restarts."""
    from app.core.hub_economy import _SupabaseRestRepo

    db: dict[str, list[dict]] = {
        "hub_mission_wallets": [],
        "hub_mission_shell_lots": [],
        "hub_daily_passes": [],
        "hub_daily_missions": [],
        "hub_attendance_streaks": [],
    }
    next_lot_id = [1]

    def fake_request(self, method: str, table: str, *, params=None, json_body=None, prefer=None):
        params = params or {}
        rows = db[table]
        if method == "GET":
            filtered = list(rows)
            for k, v in params.items():
                if k in ("select", "limit", "order"):
                    continue
                if isinstance(v, str) and v.startswith("eq."):
                    val = v[3:]
                    filtered = [r for r in filtered if str(r.get(k)) == val]
            if params.get("order") == "expires_at.asc,id.asc":
                filtered.sort(key=lambda r: (str(r.get("expires_at", "")), int(r.get("id", 0))))
            if params.get("limit"):
                filtered = filtered[: int(params["limit"])]
            return [dict(r) for r in filtered]

        if method == "POST":
            conflict_cols = [c for c in (params.get("on_conflict") or "").split(",") if c]
            record = dict(json_body)
            if table == "hub_mission_shell_lots" and "id" not in record:
                record["id"] = next_lot_id[0]
                next_lot_id[0] += 1
            if conflict_cols:
                idx = next(
                    (i for i, r in enumerate(rows) if all(r.get(c) == record.get(c) for c in conflict_cols)),
                    None,
                )
                if idx is not None:
                    if prefer and "ignore-duplicates" in prefer:
                        return None
                    rows[idx] = {**rows[idx], **record}
                    return None
            rows.append(record)
            return None

        if method == "PATCH":
            target_id = int(str(params.get("id", "eq.0"))[3:])
            for r in rows:
                if int(r.get("id", 0)) == target_id:
                    r.update(json_body)
            return None

        raise AssertionError(f"Unexpected method {method}")

    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "test-service-role-key")
    monkeypatch.setattr(_SupabaseRestRepo, "_request", fake_request)

    day = datetime(2026, 12, 11, 13, 0, tzinfo=KST)
    uid = "uuid-user-1"

    store1 = HubEconomyStore()
    res = store1.complete_mission(uid, "attendance", now_dt=day)
    assert res["newly_completed"] is True
    assert res["shells_awarded"] == 1
    assert res["economy"]["mission_shells"] == 1

    # 컨테이너/인스턴스 재시작 시뮬레이션 (완전히 새로운 HubEconomyStore 생성)
    store2 = HubEconomyStore()
    status_after_restart = store2.get_status(uid, now_dt=day)
    assert status_after_restart["mission_shells"] == 1
    assert status_after_restart["streak"]["current"] == 1
    assert any(m["key"] == "attendance" and m["completed"] for m in status_after_restart["missions"])

    # 재시작 후 같은 날 중복 출석 시 멱등 유지 (초기화/중복지급 없음)
    dup = store2.complete_mission(uid, "attendance", now_dt=day)
    assert dup["newly_completed"] is False
    assert dup["economy"]["mission_shells"] == 1


def test_ai_mixing_daily_pass_shell_deduction_and_refund(store: HubEconomyStore) -> None:
    day1 = datetime(2026, 12, 14, 10, 0, tzinfo=KST)
    uid = "u-aimix"

    s1 = store.get_status(uid, now_dt=day1)
    assert s1["daily_pass"]["mix_free_limit"] == 0
    assert s1["daily_pass"]["mix_free_remaining"] == 0
    assert s1["daily_pass"]["mix_extra_shell_cost"] == 2

    # 조개 0개 상태에서 1트랙 보정 풀트랙 시도 시 402 insufficient_shells 차단
    with pytest.raises(EconomyError) as exc:
        store.consume_feature(uid, "ai_mixing", now_dt=day1)
    assert exc.value.code == "insufficient_shells"
    assert exc.value.status_code == 402

    # 미션으로 조개 2개 적립 후 1트랙 보정 실행 시 2조개 차감
    store.complete_mission(uid, "attendance", now_dt=day1)
    store.complete_mission(uid, "rhyme_checker", now_dt=day1)
    assert store.get_status(uid, now_dt=day1)["mission_shells"] == 2

    c1 = store.consume_feature(uid, "ai_mixing", now_dt=day1)
    assert c1["allowed"] is True
    assert c1["used_source"] == "mission_shells"
    assert c1["shells_spent"] == 2
    assert c1["economy"]["daily_pass"]["mix_used"] == 1
    assert c1["economy"]["mission_shells"] == 0

    # 렌더링 실패 시 조개 2개 및 사용량 즉시 환불
    ref = store.refund_feature(uid, "ai_mixing", shells_spent=2, now_dt=day1)
    assert ref["refunded"] is True
    assert ref["economy"]["daily_pass"]["mix_used"] == 0
    assert ref["economy"]["mission_shells"] == 2

    # 다음날 KST 자정 이후에도 0회 무료 정책 유지
    day2 = datetime(2026, 12, 15, 0, 5, tzinfo=KST)
    s2 = store.get_status(uid, now_dt=day2)
    assert s2["daily_pass"]["mix_used"] == 0
    assert s2["daily_pass"]["mix_free_remaining"] == 0

    # 관리자 계정은 무제한 & 조개 0개 차감
    c_admin = store.consume_feature("admin-id", "ai_mixing", now_dt=day2, is_admin=True)
    assert c_admin["used_source"] == "admin"
    assert c_admin["shells_spent"] == 0


def test_supabase_repo_graceful_fallback_when_mix_col_missing(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import httpx
    from app.core.hub_economy import _SupabaseRestRepo

    repo = _SupabaseRestRepo("https://example.supabase.co", "sb_secret_test")
    assert repo._mix_col_supported is True

    calls: list[dict] = []

    def fake_client_request(method: str, url: str, *, params=None, json=None, headers=None):
        calls.append({"method": method, "url": url, "params": dict(params or {}), "json": json})
        select_str = (params or {}).get("select", "")
        has_mix_in_select = "mix_used" in select_str
        has_mix_in_body = isinstance(json, dict) and "mix_used" in json

        if has_mix_in_select or has_mix_in_body:
            return httpx.Response(
                400,
                text='{"code":"42703","message":"column hub_daily_passes.mix_used does not exist"}',
            )

        if method == "GET":
            return httpx.Response(
                200,
                json=[
                    {
                        "user_id": "u-1",
                        "pass_date": "2026-12-14",
                        "single_used": 1,
                        "master_used": 0,
                        "master_bonus": 0,
                        "deep_coach_used": 0,
                        "title_used": 0,
                        "cover_used": 0,
                        "updated_at": "2026-12-14T10:00:00+09:00",
                    }
                ],
            )
        return httpx.Response(201, content=b"")

    monkeypatch.setattr(repo._client, "request", fake_client_request)

    row = repo.get_daily_pass("u-1", "2026-12-14")
    assert row is not None
    assert row["single_used"] == 1
    assert repo._mix_col_supported is False
    assert len(calls) == 2

    # _mix_col_supported가 False로 전환된 뒤에는 upsert에서도 mix_used를 빼고 즉시 성공
    repo.upsert_daily_pass(
        {
            "user_id": "u-1",
            "pass_date": "2026-12-14",
            "single_used": 2,
            "master_used": 0,
            "master_bonus": 0,
            "mix_used": 1,
            "deep_coach_used": 0,
            "title_used": 0,
            "cover_used": 0,
            "updated_at": "2026-12-14T10:05:00+09:00",
        }
    )
    assert len(calls) == 3
    assert "mix_used" not in (calls[-1]["json"] or {})


def test_refund_endpoint_blocks_unbacked_minting_and_caps_to_spent(
    isolated_api_economy: HubEconomyStore,
) -> None:
    headers = {"Authorization": "Bearer valid-token"}

    # 직전 차감 없이 자가 환불 시도 -> 400 차단 (조개 0 유지)
    r_unbacked = client.post(
        "/api/hub/passes/refund",
        headers=headers,
        json={"feature": "album_cover", "shells_spent": 20},
    )
    assert r_unbacked.status_code == 400
    assert isolated_api_economy.get_status("user-123")["mission_shells"] == 0

    # 조개 2개 적립 후 1트랙 보정(2조개) 차감 -> 20개 환불을 요청해도 2개만 복원
    isolated_api_economy.complete_mission("user-123", "attendance")
    isolated_api_economy.complete_mission("user-123", "rhyme_checker")
    r_consume = client.post(
        "/api/hub/passes/consume",
        headers=headers,
        json={"feature": "ai_mixing"},
    )
    assert r_consume.status_code == 200
    assert r_consume.json()["shells_spent"] == 2
    assert isolated_api_economy.get_status("user-123")["mission_shells"] == 0

    r_ref = client.post(
        "/api/hub/passes/refund",
        headers=headers,
        json={"feature": "ai_mixing", "shells_spent": 20},
    )
    assert r_ref.status_code == 200
    assert r_ref.json()["economy"]["mission_shells"] == 2

    # 동일 차감 영수증 재사용 환불 시도 -> 400 차단
    r_ref_dup = client.post(
        "/api/hub/passes/refund",
        headers=headers,
        json={"feature": "ai_mixing", "shells_spent": 2},
    )
    assert r_ref_dup.status_code == 400
    assert isolated_api_economy.get_status("user-123")["mission_shells"] == 2


def test_consume_issues_delegation_token_when_secret_configured(
    isolated_api_economy: HubEconomyStore,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setenv("KKIRI_HUB_DELEGATION_SECRET", "unit-test-secret-123")
    headers = {"Authorization": "Bearer valid-token"}
    r = client.post(
        "/api/hub/passes/consume",
        headers=headers,
        json={"feature": "single_analysis"},
    )
    assert r.status_code == 200
    tok = r.json().get("delegation_token")
    assert isinstance(tok, str) and tok.startswith("v1|user-123|single_analysis|")
    assert len(tok.split("|")) == 6


def test_title_picker_two_tier_pricing_and_refund(
    isolated_api_economy: HubEconomyStore,
) -> None:
    headers = {"Authorization": "Bearer valid-token"}

    # Seed 11 shells across 2 days so we can test both tiers + legacy default
    day0 = datetime(2026, 12, 18, 10, 0, tzinfo=KST)
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile", "daily_quiz"):
        isolated_api_economy.complete_mission("user-123", k, now_dt=day0)
    day1 = datetime(2026, 12, 19, 10, 0, tzinfo=KST)
    for k in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile"):
        isolated_api_economy.complete_mission("user-123", k, now_dt=day1)

    s0 = isolated_api_economy.get_status("user-123")
    assert s0["daily_pass"]["title_ep_shell_cost"] == 3
    assert s0["daily_pass"]["title_shell_cost"] == 5
    bal = s0["mission_shells"]

    # 2–5 tracks cost 3 shells
    r_two = client.post(
        "/api/hub/passes/consume",
        headers=headers,
        json={"feature": "title_picker", "track_count": 2},
    )
    assert r_two.status_code == 200
    assert r_two.json()["used_source"] == "mission_shells"
    assert r_two.json()["shells_spent"] == 3
    assert r_two.json()["economy"]["mission_shells"] == bal - 3

    # Refund restores 3 shells cleanly
    r_refund = client.post(
        "/api/hub/passes/refund",
        headers=headers,
        json={"feature": "title_picker", "shells_spent": 3},
    )
    assert r_refund.status_code == 200
    assert r_refund.json()["economy"]["mission_shells"] == bal

    # 5 tracks also cost 3 shells
    r_five = client.post(
        "/api/hub/passes/consume",
        headers=headers,
        json={"feature": "title_picker", "track_count": 5},
    )
    assert r_five.status_code == 200
    assert r_five.json()["shells_spent"] == 3
    bal -= 3
    assert r_five.json()["economy"]["mission_shells"] == bal

    # 6–10 tracks cost 5 shells
    r_six = client.post(
        "/api/hub/passes/consume",
        headers=headers,
        json={"feature": "title_picker", "track_count": 6},
    )
    assert r_six.status_code == 200
    assert r_six.json()["shells_spent"] == 5
    bal -= 5
    assert r_six.json()["economy"]["mission_shells"] == bal

    # Omitted track_count preserves legacy 5-shell charge (402 if < 5)
    assert bal < 5
    r_legacy = client.post(
        "/api/hub/passes/consume",
        headers=headers,
        json={"feature": "title_picker"},
    )
    assert r_legacy.status_code == 402


def test_refund_blocks_completed_delegated_nonce_and_preserves_expiry(
    store: HubEconomyStore, monkeypatch: pytest.MonkeyPatch
) -> None:
    from app.core.hub_economy import DONE_NONCE_SENTINEL_DATE

    monkeypatch.setenv("KKIRI_HUB_DELEGATION_SECRET", "test-secret-for-nonce")
    uid = "u-nonce-done"
    day1 = datetime(2026, 12, 1, 10, 0, tzinfo=KST)
    day10 = datetime(2026, 12, 10, 10, 0, tzinfo=KST)
    for mk in ("attendance", "single_analysis", "rhyme_checker"):
        store.complete_mission(uid, mk, now_dt=day1)
    assert store.get_status(uid, now_dt=day1)["mission_shells"] == 3

    # Consume on day10 -> restore must preserve day1+30d expiry (2026-12-31), NOT day10+30d
    consumed = store.consume_feature(uid, "deep_coach", now_dt=day10)
    assert consumed["shells_spent"] == 0  # 1st free
    consumed2 = store.consume_feature(uid, "deep_coach", now_dt=day10)
    assert consumed2["shells_spent"] == 3
    ref = store.refund_feature(uid, "deep_coach", 3, now_dt=day10, require_receipt=True)
    assert ref["refunded"] is True
    assert ref["economy"]["next_expiry_date"] == "2026-12-31"

    # Delegated nonce marked completed cannot be refunded
    consumed3 = store.consume_feature(uid, "deep_coach", now_dt=day10)
    tok = consumed3["delegation_token"]
    assert tok
    nonce = tok.split("|")[4]
    repo = store._scoped_repo()
    repo.insert_daily_mission(uid, DONE_NONCE_SENTINEL_DATE, f"done:{nonce}", 0, 0, day10.isoformat())
    with pytest.raises(EconomyError) as exc:
        store.refund_feature(uid, "deep_coach", 3, now_dt=day10, require_receipt=True)
    assert exc.value.code == "already_completed"
    assert exc.value.status_code == 400


def test_refund_cross_midnight_restores_previous_day_pass(store: HubEconomyStore) -> None:
    uid = "u-midnight"
    before_mid = datetime(2026, 12, 10, 23, 59, 50, tzinfo=KST)
    after_mid = datetime(2026, 12, 11, 0, 0, 10, tzinfo=KST)
    store.consume_feature(uid, "single_analysis", now_dt=before_mid)
    assert store.get_status(uid, now_dt=before_mid)["daily_pass"]["single_used"] == 1
    assert store.get_status(uid, now_dt=after_mid)["daily_pass"]["single_used"] == 0

    store.refund_feature(uid, "single_analysis", 0, now_dt=after_mid, require_receipt=True)
    assert store.get_status(uid, now_dt=before_mid)["daily_pass"]["single_used"] == 0
    assert store.get_status(uid, now_dt=after_mid)["daily_pass"]["single_used"] == 0


