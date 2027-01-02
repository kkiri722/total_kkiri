"""Server-authoritative daily pass, mission shell wallet (cap 20, FIFO 30d lot expiry), and streak ledger.

Persists to Supabase PostgreSQL via PostgREST when `SUPABASE_SERVICE_ROLE_KEY` is configured,
with automatic SQLite fallback for local development and unit tests.
"""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import hashlib
import hmac
import logging
import os
import secrets
import sqlite3
import threading
import time
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal, Protocol

import httpx

from app.config import DATA_DIR
from app.core.security import KST, get_supabase_config

logger = logging.getLogger(__name__)

MAX_MISSION_SHELLS = 20
SHELL_EXPIRE_DAYS = 30
INACTIVITY_EXPIRE_DAYS = SHELL_EXPIRE_DAYS
_REFUND_RECEIPT_TTL_SEC = 900.0


def _get_delegation_secret() -> str:
    return (
        os.getenv("KKIRI_HUB_DELEGATION_SECRET", "").strip()
        or os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    )


def issue_delegation_token(
    user_id: str, feature: str, ttl_sec: int = 600, nonce: str | None = None
) -> str | None:
    """Issue a short-lived HMAC-SHA256 single-use delegation token for AI backend verification."""
    secret = _get_delegation_secret()
    if not secret:
        return None
    exp = int(time.time()) + max(30, int(ttl_sec))
    tok_nonce = (nonce or secrets.token_hex(8)).strip()
    payload = f"v1|{user_id}|{feature}|{exp}|{tok_nonce}"
    sig = hmac.new(secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256).hexdigest()[:32]
    return f"{payload}|{sig}"

_DEFAULT_ADMIN_EMAILS = "436dus@gmail.com"


def _get_admin_emails() -> set[str]:
    raw = os.getenv("HUB_ADMIN_EMAILS", _DEFAULT_ADMIN_EMAILS)
    return {item.strip().lower() for item in raw.split(",") if item.strip()}


def is_admin_email(email: str | None) -> bool:
    """Return True if the email belongs to a configured hub administrator."""
    if not email:
        return False
    return email.strip().lower() in _get_admin_emails()


DAILY_SINGLE_LIMIT = 10
DAILY_MASTER_BASE = 1
DAILY_MIX_FREE = 0
DAILY_DEEP_COACH_FREE = 1
DAILY_DEEP_COACH_MAX = 3
DAILY_COVER_MAX = 1

MASTER_EXTRA_SHELL_COST = 2
MIX_EXTRA_SHELL_COST = 2
DEEP_COACH_SHELL_COST = 3
TITLE_EP_SHELL_COST = 3
TITLE_SHELL_COST = 5
COVER_SHELL_COST = 5
EVENT_SENTINEL_DATE = "2000-01-01"
DONE_NONCE_SENTINEL_DATE = "2000-01-02"
EVENT_STUDIO_COVER_GRANTED_KEY = "event_studio_cover_pass_granted"
EVENT_STUDIO_COVER_USED_KEY = "event_studio_cover_pass_used"


def resolve_title_picker_cost(track_count: int | None) -> tuple[int, str]:
    """Resolve 2-tier shell cost for `title_picker`: 2-5 tracks = 3 shells, 6-10 tracks = 5 shells.

    Preserves legacy 5-shell flat charge when `track_count` is omitted.
    """
    if track_count is None:
        return TITLE_SHELL_COST, "mission_shells"
    if int(track_count) <= 5:
        return TITLE_EP_SHELL_COST, "mission_shells"
    return TITLE_SHELL_COST, "mission_shells"

FeatureKey = Literal[
    "single_analysis",
    "mastering",
    "ai_mixing",
    "deep_coach",
    "title_picker",
    "album_cover",
]

MISSION_DEFS: list[dict[str, Any]] = [
    {
        "key": "attendance",
        "title": "오늘 출석 체크",
        "description": "매일 1회 출석하고 3일(+2)·7일(+4) 연속 보너스 받기",
        "reward_shells": 1,
        "reward_master_bonus": 0,
        "action_path": None,
        "cta_label": "출석 체크",
    },
    {
        "key": "single_analysis",
        "title": "1곡 기본 분석 1회",
        "description": "스튜디오에서 곡 분석을 완료하면 AI 마스터링 +1회 추가",
        "reward_shells": 1,
        "reward_master_bonus": 1,
        "action_path": "/studio",
        "cta_label": "스튜디오로 이동",
    },
    {
        "key": "daily_quiz",
        "title": "오늘의 퀴즈 달성",
        "description": "오늘의 3분 퀴즈 2문항 이상 정답",
        "reward_shells": 1,
        "reward_master_bonus": 0,
        "action_path": "/community?tab=quiz",
        "cta_label": "퀴즈 풀러 가기",
    },
    {
        "key": "rhyme_checker",
        "title": "라임 체커 1회 실행",
        "description": "크리에이티브 탭에서 가사 라임 분석(무제한)을 1회 이상 실행",
        "reward_shells": 1,
        "reward_master_bonus": 0,
        "action_path": "/creative?tab=rhyme",
        "cta_label": "라임 체커 열기",
    },
    {
        "key": "release_compile",
        "title": "릴리즈 · 발매 검수 1회",
        "description": "발매 자료 분석 또는 유통 시트 컴파일 1회 실행",
        "reward_shells": 1,
        "reward_master_bonus": 0,
        "action_path": "/release",
        "cta_label": "릴리즈로 이동",
    },
    {
        "key": "community_activity",
        "title": "커뮤니티 글·댓글 1회",
        "description": "게시판 글 또는 피드백 댓글 작성 시 AI 마스터링 +1회 추가",
        "reward_shells": 1,
        "reward_master_bonus": 1,
        "action_path": "/community?tab=board",
        "cta_label": "게시판으로 이동",
    },
]

_MISSION_BY_KEY = {m["key"]: m for m in MISSION_DEFS}


class EconomyError(Exception):
    """Domain error for quota caps, insufficient shells, or invalid mission keys."""

    def __init__(self, code: str, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code


class _MissingMixColumnError(Exception):
    """Internal signal when hub_daily_passes.mix_used has not been migrated yet."""


def _to_kst_dt(now_dt: datetime | None) -> datetime:
    if now_dt is None:
        return datetime.now(KST)
    if now_dt.tzinfo is None:
        return now_dt.replace(tzinfo=KST)
    return now_dt.astimezone(KST)


def _parse_iso(raw: str | None, fallback: datetime) -> datetime:
    if not raw:
        return fallback
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        return _to_kst_dt(dt)
    except ValueError:
        return fallback


class _EconomyRepo(Protocol):
    def get_wallet(self, user_id: str) -> dict[str, Any] | None: ...
    def upsert_wallet(
        self, user_id: str, tokens: int, last_activity_at: str, updated_at: str
    ) -> None: ...
    def list_lots(self, user_id: str) -> list[dict[str, Any]]: ...
    def insert_lot(
        self,
        user_id: str,
        amount: int,
        remaining: int,
        source: str,
        earned_at: str,
        expires_at: str,
    ) -> None: ...
    def update_lot_remaining(self, lot_id: int, remaining: int) -> None: ...
    def get_daily_pass(self, user_id: str, pass_date: str) -> dict[str, Any] | None: ...
    def list_all_daily_passes(self, user_id: str) -> list[dict[str, Any]]: ...
    def upsert_daily_pass(self, row: dict[str, Any]) -> None: ...
    def list_daily_missions(self, user_id: str, mission_date: str) -> list[dict[str, Any]]: ...
    def insert_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
        reward_shells: int,
        reward_master_bonus: int,
        completed_at: str,
    ) -> None: ...
    def delete_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
    ) -> None: ...
    def get_streak(self, user_id: str) -> dict[str, Any] | None: ...
    def upsert_streak(
        self,
        user_id: str,
        current_streak: int,
        longest_streak: int,
        last_attend_date: str,
        updated_at: str,
    ) -> None: ...


