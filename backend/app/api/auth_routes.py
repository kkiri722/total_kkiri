"""Authentication proxy and session verification routes with brute-force lockout."""

from __future__ import annotations

from typing import Any

import httpx
from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from app.core.security import (
    AUTH_LOGIN_LOCKOUT,
    AUTH_RATE_LIMITER,
    extract_bearer_token,
    get_client_ip,
    get_supabase_config,
    verify_supabase_access_token,
    verify_turnstile_token,
)

auth_router = APIRouter(prefix="/api/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str
    password: str
    lang: str = "ko"
    turnstile_token: str | None = None


def _format_duration_text(seconds: int, is_en: bool) -> str:
    sec = max(1, int(seconds))
    mins, rem = divmod(sec, 60)
    if is_en:
        if mins > 0 and rem > 0:
            return f"{mins}m {rem}s"
        if mins > 0:
            return f"{mins}m"
        return f"{rem}s"
    if mins > 0 and rem > 0:
        return f"{mins}분 {rem}초"
    if mins > 0:
        return f"{mins}분"
    return f"{rem}초"


async def _supabase_password_login(email: str, password: str) -> tuple[int, dict[str, Any]]:
    """Authenticate email/password against Supabase Auth REST token endpoint."""
    supabase_url, supabase_anon_key = get_supabase_config()
    try:
        async with httpx.AsyncClient(timeout=8.0) as client:
            res = await client.post(
                f"{supabase_url}/auth/v1/token?grant_type=password",
                headers={
                    "apikey": supabase_anon_key,
                    "Content-Type": "application/json",
                },
                json={"email": email, "password": password},
            )
        payload = res.json() if res.content else {}
        if not isinstance(payload, dict):
            payload = {}
        return res.status_code, payload
    except Exception:
        return 502, {"error_description": "Supabase auth service unreachable"}


@auth_router.post("/login")
async def login_with_password(req: LoginRequest, request: Request) -> JSONResponse:
    """Proxy email/password login with rate-limiting, Turnstile verification, and 5-attempt lockout."""
    email_norm = req.email.strip().lower()
    is_en = req.lang.strip().lower().startswith("en")

    if "@" not in email_norm or len(req.password) < 6:
        msg = (
            "Please enter a valid email and a password of at least 6 characters."
            if is_en
            else "올바른 이메일과 6자 이상의 비밀번호를 입력해 주세요."
        )
        return JSONResponse(status_code=400, content={"detail": msg})

    client_ip = get_client_ip(request)
    allowed, retry_after = AUTH_RATE_LIMITER.check(f"auth:{client_ip}")
    if not allowed:
        msg = (
            f"Too many login requests. Please try again in {retry_after}s."
            if is_en
            else f"로그인 요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요."
        )
        return JSONResponse(
            status_code=429,
            content={"detail": msg, "retry_after_sec": retry_after},
        )

    lock_keys = (email_norm, f"{client_ip}:{email_norm}")
    for key in lock_keys:
        locked, failed_count, retry_sec = AUTH_LOGIN_LOCKOUT.check(key)
        if locked:
            wait_text = _format_duration_text(retry_sec, is_en)
            msg = (
                f"Login temporarily locked after {AUTH_LOGIN_LOCKOUT.max_attempts} failed attempts. Try again in {wait_text}."
                if is_en
                else f"로그인 {AUTH_LOGIN_LOCKOUT.max_attempts}회 연속 실패로 10분간 로그인이 제한되었습니다. ({wait_text} 후 다시 시도)"
            )
            return JSONResponse(
                status_code=429,
                content={
                    "detail": msg,
                    "retry_after_sec": retry_sec,
                    "failed_count": failed_count,
                },
            )

    turnstile_ok = await verify_turnstile_token(req.turnstile_token, client_ip)
    if not turnstile_ok:
        msg = (
            "Bot verification failed. Please refresh and try again."
            if is_en
            else "봇 검증에 실패했습니다. 새로고침 후 다시 시도해 주세요."
        )
        return JSONResponse(status_code=403, content={"detail": msg})

    status_code, data = await _supabase_password_login(email_norm, req.password)

    if status_code == 200 and data.get("access_token"):
        for key in lock_keys:
            AUTH_LOGIN_LOCKOUT.clear(key)
        return JSONResponse(
            status_code=200,
            content={
                "access_token": data.get("access_token"),
                "refresh_token": data.get("refresh_token"),
                "expires_in": data.get("expires_in"),
                "token_type": data.get("token_type", "bearer"),
                "user": data.get("user"),
            },
        )

    if status_code in (400, 401):
        err_text = str(
            data.get("error_description")
            or data.get("msg")
            or data.get("message")
            or data.get("error")
            or ""
        ).lower()

        if "email not confirmed" in err_text:
            msg = (
                "Email is not confirmed yet. Please check your inbox before signing in."
                if is_en
                else "이메일 인증이 아직 완료되지 않았습니다. 메일함에서 인증을 먼저 완료해 주세요."
            )
            return JSONResponse(
                status_code=403,
                content={"detail": msg, "code": "EMAIL_NOT_CONFIRMED"},
            )

        locked = False
        max_failed = 0
        max_retry = 0
        for key in lock_keys:
            key_locked, key_count, key_retry = AUTH_LOGIN_LOCKOUT.record_failure(key)
            locked = locked or key_locked
            max_failed = max(max_failed, key_count)
            max_retry = max(max_retry, key_retry)

        if locked:
            wait_text = _format_duration_text(max_retry, is_en)
            msg = (
                f"Too many failed attempts. Locked for {wait_text}."
                if is_en
                else f"로그인 {AUTH_LOGIN_LOCKOUT.max_attempts}회 연속 실패로 10분간 제한됩니다. ({wait_text} 후 다시 시도)"
            )
            return JSONResponse(
                status_code=429,
                content={
                    "detail": msg,
                    "retry_after_sec": max_retry,
                    "failed_count": max_failed,
                },
            )

        remaining = max(0, AUTH_LOGIN_LOCKOUT.max_attempts - max_failed)
        msg = (
            f"Invalid email or password. ({remaining}/{AUTH_LOGIN_LOCKOUT.max_attempts} attempts remaining)"
            if is_en
            else f"이메일 또는 비밀번호가 올바르지 않습니다. (남은 시도: {remaining}/{AUTH_LOGIN_LOCKOUT.max_attempts}회)"
        )
        return JSONResponse(
            status_code=401,
            content={
                "detail": msg,
                "failed_count": max_failed,
                "remaining_attempts": remaining,
            },
        )

    msg = (
        "Authentication server temporarily unavailable."
        if is_en
        else "인증 서버 응답이 지연되고 있습니다. 잠시 후 다시 시도해 주세요."
    )
    return JSONResponse(status_code=502, content={"detail": msg})


@auth_router.get("/session")
async def get_auth_session(request: Request) -> JSONResponse:
    """Verify the caller's Supabase Bearer JWT and return minimal user identity."""
    token = extract_bearer_token(request)
    user = await verify_supabase_access_token(token)
    if not user:
        return JSONResponse(
            status_code=401,
            content={"authenticated": False, "detail": "유효한 로그인 세션이 필요합니다."},
        )
    return JSONResponse(
        status_code=200,
        content={
            "authenticated": True,
            "user_id": user.get("id"),
            "email": user.get("email"),
        },
    )
