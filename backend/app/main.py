from __future__ import annotations

import os

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.auth_routes import auth_router
from app.api.hub_routes import hub_router
from app.api.routes import router
from app.api.title_briefing_routes import title_briefing_router
from app.config import get_settings
from app.parser.llm_adapter import llm_enabled
from app.support_bot import support_bot_router

settings = get_settings()

app = FastAPI(
    title="KKIRI the plug Hub API",
    version=settings.app_version,
    description="KKIRI the plug 통합 웹서비스(홈 허브 + 릴리즈/발매 컴파일러) 백엔드 API",
)

_raw_cors_origins = os.getenv(
    "KKIRI_CORS_ORIGINS",
    "http://localhost:5173,http://127.0.0.1:5173,http://localhost:5174,http://127.0.0.1:5174,https://kkiriplug.com,https://www.kkiriplug.com,https://kkiri-plug.pages.dev,https://kkiri-ai.netlify.app",
).strip()
_cors_origins = [o.strip() for o in _raw_cors_origins.split(",") if o.strip()] or ["*"]
if _cors_origins != ["*"]:
    for _required_origin in (
        "https://kkiriplug.com",
        "https://www.kkiriplug.com",
        "https://kkiri-ai.netlify.app",
    ):
        if _required_origin not in _cors_origins:
            _cors_origins.append(_required_origin)

app.add_middleware(
    CORSMiddleware,
    allow_origins=_cors_origins,
    allow_credentials=_cors_origins != ["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    """Attach standard HTTP security headers to all API responses."""
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "camera=(), geolocation=(), payment=()")
    if request.url.path.startswith("/api/auth"):
        response.headers["Cache-Control"] = "no-store"
    return response


app.include_router(router)
app.include_router(hub_router)
app.include_router(title_briefing_router)
app.include_router(auth_router)
app.include_router(support_bot_router)


@app.api_route("/health", methods=["GET", "HEAD"])
def health() -> dict[str, str | bool]:
    s = get_settings()
    configured = (
        (s.llm_provider == "gemini" and bool(s.gemini_api_key or s.anthropic_api_key))
        or (s.llm_provider == "anthropic" and bool(s.anthropic_api_key))
        or (s.llm_provider == "openai" and bool(s.openai_api_key))
    )
    return {
        "status": "ok",
        "service": s.app_name,
        "version": s.app_version,
        "llm_provider": s.llm_provider,
        "llm_configured": configured,
        "llm_enabled": llm_enabled(),
    }
