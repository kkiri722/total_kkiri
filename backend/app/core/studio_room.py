"""Server-authoritative permanent persistence for Personal Studio Rooms (나만의 작업실).

Stores ONLY lightweight room layouts, unlocked item ownership, wall album metadata,
and visitor hearts. Audio files are NEVER stored (Zero-Retention untouched).
Uses Supabase PostgREST when configured and falls back cleanly to SQLite if local
dev or migration 007 has not been applied yet.
"""

from __future__ import annotations

import json
import logging
import os
import re
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Literal
from urllib.parse import urlsplit

import httpx

from app.config import DATA_DIR
from app.core.hub_economy import EconomyError, HUB_ECONOMY
from app.core.security import get_supabase_config

logger = logging.getLogger(__name__)

MAX_PLACED_ITEMS = 24
MAX_WALL_FRAMES = 3
MAX_COVER_DATA_URL_BYTES = 90_000

UnlockSource = Literal["starter", "shell_shop", "trophy"]

# Server-authoritative catalog matching frontend studioRoomCatalog.ts
STUDIO_CATALOG_ITEMS: dict[str, dict[str, Any]] = {
    # 7 Room Themes
    "room_neon": {"kind": "room", "source": "starter", "cost": 0},
    "room_wood": {"kind": "room", "source": "starter", "cost": 0},
    "room_snowy_night": {"kind": "room", "source": "starter", "cost": 0},
    "room_loft": {"kind": "room", "source": "shell_shop", "cost": 4},
    "room_sunlight": {"kind": "room", "source": "shell_shop", "cost": 4},
    "room_rooftop": {"kind": "room", "source": "shell_shop", "cost": 4},
    "room_rehearsal": {"kind": "room", "source": "shell_shop", "cost": 4},
    # 20 Props (Gear, Cozy, Music, Vibe, Pro) — small: 1 shell, mid/large: 2 shells
    "desk_midi": {"kind": "item", "source": "starter", "cost": 0},
    "rug_emerald": {"kind": "item", "source": "starter", "cost": 0},
    "turntable_console": {"kind": "item", "source": "shell_shop", "cost": 2},
    "monitor_speaker": {"kind": "item", "source": "shell_shop", "cost": 1},
    "lp_crate": {"kind": "item", "source": "shell_shop", "cost": 2},
    "floor_lamp": {"kind": "item", "source": "starter", "cost": 0},
    "monstera_plant": {"kind": "item", "source": "starter", "cost": 0},
    "cozy_armchair": {"kind": "item", "source": "shell_shop", "cost": 2},
    "acoustic_guitar": {"kind": "item", "source": "shell_shop", "cost": 2},
    "analog_synth": {"kind": "item", "source": "shell_shop", "cost": 1},
    "condenser_mic": {"kind": "item", "source": "shell_shop", "cost": 1},
    "coffee_table": {"kind": "item", "source": "shell_shop", "cost": 2},
    "reel_tape": {"kind": "item", "source": "shell_shop", "cost": 1},
    "neon_note": {"kind": "item", "source": "shell_shop", "cost": 1},
    "studio_cat": {"kind": "item", "source": "shell_shop", "cost": 1},
    "rug_boho": {"kind": "item", "source": "shell_shop", "cost": 2},
    "mpc_pad": {"kind": "item", "source": "shell_shop", "cost": 1},
    "guitar_amp": {"kind": "item", "source": "shell_shop", "cost": 2},
    "wall_shelf": {"kind": "item", "source": "shell_shop", "cost": 2},
    "sunset_orb": {"kind": "item", "source": "shell_shop", "cost": 1},
    # 12 Free items (season, desks, desk-top props)
    "xmas_tree": {"kind": "item", "source": "starter", "cost": 0},
    "gift_stack": {"kind": "item", "source": "starter", "cost": 0},
    "snow_globe": {"kind": "item", "source": "starter", "cost": 0},
    "neon_2027": {"kind": "item", "source": "starter", "cost": 0},
    "producer_desk": {"kind": "item", "source": "starter", "cost": 0},
    "record_sideboard": {"kind": "item", "source": "starter", "cost": 0},
    "oak_side_table": {"kind": "item", "source": "starter", "cost": 0},
    "keyboard_stand": {"kind": "item", "source": "starter", "cost": 0},
    "kkiri_mug": {"kind": "item", "source": "starter", "cost": 0},
    "audio_interface": {"kind": "item", "source": "starter", "cost": 0},
    "daw_laptop": {"kind": "item", "source": "starter", "cost": 0},
    "metronome": {"kind": "item", "source": "starter", "cost": 0},
    # 4 Permanent Achievement Trophies
    "trophy_bronze": {"kind": "item", "source": "trophy", "cost": 0},
    "trophy_gold_lp": {"kind": "item", "source": "trophy", "cost": 0},
    "trophy_platinum_lp": {"kind": "item", "source": "trophy", "cost": 0},
    "trophy_emerald_shell": {"kind": "item", "source": "trophy", "cost": 0},
    # 8 Collectible KKIRI Editions + 'none'
    "none": {"kind": "kkiri", "source": "starter", "cost": 0},
    "kkiri_classic": {"kind": "kkiri", "source": "starter", "cost": 0},
    "kkiri_hoodie": {"kind": "kkiri", "source": "shell_shop", "cost": 3},
    "kkiri_indie": {"kind": "kkiri", "source": "shell_shop", "cost": 3},
    "kkiri_dj": {"kind": "kkiri", "source": "shell_shop", "cost": 4},
    "kkiri_artist": {"kind": "kkiri", "source": "shell_shop", "cost": 4},
    "kkiri_engineer": {"kind": "kkiri", "source": "trophy", "cost": 0},
    "kkiri_pajama": {"kind": "kkiri", "source": "trophy", "cost": 0},
    "kkiri_crown": {"kind": "kkiri", "source": "trophy", "cost": 0},
}

