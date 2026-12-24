"""Typed state and API schemas for Kkiri Manager."""

from __future__ import annotations

from typing import Any, Literal, TypedDict

from pydantic import BaseModel, Field, field_validator

BotStatus = Literal[
    "answered_parsed",
    "answered_llm",
    "answered_fallback",
    "out_of_scope",
    "security_refusal",
    "quota_exceeded",
]


class ChatHistoryTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=1000)

    @field_validator("text")
    @classmethod
    def _trim_text(cls, value: str) -> str:
        cleaned = (value or "").strip()
        return cleaned[:300]


class SupportChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=600)
    lang: Literal["ko", "en"] = "ko"
    history: list[ChatHistoryTurn] = Field(default_factory=list, max_length=12)

    @field_validator("message")
    @classmethod
    def _strip_message(cls, value: str) -> str:
        cleaned = (value or "").strip()
        if not cleaned:
            raise ValueError("질문 내용을 입력해 주세요.")
        return cleaned


class DeepLink(BaseModel):
    label: str
    href: str
    external: bool = False


class QuotaInfo(BaseModel):
    used: int
    limit: int
    remaining: int
    reset_at_kst: str


class SupportChatResponse(BaseModel):
    status: BotStatus
    answer: str
    cited_doc_ids: list[str] = Field(default_factory=list)
    deep_links: list[DeepLink] = Field(default_factory=list)
    show_legal_notice: bool = False
    used_llm: bool = False
    quota: QuotaInfo
    suggested_questions: list[str] = Field(default_factory=list)


class SupportBotState(TypedDict):
    auth_user_id: str
    role: str
    display_name: str
    lang: Literal["ko", "en"]
    raw_message: str
    clean_message: str
    history: list[ChatHistoryTurn]
    intent: str
    is_security_blocked: bool
    is_account_query: bool
    is_multiturn_ref: bool
    retrieved_chunks: list[tuple[Any, float]]
    top_score: float
    account_snapshot: dict[str, Any] | None
    missions_snapshot: dict[str, Any] | None
    status: BotStatus
    answer: str
    cited_doc_ids: list[str]
    deep_links: list[DeepLink]
    show_legal_notice: bool
    used_llm: bool
    suggested_questions: list[str]


def init_state(
    *,
    auth_user_id: str,
    display_name: str,
    req: SupportChatRequest,
) -> SupportBotState:
    """Create a fully populated default state so nodes never hit KeyError."""
    return {
        "auth_user_id": auth_user_id,
        "role": "support_viewer",
        "display_name": display_name or "뮤지션",
        "lang": req.lang,
        "raw_message": req.message,
        "clean_message": req.message,
        "history": list(req.history[-6:]),
        "intent": "unknown",
        "is_security_blocked": False,
        "is_account_query": False,
        "is_multiturn_ref": False,
        "retrieved_chunks": [],
        "top_score": 0.0,
        "account_snapshot": None,
        "missions_snapshot": None,
        "status": "out_of_scope",
        "answer": "",
        "cited_doc_ids": [],
        "deep_links": [],
        "show_legal_notice": False,
        "used_llm": False,
        "suggested_questions": [],
    }
