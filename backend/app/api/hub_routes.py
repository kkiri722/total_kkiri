from __future__ import annotations

import asyncio
import base64
import datetime
import html
import io
import json
import os
import random
import re
import threading
import time
from typing import Any

import httpx
from fastapi import APIRouter, Form, HTTPException, Request
from pydantic import BaseModel, Field

from app.config import get_settings
from app.core.hub_economy import (
    COVER_SHELL_COST,
    EconomyError,
    FeatureKey,
    HUB_ECONOMY,
    MAX_MISSION_SHELLS,
    is_admin_email,
)
from app.core.studio_room import STUDIO_ROOMS
from app.data.quiz_bank import QUIZ_BANK
from app.core.security import (
    HUB_CIRCUIT_BREAKER,
    HUB_INFLIGHT_LOCK,
    HUB_RATE_LIMITER,
    LLM_RATE_LIMITER,
    extract_bearer_token,
    get_client_ip,
    get_supabase_config,
    kst_today_str,
    verify_supabase_access_token,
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

_QUIZ_BANK: list[dict[str, Any]] = QUIZ_BANK


def _pick_daily_questions(date_key: str) -> list[dict[str, Any]]:
    try:
        target_date = datetime.date.fromisoformat(date_key)
    except ValueError:
        target_date = datetime.date(2026, 1, 1)

    day_num = (target_date - datetime.date(2026, 1, 1)).days
    per_day = 3
    slots_per_cycle = max(1, len(_QUIZ_BANK) // per_day)
    cycle = day_num // slots_per_cycle
    slot = day_num % slots_per_cycle

    indices = list(range(len(_QUIZ_BANK)))
    random.Random(f"kkiri-quiz-cycle-{cycle}").shuffle(indices)
    start = slot * per_day
    return [_QUIZ_BANK[idx] for idx in indices[start : start + per_day]]


class QuizAnswerItem(BaseModel):
    question_id: str
    selected_index: int = Field(ge=0, le=10)


class QuizSubmitRequest(BaseModel):
    answers: list[QuizAnswerItem] = Field(min_length=1, max_length=5)


class QuizLifelineRequest(BaseModel):
    question_id: str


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
                "hint": q.get("hint", ""),
            }
            for q in questions
        ],
    }


_VERIFIED_QUIZ_LOCK = threading.Lock()
_VERIFIED_QUIZ_PASSES: dict[tuple[str, str], float] = {}


def _record_verified_quiz_pass(key: str, date_key: str) -> None:
    if not key:
        return
    with _VERIFIED_QUIZ_LOCK:
        if len(_VERIFIED_QUIZ_PASSES) > 5000:
            for k in [k for k in _VERIFIED_QUIZ_PASSES if k[1] != date_key]:
                _VERIFIED_QUIZ_PASSES.pop(k, None)
        _VERIFIED_QUIZ_PASSES[(key, date_key)] = time.time()


def _has_verified_quiz_pass(user_id: str, client_ip: str, date_key: str) -> bool:
    with _VERIFIED_QUIZ_LOCK:
        return (user_id, date_key) in _VERIFIED_QUIZ_PASSES or (
            bool(client_ip) and (client_ip, date_key) in _VERIFIED_QUIZ_PASSES
        )


@hub_router.post("/daily-quiz/submit")
async def submit_daily_quiz(req: QuizSubmitRequest, request: Request) -> dict[str, Any]:
    """Grade today's 3-minute Zero-API quiz with rate-limit protection."""
    client_ip = get_client_ip(request)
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
    if passed:
        _record_verified_quiz_pass(client_ip, date_key)
        auth_header = (request.headers.get("authorization") or "").strip()
        if auth_header.lower().startswith("bearer "):
            bearer = auth_header[7:].strip()
            if bearer:
                try:
                    u = await verify_supabase_access_token(bearer)
                    if u and u.get("id"):
                        _record_verified_quiz_pass(str(u["id"]), date_key)
                except Exception:
                    pass
    return {
        "kst_date": date_key,
        "correct_count": correct_count,
        "total": total,
        "passed": passed,
        "results": results,
    }


@hub_router.post("/daily-quiz/lifeline")
def daily_quiz_lifeline(req: QuizLifelineRequest, request: Request) -> dict[str, Any]:
    """Deterministically eliminate one wrong option for today's quiz question."""
    client_ip = get_client_ip(request)
    allowed, retry_after = HUB_RATE_LIMITER.check(f"quiz:{client_ip}")
    if not allowed:
        raise HTTPException(
            status_code=429,
            detail=f"요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요.",
        )

    date_key = kst_today_str()
    by_id = {q["id"]: q for q in _QUIZ_BANK}
    q = by_id.get(req.question_id)
    if not q:
        raise HTTPException(status_code=404, detail="퀴즈 문항을 찾을 수 없습니다.")

    wrong_indices = [i for i in range(len(q["options"])) if i != q["correct_index"]]
    if not wrong_indices:
        raise HTTPException(status_code=400, detail="제거할 오답 선택지가 없습니다.")

    eliminated_index = random.Random(f"kkiri-lifeline-{date_key}-{q['id']}").choice(wrong_indices)
    return {
        "question_id": q["id"],
        "eliminated_index": eliminated_index,
    }


@hub_router.get("/defense-status")
def get_defense_status() -> dict[str, Any]:
    """Expose 7-layer API cost & defense status for transparent hub monitoring."""
    return {
        "circuit_breaker": HUB_CIRCUIT_BREAKER.status(),
        "tiers": [
            {"tier": "Tier 0", "cost": "0원", "policy": "무제한 개방 (릴리즈 로컬 검수 · 라임 · 차트 · 커버 후가공)"},
            {"tier": "Tier 1", "cost": "CPU/RAM", "policy": "일일 패스 & 동시성 큐 보호 (1곡 분석 · 마스터링)"},
            {"tier": "Tier 2", "cost": "Gemini API", "policy": "JWT + Turnstile + 미션 조개 차감 + 일일 서킷 브레이커"},
        ],
    }


async def _require_hub_user(request: Request) -> dict[str, Any]:
    token = extract_bearer_token(request)
    user = await verify_supabase_access_token(token)
    if not user or not user.get("id"):
        raise HTTPException(status_code=401, detail="로그인이 필요합니다.")
    return user


class ConsumePassRequest(BaseModel):
    feature: FeatureKey
    track_count: int | None = Field(default=None, ge=1, le=20)


class RefundPassRequest(BaseModel):
    feature: FeatureKey
    shells_spent: int = Field(default=0, ge=0, le=MAX_MISSION_SHELLS)