STARTER_ITEM_IDS = [
    item_id
    for item_id, meta in STUDIO_CATALOG_ITEMS.items()
    if meta["source"] == "starter" and item_id != "none"
]

VALID_LIGHTING_MOODS = {"warm", "emerald", "dawn", "vintage"}

_SIGN_LINK_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtu.be",
    "soundcloud.com",
    "www.soundcloud.com",
    "m.soundcloud.com",
    "on.soundcloud.com",
}


def _sanitize_sign_link(raw: Any) -> str | None:
    """Allow only clean YouTube / SoundCloud URLs (max 300 chars, no userinfo/port)."""
    if not isinstance(raw, str):
        return None
    trimmed = raw.strip()
    if not trimmed or len(trimmed) > 300:
        return None
    candidate = trimmed if "://" in trimmed else f"https://{trimmed}"
    try:
        parts = urlsplit(candidate)
    except ValueError:
        return None
    if parts.scheme.lower() not in ("http", "https"):
        return None
    if parts.username or parts.password or parts.port is not None:
        return None
    host = (parts.hostname or "").lower()
    if host not in _SIGN_LINK_HOSTS:
        return None
    path = parts.path or ""
    query = f"?{parts.query}" if parts.query else ""
    return f"https://{host}{path}{query}"


_PUBLIC_RRN_RE = re.compile(r"(?<!\d)\d{6}-[1-4]\d{6}(?!\d)")
_PUBLIC_PHONE_RE = re.compile(r"(?<!\d)01[016789]-?\d{3,4}-?\d{4}(?!\d)")
_PUBLIC_PROFANITY_RE = re.compile(
    r"(씨발|시발|병신|개새끼|새끼야|존나|좆|보지|자지|느금마|니애미|엠창)",
    re.IGNORECASE,
)


def _check_public_studio_text(text: str) -> None:
    if not text:
        return
    if _PUBLIC_RRN_RE.search(text) or _PUBLIC_PHONE_RE.search(text):
        raise ValueError("공개 작업실에는 주민등록번호·휴대폰 번호 등 개인정보를 입력할 수 없습니다.")
    if _PUBLIC_PROFANITY_RE.search(text):
        raise ValueError("공개 작업실 문구에 부적절한 표현이 포함되어 있습니다.")


def _is_customized_for_voucher(
    room_name: str,
    room_theme: str,
    placed_items: list[dict[str, Any]],
    wall_frames: list[dict[str, Any]],
) -> bool:
    if len(wall_frames) > 0:
        return True
    if (room_name or "").strip() not in ("", "MY STUDIO"):
        return True
    if room_theme != "room_neon":
        return True
    default_ids = [str(it.get("itemId") or "") for it in DEFAULT_PLACED_ITEMS]
    cur_ids = [str(it.get("itemId") or "") for it in placed_items]
    return cur_ids != default_ids


def _expose_room(room: dict[str, Any]) -> dict[str, Any]:
    """Expose signLink stored inside kkiri_pos JSON as top-level sign_link (zero migration)."""
    out = dict(room)
    kpos = dict(room.get("kkiri_pos") or {})
    sign_link = _sanitize_sign_link(kpos.pop("signLink", None))
    out["kkiri_pos"] = kpos
    out["sign_link"] = sign_link
    return out

DEFAULT_PLACED_ITEMS: list[dict[str, Any]] = [
    {"uid": "starter_rug", "itemId": "rug_emerald", "x": 0.50, "y": 0.83, "scale": 1.0, "flipX": False, "flipY": False, "rotation": 0},
    {"uid": "starter_lamp", "itemId": "floor_lamp", "x": 0.50, "y": 0.70, "scale": 1.0, "flipX": False, "flipY": False, "rotation": 0},
    {"uid": "starter_desk", "itemId": "desk_midi", "x": 0.37, "y": 0.775, "scale": 1.0, "flipX": False, "flipY": False, "rotation": 0},
    {"uid": "starter_plant", "itemId": "monstera_plant", "x": 0.64, "y": 0.775, "scale": 1.0, "flipX": False, "flipY": False, "rotation": 0},
]


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clamp(val: Any, lo: float, hi: float, fallback: float) -> float:
    try:
        f = float(val)
    except (TypeError, ValueError):
        return fallback
    if f != f:  # NaN
        return fallback
    return max(lo, min(hi, f))


