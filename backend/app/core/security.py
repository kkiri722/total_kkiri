"""7-layer API defense primitives: rate limiting, concurrency lock, circuit breaker, Turnstile, hashing."""

from __future__ import annotations

import hashlib
import ipaddress
import os
import threading
import time
from collections import deque
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from typing import Any, Iterator

import httpx
from fastapi import Request

KST = timezone(timedelta(hours=9))


def kst_today_str() -> str:
    """Return current date in KST (YYYY-MM-DD)."""
    return datetime.now(KST).strftime("%Y-%m-%d")


def compute_content_hash(payload: bytes | str) -> str:
    """Compute SHA-256 hex digest for request/audio deduplication."""
    raw = payload.encode("utf-8") if isinstance(payload, str) else payload
    return hashlib.sha256(raw).hexdigest()


_TRUSTED_PROXY_NETS = (
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
    ipaddress.ip_network("100.64.0.0/10"),  # RFC6598 CGNAT (container/K8s/HF Space ingress)
    ipaddress.ip_network("169.254.0.0/16"),
    ipaddress.ip_network("::1/128"),
    ipaddress.ip_network("fc00::/7"),
    ipaddress.ip_network("fe80::/10"),
)

# Official Cloudflare proxy edge CIDRs (https://www.cloudflare.com/ips/)
_CLOUDFLARE_EDGE_NETS = (
    ipaddress.ip_network("173.245.48.0/20"),
    ipaddress.ip_network("103.21.244.0/22"),
    ipaddress.ip_network("103.22.200.0/22"),
    ipaddress.ip_network("103.31.4.0/22"),
    ipaddress.ip_network("141.101.64.0/18"),
    ipaddress.ip_network("108.162.192.0/18"),
    ipaddress.ip_network("190.93.240.0/20"),
    ipaddress.ip_network("188.114.96.0/20"),
    ipaddress.ip_network("197.234.240.0/22"),
    ipaddress.ip_network("198.41.128.0/17"),
    ipaddress.ip_network("162.158.0.0/15"),
    ipaddress.ip_network("104.16.0.0/13"),
    ipaddress.ip_network("104.24.0.0/14"),
    ipaddress.ip_network("172.64.0.0/13"),
    ipaddress.ip_network("131.0.72.0/22"),
    ipaddress.ip_network("2400:cb00::/32"),
    ipaddress.ip_network("2606:4700::/32"),
    ipaddress.ip_network("2803:f800::/32"),
    ipaddress.ip_network("2405:b500::/32"),
    ipaddress.ip_network("2405:8100::/32"),
    ipaddress.ip_network("2a06:98c0::/29"),
    ipaddress.ip_network("2c0f:f248::/32"),
)


def _parse_ip(raw: str) -> ipaddress.IPv4Address | ipaddress.IPv6Address | None:
    try:
        addr = ipaddress.ip_address(raw.strip())
    except ValueError:
        return None
    if isinstance(addr, ipaddress.IPv6Address) and addr.ipv4_mapped is not None:
        return addr.ipv4_mapped
    return addr


