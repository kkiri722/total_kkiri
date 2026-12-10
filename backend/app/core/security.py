"""7-layer API defense primitives: rate limiting, concurrency lock, circuit breaker, Turnstile, hashing."""

from __future__ import annotations

import hashlib
import os
import threading
import time
from collections import deque
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Iterator

import httpx

KST = timezone(timedelta(hours=9))


def kst_today_str() -> str:
    """Return current date in KST (YYYY-MM-DD)."""
    return datetime.now(KST).strftime("%Y-%m-%d")


def compute_content_hash(payload: bytes | str) -> str:
    """Compute SHA-256 hex digest for request/audio deduplication."""
    raw = payload.encode("utf-8") if isinstance(payload, str) else payload
    return hashlib.sha256(raw).hexdigest()


class SlidingWindowRateLimiter:
    """Thread-safe sliding window limiter keyed by IP / user ID / device hash."""

    def __init__(self, max_requests: int = 30, window_seconds: int = 60) -> None:
        self.max_requests = max(1, int(max_requests))
        self.window_seconds = max(1, int(window_seconds))
        self._buckets: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str, now: float | None = None) -> tuple[bool, int]:
        """Check and record a hit. Returns (allowed, retry_after_seconds)."""
        ts = time.monotonic() if now is None else now
        cutoff = ts - self.window_seconds
        with self._lock:
            dq = self._buckets.setdefault(key, deque())
            while dq and dq[0] <= cutoff:
                dq.popleft()
            if len(dq) >= self.max_requests:
                retry_after = max(1, int(self.window_seconds - (ts - dq[0])) + 1)
                return False, retry_after
            dq.append(ts)
            return True, 0

    def reset(self) -> None:
        with self._lock:
            self._buckets.clear()


class UserInFlightLock:
    """Per-user non-blocking concurrency guard to prevent parallel burst double-spends."""

    def __init__(self) -> None:
        self._active: set[str] = set()
        self._lock = threading.Lock()

    def try_acquire(self, user_key: str) -> bool:
        with self._lock:
            if user_key in self._active:
                return False
            self._active.add(user_key)
            return True

    def release(self, user_key: str) -> None:
        with self._lock:
            self._active.discard(user_key)

    @contextmanager
    def guard(self, user_key: str) -> Iterator[bool]:
        acquired = self.try_acquire(user_key)
        try:
            yield acquired
        finally:
            if acquired:
                self.release(user_key)


class DailySpendCircuitBreaker:
    """KST daily spend tracker with 80% degrade and 100% hard-cut protection."""

    def __init__(
        self,
        daily_hard_cap_usd: float = 1.00,
        soft_ratio: float = 0.80,
    ) -> None:
        self.daily_hard_cap_usd = max(0.01, float(daily_hard_cap_usd))
        self.soft_ratio = min(0.99, max(0.1, float(soft_ratio)))
        self._date_key = kst_today_str()
        self._spent_usd = 0.0
        self._lock = threading.Lock()

    def _roll_day_if_needed(self) -> None:
        today = kst_today_str()
        if today != self._date_key:
            self._date_key = today
            self._spent_usd = 0.0

    def record_spend(self, amount_usd: float) -> dict[str, object]:
        with self._lock:
            self._roll_day_if_needed()
            self._spent_usd = max(0.0, self._spent_usd + max(0.0, float(amount_usd)))
        return self.status()

    def status(self) -> dict[str, object]:
        with self._lock:
            self._roll_day_if_needed()
            spent = round(self._spent_usd, 6)
            cap = self.daily_hard_cap_usd
            ratio = spent / cap
            if ratio >= 1.0:
                state = "halted"
                message = (
                    "오늘의 무료 AI 생성 쿼터가 마감되어 내일 오전 0시(KST) 리셋됩니다. "
                    "1곡 DSP 계측·라임 체커·릴리즈 로컬 검수는 무제한 이용 가능합니다."
                )
            elif ratio >= self.soft_ratio:
                state = "degraded"
                message = (
                    "일일 AI 보호 임계치(80%)에 도달해 경량 모드로 동작합니다. "
                    "기본 스튜디오 계측 및 릴리즈 검수는 정상 제공됩니다."
                )
            else:
                state = "ok"
                message = "정상 운영 중 (7계층 API 방어 활성)"
            return {
                "kst_date": self._date_key,
                "state": state,
                "spent_usd": spent,
                "daily_cap_usd": cap,
                "usage_pct": round(min(100.0, ratio * 100.0), 1),
                "message": message,
            }


async def verify_turnstile_token(token: str | None, remote_ip: str | None = None) -> bool:
    """Verify Cloudflare Turnstile token when secret is configured; pass in local dev if unset."""
    secret = os.getenv("CLOUDFLARE_TURNSTILE_SECRET", "").strip()
    if not secret:
        return True
    if not token or not token.strip():
        return False
    payload = {"secret": secret, "response": token.strip()}
    if remote_ip:
        payload["remoteip"] = remote_ip
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            res = await client.post(
                "https://challenges.cloudflare.com/turnstile/v0/siteverify",
                data=payload,
            )
            if res.status_code != 200:
                return False
            data = res.json()
            return bool(data.get("success"))
    except Exception:
        return False


HUB_RATE_LIMITER = SlidingWindowRateLimiter(max_requests=30, window_seconds=60)
HUB_INFLIGHT_LOCK = UserInFlightLock()
HUB_CIRCUIT_BREAKER = DailySpendCircuitBreaker(
    daily_hard_cap_usd=float(os.getenv("DAILY_AI_CAP_USD", "1.00")),
)
