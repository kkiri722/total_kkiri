"""Lightweight async Gemini JSON caller for Grounded RAG escalation."""

from __future__ import annotations

import json
import os
from typing import Any

from dotenv import load_dotenv
import httpx

from app.config import ENV_FILE, get_settings
from app.parser.llm_adapter import (
    _GEMINI_DEFAULT_MODEL,
    build_gemini_generation_config,
    call_anthropic_json_async,
    extract_gemini_text,
)

_SUPPORT_DEFAULT_MODEL = "gemini-flash-lite-latest"
_SUPPORT_FALLBACK_MODELS = ["gemini-flash-latest", _GEMINI_DEFAULT_MODEL]
_SUPPORT_LLM_TIMEOUT_SEC = 16.0
_RETRYABLE_STATUS = {429, 500, 502, 503, 504}


def support_llm_enabled() -> bool:
    """Enable Kkiri Manager LLM whenever GEMINI_API_KEY is configured (unless disabled or in pytest)."""
    val = os.environ.get("KKIRI_ENABLE_LLM")
    if val is None and ENV_FILE.exists() and not os.environ.get("PYTEST_CURRENT_TEST"):
        load_dotenv(ENV_FILE, override=False)
        val = os.environ.get("KKIRI_ENABLE_LLM")
    if val is not None and val.strip() != "":
        if val.strip().lower() not in ("1", "true", "yes", "on"):
            return False
    if os.environ.get("PYTEST_CURRENT_TEST"):
        return False
    s = get_settings()
    return bool(
        (s.gemini_api_key or "").strip()
        or (getattr(s, "anthropic_api_key", "") or "").strip()
    )


def _resolve_model_chain() -> list[str]:
    primary = (os.getenv("SUPPORT_BOT_GEMINI_MODEL") or _SUPPORT_DEFAULT_MODEL).strip()
    chain = [primary]
    for m in _SUPPORT_FALLBACK_MODELS:
        if m not in chain:
            chain.append(m)
    return chain


async def generate_grounded_reply(system_prompt: str, user_prompt: str) -> dict[str, Any]:
    """Call Gemini REST API with JSON output mode, falling back to Claude Haiku 5.5."""
    settings = get_settings()
    api_key = (settings.gemini_api_key or "").strip()
    anthropic_key = (getattr(settings, "anthropic_api_key", "") or "").strip()
    if not api_key and not anthropic_key:
        raise RuntimeError("No LLM API key configured")

    def _normalize_reply(parsed: dict[str, Any], model_used: str) -> dict[str, Any]:
        raw_routes = parsed.get("action_routes")
        action_routes = (
            [r.strip() for r in raw_routes if isinstance(r, str) and r.strip()][:3]
            if isinstance(raw_routes, list)
            else []
        )
        raw_followups = parsed.get("follow_up_questions")
        follow_up_questions = (
            [q.strip() for q in raw_followups if isinstance(q, str) and q.strip()][:2]
            if isinstance(raw_followups, list)
            else []
        )
        return {
            "answer": str(parsed.get("answer") or "").strip(),
            "cited_doc_ids": [
                str(x).strip()
                for x in (parsed.get("cited_doc_ids") or [])
                if isinstance(x, str) and x.strip()
            ],
            "action_routes": action_routes,
            "follow_up_questions": follow_up_questions,
            "in_scope": bool(parsed.get("in_scope", True)),
            "model_used": model_used,
        }

    last_exc: Exception | None = None
    if api_key:
        async with httpx.AsyncClient(timeout=_SUPPORT_LLM_TIMEOUT_SEC) as client:
            for model in _resolve_model_chain():
                gen_cfg = build_gemini_generation_config(model)
                gen_cfg["temperature"] = 0.1
                gen_cfg["maxOutputTokens"] = 1200
                payload = {
                    "systemInstruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
                    "generationConfig": gen_cfg,
                }
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                try:
                    resp = await client.post(url, params={"key": api_key}, json=payload)
                    if resp.status_code in _RETRYABLE_STATUS:
                        last_exc = httpx.HTTPStatusError(
                            f"HTTP {resp.status_code}", request=resp.request, response=resp
                        )
                        continue
                    resp.raise_for_status()
                    raw_text = extract_gemini_text(resp.json()).strip()
                    parsed = json.loads(raw_text)
                    if not isinstance(parsed, dict):
                        raise ValueError("LLM returned non-object JSON")
                    return _normalize_reply(parsed, model)
                except Exception as exc:  # noqa: BLE001
                    last_exc = exc
                    continue

    if anthropic_key:
        try:
            raw_text, used_model = await call_anthropic_json_async(
                anthropic_key,
                system_prompt=(
                    system_prompt
                    + "\nReturn ONLY valid JSON with keys: answer, cited_doc_ids, action_routes, follow_up_questions, in_scope."
                ),
                user_prompt=user_prompt,
                model=getattr(settings, "anthropic_model", "") or "",
                max_tokens=1200,
                timeout_sec=_SUPPORT_LLM_TIMEOUT_SEC,
            )
            parsed = json.loads(raw_text)
            if not isinstance(parsed, dict):
                raise ValueError("LLM returned non-object JSON")
            return _normalize_reply(parsed, used_model)
        except Exception as exc:  # noqa: BLE001
            last_exc = exc

    if last_exc is not None:
        raise last_exc
    raise RuntimeError("Support bot LLM call failed")
