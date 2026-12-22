from __future__ import annotations

from pathlib import Path

from app.core.hub_economy import HubEconomyStore
from app.core.studio_room import StudioRoomStore


def test_studio_room_permanent_save_purchase_and_trophy_unlock(tmp_path: Path, monkeypatch) -> None:
    econ_db = tmp_path / "economy.sqlite3"
    studio_db = tmp_path / "studio.sqlite3"
    econ = HubEconomyStore(db_path=econ_db)
    studio = StudioRoomStore(db_path=studio_db)

    monkeypatch.setattr("app.core.studio_room.HUB_ECONOMY", econ)

    user_id = "user_studio_test_1"
    other_id = "user_studio_test_2"

    # Initial room gets emerald lab starter theme & starter items
    initial = studio.get_room_state(user_id, "RAY")
    assert initial["room"]["room_theme"] == "room_neon"
    assert "desk_midi" in initial["owned_item_ids"]
    assert "studio_cat" not in initial["owned_item_ids"]

    # Complete 1 single_analysis -> trophy_bronze unlocks automatically!
    econ.consume_feature(user_id, "single_analysis")
    after_analysis = studio.get_room_state(user_id, "RAY")
    assert "trophy_bronze" in after_analysis["owned_item_ids"]
    assert "trophy_bronze" in after_analysis["newly_unlocked_trophy_ids"]

    # Grant 6 shells via missions & attendance
    for mk in ("attendance", "single_analysis", "rhyme_checker", "community_activity", "release_compile", "daily_quiz"):
        econ.complete_mission(user_id, mk)
    status_before = econ.get_status(user_id)
    assert status_before["mission_shells"] == 6

    # Purchase studio_cat (1 shell) -> permanent ownership & idempotent double call
    bought = studio.purchase_item(user_id, "studio_cat")
    assert bought["already_owned"] is False
    assert "studio_cat" in bought["owned_item_ids"]
    assert bought["economy"]["mission_shells"] == 5

    bought_again = studio.purchase_item(user_id, "studio_cat")
    assert bought_again["already_owned"] is True
    assert bought_again["economy"]["mission_shells"] == 5

    # Save custom permanent layout + transforms + free-placed wall frame + publish room
    saved = studio.save_room_state(
        user_id,
        "RAY",
        {
            "room_name": "RAY MIDNIGHT",
            "room_theme": "room_wood",
            "lighting_mood": "emerald",
            "kkiri_id": "kkiri_classic",
            "kkiri_pos": {"x": 0.52, "y": 0.85, "scale": 1.1, "flipX": True},
            "placed_items": [
                {"uid": "cat1", "itemId": "studio_cat", "x": 0.44, "y": 0.72, "scale": 1.0, "flipX": False, "flipY": True, "rotation": 90},
                # Unowned item must be stripped silently for non-admin
                {"uid": "hack1", "itemId": "reel_tape", "x": 0.6, "y": 0.7, "scale": 1.0, "flipX": False},
            ],
            "wall_frames": [{"slot": 0, "title": "First EP", "memo": "2026", "coverDataUrl": None, "x": 0.25, "y": 0.38, "scale": 1.2}],
            "is_public": True,
        },
    )
    assert saved["room"]["room_name"] == "RAY MIDNIGHT"
    assert [it["itemId"] for it in saved["room"]["placed_items"]] == ["studio_cat"]
    assert saved["room"]["placed_items"][0]["flipY"] is True
    assert saved["room"]["placed_items"][0]["rotation"] == 90
    assert saved["room"]["wall_frames"][0]["x"] == 0.25
    assert saved["room"]["wall_frames"][0]["scale"] == 1.2

    # Public gallery & visitor heart toggle
    pub = studio.list_public_rooms(viewer_user_id=other_id)
    assert len(pub) == 1
    assert pub[0]["room_name"] == "RAY MIDNIGHT"
    assert pub[0]["hearted_by_me"] is False

    h1 = studio.toggle_heart(user_id, other_id)
    assert h1 == {"owner_id": user_id, "hearted": True, "heart_count": 1}
    h2 = studio.toggle_heart(user_id, other_id)
    assert h2 == {"owner_id": user_id, "hearted": False, "heart_count": 0}