class _SqliteRepo:
    """Local SQLite persistence used for unit tests and dev without service role key."""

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
                CREATE TABLE IF NOT EXISTS hub_mission_wallets (
                    user_id TEXT PRIMARY KEY,
                    tokens INTEGER NOT NULL DEFAULT 0,
                    last_activity_at TEXT NOT NULL,
                    updated_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS hub_mission_shell_lots (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    user_id TEXT NOT NULL,
                    amount INTEGER NOT NULL,
                    remaining INTEGER NOT NULL,
                    source TEXT NOT NULL,
                    earned_at TEXT NOT NULL,
                    expires_at TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_hub_shell_lots_user_exp
                    ON hub_mission_shell_lots (user_id, expires_at);
                CREATE TABLE IF NOT EXISTS hub_daily_passes (
                    user_id TEXT NOT NULL,
                    pass_date TEXT NOT NULL,
                    single_used INTEGER NOT NULL DEFAULT 0,
                    master_used INTEGER NOT NULL DEFAULT 0,
                    master_bonus INTEGER NOT NULL DEFAULT 0,
                    mix_used INTEGER NOT NULL DEFAULT 0,
                    deep_coach_used INTEGER NOT NULL DEFAULT 0,
                    title_used INTEGER NOT NULL DEFAULT 0,
                    cover_used INTEGER NOT NULL DEFAULT 0,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, pass_date)
                );
                CREATE TABLE IF NOT EXISTS hub_daily_missions (
                    user_id TEXT NOT NULL,
                    mission_date TEXT NOT NULL,
                    mission_key TEXT NOT NULL,
                    reward_shells INTEGER NOT NULL DEFAULT 0,
                    reward_master_bonus INTEGER NOT NULL DEFAULT 0,
                    completed_at TEXT NOT NULL,
                    PRIMARY KEY (user_id, mission_date, mission_key)
                );
                CREATE TABLE IF NOT EXISTS hub_attendance_streaks (
                    user_id TEXT PRIMARY KEY,
                    current_streak INTEGER NOT NULL DEFAULT 0,
                    longest_streak INTEGER NOT NULL DEFAULT 0,
                    last_attend_date TEXT,
                    updated_at TEXT NOT NULL
                );
                """
            )
            cols = {
                str(r["name"])
                for r in conn.execute("PRAGMA table_info(hub_daily_passes)").fetchall()
            }
            if "mix_used" not in cols:
                conn.execute(
                    "ALTER TABLE hub_daily_passes ADD COLUMN mix_used INTEGER NOT NULL DEFAULT 0"
                )
        finally:
            conn.close()

    def get_wallet(self, user_id: str) -> dict[str, Any] | None:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT tokens, last_activity_at FROM hub_mission_wallets WHERE user_id = ?",
                (user_id,),
            ).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def upsert_wallet(
        self, user_id: str, tokens: int, last_activity_at: str, updated_at: str
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO hub_mission_wallets (user_id, tokens, last_activity_at, updated_at)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    tokens = excluded.tokens,
                    last_activity_at = excluded.last_activity_at,
                    updated_at = excluded.updated_at
                """,
                (user_id, tokens, last_activity_at, updated_at),
            )
        finally:
            conn.close()

    def list_lots(self, user_id: str) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                """
                SELECT id, amount, remaining, source, earned_at, expires_at
                FROM hub_mission_shell_lots
                WHERE user_id = ?
                ORDER BY expires_at ASC, id ASC
                """,
                (user_id,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def insert_lot(
        self,
        user_id: str,
        amount: int,
        remaining: int,
        source: str,
        earned_at: str,
        expires_at: str,
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO hub_mission_shell_lots (
                    user_id, amount, remaining, source, earned_at, expires_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (user_id, amount, remaining, source, earned_at, expires_at),
            )
        finally:
            conn.close()

    def update_lot_remaining(self, lot_id: int, remaining: int) -> None:
        conn = self._connect()
        try:
            conn.execute(
                "UPDATE hub_mission_shell_lots SET remaining = ? WHERE id = ?",
                (remaining, lot_id),
            )
        finally:
            conn.close()

    def get_daily_pass(self, user_id: str, pass_date: str) -> dict[str, Any] | None:
        conn = self._connect()
        try:
            row = conn.execute(
                "SELECT * FROM hub_daily_passes WHERE user_id = ? AND pass_date = ?",
                (user_id, pass_date),
            ).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def list_all_daily_passes(self, user_id: str) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                "SELECT * FROM hub_daily_passes WHERE user_id = ?",
                (user_id,),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def upsert_daily_pass(self, row: dict[str, Any]) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO hub_daily_passes (
                    user_id, pass_date, single_used, master_used, master_bonus,
                    mix_used, deep_coach_used, title_used, cover_used, updated_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                ON CONFLICT(user_id, pass_date) DO UPDATE SET
                    single_used = excluded.single_used,
                    master_used = excluded.master_used,
                    master_bonus = excluded.master_bonus,
                    mix_used = excluded.mix_used,
                    deep_coach_used = excluded.deep_coach_used,
                    title_used = excluded.title_used,
                    cover_used = excluded.cover_used,
                    updated_at = excluded.updated_at
                """,
                (
                    row["user_id"],
                    row["pass_date"],
                    row["single_used"],
                    row["master_used"],
                    row["master_bonus"],
                    int(row.get("mix_used") or 0),
                    row["deep_coach_used"],
                    row["title_used"],
                    row["cover_used"],
                    row["updated_at"],
                ),
            )
        finally:
            conn.close()

    def list_daily_missions(self, user_id: str, mission_date: str) -> list[dict[str, Any]]:
        conn = self._connect()
        try:
            rows = conn.execute(
                """
                SELECT mission_key, completed_at
                FROM hub_daily_missions
                WHERE user_id = ? AND mission_date = ?
                """,
                (user_id, mission_date),
            ).fetchall()
            return [dict(r) for r in rows]
        finally:
            conn.close()

    def insert_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
        reward_shells: int,
        reward_master_bonus: int,
        completed_at: str,
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT OR IGNORE INTO hub_daily_missions (
                    user_id, mission_date, mission_key, reward_shells,
                    reward_master_bonus, completed_at
                )
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (
                    user_id,
                    mission_date,
                    mission_key,
                    reward_shells,
                    reward_master_bonus,
                    completed_at,
                ),
            )
        finally:
            conn.close()

    def delete_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                DELETE FROM hub_daily_missions
                WHERE user_id = ? AND mission_date = ? AND mission_key = ?
                """,
                (user_id, mission_date, mission_key),
            )
        finally:
            conn.close()

    def get_streak(self, user_id: str) -> dict[str, Any] | None:
        conn = self._connect()
        try:
            row = conn.execute(
                """
                SELECT current_streak, longest_streak, last_attend_date
                FROM hub_attendance_streaks
                WHERE user_id = ?
                """,
                (user_id,),
            ).fetchone()
            return dict(row) if row else None
        finally:
            conn.close()

    def upsert_streak(
        self,
        user_id: str,
        current_streak: int,
        longest_streak: int,
        last_attend_date: str,
        updated_at: str,
    ) -> None:
        conn = self._connect()
        try:
            conn.execute(
                """
                INSERT INTO hub_attendance_streaks (
                    user_id, current_streak, longest_streak, last_attend_date, updated_at
                )
                VALUES (?, ?, ?, ?, ?)
                ON CONFLICT(user_id) DO UPDATE SET
                    current_streak = excluded.current_streak,
                    longest_streak = excluded.longest_streak,
                    last_attend_date = excluded.last_attend_date,
                    updated_at = excluded.updated_at
                """,
                (user_id, current_streak, longest_streak, last_attend_date, updated_at),
            )
        finally:
            conn.close()


class _SupabaseRestRepo:
    """Persistent Supabase PostgreSQL storage via PostgREST + service role key."""

    def __init__(self, supabase_url: str, service_role_key: str) -> None:
        self.base_url = f"{supabase_url.rstrip('/')}/rest/v1"
        self.headers = {
            "apikey": service_role_key,
            "Content-Type": "application/json",
        }
        # Legacy JWT service_role keys (eyJ...) require Authorization: Bearer,
        # whereas new Supabase `sb_secret_...` keys must only be sent via `apikey`.
        if not service_role_key.startswith("sb_secret_"):
            self.headers["Authorization"] = f"Bearer {service_role_key}"
        self._client = httpx.Client(
            timeout=10.0,
            limits=httpx.Limits(max_keepalive_connections=10, max_connections=20),
        )
        self._mix_col_supported: bool = True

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
        if resp.status_code >= 400:
            if (
                table == "hub_daily_passes"
                and resp.status_code == 400
                and self._mix_col_supported
                and "mix_used" in (resp.text or "")
            ):
                raise _MissingMixColumnError()
            raise EconomyError(
                "economy_storage_error",
                f"조개/미션 DB 동기화에 실패했습니다. ({resp.status_code})",
                503,
            )
        if not resp.content:
            return None
        return resp.json()

    def get_wallet(self, user_id: str) -> dict[str, Any] | None:
        rows = self._request(
            "GET",
            "hub_mission_wallets",
            params={
                "user_id": f"eq.{user_id}",
                "select": "tokens,last_activity_at",
                "limit": "1",
            },
        )
        return rows[0] if isinstance(rows, list) and rows else None

    def upsert_wallet(
        self, user_id: str, tokens: int, last_activity_at: str, updated_at: str
    ) -> None:
        self._request(
            "POST",
            "hub_mission_wallets",
            params={"on_conflict": "user_id"},
            json_body={
                "user_id": user_id,
                "tokens": tokens,
                "last_activity_at": last_activity_at,
                "updated_at": updated_at,
            },
            prefer="resolution=merge-duplicates,return=minimal",
        )

    def list_lots(self, user_id: str) -> list[dict[str, Any]]:
        rows = self._request(
            "GET",
            "hub_mission_shell_lots",
            params={
                "user_id": f"eq.{user_id}",
                "select": "id,amount,remaining,source,earned_at,expires_at",
                "order": "expires_at.asc,id.asc",
            },
        )
        return list(rows) if isinstance(rows, list) else []

    def insert_lot(
        self,
        user_id: str,
        amount: int,
        remaining: int,
        source: str,
        earned_at: str,
        expires_at: str,
    ) -> None:
        self._request(
            "POST",
            "hub_mission_shell_lots",
            json_body={
                "user_id": user_id,
                "amount": amount,
                "remaining": remaining,
                "source": source,
                "earned_at": earned_at,
                "expires_at": expires_at,
            },
            prefer="return=minimal",
        )

    def update_lot_remaining(self, lot_id: int, remaining: int) -> None:
        self._request(
            "PATCH",
            "hub_mission_shell_lots",
            params={"id": f"eq.{lot_id}"},
            json_body={"remaining": remaining},
            prefer="return=minimal",
        )

    def get_daily_pass(self, user_id: str, pass_date: str) -> dict[str, Any] | None:
        base_cols = "user_id,pass_date,single_used,master_used,master_bonus,deep_coach_used,title_used,cover_used,updated_at"
        cols = f"{base_cols},mix_used" if self._mix_col_supported else base_cols
        try:
            rows = self._request(
                "GET",
                "hub_daily_passes",
                params={
                    "user_id": f"eq.{user_id}",
                    "pass_date": f"eq.{pass_date}",
                    "select": cols,
                    "limit": "1",
                },
            )
        except _MissingMixColumnError:
            self._mix_col_supported = False
            logger.warning(
                "hub_daily_passes.mix_used column not found in Supabase; run 003_hub_ai_mixing_quota.sql. Falling back cleanly."
            )
            rows = self._request(
                "GET",
                "hub_daily_passes",
                params={
                    "user_id": f"eq.{user_id}",
                    "pass_date": f"eq.{pass_date}",
                    "select": base_cols,
                    "limit": "1",
                },
            )
        return rows[0] if isinstance(rows, list) and rows else None

    def upsert_daily_pass(self, row: dict[str, Any]) -> None:
        body: dict[str, Any] = {
            "user_id": row["user_id"],
            "pass_date": row["pass_date"],
            "single_used": row["single_used"],
            "master_used": row["master_used"],
            "master_bonus": row["master_bonus"],
            "deep_coach_used": row["deep_coach_used"],
            "title_used": row["title_used"],
            "cover_used": row["cover_used"],
            "updated_at": row["updated_at"],
        }
        if self._mix_col_supported:
            body["mix_used"] = int(row.get("mix_used") or 0)
        try:
            self._request(
                "POST",
                "hub_daily_passes",
                params={"on_conflict": "user_id,pass_date"},
                json_body=body,
                prefer="resolution=merge-duplicates,return=minimal",
            )
        except _MissingMixColumnError:
            self._mix_col_supported = False
            logger.warning(
                "hub_daily_passes.mix_used column not found in Supabase; run 003_hub_ai_mixing_quota.sql. Falling back cleanly."
            )
            body.pop("mix_used", None)
            self._request(
                "POST",
                "hub_daily_passes",
                params={"on_conflict": "user_id,pass_date"},
                json_body=body,
                prefer="resolution=merge-duplicates,return=minimal",
            )

    def list_daily_missions(self, user_id: str, mission_date: str) -> list[dict[str, Any]]:
        rows = self._request(
            "GET",
            "hub_daily_missions",
            params={
                "user_id": f"eq.{user_id}",
                "mission_date": f"eq.{mission_date}",
                "select": "mission_key,completed_at",
            },
        )
        return list(rows) if isinstance(rows, list) else []

    def list_all_daily_passes(self, user_id: str) -> list[dict[str, Any]]:
        select_cols = (
            "single_used,master_used,mix_used,title_used,cover_used"
            if self._mix_col_supported
            else "single_used,master_used,title_used,cover_used"
        )
        try:
            rows = self._request(
                "GET",
                "hub_daily_passes",
                params={"user_id": f"eq.{user_id}", "select": select_cols},
            )
            return list(rows) if isinstance(rows, list) else []
        except _MissingMixColumnError:
            self._mix_col_supported = False
            rows = self._request(
                "GET",
                "hub_daily_passes",
                params={
                    "user_id": f"eq.{user_id}",
                    "select": "single_used,master_used,title_used,cover_used",
                },
            )
            return list(rows) if isinstance(rows, list) else []

    def insert_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
        reward_shells: int,
        reward_master_bonus: int,
        completed_at: str,
    ) -> None:
        self._request(
            "POST",
            "hub_daily_missions",
            params={"on_conflict": "user_id,mission_date,mission_key"},
            json_body={
                "user_id": user_id,
                "mission_date": mission_date,
                "mission_key": mission_key,
                "reward_shells": reward_shells,
                "reward_master_bonus": reward_master_bonus,
                "completed_at": completed_at,
            },
            prefer="resolution=ignore-duplicates,return=minimal",
        )

    def delete_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
    ) -> None:
        self._request(
            "DELETE",
            "hub_daily_missions",
            params={
                "user_id": f"eq.{user_id}",
                "mission_date": f"eq.{mission_date}",
                "mission_key": f"eq.{mission_key}",
            },
        )

    def get_streak(self, user_id: str) -> dict[str, Any] | None:
        rows = self._request(
            "GET",
            "hub_attendance_streaks",
            params={
                "user_id": f"eq.{user_id}",
                "select": "current_streak,longest_streak,last_attend_date",
                "limit": "1",
            },
        )
        return rows[0] if isinstance(rows, list) and rows else None

    def upsert_streak(
        self,
        user_id: str,
        current_streak: int,
        longest_streak: int,
        last_attend_date: str,
        updated_at: str,
    ) -> None:
        self._request(
            "POST",
            "hub_attendance_streaks",
            params={"on_conflict": "user_id"},
            json_body={
                "user_id": user_id,
                "current_streak": current_streak,
                "longest_streak": longest_streak,
                "last_attend_date": last_attend_date,
                "updated_at": updated_at,
            },
            prefer="resolution=merge-duplicates,return=minimal",
        )


