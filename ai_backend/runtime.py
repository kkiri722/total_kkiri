"""Lightweight shared runtime config, rate limiters, shell guard, and chart cache."""

from __future__ import annotations

import asyncio
import hashlib
import hmac
import ipaddress
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
from typing import Callable

from fastapi import HTTPException, Request, UploadFile

HERE_DIR = os.path.dirname(os.path.abspath(__file__))
if HERE_DIR not in sys.path:
    sys.path.insert(0, HERE_DIR)


def load_dotenv(path: str = os.path.join(HERE_DIR, ".env")) -> None:
    """Load local .env (BOM-safe, optional `export ` prefix) without overriding existing env vars."""
    if not os.path.isfile(path):
        return
    with open(path, encoding="utf-8-sig") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            key = k.strip()
            if key.startswith("export "):
                key = key[7:].strip()
            if key:
                os.environ.setdefault(key, v.strip().strip('"').strip("'"))


load_dotenv()
load_dotenv(os.path.join(os.path.dirname(HERE_DIR), "backend", ".env"))

from deep_coach import SupabaseShellGuard, _resolve_ffmpeg_binary  # noqa: E402

ALLOWED_AUDIO_EXTS = {".mp3", ".wav", ".m4a", ".flac", ".ogg", ".aac", ".webm", ".mp4"}
MAX_AUDIO_BYTES = int(os.environ.get("MAX_AUDIO_MB", "80")) * 1024 * 1024
MAX_AUDIO_DURATION_SEC = float(os.environ.get("MAX_AUDIO_DURATION_SEC", "360"))

DEEP_COACH_SHELL_COST = 3
COVER_SHELL_COST = 5
TITLE_SHELL_COST = 5
MASTER_MP3_SHELL_COST = 2
MASTER_WAV_SHELL_COST = 2

DEEP_COACH_GUARD = SupabaseShellGuard()

_AUDIO_SEMS: dict[tuple[int, str], asyncio.Semaphore] = {}

_LANE_CONFIGS = {
    "fast": ("MAX_CONCURRENT_AUDIO_JOBS", 3, "AUDIO_QUEUE_WAIT_SEC", 35.0),
    "dsp_preview": ("MAX_CONCURRENT_DSP_PREVIEW", 4, "DSP_PREVIEW_QUEUE_WAIT_SEC", 30.0),
    "heavy": ("MAX_CONCURRENT_MASTER_FULL", 1, "MASTER_FULL_QUEUE_WAIT_SEC", 60.0),
}


def format_duration_mmss(seconds: float) -> str:
    """Format seconds cleanly as m:ss."""
    total_sec = max(0, int(round(float(seconds))))
    return f"{total_sec // 60}:{total_sec % 60:02d}"


def _resolve_ffprobe_binary() -> str:
    """Locate ffprobe on PATH or alongside the resolved ffmpeg binary."""
    found = shutil.which("ffprobe")
    if found:
        return found
    try:
        ffmpeg_bin = _resolve_ffmpeg_binary()
        if ffmpeg_bin and os.path.isabs(ffmpeg_bin):
            ext = ".exe" if os.name == "nt" else ""
            sibling = os.path.join(os.path.dirname(ffmpeg_bin), f"ffprobe{ext}")
            if os.path.isfile(sibling):
                return sibling
    except Exception:
        pass
    return ""


def probe_audio_duration_sec(file_path: str) -> float | None:
    """Inspect audio container/header duration in seconds without full PCM decoding."""
    try:
        import soundfile as sf

        info = sf.info(file_path)
        dur = float(getattr(info, "duration", 0.0) or 0.0)
        if math.isfinite(dur) and dur > 0.0:
            return dur
    except Exception:
        pass

    ffprobe_bin = _resolve_ffprobe_binary()
    if ffprobe_bin:
        try:
            proc = subprocess.run(
                [
                    ffprobe_bin,
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    file_path,
                ],
                capture_output=True,
                text=True,
                timeout=5,
            )
            if proc.returncode == 0:
                dur = float((proc.stdout or "").strip())
                if math.isfinite(dur) and dur > 0.0:
                    return dur
        except Exception:
            pass

    try:
        import audioread

        with audioread.audio_open(file_path) as af:
            dur = float(getattr(af, "duration", 0.0) or 0.0)
            if math.isfinite(dur) and dur > 0.0:
                return dur
    except Exception:
        pass

    return None