@hub_router.get("/economy")
async def get_hub_economy(request: Request) -> dict[str, Any]:
    """Return KST daily pass quotas, mission shell balance (cap 20), and daily missions."""
    user = await _require_hub_user(request)
    return await asyncio.to_thread(
        HUB_ECONOMY.get_status,
        str(user["id"]),
        is_admin=is_admin_email(user.get("email")),
    )


@hub_router.post("/missions/{mission_key}/complete")
async def complete_hub_mission(mission_key: str, request: Request) -> dict[str, Any]:
    """Idempotently claim a daily mission reward (and 3d/7d streak bonuses for attendance)."""
    user = await _require_hub_user(request)
    admin_user = is_admin_email(user.get("email"))
    if not admin_user:
        allowed, retry_after = HUB_RATE_LIMITER.check(f"mission:{user['id']}")
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail=f"미션 요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요.",
            )
        if mission_key == "daily_quiz" and not HUB_ECONOMY._explicit_db_path:
            if not _has_verified_quiz_pass(
                str(user["id"]), get_client_ip(request), kst_today_str()
            ):
                raise HTTPException(
                    status_code=400,
                    detail="오늘의 퀴즈를 먼저 통과(2/3 이상 정답)해 주세요.",
                )
    try:
        return await asyncio.to_thread(
            HUB_ECONOMY.complete_mission,
            str(user["id"]),
            mission_key,
            is_admin=admin_user,
        )
    except EconomyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@hub_router.post("/passes/consume")
async def consume_hub_pass(req: ConsumePassRequest, request: Request) -> dict[str, Any]:
    """Consume a daily free pass or mission shells atomically for hub Studio features."""
    user = await _require_hub_user(request)
    try:
        return await asyncio.to_thread(
            HUB_ECONOMY.consume_feature,
            str(user["id"]),
            req.feature,
            is_admin=is_admin_email(user.get("email")),
            track_count=req.track_count,
        )
    except EconomyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@hub_router.post("/passes/refund")
async def refund_hub_pass(req: RefundPassRequest, request: Request) -> dict[str, Any]:
    """Roll back a consumed daily pass/shell deduction when an upstream call fails."""
    user = await _require_hub_user(request)
    try:
        return await asyncio.to_thread(
            HUB_ECONOMY.refund_feature,
            str(user["id"]),
            req.feature,
            req.shells_spent,
            is_admin=is_admin_email(user.get("email")),
            require_receipt=True,
        )
    except EconomyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


_COVER_ART_STYLES: dict[str, str] = {
    "auto": (
        "chart-native flagship editorial album artwork crafted in the single most authentic visual medium "
        "(35mm film photography, tactile studio still-life, sculptural 3D art, or painterly cinema illustration) "
        "that best elevates the track's genre, sonic mood, signature chart palette, and scene motif"
    ),
    "y2k_chrome": (
        "sculptural liquid-metal 3D chrome and frosted translucent glass object study, "
        "high-fashion studio macro lighting, iridescent holographic caustic reflections, "
        "tactile metallic surfaces, vibrant editorial color grading"
    ),
    "analog_film": (
        "authentic Kodak Portra 400 35mm medium-format film photograph, Leica 50mm f/1.4 shallow depth of field, "
        "organic silver-halide film grain, gentle warm halation around highlights, candid lived-in atmosphere, "
        "natural editorial color palette"
    ),
    "emotional_anime": (
        "theatrical hand-painted anime cinema still, luminous twilight sky, painterly brush textures, "
        "delicate rim lighting and atmospheric volumetric dust, rich emotional color depth, fine illustration detail"
    ),
    "minimal_typo": (
        "high-concept Swiss gallery fine-art sleeve photography, single sculpted focal object isolated against "
        "expansive tactile paper or matte stone negative space, crisp directional museum lighting, bold silhouette"
    ),
    "dark_cyberpunk": (
        "anamorphic widescreen moody neon cinema still, rain-slicked asphalt reflections, volumetric fog, "
        "deep crushed shadows contrasting electric cyan and magenta rim light, authentic filmic grain"
    ),
}

_COVER_GENRE_MOODS: dict[str, str] = {
    "k-pop": "polished contemporary K-chart visual direction, bold editorial framing, clean focal hierarchy, refined color harmony",
    "pop": "vivid color blocking, clean centered composition, modern pop album sleeve",
    "hip-hop": "high contrast, gritty street texture, bold architectural off-center composition",
    "r-n-b": "moody warm ambient light, soft shadows, tactile nocturnal still-life framing",
    "indie-pop": "dreamy soft focus, muted pastels, handmade tactile artwork texture",
    "edm": "electric neon beams, kinetic light trails, dark void with glowing sculptural center",
    "rock": "raw analog grain, dramatic directional lighting, strong diagonal composition",
    "jazz": "smoky intimate lounge mood, warm brass and amber tungsten lighting, classic Blue Note editorial grain and sculptural shadow play",
    "acoustic": "warm natural window light, wood and organic fabric textures, calm minimal still life",
    "singer-songwriter": "quiet intimate interior scene, soft daylight, poetic film-like stillness",
}

_COVER_ARTIST_BLOCKLIST = (
    "bts", "blackpink", "newjeans", "aespa", "ive", "twice", "iu", "taylor swift", "drake", "beyonce",
    "방탄소년단", "블랙핑크", "뉴진스", "에스파", "아이브", "트와이스", "아이유", "지드래곤",
)

_PERSON_REQUEST_RE = re.compile(
    r"(인물|사람|소녀|소년|여성|남성|여자|남자|아이돌|얼굴|실루엣|캐릭터|가수|밴드|모델|커플|"
    r"\b(?:person|people|human|girl|boy|woman|man|portrait|face|silhouette|character|idol|singer|band|model|couple)\b)",
    re.I,
)


_HUB_AUTO_VISUAL_DIRECTIONS: tuple[str, ...] = (
    "candid 35mm medium-format urban or architectural photography with lived-in atmosphere and natural directional shadows",
    "intimate tactile analog still-life staged on matte stone, raw linen, ceramic, or weathered wood in soft side lighting",
    "poetic twilight, coastal, rooftop, or rain-misted window-view landscape photography with restrained atmospheric depth",
    "Swiss gallery minimalist fine-art composition featuring a matte paper, ceramic, or textile focal study with generous negative space",
    "painterly gouache, oil pastel, or editorial printmaking illustration with visible paper tooth and expressive brushwork",
    "moody nocturnal cinema still with practical tungsten, sodium-vapor, or diffused window light and authentic film grain",
    "tactile sculptural or folded-textile gallery object study photographed with crisp shadow geometry and muted matte surfaces",
)