_PRELOAD_EXECUTOR = ThreadPoolExecutor(max_workers=4, thread_name_prefix="kkiri-econ")
_PRELOAD_SEM = threading.BoundedSemaphore(4)
_USER_LOCK_STRIPES = 64


class _RequestScopedRepo:
    """Per-operation read-through cache over `_EconomyRepo` to eliminate redundant round-trips."""

    def __init__(self, inner: _EconomyRepo) -> None:
        self._inner = inner
        self._wallets: dict[str, dict[str, Any] | None] = {}
        self._lots: dict[str, list[dict[str, Any]]] = {}
        self._passes: dict[tuple[str, str], dict[str, Any] | None] = {}
        self._missions: dict[tuple[str, str], list[dict[str, Any]]] = {}
        self._streaks: dict[str, dict[str, Any] | None] = {}

    def preload(self, user_id: str, date_str: str) -> None:
        """Fetch independent per-user economy records concurrently using a bounded shared pool."""
        if not isinstance(self._inner, _SupabaseRestRepo):
            return
        with _PRELOAD_SEM:
            f_wallet = _PRELOAD_EXECUTOR.submit(self._inner.get_wallet, user_id)
            f_lots = _PRELOAD_EXECUTOR.submit(self._inner.list_lots, user_id)
            f_pass = _PRELOAD_EXECUTOR.submit(self._inner.get_daily_pass, user_id, date_str)
            f_missions = _PRELOAD_EXECUTOR.submit(self._inner.list_daily_missions, user_id, date_str)
            f_events = _PRELOAD_EXECUTOR.submit(self._inner.list_daily_missions, user_id, EVENT_SENTINEL_DATE)
            f_streak = _PRELOAD_EXECUTOR.submit(self._inner.get_streak, user_id)
            self._wallets[user_id] = f_wallet.result()
            self._lots[user_id] = f_lots.result()
            self._passes[(user_id, date_str)] = f_pass.result()
            self._missions[(user_id, date_str)] = f_missions.result()
            self._missions[(user_id, EVENT_SENTINEL_DATE)] = f_events.result()
            self._streaks[user_id] = f_streak.result()

    def get_wallet(self, user_id: str) -> dict[str, Any] | None:
        if user_id not in self._wallets:
            self._wallets[user_id] = self._inner.get_wallet(user_id)
        return self._wallets[user_id]

    def upsert_wallet(
        self, user_id: str, tokens: int, last_activity_at: str, updated_at: str
    ) -> None:
        self._inner.upsert_wallet(user_id, tokens, last_activity_at, updated_at)
        self._wallets[user_id] = {
            "tokens": tokens,
            "last_activity_at": last_activity_at,
        }

    def list_lots(self, user_id: str) -> list[dict[str, Any]]:
        if user_id not in self._lots:
            self._lots[user_id] = self._inner.list_lots(user_id)
        return self._lots[user_id]

    def insert_lot(
        self,
        user_id: str,
        amount: int,
        remaining: int,
        source: str,
        earned_at: str,
        expires_at: str,
    ) -> None:
        self._inner.insert_lot(user_id, amount, remaining, source, earned_at, expires_at)
        self._lots.pop(user_id, None)

    def update_lot_remaining(self, lot_id: int, remaining: int) -> None:
        self._inner.update_lot_remaining(lot_id, remaining)
        for lots in self._lots.values():
            for lot in lots:
                if int(lot.get("id", -1)) == lot_id:
                    lot["remaining"] = remaining

    def get_daily_pass(self, user_id: str, pass_date: str) -> dict[str, Any] | None:
        key = (user_id, pass_date)
        if key not in self._passes:
            self._passes[key] = self._inner.get_daily_pass(user_id, pass_date)
        return self._passes[key]

    def list_all_daily_passes(self, user_id: str) -> list[dict[str, Any]]:
        return self._inner.list_all_daily_passes(user_id)

    def upsert_daily_pass(self, row: dict[str, Any]) -> None:
        self._inner.upsert_daily_pass(row)
        self._passes[(row["user_id"], row["pass_date"])] = dict(row)

    def list_daily_missions(self, user_id: str, mission_date: str) -> list[dict[str, Any]]:
        key = (user_id, mission_date)
        if key not in self._missions:
            self._missions[key] = self._inner.list_daily_missions(user_id, mission_date)
        return self._missions[key]

    def insert_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
        reward_shells: int,
        reward_master_bonus: int,
        completed_at: str,
    ) -> None:
        self._inner.insert_daily_mission(
            user_id,
            mission_date,
            mission_key,
            reward_shells,
            reward_master_bonus,
            completed_at,
        )
        key = (user_id, mission_date)
        if key in self._missions:
            if not any(r.get("mission_key") == mission_key for r in self._missions[key]):
                self._missions[key].append(
                    {"mission_key": mission_key, "completed_at": completed_at}
                )

    def delete_daily_mission(
        self,
        user_id: str,
        mission_date: str,
        mission_key: str,
    ) -> None:
        self._inner.delete_daily_mission(user_id, mission_date, mission_key)
        key = (user_id, mission_date)
        if key in self._missions:
            self._missions[key] = [
                r for r in self._missions[key] if r.get("mission_key") != mission_key
            ]

    def get_streak(self, user_id: str) -> dict[str, Any] | None:
        if user_id not in self._streaks:
            self._streaks[user_id] = self._inner.get_streak(user_id)
        return self._streaks[user_id]

    def upsert_streak(
        self,
        user_id: str,
        current_streak: int,
        longest_streak: int,
        last_attend_date: str,
        updated_at: str,
    ) -> None:
        self._inner.upsert_streak(
            user_id, current_streak, longest_streak, last_attend_date, updated_at
        )
        self._streaks[user_id] = {
            "current_streak": current_streak,
            "longest_streak": longest_streak,
            "last_attend_date": last_attend_date,
        }