def validate_audio_duration(file_path: str, max_duration_sec: float | None = None) -> float | None:
    """Reject excessively long tracks (> MAX_AUDIO_DURATION_SEC) before heavy librosa/DSP decoding."""
    limit = MAX_AUDIO_DURATION_SEC if max_duration_sec is None else float(max_duration_sec)
    if limit <= 0.0:
        return None
    dur = probe_audio_duration_sec(file_path)
    if dur is not None and dur > limit + 0.5:
        max_min = max(1, int(round(limit / 60.0)))
        raise HTTPException(
            status_code=400,
            detail=(
                f"음원 길이가 너무 깁니다({format_duration_mmss(dur)}). "
                f"원활한 분석·마스터링을 위해 최대 {max_min}분 이하 곡만 업로드해 주세요!"
            ),
        )
    return dur


async def save_checked_audio_upload(
    file: UploadFile,
    *,
    empty_detail: str = "빈 파일은 분석할 수 없습니다.",
    unsupported_detail: str = "지원하지 않는 파일 형식입니다.",
    max_bytes: int | None = None,
    max_duration_sec: float | None = None,
) -> str:
    """Stream UploadFile to a temp path while enforcing extension, byte size, and duration limits."""
    suffix = os.path.splitext(file.filename or "audio.mp3")[1].lower() or ".mp3"
    if suffix not in ALLOWED_AUDIO_EXTS:
        raise HTTPException(status_code=400, detail=unsupported_detail)

    byte_limit = MAX_AUDIO_BYTES if max_bytes is None else int(max_bytes)
    total_bytes = 0
    temp_path = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            temp_path = tmp.name
            while True:
                chunk = await file.read(1024 * 1024)
                if not chunk:
                    break
                total_bytes += len(chunk)
                if total_bytes > byte_limit:
                    max_mb = byte_limit // (1024 * 1024)
                    raise HTTPException(status_code=413, detail=f"음원 파일 크기가 너무 큽니다. (최대 {max_mb}MB)")
                tmp.write(chunk)
        if total_bytes == 0:
            raise HTTPException(status_code=400, detail=empty_detail)

        await asyncio.to_thread(validate_audio_duration, temp_path, max_duration_sec)
        return temp_path
    except BaseException:
        if temp_path and os.path.exists(temp_path):
            try:
                os.remove(temp_path)
            except OSError:
                pass
        raise


def hash_claim_token(raw: str | None) -> str:
    """Hash a device ID or IP address with an optional server salt for abuse checks."""
    clean = (raw or "").strip()
    if not clean or clean.lower() == "unknown":
        return ""
    salt = os.environ.get("CLAIM_HASH_SALT", "kkiri-launch-v1")
    return hashlib.sha256(f"{salt}:{clean}".encode("utf-8")).hexdigest()[:32]


def _get_lane_semaphore(lane: str) -> tuple[asyncio.Semaphore, float]:
    limit_env, default_limit, wait_env, default_wait = _LANE_CONFIGS.get(lane, _LANE_CONFIGS["fast"])
    try:
        limit = max(1, int(os.environ.get(limit_env, str(default_limit))))
    except Exception:
        limit = default_limit
    try:
        wait_sec = max(0.01, float(os.environ.get(wait_env, str(default_wait))))
    except Exception:
        wait_sec = default_wait

    loop_id = id(asyncio.get_running_loop())
    key = (loop_id, lane)
    sem = _AUDIO_SEMS.get(key)
    if sem is None:
        if len(_AUDIO_SEMS) > 32:
            _AUDIO_SEMS.clear()
        sem = asyncio.Semaphore(limit)
        _AUDIO_SEMS[key] = sem
    return sem, wait_sec


