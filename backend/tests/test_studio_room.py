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

    # Purchase studio_cat (5 shells) -> permanent ownership & idempotent double call
    bought = studio.purchase_item(user_id, "studio_cat")
    assert bought["already_owned"] is False
    assert "studio_cat" in bought["owned_item_ids"]
    assert bought["economy"]["mission_shells"] == 1

    bought_again = studio.purchase_item(user_id, "studio_cat")
    assert bought_again["already_owned"] is True
    assert bought_again["economy"]["mission_shells"] == 1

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
    # Give only 3 shells (short for monitor_speaker(2) + cozy_armchair(3) = 5)
    econ.complete_mission(uid, "attendance")
    econ.complete_mission(uid, "single_analysis")
    econ.complete_mission(uid, "rhyme_checker")
    assert econ.get_status(uid)["mission_shells"] == 3

    with pytest.raises(EconomyError) as exc:
        studio.purchase_items(uid, ["monitor_speaker", "monitor_speaker", "cozy_armchair"])
    assert exc.value.code == "insufficient_shells"
    assert exc.value.status_code == 402
    assert econ.get_status(uid)["mission_shells"] == 3
    owned_after_fail = studio.get_room_state(uid, "BATCH")["owned_item_ids"]
    assert "monitor_speaker" not in owned_after_fail
    assert "cozy_armchair" not in owned_after_fail

    # Grant 2 more shells (total 5) and buy deduplicated batch (2 + 3 = 5, NOT 7!)
    econ.complete_mission(uid, "community_activity")
    econ.complete_mission(uid, "release_compile")
    assert econ.get_status(uid)["mission_shells"] == 5

    bought = studio.purchase_items(uid, ["monitor_speaker", "monitor_speaker", "cozy_armchair"])
    assert bought["purchased_item_ids"] == ["monitor_speaker", "cozy_armchair"]
    assert bought["shells_spent"] == 5
    assert bought["economy"]["mission_shells"] == 0
    assert "monitor_speaker" in bought["owned_item_ids"]
    assert "cozy_armchair" in bought["owned_item_ids"]

    # Re-calling batch with already-owned items charges 0
    repeat = studio.purchase_items(uid, ["monitor_speaker", "cozy_armchair"])
    assert repeat["purchased_item_ids"] == []
    assert repeat["shells_spent"] == 0