def _evaluate_trophy_unlocks(stats: dict[str, int]) -> list[str]:
    total_analyses = int(stats.get("total_analyses") or 0)
    total_actions = int(stats.get("total_actions") or 0)
    longest_streak = int(stats.get("longest_streak") or 0)

    unlocked: list[str] = []
    if total_analyses >= 1:
        unlocked.append("trophy_bronze")
    if total_analyses >= 3:
        unlocked.append("kkiri_engineer")
    if total_actions >= 5:
        unlocked.append("trophy_gold_lp")
    if total_actions >= 15:
        unlocked.append("trophy_platinum_lp")
    if total_actions >= 20:
        unlocked.append("kkiri_crown")
    if longest_streak >= 3:
        unlocked.append("trophy_emerald_shell")
    if longest_streak >= 5:
        unlocked.append("kkiri_pajama")
    return unlocked


def _default_room_row(user_id: str, display_name: str) -> dict[str, Any]:
    now = _utc_iso()
    clean_name = (display_name or "아티스트").strip()[:16] or "아티스트"
    return {
        "user_id": user_id,
        "display_name": clean_name,
        "room_name": f"{clean_name[:12]}'s STUDIO",
        "room_theme": "room_neon",
        "lighting_mood": "warm",
        "kkiri_id": "kkiri_classic",
        "kkiri_pos": {"x": 0.52, "y": 0.85, "scale": 1.0, "flipX": False},
        "placed_items": list(DEFAULT_PLACED_ITEMS),
        "wall_frames": [],
        "is_public": False,
        "heart_count": 0,
        "created_at": now,
        "updated_at": now,
    }


def _sanitize_placed_items(
    raw: Any,
    owned_set: set[str],
    *,
    is_admin: bool,
) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    result: list[dict[str, Any]] = []
    for i, entry in enumerate(raw[:MAX_PLACED_ITEMS]):
        if not isinstance(entry, dict):
            continue
        item_id = str(entry.get("itemId") or "").strip()
        meta = STUDIO_CATALOG_ITEMS.get(item_id)
        if not meta or meta["kind"] != "item":
            continue
        if not is_admin and item_id not in owned_set:
            continue
        uid = str(entry.get("uid") or f"item_{i}_{item_id}")[:48]
        try:
            raw_rot = int(round(float(entry.get("rotation") or 0)))
        except (TypeError, ValueError):
            raw_rot = 0
        rotation = ((raw_rot + 180) % 360) - 180
        raw_parent = entry.get("parentUid")
        parent_uid = str(raw_parent)[:48] if raw_parent else None
        result.append(
            {
                "uid": uid,
                "itemId": item_id,
                "x": round(_clamp(entry.get("x"), 0.05, 0.95, 0.5), 4),
                "y": round(_clamp(entry.get("y"), 0.12, 0.97, 0.76), 4),
                "scale": round(_clamp(entry.get("scale"), 0.55, 1.8, 1.0), 3),
                "flipX": bool(entry.get("flipX", False)),
                "flipY": bool(entry.get("flipY", False)),
                "rotation": rotation,
                "parentUid": parent_uid,
            }
        )
    by_uid = {r["uid"]: r for r in result}
    for r in result:
        puid = r.get("parentUid")
        if not puid or puid == r["uid"]:
            r["parentUid"] = None
            continue
        parent = by_uid.get(puid)
        if not parent or parent.get("parentUid"):
            r["parentUid"] = None
    return result