_COVER_UNSAFE_WORDS: dict[str, str] = {
    "nude": "silhouette", "naked": "silhouette", "sex": "romance", "sexy": "elegant", "porn": "art",
    "blood": "red light", "gore": "dark mood", "kill": "fade", "gun": "object", "weapon": "object",
    "suicide": "melancholy", "drug": "haze", "violence": "tension", "corpse": "shadow",
    "누드": "실루엣", "나체": "실루엣", "섹시": "우아한", "야한": "우아한", "살인": "긴장감",
    "마약": "안개", "자살": "우수", "시체": "그림자", "폭력": "긴장감",
}

_HUB_ANTI_CLICHE_RULE = (
    "NEVER default to overused clichés like a centered transparent glass vase, swirling water splashes, "
    "floating chrome/metal ribbons, or diagonal pink-and-cyan neon light streaks unless explicitly requested by the user scene."
)

_COVER_PROMPT_STRENGTHS = {"artistic", "balanced", "strict"}

_COVER_COMPOSITIONS: dict[str, str] = {
    "auto": "",
    "center_object": "Centered iconic hero centerpiece with strong symmetrical balance and clear focal silhouette at thumbnail size",
    "wide_scene": "Expansive wide atmospheric environment shot with deep spatial perspective, mood lighting, and cinematic storytelling",
    "macro_detail": "Intimate macro close-up focusing on tactile surface textures, light refractions, shallow depth of field, and dramatic shadows",
    "minimal_space": "Minimalist gallery composition with a restrained small subject surrounded by generous calm negative space and crisp directional light",
}

_HUB_ART_GUARD_TAIL = (
    "Full-bleed 1:1 square commercial sleeve, no borders, no frames, no split panels, no collage, no plastic CGI look. "
    "STRICT: Absolutely NO text, NO letters, NO words, NO numbers, NO logos, NO watermark anywhere in the image."
)


def _sanitize_hub_cover_text(text: str, max_len: int = 360) -> str:
    clean = (text or "").strip()
    if max_len > 0:
        clean = clean[:max_len]
    for name in _COVER_ARTIST_BLOCKLIST:
        pat = (r"\b" + re.escape(name) + r"\b") if name.isascii() else re.escape(name)
        clean = re.sub(pat, "contemporary music motif", clean, flags=re.IGNORECASE)
    for bad, good in _COVER_UNSAFE_WORDS.items():
        if re.fullmatch(r"[A-Za-z ]+", bad):
            clean = re.sub(r"\b" + re.escape(bad) + r"\b", good, clean, flags=re.IGNORECASE)
        else:
            clean = clean.replace(bad, good)
    clean = re.sub(r"[#]", " ", clean)
    return re.sub(r"\s+", " ", clean).strip()


def _describe_cover_audio_dna(valence: float, energy: float, acousticness: float, tempo: float) -> str:
    mood = (
        "radiant uplifting golden warmth"
        if valence >= 0.65
        else "twilight bittersweet urban poise"
        if valence >= 0.4
        else "deep introspective nocturnal melancholy"
    )
    motion = (
        "energetic rhythmic tension, crisp directional contrast, and vibrant visual momentum"
        if (energy >= 0.7 or tempo >= 126)
        else "poised editorial stillness with subtle atmospheric drift"
        if energy < 0.45
        else "balanced studio depth and crisp focus"
    )
    material = (
        "tactile organic paper, weathered wood and soft natural daylight"
        if acousticness >= 0.55
        else "crisp contemporary surfaces, nuanced matte-and-satin textures, and controlled editorial lighting"
        if acousticness < 0.25
        else "layered analog grain with refined studio highlights"
    )
    return f"{mood}; {motion}; {material}"


_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _parse_signature_colors(raw: str) -> list[str]:
    colors: list[str] = []
    for part in str(raw or "").split(","):
        c = part.strip().upper()
        if _HEX_COLOR_RE.fullmatch(c) and c not in colors:
            colors.append(c)
            if len(colors) >= 3:
                break
    return colors


def _build_hub_ai_xmp_bytes(tool_name: str = "KKIRI AI Album Cover Studio") -> bytes:
    """IPTC DigitalSourceType(trainedAlgorithmicMedia) XMP packet for AI disclosure."""
    xmp_str = (
        '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>'
        '<x:xmpmeta xmlns:x="adobe:ns:meta/">'
        '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">'
        '<rdf:Description rdf:about="" '
        'xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" '
        'xmlns:xmp="http://ns.adobe.com/xap/1.0/" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/">'
        '<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>'
        f'<xmp:CreatorTool>{html.escape(tool_name)}</xmp:CreatorTool>'
        '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">Generated with Generative AI (KKIRI AI)</rdf:li></rdf:Alt></dc:description>'
        '</rdf:Description>'
        '</rdf:RDF>'
        '</x:xmpmeta>'
        '<?xpacket end="w"?>'
    )
    return xmp_str.encode("utf-8")


def _encode_compact_hub_image_uri(raw: bytes, fallback_mime: str = "image/png") -> tuple[str, bool]:
    """Compress generated cover to quality-94 JPEG with IPTC trainedAlgorithmicMedia XMP metadata."""
    try:
        from PIL import Image

        xmp_bytes = _build_hub_ai_xmp_bytes()
        with Image.open(io.BytesIO(raw)) as img:
            if img.mode != "RGB":
                img = img.convert("RGB")
            buf = io.BytesIO()
            xmp_embedded = False
            try:
                img.save(buf, format="JPEG", quality=94, subsampling=0, optimize=True, xmp=xmp_bytes)
                xmp_embedded = True
            except TypeError:
                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=94, subsampling=0, optimize=True)
            return "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode("ascii"), xmp_embedded
    except Exception:
        return f"data:{fallback_mime};base64," + base64.b64encode(raw).decode("ascii"), False