@asynccontextmanager
async def audio_concurrency_slot(lane: str = "fast", wait_sec: float | None = None):
    """Bound concurrent CPU/RAM-heavy audio jobs and queue overflow cleanly before raising 503."""
    sem, default_wait = _get_lane_semaphore(lane)
    effective_wait = default_wait if wait_sec is None else max(0.01, float(wait_sec))
    try:
        await asyncio.wait_for(sem.acquire(), timeout=effective_wait)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=503,
            detail="현재 접속자가 몰려 순서대로 처리 중이에요! 잠시만 기다려 주세요.",
        )
    try:
        yield
    finally:
        sem.release()


async def run_audio_job_in_lane(
    lane: str,
    fn,
    *args,
    cleanup_path: str | None = None,
    inflight_user_id: str | None = None,
    wait_sec: float | None = None,
    **kwargs,
):
    """Run blocking audio work under a lane semaphore; defer cleanup until thread exit on cancel."""
    sem, default_wait = _get_lane_semaphore(lane)
    effective_wait = default_wait if wait_sec is None else max(0.01, float(wait_sec))
    try:
        await asyncio.wait_for(sem.acquire(), timeout=effective_wait)
    except asyncio.TimeoutError:
        raise HTTPException(
            status_code=503,
            detail="현재 접속자가 몰려 순서대로 처리 중이에요! 잠시만 기다려 주세요.",
        )

    loop = asyncio.get_running_loop()
    fut = loop.run_in_executor(None, lambda: fn(*args, **kwargs))

    def _on_cancel_cleanup(_f):
        if cleanup_path and os.path.exists(cleanup_path):
            try:
                os.remove(cleanup_path)
            except OSError:
                pass
        if inflight_user_id:
            DEEP_COACH_GUARD.release_user_inflight(inflight_user_id)
        sem.release()

    try:
        result = await asyncio.shield(fut)
    except asyncio.CancelledError:
        fut.add_done_callback(_on_cancel_cleanup)
        raise
    except BaseException:
        sem.release()
        raise
    else:
        sem.release()
        return result

_PREDICT_LIMIT_LOCK = threading.Lock()
_PREDICT_IP_LOG: dict[str, list[float]] = {}
_BILLING_LIMIT_LOCK = threading.Lock()
_BILLING_IP_LOG: dict[str, list[float]] = {}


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


def get_client_ip(request: Request | None) -> str:
    """Resolve client IP safely behind reverse proxies (no X-Real-IP trust, resists XFF spoofing)."""
    if request is None:
        return "unknown"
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


def extract_bearer_token(authorization: str | None) -> str:
    if not authorization:
        return ""
    parts = authorization.strip().split(None, 1)
    if len(parts) == 2 and parts[0].lower() == "bearer":
        return parts[1].strip()
    return ""


_DELEGATED_HUB_HOSTS = {
    "kkiriplug.com",
    "www.kkiriplug.com",
    "kkiri-plug.pages.dev",
    "kkiri-ai.netlify.app",
}

_KST_RUNTIME = timezone(timedelta(hours=9))
_DELEGATION_LOCK = threading.Lock()
_USED_DELEGATION_NONCES: dict[str, int] = {}
_DELEGATED_SEEN_COUNTS: dict[tuple[str, str, str], int] = {}
_NONCE_PREV_SEEN: dict[str, tuple[tuple[str, str, str], int | None]] = {}


def _get_runtime_delegation_secret() -> str:
    direct = os.environ.get("KKIRI_HUB_DELEGATION_SECRET", "").strip()
    if direct:
        return direct
    env_srv = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if env_srv:
        return env_srv
    try:
        from hub_economy import _load_supabase_settings

        _, _, sb_service = _load_supabase_settings()
        return sb_service
    except Exception:
        return ""


