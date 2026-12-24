"""FastAPI router for the read-only Kkiri Manager (/api/hub/support/*)."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.responses import JSONResponse

from app.core.security import (
    HUB_INFLIGHT_LOCK,
    extract_bearer_token,
    verify_supabase_access_token,
)
from app.support_bot.graph import run_support_chat
from app.support_bot.quota import SUPPORT_QUOTA_STORE, SUPPORT_RATE_LIMITER
from app.support_bot.state import SupportChatRequest

support_bot_router = APIRouter(prefix="/api/hub/support", tags=["support-bot"])

_KAKAO_OPENCHAT_URL = "https://open.kakao.com/me/kkiriai"


async def _require_support_user(request: Request) -> dict[str, Any]:
    token = extract_bearer_token(request)
    if not token:
        raise HTTPException(
            status_code=401,
            detail={
                "code": "SUPPORT_AUTH_REQUIRED",
                "message_ko": "로그인 후 끼리 매니저에게 자유롭게 질문하실 수 있어요. 비로그인 문의는 1:1 오픈카카오톡을 이용해 주세요!",
                "message_en": "Please sign in to chat with Kkiri Manager. For guests, please use our KakaoTalk support link.",
                "kakao_url": _KAKAO_OPENCHAT_URL,
            },
        )
    user = await verify_supabase_access_token(token)
    if not user or not user.get("id"):
        raise HTTPException(
            status_code=401,
            detail={
                "code": "SUPPORT_AUTH_REQUIRED",
                "message_ko": "로그인 세션이 만료되었어요. 다시 로그인한 뒤 이용해 주세요.",
                "message_en": "Your session expired. Please sign in again to continue.",
                "kakao_url": _KAKAO_OPENCHAT_URL,
            },
        )
    return user


def _safe_display_name(user: dict[str, Any]) -> str:
    meta = user.get("user_metadata")
    if isinstance(meta, dict):
        dn = str(meta.get("display_name") or meta.get("full_name") or "").strip()
        if dn:
            return dn[:24]
    return "뮤지션"


@support_bot_router.get("/quota")
async def get_support_quota(request: Request, response: Response) -> dict[str, Any]:
    """Return current user's KST daily Kkiri Manager LLM quota (role fixed to support_viewer)."""
    user = await _require_support_user(request)
    response.headers["Cache-Control"] = "no-store"
    quota = SUPPORT_QUOTA_STORE.get_quota(str(user["id"]))
    return {"role": "support_viewer", "quota": quota.model_dump()}


@support_bot_router.post("/chat")
async def post_support_chat(
    req: SupportChatRequest,
    request: Request,
    response: Response,
):
    """Process one read-only support chat turn without storing chat text server-side."""
    user = await _require_support_user(request)
    user_id = str(user["id"])

    allowed, retry_after = SUPPORT_RATE_LIMITER.check(f"support:{user_id}")
    if not allowed:
        return JSONResponse(
            status_code=429,
            headers={"Cache-Control": "no-store", "Retry-After": str(retry_after)},
            content={
                "code": "SUPPORT_RATE_LIMITED",
                "message_ko": f"질문 요청이 너무 빠릅니다. {retry_after}초 후 다시 시도해 주세요.",
                "message_en": f"Too many requests. Please wait {retry_after} seconds and try again.",
            },
        )

    with HUB_INFLIGHT_LOCK.guard(f"support:{user_id}") as acquired:
        if not acquired:
            return JSONResponse(
                status_code=429,
                headers={"Cache-Control": "no-store"},
                content={
                    "code": "SUPPORT_IN_FLIGHT",
                    "message_ko": "이전 답변을 준비 중이에요. 잠시만 기다려 주세요.",
                    "message_en": "Still answering your previous question. Please wait a moment.",
                },
            )
        result = await run_support_chat(
            auth_user_id=user_id,
            display_name=_safe_display_name(user),
            req=req,
        )

    if result.status == "quota_exceeded":
        return JSONResponse(
            status_code=429,
            headers={"Cache-Control": "no-store"},
            content={
                "code": "SUPPORT_QUOTA_EXCEEDED",
                "message_ko": (
                    f"오늘 끼리 매니저 AI 질문 횟수({result.quota.limit}회)를 모두 사용하셨어요! "
                    "내일 00:00(KST)에 다시 열려요. 아래 원문 가이드·약관 링크는 언제든 바로 보실 수 있어요."
                ),
                "message_en": (
                    f"You've reached today's Kkiri Manager limit ({result.quota.limit} questions). "
                    "It resets at 00:00 KST tomorrow. You can still browse the guide and policy links below."
                ),
                "quota": result.quota.model_dump(),
                "deep_links": [ln.model_dump() for ln in result.deep_links],
            },
        )

    response.headers["Cache-Control"] = "no-store"
    return result