def test_public_studio_rooms_api_requires_auth(tmp_path: Path, monkeypatch) -> None:
    from fastapi.testclient import TestClient
    from app.api import hub_routes
    from app.main import app

    studio = StudioRoomStore(db_path=tmp_path / "studio_api.sqlite3")
    monkeypatch.setattr(hub_routes, "STUDIO_ROOMS", studio)

    async def fake_verify(token: str | None):
        if token == "valid-token":
            return {"id": "viewer-1", "email": "viewer@kkiri.app"}
        return None

    monkeypatch.setattr(hub_routes, "verify_supabase_access_token", fake_verify)

    client = TestClient(app)
    res_unauth = client.get("/api/hub/studio-room/public")
    assert res_unauth.status_code == 401

    res_auth = client.get(
        "/api/hub/studio-room/public",
        headers={"Authorization": "Bearer valid-token"},
    )
    assert res_auth.status_code == 200
    assert res_auth.json() == {"rooms": []}


def test_publish_studio_grants_free_ai_cover_voucher_and_refund_restores(
    tmp_path: Path, monkeypatch
) -> None:
    econ = HubEconomyStore(db_path=tmp_path / "econ_voucher.sqlite3")
    studio = StudioRoomStore(db_path=tmp_path / "studio_voucher.sqlite3")
    monkeypatch.setattr("app.core.studio_room.HUB_ECONOMY", econ)

    uid = "voucher-user-1"
    # User starts with 0 shells and no voucher
    status0 = econ.get_status(uid)
    assert status0["mission_shells"] == 0
    assert status0["daily_pass"]["cover_free_vouchers"] == 0
    assert status0["daily_pass"]["studio_cover_event_claimed"] is False

    # Saving private room does NOT grant voucher
    priv_res = studio.save_room_state(
        uid,
        "VOUCHER",
        {
            "room_name": "PRIVATE LAB",
            "room_theme": "room_neon",
            "placed_items": [
                {"uid": "d1", "itemId": "desk_midi", "x": 0.4, "y": 0.78, "scale": 1.0, "flipX": False}
            ],
            "is_public": False,
        },
    )
    assert priv_res["event_voucher_newly_granted"] is False

    # Publishing decorated room grants 1 free AI cover voucher once (idempotent!)
    pub1 = studio.save_room_state(
        uid,
        "VOUCHER",
        {
            "room_name": "PUBLIC LAB",
            "room_theme": "room_neon",
            "placed_items": [
                {"uid": "d1", "itemId": "desk_midi", "x": 0.4, "y": 0.78, "scale": 1.0, "flipX": False}
            ],
            "is_public": True,
        },
    )
    assert pub1["event_voucher_newly_granted"] is True
    assert pub1["economy"]["daily_pass"]["cover_free_vouchers"] == 1
    assert pub1["economy"]["daily_pass"]["studio_cover_event_claimed"] is True

    # Saving again is strictly idempotent
    pub2 = studio.save_room_state(
        uid,
        "VOUCHER",
        {
            "room_name": "PUBLIC LAB 2",
            "room_theme": "room_neon",
            "placed_items": [
                {"uid": "d1", "itemId": "desk_midi", "x": 0.4, "y": 0.78, "scale": 1.0, "flipX": False}
            ],
            "is_public": True,
        },
    )
    assert pub2["event_voucher_newly_granted"] is False

    # User with 0 shells can generate 1 album cover using event_voucher!
    consumed = econ.consume_feature(uid, "album_cover")
    assert consumed["allowed"] is True
    assert consumed["used_source"] == "event_voucher"
    assert consumed["shells_spent"] == 0
    assert consumed["economy"]["daily_pass"]["cover_free_vouchers"] == 0

    # Refunding with refund_voucher=True restores the free voucher cleanly
    refunded = econ.refund_feature(uid, "album_cover", 0, refund_voucher=True)
    assert refunded["refunded"] is True
    assert refunded["economy"]["daily_pass"]["cover_free_vouchers"] == 1