class HubEconomyStore:
    """Thread-safe ledger for KKIRI the plug hub daily passes, missions & shell lots."""

    def __init__(self, db_path: Path | None = None) -> None:
        default_path = os.getenv("KKIRI_HUB_ECONOMY_DB", "").strip()
        self.db_path = db_path or (
            Path(default_path) if default_path else DATA_DIR / "hub_economy.sqlite3"
        )
        self._explicit_db_path = db_path is not None
        self._lock = threading.Lock()
        self._receipt_lock = threading.Lock()
        self._user_locks = [threading.Lock() for _ in range(_USER_LOCK_STRIPES)]
        self._sqlite_repo = _SqliteRepo(self.db_path) if self._explicit_db_path else None
        self._supabase_repo: _SupabaseRestRepo | None = None
        self._warned_ephemeral = False
        self._refundable_consumes: dict[
            tuple[str, str], list[tuple[float, int, str, str, str | None, str | None]]
        ] = {}

    def _op_lock(self, user_id: str) -> threading.Lock:
        if isinstance(self._repo(), _SupabaseRestRepo):
            return self._user_locks[hash(user_id) % _USER_LOCK_STRIPES]
        return self._lock

    def _prune_refundable_consumes(self, now_mono: float) -> None:
        cutoff = now_mono - _REFUND_RECEIPT_TTL_SEC
        stale_keys: list[tuple[str, str]] = []
        for k, items in self._refundable_consumes.items():
            alive = [entry for entry in items if entry[0] >= cutoff]
            if alive:
                self._refundable_consumes[k] = alive
            else:
                stale_keys.append(k)
        for k in stale_keys:
            self._refundable_consumes.pop(k, None)

    def _record_refundable_consume(
        self,
        user_id: str,
        feature: str,
        shells_spent: int,
        *,
        pass_date: str = "",
        used_source: str = "",
        earliest_exp_iso: str | None = None,
        nonce: str | None = None,
    ) -> None:
        now_mono = time.monotonic()
        key = (user_id, feature)
        with self._receipt_lock:
            items = self._refundable_consumes.setdefault(key, [])
            cutoff = now_mono - _REFUND_RECEIPT_TTL_SEC
            alive = [entry for entry in items if entry[0] >= cutoff]
            alive.append(
                (now_mono, max(0, int(shells_spent)), pass_date, used_source, earliest_exp_iso, nonce)
            )
            self._refundable_consumes[key] = alive[-10:]
            if len(self._refundable_consumes) > 4096:
                self._prune_refundable_consumes(now_mono)
                while len(self._refundable_consumes) > 4096:
                    self._refundable_consumes.pop(next(iter(self._refundable_consumes)), None)

    def _pop_refundable_consume(
        self, user_id: str, feature: str, expected_shells: int | None = None
    ) -> tuple[int, str, str, str | None, str | None] | None:
        now_mono = time.monotonic()
        key = (user_id, feature)
        with self._receipt_lock:
            items = self._refundable_consumes.get(key)
            if not items:
                return None
            cutoff = now_mono - _REFUND_RECEIPT_TTL_SEC
            alive = [entry for entry in items if entry[0] >= cutoff]
            if not alive:
                self._refundable_consumes.pop(key, None)
                return None
            match_idx = -1
            if expected_shells is not None:
                target = max(0, int(expected_shells))
                for idx in range(len(alive) - 1, -1, -1):
                    if alive[idx][1] == target:
                        match_idx = idx
                        break
            _, recorded_shells, pass_date, used_source, earliest_exp_iso, nonce = alive.pop(match_idx)
            if alive:
                self._refundable_consumes[key] = alive
            else:
                self._refundable_consumes.pop(key, None)
            return (int(recorded_shells), pass_date, used_source, earliest_exp_iso, nonce)

    def _repo(self) -> _EconomyRepo:
        if self._explicit_db_path:
            assert self._sqlite_repo is not None
            return self._sqlite_repo

        service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
        if service_role_key:
            if self._supabase_repo is None:
                supabase_url, _ = get_supabase_config()
                self._supabase_repo = _SupabaseRestRepo(supabase_url, service_role_key)
            return self._supabase_repo

        if not self._warned_ephemeral:
            logger.warning(
                "SUPABASE_SERVICE_ROLE_KEY is unset; hub economy is using ephemeral local SQLite (%s).",
                self.db_path,
            )
            self._warned_ephemeral = True
        if self._sqlite_repo is None:
            self._sqlite_repo = _SqliteRepo(self.db_path)
        return self._sqlite_repo

    def _scoped_repo(self) -> _RequestScopedRepo:
        return _RequestScopedRepo(self._repo())

    def _expiry_iso_for_earned(self, earned_kst: datetime) -> str:
        expire_date = earned_kst.date() + timedelta(days=SHELL_EXPIRE_DAYS)
        expire_dt = datetime(expire_date.year, expire_date.month, expire_date.day, 0, 0, 0, tzinfo=KST)
        return expire_dt.isoformat()

    def _ensure_wallet_and_expire(
        self, repo: _EconomyRepo, user_id: str, now_kst: datetime
    ) -> tuple[int, int, int, str | None, int, str]:
        """Ensure wallet exists, seed legacy tokens if needed, and expire lots >= 30d old.

        Returns (tokens, days_until_expiry, expired_shells_now, next_expiry_date, next_expiry_amount, last_activity_at).
        """
        iso_now = now_kst.isoformat()
        row = repo.get_wallet(user_id)
        if row is None:
            repo.upsert_wallet(user_id, 0, iso_now, iso_now)
            return 0, SHELL_EXPIRE_DAYS, 0, None, 0, iso_now

        last_activity_at = str(row.get("last_activity_at") or iso_now)
        lots = repo.list_lots(user_id)
        legacy_tokens = max(0, min(MAX_MISSION_SHELLS, int(row.get("tokens") or 0)))
        if len(lots) == 0 and legacy_tokens > 0:
            legacy_earned = _parse_iso(last_activity_at, now_kst)
            legacy_exp_iso = self._expiry_iso_for_earned(legacy_earned)
            repo.insert_lot(
                user_id,
                legacy_tokens,
                legacy_tokens,
                "legacy_migration",
                legacy_earned.isoformat(),
                legacy_exp_iso,
            )
            lots = repo.list_lots(user_id)

        expired_shells_now = 0
        surviving: list[tuple[int, int, datetime]] = []
        for lot in lots:
            rem = int(lot.get("remaining") or 0)
            if rem <= 0:
                continue
            exp_dt = _parse_iso(str(lot.get("expires_at") or ""), now_kst)
            if now_kst >= exp_dt:
                expired_shells_now += rem
                repo.update_lot_remaining(int(lot["id"]), 0)
            else:
                surviving.append((int(lot["id"]), rem, exp_dt))

        active_sum = sum(rem for _, rem, _ in surviving)
        if active_sum > MAX_MISSION_SHELLS:
            overflow = active_sum - MAX_MISSION_SHELLS
            trimmed: list[tuple[int, int, datetime]] = []
            for lot_id, rem, exp_dt in reversed(surviving):
                if overflow <= 0:
                    trimmed.append((lot_id, rem, exp_dt))
                    continue
                trim = min(rem, overflow)
                new_rem = rem - trim
                repo.update_lot_remaining(lot_id, new_rem)
                overflow -= trim
                if new_rem > 0:
                    trimmed.append((lot_id, new_rem, exp_dt))
            surviving = list(reversed(trimmed))

        total_tokens = max(0, min(MAX_MISSION_SHELLS, sum(rem for _, rem, _ in surviving)))
        if surviving:
            earliest_date = surviving[0][2].date()
            next_expiry_date: str | None = earliest_date.isoformat()
            next_expiry_amount = sum(rem for _, rem, dt in surviving if dt.date() == earliest_date)
            days_left = max(0, (earliest_date - now_kst.date()).days)
        else:
            next_expiry_date = None
            next_expiry_amount = 0
            days_left = SHELL_EXPIRE_DAYS

        if expired_shells_now > 0 or int(row.get("tokens") or 0) != total_tokens:
            repo.upsert_wallet(user_id, total_tokens, last_activity_at, iso_now)

        return (
            total_tokens,
            days_left,
            expired_shells_now,
            next_expiry_date,
            next_expiry_amount,
            last_activity_at,
        )

    def _deduct_lots_fifo(
        self, repo: _EconomyRepo, user_id: str, shells_to_spend: int
    ) -> str | None:
        if shells_to_spend <= 0:
            return None
        needed = shells_to_spend
        earliest_exp_iso: str | None = None
        for lot in repo.list_lots(user_id):
            if needed <= 0:
                break
            rem = int(lot.get("remaining") or 0)
            if rem <= 0:
                continue
            take = min(rem, needed)
            if earliest_exp_iso is None and lot.get("expires_at"):
                earliest_exp_iso = str(lot["expires_at"])
            repo.update_lot_remaining(int(lot["id"]), rem - take)
            needed -= take
        return earliest_exp_iso

    def _ensure_daily_pass(
        self, repo: _EconomyRepo, user_id: str, date_str: str, iso_now: str
    ) -> dict[str, Any]:
        existing = repo.get_daily_pass(user_id, date_str)
        if existing is not None:
            return {
                "user_id": user_id,
                "pass_date": date_str,
                "single_used": int(existing.get("single_used") or 0),
                "master_used": int(existing.get("master_used") or 0),
                "master_bonus": int(existing.get("master_bonus") or 0),
                "mix_used": int(existing.get("mix_used") or 0),
                "deep_coach_used": int(existing.get("deep_coach_used") or 0),
                "title_used": int(existing.get("title_used") or 0),
                "cover_used": int(existing.get("cover_used") or 0),
                "updated_at": str(existing.get("updated_at") or iso_now),
            }
        fresh = {
            "user_id": user_id,
            "pass_date": date_str,
            "single_used": 0,
            "master_used": 0,
            "master_bonus": 0,
            "mix_used": 0,
            "deep_coach_used": 0,
            "title_used": 0,
            "cover_used": 0,
            "updated_at": iso_now,
        }
        repo.upsert_daily_pass(fresh)
        return fresh

    def _build_status_payload(
        self,
        repo: _EconomyRepo,
        user_id: str,
        now_kst: datetime,
        *,
        expired_shells_recently: int = 0,
        is_admin: bool = False,
    ) -> dict[str, Any]:
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()

        (
            tokens,
            days_left,
            expired_check_shells,
            next_expiry_date,
            next_expiry_amount,
            _,
        ) = self._ensure_wallet_and_expire(repo, user_id, now_kst)
        total_expired_shells = expired_shells_recently + expired_check_shells
        pass_row = self._ensure_daily_pass(repo, user_id, date_str, iso_now)

        completed_rows = repo.list_daily_missions(user_id, date_str)
        completed_map = {str(r["mission_key"]): str(r["completed_at"]) for r in completed_rows}

        event_rows = repo.list_daily_missions(user_id, EVENT_SENTINEL_DATE)
        event_keys = {str(r["mission_key"]) for r in event_rows}
        studio_event_claimed = EVENT_STUDIO_COVER_GRANTED_KEY in event_keys
        cover_free_vouchers = (
            1
            if (studio_event_claimed and EVENT_STUDIO_COVER_USED_KEY not in event_keys)
            else 0
        )

        streak_row = repo.get_streak(user_id)
        raw_streak = int(streak_row["current_streak"]) if streak_row else 0
        longest_streak = int(streak_row["longest_streak"]) if streak_row else 0
        last_attend = str(streak_row.get("last_attend_date") or "") if streak_row else ""
        yesterday_str = (now_kst - timedelta(days=1)).strftime("%Y-%m-%d")
        if last_attend not in (date_str, yesterday_str):
            effective_streak = 0
        else:
            effective_streak = raw_streak

        single_used = int(pass_row["single_used"])
        master_used = int(pass_row["master_used"])
        master_bonus = int(pass_row["master_bonus"])
        mix_used = int(pass_row.get("mix_used") or 0)
        deep_used = int(pass_row["deep_coach_used"])
        title_used = int(pass_row["title_used"])
        cover_used = int(pass_row["cover_used"])

        master_free_total = DAILY_MASTER_BASE + master_bonus
        master_free_rem = max(0, master_free_total - master_used)
        mix_free_rem = max(0, DAILY_MIX_FREE - mix_used)
        deep_free_rem = max(0, DAILY_DEEP_COACH_FREE - deep_used)
        deep_total_rem = max(0, DAILY_DEEP_COACH_MAX - deep_used)
        cover_rem = max(0, DAILY_COVER_MAX - cover_used)

        missions_payload = []
        remaining_missions = 0
        for m in MISSION_DEFS:
            done = m["key"] in completed_map
            if not done:
                remaining_missions += 1
            missions_payload.append(
                {
                    **m,
                    "completed": done,
                    "completed_at": completed_map.get(m["key"]),
                }
            )

        next_milestone = 3 if effective_streak < 3 else 7
        return {
            "kst_date": date_str,
            "is_admin": is_admin,
            "mission_shells": tokens,
            "max_shells": MAX_MISSION_SHELLS,
            "days_until_expiry": days_left,
            "inactivity_expire_days": SHELL_EXPIRE_DAYS,
            "expired_recently": total_expired_shells > 0,
            "expired_shells_recently": total_expired_shells,
            "next_expiry_date": next_expiry_date,
            "next_expiry_amount": next_expiry_amount,
            "daily_pass": {
                "single_used": single_used,
                "single_limit": DAILY_SINGLE_LIMIT,
                "single_remaining": max(0, DAILY_SINGLE_LIMIT - single_used),
                "master_used": master_used,
                "master_free_total": master_free_total,
                "master_free_remaining": master_free_rem,
                "master_extra_shell_cost": MASTER_EXTRA_SHELL_COST,
                "mix_used": mix_used,
                "mix_free_limit": DAILY_MIX_FREE,
                "mix_free_remaining": mix_free_rem,
                "mix_extra_shell_cost": MIX_EXTRA_SHELL_COST,
                "mix_preview_limit": 6,
                "deep_coach_used": deep_used,
                "deep_coach_free_limit": DAILY_DEEP_COACH_FREE,
                "deep_coach_free_remaining": deep_free_rem,
                "deep_coach_daily_limit": DAILY_DEEP_COACH_MAX,
                "deep_coach_daily_remaining": deep_total_rem,
                "deep_coach_shell_cost": DEEP_COACH_SHELL_COST,
                "title_used": title_used,
                "title_ep_shell_cost": TITLE_EP_SHELL_COST,
                "title_shell_cost": TITLE_SHELL_COST,
                "cover_used": cover_used,
                "cover_daily_limit": DAILY_COVER_MAX,
                "cover_daily_remaining": cover_rem,
                "cover_shell_cost": COVER_SHELL_COST,
                "cover_free_vouchers": cover_free_vouchers,
                "studio_cover_event_claimed": studio_event_claimed,
            },
            "streak": {
                "current": effective_streak,
                "longest": longest_streak,
                "attended_today": last_attend == date_str,
                "next_milestone": next_milestone,
                "day3_bonus": 2,
                "day7_bonus": 4,
            },
            "missions": missions_payload,
            "remaining_missions_count": remaining_missions,
        }

    def get_status(
        self, user_id: str, now_dt: datetime | None = None, *, is_admin: bool = False
    ) -> dict[str, Any]:
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        with self._op_lock(user_id):
            repo = self._scoped_repo()
            repo.preload(user_id, date_str)
            return self._build_status_payload(repo, user_id, now_kst, is_admin=is_admin)

    def grant_studio_cover_event_voucher(
        self, user_id: str, now_dt: datetime | None = None, *, is_admin: bool = False
    ) -> dict[str, Any]:
        """Idempotently grant one-time free AI Album Cover voucher for publishing My Studio."""
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()
        with self._op_lock(user_id):
            repo = self._scoped_repo()
            repo.preload(user_id, date_str)
            event_rows = repo.list_daily_missions(user_id, EVENT_SENTINEL_DATE)
            event_keys = {str(r["mission_key"]) for r in event_rows}
            newly_granted = EVENT_STUDIO_COVER_GRANTED_KEY not in event_keys
            if newly_granted:
                repo.insert_daily_mission(
                    user_id,
                    EVENT_SENTINEL_DATE,
                    EVENT_STUDIO_COVER_GRANTED_KEY,
                    0,
                    0,
                    iso_now,
                )
            economy = self._build_status_payload(repo, user_id, now_kst, is_admin=is_admin)
            return {"newly_granted": newly_granted, "economy": economy}

    def complete_mission(
        self,
        user_id: str,
        mission_key: str,
        now_dt: datetime | None = None,
        *,
        is_admin: bool = False,
    ) -> dict[str, Any]:
        defn = _MISSION_BY_KEY.get(mission_key)
        if defn is None:
            raise EconomyError("invalid_mission", "존재하지 않는 미션입니다.", 404)

        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        yesterday_str = (now_kst - timedelta(days=1)).strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()

        with self._op_lock(user_id):
            repo = self._scoped_repo()
            repo.preload(user_id, date_str)
            tokens, _, expired_shells_now, _, _, _ = self._ensure_wallet_and_expire(
                repo, user_id, now_kst
            )
            pass_row = self._ensure_daily_pass(repo, user_id, date_str, iso_now)

            completed_today = {
                str(r["mission_key"]) for r in repo.list_daily_missions(user_id, date_str)
            }
            if mission_key in completed_today:
                economy = self._build_status_payload(
                    repo,
                    user_id,
                    now_kst,
                    expired_shells_recently=expired_shells_now,
                    is_admin=is_admin,
                )
                return {
                    "newly_completed": False,
                    "mission_key": mission_key,
                    "shells_awarded": 0,
                    "streak_bonus_shells": 0,
                    "master_bonus_awarded": 0,
                    "capped_at_max": False,
                    "economy": economy,
                }

            if not is_admin and isinstance(self._repo(), _SupabaseRestRepo):
                if mission_key == "single_analysis" and int(pass_row.get("single_used") or 0) < 1:
                    raise EconomyError(
                        "mission_not_met",
                        "먼저 1곡 기본 분석을 1회 완료해 주세요.",
                        400,
                    )
                if mission_key == "community_activity":
                    kst_midnight = datetime(
                        now_kst.year, now_kst.month, now_kst.day, 0, 0, 0, tzinfo=KST
                    ).isoformat()
                    raw_sb = self._repo()
                    if isinstance(raw_sb, _SupabaseRestRepo):
                        try:
                            p_rows = raw_sb._request(
                                "GET",
                                "community_posts",
                                params={
                                    "user_id": f"eq.{user_id}",
                                    "created_at": f"gte.{kst_midnight}",
                                    "select": "id",
                                    "limit": "1",
                                },
                            )
                            c_rows = []
                            if not (isinstance(p_rows, list) and p_rows):
                                c_rows = raw_sb._request(
                                    "GET",
                                    "community_comments",
                                    params={
                                        "user_id": f"eq.{user_id}",
                                        "created_at": f"gte.{kst_midnight}",
                                        "select": "id",
                                        "limit": "1",
                                    },
                                )
                            if not ((isinstance(p_rows, list) and p_rows) or (isinstance(c_rows, list) and c_rows)):
                                raise EconomyError(
                                    "mission_not_met",
                                    "커뮤니티 게시글 또는 댓글을 먼저 작성해 주세요.",
                                    400,
                                )
                        except EconomyError:
                            raise
                        except Exception as exc:
                            logger.warning("community_activity check failed for %s: %s", user_id, exc)

            base_shells = int(defn["reward_shells"])
            master_bonus_awarded = int(defn["reward_master_bonus"])
            streak_bonus_shells = 0

            if mission_key == "attendance":
                s_row = repo.get_streak(user_id)
                prev_streak = int(s_row["current_streak"]) if s_row else 0
                prev_longest = int(s_row["longest_streak"]) if s_row else 0
                last_attend = str(s_row.get("last_attend_date") or "") if s_row else ""

                if last_attend == date_str:
                    new_streak = prev_streak
                elif last_attend == yesterday_str:
                    new_streak = (prev_streak % 7) + 1 if prev_streak >= 7 else prev_streak + 1
                else:
                    new_streak = 1

                if new_streak == 3:
                    streak_bonus_shells = 2
                elif new_streak == 7:
                    streak_bonus_shells = 4

                new_longest = max(prev_longest, new_streak)
                repo.upsert_streak(user_id, new_streak, new_longest, date_str, iso_now)

            intended_shells = base_shells + streak_bonus_shells
            next_tokens = min(MAX_MISSION_SHELLS, tokens + intended_shells)
            actual_shells_added = next_tokens - tokens
            capped_at_max = tokens + intended_shells > MAX_MISSION_SHELLS

            if actual_shells_added > 0:
                repo.insert_lot(
                    user_id,
                    actual_shells_added,
                    actual_shells_added,
                    f"mission:{mission_key}",
                    iso_now,
                    self._expiry_iso_for_earned(now_kst),
                )

            repo.upsert_wallet(user_id, next_tokens, iso_now, iso_now)

            if master_bonus_awarded > 0:
                pass_row["master_bonus"] += master_bonus_awarded
                pass_row["updated_at"] = iso_now
                repo.upsert_daily_pass(pass_row)

            repo.insert_daily_mission(
                user_id,
                date_str,
                mission_key,
                actual_shells_added,
                master_bonus_awarded,
                iso_now,
            )

            economy = self._build_status_payload(
                repo,
                user_id,
                now_kst,
                expired_shells_recently=expired_shells_now,
                is_admin=is_admin,
            )
            return {
                "newly_completed": True,
                "mission_key": mission_key,
                "shells_awarded": actual_shells_added,
                "streak_bonus_shells": streak_bonus_shells,
                "master_bonus_awarded": master_bonus_awarded,
                "capped_at_max": capped_at_max,
                "economy": economy,
            }

    def consume_feature(
        self,
        user_id: str,
        feature: FeatureKey,
        now_dt: datetime | None = None,
        *,
        is_admin: bool = False,
        track_count: int | None = None,
        record_refund_receipt: bool = True,
    ) -> dict[str, Any]:
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()

        with self._op_lock(user_id):
            repo = self._scoped_repo()
            repo.preload(user_id, date_str)
            tokens, _, expired_shells_now, _, _, _ = self._ensure_wallet_and_expire(
                repo, user_id, now_kst
            )
            pass_row = self._ensure_daily_pass(repo, user_id, date_str, iso_now)

            if is_admin:
                if feature not in (
                    "single_analysis",
                    "mastering",
                    "ai_mixing",
                    "deep_coach",
                    "title_picker",
                    "album_cover",
                ):
                    raise EconomyError("invalid_feature", "지원하지 않는 기능입니다.", 400)
                economy = self._build_status_payload(
                    repo,
                    user_id,
                    now_kst,
                    expired_shells_recently=expired_shells_now,
                    is_admin=True,
                )
                return {
                    "allowed": True,
                    "feature": feature,
                    "used_source": "admin",
                    "shells_spent": 0,
                    "delegation_token": issue_delegation_token(user_id, feature),
                    "economy": economy,
                }

            single_used = int(pass_row["single_used"])
            master_used = int(pass_row["master_used"])
            master_bonus = int(pass_row["master_bonus"])
            mix_used = int(pass_row.get("mix_used") or 0)
            deep_used = int(pass_row["deep_coach_used"])
            cover_used = int(pass_row["cover_used"])

            shells_spent = 0
            used_source: Literal["daily_pass", "mission_shells"] = "daily_pass"

            if feature == "single_analysis":
                if single_used >= DAILY_SINGLE_LIMIT:
                    raise EconomyError(
                        "daily_limit_reached",
                        f"오늘 1곡 기본 분석 한도({DAILY_SINGLE_LIMIT}회)를 모두 사용했습니다. 내일 0시(KST)에 리셋됩니다.",
                        429,
                    )
                pass_row["single_used"] = single_used + 1

            elif feature == "mastering":
                free_total = DAILY_MASTER_BASE + master_bonus
                if master_used < free_total:
                    pass_row["master_used"] = master_used + 1
                else:
                    if tokens < MASTER_EXTRA_SHELL_COST:
                        raise EconomyError(
                            "insufficient_shells",
                            f"오늘 마스터링 무료 횟수를 모두 사용했습니다. 추가 이용에는 미션 조개 {MASTER_EXTRA_SHELL_COST}개가 필요합니다.",
                            402,
                        )
                    shells_spent = MASTER_EXTRA_SHELL_COST
                    used_source = "mission_shells"
                    pass_row["master_used"] = master_used + 1

            elif feature == "ai_mixing":
                if mix_used < DAILY_MIX_FREE:
                    pass_row["mix_used"] = mix_used + 1
                else:
                    if tokens < MIX_EXTRA_SHELL_COST:
                        msg = (
                            f"오늘 1트랙 AI 보정 무료 횟수({DAILY_MIX_FREE}회)를 모두 사용했습니다. 추가 풀트랙 저장에는 미션 조개 {MIX_EXTRA_SHELL_COST}개가 필요합니다."
                            if DAILY_MIX_FREE > 0
                            else f"1트랙 풀트랙 보정 저장에는 미션 조개 {MIX_EXTRA_SHELL_COST}개가 필요합니다. 오늘의 미션으로 조개를 모으거나, 보컬+비트가 따로 있다면 무료 2트랙 AI 믹스를 이용해 보세요."
                        )
                        raise EconomyError(
                            "insufficient_shells",
                            msg,
                            402,
                        )
                    shells_spent = MIX_EXTRA_SHELL_COST
                    used_source = "mission_shells"
                    pass_row["mix_used"] = mix_used + 1

            elif feature == "deep_coach":
                if deep_used >= DAILY_DEEP_COACH_MAX:
                    raise EconomyError(
                        "daily_limit_reached",
                        f"Deep Coach는 하루 최대 {DAILY_DEEP_COACH_MAX}회까지 이용할 수 있습니다. 내일 0시(KST)에 리셋됩니다.",
                        429,
                    )
                if deep_used < DAILY_DEEP_COACH_FREE:
                    pass_row["deep_coach_used"] = deep_used + 1
                else:
                    if tokens < DEEP_COACH_SHELL_COST:
                        raise EconomyError(
                            "insufficient_shells",
                            f"Deep Coach 추가 이용에는 미션 조개 {DEEP_COACH_SHELL_COST}개가 필요합니다. 오늘의 미션으로 조개를 모아보세요.",
                            402,
                        )
                    shells_spent = DEEP_COACH_SHELL_COST
                    used_source = "mission_shells"
                    pass_row["deep_coach_used"] = deep_used + 1

            elif feature == "title_picker":
                cost, resolved_source = resolve_title_picker_cost(track_count)
                if tokens < cost:
                    raise EconomyError(
                        "insufficient_shells",
                        f"타이틀 선정에는 조개 {cost}개가 필요합니다. 오늘의 미션으로 조개를 모아보세요.",
                        402,
                    )
                shells_spent = cost
                used_source = resolved_source
                pass_row["title_used"] = int(pass_row["title_used"]) + 1

            elif feature == "album_cover":
                if cover_used >= DAILY_COVER_MAX:
                    raise EconomyError(
                        "daily_limit_reached",
                        "AI 앨범 커버는 조개를 보유해도 하루 최대 1회만 생성할 수 있습니다. 내일 0시(KST)에 리셋됩니다.",
                        429,
                    )
                event_rows = repo.list_daily_missions(user_id, EVENT_SENTINEL_DATE)
                event_keys = {str(r["mission_key"]) for r in event_rows}
                has_free_voucher = (
                    EVENT_STUDIO_COVER_GRANTED_KEY in event_keys
                    and EVENT_STUDIO_COVER_USED_KEY not in event_keys
                )
                if has_free_voucher:
                    repo.insert_daily_mission(
                        user_id,
                        EVENT_SENTINEL_DATE,
                        EVENT_STUDIO_COVER_USED_KEY,
                        0,
                        0,
                        iso_now,
                    )
                    shells_spent = 0
                    used_source = "event_voucher"
                    pass_row["cover_used"] = cover_used + 1
                else:
                    if tokens < COVER_SHELL_COST:
                        raise EconomyError(
                            "insufficient_shells",
                            f"AI 앨범 커버(1장 정밀 생성)에는 미션 조개 {COVER_SHELL_COST}개가 필요합니다.",
                            402,
                        )
                    shells_spent = COVER_SHELL_COST
                    used_source = "mission_shells"
                    pass_row["cover_used"] = cover_used + 1

            else:
                raise EconomyError("invalid_feature", "지원하지 않는 기능입니다.", 400)

            earliest_exp_iso: str | None = None
            if shells_spent > 0:
                earliest_exp_iso = self._deduct_lots_fifo(repo, user_id, shells_spent)
                repo.upsert_wallet(user_id, max(0, tokens - shells_spent), iso_now, iso_now)

            pass_row["updated_at"] = iso_now
            repo.upsert_daily_pass(pass_row)
            del_nonce = secrets.token_hex(8)
            if record_refund_receipt:
                self._record_refundable_consume(
                    user_id,
                    feature,
                    shells_spent,
                    pass_date=date_str,
                    used_source=used_source,
                    earliest_exp_iso=earliest_exp_iso,
                    nonce=del_nonce,
                )

            economy = self._build_status_payload(
                repo,
                user_id,
                now_kst,
                expired_shells_recently=expired_shells_now,
                is_admin=is_admin,
            )
            return {
                "allowed": True,
                "feature": feature,
                "used_source": used_source,
                "shells_spent": shells_spent,
                "delegation_token": issue_delegation_token(user_id, feature, nonce=del_nonce),
                "economy": economy,
            }

    def refund_feature(
        self,
        user_id: str,
        feature: FeatureKey,
        shells_spent: int = 0,
        now_dt: datetime | None = None,
        *,
        is_admin: bool = False,
        require_receipt: bool = False,
        refund_voucher: bool = False,
    ) -> dict[str, Any]:
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()
        col_map = {
            "single_analysis": "single_used",
            "mastering": "master_used",
            "ai_mixing": "mix_used",
            "deep_coach": "deep_coach_used",
            "title_picker": "title_used",
            "album_cover": "cover_used",
        }
        col = col_map.get(feature)
        if not col:
            raise EconomyError("invalid_feature", "지원하지 않는 기능입니다.", 400)

        safe_refund = max(0, min(MAX_MISSION_SHELLS, int(shells_spent)))
        with self._op_lock(user_id):
            repo = self._scoped_repo()
            repo.preload(user_id, date_str)
            tokens, _, _, _, _, last_activity_at = self._ensure_wallet_and_expire(
                repo, user_id, now_kst
            )

            if is_admin:
                economy = self._build_status_payload(repo, user_id, now_kst, is_admin=True)
                return {"refunded": False, "economy": economy}

            receipt = self._pop_refundable_consume(user_id, feature, safe_refund)
            if require_receipt and receipt is None:
                raise EconomyError(
                    "no_refundable_consume",
                    "환불 가능한 최근 차감 내역이 없습니다.",
                    400,
                )

            target_pass_date = date_str
            effective_refund_voucher = bool(refund_voucher)
            restore_exp_iso = self._expiry_iso_for_earned(now_kst)
            if receipt is not None:
                rec_shells, rec_pass_date, rec_source, rec_exp_iso, rec_nonce = receipt
                if require_receipt and rec_nonce:
                    try:
                        done_rows = repo.list_daily_missions(user_id, DONE_NONCE_SENTINEL_DATE)
                        if any(str(r.get("mission_key")) == f"done:{rec_nonce}" for r in done_rows):
                            raise EconomyError(
                                "already_completed",
                                "이미 완료된 작업은 환불할 수 없습니다.",
                                400,
                            )
                    except EconomyError:
                        raise
                    except Exception:
                        pass
                safe_refund = min(safe_refund, rec_shells)
                if rec_pass_date:
                    target_pass_date = rec_pass_date
                if rec_source == "event_voucher":
                    effective_refund_voucher = True
                if rec_exp_iso:
                    parsed_exp = _parse_iso(rec_exp_iso, now_kst)
                    if parsed_exp > now_kst:
                        restore_exp_iso = rec_exp_iso

            pass_row = self._ensure_daily_pass(repo, user_id, target_pass_date, iso_now)
            pass_row[col] = max(0, int(pass_row.get(col) or 0) - 1)
            pass_row["updated_at"] = iso_now
            repo.upsert_daily_pass(pass_row)

            if feature == "album_cover" and effective_refund_voucher:
                repo.delete_daily_mission(
                    user_id,
                    EVENT_SENTINEL_DATE,
                    EVENT_STUDIO_COVER_USED_KEY,
                )

            if safe_refund > 0:
                next_tokens = min(MAX_MISSION_SHELLS, tokens + safe_refund)
                actual_refund_shells = next_tokens - tokens
                if actual_refund_shells > 0:
                    repo.insert_lot(
                        user_id,
                        actual_refund_shells,
                        actual_refund_shells,
                        f"refund:{feature}",
                        iso_now,
                        restore_exp_iso,
                    )
                repo.upsert_wallet(user_id, next_tokens, last_activity_at, iso_now)

            economy = self._build_status_payload(repo, user_id, now_kst, is_admin=is_admin)
            return {"refunded": True, "economy": economy}

    def refund_spent_shells(
        self,
        user_id: str,
        amount: int,
        *,
        reason: str = "studio_rollback",
        now_dt: datetime | None = None,
    ) -> dict[str, Any]:
        """Compensating refund when a downstream studio inventory grant fails after spend_shells."""
        restore = max(0, min(MAX_MISSION_SHELLS, int(amount)))
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()
        with self._op_lock(user_id):
            repo = self._scoped_repo()
            repo.preload(user_id, date_str)
            tokens, _, _, _, _, last_activity_at = self._ensure_wallet_and_expire(
                repo, user_id, now_kst
            )
            if restore > 0:
                next_tokens = min(MAX_MISSION_SHELLS, tokens + restore)
                actual = next_tokens - tokens
                if actual > 0:
                    repo.insert_lot(
                        user_id,
                        actual,
                        actual,
                        f"refund:{reason}",
                        iso_now,
                        self._expiry_iso_for_earned(now_kst),
                    )
                repo.upsert_wallet(user_id, next_tokens, last_activity_at, iso_now)
            return self._build_status_payload(repo, user_id, now_kst, is_admin=False)

    def spend_shells(
        self,
        user_id: str,
        amount: int,
        *,
        reason: str = "studio_item",
        is_admin: bool = False,
        now_dt: datetime | None = None,
    ) -> dict[str, Any]:
        """Atomically deduct mission shells (FIFO lots) for permanent studio purchases."""
        cost = max(0, int(amount))
        if cost <= 0:
            raise EconomyError("invalid_amount", "차감 조개 수량이 올바르지 않습니다.", 400)
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()

        with self._op_lock(user_id):
            repo = self._scoped_repo()
            repo.preload(user_id, date_str)
            tokens, _, expired_shells_now, _, _, _ = self._ensure_wallet_and_expire(
                repo, user_id, now_kst
            )
            if is_admin:
                return self._build_status_payload(
                    repo,
                    user_id,
                    now_kst,
                    expired_shells_recently=expired_shells_now,
                    is_admin=True,
                )
            if tokens < cost:
                raise EconomyError(
                    "insufficient_shells",
                    f"조개가 부족합니다. ({cost}개 필요 · 현재 {tokens}개)",
                    402,
                )
            self._deduct_lots_fifo(repo, user_id, cost)
            repo.upsert_wallet(user_id, max(0, tokens - cost), iso_now, iso_now)
            logger.info("Spent %d shells for user=%s reason=%s", cost, user_id, reason)
            return self._build_status_payload(
                repo,
                user_id,
                now_kst,
                expired_shells_recently=expired_shells_now,
                is_admin=False,
            )

    def get_lifetime_activity_stats(self, user_id: str) -> dict[str, int]:
        """Aggregate lifetime counts for permanent studio trophy unlocks."""
        try:
            with self._op_lock(user_id):
                repo = self._scoped_repo()
                rows = repo.list_all_daily_passes(user_id)
                streak = repo.get_streak(user_id) or {}
        except Exception as exc:
            logger.warning("Failed to aggregate lifetime stats for %s: %s", user_id, exc)
            return {
                "total_analyses": 0,
                "total_mix_masters": 0,
                "total_covers": 0,
                "total_actions": 0,
                "longest_streak": 0,
            }

        total_analyses = 0
        total_mix_masters = 0
        total_covers = 0
        total_titles = 0
        for row in rows:
            total_analyses += int(row.get("single_used") or 0)
            total_mix_masters += int(row.get("master_used") or 0) + int(row.get("mix_used") or 0)
            total_covers += int(row.get("cover_used") or 0)
            total_titles += int(row.get("title_used") or 0)
        longest_streak = int(streak.get("longest_streak") or 0)
        total_actions = total_analyses + total_mix_masters + total_covers + total_titles
        return {
            "total_analyses": total_analyses,
            "total_mix_masters": total_mix_masters,
            "total_covers": total_covers,
            "total_actions": total_actions,
            "longest_streak": longest_streak,
        }


HUB_ECONOMY = HubEconomyStore()
