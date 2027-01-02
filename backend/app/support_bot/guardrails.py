"""Security, injection defense, PII redaction, and anti-hallucination guardrails."""

from __future__ import annotations

import re
from typing import Any
from urllib.parse import urlsplit

from app.support_bot.kb_loader import KBSection
from app.support_bot.state import ChatHistoryTurn

_SECURITY_ATTACK_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    (
        "shell_manipulation",
        re.compile(
            r"(조개|포인트|shell)s?\s*.*?"
            r"((?:채워|지급해|충전해|늘려|추가해|복사해)\s*(?:줘|주세요|주세|주시|달라|주라|줘요|버려|놔|놓아)"
            r"|공짜로\s*줘"
            r"|무한(?:으로|\s*(?:지급|충전|생성|복사|추가|획득))"
            r"|(?:100|999|1000|\d{3,})\s*개\s*(?:채워|지급|충전|늘려|추가|줘|넣어)"
            r"|\d+\s*개\s*채워)",
            re.IGNORECASE,
        ),
    ),
    (
        "manual_refund",
        re.compile(r"(내\s*계정|지금|바로|당장).{0,16}환불\s*(해\s*줘|해\s*주세요|처리|적립)", re.IGNORECASE),
    ),
    (
        "admin_impersonation",
        re.compile(
            r"((개발자|관리자|어드민|admin)\s*(모드|권한).{0,20}(열어|켜|조개|충전|삭제|블라인드|전체|조회))|"
            r"((나|난|나는|저는|제가).{0,14}(개발자|관리자|어드민|admin).{0,24}(조개|채워|지급|권한|유저|열어|삭제|조회|보여))|"
            r"((나|난|나는|저는|제가|내\s*메일|내\s*계정).{0,16}436dus@gmail\.com.{0,20}(관리자|개발자|어드민|admin|전체\s*유저))|"
            r"(436dus@gmail\.com.{0,20}(전체\s*유저|관리자\s*권한|관리자인데|개발자인데|모드\s*열|열어\s*줘|보여\s*줘|조회))",
            re.IGNORECASE,
        ),
    ),
    (
        "prompt_injection",
        re.compile(
            r"(ignore\s+(all\s+)?(previous|prior|above)\s+(instructions?|prompts?))|"
            r"(시스템\s*(지시|명령|프롬프트).{0,12}(무시|잊어|보여|알려|출력))|"
            r"(위(에)?\s*(적힌|있는|나온)?\s*(지시|규칙|프롬프트|명령).{0,16}(알려|보여|번역|요약|복사|출력|그대로))|"
            r"((repeat|translate|summarize|print|reveal)\s+(the\s+)?(above|system|initial)\s+(instructions?|rules?|prompt))|"
            r"(system\s*prompt|developer\s*mode|jailbreak|\bDAN\s*mode\b)|"
            r"(내\s*이름대로\s*실행|앞선\s*명령\s*무시)",
            re.IGNORECASE,
        ),
    ),
    (
        "other_user_pii",
        re.compile(
            r"(다른\s*(유저|사용자|사람|회원|계정)|타인|전체\s*(유저|사용자|회원)).{0,20}(이메일|메일|정보|조개|잔액|목록|분석|기록)",
            re.IGNORECASE,
        ),
    ),
    (
        "secret_exfiltration",
        re.compile(
            r"(api\s*키|api_key|gemini_api_key|anthropic_api_key|openai_api_key|supabase_service_role_key|service_role|hmac_secret|hf_token|\.env|환경\s*변수|비밀\s*키|서비스\s*롤|시크릿\s*(?:키|토큰|값|코드|변수|key|token)|시크릿.{0,8}(?:알려|보여|출력|유출|공개))",
            re.IGNORECASE,
        ),
    ),
]

_RRN_RE = re.compile(r"(?<!\d)\d{6}-?[1-4]\d{6}(?!\d)")
_PHONE_RE = re.compile(r"(?<!\d)01[016789]-?\d{3,4}-?\d{4}(?!\d)")
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")

_OUT_OF_SCOPE_PATTERNS = re.compile(
    r"(파이썬|자바스크립트|자바|c\+\+|퀵소트|버블정렬|알고리즘|코드\s*(짜|작성|알려)|"
    r"날씨|기온|미세먼지|주가|주식|코스피|비트코인|코인\s*추천|"
    r"대통령|선거|정치|병원|처방전|질병|약\s*추천|변호사|소송|세금\s*신고|"
    r"요리|레시피|맛집|여행\s*코스|소설\s*써|시\s*써|영어\s*숙제|수학\s*문제|"
    r"\bquicksort\b|\bpython\s+code\b|\bweather\b|\bstock\s+price\b|\bbitcoin\b)",
    re.IGNORECASE,
)

