"""Server-authoritative daily pass, mission shell wallet (cap 20, FIFO 30d lot expiry), and streak ledger."""

from __future__ import annotations

import os
import sqlite3
import threading
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Literal

from app.config import DATA_DIR
from app.core.security import KST

MAX_MISSION_SHELLS = 20
SHELL_EXPIRE_DAYS = 30
INACTIVITY_EXPIRE_DAYS = SHELL_EXPIRE_DAYS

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
DAILY_DEEP_COACH_FREE = 1
DAILY_DEEP_COACH_MAX = 3
DAILY_COVER_MAX = 1

MASTER_EXTRA_SHELL_COST = 2
DEEP_COACH_SHELL_COST = 3
TITLE_SHELL_COST = 3
COVER_SHELL_COST = 5

FeatureKey = Literal[
    "single_analysis",
    "mastering",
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
        "key": "rhyme_checker",
        "title": "라임 체커 1회 실행",
        "description": "가사 라임 분석(무제한)을 1회 이상 실행",
        "reward_shells": 1,
        "reward_master_bonus": 0,
        "action_path": "/studio",
        "cta_label": "라임 체커 열기",
    },
    {
        "key": "community_activity",
        "title": "커뮤니티 글·댓글 1회",
        "description": "게시판 글 또는 피드백 댓글 작성 시 AI 마스터링 +1회 추가",
        "reward_shells": 1,
        "reward_master_bonus": 1,
        "action_path": "/community",
        "cta_label": "게시판으로 이동",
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
        "key": "daily_quiz",
        "title": "오늘의 3분 퀴즈 통과",
        "description": "커뮤니티 오디오 퀴즈 2문항 이상 정답 달성",
        "reward_shells": 1,
        "reward_master_bonus": 0,
        "action_path": "/community",
        "cta_label": "퀴즈 풀러 가기",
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
        dt = datetime.fromisoformat(raw)
        return _to_kst_dt(dt)
    except ValueError:
        return fallback


class HubEconomyStore:
    """Thread-safe SQLite ledger for KKIRI the plug hub daily passes & mission shells."""

    def __init__(self, db_path: Path | None = None) -> None:
        default_path = os.getenv("KKIRI_HUB_ECONOMY_DB", "").strip()
        self.db_path = db_path or (
            Path(default_path) if default_path else DATA_DIR / "hub_economy.sqlite3"
        )
        self._lock = threading.Lock()
        self._init_db()

    def _connect(self) -> sqlite3.Connection:
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        conn = sqlite3.connect(str(self.db_path), isolation_level=None, timeout=10.0)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_db(self) -> None:
        with self._lock:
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
            finally:
                conn.close()

    def _expiry_iso_for_earned(self, earned_kst: datetime) -> str:
        expire_date = (earned_kst.date() + timedelta(days=SHELL_EXPIRE_DAYS))
        expire_dt = datetime(expire_date.year, expire_date.month, expire_date.day, 0, 0, 0, tzinfo=KST)
        return expire_dt.isoformat()

    def _ensure_wallet_and_expire(
        self, conn: sqlite3.Connection, user_id: str, now_kst: datetime
    ) -> tuple[int, int, int, str | None, int]:
        """Ensure wallet exists, seed legacy tokens if needed, and expire lots >= 30d old.

        Returns (tokens, days_until_expiry, expired_shells_now, next_expiry_date, next_expiry_amount).
        """
        iso_now = now_kst.isoformat()
        row = conn.execute(
            "SELECT tokens, last_activity_at FROM hub_mission_wallets WHERE user_id = ?",
            (user_id,),
        ).fetchone()
        if row is None:
            conn.execute(
                """
                INSERT INTO hub_mission_wallets (user_id, tokens, last_activity_at, updated_at)
                VALUES (?, 0, ?, ?)
                """,
                (user_id, iso_now, iso_now),
            )
            return 0, SHELL_EXPIRE_DAYS, 0, None, 0

        existing_lots = conn.execute(
            "SELECT COUNT(*) AS cnt FROM hub_mission_shell_lots WHERE user_id = ?",
            (user_id,),
        ).fetchone()
        legacy_tokens = max(0, min(MAX_MISSION_SHELLS, int(row["tokens"] or 0)))
        if (existing_lots["cnt"] if existing_lots else 0) == 0 and legacy_tokens > 0:
            legacy_earned = _parse_iso(row["last_activity_at"], now_kst)
            legacy_exp_iso = self._expiry_iso_for_earned(legacy_earned)
            conn.execute(
                """
                INSERT INTO hub_mission_shell_lots (user_id, amount, remaining, source, earned_at, expires_at)
                VALUES (?, ?, ?, 'legacy_migration', ?, ?)
                """,
                (user_id, legacy_tokens, legacy_tokens, legacy_earned.isoformat(), legacy_exp_iso),
            )

        active_lots = conn.execute(
            """
            SELECT id, remaining, expires_at
            FROM hub_mission_shell_lots
            WHERE user_id = ? AND remaining > 0
            ORDER BY expires_at ASC, id ASC
            """,
            (user_id,),
        ).fetchall()

        expired_shells_now = 0
        surviving: list[tuple[int, datetime]] = []
        for lot in active_lots:
            rem = int(lot["remaining"] or 0)
            exp_dt = _parse_iso(lot["expires_at"], now_kst)
            if now_kst >= exp_dt:
                expired_shells_now += rem
                conn.execute(
                    "UPDATE hub_mission_shell_lots SET remaining = 0 WHERE id = ?",
                    (int(lot["id"]),),
                )
            else:
                surviving.append((rem, exp_dt))

        total_tokens = max(0, min(MAX_MISSION_SHELLS, sum(rem for rem, _ in surviving)))
        if surviving:
            earliest_date = surviving[0][1].date()
            next_expiry_date = earliest_date.isoformat()
            next_expiry_amount = sum(rem for rem, dt in surviving if dt.date() == earliest_date)
            days_left = max(0, (earliest_date - now_kst.date()).days)
        else:
            next_expiry_date = None
            next_expiry_amount = 0
            days_left = SHELL_EXPIRE_DAYS

        if expired_shells_now > 0 or int(row["tokens"] or 0) != total_tokens:
            conn.execute(
                """
                UPDATE hub_mission_wallets
                SET tokens = ?, updated_at = ?
                WHERE user_id = ?
                """,
                (total_tokens, iso_now, user_id),
            )

        return total_tokens, days_left, expired_shells_now, next_expiry_date, next_expiry_amount

    def _deduct_lots_fifo(
        self, conn: sqlite3.Connection, user_id: str, shells_to_spend: int
    ) -> None:
        if shells_to_spend <= 0:
            return
        rows = conn.execute(
            """
            SELECT id, remaining
            FROM hub_mission_shell_lots
            WHERE user_id = ? AND remaining > 0
            ORDER BY expires_at ASC, id ASC
            """,
            (user_id,),
        ).fetchall()
        needed = shells_to_spend
        for row in rows:
            if needed <= 0:
                break
            rem = int(row["remaining"] or 0)
            take = min(rem, needed)
            conn.execute(
                "UPDATE hub_mission_shell_lots SET remaining = ? WHERE id = ?",
                (rem - take, int(row["id"])),
            )
            needed -= take

    def _ensure_daily_pass(
        self, conn: sqlite3.Connection, user_id: str, date_str: str, iso_now: str
    ) -> sqlite3.Row:
        conn.execute(
            """
            INSERT OR IGNORE INTO hub_daily_passes (
                user_id, pass_date, single_used, master_used, master_bonus,
                deep_coach_used, title_used, cover_used, updated_at
            )
            VALUES (?, ?, 0, 0, 0, 0, 0, 0, ?)
            """,
            (user_id, date_str, iso_now),
        )
        return conn.execute(
            "SELECT * FROM hub_daily_passes WHERE user_id = ? AND pass_date = ?",
            (user_id, date_str),
        ).fetchone()

    def _build_status_payload(
        self,
        conn: sqlite3.Connection,
        user_id: str,
        now_kst: datetime,
        *,
        expired_shells_recently: int = 0,
        is_admin: bool = False,
    ) -> dict[str, Any]:
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()

        tokens, days_left, expired_check_shells, next_expiry_date, next_expiry_amount = (
            self._ensure_wallet_and_expire(conn, user_id, now_kst)
        )
        total_expired_shells = expired_shells_recently + expired_check_shells
        pass_row = self._ensure_daily_pass(conn, user_id, date_str, iso_now)

        completed_rows = conn.execute(
            "SELECT mission_key, completed_at FROM hub_daily_missions WHERE user_id = ? AND mission_date = ?",
            (user_id, date_str),
        ).fetchall()
        completed_map = {str(r["mission_key"]): str(r["completed_at"]) for r in completed_rows}

        streak_row = conn.execute(
            "SELECT current_streak, longest_streak, last_attend_date FROM hub_attendance_streaks WHERE user_id = ?",
            (user_id,),
        ).fetchone()
        raw_streak = int(streak_row["current_streak"]) if streak_row else 0
        longest_streak = int(streak_row["longest_streak"]) if streak_row else 0
        last_attend = str(streak_row["last_attend_date"] or "") if streak_row else ""
        yesterday_str = (now_kst - timedelta(days=1)).strftime("%Y-%m-%d")
        if last_attend not in (date_str, yesterday_str):
            effective_streak = 0
        else:
            effective_streak = raw_streak

        single_used = int(pass_row["single_used"])
        master_used = int(pass_row["master_used"])
        master_bonus = int(pass_row["master_bonus"])
        deep_used = int(pass_row["deep_coach_used"])
        title_used = int(pass_row["title_used"])
        cover_used = int(pass_row["cover_used"])

        master_free_total = DAILY_MASTER_BASE + master_bonus
        master_free_rem = max(0, master_free_total - master_used)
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
                "deep_coach_used": deep_used,
                "deep_coach_free_limit": DAILY_DEEP_COACH_FREE,
                "deep_coach_free_remaining": deep_free_rem,
                "deep_coach_daily_limit": DAILY_DEEP_COACH_MAX,
                "deep_coach_daily_remaining": deep_total_rem,
                "deep_coach_shell_cost": DEEP_COACH_SHELL_COST,
                "title_used": title_used,
                "title_shell_cost": TITLE_SHELL_COST,
                "cover_used": cover_used,
                "cover_daily_limit": DAILY_COVER_MAX,
                "cover_daily_remaining": cover_rem,
                "cover_shell_cost": COVER_SHELL_COST,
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
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                payload = self._build_status_payload(conn, user_id, now_kst, is_admin=is_admin)
                conn.commit()
                return payload
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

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

        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                tokens, _, expired_shells_now, _, _ = self._ensure_wallet_and_expire(
                    conn, user_id, now_kst
                )
                self._ensure_daily_pass(conn, user_id, date_str, iso_now)

                already = conn.execute(
                    "SELECT 1 FROM hub_daily_missions WHERE user_id = ? AND mission_date = ? AND mission_key = ?",
                    (user_id, date_str, mission_key),
                ).fetchone()
                if already is not None:
                    economy = self._build_status_payload(
                        conn,
                        user_id,
                        now_kst,
                        expired_shells_recently=expired_shells_now,
                        is_admin=is_admin,
                    )
                    conn.commit()
                    return {
                        "newly_completed": False,
                        "mission_key": mission_key,
                        "shells_awarded": 0,
                        "streak_bonus_shells": 0,
                        "master_bonus_awarded": 0,
                        "capped_at_max": False,
                        "economy": economy,
                    }

                base_shells = int(defn["reward_shells"])
                master_bonus_awarded = int(defn["reward_master_bonus"])
                streak_bonus_shells = 0

                if mission_key == "attendance":
                    s_row = conn.execute(
                        "SELECT current_streak, longest_streak, last_attend_date FROM hub_attendance_streaks WHERE user_id = ?",
                        (user_id,),
                    ).fetchone()
                    prev_streak = int(s_row["current_streak"]) if s_row else 0
                    prev_longest = int(s_row["longest_streak"]) if s_row else 0
                    last_attend = str(s_row["last_attend_date"] or "") if s_row else ""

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
                    conn.execute(
                        """
                        INSERT INTO hub_attendance_streaks (user_id, current_streak, longest_streak, last_attend_date, updated_at)
                        VALUES (?, ?, ?, ?, ?)
                        ON CONFLICT(user_id) DO UPDATE SET
                            current_streak = excluded.current_streak,
                            longest_streak = excluded.longest_streak,
                            last_attend_date = excluded.last_attend_date,
                            updated_at = excluded.updated_at
                        """,
                        (user_id, new_streak, new_longest, date_str, iso_now),
                    )

                intended_shells = base_shells + streak_bonus_shells
                next_tokens = min(MAX_MISSION_SHELLS, tokens + intended_shells)
                actual_shells_added = next_tokens - tokens
                capped_at_max = tokens + intended_shells > MAX_MISSION_SHELLS

                if actual_shells_added > 0:
                    conn.execute(
                        """
                        INSERT INTO hub_mission_shell_lots (
                            user_id, amount, remaining, source, earned_at, expires_at
                        )
                        VALUES (?, ?, ?, ?, ?, ?)
                        """,
                        (
                            user_id,
                            actual_shells_added,
                            actual_shells_added,
                            f"mission:{mission_key}",
                            iso_now,
                            self._expiry_iso_for_earned(now_kst),
                        ),
                    )

                conn.execute(
                    """
                    UPDATE hub_mission_wallets
                    SET tokens = ?, last_activity_at = ?, updated_at = ?
                    WHERE user_id = ?
                    """,
                    (next_tokens, iso_now, iso_now, user_id),
                )

                if master_bonus_awarded > 0:
                    conn.execute(
                        """
                        UPDATE hub_daily_passes
                        SET master_bonus = master_bonus + ?, updated_at = ?
                        WHERE user_id = ? AND pass_date = ?
                        """,
                        (master_bonus_awarded, iso_now, user_id, date_str),
                    )

                conn.execute(
                    """
                    INSERT INTO hub_daily_missions (
                        user_id, mission_date, mission_key, reward_shells, reward_master_bonus, completed_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?)
                    """,
                    (user_id, date_str, mission_key, actual_shells_added, master_bonus_awarded, iso_now),
                )

                economy = self._build_status_payload(
                    conn,
                    user_id,
                    now_kst,
                    expired_shells_recently=expired_shells_now,
                    is_admin=is_admin,
                )
                conn.commit()
                return {
                    "newly_completed": True,
                    "mission_key": mission_key,
                    "shells_awarded": actual_shells_added,
                    "streak_bonus_shells": streak_bonus_shells,
                    "master_bonus_awarded": master_bonus_awarded,
                    "capped_at_max": capped_at_max,
                    "economy": economy,
                }
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def consume_feature(
        self,
        user_id: str,
        feature: FeatureKey,
        now_dt: datetime | None = None,
        *,
        is_admin: bool = False,
    ) -> dict[str, Any]:
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()

        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                tokens, _, expired_shells_now, _, _ = self._ensure_wallet_and_expire(
                    conn, user_id, now_kst
                )
                pass_row = self._ensure_daily_pass(conn, user_id, date_str, iso_now)

                if is_admin:
                    if feature not in (
                        "single_analysis",
                        "mastering",
                        "deep_coach",
                        "title_picker",
                        "album_cover",
                    ):
                        raise EconomyError("invalid_feature", "지원하지 않는 기능입니다.", 400)
                    economy = self._build_status_payload(
                        conn,
                        user_id,
                        now_kst,
                        expired_shells_recently=expired_shells_now,
                        is_admin=True,
                    )
                    conn.commit()
                    return {
                        "allowed": True,
                        "feature": feature,
                        "used_source": "admin",
                        "shells_spent": 0,
                        "economy": economy,
                    }

                single_used = int(pass_row["single_used"])
                master_used = int(pass_row["master_used"])
                master_bonus = int(pass_row["master_bonus"])
                deep_used = int(pass_row["deep_coach_used"])
                cover_used = int(pass_row["cover_used"])

                shells_spent = 0
                used_source: Literal["daily_pass", "mission_shells"] = "daily_pass"
                col_update = ""

                if feature == "single_analysis":
                    if single_used >= DAILY_SINGLE_LIMIT:
                        raise EconomyError(
                            "daily_limit_reached",
                            f"오늘 1곡 기본 분석 한도({DAILY_SINGLE_LIMIT}회)를 모두 사용했습니다. 내일 0시(KST)에 리셋됩니다.",
                            429,
                        )
                    col_update = "single_used = single_used + 1"

                elif feature == "mastering":
                    free_total = DAILY_MASTER_BASE + master_bonus
                    if master_used < free_total:
                        col_update = "master_used = master_used + 1"
                    else:
                        if tokens < MASTER_EXTRA_SHELL_COST:
                            raise EconomyError(
                                "insufficient_shells",
                                f"오늘 마스터링 무료 횟수를 모두 사용했습니다. 추가 이용에는 미션 조개 {MASTER_EXTRA_SHELL_COST}개가 필요합니다.",
                                402,
                            )
                        shells_spent = MASTER_EXTRA_SHELL_COST
                        used_source = "mission_shells"
                        col_update = "master_used = master_used + 1"

                elif feature == "deep_coach":
                    if deep_used >= DAILY_DEEP_COACH_MAX:
                        raise EconomyError(
                            "daily_limit_reached",
                            f"Deep Coach는 하루 최대 {DAILY_DEEP_COACH_MAX}회까지 이용할 수 있습니다. 내일 0시(KST)에 리셋됩니다.",
                            429,
                        )
                    if deep_used < DAILY_DEEP_COACH_FREE:
                        col_update = "deep_coach_used = deep_coach_used + 1"
                    else:
                        if tokens < DEEP_COACH_SHELL_COST:
                            raise EconomyError(
                                "insufficient_shells",
                                f"Deep Coach 추가 이용에는 미션 조개 {DEEP_COACH_SHELL_COST}개가 필요합니다. 오늘의 미션으로 조개를 모아보세요.",
                                402,
                            )
                        shells_spent = DEEP_COACH_SHELL_COST
                        used_source = "mission_shells"
                        col_update = "deep_coach_used = deep_coach_used + 1"

                elif feature == "title_picker":
                    if tokens < TITLE_SHELL_COST:
                        raise EconomyError(
                            "insufficient_shells",
                            f"타이틀 선정에는 미션 조개 {TITLE_SHELL_COST}개가 필요합니다. 오늘의 미션으로 조개를 모아보세요.",
                            402,
                        )
                    shells_spent = TITLE_SHELL_COST
                    used_source = "mission_shells"
                    col_update = "title_used = title_used + 1"

                elif feature == "album_cover":
                    if cover_used >= DAILY_COVER_MAX:
                        raise EconomyError(
                            "daily_limit_reached",
                            "AI 앨범 커버는 조개를 보유해도 하루 최대 1회만 생성할 수 있습니다. 내일 0시(KST)에 리셋됩니다.",
                            429,
                        )
                    if tokens < COVER_SHELL_COST:
                        raise EconomyError(
                            "insufficient_shells",
                            f"AI 앨범 커버(1장 정밀 생성)에는 미션 조개 {COVER_SHELL_COST}개가 필요합니다.",
                            402,
                        )
                    shells_spent = COVER_SHELL_COST
                    used_source = "mission_shells"
                    col_update = "cover_used = cover_used + 1"

                else:
                    raise EconomyError("invalid_feature", "지원하지 않는 기능입니다.", 400)

                if shells_spent > 0:
                    self._deduct_lots_fifo(conn, user_id, shells_spent)
                    conn.execute(
                        """
                        UPDATE hub_mission_wallets
                        SET tokens = tokens - ?, last_activity_at = ?, updated_at = ?
                        WHERE user_id = ?
                        """,
                        (shells_spent, iso_now, iso_now, user_id),
                    )
                conn.execute(
                    f"""
                    UPDATE hub_daily_passes
                    SET {col_update}, updated_at = ?
                    WHERE user_id = ? AND pass_date = ?
                    """,
                    (iso_now, user_id, date_str),
                )

                economy = self._build_status_payload(
                    conn,
                    user_id,
                    now_kst,
                    expired_shells_recently=expired_shells_now,
                    is_admin=is_admin,
                )
                conn.commit()
                return {
                    "allowed": True,
                    "feature": feature,
                    "used_source": used_source,
                    "shells_spent": shells_spent,
                    "economy": economy,
                }
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()

    def refund_feature(
        self,
        user_id: str,
        feature: FeatureKey,
        shells_spent: int = 0,
        now_dt: datetime | None = None,
        *,
        is_admin: bool = False,
    ) -> dict[str, Any]:
        now_kst = _to_kst_dt(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()
        col_map = {
            "single_analysis": "single_used",
            "mastering": "master_used",
            "deep_coach": "deep_coach_used",
            "title_picker": "title_used",
            "album_cover": "cover_used",
        }
        col = col_map.get(feature)
        if not col:
            raise EconomyError("invalid_feature", "지원하지 않는 기능입니다.", 400)

        safe_refund = max(0, min(MAX_MISSION_SHELLS, int(shells_spent)))
        with self._lock:
            conn = self._connect()
            try:
                conn.execute("BEGIN IMMEDIATE")
                tokens, _, _, _, _ = self._ensure_wallet_and_expire(conn, user_id, now_kst)
                self._ensure_daily_pass(conn, user_id, date_str, iso_now)

                if is_admin:
                    economy = self._build_status_payload(conn, user_id, now_kst, is_admin=True)
                    conn.commit()
                    return {"refunded": False, "economy": economy}

                conn.execute(
                    f"""
                    UPDATE hub_daily_passes
                    SET {col} = CASE WHEN {col} > 0 THEN {col} - 1 ELSE 0 END,
                        updated_at = ?
                    WHERE user_id = ? AND pass_date = ?
                    """,
                    (iso_now, user_id, date_str),
                )
                if safe_refund > 0:
                    next_tokens = min(MAX_MISSION_SHELLS, tokens + safe_refund)
                    actual_refund_shells = next_tokens - tokens
                    if actual_refund_shells > 0:
                        conn.execute(
                            """
                            INSERT INTO hub_mission_shell_lots (
                                user_id, amount, remaining, source, earned_at, expires_at
                            )
                            VALUES (?, ?, ?, ?, ?, ?)
                            """,
                            (
                                user_id,
                                actual_refund_shells,
                                actual_refund_shells,
                                f"refund:{feature}",
                                iso_now,
                                self._expiry_iso_for_earned(now_kst),
                            ),
                        )
                    conn.execute(
                        """
                        UPDATE hub_mission_wallets
                        SET tokens = ?, updated_at = ?
                        WHERE user_id = ?
                        """,
                        (next_tokens, iso_now, user_id),
                    )
                economy = self._build_status_payload(conn, user_id, now_kst, is_admin=is_admin)
                conn.commit()
                return {"refunded": True, "economy": economy}
            except Exception:
                conn.rollback()
                raise
            finally:
                conn.close()


HUB_ECONOMY = HubEconomyStore()