def _is_trusted_proxy_addr(addr: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    return any(addr in net for net in _TRUSTED_PROXY_NETS)


def _is_cloudflare_edge_addr(addr: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    return any(addr in net for net in _CLOUDFLARE_EDGE_NETS)


def get_client_ip(request: Request) -> str:
    """Resolve client IP safely behind reverse proxies (no X-Real-IP trust, resists XFF spoofing)."""
    peer_raw = (request.client.host if request.client else "").strip()
    peer_addr = _parse_ip(peer_raw)
    trust_external_proxy = os.getenv("TRUST_EXTERNAL_PROXY", "").strip() == "1"

    # Ignore forwarding headers on direct external connections unless explicitly opted in
    # or arriving directly from a verified Cloudflare Edge IP.
    if peer_addr is not None and not _is_trusted_proxy_addr(peer_addr) and not trust_external_proxy:
        if _is_cloudflare_edge_addr(peer_addr):
            cf_addr = _parse_ip(request.headers.get("CF-Connecting-IP", ""))
            if cf_addr is not None:
                return str(cf_addr)
        else:
            return str(peer_addr)

    if os.getenv("TRUST_CF_CONNECTING_IP", "").strip() == "1":
        cf_addr = _parse_ip(request.headers.get("CF-Connecting-IP", ""))
        if cf_addr is not None:
            return str(cf_addr)

    xff = request.headers.get("X-Forwarded-For", "").strip()
    if xff:
        valid_addrs = [
            addr for part in xff.split(",") if (addr := _parse_ip(part)) is not None
        ]
        if valid_addrs:
            hops_env = os.getenv("TRUSTED_PROXY_HOPS", "").strip()
            if hops_env:
                try:
                    hops = max(1, int(hops_env))
                    return str(valid_addrs[-min(len(valid_addrs), hops)])
                except ValueError:
                    pass
            # Right-to-left scan skips internal proxy tail hops and ignores spoofed prefixes.
            edge_idx: int | None = None
            for idx in range(len(valid_addrs) - 1, -1, -1):
                if not _is_trusted_proxy_addr(valid_addrs[idx]):
                    edge_idx = idx
                    break
            if edge_idx is not None:
                edge_public = valid_addrs[edge_idx]
                if _is_cloudflare_edge_addr(edge_public):
                    cf_addr = _parse_ip(request.headers.get("CF-Connecting-IP", ""))
                    if cf_addr is not None:
                        return str(cf_addr)
                    for idx in range(edge_idx - 1, -1, -1):
                        cand = valid_addrs[idx]
                        if not _is_trusted_proxy_addr(cand) and not _is_cloudflare_edge_addr(cand):
                            return str(cand)
                return str(edge_public)
            return str(valid_addrs[-1])

    return str(peer_addr) if peer_addr is not None else (peer_raw or "unknown")


def extract_bearer_token(request: Request) -> str | None:
    """Extract Bearer token from Authorization header if present."""
    auth = request.headers.get("Authorization", "").strip()
    if not auth or not auth.lower().startswith("bearer "):
        return None
    token = auth[7:].strip()
    return token or None


class SlidingWindowRateLimiter:
    """Thread-safe sliding window limiter keyed by IP / user ID / device hash."""

    def __init__(
        self,
        max_requests: int = 30,
        window_seconds: int = 60,
        max_buckets: int = 4096,
    ) -> None:
        self.max_requests = max(1, int(max_requests))
        self.window_seconds = max(1, int(window_seconds))
        self.max_buckets = max(64, int(max_buckets))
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
            if len(self._buckets) > self.max_buckets:
                stale_keys = [k for k, v in self._buckets.items() if not v or v[-1] <= cutoff]
                for k in stale_keys:
                    self._buckets.pop(k, None)
                while len(self._buckets) > self.max_buckets:
                    self._buckets.pop(next(iter(self._buckets)), None)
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
        daily_hard_cap_usd: float = 2.00,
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


class LoginLockoutTracker:
    """Thread-safe brute-force lockout tracker keyed by email or IP+email."""

    def __init__(
        self,
        max_attempts: int = 5,
        lockout_seconds: int = 600,
        max_entries: int = 4096,
    ) -> None:
        self.max_attempts = max(1, int(max_attempts))
        self.lockout_seconds = max(1, int(lockout_seconds))
        self.max_entries = max(64, int(max_entries))
        self._entries: dict[str, tuple[int, float, float]] = {}
        self._lock = threading.Lock()

    def check(self, key: str, now: float | None = None) -> tuple[bool, int, int]:
        """Return (is_locked, failed_count, retry_after_sec), clearing expired locks."""
        ts = time.monotonic() if now is None else now
        with self._lock:
            entry = self._entries.get(key)
            if not entry:
                return False, 0, 0
            count, locked_until, last_seen = entry
            if locked_until > ts:
                retry_after = max(1, int(locked_until - ts) + (0 if (locked_until - ts).is_integer() else 1))
                return True, count, retry_after
            if locked_until > 0.0 or (ts - last_seen) > self.lockout_seconds:
                self._entries.pop(key, None)
                return False, 0, 0
            return False, count, 0

    def record_failure(self, key: str, now: float | None = None) -> tuple[bool, int, int]:
        """Increment failure count and lock once max_attempts is reached."""
        ts = time.monotonic() if now is None else now
        with self._lock:
            entry = self._entries.get(key)
            count = 0
            if entry:
                prev_count, locked_until, last_seen = entry
                if locked_until > ts:
                    retry_after = max(1, int(locked_until - ts) + (0 if (locked_until - ts).is_integer() else 1))
                    return True, prev_count, retry_after
                if locked_until == 0.0 and (ts - last_seen) <= self.lockout_seconds:
                    count = prev_count
            count += 1
            if count >= self.max_attempts:
                locked_until = ts + self.lockout_seconds
                self._entries[key] = (count, locked_until, ts)
                result = (True, count, self.lockout_seconds)
            else:
                self._entries[key] = (count, 0.0, ts)
                result = (False, count, 0)
            if len(self._entries) > self.max_entries:
                stale = [
                    k
                    for k, (_, lu, seen) in self._entries.items()
                    if (lu > 0.0 and lu <= ts) or (lu == 0.0 and (ts - seen) > self.lockout_seconds)
                ]
                for k in stale:
                    self._entries.pop(k, None)
                while len(self._entries) > self.max_entries:
                    self._entries.pop(next(iter(self._entries)), None)
            return result

    def clear(self, key: str) -> None:
        with self._lock:
            self._entries.pop(key, None)

    def reset(self) -> None:
        with self._lock:
            self._entries.clear()


_DEFAULT_SUPABASE_URL = "https://jinythhqgbrklnbabklx.supabase.co"
_DEFAULT_SUPABASE_ANON_KEY = "sb_publishable_5HKAt-NGu7RufucCGEEbLw_A-cblrIq"
_TOKEN_CACHE_TTL_SEC = 60.0
_TOKEN_CACHE_MAX_SIZE = 2048
_TOKEN_CACHE: dict[str, tuple[float, dict[str, Any]]] = {}
_TOKEN_CACHE_LOCK = threading.Lock()


def get_supabase_config() -> tuple[str, str]:
    """Return configured (supabase_url, supabase_anon_key) with KKIRI defaults."""
    url = (os.getenv("SUPABASE_URL") or _DEFAULT_SUPABASE_URL).strip().rstrip("/")
    anon_key = (os.getenv("SUPABASE_ANON_KEY") or _DEFAULT_SUPABASE_ANON_KEY).strip()
    return url, anon_key


async def verify_supabase_access_token(token: str | None) -> dict[str, Any] | None:
    """Verify a Supabase JWT via /auth/v1/user with a short 60s in-memory cache."""
    if not token or not token.strip():
        return None
    clean_token = token.strip()
    cache_key = compute_content_hash(clean_token)
    now = time.monotonic()
    with _TOKEN_CACHE_LOCK:
        cached = _TOKEN_CACHE.get(cache_key)
        if cached and cached[0] > now:
            return dict(cached[1])
        if cached:
            _TOKEN_CACHE.pop(cache_key, None)

    supabase_url, supabase_anon_key = get_supabase_config()
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            res = await client.get(
                f"{supabase_url}/auth/v1/user",
                headers={
                    "apikey": supabase_anon_key,
                    "Authorization": f"Bearer {clean_token}",
                },
            )
            if res.status_code != 200:
                return None
            user_data = res.json()
            if not isinstance(user_data, dict) or not user_data.get("id"):
                return None
            with _TOKEN_CACHE_LOCK:
                if len(_TOKEN_CACHE) >= _TOKEN_CACHE_MAX_SIZE:
                    expired = [k for k, v in _TOKEN_CACHE.items() if v[0] <= now]
                    for k in expired:
                        _TOKEN_CACHE.pop(k, None)
                    while len(_TOKEN_CACHE) >= _TOKEN_CACHE_MAX_SIZE:
                        _TOKEN_CACHE.pop(next(iter(_TOKEN_CACHE)), None)
                _TOKEN_CACHE[cache_key] = (now + _TOKEN_CACHE_TTL_SEC, user_data)
            return user_data
    except Exception:
        return None


HUB_RATE_LIMITER = SlidingWindowRateLimiter(max_requests=30, window_seconds=60)
HUB_INFLIGHT_LOCK = UserInFlightLock()
HUB_CIRCUIT_BREAKER = DailySpendCircuitBreaker(
    daily_hard_cap_usd=float(os.getenv("DAILY_AI_CAP_USD", "2.00")),
)
AUTH_LOGIN_LOCKOUT = LoginLockoutTracker(max_attempts=5, lockout_seconds=600)
AUTH_RATE_LIMITER = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)
LLM_RATE_LIMITER = SlidingWindowRateLimiter(max_requests=10, window_seconds=60)
RELEASE_RATE_LIMITER = SlidingWindowRateLimiter(max_requests=60, window_seconds=60)