def _build_hub_cover_prompt(
    *,
    genre: str,
    album_title: str,
    artist_name: str,
    art_style: str,
    user_prompt: str,
    market: str,
    include_typography: bool,
    valence: float = 0.68,
    energy: float = 0.78,
    acousticness: float = 0.15,
    tempo: float = 122.0,
    signature_colors: list[str] | None = None,
    prompt_strength: str = "artistic",
    composition: str = "auto",
) -> str:
    norm_genre = (genre or "pop").strip().lower()
    norm_style = (art_style or "auto").strip().lower()
    if norm_style not in _COVER_ART_STYLES:
        norm_style = "auto"
    norm_strength = (prompt_strength if isinstance(prompt_strength, str) else "artistic").strip().lower()
    if norm_strength not in _COVER_PROMPT_STRENGTHS:
        norm_strength = "artistic"
    norm_comp = (composition if isinstance(composition, str) else "auto").strip().lower()
    if norm_comp not in _COVER_COMPOSITIONS:
        norm_comp = "auto"
    comp_desc = _COVER_COMPOSITIONS[norm_comp]
    style_desc = _COVER_ART_STYLES[norm_style]
    genre_mood = _COVER_GENRE_MOODS.get(norm_genre, _COVER_GENRE_MOODS["pop"])
    audio_mood = _describe_cover_audio_dna(valence, energy, acousticness, tempo)
    market_norm = (market or "KR").strip().upper()
    market_desc = (
        "Korean streaming charts (Melon/Genie/FLO) high-impact thumbnail readability"
        if market_norm == "KR"
        else "Global Billboard/Spotify/Apple Music editorial sleeve aesthetic"
    )

    clean_user = (user_prompt or "").strip()[:360]
    for name in _COVER_ARTIST_BLOCKLIST:
        pat = (r"\b" + re.escape(name) + r"\b") if name.isascii() else re.escape(name)
        clean_user = re.sub(pat, "contemporary music motif", clean_user, flags=re.IGNORECASE)

    if _PERSON_REQUEST_RE.search(clean_user):
        subject_rule = "Honor the requested human/character figure naturally as the artistic subject."
    else:
        subject_rule = (
            "Subject rule: Focus strictly on symbolic objects, sculptural still-life, architectural spaces, "
            "or atmospheric scenery — NO people, NO human faces, NO idol portraits."
        )

    if clean_user:
        if norm_strength == "artistic":
            primary_scene_block = (
                f"ARTISTIC USER MOTIF INSPIRATION (reimagine as atmospheric album-cover art — NEVER a plain isolated product shot): {clean_user}\n"
                "Embed this motif poetically within a rich genre-matched environment, dramatic lighting, reflections, and editorial music sleeve mood.\n"
            )
        elif norm_strength == "balanced":
            primary_scene_block = (
                f"PRIMARY USER SUBJECT & SCENE (feature clearly inside a cinematic album-cover world): {clean_user}\n"
                "Keep the requested subject unmistakable while enriching it with moody music-cover lighting, background storytelling, and cohesive art direction.\n"
            )
        else:
            primary_scene_block = (
                f"PRIMARY USER SUBJECT & SCENE (MUST FOLLOW FAITHFULLY — highest priority): {clean_user}\n"
                "Interpret any Korean description faithfully and depict EVERY requested object, environment, and lighting detail as the unmistakable hero centerpiece.\n"
            )
    else:
        primary_scene_block = (
            "Primary subject: a singular iconic symbolic object and atmospheric environment matching the sonic mood.\n"
        )

    comp_line = f"Composition Framing ({norm_comp}): {comp_desc}.\n" if comp_desc else ""

    if norm_style == "auto":
        direction_anchor = random.choice(_HUB_AUTO_VISUAL_DIRECTIONS)
        style_block = (
            f"Visual direction mode (auto): Anchor in '{direction_anchor}' "
            "(adapt freely if the user scene calls for another medium), matched to the genre, sonic mood, and signature palette."
        )
    else:
        style_block = f"Visual style ({norm_style}): {style_desc}."

    sig_list = [c for c in (signature_colors or []) if _HEX_COLOR_RE.fullmatch(str(c or "").strip())]
    palette_line = (
        f"Signature chart color palette (16,004-track DB): {', '.join(sig_list[:3])} — harmonize lighting, atmosphere, and color grading around these signature hues.\n"
        if sig_list
        else ""
    )

    breathing_rule = (
        "Reserve clean, uncluttered negative space along the lower or upper edge for external overlay typography."
        if include_typography
        else "Fill the 1:1 square frame cleanly edge-to-edge."
    )
    title_hint = (album_title or "").strip()[:40]
    artist_hint = (artist_name or "").strip()[:30]
    theme_hint = ""
    if title_hint or artist_hint:
        theme_hint = f"Subtle poetic theme inspiration (do NOT draw as text): {title_hint or '-'} / {artist_hint or '-'}.\n"

    return (
        f"Design a cohesive 1:1 square music album cover artwork.\n"
        f"{primary_scene_block}"
        f"{comp_line}"
        f"{style_block}\n"
        f"Genre & market: {norm_genre} ({genre_mood}; {market_desc}).\n"
        f"{palette_line}"
        f"Sonic visual mood: {audio_mood}.\n"
        f"{theme_hint}"
        f"{subject_rule}\n"
        f"{_HUB_ANTI_CLICHE_RULE}\n"
        f"{breathing_rule}\n"
        f"{_HUB_ART_GUARD_TAIL}"
    )