def is_trusted_hub_origin(request: Request | None) -> bool:
    """Return True only when the Origin header matches an official KKIRI web/app host."""
    if request is None:
        return False
    headers = getattr(request, "headers", None)
    if headers is None:
        return False
    origin = str(headers.get("origin") or "").strip()
    if not origin:
        return False
    try:
        host = (urllib.parse.urlparse(origin).hostname or "").strip().lower()
    except Exception:
        return False
    return (
        host in _DELEGATED_HUB_HOSTS
        or host.endswith(".kkiriplug.pages.dev")
        or host.endswith(".kkiri-plug.pages.dev")
    )


def is_delegated_hub_request(request: Request | None) -> bool:
    """Return True when a request claims delegation from the unified KKIRI the plug web app.

    Callers MUST verify the claim via `authorize_delegated_hub_use(...)`.
    """
    if request is None:
        return False
    headers = getattr(request, "headers", None)
    if headers is None:
        return False
    if str(headers.get("x-kkiri-hub-token") or "").strip():
        return True
    if str(headers.get("x-kkiri-hub-consumed") or "").strip() == "1":
        return True
    return is_trusted_hub_origin(request)


def verify_delegation_token(
    token: str | None,
    *,
    expected_user_id: str,
    expected_feature: str,
) -> bool:
    """Verify HMAC-SHA256 single-use delegation token issued by the Hub backend."""
    raw = (token or "").strip()
    if not raw:
        return False
    secret = _get_runtime_delegation_secret()
    if not secret:
        return False
    parts = raw.split("|")
    if len(parts) != 6 or parts[0] != "v1":
        return False
    _, uid, feat, exp_str, nonce, sig = parts
    if uid != expected_user_id or feat != expected_feature or not nonce:
        return False
    try:
        exp = int(exp_str)
    except ValueError:
        return False
    now_ts = int(time.time())
    if exp < now_ts:
        return False
    payload = f"v1|{uid}|{feat}|{exp_str}|{nonce}"
    expected_sig = hmac.new(
        secret.encode("utf-8"), payload.encode("utf-8"), hashlib.sha256
    ).hexdigest()[:32]
    if not hmac.compare_digest(sig, expected_sig):
        return False
    with _DELEGATION_LOCK:
        if len(_USED_DELEGATION_NONCES) > 4096:
            stale = [k for k, v in _USED_DELEGATION_NONCES.items() if v < now_ts]
            for k in stale:
                _USED_DELEGATION_NONCES.pop(k, None)
            while len(_USED_DELEGATION_NONCES) > 4096:
                _USED_DELEGATION_NONCES.pop(next(iter(_USED_DELEGATION_NONCES)), None)
        if nonce in _USED_DELEGATION_NONCES:
            return False
        _USED_DELEGATION_NONCES[nonce] = exp
    return True


def extract_delegation_nonce(request: Request | None) -> str | None:
    """Return the nonce from a v1 X-KKIRI-Hub-Token header, if present."""
    if request is None:
        return None
    headers = getattr(request, "headers", None)
    raw = str(headers.get("x-kkiri-hub-token") or "").strip() if headers is not None else ""
    if not raw:
        return None
    parts = raw.split("|")
    if len(parts) != 6 or parts[0] != "v1" or not parts[4]:
        return None
    return parts[4]


def release_delegation_token(request: Request) -> None:
    """Release a consumed single-use delegation nonce when a pre-execution 429/503 aborts."""
    nonce = extract_delegation_nonce(request)
    if not nonce:
        return
    with _DELEGATION_LOCK:
        _USED_DELEGATION_NONCES.pop(nonce, None)
        prev_info = _NONCE_PREV_SEEN.pop(nonce, None)
        if prev_info is not None:
            g_key, prev_seen = prev_info
            if prev_seen is None:
                _DELEGATED_SEEN_COUNTS.pop(g_key, None)
            else:
                _DELEGATED_SEEN_COUNTS[g_key] = prev_seen