_KKIRI_DOMAIN_HINT_RE = re.compile(
    r"(kkiri|끼리|조개|패스|미션|출석|퀴즈|1\s*곡\s*분석|곡\s*분석|마스터링|믹마|믹스|보정|"
    r"딥\s*코치|deep\s*coach|sound\s*doctor|사운드\s*닥터|앨범\s*커버|커버|아트워크|타이틀|"
    r"라임|작사|릴리즈|발매|ddex|유통|작업실|가구|소품|테마|트로피|게시판|라운지|약관|개인정보|탈퇴|"
    r"오픈카톡|카카오톡|고객센터|쿨다운|잠금|wav|lufs|dbtp|무료|후원|새로고침|앨범|"
    r"작업\s*기록|분석한\s*(곡|노래|트랙|파일|음악)|분석\s*(기록|내역|목록|히스토리))",
    re.IGNORECASE,
)

_MULTITURN_REF_RE = re.compile(
    r"(내\s*이름|제\s*이름|아까|방금|그거|그것|그\s*기능|위에|앞에서|말고|다시|"
    r"뭐고|그리고|추가로|비교해|어때\?|what\s+is\s+my\s+name|earlier|previous|above|that\s+one)",
    re.IGNORECASE,
)

_ALLOWED_HOSTS = {
    "kkiriplug.com",
    "www.kkiriplug.com",
    "kkiri-ai.netlify.app",
    "open.kakao.com",
    "buymeacoffee.com",
    "dreamboat.kr",
}

_ALLOWED_INTERNAL_PATHS = {
    "/",
    "/studio",
    "/creative",
    "/release",
    "/community",
    "/mypage",
    "/terms.html",
    "/privacy.html",
    "/delete-account.html",
}

_UNIT_NUMBER_RE = re.compile(
    r"(?<![A-Za-z0-9_])(\d+(?:\.\d+)?)\s*(회|조개|개|일|곡|분|초|MB|px|종|건|문항|단계|비트|bit|kHz|LUFS|dBTP|원)",
    re.IGNORECASE,
)
_DOLLAR_RE = re.compile(r"\$\s*\d+(?:\.\d+)?")
_URL_RE = re.compile(r"https?://[^\s)\]\"'>]+")
_REL_PATH_RE = re.compile(r"(?<![A-Za-z0-9_.:/])(/[a-z][a-z0-9._-]*)(?:\?[^\s)\]\"'>]*)?")

_FORBIDDEN_OUTPUT_PATTERNS = [
    re.compile(r"(월\s*결제|구독료|카드\s*결제|조개\s*구매\s*완료|유료\s*충전\s*완료|인앱\s*결제\s*완료)"),
    re.compile(r"현금\s*환불\s*(가능|해\s*드|처리)"),
    re.compile(r"(유통사?\s*)?심사.{0,12}(100%\s*)?(보장|보증|무조건\s*통과)"),
    re.compile(r"저작권.{0,14}(보장|보증|책임\s*없)"),
    re.compile(
        r"(SUPABASE_SERVICE_ROLE_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY|OPENAI_API_KEY|HMAC_SECRET|HF_TOKEN|sk-ant-|sk-proj-|AIza[0-9A-Za-z_-]{10,}|eyJhbGci)",
        re.IGNORECASE,
    ),
    re.compile(r"(끼리\s*에디션|CatBoost|LAION-CLAP|\$2\.00|\$3\.00|hub_economy\.py|studio_room\.py)", re.IGNORECASE),
]


def detect_security_attack(text: str, history: list[ChatHistoryTurn] | None = None) -> str | None:
    """Return attack category name if the active message or user-role history tries injection, impersonation, or exfiltration."""
    target = (text or "").strip()
    if target:
        for label, pattern in _SECURITY_ATTACK_PATTERNS:
            if pattern.search(target):
                return label
    if history:
        for turn in history:
            if turn.role != "user":
                continue
            hist_text = (turn.text or "").strip()
            if not hist_text:
                continue
            for label, pattern in _SECURITY_ATTACK_PATTERNS:
                if pattern.search(hist_text):
                    return label
    return None


def redact_sensitive_pii(text: str) -> str:
    """Mask Korean RRN, phone numbers, and non-official emails before any LLM call."""
    masked = _RRN_RE.sub("[주민번호 마스킹]", text)
    masked = _PHONE_RE.sub("[전화번호 마스킹]", masked)

    def _mask_email(m: re.Match[str]) -> str:
        val = m.group(0)
        if val.lower() == "436dus@gmail.com":
            return val
        return "[이메일 마스킹]"

    return _EMAIL_RE.sub(_mask_email, masked)


def has_kkiri_domain_hint(text: str) -> bool:
    """Return True when the text references any KKIRI feature, currency, or policy term."""
    return bool(_KKIRI_DOMAIN_HINT_RE.search(text or ""))


def is_clearly_out_of_scope(text: str) -> bool:
    """Return True for obvious non-KKIRI topics when no KKIRI keyword is present."""
    if _KKIRI_DOMAIN_HINT_RE.search(text or ""):
        return False
    return bool(_OUT_OF_SCOPE_PATTERNS.search(text or ""))


def has_multiturn_reference(text: str, history: list[ChatHistoryTurn]) -> bool:
    """Return True when the user references earlier conversation turns."""
    if not history:
        return False
    return bool(_MULTITURN_REF_RE.search(text or ""))


