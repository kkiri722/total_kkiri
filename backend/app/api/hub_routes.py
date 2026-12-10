from __future__ import annotations

import hashlib
import os
from typing import Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, Field

from app.core.security import (
    HUB_CIRCUIT_BREAKER,
    HUB_RATE_LIMITER,
    kst_today_str,
)

hub_router = APIRouter(prefix="/api/hub", tags=["hub"])

_DEFAULT_CHART_BENCHMARKS: list[dict[str, Any]] = [
    {
        "id": "k-pop",
        "label": "K-POP",
        "avg_lufs": -6.8,
        "avg_bpm": 122,
        "energy": 0.78,
        "danceability": 0.74,
        "cover_palette": ["#1ED760", "#18181B", "#E4E4E7"],
    },
    {
        "id": "r-n-b",
        "label": "R&B",
        "avg_lufs": -8.4,
        "avg_bpm": 92,
        "energy": 0.58,
        "danceability": 0.68,
        "cover_palette": ["#8B5CF6", "#27272A", "#F4F4F5"],
    },
    {
        "id": "hip-hop",
        "label": "Hip-Hop",
        "avg_lufs": -7.5,
        "avg_bpm": 96,
        "energy": 0.71,
        "danceability": 0.81,
        "cover_palette": ["#22C55E", "#09090B", "#A1A1AA"],
    },
    {
        "id": "indie",
        "label": "Indie",
        "avg_lufs": -9.2,
        "avg_bpm": 110,
        "energy": 0.60,
        "danceability": 0.62,
        "cover_palette": ["#38BDF8", "#18181B", "#D4D4D8"],
    },
    {
        "id": "pop",
        "label": "Pop",
        "avg_lufs": -7.2,
        "avg_bpm": 118,
        "energy": 0.74,
        "danceability": 0.72,
        "cover_palette": ["#F43F5E", "#18181B", "#FAFAFA"],
    },
]

_QUIZ_BANK: list[dict[str, Any]] = [
    {
        "id": "q-true-peak",
        "category": "마스터링",
        "prompt": "스트리밍 유통사(Spotify · Melon · Apple Music) 납품 시 인코딩 클리핑을 막기 위해 권장되는 마스터 True Peak 상한선은?",
        "options": ["+0.5 dBTP", "-1.0 dBTP", "-6.0 dBTP", "-14.0 dBTP"],
        "correct_index": 1,
        "explanation": "AAC/OGG 손실 압축 트랜스코딩 과정에서 샘플 간 피크(ISP)가 상승하므로 -1.0 dBTP 이하 리미팅이 표준입니다.",
    },
    {
        "id": "q-kpop-lufs",
        "category": "차트 기준",
        "prompt": "KKIRI 월간 차트 기준, K-POP 최신 차트 상위권 트랙의 평균 통합 음압(Integrated LUFS) 구간에 가장 가까운 값은?",
        "options": ["-16.0 LUFS", "-12.5 LUFS", "-6.8 LUFS", "-2.0 LUFS"],
        "correct_index": 2,
        "explanation": "K-POP 상업 음원은 펀치감 있는 리미팅으로 평균 -6.8 LUFS 내외의 높은 음압을 유지합니다.",
    },
    {
        "id": "q-rnb-bpm",
        "category": "차트 기준",
        "prompt": "R&B 및 Hip-Hop 차트 트랙의 중심 템포(BPM) 구간으로 가장 알맞은 것은?",
        "options": ["60 ~ 70 BPM", "90 ~ 98 BPM", "128 ~ 135 BPM", "150 ~ 165 BPM"],
        "correct_index": 1,
        "explanation": "월간 R&B 평균 92 BPM, Hip-Hop 평균 96 BPM으로 90~98 BPM 그루브가 중심을 이룹니다.",
    },
    {
        "id": "q-low-mono",
        "category": "믹싱 위상",
        "prompt": "클럽·모바일 스피커 재생 시 베이스 캔슬링을 방지하기 위해 모노(Mono) 정리가 권장되는 초저역 주파수 기준은?",
        "options": ["120Hz 이하", "1kHz 이상", "3kHz ~ 5kHz", "12kHz 이상"],
        "correct_index": 0,
        "explanation": "120Hz 이하 초저역대 스테레오 위상 차이는 모노 환경에서 음량이 크게 꺼지므로 모노 호환성 점검이 중요합니다.",
    },
    {
        "id": "q-cover-size",
        "category": "유통 규격",
        "prompt": "국내외 주요 음원 유통사(Spotify · Apple Music · Melon) 납품용 앨범 커버 정사각형 최소·권장 해상도는?",
        "options": ["640 × 640 px", "1080 × 1080 px", "3000 × 3000 px", "4096 × 2160 px"],
        "correct_index": 2,
        "explanation": "KKIRI 앨범 커버 스튜디오는 유통사 표준인 3000 × 3000 px (1:1) 고해상도 PNG 내보내기를 지원합니다.",
    },
    {
        "id": "q-ai-cid",
        "category": "AI 유통",
        "prompt": "생성형 AI(Suno · Udio 등)가 포함된 트랙을 음원 유통사로 제출할 때 일반적으로 비활성화가 권장되는 옵션은?",
        "options": ["ISRC 코드 발급", "가사 텍스트 등록", "YouTube Content ID (CID)", "아티스트 영문명"],
        "correct_index": 2,
        "explanation": "생성형 AI 트랙은 독점 저작권 충돌 위험이 있어 YouTube CID 및 Meta Rights Manager 등록을 끄는 것이 안전합니다.",
    },
]


