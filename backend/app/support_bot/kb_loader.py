"""Lightweight in-memory loader & hybrid parser/retriever for docs/support_kb/*."""

from __future__ import annotations

import json
import re
import threading
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from app.support_bot.state import DeepLink

_BUNDLED_KB_DIR = Path(__file__).resolve().parent / "kb_data"


def _resolve_kb_dir() -> Path:
    if (_BUNDLED_KB_DIR / "policy_facts.json").exists():
        return _BUNDLED_KB_DIR
    here = Path(__file__).resolve()
    if len(here.parents) > 3:
        repo_kb = here.parents[3] / "docs" / "support_kb"
        if (repo_kb / "policy_facts.json").exists():
            return repo_kb
    return _BUNDLED_KB_DIR


KB_DIR = _resolve_kb_dir()

KB_FILES = [
    "01_overview_privacy_security.md",
    "02_economy_passes_missions.md",
    "03_studio_audio.md",
    "04_creative_release.md",
    "05_community_account.md",
    "06_policies_troubleshooting_faq.md",
]

# Synonym groups to boost Korean/English deterministic matching
_SYNONYM_GROUPS: list[set[str]] = [
    {"조개", "미션조개", "포인트", "shell", "shells", "보상"},
    {"패스", "일일패스", "무료횟수", "횟수", "몇번", "리셋", "초기화", "pass", "reset"},
    {"저장", "보관", "유출", "학습", "삭제", "zero-retention", "zero-upload", "privacy", "보안"},
    {"1트랙", "2트랙", "보정", "믹스", "믹싱", "mix", "polish", "로컬믹스"},
    {"믹마", "믹싱마스터링", "믹스", "마스터링", "보정"},
    {"마스터링", "마스터", "mastering", "lufs", "dbtp", "음압"},
    {"딥코치", "deep coach", "deepcoach", "코칭", "처방", "sound doctor", "사운드닥터"},
    {"커버", "에디터", "아트워크", "이미지", "앨범커버", "ai앨범커버", "ai커버", "커버에디터", "cover", "artwork", "3000"},
    {"곡분석", "1곡분석", "분석"},
    {"타이틀", "타이틀선정", "트랙순서", "후보곡", "비교", "title"},
    {"라임", "작사", "가사", "rhyme", "lyric", "운율"},
    {"릴리즈", "발매", "유통", "서류", "엑셀", "xlsx", "docx", "ddex", "release", "양식"},
    {"작업실", "내작업실", "테마", "소품", "가구", "트로피", "간판", "방", "studio room", "room"},
    {"게시판", "커뮤니티", "신고", "블라인드", "차단", "댓글", "수정", "community", "board"},
    {"퀴즈", "라운지", "3분퀴즈", "quiz", "lounge"},
    {"탈퇴", "계정삭제", "기록삭제", "delete", "파기"},
    {"닉네임", "비밀번호", "비번", "쿨다운", "잠금", "로그인", "lockout", "cooldown"},
    {"약관", "이용약관", "운영정책", "개인정보", "개인정보처리방침", "terms", "policy"},
    {"고객센터", "고객지원", "문의", "카톡", "오픈카카오톡", "이메일", "버그", "support", "contact"},
    {"새로고침", "f5", "경고창", "탭닫기", "날아감"},
    {"무료", "유료", "결제", "구독", "요금", "가격", "후원", "커피", "free", "billing"},
    {"용량", "80mb", "6분", "포맷", "mp3", "wav", "m4a", "flac", "비음악"},
    {"270초", "4분30초", "16bit", "24bit", "44.1khz", "48khz", "리샘플링"},
    {"언어", "영어", "한글", "영문", "en", "kr", "단독앱", "통합웹", "twa"},
    {"환불", "복구", "오류", "실패", "차감", "중단"},
    {"차트", "미리듣기", "단축키", "cmd+k", "ctrl+k", "새소식"},
    {"발매준비", "앨범준비", "앨범발매", "뭐부터", "다음단계", "작업순서", "마감", "일정", "역산", "모레", "후보곡", "싱글", "ep", "정규"},
    {"release score", "발매완성도", "종합점수", "점수낮", "보컬묻힘", "다이아몬드원석"},
]

