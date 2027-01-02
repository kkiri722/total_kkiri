"""KST 00:00 daily LLM quota counter & isolated spend/rate limiters for Kkiri Manager."""

from __future__ import annotations

import os
import sqlite3
import threading
from datetime import datetime, timedelta
from pathlib import Path

from app.config import DATA_DIR
from app.core.security import (
    DailySpendCircuitBreaker,
    KST,
    SlidingWindowRateLimiter,
)
from app.support_bot.state import QuotaInfo


def _to_kst(now_dt: datetime | None) -> datetime:
    if now_dt is None:
        return datetime.now(KST)
    if now_dt.tzinfo is None:
        return now_dt.replace(tzinfo=KST)
    return now_dt.astimezone(KST)


def next_kst_midnight_iso(now_dt: datetime | None = None) -> str:
    now_kst = _to_kst(now_dt)
    nxt = (now_kst + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return nxt.isoformat()


class SupportQuotaStore:
    """Thread-safe KST daily LLM quota store backed by SQLite with in-memory fallback."""

    def __init__(self, db_path: Path | None = None, daily_limit: int | None = None) -> None:
        self._db_path = db_path or (DATA_DIR / "support_bot_quota.sqlite3")
        env_limit = os.getenv("SUPPORT_BOT_DAILY_QUOTA", "10").strip()
        self.daily_limit = max(1, int(daily_limit if daily_limit is not None else env_limit))
        self._lock = threading.Lock()
        self._mem_fallback: dict[tuple[str, str], int] = {}
        self._use_mem = False
        self._init_db()

    def _init_db(self) -> None:
        try:
            self._db_path.parent.mkdir(parents=True, exist_ok=True)
            with sqlite3.connect(self._db_path, timeout=5.0) as conn:
                conn.execute("PRAGMA journal_mode=WAL;")
                conn.execute("PRAGMA busy_timeout=5000;")
                conn.execute(
                    """
                    CREATE TABLE IF NOT EXISTS support_chat_quota (
                        user_id TEXT NOT NULL,
                        kst_date TEXT NOT NULL,
                        used_count INTEGER NOT NULL DEFAULT 0,
                        updated_at TEXT NOT NULL,
                        PRIMARY KEY (user_id, kst_date)
                    )
                    """
                )
                conn.commit()
        except Exception:
            self._use_mem = True

    def _read_used(self, user_id: str, date_str: str) -> int:
        mem_val = int(self._mem_fallback.get((user_id, date_str), 0))
        if self._use_mem:
            return mem_val
        try:
            with sqlite3.connect(self._db_path, timeout=5.0) as conn:
                conn.execute("PRAGMA busy_timeout=5000;")
                row = conn.execute(
                    "SELECT used_count FROM support_chat_quota WHERE user_id = ? AND kst_date = ?",
                    (user_id, date_str),
                ).fetchone()
                db_val = int(row[0]) if row else 0
                return max(db_val, mem_val)
        except Exception:
            return mem_val

    def get_quota(self, user_id: str, now_dt: datetime | None = None) -> QuotaInfo:
        now_kst = _to_kst(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        with self._lock:
            used = self._read_used(user_id, date_str)
        remaining = max(0, self.daily_limit - used)
        return QuotaInfo(
            used=used,
            limit=self.daily_limit,
            remaining=remaining,
            reset_at_kst=next_kst_midnight_iso(now_kst),
        )

    def consume_llm_quota(self, user_id: str, now_dt: datetime | None = None) -> QuotaInfo:
        now_kst = _to_kst(now_dt)
        date_str = now_kst.strftime("%Y-%m-%d")
        prune_before = (now_kst - timedelta(days=2)).strftime("%Y-%m-%d")
        iso_now = now_kst.isoformat()
        with self._lock:
            cur = self._read_used(user_id, date_str)
            nxt = cur + 1
            if self._use_mem:
                for k in [k for k in self._mem_fallback if k[1] < prune_before]:
                    self._mem_fallback.pop(k, None)
                self._mem_fallback[(user_id, date_str)] = nxt
            else:
                try:
                    with sqlite3.connect(self._db_path, timeout=5.0) as conn:
                        conn.execute("PRAGMA busy_timeout=5000;")
                        conn.execute(
                            "DELETE FROM support_chat_quota WHERE kst_date < ?",
                            (prune_before,),
                        )
                        conn.execute(
                            """
                            INSERT INTO support_chat_quota (user_id, kst_date, used_count, updated_at)
                            VALUES (?, ?, ?, ?)
                            ON CONFLICT(user_id, kst_date)
                            DO UPDATE SET used_count = excluded.used_count, updated_at = excluded.updated_at
                            """,
                            (user_id, date_str, nxt, iso_now),
                        )
                        conn.commit()
                except Exception:
                    self._mem_fallback[(user_id, date_str)] = nxt
        remaining = max(0, self.daily_limit - nxt)
        return QuotaInfo(
            used=nxt,
            limit=self.daily_limit,
            remaining=remaining,
            reset_at_kst=next_kst_midnight_iso(now_kst),
        )

    def reset_for_tests(self) -> None:
        with self._lock:
            self._mem_fallback.clear()
            if not self._use_mem:
                try:
                    with sqlite3.connect(self._db_path, timeout=5.0) as conn:
                        conn.execute("PRAGMA busy_timeout=5000;")
                        conn.execute("DELETE FROM support_chat_quota")
                        conn.commit()
                except Exception:
                    pass


SUPPORT_QUOTA_STORE = SupportQuotaStore()
SUPPORT_RATE_LIMITER = SlidingWindowRateLimiter(max_requests=10, window_seconds=60)
SUPPORT_SPEND_BREAKER = DailySpendCircuitBreaker(
    daily_hard_cap_usd=float(os.getenv("SUPPORT_BOT_DAILY_CAP_USD", "0.30"))
)