def _pick_daily_questions(date_key: str) -> list[dict[str, Any]]:
    digest = hashlib.sha256(date_key.encode("utf-8")).digest()
    start = digest[0] % len(_QUIZ_BANK)
    picked: list[dict[str, Any]] = []
    for offset in range(3):
        idx = (start + offset * 2) % len(_QUIZ_BANK)
        picked.append(_QUIZ_BANK[idx])
    return picked


class QuizAnswerItem(BaseModel):
    question_id: str
    selected_index: int = Field(ge=0, le=10)


class QuizSubmitRequest(BaseModel):
    answers: list[QuizAnswerItem] = Field(min_length=1, max_length=5)


@hub_router.get("/overview")
def get_hub_overview() -> dict[str, Any]:
    """Return initial metadata, news, and chart snapshot for the Home Dashboard."""
    billing_enabled = os.getenv("BILLING_ENABLED", "false").strip().lower() == "true"
    return {
        "service": {
            "name": "KKIRI the plug",
            "version": "1.0.0",
            "billing_enabled": billing_enabled,
        },
        "notice": {
            "date": "2026-12-10",
            "tag": "UPDATE",
            "title": "12월 K-POP · 글로벌 차트 기준 DB 업데이트 완료",
            "summary": "스튜디오 5종 분석부터 릴리즈/발매 유통 컴파일까지 단일 워크스페이스에서 무료로 이용할 수 있습니다.",
        },
        "chart_updated_at": "2026-12-01",
        "genres": _DEFAULT_CHART_BENCHMARKS,
    }


@hub_router.get("/daily-quiz")
def get_daily_quiz() -> dict[str, Any]:
    """Return today's 3 Zero-API chart/audio warmup questions (answers omitted)."""
    date_key = kst_today_str()
    questions = _pick_daily_questions(date_key)
    return {
        "kst_date": date_key,
        "pass_threshold": 2,
        "questions": [
            {
                "id": q["id"],
                "category": q["category"],
                "prompt": q["prompt"],
                "options": q["options"],
            }
            for q in questions
        ],
    }


@hub_router.post("/daily-quiz/submit")
def submit_daily_quiz(req: QuizSubmitRequest, request: Request) -> dict[str, Any]:
    """Grade today's 3-minute Zero-API quiz with rate-limit protection."""
    client_ip = request.client.host if request.client else "unknown"
    allowed, retry_after = HUB_RATE_LIMITER.check(f"quiz:{client_ip}")
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요.",
        )

    date_key = kst_today_str()
    by_id = {q["id"]: q for q in _QUIZ_BANK}
    correct_count = 0
    results: list[dict[str, Any]] = []

    for ans in req.answers:
        q = by_id.get(ans.question_id)
        if not q:
            continue
        is_correct = ans.selected_index == q["correct_index"]
        if is_correct:
            correct_count += 1
        results.append(
            {
                "question_id": q["id"],
                "is_correct": is_correct,
                "correct_index": q["correct_index"],
                "explanation": q["explanation"],
            }
        )

    total = len(results)
    passed = total > 0 and correct_count >= min(2, total)
    return {
        "kst_date": date_key,
        "correct_count": correct_count,
        "total": total,
        "passed": passed,
        "results": results,
    }


@hub_router.get("/defense-status")
def get_defense_status() -> dict[str, Any]:
    """Expose 7-layer API cost & defense status for transparent hub monitoring."""
    return {
        "circuit_breaker": HUB_CIRCUIT_BREAKER.status(),
        "tiers": [
            {"tier": "Tier 0", "cost": "0원", "policy": "무제한 개방 (릴리즈 로컬 검수 · 라임 · 차트 · 커버 후가공)"},
            {"tier": "Tier 1", "cost": "CPU/RAM", "policy": "일일 패스 & 동시성 큐 보호 (1곡 분석 · 마스터링)"},
            {"tier": "Tier 2", "cost": "Gemini API", "policy": "JWT + Turnstile + 조개 차감 + 일일 서킷 브레이커"},
        ],
    }