def authorize_delegated_hub_use(
    request: Request,
    *,
    user_id: str,
    feature: str,
    current_used: int,
    pass_date: str,
    detail_msg: str,
) -> None:
    """Authorize a delegated Hub request using a single-use HMAC token or monotonic replay guard."""
    day_key = pass_date or datetime.now(_KST_RUNTIME).strftime("%Y-%m-%d")
    guard_key = (user_id, feature, day_key)
    headers = getattr(request, "headers", None)
    token = str(headers.get("x-kkiri-hub-token") or "").strip() if headers is not None else ""
    if token:
        if verify_delegation_token(
            token, expected_user_id=user_id, expected_feature=feature
        ):
            nonce = extract_delegation_nonce(request)
            with _DELEGATION_LOCK:
                prev_seen = _DELEGATED_SEEN_COUNTS.get(guard_key)
                if nonce:
                    _NONCE_PREV_SEEN[nonce] = (guard_key, prev_seen)
                if len(_NONCE_PREV_SEEN) > 4096:
                    _NONCE_PREV_SEEN.pop(next(iter(_NONCE_PREV_SEEN)), None)
                if int(current_used) > int(prev_seen or 0):
                    _DELEGATED_SEEN_COUNTS[guard_key] = int(current_used)
            return
        raise HTTPException(status_code=402, detail=detail_msg)

    if not is_trusted_hub_origin(request):
        raise HTTPException(status_code=402, detail=detail_msg)

    if int(current_used) <= 0:
        raise HTTPException(status_code=402, detail=detail_msg)

    with _DELEGATION_LOCK:
        if len(_DELEGATED_SEEN_COUNTS) > 4096:
            stale = [k for k in _DELEGATED_SEEN_COUNTS if k[2] != day_key]
            for k in stale:
                _DELEGATED_SEEN_COUNTS.pop(k, None)
            while len(_DELEGATED_SEEN_COUNTS) > 4096:
                _DELEGATED_SEEN_COUNTS.pop(next(iter(_DELEGATED_SEEN_COUNTS)), None)
        seen = int(_DELEGATED_SEEN_COUNTS.get(guard_key, 0))
        if current_used < seen:
            seen = current_used
        if current_used <= seen:
            raise HTTPException(status_code=402, detail=detail_msg)
        _DELEGATED_SEEN_COUNTS[guard_key] = int(current_used)


def reset_delegation_guards() -> None:
    """Clear in-memory delegation nonce and replay caches (for unit tests)."""
    with _DELEGATION_LOCK:
        _USED_DELEGATION_NONCES.clear()
        _DELEGATED_SEEN_COUNTS.clear()
        _NONCE_PREV_SEEN.clear()


class DailySpendCircuitBreaker:
    """KST daily USD spend breaker protecting paid Gemini/OpenAI calls inside ai_backend."""

    def __init__(self, daily_hard_cap_usd: float = 3.00) -> None:
        self.daily_hard_cap_usd = max(0.01, float(daily_hard_cap_usd))
        self._date_key = datetime.now(_KST_RUNTIME).strftime("%Y-%m-%d")
        self._spent_usd = 0.0
        self._lock = threading.Lock()

    def _roll_day_if_needed(self) -> None:
        today = datetime.now(_KST_RUNTIME).strftime("%Y-%m-%d")
        if today != self._date_key:
            self._date_key = today
            self._spent_usd = 0.0

    def is_halted(self) -> bool:
        with self._lock:
            self._roll_day_if_needed()
            return self._spent_usd >= self.daily_hard_cap_usd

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
            return {
                "kst_date": self._date_key,
                "state": "halted" if spent >= cap else "ok",
                "spent_usd": spent,
                "daily_cap_usd": cap,
            }

    def reset(self) -> None:
        with self._lock:
            self._date_key = datetime.now(_KST_RUNTIME).strftime("%Y-%m-%d")
            self._spent_usd = 0.0


AI_SPEND_BREAKER = DailySpendCircuitBreaker(
    daily_hard_cap_usd=float(os.environ.get("DAILY_AI_CAP_USD", "3.00")),
)