_LINK_LABELS_KO: dict[str, str] = {
    "/": "홈으로 이동",
    "/studio": "스튜디오 열기",
    "/studio?tab=mixing": "AI 믹스+보정 열기",
    "/studio?tab=master": "AI 마스터링 열기",
    "/creative?tab=photo-cover": "커버 에디터 열기",
    "/creative?tab=cover": "AI 아트워크 열기",
    "/creative?tab=title": "타이틀 선정 열기",
    "/creative?tab=rhyme": "작사 · 라임 열기",
    "/release": "릴리즈 · 발매 열기",
    "/community": "내 작업실 열기",
    "/community?tab=board": "커뮤니티 게시판 열기",
    "/community?tab=quiz": "커뮤니티 퀴즈 열기",
    "/community?tab=lounge": "커뮤니티 퀴즈 열기",
    "/mypage": "마이 · 고객지원 이동",
    "/mypage?tab=support": "고객지원 · 가이드 열기",
    "/mypage?tab=records": "내 작업 기록 열기",
    "/terms.html": "이용약관 원문 보기",
    "/privacy.html": "개인정보처리방침 원문 보기",
    "/delete-account.html": "계정 삭제 안내 원문 보기",
}

_LINK_LABELS_EN: dict[str, str] = {
    "/": "Go to Home",
    "/studio": "Open Studio",
    "/studio?tab=mixing": "Open AI Mix+Polish",
    "/studio?tab=master": "Open AI Mastering",
    "/creative?tab=photo-cover": "Open Cover Editor",
    "/creative?tab=cover": "Open AI Artwork",
    "/creative?tab=title": "Open Title Picker",
    "/creative?tab=rhyme": "Open Lyrics & Rhyme",
    "/release": "Open Release",
    "/community": "Open My Studio",
    "/community?tab=board": "Open Community Board",
    "/community?tab=quiz": "Open Community Quiz",
    "/community?tab=lounge": "Open Community Quiz",
    "/mypage": "Go to My · Support",
    "/mypage?tab=support": "Open Support & Guide",
    "/mypage?tab=records": "Open My Records",
    "/terms.html": "Terms of Service",
    "/privacy.html": "Privacy Policy",
    "/delete-account.html": "Account Deletion Guide",
}

ALLOWED_TOPIC_LINKS: dict[str, str] = {
    "home": "/",
    "studio": "/studio",
    "mixing": "/studio?tab=mixing",
    "mastering": "/studio?tab=master",
    "cover_editor": "/creative?tab=photo-cover",
    "ai_artwork": "/creative?tab=cover",
    "title_picker": "/creative?tab=title",
    "rhyme": "/creative?tab=rhyme",
    "release": "/release",
    "studio_room": "/community",
    "community_board": "/community?tab=board",
    "quiz": "/community?tab=quiz",
    "lounge": "/community?tab=quiz",
    "mypage": "/mypage",
    "records": "/mypage?tab=records",
    "support": "/mypage?tab=support",
    "terms": "/terms.html",
    "privacy": "/privacy.html",
    "delete_account": "/delete-account.html",
}

ALLOWED_ACTION_ROUTES: frozenset[str] = frozenset(_LINK_LABELS_KO.keys())


def is_allowed_action_route(route: str) -> bool:
    """Return True when the route string is in the allowlisted deep-link map."""
    return isinstance(route, str) and route.strip() in ALLOWED_ACTION_ROUTES