def _sanitize_wall_frames(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    result: list[dict[str, Any]] = []
    seen_slots: set[int] = set()
    for entry in raw[:MAX_WALL_FRAMES]:
        if not isinstance(entry, dict):
            continue
        try:
            slot = int(entry.get("slot", 0))
        except (TypeError, ValueError):
            continue
        if slot not in (0, 1, 2) or slot in seen_slots:
            continue
        cover = entry.get("coverDataUrl")
        clean_cover: str | None = None
        if isinstance(cover, str):
            trimmed = cover.strip()
            if (
                trimmed.startswith("data:image/")
                and len(trimmed.encode("utf-8")) <= MAX_COVER_DATA_URL_BYTES
            ):
                clean_cover = trimmed
        title = str(entry.get("title") or "").strip()[:30]
        memo = str(entry.get("memo") or "").strip()[:60]
        if not clean_cover and not title:
            continue
        seen_slots.add(slot)
        frame_obj: dict[str, Any] = {
            "slot": slot,
            "title": title,
            "memo": memo,
            "coverDataUrl": clean_cover,
        }
        if entry.get("x") is not None:
            frame_obj["x"] = round(_clamp(entry.get("x"), 0.08, 0.92, 0.65), 4)
        if entry.get("y") is not None:
            frame_obj["y"] = round(_clamp(entry.get("y"), 0.14, 0.72, 0.45), 4)
        if entry.get("scale") is not None:
            frame_obj["scale"] = round(_clamp(entry.get("scale"), 0.55, 1.8, 1.0), 3)
        result.append(frame_obj)
    return result


class _StudioSqliteRepo:
    def __init__(self, db_path: Path) -> None:
        self.db_path = db_path
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), isolation_level=None, timeout=10.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        conn = self._connect()
        try:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS user_studio_rooms (
                    user_id TEXT PRIMARY KEY,
                    display_name TEXT NOT NULL,
                    room_name TEXT NOT NULL,
                    room_theme TEXT NOT NULL,
                    lighting_mood TEXT NOT NULL,
                    kkiri_id TEXT NOT NULL,
                    kkiri_pos TEXT NOT NULL,
                    placed_items TEXT NOT NULL,
                    wall_frames TEXT NOT NULL,
                    is_public INTEGER NOT NULL DEFAULT 0,
                    heart_count INTEGER NOT NULL DEFAULT 0,
                    created_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS user_studio_inventory (
                    user_id TEXT NOT NULL,
                    item_id TEXT NOT NULL,
                    source TEXT NOT NULL,
                    unlocked_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, item_id)
                );
                CREATE TABLE IF NOT EXISTS studio_room_hearts (
                    room_owner_id TEXT NOT NULL,
                    visitor_id TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (room_owner_id, visitor_id)
                );
                """
            )
        finally:
            conn.close()

    def _row_to_room(self, row: sqlite3.Row) -> dict[str, Any]:
        return {
            "user_id": row["user_id"],
            "display_name": row["display_name"],
            "room_name": row["room_name"],
            "room_theme": row["room_theme"],
            "lighting_mood": row["lighting_mood"],
            "kkiri_id": row["kkiri_id"],
            "kkiri_pos": json.loads(row["kkiri_pos"] or "{}"),
            "placed_items": json.loads(row["placed_items"] or "[]"),
            "wall_frames": json.loads(row["wall_frames"] or "[]"),
            "is_public": bool(row["is_public"]),
            "heart_count": int(row["heart_count"] or 0),
            "created_at": row["created_at"],
            "updated_at": row["updated_at"],
        }

    def get_room(self, user_id: str) -> dict[str, Any] | None:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT * FROM user_studio_rooms WHERE user_id = ?", (user_id,)
            ).fetchone()
            return self._row_to_room(row) if row else None
        finally:
            conn.close()

    def upsert_room(self, room: dict[str, Any]) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO user_studio_rooms (
                    user_id, display_name, room_name, room_theme, lighting_mood,
                    kkiri_id, kkiri_pos, placed_items, wall_frames,
                    is_public, heart_count, created_at, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    display_name = excluded.display_name,
                    room_name = excluded.room_name,
                    room_theme = excluded.room_theme,
                    lighting_mood = excluded.lighting_mood,
                    kkiri_id = excluded.kkiri_id,
                    kkiri_pos = excluded.kkiri_pos,
                    placed_items = excluded.placed_items,
                    wall_frames = excluded.wall_frames,
                    is_public = excluded.is_public,
                    heart_count = excluded.heart_count,
                    updated_at = excluded.updated_at
                """,
                (
                    room["user_id"],
                    room["display_name"],
                    room["room_name"],
                    room["room_theme"],
                    room["lighting_mood"],
                    room["kkiri_id"],
                    json.dumps(room["kkiri_pos"]),
                    json.dumps(room["placed_items"]),
                    json.dumps(room["wall_frames"]),
                    1 if room.get("is_public") else 0,
                    int(room.get("heart_count") or 0),
                    room["created_at"],
                    room["updated_at"],
                ),
            )
        finally:
            conn.close()

    def list_inventory(self, user_id: str) -> list[str]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT item_id FROM user_studio_inventory WHERE user_id = ?",
                (user_id,),
            ).fetchall()
            return [str(r["item_id"]) for r in rows]
        finally:
            conn.close()

    def add_inventory_item(self, user_id: str, item_id: str, source: UnlockSource) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT OR IGNORE INTO user_studio_inventory (user_id, item_id, source, unlocked_at)
                VALUES (?, ?, ?, ?)
                """,
                (user_id, item_id, source, _utc_iso()),
            )
        finally:
            conn.close()

    def list_public_rooms(self, limit: int = 12) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                """
                SELECT * FROM user_studio_rooms
                WHERE is_public = 1
                ORDER BY heart_count DESC, updated_at DESC
                LIMIT ?
                """,
                (max(1, min(30, limit)),),
            ).fetchall()
            return [self._row_to_room(r) for r in rows]
        finally:
            conn.close()

    def list_hearted_owner_ids(self, visitor_id: str) -> set[str]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT room_owner_id FROM studio_room_hearts WHERE visitor_id = ?",
                (visitor_id,),
            ).fetchall()
            return {str(r["room_owner_id"]) for r in rows}
        finally:
            conn.close()

    def toggle_heart(self, owner_id: str, visitor_id: str) -> tuple[bool, int]:
        conn = self._connect()
        try:
            existing = conn.execute(
                "SELECT 1 FROM studio_room_hearts WHERE room_owner_id = ? AND visitor_id = ?",
                (owner_id, visitor_id),
            ).fetchone()
            if existing:
                conn.execute(
                    "DELETE FROM studio_room_hearts WHERE room_owner_id = ? AND visitor_id = ?",
                    (owner_id, visitor_id),
                )
                hearted = False
            else:
                conn.execute(
                    "INSERT INTO studio_room_hearts (room_owner_id, visitor_id, created_at) VALUES (?, ?, ?)",
                    (owner_id, visitor_id, _utc_iso()),
                )
                hearted = True
            cnt = int(
                conn.execute(
                    "SELECT COUNT(*) AS c FROM studio_room_hearts WHERE room_owner_id = ?",
                    (owner_id,),
                ).fetchone()["c"]
            )
            conn.execute(
                "UPDATE user_studio_rooms SET heart_count = ? WHERE user_id = ?",
                (cnt, owner_id),
            )
            return hearted, cnt
        finally:
            conn.close()


class _MissingStudioTablesError(Exception):
    """Raised when migration 007_personal_studio_rooms.sql has not been applied yet."""


class _StudioSupabaseRepo:
    def __init__(self, supabase_url: str, service_role_key: str) -> None:
        self.base_url = f"{supabase_url.rstrip('/')}/rest/v1"
        self.headers = {
            "apikey": service_role_key,
            "Content-Type": "application/json",
        }
        if not service_role_key.startswith("sb_secret_"):
            self.headers["Authorization"] = f"Bearer {service_role_key}"
        self._client = httpx.Client(timeout=10.0)

    def _request(
        self,
        method: str,
        table: str,
        *,
        params: dict[str, str] | None = None,
        json_body: Any = None,
        prefer: str | None = None,
    ) -> Any:
        headers = dict(self.headers)
        if prefer:
            headers["Prefer"] = prefer
        resp = self._client.request(
            method,
            f"{self.base_url}/{table}",
            params=params,
            json=json_body,
            headers=headers,
        )
        if resp.status_code in (404,) or (
            resp.status_code == 400 and ("42P01" in resp.text or "PGRST205" in resp.text)
        ):
            raise _MissingStudioTablesError(resp.text)
        if resp.status_code >= 400:
            raise RuntimeError(f"Supabase studio error ({resp.status_code}): {resp.text[:240]}")
        if not resp.text:
            return None
        return resp.json()

    def get_room(self, user_id: str) -> dict[str, Any] | None:
        rows = self._request(
            "GET",
            "user_studio_rooms",
            params={"user_id": f"eq.{user_id}", "select": "*", "limit": "1"},
        )
        return rows[0] if isinstance(rows, list) and rows else None

    def upsert_room(self, room: dict[str, Any]) -> None:
        self._request(
            "POST",
            "user_studio_rooms",
            params={"on_conflict": "user_id"},
            json_body=room,
            prefer="resolution=merge-duplicates,return=minimal",
        )

    def list_inventory(self, user_id: str) -> list[str]:
        rows = self._request(
            "GET",
            "user_studio_inventory",
            params={"user_id": f"eq.{user_id}", "select": "item_id"},
        )
        return [str(r["item_id"]) for r in rows] if isinstance(rows, list) else []

    def add_inventory_item(self, user_id: str, item_id: str, source: UnlockSource) -> None:
        self._request(
            "POST",
            "user_studio_inventory",
            params={"on_conflict": "user_id,item_id"},
            json_body={
                "user_id": user_id,
                "item_id": item_id,
                "source": source,
                "unlocked_at": _utc_iso(),
            },
            prefer="resolution=ignore-duplicates,return=minimal",
        )

    def add_inventory_items_batch(
        self, user_id: str, item_ids: list[str], source: UnlockSource
    ) -> None:
        if not item_ids:
            return
        ts = _utc_iso()
        rows = [
            {
                "user_id": user_id,
                "item_id": iid,
                "source": source,
                "unlocked_at": ts,
            }
            for iid in item_ids
        ]
        try:
            self._request(
                "POST",
                "user_studio_inventory",
                params={"on_conflict": "user_id,item_id"},
                json_body=rows,
                prefer="resolution=ignore-duplicates,return=minimal",
            )
        except Exception:
            for iid in item_ids:
                self.add_inventory_item(user_id, iid, source)

    def list_blocked_user_ids(self, viewer_user_id: str) -> set[str]:
        try:
            rows = self._request(
                "GET",
                "community_user_blocks",
                params={"blocker_id": f"eq.{viewer_user_id}", "select": "blocked_id"},
            )
            return {str(r["blocked_id"]) for r in rows if r.get("blocked_id")} if isinstance(rows, list) else set()
        except Exception:
            return set()

    def list_public_rooms(self, limit: int = 12) -> list[dict[str, Any]]:
        rows = self._request(
            "GET",
            "user_studio_rooms",
            params={
                "is_public": "eq.true",
                "select": "*",
                "order": "heart_count.desc,updated_at.desc",
                "limit": str(max(1, min(30, limit))),
            },
        )
        return list(rows) if isinstance(rows, list) else []

    def list_hearted_owner_ids(self, visitor_id: str) -> set[str]:
        rows = self._request(
            "GET",
            "studio_room_hearts",
            params={"visitor_id": f"eq.{visitor_id}", "select": "room_owner_id"},
        )
        return {str(r["room_owner_id"]) for r in rows} if isinstance(rows, list) else set()

    def toggle_heart(self, owner_id: str, visitor_id: str) -> tuple[bool, int]:
        rows = self._request(
            "GET",
            "studio_room_hearts",
            params={
                "room_owner_id": f"eq.{owner_id}",
                "visitor_id": f"eq.{visitor_id}",
                "select": "room_owner_id",
                "limit": "1",
            },
        )
        if isinstance(rows, list) and rows:
            self._request(
                "DELETE",
                "studio_room_hearts",
                params={
                    "room_owner_id": f"eq.{owner_id}",
                    "visitor_id": f"eq.{visitor_id}",
                },
                prefer="return=minimal",
            )
            hearted = False
        else:
            self._request(
                "POST",
                "studio_room_hearts",
                params={"on_conflict": "room_owner_id,visitor_id"},
                json_body={
                    "room_owner_id": owner_id,
                    "visitor_id": visitor_id,
                    "created_at": _utc_iso(),
                },
                prefer="resolution=ignore-duplicates,return=minimal",
            )
            hearted = True

        all_hearts = self._request(
            "GET",
            "studio_room_hearts",
            params={"room_owner_id": f"eq.{owner_id}", "select": "visitor_id"},
        )
        cnt = len(all_hearts) if isinstance(all_hearts, list) else 0
        self._request(
            "PATCH",
            "user_studio_rooms",
            params={"user_id": f"eq.{owner_id}"},
            json_body={"heart_count": cnt, "updated_at": _utc_iso()},
            prefer="return=minimal",
        )
        return hearted, cnt


class StudioRoomStore:
    def __init__(self, db_path: Path | None = None) -> None:
        default_path = os.getenv("KKIRI_STUDIO_ROOM_DB", "").strip()
        self.db_path = db_path or (
            Path(default_path) if default_path else DATA_DIR / "studio_rooms.sqlite3"
        )
        self._explicit_db_path = db_path is not None
        self._lock = threading.Lock()
        self._user_locks = [threading.Lock() for _ in range(64)]
        self._sqlite_repo = _StudioSqliteRepo(self.db_path)
        self._supabase_repo: _StudioSupabaseRepo | None = None
        self._supabase_tables_missing = False

    def _op_lock(self, user_id: str) -> threading.Lock:
        repo, backend = self._repo()
        if backend == "supabase" and isinstance(repo, _StudioSupabaseRepo):
            return self._user_locks[hash(user_id) % 64]
        return self._lock

    def _repo(self) -> tuple[_StudioSupabaseRepo | _StudioSqliteRepo, str]:
        if self._explicit_db_path or self._supabase_tables_missing:
            return self._sqlite_repo, "sqlite"
        service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        if not service_role_key:
            return self._sqlite_repo, "sqlite"
        if self._supabase_repo is None:
            supabase_url, _ = get_supabase_config()
            self._supabase_repo = _StudioSupabaseRepo(supabase_url, service_role_key)
        return self._supabase_repo, "supabase"

    def _with_fallback(self, fn):
        repo, backend = self._repo()
        try:
            return fn(repo), backend
        except _MissingStudioTablesError:
            self._supabase_tables_missing = True
            logger.warning(
                "Personal studio tables missing in Supabase; run 007_personal_studio_rooms.sql. Falling back cleanly to SQLite."
            )
            return fn(self._sqlite_repo), "sqlite"

    def _ensure_owned_and_trophies(
        self, repo: _StudioSupabaseRepo | _StudioSqliteRepo, user_id: str, stats: dict[str, int]
    ) -> tuple[list[str], list[str]]:
        owned = set(repo.list_inventory(user_id))
        missing_starters = [sid for sid in STARTER_ITEM_IDS if sid not in owned]
        if missing_starters:
            batch_fn = getattr(repo, "add_inventory_items_batch", None)
            if callable(batch_fn):
                batch_fn(user_id, missing_starters, "starter")
            else:
                for sid in missing_starters:
                    repo.add_inventory_item(user_id, sid, "starter")
            owned.update(missing_starters)

        earned_trophies = _evaluate_trophy_unlocks(stats)
        newly_unlocked: list[str] = []
        missing_trophies = [tid for tid in earned_trophies if tid not in owned]
        if missing_trophies:
            batch_fn = getattr(repo, "add_inventory_items_batch", None)
            if callable(batch_fn):
                batch_fn(user_id, missing_trophies, "trophy")
            else:
                for tid in missing_trophies:
                    repo.add_inventory_item(user_id, tid, "trophy")
            owned.update(missing_trophies)
            newly_unlocked.extend(missing_trophies)
        return sorted(owned), newly_unlocked

    def get_room_state(
        self, user_id: str, display_name: str, *, is_admin: bool = False
    ) -> dict[str, Any]:
        stats = HUB_ECONOMY.get_lifetime_activity_stats(user_id)
        with self._op_lock(user_id):
            def _op(repo):
                owned, newly_unlocked = self._ensure_owned_and_trophies(repo, user_id, stats)
                room = repo.get_room(user_id)
                if not room:
                    room = _default_room_row(user_id, display_name)
                    repo.upsert_room(room)
                return room, owned, newly_unlocked

            (room, owned, newly_unlocked), backend = self._with_fallback(_op)
        if is_admin:
            owned = sorted(k for k in STUDIO_CATALOG_ITEMS.keys() if k != "none")
        return {
            "room": _expose_room(room),
            "owned_item_ids": owned,
            "stats": stats,
            "newly_unlocked_trophy_ids": newly_unlocked,
            "persisted_to": backend,
        }

    def save_room_state(
        self,
        user_id: str,
        display_name: str,
        payload: dict[str, Any],
        *,
        is_admin: bool = False,
    ) -> dict[str, Any]:
        stats = HUB_ECONOMY.get_lifetime_activity_stats(user_id)
        with self._op_lock(user_id):
            def _op(repo):
                owned_list, _ = self._ensure_owned_and_trophies(repo, user_id, stats)
                owned_set = set(owned_list)
                existing = repo.get_room(user_id) or _default_room_row(user_id, display_name)

                raw_theme = str(payload.get("room_theme") or existing["room_theme"]).strip()
                theme_meta = STUDIO_CATALOG_ITEMS.get(raw_theme)
                if (
                    not theme_meta
                    or theme_meta["kind"] != "room"
                    or (not is_admin and raw_theme not in owned_set)
                ):
                    raw_theme = existing["room_theme"]

                mood = str(payload.get("lighting_mood") or existing["lighting_mood"]).strip()
                if mood not in VALID_LIGHTING_MOODS:
                    mood = "warm"

                kkiri_id = str(payload.get("kkiri_id") or existing["kkiri_id"]).strip()
                kkiri_meta = STUDIO_CATALOG_ITEMS.get(kkiri_id)
                if (
                    not kkiri_meta
                    or kkiri_meta["kind"] != "kkiri"
                    or (kkiri_id != "none" and not is_admin and kkiri_id not in owned_set)
                ):
                    kkiri_id = existing["kkiri_id"]

                raw_kpos = payload.get("kkiri_pos") or existing["kkiri_pos"]
                # Persist signLink inside kkiri_pos JSON to avoid a DB schema migration
                if "sign_link" in payload:
                    sign_link = _sanitize_sign_link(payload.get("sign_link"))
                else:
                    sign_link = _sanitize_sign_link(
                        (existing.get("kkiri_pos") or {}).get("signLink")
                    )
                kkiri_pos: dict[str, Any] = {
                    "x": round(_clamp(raw_kpos.get("x"), 0.05, 0.95, 0.52), 4),
                    "y": round(_clamp(raw_kpos.get("y"), 0.45, 0.97, 0.79), 4),
                    "scale": round(_clamp(raw_kpos.get("scale"), 0.65, 1.5, 1.0), 3),
                    "flipX": bool(raw_kpos.get("flipX", False)),
                }
                if sign_link:
                    kkiri_pos["signLink"] = sign_link

                room_name = str(payload.get("room_name") or existing["room_name"]).strip()[:24]
                if not room_name:
                    room_name = "MY STUDIO"

                clean_display = (display_name or existing.get("display_name") or "아티스트").strip()[:16]
                placed = _sanitize_placed_items(
                    payload.get("placed_items"), owned_set, is_admin=is_admin
                )
                frames = _sanitize_wall_frames(payload.get("wall_frames"))
                is_public = bool(payload.get("is_public", existing.get("is_public", False)))

                if is_public:
                    try:
                        _check_public_studio_text(room_name)
                        for fr in frames:
                            _check_public_studio_text(str(fr.get("title") or ""))
                            _check_public_studio_text(str(fr.get("memo") or ""))
                    except ValueError as ve:
                        raise EconomyError("unsafe_public_content", str(ve), 400) from ve

                updated = {
                    "user_id": user_id,
                    "display_name": clean_display,
                    "room_name": room_name,
                    "room_theme": raw_theme,
                    "lighting_mood": mood,
                    "kkiri_id": kkiri_id,
                    "kkiri_pos": kkiri_pos,
                    "placed_items": placed,
                    "wall_frames": frames,
                    "is_public": is_public,
                    "heart_count": int(existing.get("heart_count") or 0),
                    "created_at": existing.get("created_at") or _utc_iso(),
                    "updated_at": _utc_iso(),
                }
                repo.upsert_room(updated)
                return updated, owned_list

            (updated, owned_list), backend = self._with_fallback(_op)
        if is_admin:
            owned_list = sorted(k for k in STUDIO_CATALOG_ITEMS.keys() if k != "none")

        event_voucher_newly_granted = False
        economy_payload: dict[str, Any] | None = None
        if updated["is_public"] and _is_customized_for_voucher(
            updated["room_name"],
            updated["room_theme"],
            updated["placed_items"],
            updated["wall_frames"],
        ):
            voucher_res = HUB_ECONOMY.grant_studio_cover_event_voucher(
                user_id, is_admin=is_admin
            )
            event_voucher_newly_granted = bool(voucher_res.get("newly_granted"))
            economy_payload = voucher_res.get("economy")

        out: dict[str, Any] = {
            "room": _expose_room(updated),
            "owned_item_ids": owned_list,
            "stats": stats,
            "persisted_to": backend,
            "event_voucher_newly_granted": event_voucher_newly_granted,
        }
        if economy_payload is not None:
            out["economy"] = economy_payload
        return out

    def purchase_item(
        self, user_id: str, item_id: str, *, is_admin: bool = False
    ) -> dict[str, Any]:
        meta = STUDIO_CATALOG_ITEMS.get(item_id)
        if not meta:
            raise EconomyError("invalid_item", "존재하지 않는 작업실 아이템입니다.", 404)
        if meta["source"] != "shell_shop":
            raise EconomyError("not_purchasable", "조개로 구매하는 상점 아이템이 아닙니다.", 400)

        with self._op_lock(user_id):
            def _check(repo):
                return set(repo.list_inventory(user_id))

            owned, _ = self._with_fallback(_check)
            if item_id in owned:
                economy = HUB_ECONOMY.get_status(user_id, is_admin=is_admin)
                return {
                    "item_id": item_id,
                    "already_owned": True,
                    "owned_item_ids": sorted(owned),
                    "economy": economy,
                }

            cost = int(meta["cost"])
            # Deduct shells atomically from hub economy (FIFO lots) before granting item
            economy = HUB_ECONOMY.spend_shells(
                user_id,
                cost,
                reason=f"studio:{item_id}",
                is_admin=is_admin,
            )

            try:
                def _grant(repo):
                    repo.add_inventory_item(user_id, item_id, "shell_shop")
                    return sorted(set(repo.list_inventory(user_id)))

                owned_list, backend = self._with_fallback(_grant)
            except Exception:
                if not is_admin:
                    try:
                        HUB_ECONOMY.refund_spent_shells(user_id, cost, reason=f"studio_fail:{item_id}")
                    except Exception:
                        logger.exception("Failed compensating refund for studio item %s user=%s", item_id, user_id)
                raise

        return {
            "item_id": item_id,
            "already_owned": False,
            "owned_item_ids": owned_list,
            "economy": economy,
            "persisted_to": backend,
        }

    def purchase_items(
        self, user_id: str, item_ids: list[str], *, is_admin: bool = False
    ) -> dict[str, Any]:
        """Atomically purchase multiple shell_shop studio items in a single checkout."""
        seen: set[str] = set()
        unique_ids: list[str] = []
        for raw_id in item_ids:
            clean = str(raw_id or "").strip()
            if not clean or clean in seen:
                continue
            meta = STUDIO_CATALOG_ITEMS.get(clean)
            if not meta:
                raise EconomyError("invalid_item", f"존재하지 않는 작업실 아이템입니다. ({clean})", 404)
            if meta["source"] != "shell_shop":
                raise EconomyError(
                    "not_purchasable",
                    f"조개로 구매하는 상점 아이템이 아닙니다. ({clean})",
                    400,
                )
            seen.add(clean)
            unique_ids.append(clean)

        with self._op_lock(user_id):
            def _check(repo):
                return set(repo.list_inventory(user_id))

            owned, _ = self._with_fallback(_check)
            to_buy = [i for i in unique_ids if i not in owned]
            if not to_buy:
                economy = HUB_ECONOMY.get_status(user_id, is_admin=is_admin)
                return {
                    "purchased_item_ids": [],
                    "shells_spent": 0,
                    "owned_item_ids": sorted(owned),
                    "economy": economy,
                }

            total_cost = sum(int(STUDIO_CATALOG_ITEMS[i]["cost"]) for i in to_buy)
            economy = HUB_ECONOMY.spend_shells(
                user_id,
                total_cost,
                reason=f"studio_batch:{len(to_buy)}",
                is_admin=is_admin,
            )

            try:
                def _grant(repo):
                    batch_fn = getattr(repo, "add_inventory_items_batch", None)
                    if callable(batch_fn):
                        batch_fn(user_id, to_buy, "shell_shop")
                    else:
                        for item_id in to_buy:
                            repo.add_inventory_item(user_id, item_id, "shell_shop")
                    return sorted(set(repo.list_inventory(user_id)))

                owned_list, backend = self._with_fallback(_grant)
            except Exception:
                if not is_admin:
                    try:
                        HUB_ECONOMY.refund_spent_shells(
                            user_id, total_cost, reason=f"studio_batch_fail:{len(to_buy)}"
                        )
                    except Exception:
                        logger.exception("Failed compensating batch refund for user=%s", user_id)
                raise

        return {
            "purchased_item_ids": to_buy,
            "shells_spent": 0 if is_admin else total_cost,
            "owned_item_ids": owned_list,
            "economy": economy,
            "persisted_to": backend,
        }

    def list_public_rooms(
        self, viewer_user_id: str | None = None, limit: int = 12
    ) -> list[dict[str, Any]]:
        with self._lock:
            def _op(repo):
                rooms = repo.list_public_rooms(limit=limit)
                hearted = (
                    repo.list_hearted_owner_ids(viewer_user_id)
                    if viewer_user_id
                    else set()
                )
                blocked_fn = getattr(repo, "list_blocked_user_ids", None)
                blocked = (
                    blocked_fn(viewer_user_id)
                    if viewer_user_id and callable(blocked_fn)
                    else set()
                )
                return rooms, hearted, blocked

            (rooms, hearted, blocked), _ = self._with_fallback(_op)
        exposed: list[dict[str, Any]] = []
        for r in rooms:
            item = _expose_room(r)
            if item["user_id"] in blocked:
                continue
            item["hearted_by_me"] = item["user_id"] in hearted
            exposed.append(item)
        return exposed

    def toggle_heart(self, owner_id: str, visitor_id: str) -> dict[str, Any]:
        if owner_id == visitor_id:
            raise EconomyError("self_heart", "내 작업실에는 스스로 하트를 누를 수 없습니다.", 400)
        with self._lock:
            def _op(repo):
                return repo.toggle_heart(owner_id, visitor_id)

            (hearted, count), _ = self._with_fallback(_op)
        return {"owner_id": owner_id, "hearted": hearted, "heart_count": count}


STUDIO_ROOMS = StudioRoomStore()