def _direct_hub_cover_prompt_with_gemini(
    api_key: str,
    *,
    genre: str,
    valence: float,
    energy: float,
    acousticness: float,
    tempo: float,
    user_prompt: str,
    art_style: str,
    album_title: str,
    artist_name: str,
    include_typography: bool,
    market: str,
    signature_colors: list[str] | None = None,
    prompt_strength: str = "artistic",
    composition: str = "auto",
) -> str | None:
    """Call Gemini text art director (gemini-helium MINIMAL) with Claude Haiku 5.5 fallback."""
    settings = get_settings()
    anthropic_key = (
        getattr(settings, "anthropic_api_key", "") or os.getenv("ANTHROPIC_API_KEY", "")
    ).strip()
    if not api_key and not anthropic_key:
        return None

    env_model = (os.getenv("GEMINI_ART_DIRECTOR_MODEL") or "").strip()
    models: list[str] = []
    for m in (env_model, "gemini-helium", "gemini-3.5-flash-lite"):
        if m and m not in models:
            models.append(m)
            if len(models) >= 2:
                break

    norm_style = (art_style or "auto").strip().lower()
    if norm_style not in _COVER_ART_STYLES:
        norm_style = "auto"
    norm_strength = (prompt_strength if isinstance(prompt_strength, str) else "artistic").strip().lower()
    if norm_strength not in _COVER_PROMPT_STRENGTHS:
        norm_strength = "artistic"
    norm_comp = (composition if isinstance(composition, str) else "auto").strip().lower()
    if norm_comp not in _COVER_COMPOSITIONS:
        norm_comp = "auto"
    comp_desc = _COVER_COMPOSITIONS[norm_comp]
    safe_user_raw = _sanitize_hub_cover_text(user_prompt, max_len=360)
    safe_title_raw = _sanitize_hub_cover_text(album_title, max_len=40)
    safe_artist_raw = _sanitize_hub_cover_text(artist_name, max_len=30)
    style_desc = _COVER_ART_STYLES[norm_style]
    audio_mood = _describe_cover_audio_dna(valence, energy, acousticness, tempo)
    sig_list = [c for c in (signature_colors or []) if _HEX_COLOR_RE.fullmatch(str(c or "").strip())]
    palette_hint = ", ".join(sig_list[:3]) if sig_list else "balanced contemporary editorial palette"
    market_norm = (market or "KR").strip().upper()
    market_desc = (
        "Korean streaming charts (Melon/Genie/FLO) high-impact thumbnail readability"
        if market_norm == "KR"
        else "Global Billboard/Spotify/Apple Music editorial sleeve aesthetic"
    )
    breathing_rule = (
        "Reserve clean, uncluttered negative space along the lower or upper edge so external typography overlays legibly."
        if include_typography
        else "Balance composition across the full square frame with no margin gaps."
    )
    portrait_rule = (
        "Honor the requested person/character naturally as the artistic subject."
        if _PERSON_REQUEST_RE.search(safe_user_raw)
        else "Focus strictly on symbolic objects, sculptural still-life, architecture, or atmospheric scenery — NO human faces, NO people, NO idol portraits."
    )
    if norm_style == "auto":
        direction_anchor = random.choice(_HUB_AUTO_VISUAL_DIRECTIONS)
        style_req_rule = (
            "3) Honor the User Scene Motif (highest priority) and pick ONE cohesive, commercial-grade visual medium that fits the genre & chart market naturally."
        )
        style_brief_line = (
            f"- Art Direction Mode (auto): Anchor the visual approach in '{direction_anchor}' "
            "(adapt or yield freely if User Scene Motif calls for a different medium), harmonized with the Market, Genre, Sonic Visual Mood, and Signature Color Palette."
        )
    else:
        style_req_rule = "3) Honor BOTH the User Scene Motif (highest priority) AND the chosen Art Style."
        style_brief_line = f"- Art Style ({norm_style}): {style_desc}"

    if norm_strength == "artistic":
        fidelity_rule = (
            "1) Treat User Scene Motif as an artistic inspiration/symbolic motif — NEVER render a plain isolated product photo or bare literal object alone on a flat background "
            "(e.g., if the user writes a single noun like 'cup', weave it poetically into a rich music album cover atmosphere with lighting, environment, reflections, shadows, and genre-matched cinematic art direction)."
        )
        fidelity_brief_line = (
            "- Prompt Fidelity Mode: artistic (reimagine user motif into atmospheric album jacket art, never plain isolated still-life/product shot)"
        )
    elif norm_strength == "balanced":
        fidelity_rule = (
            "1) Feature User Scene Motif clearly as the main subject, enriched with cinematic album-jacket lighting, cohesive background atmosphere, "
            "and music-cover art direction so it feels like a real commercial album cover rather than a raw stock photo."
        )
        fidelity_brief_line = (
            "- Prompt Fidelity Mode: balanced (keep user subject clear while adding cinematic album-cover atmosphere and lighting)"
        )
    else:
        fidelity_rule = (
            "1) Translate and faithfully place EVERY object, environment, and lighting detail from User Scene Motif as the #1 hero centerpiece "
            "with minimal artistic deviation while maintaining 1:1 album cover polish."
        )
        fidelity_brief_line = (
            "- Prompt Fidelity Mode: strict (follow user scene details faithfully with minimal deviation)"
        )

    comp_brief_line = (
        f"- Composition Framing ({norm_comp}): {comp_desc}"
        if comp_desc
        else "- Composition Framing: auto (choose the strongest commercial 1:1 album-jacket framing)"
    )

    director_instruction = (
        "You are an elite commercial music album cover art director. Return ONLY a strict JSON object with a single key \"A\".\n"
        "The value must be a single vivid, concrete English image generation prompt (65 to 100 words) specifying: "
        "exact physical subject/scene, camera lens/medium, lighting setup, color palette, surface texture, and spatial composition "
        "for a flagship hero shot with unmistakable focal readability even at tiny streaming thumbnail size.\n"
        "Requirements:\n"
        f"{fidelity_rule}\n"
        "2) Use the song title/artist ONLY for subtle poetic thematic atmosphere—NEVER instruct the image generator to draw, spell, or render ANY text, letters, numbers, or logos.\n"
        f"{style_req_rule}\n"
        "4) Avoid generic music buzzwords like BPM numbers, abstract adjectives, split collages, borders, or plastic CGI clichés.\n"
        f"5) {_HUB_ANTI_CLICHE_RULE}\n"
        f"6) {portrait_rule}\n"
        f"7) {breathing_rule}\n\n"
        f"Brief:\n"
        f"- Market: {market_desc}\n"
        f"- Genre: {genre}\n"
        f"{style_brief_line}\n"
        f"{comp_brief_line}\n"
        f"{fidelity_brief_line}\n"
        f"- Sonic Visual Mood: {audio_mood}\n"
        f"- Signature Color Palette: {palette_hint}\n"
        f"- User Scene Motif: {safe_user_raw or '(none provided — invent an iconic subject matching the genre and mood)'}\n"
        f"- Song Title (mood inspiration only, NO text in image): {safe_title_raw or '(untitled)'}\n"
        f"- Artist (mood inspiration only, NO text in image): {safe_artist_raw or '(independent)'}"
    )

    if api_key:
        headers = {"x-goog-api-key": api_key}
        with httpx.Client(timeout=10.0) as client:
            for model_name in models:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model_name}:generateContent"
                gen_config: dict[str, Any] = {
                    "temperature": 0.9,
                    "responseMimeType": "application/json",
                }
                if model_name.startswith(("gemini-helium", "gemini-3.5-")):
                    gen_config["maxOutputTokens"] = 1024
                    gen_config["thinkingConfig"] = {"thinkingLevel": "MINIMAL"}
                elif model_name.startswith("gemini-4-"):
                    gen_config["maxOutputTokens"] = 2048
                    gen_config["thinkingConfig"] = {"thinkingLevel": "LOW"}
                else:
                    gen_config["maxOutputTokens"] = 512
                    gen_config["thinkingConfig"] = {"thinkingBudget": 0}
                payload: dict[str, Any] = {
                    "contents": [{"parts": [{"text": director_instruction}]}],
                    "generationConfig": gen_config,
                }
                try:
                    resp = client.post(url, headers=headers, json=payload)
                    if resp.status_code == 400 and "thinking" in resp.text.lower():
                        payload["generationConfig"].pop("thinkingConfig", None)
                        resp = client.post(url, headers=headers, json=payload)
                    resp.raise_for_status()
                    parts = resp.json().get("candidates", [{}])[0].get("content", {}).get("parts", [])
                    raw_text = "".join(
                        p.get("text", "") for p in parts if isinstance(p, dict) and not p.get("thought")
                    ).strip()
                    if raw_text.startswith("```"):
                        raw_text = raw_text.strip("`").lstrip("json").strip()
                    parsed = json.loads(raw_text)
                    if not isinstance(parsed, dict):
                        continue
                    val = parsed.get("A")
                    if not isinstance(val, str) or len(val.strip()) < 30:
                        continue
                    cleaned = _sanitize_hub_cover_text(val, max_len=1200)
                    typo_hint = "Clean uncluttered framing edge for overlay typography. " if include_typography else ""
                    return f"{cleaned} {typo_hint}{_HUB_ART_GUARD_TAIL}".strip()
                except Exception:  # noqa: BLE001
                    continue

    if anthropic_key:
        try:
            from app.parser.llm_adapter import call_anthropic_json_sync

            raw_text, _ = call_anthropic_json_sync(
                anthropic_key,
                system_prompt='Return ONLY a strict JSON object with a single key "A". No markdown.',
                user_prompt=director_instruction,
                model=getattr(settings, "anthropic_model", "") or "",
                max_tokens=512,
                timeout_sec=10.0,
            )
            parsed = json.loads(raw_text)
            if isinstance(parsed, dict):
                val = parsed.get("A")
                if isinstance(val, str) and len(val.strip()) >= 30:
                    cleaned = _sanitize_hub_cover_text(val, max_len=1200)
                    typo_hint = "Clean uncluttered framing edge for overlay typography. " if include_typography else ""
                    return f"{cleaned} {typo_hint}{_HUB_ART_GUARD_TAIL}".strip()
        except Exception:  # noqa: BLE001
            pass
    return None


