from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

from app.api import auth_routes
from app.core.security import (
    AUTH_LOGIN_LOCKOUT,
    AUTH_RATE_LIMITER,
    LLM_RATE_LIMITER,
    LoginLockoutTracker,
    SlidingWindowRateLimiter,
    get_client_ip,
)
from app.main import app


client = TestClient(app)


@pytest.fixture(autouse=True)
def _reset_auth_security_state() -> None:
    AUTH_LOGIN_LOCKOUT.reset()
    AUTH_RATE_LIMITER.reset()
    LLM_RATE_LIMITER.reset()


def test_login_lockout_tracker_locks_expires_and_clears() -> None:
    tracker = LoginLockoutTracker(max_attempts=5, lockout_seconds=600)
    assert tracker.check("user@example.com", now=100.0) == (False, 0, 0)

    for idx in range(1, 5):
        locked, count, retry = tracker.record_failure("user@example.com", now=100.0 + idx)
        assert locked is False
        assert count == idx
        assert retry == 0

    locked, count, retry = tracker.record_failure("user@example.com", now=105.0)
    assert locked is True
    assert count == 5
    assert retry == 600

    # Still locked before expiry
    locked2, count2, retry2 = tracker.check("user@example.com", now=400.0)
    assert locked2 is True
    assert count2 == 5
    assert retry2 == 305

    # Expired after 600s -> auto-cleared
    assert tracker.check("user@example.com", now=706.0) == (False, 0, 0)

    # Manual clear removes active lock/failures
    tracker.record_failure("other@example.com", now=100.0)
    tracker.clear("other@example.com")
    assert tracker.check("other@example.com", now=101.0) == (False, 0, 0)


def test_auth_login_success_and_lockout_reset(monkeypatch: pytest.MonkeyPatch) -> None:
    async def fake_login(email: str, password: str):
        if password == "correct123":
            return 200, {
                "access_token": "tok-access",
                "refresh_token": "tok-refresh",
                "expires_in": 3600,
                "token_type": "bearer",
                "user": {"id": "u-1", "email": email},
            }
        return 400, {"error_description": "Invalid login credentials"}

    monkeypatch.setattr(auth_routes, "_supabase_password_login", fake_login)

    # Record 2 failed attempts first
    for expected_count in (1, 2):
        r_fail = client.post(
            "/api/auth/login",
            json={"email": "Artist@Example.com", "password": "wrong-password"},
        )
        assert r_fail.status_code == 401
        body = r_fail.json()
        assert body["failed_count"] == expected_count
        assert body["remaining_attempts"] == 5 - expected_count

    # Successful login clears the lockout counter
    r_ok = client.post(
        "/api/auth/login",
        json={"email": "artist@example.com", "password": "correct123"},
    )
    assert r_ok.status_code == 200
    ok_body = r_ok.json()
    assert ok_body["access_token"] == "tok-access"
    assert ok_body["refresh_token"] == "tok-refresh"
    assert ok_body["user"]["id"] == "u-1"
    assert AUTH_LOGIN_LOCKOUT.check("artist@example.com") == (False, 0, 0)