_LEGAL_DOC_PREFIXES = ("KB-06-01", "KB-06-02", "KB-01-02", "KB-01-03", "KB-01-05", "KB-02-04")
_KO_STOPWORDS = {
    "은", "는", "이", "가", "을", "를", "에", "의", "도", "로", "으로", "와", "과",
    "에서", "하고", "해서", "하는", "되는", "있나요", "없나요", "알려줘", "알려주세요",
    "뭐야", "뭐예요", "무엇", "어떻게", "하나요", "인가요", "되나요", "수", "있어",
    "좀", "그", "이거", "저거", "KKIRI", "kkiri", "끼리", "the", "plug",
}


@dataclass(frozen=True)
class KBSection:
    doc_id: str
    chapter: str
    title: str
    keywords: tuple[str, ...]
    deep_link: str
    source: str
    body: str
    search_tokens: frozenset[str]
    title_tokens: frozenset[str]
    bigrams: frozenset[str]


_CACHE_LOCK = threading.Lock()
_CACHED_FACTS: dict[str, Any] | None = None
_CACHED_SECTIONS: list[KBSection] | None = None


def _normalize_text(text: str) -> str:
    return re.sub(r"\s+", " ", (text or "").lower()).strip()


def _tokenize(text: str) -> set[str]:
    norm = _normalize_text(text)
    raw = re.findall(r"[가-힣a-z0-9.+_-]+", norm)
    tokens: set[str] = set()
    for tok in raw:
        if len(tok) <= 1 and not tok.isdigit():
            continue
        if tok in _KO_STOPWORDS:
            continue
        tokens.add(tok)
        # Simple Korean particle stripping for better deterministic matching
        if len(tok) >= 3 and re.match(r"^[가-힣]+$", tok):
            stripped = re.sub(r"(은|는|이|가|을|를|에|에서|으로|로|와|과|도|만|부터|까지|랑|이랑|이나|나|이야|야)$", "", tok)
            if len(stripped) >= 2 and stripped not in _KO_STOPWORDS:
                tokens.add(stripped)
    return tokens


def _char_bigrams(text: str) -> set[str]:
    compact = re.sub(r"[^가-힣a-z0-9]", "", _normalize_text(text))
    if len(compact) < 2:
        return {compact} if compact else set()
    return {compact[i : i + 2] for i in range(len(compact) - 1)}


def _expand_synonyms(tokens: set[str], norm_query: str) -> set[str]:
    expanded = set(tokens)
    for group in _SYNONYM_GROUPS:
        if any(term in tokens or (len(term) >= 2 and term in norm_query) for term in group):
            for term in group:
                expanded.add(term.replace(" ", ""))
                expanded.update(_tokenize(term))
    return expanded


def _parse_markdown_sections(file_name: str, text: str) -> list[KBSection]:
    chapter = file_name.split("_", 1)[0]
    parts = re.split(r"(?m)^(?=## \[KB-)", text)
    sections: list[KBSection] = []

    for part in parts:
        if not part.startswith("## [KB-"):
            continue
        lines = part.splitlines()
        header = lines[0].strip()
        m = re.match(r"^## \[(KB-\d{2}-\d{2})\]\s*(.+)$", header)
        if not m:
            continue
        doc_id, title = m.group(1), m.group(2).strip()
        keywords: list[str] = []
        deep_link = "/mypage"
        source = "KKIRI 공식 가이드"
        body_start = 1

        for idx in range(1, min(len(lines), 8)):
            ln = lines[idx].strip()
            if ln.startswith("- **키워드:**"):
                raw_kw = ln.split(":**", 1)[1].strip()
                keywords = [k.strip() for k in raw_kw.split(",") if k.strip()]
                body_start = idx + 1
            elif ln.startswith("- **바로가기:**"):
                raw_link = ln.split(":**", 1)[1].strip().strip("`")
                if raw_link.startswith("/"):
                    deep_link = raw_link
                body_start = idx + 1
            elif ln.startswith("- **근거:**"):
                source = ln.split(":**", 1)[1].strip()
                body_start = idx + 1
            elif ln == "":
                continue
            else:
                break

        body = "\n".join(lines[body_start:]).strip()
        kw_text = " ".join(keywords)
        title_tokens = frozenset(_tokenize(f"{title} {kw_text}"))
        search_tokens = frozenset(_tokenize(f"{title} {kw_text} {body[:1800]}"))
        bigrams = frozenset(_char_bigrams(f"{title} {kw_text}"))

        sections.append(
            KBSection(
                doc_id=doc_id,
                chapter=chapter,
                title=title,
                keywords=tuple(keywords),
                deep_link=deep_link,
                source=source,
                body=body,
                search_tokens=search_tokens,
                title_tokens=title_tokens,
                bigrams=bigrams,
            )
        )
    return sections