def _call_gemini_single_cover(
    *,
    genre: str,
    album_title: str,
    artist_name: str,
    art_style: str,
    user_prompt: str,
    market: str,
    include_typography: bool,
    valence: float = 0.68,
    energy: float = 0.78,
    acousticness: float = 0.15,
    tempo: float = 122.0,
    signature_colors: list[str] | None = None,
    prompt_strength: str = "artistic",
    composition: str = "auto",
) -> tuple[str, str]:
    """Generate 1 album cover image via Gemini Image model (fallback: OpenAI gpt-image-1); returns (data_uri, model_used)."""
    settings = get_settings()
    api_key = settings.gemini_api_key or os.getenv("GEMINI_API_KEY", "").strip()
    openai_key = (
        getattr(settings, "openai_api_key", "") or os.getenv("OPENAI_API_KEY", "")
    ).strip()
    if not api_key and not openai_key:
        raise RuntimeError("GEMINI_API_KEY가 설정되지 않았습니다.")

    configured = os.getenv("GEMINI_IMAGE_MODEL", "").strip() or "gemini-nano-banana-3"
    models: list[str] = []
    for m in [
        configured,
        "gemini-nano-banana-3",
        "gemini-nano-banana-2.1",
        "gemini-3.1-flash-image",
        "gemini-3.1-flash-lite-image",
    ]:
        if m and m not in models:
            models.append(m)

    directed_prompt = None
    has_director_key = bool(
        api_key
        or (getattr(settings, "anthropic_api_key", "") or os.getenv("ANTHROPIC_API_KEY", "")).strip()
    )
    if has_director_key:
        directed_prompt = _direct_hub_cover_prompt_with_gemini(
            api_key,
            genre=genre,
            valence=valence,
            energy=energy,
            acousticness=acousticness,
            tempo=tempo,
            user_prompt=user_prompt,
            art_style=art_style,
            album_title=album_title,
            artist_name=artist_name,
            include_typography=include_typography,
            market=market,
            signature_colors=signature_colors,
            prompt_strength=prompt_strength,
            composition=composition,
        )

    prompt = directed_prompt or _build_hub_cover_prompt(
        genre=genre,
        album_title=album_title,
        artist_name=artist_name,
        art_style=art_style,
        user_prompt=user_prompt,
        market=market,
        include_typography=include_typography,
        valence=valence,
        energy=energy,
        acousticness=acousticness,
        tempo=tempo,
        signature_colors=signature_colors,
        prompt_strength=prompt_strength,
        composition=composition,
    )

    headers = {"x-goog-api-key": api_key}
    last_err: Exception | None = None
    with httpx.Client(timeout=28.0) as client:
        if api_key:
            gem_t0 = time.monotonic()
            for model in models:
                url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                gen_cfg: dict[str, Any] = {
                    "responseModalities": ["IMAGE"],
                    "imageConfig": {"aspectRatio": "1:1"},
                }
                if model.startswith("gemini-nano-banana-3"):
                    gen_cfg["thinkingConfig"] = {"thinkingLevel": "MINIMAL"}
                body: dict[str, Any] = {
                    "contents": [{"parts": [{"text": prompt}]}],
                    "generationConfig": gen_cfg,
                }
                try:
                    resp = client.post(url, headers=headers, json=body)
                    if resp.status_code == 400:
                        fallback_body = {
                            "contents": [{"parts": [{"text": prompt}]}],
                            "generationConfig": {"responseModalities": ["IMAGE"]},
                        }
                        resp = client.post(url, headers=headers, json=fallback_body)
                    if resp.status_code in (401, 403):
                        resp.raise_for_status()
                    if resp.status_code >= 400 and model != models[-1]:
                        last_err = RuntimeError(f"{model} HTTP {resp.status_code}")
                        if openai_key and (time.monotonic() - gem_t0) >= 35.0:
                            break
                        continue
                    resp.raise_for_status()
                    data = resp.json()
                    parts = data["candidates"][0]["content"]["parts"]
                    for part in parts:
                        inline = part.get("inlineData") or part.get("inline_data")
                        if isinstance(inline, dict) and inline.get("data"):
                            mime = inline.get("mimeType") or inline.get("mime_type") or "image/png"
                            raw_bytes = base64.b64decode(inline["data"])
                            data_uri, _ = _encode_compact_hub_image_uri(raw_bytes, mime)
                            return data_uri, model
                    last_err = RuntimeError("Gemini 이미지 응답이 비어 있습니다.")
                except httpx.HTTPStatusError as exc:
                    last_err = exc
                    if exc.response.status_code in (401, 403):
                        break
                    if openai_key and (time.monotonic() - gem_t0) >= 35.0:
                        break
                except Exception as exc:  # noqa: BLE001
                    last_err = exc
                    if openai_key and (time.monotonic() - gem_t0) >= 35.0:
                        break

        if openai_key:
            openai_img_model = os.getenv("OPENAI_IMAGE_MODEL", "").strip() or "gpt-image-1"
            try:
                resp = client.post(
                    "https://api.openai.com/v1/images/generations",
                    headers={"Authorization": f"Bearer {openai_key}"},
                    json={
                        "model": openai_img_model,
                        "prompt": prompt,
                        "size": "1024x1024",
                        "n": 1,
                    },
                )
                resp.raise_for_status()
                data = resp.json()
                item = (data.get("data") or [{}])[0]
                if item.get("b64_json"):
                    raw_bytes = base64.b64decode(item["b64_json"])
                    data_uri, _ = _encode_compact_hub_image_uri(raw_bytes, "image/png")
                    return data_uri, openai_img_model
                if item.get("url"):
                    img_r = client.get(item["url"], timeout=30.0)
                    img_r.raise_for_status()
                    data_uri, _ = _encode_compact_hub_image_uri(img_r.content, "image/png")
                    return data_uri, openai_img_model
            except Exception as exc:  # noqa: BLE001
                last_err = exc

    raise last_err or RuntimeError("앨범 커버 생성에 실패했습니다.")