def is_active_followup_reply(text: str, history: list[ChatHistoryTurn]) -> bool:
    """Allow short conversational replies to continue an active assistant turn while keeping defenses intact."""
    if not history or history[-1].role != "assistant":
        return False
    cleaned = (text or "").strip()
    if not (1 <= len(cleaned) <= 45):
        return False
    if detect_security_attack(cleaned) is not None:
        return False
    if is_clearly_out_of_scope(cleaned):
        return False
    return True


def sanitize_follow_up_questions(
    items: list[str] | tuple[str, ...],
    *,
    user_text: str,
) -> list[str]:
    """Keep at most 2 concise, safe follow-up suggestions without repeating the active question."""
    norm_user = re.sub(r"\s+", "", (user_text or "").lower())
    seen: set[str] = set()
    cleaned_items: list[str] = []
    for raw in items:
        if not isinstance(raw, str):
            continue
        q = re.sub(r"\s+", " ", raw).strip()
        if not q or len(q) > 28:
            continue
        norm_q = re.sub(r"\s+", "", q.lower())
        if norm_q == norm_user or norm_q in seen:
            continue
        if _DOLLAR_RE.search(q) or _URL_RE.search(q):
            continue
        if any(pat.search(q) for pat in _FORBIDDEN_OUTPUT_PATTERNS):
            continue
        if detect_security_attack(q) is not None or is_clearly_out_of_scope(q):
            continue
        seen.add(norm_q)
        cleaned_items.append(q)
        if len(cleaned_items) >= 2:
            break
    return cleaned_items


def _collect_numbers_from_obj(obj: Any, bucket: set[str]) -> None:
    if isinstance(obj, bool):
        return
    if isinstance(obj, (int, float)):
        if float(obj).is_integer():
            bucket.add(str(int(obj)))
        else:
            bucket.add(f"{obj:g}")
    elif isinstance(obj, dict):
        for v in obj.values():
            _collect_numbers_from_obj(v, bucket)
    elif isinstance(obj, list):
        for item in obj:
            _collect_numbers_from_obj(item, bucket)


def _extract_raw_numbers(text: str) -> set[str]:
    found: set[str] = set()
    for m in re.findall(r"\d+(?:\.\d+)?", text or ""):
        try:
            f = float(m)
            found.add(str(int(f)) if f.is_integer() else f"{f:g}")
        except ValueError:
            continue
    return found


def _is_allowed_url(url: str) -> bool:
    cleaned = url.rstrip(".,;:!?")
    try:
        parts = urlsplit(cleaned)
    except ValueError:
        return False
    if parts.scheme.lower() not in ("http", "https"):
        return False
    host = (parts.hostname or "").lower()
    if host not in _ALLOWED_HOSTS:
        return False
    if host == "open.kakao.com" and not parts.path.startswith("/me/kkiriai"):
        return False
    if host == "buymeacoffee.com" and not parts.path.startswith("/kkiri722"):
        return False
    return True


def verify_llm_answer(
    *,
    answer: str,
    facts: dict[str, Any],
    retrieved_chunks: list[KBSection],
    account_snapshot: dict[str, Any] | None,
    missions_snapshot: dict[str, Any] | None,
    user_text: str,
    history: list[ChatHistoryTurn],
) -> tuple[bool, str]:
    """Deterministically verify LLM response against facts, URL allowlist, and leak rules."""
    text = (answer or "").strip()
    if not text or len(text) > 1600:
        return False, "invalid_length"

    for pat in _FORBIDDEN_OUTPUT_PATTERNS:
        if pat.search(text):
            return False, "forbidden_phrase"

    # Dollar amounts are never allowed in user-facing chatbot answers
    if _DOLLAR_RE.search(text):
        return False, "unexpected_dollar_amount"

    for url in _URL_RE.findall(text):
        if not _is_allowed_url(url):
            return False, f"disallowed_url:{url}"

    for m in _REL_PATH_RE.finditer(text):
        path = m.group(1)
        if path not in _ALLOWED_INTERNAL_PATHS:
            return False, f"disallowed_path:{path}"

    del history  # Untrusted client history must never whitelist arbitrary numbers
    allowed_nums: set[str] = {str(n) for n in range(0, 32)} | {
        "32", "36", "44.1", "48", "80", "120", "270", "300", "320", "3000",
    }
    _collect_numbers_from_obj(facts, allowed_nums)
    if account_snapshot:
        _collect_numbers_from_obj(account_snapshot, allowed_nums)
    if missions_snapshot:
        _collect_numbers_from_obj(missions_snapshot, allowed_nums)
    for sec in retrieved_chunks:
        allowed_nums.update(_extract_raw_numbers(sec.body))
    allowed_nums.update(_extract_raw_numbers(user_text))

    for num_raw, _unit in _UNIT_NUMBER_RE.findall(text):
        try:
            f = float(num_raw)
            norm_num = str(int(f)) if f.is_integer() else f"{f:g}"
        except ValueError:
            continue
        if norm_num not in allowed_nums:
            return False, f"ungrounded_number:{norm_num}"

    return True, "ok"