def test_auth_login_locks_on_fifth_failure_and_blocks_subsequent(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    call_count = 0

    async def fake_login(email: str, password: str):
        nonlocal call_count
        call_count += 1
        return 400, {"error_description": "Invalid login credentials"}

    monkeypatch.setattr(auth_routes, "_supabase_password_login", fake_login)

    for attempt in range(1, 5):
        res = client.post(
            "/api/auth/login",
            json={"email": "lockme@example.com", "password": "badpass"},
        )
        assert res.status_code == 401
        assert res.json()["failed_count"] == attempt

    # 5th failure triggers 429 lockout
    res5 = client.post(
        "/api/auth/login",
        json={"email": "lockme@example.com", "password": "badpass"},
    )
    assert res5.status_code == 429
    body5 = res5.json()
    assert body5["failed_count"] == 5
    assert body5["retry_after_sec"] >= 1
    assert call_count == 5

    # Immediate 6th attempt is blocked BEFORE hitting Supabase
    res6 = client.post(
        "/api/auth/login",
        json={"email": "lockme@example.com", "password": "badpass"},
    )
    assert res6.status_code == 429
    assert call_count == 5


def test_auth_login_validation_and_unconfirmed_email(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    r_short = client.post(
        "/api/auth/login",
        json={"email": "valid@example.com", "password": "123"},
    )
    assert r_short.status_code == 400

    async def fake_unconfirmed(email: str, password: str):
        return 400, {"error_description": "Email not confirmed"}

    monkeypatch.setattr(auth_routes, "_supabase_password_login", fake_unconfirmed)

    r_unconf = client.post(
        "/api/auth/login",
        json={"email": "unconf@example.com", "password": "password123"},
    )
    assert r_unconf.status_code == 403
    # Unconfirmed email does not penalize lockout counter
    assert AUTH_LOGIN_LOCKOUT.check("unconf@example.com") == (False, 0, 0)


def test_security_headers_and_session_endpoint(monkeypatch: pytest.MonkeyPatch) -> None:
    r_health = client.get("/health")
    assert r_health.status_code == 200
    assert r_health.headers.get("X-Content-Type-Options") == "nosniff"
    assert r_health.headers.get("X-Frame-Options") == "DENY"
    assert r_health.headers.get("Referrer-Policy") == "strict-origin-when-cross-origin"
    assert "Permissions-Policy" in r_health.headers

    # Missing Bearer token -> 401 + no-store
    r_no_auth = client.get("/api/auth/session")
    assert r_no_auth.status_code == 401
    assert r_no_auth.headers.get("Cache-Control") == "no-store"

    async def fake_verify(token: str | None):
        if token == "valid-jwt":
            return {"id": "user-42", "email": "producer@kkiri.app"}
        return None

    monkeypatch.setattr(auth_routes, "verify_supabase_access_token", fake_verify)

    r_ok = client.get(
        "/api/auth/session",
        headers={"Authorization": "Bearer valid-jwt"},
    )
    assert r_ok.status_code == 200
    assert r_ok.headers.get("Cache-Control") == "no-store"
    assert r_ok.json() == {
        "authenticated": True,
        "user_id": "user-42",
        "email": "producer@kkiri.app",
    }


def test_rate_limiter_and_lockout_evict_stale_entries() -> None:
    limiter = SlidingWindowRateLimiter(max_requests=5, window_seconds=10, max_buckets=64)
    for i in range(80):
        allowed, _ = limiter.check(f"old-{i}", now=10.0)
        assert allowed is True
    # After window expires, hitting new keys triggers stale eviction and caps bucket count
    for i in range(20):
        allowed, _ = limiter.check(f"new-{i}", now=50.0)
        assert allowed is True
    assert len(limiter._buckets) <= 64
    assert "old-0" not in limiter._buckets

    tracker = LoginLockoutTracker(max_attempts=3, lockout_seconds=60, max_entries=64)
    for i in range(70):
        tracker.record_failure(f"stale-{i}@example.com", now=10.0)
    # Unlocked partial failures expire after lockout_seconds
    assert tracker.check("stale-0@example.com", now=80.0) == (False, 0, 0)
    for i in range(10):
        tracker.record_failure(f"active-{i}@example.com", now=80.0)
    assert len(tracker._entries) <= 64
    assert "active-0@example.com" in tracker._entries


def test_get_client_ip_resists_xff_and_cf_header_spoofing(monkeypatch: pytest.MonkeyPatch) -> None:
    from starlette.requests import Request

    def make_req(headers: dict[str, str], client_host: str = "127.0.0.1") -> Request:
        scope = {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in headers.items()],
            "client": (client_host, 12345),
        }
        return Request(scope)

    monkeypatch.delenv("TRUST_CF_CONNECTING_IP", raising=False)
    monkeypatch.delenv("TRUSTED_PROXY_HOPS", raising=False)
    monkeypatch.delenv("TRUST_EXTERNAL_PROXY", raising=False)

    # Spoofed CF-Connecting-IP and prepended X-Forwarded-For must be ignored by default
    req_spoof = make_req(
        {
            "CF-Connecting-IP": "1.1.1.1",
            "X-Forwarded-For": "8.8.8.8, 203.0.113.77",
        }
    )
    assert get_client_ip(req_spoof) == "203.0.113.77"

    # X-Real-IP alone must NEVER be trusted
    req_real_ip = make_req({"X-Real-IP": "1.2.3.4"})
    assert get_client_ip(req_real_ip) == "127.0.0.1"

    # Right-to-left scan skips internal private proxy tail hops and ignores spoofed prefixes
    req_tail_proxy = make_req(
        {"X-Forwarded-For": "8.8.8.8, 10.0.0.99, 203.0.113.77, 10.0.2.5"}
    )
    assert get_client_ip(req_tail_proxy) == "203.0.113.77"

    # Direct public peer connection must ignore spoofed XFF/CF headers
    req_direct_pub = make_req(
        {
            "CF-Connecting-IP": "1.1.1.1",
            "X-Forwarded-For": "9.9.9.9",
            "X-Real-IP": "8.8.4.4",
        },
        client_host="198.51.100.88",
    )
    assert get_client_ip(req_direct_pub) == "198.51.100.88"

    # Malformed X-Forwarded-For value is safely ignored
    req_bad_xff = make_req({"X-Forwarded-For": "not-an-ip"})
    assert get_client_ip(req_bad_xff) == "127.0.0.1"

    # Multi-hop proxy support via TRUSTED_PROXY_HOPS
    monkeypatch.setenv("TRUSTED_PROXY_HOPS", "2")
    req_multi = make_req({"X-Forwarded-For": "9.9.9.9, 198.51.100.25, 10.0.0.2"})
    assert get_client_ip(req_multi) == "198.51.100.25"

    # Explicit opt-in honors CF-Connecting-IP
    monkeypatch.setenv("TRUST_CF_CONNECTING_IP", "1")
    assert get_client_ip(req_spoof) == "1.1.1.1"


def test_get_client_ip_auto_handles_verified_cloudflare_edge_without_env(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from starlette.requests import Request

    def make_req(headers: dict[str, str], client_host: str = "10.0.0.10") -> Request:
        scope = {
            "type": "http",
            "method": "GET",
            "path": "/",
            "headers": [(k.lower().encode("latin-1"), v.encode("latin-1")) for k, v in headers.items()],
            "client": (client_host, 12345),
        }
        return Request(scope)

    monkeypatch.delenv("TRUST_CF_CONNECTING_IP", raising=False)
    monkeypatch.delenv("TRUSTED_PROXY_HOPS", raising=False)
    monkeypatch.delenv("TRUST_EXTERNAL_PROXY", raising=False)

    # Internal ALB/ingress whose rightmost public XFF hop is a verified Cloudflare Edge IP
    req_cf_xff = make_req(
        {
            "CF-Connecting-IP": "203.0.113.42",
            "X-Forwarded-For": "8.8.8.8, 203.0.113.42, 172.68.10.5, 10.0.1.2",
        }
    )
    assert get_client_ip(req_cf_xff) == "203.0.113.42"

    # Verified Cloudflare Edge IP without CF-Connecting-IP scans past CF edge to prior public IP
    req_cf_no_hdr = make_req(
        {"X-Forwarded-For": "8.8.8.8, 198.51.100.77, 172.68.10.5, 10.0.1.2"}
    )
    assert get_client_ip(req_cf_no_hdr) == "198.51.100.77"

    # Direct connection from verified Cloudflare Edge POP honors CF-Connecting-IP
    req_cf_direct = make_req(
        {"CF-Connecting-IP": "198.51.100.55"},
        client_host="104.16.132.229",
    )
    assert get_client_ip(req_cf_direct) == "198.51.100.55"

    # Direct non-Cloudflare client spoofing CF-Connecting-IP is still blocked
    req_spoof_direct = make_req(
        {"CF-Connecting-IP": "198.51.100.55", "X-Forwarded-For": "198.51.100.66"},
        client_host="203.0.113.77",
    )
    assert get_client_ip(req_spoof_direct) == "203.0.113.77"