def check_predict_quota(ip: str) -> None:
    """음원 분석 엔드포인트 과도한 연속 호출(DoS) 방지 (기본 IP당 분당 20회)."""
    per_min = int(os.environ.get("PREDICT_LIMIT_PER_IP_MIN", "20"))
    if per_min <= 0:
        return
    now = time.time()
    with _PREDICT_LIMIT_LOCK:
        recent = [t for t in _PREDICT_IP_LOG.get(ip, []) if now - t < 60]
        if len(recent) >= per_min:
            raise HTTPException(
                status_code=429,
                detail=f"요청이 너무 많습니다. 잠시 후 다시 시도해 주세요. (분당 최대 {per_min}회)",
            )
        recent.append(now)
        _PREDICT_IP_LOG[ip] = recent
        if len(_PREDICT_IP_LOG) > 5000:
            for k in [k for k, v in _PREDICT_IP_LOG.items() if not v or now - v[-1] > 60]:
                _PREDICT_IP_LOG.pop(k, None)


_GUEST_PREDICT_DAILY_LOCK = threading.Lock()
_GUEST_PREDICT_DAILY_COUNTS: dict[tuple[str, str], int] = {}


def check_guest_daily_predict_quota(ip: str) -> None:
    """Cap unauthenticated guest /api/predict calls per IP per KST day (default 3/day)."""
    daily_limit = int(os.environ.get("GUEST_PREDICT_DAILY_LIMIT", "3"))
    if daily_limit <= 0:
        return
    day_key = datetime.now(_KST_RUNTIME).strftime("%Y-%m-%d")
    key = (ip or "unknown", day_key)
    with _GUEST_PREDICT_DAILY_LOCK:
        if len(_GUEST_PREDICT_DAILY_COUNTS) > 5000:
            for k in [k for k in _GUEST_PREDICT_DAILY_COUNTS if k[1] != day_key]:
                _GUEST_PREDICT_DAILY_COUNTS.pop(k, None)
        used = int(_GUEST_PREDICT_DAILY_COUNTS.get(key, 0))
        if used >= daily_limit:
            raise HTTPException(
                status_code=429,
                detail=(
                    f"비로그인 무료 곡 분석은 하루 {daily_limit}회까지 이용할 수 있어요. "
                    "무료 로그인하면 매일 10회까지 분석할 수 있습니다!"
                ),
            )
        _GUEST_PREDICT_DAILY_COUNTS[key] = used + 1


def reset_guest_predict_quota() -> None:
    """Clear guest daily /api/predict counters (for unit tests)."""
    with _GUEST_PREDICT_DAILY_LOCK:
        _GUEST_PREDICT_DAILY_COUNTS.clear()


def check_billing_quota(ip: str) -> None:
    """결제·보상 엔드포인트 과도한 연속 호출 방지 (기본 IP당 분당 30회)."""
    per_min = int(os.environ.get("BILLING_LIMIT_PER_IP_MIN", "30"))
    if per_min <= 0:
        return
    now = time.time()
    with _BILLING_LIMIT_LOCK:
        recent = [t for t in _BILLING_IP_LOG.get(ip, []) if now - t < 60]
        if len(recent) >= per_min:
            raise HTTPException(
                status_code=429,
                detail="요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.",
            )
        recent.append(now)
        _BILLING_IP_LOG[ip] = recent
        if len(_BILLING_IP_LOG) > 5000:
            for k in [k for k, v in _BILLING_IP_LOG.items() if not v or now - v[-1] > 60]:
                _BILLING_IP_LOG.pop(k, None)


DEFAULT_CHART_DNA = {
    "k-pop": {"bpm": 122.0, "loudness": -6.5, "energy": 0.78, "danceability": 0.74, "valence": 0.62},
    "pop": {"bpm": 118.0, "loudness": -7.2, "energy": 0.74, "danceability": 0.72, "valence": 0.58},
    "hip-hop": {"bpm": 96.0, "loudness": -7.0, "energy": 0.71, "danceability": 0.80, "valence": 0.48},
    "r-n-b": {"bpm": 92.0, "loudness": -8.4, "energy": 0.58, "danceability": 0.68, "valence": 0.45},
    "rock": {"bpm": 132.0, "loudness": -6.5, "energy": 0.84, "danceability": 0.54, "valence": 0.52},
    "edm": {"bpm": 128.0, "loudness": -5.8, "energy": 0.88, "danceability": 0.82, "valence": 0.60},
    "indie": {"bpm": 110.0, "loudness": -9.2, "energy": 0.60, "danceability": 0.62, "valence": 0.50},
    "acoustic": {"bpm": 98.0, "loudness": -11.5, "energy": 0.42, "danceability": 0.52, "valence": 0.48},
    "jazz": {"bpm": 105.0, "loudness": -13.0, "energy": 0.40, "danceability": 0.56, "valence": 0.55},
}