def test_studio_batch_purchase_atomic_and_deduplicated(tmp_path: Path, monkeypatch) -> None:
    import pytest
    from app.core.hub_economy import EconomyError

    econ = HubEconomyStore(db_path=tmp_path / "econ_batch.sqlite3")
    studio = StudioRoomStore(db_path=tmp_path / "studio_batch.sqlite3")
    monkeypatch.setattr("app.core.studio_room.HUB_ECONOMY", econ)

    uid = "batch-user-1"
    # Give only 2 shells (short for monitor_speaker(1) + cozy_armchair(2) = 3)
    econ.complete_mission(uid, "attendance")
    econ.complete_mission(uid, "single_analysis")
    assert econ.get_status(uid)["mission_shells"] == 2

    with pytest.raises(EconomyError) as exc:
        studio.purchase_items(uid, ["monitor_speaker", "monitor_speaker", "cozy_armchair"])
    assert exc.value.code == "insufficient_shells"
    assert exc.value.status_code == 402
    assert econ.get_status(uid)["mission_shells"] == 2
    owned_after_fail = studio.get_room_state(uid, "BATCH")["owned_item_ids"]
    assert "monitor_speaker" not in owned_after_fail
    assert "cozy_armchair" not in owned_after_fail

    # Grant 1 more shell (total 3) and buy deduplicated batch (1 + 2 = 3, NOT 4!)
    econ.complete_mission(uid, "rhyme_checker")
    assert econ.get_status(uid)["mission_shells"] == 3

    bought = studio.purchase_items(uid, ["monitor_speaker", "monitor_speaker", "cozy_armchair"])
    assert bought["purchased_item_ids"] == ["monitor_speaker", "cozy_armchair"]
    assert bought["shells_spent"] == 3
    assert bought["economy"]["mission_shells"] == 0
    assert "monitor_speaker" in bought["owned_item_ids"]
    assert "cozy_armchair" in bought["owned_item_ids"]

    # Re-calling batch with already-owned items charges 0
    repeat = studio.purchase_items(uid, ["monitor_speaker", "cozy_armchair"])
    assert repeat["purchased_item_ids"] == []
    assert repeat["shells_spent"] == 0


def test_fine_rotation_and_parent_uid_sanitization(tmp_path: Path, monkeypatch) -> None:
    econ = HubEconomyStore(db_path=tmp_path / "econ_rot.sqlite3")
    studio = StudioRoomStore(db_path=tmp_path / "studio_rot.sqlite3")
    monkeypatch.setattr("app.core.studio_room.HUB_ECONOMY", econ)

    uid = "rot-user-1"
    econ.complete_mission(uid, "attendance")
    econ.complete_mission(uid, "single_analysis")
    econ.complete_mission(uid, "rhyme_checker")
    econ.complete_mission(uid, "community_activity")
    studio.purchase_items(uid, ["monitor_speaker", "sunset_orb"])

    saved = studio.save_room_state(
        uid,
        "ROT",
        {
            "room_name": "ROT TEST",
            "room_theme": "room_neon",
            "lighting_mood": "warm",
            "kkiri_id": "kkiri_classic",
            "kkiri_pos": {"x": 0.5, "y": 0.85, "scale": 1.0, "flipX": False},
            "placed_items": [
                {"uid": "desk1", "itemId": "desk_midi", "x": 0.4, "y": 0.78, "scale": 1.0, "flipX": False, "rotation": 17},
                {"uid": "spk1", "itemId": "monitor_speaker", "x": 0.4, "y": 0.78, "scale": 1.0, "flipX": False, "rotation": 270, "parentUid": "desk1"},
                {"uid": "orb1", "itemId": "sunset_orb", "x": 0.6, "y": 0.78, "scale": 1.0, "flipX": False, "rotation": 0, "parentUid": "missing_uid"},
            ],
            "wall_frames": [],
            "is_public": False,
        },
    )
    by_uid = {it["uid"]: it for it in saved["room"]["placed_items"]}
    assert by_uid["desk1"]["rotation"] == 17
    assert by_uid["desk1"]["parentUid"] is None
    assert by_uid["spk1"]["rotation"] == -90
    assert by_uid["spk1"]["parentUid"] == "desk1"
    assert by_uid["orb1"]["parentUid"] is None