@hub_router.post("/generate-cover-single")
async def generate_hub_single_cover(
    request: Request,
    genre: str = Form(default="pop"),
    album_title: str = Form(default=""),
    artist_name: str = Form(default=""),
    user_prompt: str = Form(default=""),
    art_style: str = Form(default="auto"),
    market: str = Form(default="KR"),
    include_typography: str = Form(default="false"),
    valence: float = Form(default=0.68),
    energy: float = Form(default=0.78),
    acousticness: float = Form(default=0.15),
    tempo: float = Form(default=122.0),
    signature_colors: str = Form(default=""),
    prompt_strength: str = Form(default="artistic"),
    composition: str = Form(default="auto"),
) -> dict[str, Any]:
    """Generate 1 AI cover image (capped at 1/day, costs 5 mission shells) under 7-layer defense."""
    user = await _require_hub_user(request)
    uid = str(user["id"])
    admin_user = is_admin_email(user.get("email"))

    if not admin_user and HUB_CIRCUIT_BREAKER.status()["state"] == "halted":
        raise HTTPException(
            status_code=503,
            detail="오늘의 AI 이미지 생성 서버 예산 한도가 마감되어 내일 0시(KST)에 재개됩니다.",
        )

    client_ip = get_client_ip(request)
    if not admin_user:
        allowed, retry_after = LLM_RATE_LIMITER.check(f"cover:{uid}:{client_ip}")
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail=f"이미지 생성 요청이 너무 많습니다. {retry_after}초 후 다시 시도해 주세요.",
            )

    parsed_colors = _parse_signature_colors(signature_colors)

    with HUB_INFLIGHT_LOCK.guard(f"cover:{uid}") as acquired:
        if not acquired:
            raise HTTPException(
                status_code=429,
                detail="이미 앨범 커버 생성이 진행 중입니다. 잠시만 기다려 주세요.",
            )
        try:
            consumed = await asyncio.to_thread(
                HUB_ECONOMY.consume_feature,
                uid,
                "album_cover",
                is_admin=admin_user,
                record_refund_receipt=False,
            )
        except EconomyError as exc:
            raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc

        try:
            data_uri, model_used = await asyncio.to_thread(
                _call_gemini_single_cover,
                genre=genre,
                album_title=album_title,
                artist_name=artist_name,
                art_style=art_style,
                user_prompt=user_prompt,
                market=market,
                include_typography=include_typography.strip().lower() == "true",
                valence=valence,
                energy=energy,
                acousticness=acousticness,
                tempo=tempo,
                signature_colors=parsed_colors,
                prompt_strength=prompt_strength,
                composition=composition,
            )
        except asyncio.CancelledError:
            shells_to_refund = int(consumed.get("shells_spent", 0))
            is_voucher = consumed.get("used_source") == "event_voucher"
            await asyncio.to_thread(
                HUB_ECONOMY.refund_feature,
                uid,
                "album_cover",
                shells_to_refund,
                is_admin=admin_user,
                refund_voucher=is_voucher,
            )
            raise
        except Exception as exc:
            shells_to_refund = int(consumed.get("shells_spent", 0))
            is_voucher = consumed.get("used_source") == "event_voucher"
            await asyncio.to_thread(
                HUB_ECONOMY.refund_feature,
                uid,
                "album_cover",
                shells_to_refund,
                is_admin=admin_user,
                refund_voucher=is_voucher,
            )
            refund_note = (
                "관리자 계정은 차감 없이 처리되었습니다."
                if admin_user
                else "이벤트 무료 이용권이 즉시 복구되었습니다."
                if is_voucher
                else f"미션 조개 {shells_to_refund}개가 즉시 환불되었습니다."
            )
            raise HTTPException(
                status_code=502,
                detail=f"앨범 커버 생성에 실패해 {refund_note} ({exc})",
            ) from exc

        HUB_CIRCUIT_BREAKER.record_spend(0.045)
        economy = consumed["economy"]
        return {
            "status": "success",
            "model": model_used,
            "art_style": art_style,
            "market": "global" if str(market or "").strip().lower() == "global" else "kr",
            "palette": parsed_colors,
            "ai_metadata_embedded": data_uri.startswith("data:image/jpeg;base64,"),
            "tokens_remaining": economy["mission_shells"],
            "economy": economy,
            "covers": [
                {
                    "id": "A",
                    "label": "마스터 앨범 아트워크",
                    "image": data_uri,
                    "concept": user_prompt.strip() or f"{genre} · {art_style}",
                    "is_ai_generated": True,
                }
            ],
        }