_MONTHLY_CHART_PATH = os.path.join(HERE_DIR, "monthly_chart_benchmark.json")
if os.path.exists(_MONTHLY_CHART_PATH):
    with open(_MONTHLY_CHART_PATH, "r", encoding="utf-8") as f:
        MONTHLY_CHART_DB = json.load(f)
    print("✅ 월간 인기 차트 캐시(monthly_chart_benchmark.json) 로드 완료!")
else:
    MONTHLY_CHART_DB = {"updated_at": "최신 차트 기준", "chart_dna_targets": DEFAULT_CHART_DNA, "charts": {}}

_CHART_REFRESH_LOCK = threading.Lock()
_LAST_ATTEMPTED_YM = ""
_COVER_TRENDS_RELOADERS: list[Callable[[], None]] = []


def get_monthly_chart_db() -> dict:
    """Always return the latest MONTHLY_CHART_DB reference."""
    return MONTHLY_CHART_DB


def register_cover_trends_reloader(fn: Callable[[], None]) -> None:
    """Register callback to reload cover trends after background delta refresh."""
    if fn not in _COVER_TRENDS_RELOADERS:
        _COVER_TRENDS_RELOADERS.append(fn)


def _background_chart_refresh_worker(target_ym: str) -> None:
    global MONTHLY_CHART_DB
    try:
        if int(MONTHLY_CHART_DB.get("reference_version") or 1) >= 2:
            print(
                f"ℹ️ [{target_ym}] 실측 v2 레퍼런스(monthly_chart_benchmark.json) 유지 — "
                "레거시 하드코딩 갱신을 건너뜁니다."
            )
        else:
            from update_monthly_chart_db import build_monthly_chart_benchmark

            build_monthly_chart_benchmark(_MONTHLY_CHART_PATH)
            if os.path.exists(_MONTHLY_CHART_PATH):
                with open(_MONTHLY_CHART_PATH, "r", encoding="utf-8") as f:
                    MONTHLY_CHART_DB = json.load(f)
                print(f"✅ [{target_ym}] 월간 인기 차트 DB 백그라운드 자동 갱신 완료!")
    except Exception as e:
        print(f"⚠️ 월간 인기 차트 자동 갱신 예외 (기존 캐시 유지): {e}")

    try:
        from build_cover_trends import refresh_cover_trends_delta

        added = refresh_cover_trends_delta()
        if added > 0:
            for reloader in list(_COVER_TRENDS_RELOADERS):
                reloader()
            print(f"✅ [{target_ym}] 앨범 커버 빅데이터 CSV 증분 자동 갱신 완료! (+{added}곡)")
    except Exception as e:
        print(f"⚠️ 앨범 커버 빅데이터 자동 갱신 예외 (기존 CSV 유지): {e}")


def ensure_monthly_chart_fresh() -> None:
    """달(YYYY-MM)이 바뀌었을 때 월 1회 백그라운드에서 안전하게 차트 DB를 자동 갱신."""
    global _LAST_ATTEMPTED_YM
    current_ym = datetime.now().strftime("%Y-%m")
    saved_ym = str(MONTHLY_CHART_DB.get("updated_at", ""))[:7]
    if saved_ym == current_ym or _LAST_ATTEMPTED_YM == current_ym:
        return
    with _CHART_REFRESH_LOCK:
        if _LAST_ATTEMPTED_YM == current_ym:
            return
        _LAST_ATTEMPTED_YM = current_ym
        t = threading.Thread(target=_background_chart_refresh_worker, args=(current_ym,), daemon=True)
        t.start()