def test_sign_link_persistence_and_allowlist(tmp_path: Path, monkeypatch) -> None:
    econ = HubEconomyStore(db_path=tmp_path / "econ_link.sqlite3")
    studio = StudioRoomStore(db_path=tmp_path / "studio_link.sqlite3")
    monkeypatch.setattr("app.core.studio_room.HUB_ECONOMY", econ)

    uid = "link-user-1"
    saved = studio.save_room_state(
        uid,
        "LINK",
        {
            "room_name": "LINK STUDIO",
            "room_theme": "room_neon",
            "lighting_mood": "warm",
            "kkiri_id": "kkiri_classic",
            "kkiri_pos": {"x": 0.5, "y": 0.85, "scale": 1.0, "flipX": False},
            "placed_items": [],
            "wall_frames": [],
            "sign_link": "youtu.be/dQw4w9WgXcQ",
            "is_public": True,
        },
    )
    assert saved["room"]["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"
    assert "signLink" not in saved["room"]["kkiri_pos"]

    loaded = studio.get_room_state(uid, "LINK")
    assert loaded["room"]["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"
    assert "signLink" not in loaded["room"]["kkiri_pos"]

    # Omitting sign_link preserves existing value
    kept = studio.save_room_state(uid, "LINK", {"room_name": "LINK STUDIO 2"})
    assert kept["room"]["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"

    # Public listing exposes sign_link cleanly
    pub = studio.list_public_rooms()
    assert len(pub) == 1
    assert pub[0]["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"
    assert "signLink" not in pub[0]["kkiri_pos"]

    # Disallowed URL is stripped to None
    cleared = studio.save_room_state(uid, "LINK", {"sign_link": "https://evil.com/x"})
    assert cleared["room"]["sign_link"] is None


def test_flat_economy_prices_match_catalog() -> None:
    from app.core.studio_room import STUDIO_CATALOG_ITEMS

    assert STUDIO_CATALOG_ITEMS["room_loft"]["cost"] == 4
    assert STUDIO_CATALOG_ITEMS["room_sunlight"]["cost"] == 4
    assert STUDIO_CATALOG_ITEMS["room_rooftop"]["cost"] == 4
    assert STUDIO_CATALOG_ITEMS["room_rehearsal"]["cost"] == 4
    assert STUDIO_CATALOG_ITEMS["studio_cat"]["cost"] == 1
    assert STUDIO_CATALOG_ITEMS["monitor_speaker"]["cost"] == 1
    assert STUDIO_CATALOG_ITEMS["cozy_armchair"]["cost"] == 2
    assert STUDIO_CATALOG_ITEMS["turntable_console"]["cost"] == 2


def test_new_free_assets_auto_granted_and_stack_persist(tmp_path: Path, monkeypatch) -> None:
    econ = HubEconomyStore(db_path=tmp_path / "econ_free.sqlite3")
    studio = StudioRoomStore(db_path=tmp_path / "studio_free.sqlite3")
    monkeypatch.setattr("app.core.studio_room.HUB_ECONOMY", econ)

    uid = "free-user-1"
    state = studio.get_room_state(uid, "FREE")
    for item_id in ("room_snowy_night", "xmas_tree", "producer_desk", "kkiri_mug", "daw_laptop"):
        assert item_id in state["owned_item_ids"]

    saved = studio.save_room_state(
        uid,
        "FREE",
        {
            "room_theme": "room_snowy_night",
            "placed_items": [
                {"uid": "pdesk1", "itemId": "producer_desk", "x": 0.4, "y": 0.78, "scale": 1.0, "flipX": False},
                {"uid": "laptop1", "itemId": "daw_laptop", "x": 0.4, "y": 0.78, "scale": 1.0, "flipX": False, "parentUid": "pdesk1"},
            ],
        },
    )
    assert saved["room"]["room_theme"] == "room_snowy_night"
    by_uid = {it["uid"]: it for it in saved["room"]["placed_items"]}
    assert set(by_uid.keys()) == {"pdesk1", "laptop1"}
    assert by_uid["laptop1"]["parentUid"] == "pdesk1"


def test_studio_room_http_put_get_roundtrip_persists_all_fields(
    tmp_path: Path, monkeypatch
) -> None:
    from fastapi.testclient import TestClient
    from app.api import hub_routes
    from app.main import app

    econ = HubEconomyStore(db_path=tmp_path / "econ_http.sqlite3")
    studio = StudioRoomStore(db_path=tmp_path / "studio_http.sqlite3")
    monkeypatch.setattr("app.core.studio_room.HUB_ECONOMY", econ)
    monkeypatch.setattr(hub_routes, "STUDIO_ROOMS", studio)
    monkeypatch.setattr(hub_routes.HUB_RATE_LIMITER, "check", lambda _key: (True, 0))

    async def fake_verify(token: str | None):
        if token == "user-token":
            return {
                "id": "http-user-1",
                "email": "artist@kkiri.app",
                "user_metadata": {"display_name": "HTTP_ARTIST"},
            }
        return None

    monkeypatch.setattr(hub_routes, "verify_supabase_access_token", fake_verify)
    headers = {"Authorization": "Bearer user-token"}
    client = TestClient(app)

    # 1. Save full room payload including sign_link, stacking, fine rotation, wall frame
    r_put = client.put(
        "/api/hub/studio-room",
        headers=headers,
        json={
            "room_name": "SNOWY LAB",
            "room_theme": "room_snowy_night",
            "lighting_mood": "emerald",
            "kkiri_id": "kkiri_classic",
            "kkiri_pos": {"x": 0.52, "y": 0.84, "scale": 1.0, "flipX": False},
            "placed_items": [
                {
                    "uid": "desk1",
                    "itemId": "producer_desk",
                    "x": 0.4,
                    "y": 0.78,
                    "scale": 1.0,
                    "flipX": False,
                    "rotation": 0,
                },
                {
                    "uid": "lap1",
                    "itemId": "daw_laptop",
                    "x": 0.4,
                    "y": 0.78,
                    "scale": 1.0,
                    "flipX": False,
                    "rotation": 17,
                    "parentUid": "desk1",
                },
            ],
            "wall_frames": [
                {"slot": 0, "title": "Single", "memo": "2026", "coverDataUrl": None, "x": 0.62, "y": 0.54, "scale": 1.0}
            ],
            "sign_link": "https://youtu.be/dQw4w9WgXcQ",
            "is_public": True,
        },
    )
    assert r_put.status_code == 200
    saved_room = r_put.json()["room"]
    assert saved_room["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"
    assert "signLink" not in saved_room["kkiri_pos"]
    assert saved_room["room_theme"] == "room_snowy_night"
    by_uid = {it["uid"]: it for it in saved_room["placed_items"]}
    assert by_uid["lap1"]["rotation"] == 17
    assert by_uid["lap1"]["parentUid"] == "desk1"

    # 2. GET /studio-room and /studio-room/public return persisted sign_link & fields
    r_get = client.get("/api/hub/studio-room", headers=headers)
    assert r_get.status_code == 200
    assert r_get.json()["room"]["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"
    assert r_get.json()["room"]["wall_frames"][0]["title"] == "Single"

    r_pub = client.get("/api/hub/studio-room/public", headers=headers)
    assert r_pub.status_code == 200
    assert r_pub.json()["rooms"][0]["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"

    # 3. PUT omitting sign_link preserves existing value
    r_omit = client.put(
        "/api/hub/studio-room",
        headers=headers,
        json={"room_name": "SNOWY LAB V2"},
    )
    assert r_omit.status_code == 200
    assert r_omit.json()["room"]["sign_link"] == "https://youtu.be/dQw4w9WgXcQ"

    # 4. PUT with explicit sign_link=None clears it
    r_clear = client.put(
        "/api/hub/studio-room",
        headers=headers,
        json={"sign_link": None},
    )
    assert r_clear.status_code == 200
    assert r_clear.json()["room"]["sign_link"] is None