def _load_all() -> tuple[dict[str, Any], list[KBSection]]:
    global _CACHED_FACTS, _CACHED_SECTIONS
    with _CACHE_LOCK:
        if _CACHED_FACTS is not None and _CACHED_SECTIONS is not None:
            return _CACHED_FACTS, _CACHED_SECTIONS

        facts_path = KB_DIR / "policy_facts.json"
        facts = json.loads(facts_path.read_text(encoding="utf-8"))
        sections: list[KBSection] = []
        for fname in KB_FILES:
            fpath = KB_DIR / fname
            if fpath.exists():
                sections.extend(_parse_markdown_sections(fname, fpath.read_text(encoding="utf-8")))

        _CACHED_FACTS = facts
        _CACHED_SECTIONS = sections
        return facts, sections


def reload_kb_cache() -> None:
    """Clear cached KB data (used by unit tests)."""
    global _CACHED_FACTS, _CACHED_SECTIONS
    with _CACHE_LOCK:
        _CACHED_FACTS = None
        _CACHED_SECTIONS = None


def get_policy_facts() -> dict[str, Any]:
    facts, _ = _load_all()
    return facts


def get_all_sections() -> list[KBSection]:
    _, sections = _load_all()
    return list(sections)


def get_policy_section_link(topic_key: str, lang: str = "ko") -> DeepLink:
    """Return an allowlisted internal/static deep link by topic key or path."""
    href = ALLOWED_TOPIC_LINKS.get(topic_key, topic_key if topic_key in _LINK_LABELS_KO else "/mypage")
    labels = _LINK_LABELS_EN if lang == "en" else _LINK_LABELS_KO
    is_static_html = href.endswith(".html")
    return DeepLink(
        label=labels.get(href, "Open Guide" if lang == "en" else "가이드 보기"),
        href=href,
        external=is_static_html,
    )


def search_support_kb(query: str, lang: str = "ko", top_k: int = 4) -> list[tuple[KBSection, float]]:
    """Score KB sections via deterministic token + space-insensitive keyword + bigram hybrid matching."""
    del lang  # KB corpus is Korean-canonical; English queries match via keywords/synonyms
    norm_q = _normalize_text(query)
    if not norm_q:
        return []
    compact_q = re.sub(r"\s+", "", norm_q)

    raw_tokens = _tokenize(norm_q)
    expanded_tokens = _expand_synonyms(raw_tokens, norm_q)
    expanded_tokens.update(_expand_synonyms(raw_tokens, compact_q))
    q_bigrams = _char_bigrams(norm_q)

    _, sections = _load_all()
    scored: list[tuple[KBSection, float]] = []

    for sec in sections:
        kw_hits = 0.0
        for kw in sec.keywords:
            kw_l = kw.lower()
            kw_compact = kw_l.replace(" ", "")
            if len(kw_l) >= 2 and kw_l in norm_q:
                kw_hits += 1.0
            elif len(kw_compact) >= 2 and kw_compact in compact_q:
                kw_hits += 0.9
            elif kw_l in expanded_tokens or kw_compact in expanded_tokens:
                kw_hits += 0.55

        title_overlap = len(raw_tokens & sec.title_tokens)
        body_overlap = len(expanded_tokens & sec.search_tokens)
        bg_overlap = len(q_bigrams & sec.bigrams)

        raw_denom = max(1, len(raw_tokens))
        bg_denom = max(1, min(len(q_bigrams), 10))

        # Weighted normalized score bounded near [0.0, 1.0+]
        kw_score = min(1.0, kw_hits / 2.2)
        title_score = min(1.0, title_overlap / max(1, min(raw_denom, 3)))
        body_score = min(1.0, body_overlap / max(2, min(len(expanded_tokens), 6)))
        bg_score = min(1.0, bg_overlap / bg_denom)

        total = 0.42 * kw_score + 0.25 * title_score + 0.20 * body_score + 0.13 * bg_score
        # Require at least one real lexical/keyword/bigram match to avoid false positives
        if kw_hits > 0 or title_overlap >= 1 or body_overlap >= 2 or bg_overlap >= 3:
            if total >= 0.15:
                scored.append((sec, round(min(1.0, total), 4)))

    scored.sort(key=lambda item: item[1], reverse=True)
    return scored[: max(1, min(int(top_k), 4))]


