"""Zero-dependency async LangSmith REST tracer for Kkiri Manager.

Privacy / Zero-Retention design:
- Disabled automatically when LANGSMITH_TRACING is false, LANGSMITH_API_KEY is empty,
  or running under pytest.
- By default (`LANGSMITH_INCLUDE_TEXT=false`), sends metadata/metrics ONLY (no raw user
  messages or answers) to preserve Zero-Retention in production.
- Opt-in `LANGSMITH_INCLUDE_TEXT=true` in local dev for full-text trace debugging.
"""

from __future__ import annotations

import asyncio
import os
import uuid
from datetime import datetime, timezone
from typing import Any

import httpx
from dotenv import load_dotenv

from app.config import ENV_FILE

_TRUTHY = {"1", "true", "yes", "on"}
_DEFAULT_ENDPOINT = "https://api.smith.langchain.com"
_DEFAULT_PROJECT = "kkiri-manager"


def _load_env_once_if_needed() -> None:
    if os.getenv("PYTEST_CURRENT_TEST"):
        return
    if os.getenv("LANGSMITH_TRACING") is None and ENV_FILE.exists():
        load_dotenv(ENV_FILE, override=False)


def _clean_secret(raw: str | None) -> str:
    val = (raw or "").strip()
    if not val or "여기에" in val or "your_" in val.lower():
        return ""
    return val


def is_langsmith_enabled() -> bool:
    _load_env_once_if_needed()
    enabled = (os.getenv("LANGSMITH_TRACING") or "").strip().lower() in _TRUTHY
    api_key = _clean_secret(os.getenv("LANGSMITH_API_KEY"))
    return enabled and bool(api_key)


def _include_text() -> bool:
    return (os.getenv("LANGSMITH_INCLUDE_TEXT") or "").strip().lower() in _TRUTHY


def _iso_utc(dt: datetime | None = None) -> str:
    cur = dt or datetime.now(timezone.utc)
    return cur.astimezone(timezone.utc).isoformat()


def build_trace_payload(
    *,
    run_id: str | None = None,
    start_time: datetime,
    end_time: datetime,
    lang: str,
    route: str,
    status: str,
    used_llm: bool,
    top_score: float,
    cited_doc_ids: list[str],
    self_corrected: bool,
    model_used: str | None = None,
    history_turns: int,
    message_len: int,
    is_account_query: bool,
    is_multiturn_ref: bool,
    redacted_message: str | None = None,
    answer: str | None = None,
    include_text: bool | None = None,
    project: str | None = None,
) -> dict[str, Any]:
    """Build a LangSmith /runs JSON payload (metadata-only unless include_text is True)."""
    should_include_text = _include_text() if include_text is None else include_text
    latency_ms = round(max(0.0, (end_time - start_time).total_seconds() * 1000.0), 1)
    session_name = (project or os.getenv("LANGSMITH_PROJECT") or _DEFAULT_PROJECT).strip() or _DEFAULT_PROJECT

    inputs: dict[str, Any] = {
        "lang": lang,
        "history_turns": history_turns,
        "message_len": message_len,
        "is_account_query": is_account_query,
        "is_multiturn_ref": is_multiturn_ref,
    }
    outputs: dict[str, Any] = {
        "status": status,
        "used_llm": used_llm,
        "top_score": round(float(top_score), 4),
        "cited_doc_ids": list(cited_doc_ids),
        "self_corrected": bool(self_corrected),
        "latency_ms": latency_ms,
    }
    if should_include_text:
        if redacted_message is not None:
            inputs["message"] = redacted_message[:600]
        if answer is not None:
            outputs["answer"] = answer[:1600]
    if model_used:
        outputs["model_used"] = model_used

    metadata: dict[str, Any] = {
        "role": "support_viewer",
        "route": route,
        "lang": lang,
        "zero_retention_mode": not should_include_text,
    }
    if model_used:
        metadata["model_used"] = model_used

    return {
        "id": run_id or str(uuid.uuid4()),
        "name": "kkiri_manager_chat",
        "run_type": "chain",
        "start_time": _iso_utc(start_time),
        "end_time": _iso_utc(end_time),
        "session_name": session_name,
        "inputs": inputs,
        "outputs": outputs,
        "extra": {"metadata": metadata},
        "tags": ["kkiri-manager", status, f"route:{route}", f"lang:{lang}"],
    }


async def _post_run(payload: dict[str, Any]) -> None:
    api_key = _clean_secret(os.getenv("LANGSMITH_API_KEY"))
    if not api_key:
        return
    endpoint = (os.getenv("LANGSMITH_ENDPOINT") or _DEFAULT_ENDPOINT).strip().rstrip("/")
    try:
        async with httpx.AsyncClient(timeout=3.0) as client:
            await client.post(
                f"{endpoint}/runs",
                headers={
                    "x-api-key": api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
            )
    except Exception:  # noqa: BLE001
        # Tracing must never break or delay support chat responses
        return


def emit_langsmith_trace(**kwargs: Any) -> None:
    """Fire-and-forget async trace submission (safe no-op when disabled or in tests)."""
    if os.getenv("PYTEST_CURRENT_TEST") or not is_langsmith_enabled():
        return
    payload = build_trace_payload(**kwargs)
    try:
        loop = asyncio.get_running_loop()
        loop.create_task(_post_run(payload))
    except RuntimeError:
        return