@hub_router.delete("/community/posts/{post_id}")
async def admin_delete_community_post(post_id: str, request: Request) -> dict[str, Any]:
    """Allow configured hub admins (e.g. 436dus@gmail.com) to delete any community post."""
    user = await _require_hub_user(request)
    if not is_admin_email(user.get("email")):
        raise HTTPException(
            status_code=403,
            detail="관리자 계정만 타인의 게시글을 삭제할 수 있습니다.",
        )

    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_role_key:
        raise HTTPException(
            status_code=503,
            detail="서버에 SUPABASE_SERVICE_ROLE_KEY가 설정되지 않아 관리자 삭제를 수행할 수 없습니다.",
        )

    supabase_url, _ = get_supabase_config()
    headers = {
        "apikey": service_role_key,
        "Prefer": "return=minimal",
    }
    if not service_role_key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {service_role_key}"

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.delete(
            f"{supabase_url}/rest/v1/community_posts",
            params={"id": f"eq.{post_id}"},
            headers=headers,
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=502,
            detail=f"게시글 삭제에 실패했습니다. ({resp.status_code})",
        )
    return {"deleted": True, "post_id": post_id}


@hub_router.delete("/community/comments/{comment_id}")
async def admin_delete_community_comment(comment_id: str, request: Request) -> dict[str, Any]:
    """Allow configured hub admins (e.g. 436dus@gmail.com) to delete any community comment."""
    user = await _require_hub_user(request)
    if not is_admin_email(user.get("email")):
        raise HTTPException(
            status_code=403,
            detail="관리자 계정만 타인의 댓글을 삭제할 수 있습니다.",
        )

    service_role_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not service_role_key:
        raise HTTPException(
            status_code=503,
            detail="서버에 SUPABASE_SERVICE_ROLE_KEY가 설정되지 않아 관리자 삭제를 수행할 수 없습니다.",
        )

    supabase_url, _ = get_supabase_config()
    headers = {
        "apikey": service_role_key,
        "Prefer": "return=minimal",
    }
    if not service_role_key.startswith("sb_secret_"):
        headers["Authorization"] = f"Bearer {service_role_key}"

    async with httpx.AsyncClient(timeout=10.0) as client:
        resp = await client.delete(
            f"{supabase_url}/rest/v1/community_comments",
            params={"id": f"eq.{comment_id}"},
            headers=headers,
        )
    if resp.status_code >= 400:
        raise HTTPException(
            status_code=502,
            detail=f"댓글 삭제에 실패했습니다. ({resp.status_code})",
        )
    return {"deleted": True, "comment_id": comment_id}


class StudioRoomSaveRequest(BaseModel):
    room_name: str = Field(default="MY STUDIO", max_length=32)
    room_theme: str = Field(default="room_neon", max_length=32)
    lighting_mood: str = Field(default="warm", max_length=24)
    kkiri_id: str = Field(default="kkiri_classic", max_length=32)
    kkiri_pos: dict[str, Any] = Field(default_factory=dict)
    placed_items: list[dict[str, Any]] = Field(default_factory=list, max_length=30)
    wall_frames: list[dict[str, Any]] = Field(default_factory=list, max_length=5)
    sign_link: str | None = Field(default=None, max_length=320)
    is_public: bool = False


class StudioPurchaseRequest(BaseModel):
    item_id: str = Field(min_length=1, max_length=48)


class StudioBatchPurchaseRequest(BaseModel):
    item_ids: list[str] = Field(min_length=1, max_length=30)


def _display_name_from_user(user: dict[str, Any]) -> str:
    meta = user.get("user_metadata")
    if isinstance(meta, dict):
        dn = str(meta.get("display_name") or meta.get("full_name") or "").strip()
        if dn:
            return dn[:16]
    email = str(user.get("email") or "").strip()
    if "@" in email:
        return email.split("@", 1)[0][:16]
    return "아티스트"


@hub_router.get("/studio-room")
async def get_my_studio_room(request: Request) -> dict[str, Any]:
    """Return authenticated user's permanent studio room, inventory, and trophy unlocks."""
    user = await _require_hub_user(request)
    return await asyncio.to_thread(
        STUDIO_ROOMS.get_room_state,
        str(user["id"]),
        _display_name_from_user(user),
        is_admin=is_admin_email(user.get("email")),
    )


@hub_router.put("/studio-room")
async def save_my_studio_room(req: StudioRoomSaveRequest, request: Request) -> dict[str, Any]:
    """Persist user's studio room layout, theme, KKIRI edition, and wall albums permanently."""
    user = await _require_hub_user(request)
    admin_user = is_admin_email(user.get("email"))
    if not admin_user:
        allowed, retry_after = HUB_RATE_LIMITER.check(f"studio_save:{user['id']}")
        if not allowed:
            raise HTTPException(
                status_code=429,
                detail=f"저장이 너무 잦습니다. {retry_after}초 후 다시 시도해 주세요.",
            )
    payload = req.model_dump()
    if "sign_link" not in req.model_fields_set:
        payload.pop("sign_link", None)
    return await asyncio.to_thread(
        STUDIO_ROOMS.save_room_state,
        str(user["id"]),
        _display_name_from_user(user),
        payload,
        is_admin=admin_user,
    )


@hub_router.post("/studio-room/purchase")
async def purchase_studio_room_item(req: StudioPurchaseRequest, request: Request) -> dict[str, Any]:
    """Purchase a permanent studio room theme, prop, or KKIRI edition with mission shells."""
    user = await _require_hub_user(request)
    admin_user = is_admin_email(user.get("email"))
    try:
        return await asyncio.to_thread(
            STUDIO_ROOMS.purchase_item,
            str(user["id"]),
            req.item_id.strip(),
            is_admin=admin_user,
        )
    except EconomyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@hub_router.post("/studio-room/purchase-batch")
async def purchase_studio_room_items_batch(
    req: StudioBatchPurchaseRequest, request: Request
) -> dict[str, Any]:
    """Atomically purchase multiple previewed studio themes/props on finish/save."""
    user = await _require_hub_user(request)
    admin_user = is_admin_email(user.get("email"))
    try:
        return await asyncio.to_thread(
            STUDIO_ROOMS.purchase_items,
            str(user["id"]),
            req.item_ids,
            is_admin=admin_user,
        )
    except EconomyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc


@hub_router.get("/studio-room/public")
async def list_public_studio_rooms(request: Request, limit: int = 12) -> dict[str, Any]:
    """List public studios for signed-in visitors & hearts (no chat)."""
    user = await _require_hub_user(request)
    rooms = await asyncio.to_thread(
        STUDIO_ROOMS.list_public_rooms, viewer_user_id=str(user["id"]), limit=limit
    )
    return {"rooms": rooms}


@hub_router.post("/studio-room/{owner_id}/heart")
async def toggle_studio_room_heart(owner_id: str, request: Request) -> dict[str, Any]:
    """Toggle visitor heart on a public studio room."""
    user = await _require_hub_user(request)
    try:
        return await asyncio.to_thread(STUDIO_ROOMS.toggle_heart, owner_id, str(user["id"]))
    except EconomyError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.message) from exc