def _trim_section_body(body: str, max_chars: int = 620) -> str:
    """Keep concise, readable markdown summary without overwhelming the chat bubble."""
    lines: list[str] = []
    total = 0
    for ln in body.splitlines():
        s = ln.rstrip()
        if not s and not lines:
            continue
        if total + len(s) > max_chars and lines:
            lines.append("…")
            break
        lines.append(s)
        total += len(s) + 1
    return "\n".join(lines).strip()


def should_show_legal_notice(doc_ids: list[str]) -> bool:
    return any(doc_id.startswith(_LEGAL_DOC_PREFIXES) or doc_id.startswith("KB-06-0") for doc_id in doc_ids)


def build_deterministic_kb_answer(
    results: list[tuple[KBSection, float]],
    lang: str = "ko",
) -> tuple[str, list[str], list[DeepLink], bool]:
    """Build a direct, zero-LLM answer card from matched canonical KB sections."""
    if not results:
        if lang == "en":
            return (
                "I could not find that in the official KKIRI guide notes.",
                [],
                [get_policy_section_link("mypage", "en"), get_policy_section_link("terms", "en")],
                False,
            )
        return (
            "공식 KKIRI 이용가이드에서 해당 내용을 찾지 못했어요.",
            [],
            [get_policy_section_link("mypage", "ko"), get_policy_section_link("terms", "ko")],
            False,
        )

    top = results[0][0]
    summary_body = _trim_section_body(top.body, max_chars=660)
    if lang == "en":
        answer = (
            f"**{top.title}**\n\n"
            f"{summary_body}\n\n"
            "*(Detailed policy summary shown from our official Korean guide; open the linked page below for the full reference.)*"
        )
    else:
        answer = f"**{top.title}**\n\n{summary_body}"

    doc_ids = [top.doc_id]
    links: list[DeepLink] = []
    seen_hrefs: set[str] = set()

    for sec, _ in results[:2]:
        if sec.doc_id not in doc_ids and len(doc_ids) < 2:
            doc_ids.append(sec.doc_id)
        if sec.deep_link not in seen_hrefs:
            seen_hrefs.add(sec.deep_link)
            links.append(get_policy_section_link(sec.deep_link, lang))

    legal_flag = should_show_legal_notice(doc_ids)
    if legal_flag and "/terms.html" not in seen_hrefs:
        links.append(get_policy_section_link("terms", lang))
        seen_hrefs.add("/terms.html")
    if top.doc_id in ("KB-01-03", "KB-01-05", "KB-06-02") and "/privacy.html" not in seen_hrefs:
        links.append(get_policy_section_link("privacy", lang))

    return answer, doc_ids, links[:3], legal_flag
