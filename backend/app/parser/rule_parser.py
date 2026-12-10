from __future__ import annotations

import re
from typing import Optional

from app.parser.base import BaseMemoParser
from app.qa.helpers import extract_feat_from_title
from app.schemas.release import (
    AlbumMetadata,
    CanonicalRelease,
    ExtractedField,
    RiskGates,
    TargetMarket,
    TrackAIDisclosure,
    TrackMetadata,
    UnmappedSpan,
)


_KAKAO_PREFIX_RE = re.compile(
    r"^[ \t]*(?:"
    r"\[[^\n\]]{1,40}\][ \t]*\[(?:오전|오후|AM|PM)?[ \t]*\d{1,2}:\d{2}\][ \t]*"
    r"|\d{4}년[ \t]*\d{1,2}월[ \t]*\d{1,2}일[ \t]*(?:오전|오후)?[ \t]*\d{1,2}:\d{2},[ \t]*[^:\n]{1,30}[ \t]*:[ \t]*"
    r")"
)
_BULLET_PREFIX_RE = re.compile(
    r"^[ \t]*(?:[•●▪▫▶▷▸◆◇★☆※📌✅\-\*]|[\U0001F300-\U0001FAFF\u2600-\u27BF])+[ \t]*"
)
_LYRICS_SECTION_RE = re.compile(
    r"(?im)^[ \t]*(?:[-=━─*]{2,}[ \t]*가사[ \t]*(?:모음|집|전문)?[ \t]*[-=━─*]*|\[[ \t]*(?:가사|1절|2절|verse\s*1?)[ \t]*\]|가사[ \t]*[:：])[ \t]*\r?$"
)

_KV_KEY_NAMES = (
    r"영문\s*아티스트명?|아티스트명?\s*\(영문\)|artist\s*\(en\)"
    r"|아티스트\s*명?|가수\s*명?|artist"
    r"|앨범\s*이름|앨범\s*명|음반\s*명|앨범|album"
    r"|레이블명?|기획사명?|제작사|label"
    r"|p[\s\-]*line|c[\s\-]*line"
    r"|커버\s*(?:아트|디자인|디자이너)|artwork"
    r"|멜론\s*(?:주소|링크|페이지|url)"
    r"|세부\s*장르|sub\s*genre"
    r"|대표\s*장르|장르|genre"
    r"|앨범\s*타입|앨범\s*유형|album\s*type|형태|type"
    r"|서비스\s*일|service\s*date"
    r"|희망\s*발매\s*일|발매\s*희망\s*일|발매\s*예정\s*일|발매\s*일|출시\s*일|release\s*date|release"
    r"|발매\s*시각|발매\s*시간|오픈\s*시간|release\s*time"
    r"|타이틀\s*곡?|title\s*track"
    r"|upc(?:\s*코드)?|바코드(?:\s*번호)?|barcode|isrc(?:\s*코드)?"
    r"|발매\s*국가|발매\s*권역|territory"
    r"|인스타그램(?:\s*id)?|인스타|instagram(?:\s*id)?"
    r"|유튜브\s*(?:생성형\s*)?ai|비트"
)
_KV_STOP_LOOKAHEAD = rf"(?=[ \t]*/[ \t]*(?:{_KV_KEY_NAMES})(?:[ \t]*[:：=＝\t]|[ \t]+-[ \t]+)|[ \t]*$)"

_CIRCLED_TRACK_NUMS = {ch: i + 1 for i, ch in enumerate("①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮")}

_TITLE_MARKER_END_RE = re.compile(
    r"(?:\s*[\(\[]\s*(?:타이틀곡?|title(?:\s*track)?|대표곡)\s*[\)\]]|\s*[★\*]\s*타이틀(?:곡)?\*?|\s+타이틀)\s*$",
    re.I,
)
_EXPLICIT_MARKER_RE = re.compile(
    r"\s*[\(\[]\s*(?:19금|청불|explicit|19세(?:\s*미만)?\s*(?:청취\s*)?불가|성인(?:\s*인증)?)\s*[\)\]]",
    re.I,
)
_CLEAN_MARKER_RE = re.compile(r"\s*[\(\[]\s*(?:클린|clean(?:\s*ver\.?)?)\s*[\)\]]", re.I)
_NON_BILINGUAL_PAREN_WORDS = re.compile(
    r"^(?:inst\.?|instrumental|mr|ar|karaoke|반주|ver\.?|version|.*ver\.?$|remix.*|live.*|acoustic.*|demo.*|intro|outro|clean|explicit|title.*|radio\s*edit|slowed.*|sped\s*up.*)$",
    re.I,
)
_KAKAO_EMOTICON_TEXT_RE = re.compile(
    r"\s*\(\s*(?:굿|하트|최고|웃음|씨익|눈물|화남|놀람|엄지|박수|음표|윙크|뽀뽀|좋아)\s*\)",
)


def _make_field(
    value: object,
    raw_text: str,
    start: Optional[int],
    end: Optional[int],
    mode: str = "EXPLICIT",
    confidence: float = 0.95,
) -> ExtractedField:
    quote = raw_text[start:end] if (start is not None and end is not None) else None
    return ExtractedField(
        value=value,
        source_quote=quote,
        char_start=start,
        char_end=end,
        mode=mode,  # type: ignore[arg-type]
        confidence=confidence,
    )


def _find_span(raw_text: str, needle: str, search_from: int = 0) -> tuple[Optional[int], Optional[int]]:
    if not needle:
        return None, None
    idx = raw_text.find(needle, search_from)
    if idx == -1:
        idx = raw_text.find(needle)
    if idx == -1:
        return None, None
    return idx, idx + len(needle)


def _split_names(raw_names: str) -> list[str]:
    # Preserve "Studio K", "Daniel Park" while splitting ",", "/", "&", "and", and informal "나랑 X"
    norm = re.sub(r"\b(나|본인|저)\s*(?:이랑|랑|과|와)\s+", r"\1, ", raw_names)
    norm = re.sub(r"\s+(?:이랑|랑)\s+", ", ", norm)
    raw_parts = [p.strip() for p in re.split(r"[,/&;·・]|(?:\band\b)", norm) if p.strip()]
    cleaned: list[str] = []
    for part in raw_parts:
        # Strip leading quantifiers ("모두 도아"), trailing punctuation, percentage shares, and casual verb tails
        p = re.sub(r"^(?:모두|전부)[ \t]+", "", part).strip()
        p = re.sub(r"[.!?~|]+$", "", p).strip()
        p = re.sub(r"\s*\(\s*\d+(?:\.\d+)?\s*%\s*\)\s*$", "", p).strip()
        p = re.sub(r"\s+\d+(?:\.\d+)?\s*%\s*$", "", p).strip()
        p = re.sub(r"(?:이?가\s*했(?:어요|음|다)|했어요|했음|입니다|이에요|예요|임)$", "", p).strip()
        p = re.sub(r"(?<=\S)(?:이고|이며)$", "", p).strip()
        if len(p) >= 2 and re.search(r"[가-힣]$", p) and re.search(r"(?:가|이)$", p):
            if re.search(rf"{re.escape(p)}\s*(?:했|참여|작|편|믹|마)", raw_names):
                p = p[:-1].strip()
        if p and not re.fullmatch(r"[·・\.\-_]+", p):
            cleaned.append(p)
    return cleaned


def _build_clean_view(raw_text: str) -> str:
    """Strip outer chat quote wrappers, KakaoTalk prefixes, and leading bullets with 1:1 offsets."""
    if not raw_text:
        return raw_text
    src = raw_text
    stripped = raw_text.strip()
    if len(stripped) >= 2 and stripped.startswith('"') and stripped.endswith('"'):
        l_idx = src.find('"')
        r_idx = src.rfind('"')
        src = src[:l_idx] + " " + src[l_idx + 1 : r_idx] + " " + src[r_idx + 1 :]
    out_parts: list[str] = []
    for chunk in src.splitlines(keepends=True):
        line_no_nl = chunk.rstrip("\r\n")
        nl = chunk[len(line_no_nl) :]
        masked = line_no_nl
        while True:
            changed = False
            m_k = _KAKAO_PREFIX_RE.match(masked)
            if m_k:
                masked = (" " * m_k.end()) + masked[m_k.end() :]
                changed = True
            m_b = _BULLET_PREFIX_RE.match(masked)
            if m_b:
                masked = (" " * m_b.end()) + masked[m_b.end() :]
                changed = True
            if not changed:
                break
        out_parts.append(masked + nl)
    return "".join(out_parts)


def _split_bilingual_title(val: str) -> tuple[str, Optional[str]]:
    # Handle trailing "(Inst.)" / "(MR)" when looking for bilingual "(English Title)"
    inst_tail = ""
    core = val.strip()
    m_inst = re.search(r"(\s*[\(\[]\s*(?:inst\.?|instrumental|mr|ar|반주)\s*[\)\]])\s*$", core, re.I)
    if m_inst:
        inst_tail = m_inst.group(1)
        core = core[: m_inst.start()].strip()
    m_bi = re.match(r"^(.+?)\s*\(([A-Za-z0-9\s.'\-&,!?]+)\)\s*$", core)
    if (
        m_bi
        and re.search(r"[가-힣]", m_bi.group(1))
        and re.search(r"[A-Za-z]", m_bi.group(2))
        and not _NON_BILINGUAL_PAREN_WORDS.match(m_bi.group(2).strip())
    ):
        return (m_bi.group(1).strip() + inst_tail).strip(), m_bi.group(2).strip()
    return val.strip(), None


def _parse_korean_time(text: str) -> Optional[str]:
    if not text:
        return None
    m_24 = re.search(r"\b([01]?\d|2[0-3]):([0-5]\d)\b", text)
    if m_24:
        return f"{int(m_24.group(1)):02d}:{m_24.group(2)}"
    if re.search(r"낮\s*12시|정오", text):
        return "12:00"
    if re.search(r"밤\s*12시|자정", text):
        return "00:00"
    m_ampm = re.search(r"(오전|오후|낮|밤)\s*(\d{1,2})시(?:\s*(\d{1,2})분)?", text)
    if m_ampm:
        period = m_ampm.group(1)
        hr = int(m_ampm.group(2))
        mn = int(m_ampm.group(3) or 0)
        if period in ("오후", "낮") and hr < 12:
            hr += 12
        elif period == "오전" and hr == 12:
            hr = 0
        return f"{hr:02d}:{mn:02d}"
    m_bare_hr = re.search(r"(?<!\d)(\d{1,2})시(?:\s*(\d{1,2})분)?", text)
    if m_bare_hr:
        hr = int(m_bare_hr.group(1))
        mn = int(m_bare_hr.group(2) or 0)
        if 0 <= hr <= 23 and 0 <= mn <= 59:
            return f"{hr:02d}:{mn:02d}"
    return None


def _extract_feat_variants(title: str) -> tuple[str, list[str]]:
    """Extract (feat. X), (Feat: X), (피처링/피쳐링 X), (f. X), feat X, (with X) from track titles."""
    normalized = re.sub(r"\(\s*(?:피처링|피쳐링|f\.)\s+([^\)]+)\)", r"(feat. \1)", title, flags=re.I)
    normalized = re.sub(r"\[\s*(?:피처링|피쳐링|f\.)\s+([^\]]+)\]", r"[feat. \1]", normalized, flags=re.I)
    normalized = re.sub(r"\(\s*(?:feat|ft)[.: ]+([^\)]+)\)", r"(feat. \1)", normalized, flags=re.I)
    normalized = re.sub(r"\[\s*(?:feat|ft)[.: ]+([^\]]+)\]", r"[feat. \1]", normalized, flags=re.I)
    base, feats = extract_feat_from_title(normalized)
    # Match "(with X)" or "[with X]"
    while True:
        m_with = re.search(r"\s*[\(\[]\s*with\s+([^\)\]]+)\s*[\)\]]", base, re.I)
        if not m_with:
            break
        feats.extend(_split_names(m_with.group(1)))
        base = (base[: m_with.start()] + " " + base[m_with.end() :]).strip()
    # Match dotless inline "feat X" or "ft X" at end of title
    m_dotless = re.search(r"\s+(?:feat|ft)\.?\s+([^\n\(\)\[\]]+)$", base, re.I)
    if m_dotless:
        feats.extend(_split_names(m_dotless.group(1)))
        base = base[: m_dotless.start()].strip()
    return re.sub(r"\s+", " ", base).strip(), feats


def _strip_track_badges(raw_title: str) -> tuple[str, bool, Optional[str]]:
    """Return (clean_title, is_title_track, explicit_status_or_none)."""
    t = _KAKAO_EMOTICON_TEXT_RE.sub("", raw_title).strip()
    is_title = bool(_TITLE_MARKER_END_RE.search(t))
    t = _TITLE_MARKER_END_RE.sub("", t).strip()
    # Also match bracketed title marker sitting before featuring ("- 새벽길 (타이틀) feat. 하린")
    inline_title_m = re.search(r"\s*[\(\[]\s*(?:타이틀곡?|title(?:\s*track)?|대표곡)\s*[\)\]]", t, re.I)
    if inline_title_m:
        is_title = True
        t = (t[: inline_title_m.start()] + " " + t[inline_title_m.end() :]).strip()

    explicit: Optional[str] = None
    if _EXPLICIT_MARKER_RE.search(t):
        explicit = "EXPLICIT"
        t = _EXPLICIT_MARKER_RE.sub("", t).strip()
    elif _CLEAN_MARKER_RE.search(t):
        explicit = "NOT_EXPLICIT"
        t = _CLEAN_MARKER_RE.sub("", t).strip()

    # Re-check title marker if explicit marker sat after it
    if _TITLE_MARKER_END_RE.search(t):
        is_title = True
        t = _TITLE_MARKER_END_RE.sub("", t).strip()
    t = re.sub(r"\s+", " ", t).strip()
    # "1. 제목 (Title) - 작사: ..." 처럼 크레딧 앞에 붙은 구분자(" -", ":" 등)가 곡명 끝에 남지 않게 제거
    t = re.sub(r"\s*[-–—:/|·,]+\s*$", "", t).strip()
    return t or raw_title.strip(), is_title, explicit


_TEMPLATE_EXAMPLE_LINE_RE = re.compile(
    r"예시\s*(?:가수|앨범)|실제\s*(?:아티스트|앨범)\s*명은|YYYY-MM-DD\s*형식",
    re.I,
)


_SUPERSEDED_HEADER_RE = re.compile(
    r"(?:사용\s*금지|폐기(?:된)?\s*(?:구버전|초안|계획)?|구버전\s*(?:발매\s*계획서|초안)|절대\s*이\s*파일\s*기준으로)",
    re.I,
)


def _mask_template_example_lines(text: str) -> str:
    """Replace template-instruction/example lines and superseded draft blocks with spaces."""
    blocks = re.split(r"(\n\s*\n)", text)
    out: list[str] = []
    for blk in blocks:
        if not blk or re.fullmatch(r"\n\s*\n", blk):
            out.append(blk)
            continue
        first_line = blk.lstrip().splitlines()[0] if blk.strip() else ""
        if _SUPERSEDED_HEADER_RE.search(first_line) or (
            "폐기" in first_line and "구버전" in blk
        ):
            out.append(re.sub(r"[^\n]", " ", blk))
            continue
        for chunk in blk.splitlines(keepends=True):
            nl = "\n" if chunk.endswith("\n") else ""
            body = chunk[:-1] if nl else chunk
            if _TEMPLATE_EXAMPLE_LINE_RE.search(body):
                out.append((" " * len(body)) + nl)
            else:
                out.append(chunk)
    return "".join(out)


_TABULAR_COL_ALIASES: dict[str, set[str]] = {
    "no": {"no", "번호", "트랙", "트랙번호", "track", "trackno", "#"},
    "title": {"곡명", "트랙명", "제목", "title", "tracktitle", "노래제목"},
    "is_title": {"타이틀", "타이틀여부", "titletrack"},
    "featured": {"피처링", "피쳐링", "feat", "featured", "featuring"},
    "lyricist": {"작사", "작사가", "lyricist", "lyrics"},
    "composer": {"작곡", "작곡가", "composer"},
    "arranger": {"편곡", "편곡가", "arranger"},
}


def _norm_col_name(cell: str) -> str:
    return re.sub(r"[\s_\-:·/|().]+", "", cell.strip().lower())


def _split_table_row(line: str, delim: str) -> list[str]:
    if delim == "\t":
        return [c.strip() for c in line.split("\t")]
    import csv
    try:
        return [c.strip() for c in next(csv.reader([line]))]
    except Exception:
        return [c.strip() for c in line.split(",")]


def _parse_tabular_tracks(text: str, raw_text: str) -> list[TrackMetadata]:
    """Parse TSV/CSV tracklist tables (header row + data rows)."""
    parsed: list[TrackMetadata] = []
    lines = text.splitlines()
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        delim = "\t" if "\t" in line else ("," if line.count(",") >= 2 else "")
        if not delim:
            i += 1
            continue
        cells = _split_table_row(line, delim)
        col_map: dict[str, int] = {}
        for idx, cell in enumerate(cells):
            key = _norm_col_name(cell)
            for canonical, aliases in _TABULAR_COL_ALIASES.items():
                if key in aliases and canonical not in col_map:
                    col_map[canonical] = idx
                    break
        if "title" not in col_map or len(col_map) < 2:
            i += 1
            continue

        seq = 1
        j = i + 1
        while j < len(lines):
            row_line = lines[j].strip()
            if not row_line:
                break
            if delim not in row_line:
                break
            rcells = _split_table_row(row_line, delim)
            title_idx = col_map["title"]
            if title_idx >= len(rcells):
                break
            raw_title = rcells[title_idx].strip()
            if not raw_title or raw_title in {"-", "N/A", "없음"}:
                j += 1
                continue

            tno = seq
            if "no" in col_map and col_map["no"] < len(rcells):
                m_no = re.search(r"\d{1,2}", rcells[col_map["no"]])
                if m_no:
                    tno = int(m_no.group(0))
                elif not rcells[col_map["no"]].strip():
                    pass
                else:
                    break
            seq = tno + 1

            cleaned_badges, is_title_trk, explicit_flag = _strip_track_badges(raw_title)
            if "is_title" in col_map and col_map["is_title"] < len(rcells):
                tv = rcells[col_map["is_title"]].strip().upper()
                if tv in {"Y", "YES", "O", "TRUE", "1", "타이틀", "TITLE"}:
                    is_title_trk = True

            base_with_bi, feats = _extract_feat_variants(cleaned_badges)
            title_kr_part, title_en_part = _split_bilingual_title(base_with_bi)
            ts, te = _find_span(raw_text, title_kr_part, 0)
            tr = TrackMetadata(
                disc_no=1,
                track_no=tno,
                is_title_track=is_title_trk,
                is_instrumental=bool(re.search(r"\binst\.?\b|\binstrumental\b|\bmr\b|연주곡|반주", cleaned_badges, re.I)),
                explicit=explicit_flag or "NOT_EXPLICIT",  # type: ignore[arg-type]
                title_kr=_make_field(title_kr_part, raw_text, ts, te),
            )
            if title_en_part:
                tr.title_en = _make_field(title_en_part, raw_text, ts, te)
            elif re.search(r"[A-Za-z]", title_kr_part):
                tr.title_en = _make_field(title_kr_part, raw_text, ts, te)

            if "featured" in col_map and col_map["featured"] < len(rcells):
                f_raw = rcells[col_map["featured"]].strip()
                if f_raw and f_raw not in {"-", "N/A", "없음"}:
                    feats = list(dict.fromkeys(feats + _split_names(f_raw)))
            if feats:
                tr.featured_artists = _make_field(feats, raw_text, ts, te)

            for role_key in ("lyricist", "composer", "arranger"):
                if role_key in col_map and col_map[role_key] < len(rcells):
                    r_raw = rcells[col_map[role_key]].strip()
                    if r_raw and r_raw.lower() not in {"-", "n/a", "없음", "instrumental", "inst", "inst.", "연주곡"}:
                        setattr(tr, role_key, _make_field(_split_names(r_raw), raw_text, ts, te))

            parsed.append(tr)
            j += 1
        i = j
    return parsed


def _merge_duplicate_tracks(tracks: list[TrackMetadata]) -> list[TrackMetadata]:
    """Merge duplicate (disc_no, track_no) entries from multi-file memos."""
    merged: dict[tuple[int, int], TrackMetadata] = {}
    order: list[tuple[int, int]] = []
    list_fields = ("featured_artists", "lyricist", "composer", "arranger", "producer", "mixer", "masterer", "remixer")
    str_fields = ("title_kr", "title_en", "lyrics", "isrc", "duration", "remarks", "genre")

    for tr in tracks:
        key = (tr.disc_no, tr.track_no)
        if key not in merged:
            merged[key] = tr
            order.append(key)
            continue
        dst = merged[key]
        dst.is_title_track = dst.is_title_track or tr.is_title_track
        dst.is_instrumental = dst.is_instrumental or tr.is_instrumental
        dst.is_cover = dst.is_cover or tr.is_cover
        if tr.explicit == "EXPLICIT":
            dst.explicit = "EXPLICIT"
        for sf in str_fields:
            df = getattr(dst, sf)
            sf_val = getattr(tr, sf)
            if (df.mode == "MISSING" or not (df.value or "").strip()) and (sf_val.value or "").strip():
                setattr(dst, sf, sf_val)
        for lf in list_fields:
            df = getattr(dst, lf)
            lf_val = getattr(tr, lf)
            if (df.mode == "MISSING" or not df.value) and lf_val.value:
                setattr(dst, lf, lf_val)
    return [merged[k] for k in order]


class RuleMemoParser(BaseMemoParser):
    """Deterministic parser for Korean/English release memos, credit docs, and KakaoTalk notes."""

    def parse(
        self,
        raw_text: str,
        lyrics_files: Optional[dict[str, str]] = None,
        target_market: TargetMarket = "BOTH",
        risk_gates: Optional[RiskGates] = None,
    ) -> CanonicalRelease:
        raw_text = (raw_text or "").replace("\r\n", "\n").replace("\r", "\n")
        lyrics_files = {k: v.replace("\r\n", "\n").replace("\r", "\n") for k, v in (lyrics_files or {}).items()}
        risk_gates = risk_gates.model_copy(deep=True) if risk_gates else RiskGates()
        album = AlbumMetadata()
        tracks: list[TrackMetadata] = []
        used_ranges: list[tuple[int, int]] = []

        # Split out trailing inline lyrics section BEFORE bullet masking so "--- 가사 ---" stays intact
        inline_lyrics_block = ""
        m_lyr_sec = _LYRICS_SECTION_RE.search(raw_text)
        pre_lyrics_raw = raw_text[: m_lyr_sec.start()] if m_lyr_sec else raw_text
        work_text = _mask_template_example_lines(_build_clean_view(pre_lyrics_raw))
        if m_lyr_sec:
            inline_lyrics_block = raw_text[m_lyr_sec.end() :].strip()
            used_ranges.append((m_lyr_sec.start(), len(raw_text)))

        def mark_used(s: Optional[int], e: Optional[int]) -> None:
            if s is not None and e is not None and e > s:
                used_ranges.append((s, e))

        # 1. Extract explicit & conversational key-value metadata
        sep = r"(?:[ \t]*[:：=＝][ \t]*(?:\n[ \t]*)?|[ \t]+-[ \t]+|\t+)"
        kv_patterns: list[tuple[str, re.Pattern[str]]] = [
            ("artist_en", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:영문\s*아티스트명?|아티스트명?\s*\(영문\)|artist\s*\(en\)){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("artist", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:아티스트\s*명?(?:\s*\([^)]+\))?|가수\s*명?(?:\s*\([^)]+\))?|artist){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("album_title", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:앨범\s*(?:이름|명|타이틀)|음반\s*명|앨범|album(?:\s*title)?)(?:{sep}|(?:은|는)[ \t]+)([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("label", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:레이블명?|기획사명?|제작사|label){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("p_line", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*p[\s\-]*line{sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("c_line", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*c[\s\-]*line{sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("cover_designer", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:커버\s*(?:아트|디자인|디자이너)|artwork(?:\s*by)?){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("genre_sub", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:세부\s*장르|sub\s*genre){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("genre", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:대표\s*장르|장르|genre){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("album_type", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:앨범\s*타입|앨범\s*유형|album\s*type|형태|type){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("service_date", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:서비스\s*일|service\s*date){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("release_date", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:희망\s*발매\s*일(?:시)?|발매\s*희망\s*일(?:시)?|발매\s*예정\s*일(?:시)?|발매\s*일(?:시)?|출시\s*일(?:시)?|release\s*date(?:\s*time)?|release){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("release_time", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:발매\s*시각|발매\s*시간|오픈\s*시간|release\s*time){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("upc", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:upc(?:\s*코드)?|바코드(?:\s*번호)?|barcode){sep}(\d{{12,13}})\b")),
            ("release_country", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:발매\s*국가|발매\s*권역|territory){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("title_hint", re.compile(rf"(?im)(?:^|(?<=/))[ \t]*(?:타이틀\s*곡?|title\s*track){sep}([^\n]+?){_KV_STOP_LOOKAHEAD}")),
            ("melon_url", re.compile(r"(https?://(?:www\.|m\.)?melon\.com/artist/[^\s\n]+)")),
            ("instagram", re.compile(r"(https?://(?:www\.)?instagram\.com/[^\s\n]+)")),
            ("instagram_handle", re.compile(r"(?im)(?:^|(?<=/))[ \t]*(?:인스타그램(?:\s*id)?|인스타|instagram(?:\s*id)?)[ \t]*[:：][ \t]*(@?[^\s\n/]+)")),
            ("youtube", re.compile(r"(https?://(?:www\.)?(?:youtube\.com|youtu\.be)/[^\s\n]+)")),
        ]

        title_track_hint: Optional[str] = None

        for key, pat in kv_patterns:
            m = pat.search(work_text)
            if not m:
                continue
            val = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]+$", "", m.group(1).strip()).strip()
            val = re.sub(r"(?:[ \t]+#(?![0-9]+(?:[ \t]|$))[^\s#]+)+$", "", val).strip()
            s, e = m.start(1), m.start(1) + len(val) if m.group(1).strip() != val else m.end(1)
            mark_used(m.start(0), m.end(0))
            if key == "artist_en":
                album.primary_artists_en = _make_field(_split_names(val), raw_text, s, e)
            elif key == "artist":
                kr_part, en_part = _split_bilingual_title(val)
                names = _split_names(kr_part)
                album.primary_artists = _make_field(names, raw_text, s, s + len(kr_part))
                if en_part and album.primary_artists_en.mode == "MISSING":
                    en_s = work_text.find(en_part, s)
                    album.primary_artists_en = _make_field(
                        _split_names(en_part),
                        raw_text,
                        en_s if en_s != -1 else s,
                        (en_s + len(en_part)) if en_s != -1 else e,
                    )
            elif key == "album_title":
                kr_part, en_part = _split_bilingual_title(val)
                if en_part:
                    album.title_kr = _make_field(kr_part, raw_text, s, s + len(kr_part))
                    en_s = work_text.find(en_part, s)
                    album.title_en = _make_field(
                        en_part,
                        raw_text,
                        en_s if en_s != -1 else s,
                        (en_s + len(en_part)) if en_s != -1 else e,
                    )
                else:
                    album.title_kr = _make_field(val, raw_text, s, e)
                    if re.search(r"[A-Za-z]", val):
                        album.title_en = _make_field(val, raw_text, s, e)
            elif key == "label":
                album.label_name = _make_field(val, raw_text, s, e)
            elif key == "p_line":
                album.p_line = _make_field(val, raw_text, s, e)
            elif key == "c_line":
                album.c_line = _make_field(val, raw_text, s, e)
            elif key == "cover_designer":
                album.cover_designer = _make_field(val, raw_text, s, e)
            elif key == "melon_url":
                album.melon_artist_url = _make_field(val, raw_text, s, e)
            elif key == "genre_sub":
                album.genre_sub = _make_field(val, raw_text, s, e)
            elif key == "genre":
                album.genre_primary = _make_field(val, raw_text, s, e)
            elif key == "album_type":
                album.album_type = _make_field(val, raw_text, s, e)
            elif key == "service_date":
                album.service_date = _make_field(val, raw_text, s, e)
            elif key == "upc":
                album.upc = _make_field(val, raw_text, s, e)
            elif key == "release_country":
                album.release_country = _make_field(val, raw_text, s, e)
            elif key == "title_hint":
                title_track_hint = val
            elif key == "release_date":
                date_clean = re.sub(r"\s*(?:에\s*)?(?:발매\s*예정|발매|예정)\s*$", "", val).strip()
                t_val = _parse_korean_time(date_clean)
                if t_val:
                    d_only = re.sub(
                        r"(?:\s*(?:정오|자정|(?:오전|오후|낮|밤)?\s*\d{1,2}시(?:\s*\d{1,2}분)?)|\s*\b(?:[01]?\d|2[0-3]):[0-5]\d\b)",
                        "",
                        date_clean,
                    ).strip()
                    album.release_date = _make_field(
                        d_only or date_clean,
                        raw_text,
                        s,
                        s + len(d_only) if d_only else e,
                    )
                    if album.release_time.mode == "MISSING":
                        tm = re.search(r"(정오|자정|(?:오전|오후|낮|밤)\s*\d{1,2}시(?:\s*\d{1,2}분)?|\b\d{1,2}:\d{2}\b)", raw_text[s:e])
                        ts = s + tm.start() if tm else s
                        te = s + tm.end() if tm else e
                        album.release_time = _make_field(t_val, raw_text, ts, te)
                else:
                    album.release_date = _make_field(date_clean or val, raw_text, s, e)
            elif key == "release_time":
                parsed_t = _parse_korean_time(val) or val
                album.release_time = _make_field(parsed_t, raw_text, s, e)
            elif key == "instagram":
                album.instagram_url = _make_field(val, raw_text, s, e)
            elif key == "instagram_handle":
                if album.instagram_url.mode == "MISSING":
                    album.instagram_url = _make_field(val, raw_text, s, e)
            elif key == "youtube":
                album.youtube_url = _make_field(val, raw_text, s, e)

        # Inline release date like "3월 15일 낮 12시 발매 예정" or "5월 1일 정오에 발매"
        if album.release_date.mode == "MISSING":
            m_rel = re.search(
                r"((\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}|(?:\d{2,4}년\s*)?\d{1,2}월\s*\d{1,2}일)(?:\s*(?:정오|자정|(?:낮|밤|오전|오후)?\s*\d{1,2}시(?:\s*\d{1,2}분)?))?)\s*(?:에\s*)?(?:발매(?:\s*(?:예정|하고|하고\s*싶))?)",
                work_text,
            )
            if m_rel:
                val = m_rel.group(1).strip()
                s, e = m_rel.start(1), m_rel.end(1)
                album.release_date = _make_field(val, raw_text, s, e)
                t_val = _parse_korean_time(val)
                if t_val and album.release_time.mode == "MISSING":
                    album.release_time = _make_field(t_val, raw_text, s, e)
                mark_used(m_rel.start(0), m_rel.end(0))

        # Apply explicit "[수정]" / "정정" / "변경" release_date override if present (latest wins)
        correction_dates = list(
            re.finditer(
                r"(?im)^[^\n]*(?:\[수정\]|정정|변경\s*확정)[^\n]*?(?:발매\s*일(?:시)?|release\s*date)[^\n]*?(\d{4}[.\-/]\d{1,2}[.\-/]\d{1,2}|\d{2}[.\-/]\d{1,2}[.\-/]\d{1,2})",
                work_text,
            )
        )
        if correction_dates:
            cm_d = correction_dates[-1]
            album.release_date = _make_field(cm_d.group(1).strip(), raw_text, cm_d.start(1), cm_d.end(1))

        # Conversational prose album title / album_type / artist fallback
        if album.title_kr.mode == "MISSING":
            m_q = re.search(
                r"(싱글|EP|미니|정규|앨범)(?:\s*(?:제목|이름|타이틀)(?:은|는)?)?\s*['\"\[\「]([^'\"\]\」\n]{1,60})['\"\]\」]",
                work_text,
                re.I,
            )
            if m_q:
                kind_tok = m_q.group(1).strip().upper()
                q_val = m_q.group(2).strip()
                album.title_kr = _make_field(q_val, raw_text, m_q.start(2), m_q.end(2), mode="INFERRED", confidence=0.85)
                if re.search(r"[A-Za-z]", q_val):
                    album.title_en = _make_field(q_val, raw_text, m_q.start(2), m_q.end(2), mode="INFERRED", confidence=0.85)
                if album.album_type.mode == "MISSING" and kind_tok in ("싱글", "EP", "미니", "정규"):
                    t_norm = "EP" if kind_tok == "EP" else kind_tok
                    album.album_type = _make_field(t_norm, raw_text, m_q.start(1), m_q.end(1), mode="INFERRED", confidence=0.85)
                mark_used(m_q.start(0), m_q.end(0))

        if album.primary_artists.mode == "MISSING":
            m_art_conv = re.search(r"아티스트\s*명?(?:은|는)\s+([A-Za-z0-9가-힣_\-]+?)(?=(?:이고|이며|,|/|\s|$))", work_text)
            if m_art_conv:
                av = m_art_conv.group(1).strip()
                album.primary_artists = _make_field([av], raw_text, m_art_conv.start(1), m_art_conv.end(1), mode="INFERRED", confidence=0.85)
                mark_used(m_art_conv.start(0), m_art_conv.end(0))

        if album.primary_artists.mode == "MISSING":
            m_art_greet = re.search(
                r"(?:님[!.,\s]+|^|\n)([A-Za-z0-9가-힣][A-Za-z0-9가-힣 _\-]{0,24}?)(?:의)?\s+(?:이번|새|신보)\s*(?:앨범|싱글|EP|미니|정규)\b",
                work_text,
                re.I,
            )
            if m_art_greet:
                cand_art = m_art_greet.group(1).strip()
                if cand_art and not re.match(r"^(안녕하세요|담당자|저희|우리|이번|새|신규)$", cand_art):
                    album.primary_artists = _make_field(
                        [cand_art],
                        raw_text,
                        m_art_greet.start(1),
                        m_art_greet.end(1),
                        mode="INFERRED",
                        confidence=0.88,
                    )
                    mark_used(m_art_greet.start(1), m_art_greet.end(1))

        if album.release_country.mode == "MISSING":
            m_ctry = re.search(r"(국내만|해외만|전\s*세계|글로벌)\s*발매", work_text)
            if m_ctry:
                tok = m_ctry.group(1).replace(" ", "")
                c_val = "KR" if tok == "국내만" else ("GLOBAL" if tok == "해외만" else "ALL")
                album.release_country = _make_field(c_val, raw_text, m_ctry.start(1), m_ctry.end(1), mode="INFERRED", confidence=0.85)
                mark_used(m_ctry.start(0), m_ctry.end(0))

        # 2. Extract "앨범 소개:" or "[앨범 소개]" block if present
        intro_m = re.search(
            r"(?:\[\s*앨범\s*소개(?:글)?\s*\]|앨범\s*소개(?:글)?\s*[:：])\s*\n(.*?)(?=\n\s*(?:\[[^\]]+\]|크레딧\s*[:：])|\Z)",
            work_text,
            re.DOTALL,
        )
        if intro_m:
            desc_raw = intro_m.group(1).strip()
            if desc_raw:
                s, e = _find_span(raw_text, desc_raw, intro_m.start(1))
                album.description = _make_field(desc_raw, raw_text, s, e)
                mark_used(intro_m.start(0), intro_m.end(0))

        if album.title_kr.mode == "MISSING":
            first_line_m = re.match(r"^\s*([^\n]+)", work_text)
            if first_line_m and ("앨범 소개" in work_text or "크레딧" in work_text):
                line = first_line_m.group(1).strip()
                kr_part, bi_en_part = _split_bilingual_title(line)
                if bi_en_part:
                    s, e = _find_span(raw_text, kr_part, 0)
                    album.title_kr = _make_field(kr_part, raw_text, s, e)
                    ens, ene = _find_span(raw_text, bi_en_part, 0)
                    album.title_en = _make_field(bi_en_part, raw_text, ens, ene)
                else:
                    en_part = re.sub(r"\s*\([가-힣\s]+\)\s*$", "", line).strip()
                    s, e = _find_span(raw_text, en_part or line, 0)
                    album.title_kr = _make_field(en_part or line, raw_text, s, e)
                    if re.search(r"[A-Za-z]", en_part or line):
                        album.title_en = _make_field(en_part or line, raw_text, s, e)
                mark_used(first_line_m.start(0), first_line_m.end(0))

        # 3. Extract global credits
        global_prod = None
        global_mix = None
        global_master = None

        m_gprod = re.search(r"(?im)^[ \t]*All\s+prod(?:uced)?\s+by\s+([^\n]+)", work_text)
        if m_gprod:
            global_prod = (_split_names(m_gprod.group(1)), m_gprod.start(1), m_gprod.end(1))
            mark_used(m_gprod.start(0), m_gprod.end(0))

        m_mm = re.search(r"(?im)^[ \t]*All\s+mixed\s*(?:&|and|/)\s*mastered\s+by\s+([^\n]+)", work_text)
        if m_mm:
            names = _split_names(m_mm.group(1))
            global_mix = (names, m_mm.start(1), m_mm.end(1))
            global_master = (names, m_mm.start(1), m_mm.end(1))
            mark_used(m_mm.start(0), m_mm.end(0))

        m_mix = re.search(r"(?im)^[ \t]*All\s+mixed\s+by\s+([^\n]+)", work_text)
        if m_mix:
            global_mix = (_split_names(m_mix.group(1)), m_mix.start(1), m_mix.end(1))
            mark_used(m_mix.start(0), m_mix.end(0))

        m_master = re.search(r"(?im)^[ \t]*All\s+mastered\s+by\s+([^\n]+)", work_text)
        if m_master:
            global_master = (_split_names(m_master.group(1)), m_master.start(1), m_master.end(1))
            mark_used(m_master.start(0), m_master.end(0))

        m_cov = re.search(r"(?im)^[ \t]*Cover\s+art[^:\n]*by\s+([^\n]+)", work_text)
        if m_cov:
            album.cover_designer = _make_field(
                m_cov.group(1).strip(), raw_text, m_cov.start(1), m_cov.end(1)
            )
            mark_used(m_cov.start(0), m_cov.end(0))

        # Global album-wide Korean credit lines ("전곡 작사·작곡·편곡: 루카")
        global_kr_template = TrackMetadata()
        for m_all_kr in re.finditer(r"(?im)^[ \t]*(?:전곡|전체)[ \t]+((?:작사|작곡|편곡|프로듀|믹스|믹싱|마스터|믹마)[^\n]+)", work_text):
            self._extract_korean_credits(m_all_kr.group(1), raw_text, m_all_kr.start(1), global_kr_template, album)
            mark_used(m_all_kr.start(0), m_all_kr.end(0))

        # 4. Parse structured credit track blocks
        credit_section = work_text
        credit_offset = 0
        cred_header = re.search(r"(?im)^[ \t]*크레딧\s*[:：]?\s*$", work_text)
        if cred_header:
            credit_offset = cred_header.end()
            credit_section = work_text[credit_offset:]
            mark_used(cred_header.start(), cred_header.end())

            if album.description.mode == "MISSING" and cred_header.start() > 0:
                prose_lines: list[str] = []
                for lm in re.finditer(r"[^\n]+", work_text[: cred_header.start()]):
                    ls, le = lm.start(), lm.end()
                    ltxt = lm.group(0).strip()
                    if not ltxt:
                        continue
                    overlaps = any(min(le, ue) - max(ls, us) > len(ltxt) * 0.4 for us, ue in used_ranges)
                    if overlaps:
                        continue
                    if len(ltxt) >= 18 and re.search(r"[다요]\.$|\.$", ltxt):
                        prose_lines.append(ltxt)
                        mark_used(ls, le)
                if prose_lines:
                    desc_joined = "\n".join(prose_lines)
                    ds, de = _find_span(raw_text, prose_lines[0], 0)
                    album.description = ExtractedField(
                        value=desc_joined,
                        source_quote=desc_joined,
                        char_start=ds,
                        char_end=de,
                        mode="EXPLICIT",
                        confidence=0.9,
                    )

        # Strict structured track header formats: "1. Title", "1) Title", "01_Title", "트랙 1. Title", "Track 1 - Title", "#1 Title", "① Title"
        # ("1번 트랙 ..." informal lines are intentionally left to kakao_pat so trailing non-credit notes stay unmapped)
        track_hdr_pat = re.compile(
            r"(?im)^[ \t]*(?:(?:트랙|track)[ \t]*0?(\d{1,2})(?:[.)_]|[ \t]+-[ \t]+|[ \t]+)|0?(\d{1,2})[ \t]*번[ \t]*(?:트랙|곡)[ \t]*[:：][ \t]*|#0?(\d{1,2})[ \t]+|0?(\d{1,2})[.)_][ \t]*|([①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮])[ \t]*)([^\n]+)$"
        )
        raw_hdr_matches = list(track_hdr_pat.finditer(credit_section))
        hdr_matches: list[tuple[int, re.Match[str]]] = []
        for m in raw_hdr_matches:
            tno_str = m.group(1) or m.group(2) or m.group(3) or m.group(4)
            circled = m.group(5)
            title_cand = m.group(6).strip()
            tno_val = _CIRCLED_TRACK_NUMS[circled] if circled else (int(tno_str) if tno_str else 0)
            if (
                not tno_val
                or not title_cand
                or re.match(r"^(?:은|는|이|가|의|도|만|월|일|시|분|곡)(?:[ \t]*$|[ \t]+\d)", title_cand)
                or re.search(r"\.(?:wav|mp3|flac|aiff|m4a|png|jpg|jpeg|txt|xlsx|docx)$", title_cand, re.I)
            ):
                continue
            hdr_matches.append((tno_val, m))

        disc_markers = [
            (dm.start(), int(dm.group(1)))
            for dm in re.finditer(r"(?im)^[ \t]*\[?[ \t]*(?:CD|DISC)[ \t]*0?(\d{1,2})[ \t]*\]?[ \t]*$", work_text)
        ]

        def resolve_disc_no(pos: int) -> int:
            dno = 1
            for d_pos, d_val in disc_markers:
                if d_pos < pos:
                    dno = d_val
                else:
                    break
            return dno

        if hdr_matches:
            for idx, (tno, m) in enumerate(hdr_matches):
                raw_title_line = m.group(6).strip()
                block_start = credit_offset + m.start()
                block_end = (
                    credit_offset + hdr_matches[idx + 1][1].start()
                    if idx + 1 < len(hdr_matches)
                    else len(work_text)
                )
                sub_block = work_text[block_start:block_end]
                all_cred_m = re.search(
                    r"(?im)^[ \t]*(?:All\s+prod|All\s+mixed|All\s+mastered|Cover\s+art|참고\s*[:：]|비고\s*[:：])",
                    sub_block,
                )
                if all_cred_m:
                    sub_block = sub_block[: all_cred_m.start()]
                    block_end = block_start + all_cred_m.start()

                mark_used(block_start, block_end)
                t_start = credit_offset + m.start(6)

                # If inline "/", "-" credit, or Korean credit keyword follows title on same line
                title_segment = re.split(
                    r"\s*/\s*|\s+-\s+(?=(?:Prod|Lyrics|Written|Composed|Arranged|Mixed|Mastered)\b)|\s+(?=작사|작곡|편곡|프로듀|믹스|믹싱|마스터|믹마|피처링|피쳐링)",
                    raw_title_line,
                    flags=re.I,
                )[0].strip()

                cleaned_badges, is_title_trk, explicit_flag = _strip_track_badges(title_segment)
                base_with_bi, feats = _extract_feat_variants(cleaned_badges)
                title_kr_part, title_en_part = _split_bilingual_title(base_with_bi)

                ts, te = _find_span(raw_text, title_kr_part, t_start)
                tr = TrackMetadata(
                    disc_no=resolve_disc_no(block_start),
                    track_no=tno,
                    is_title_track=is_title_trk,
                    is_instrumental=bool(re.search(r"\binst\.?\b|\binstrumental\b|\bmr\b|연주곡|반주", cleaned_badges, re.I)),
                    is_cover=bool(re.search(r"[\(\[]\s*cover\s*[\)\]]|리메이크|커버\s*곡", cleaned_badges, re.I)),
                    explicit=explicit_flag or "NOT_EXPLICIT",  # type: ignore[arg-type]
                    title_kr=_make_field(title_kr_part, raw_text, ts, te),
                )
                m_rmx = re.search(r"\(\s*Remix\s+by\s+([^\)]+)\)", cleaned_badges, re.I)
                if m_rmx:
                    rs, re_idx = _find_span(raw_text, m_rmx.group(1).strip(), t_start)
                    tr.remixer = _make_field(_split_names(m_rmx.group(1)), raw_text, rs, re_idx)
                if title_en_part:
                    ens, ene = _find_span(raw_text, title_en_part, t_start)
                    tr.title_en = _make_field(title_en_part, raw_text, ens, ene)
                elif re.search(r"[A-Za-z]", title_kr_part):
                    tr.title_en = _make_field(title_kr_part, raw_text, ts, te)

                if feats:
                    tr.featured_artists = _make_field(feats, raw_text, t_start, t_start + len(title_segment))

                self._extract_english_credits(sub_block, raw_text, block_start, tr)
                self._extract_korean_credits(sub_block, raw_text, block_start, tr, album)
                self._extract_track_extras(sub_block, raw_text, block_start, tr)

                if global_prod and tr.producer.mode == "MISSING":
                    tr.producer = _make_field(global_prod[0], raw_text, global_prod[1], global_prod[2])
                    if tr.composer.mode == "MISSING":
                        tr.composer = _make_field(global_prod[0], raw_text, global_prod[1], global_prod[2], mode="INFERRED", confidence=0.85)
                    if tr.arranger.mode == "MISSING":
                        tr.arranger = _make_field(global_prod[0], raw_text, global_prod[1], global_prod[2], mode="INFERRED", confidence=0.85)
                if global_mix and tr.mixer.mode == "MISSING":
                    tr.mixer = _make_field(global_mix[0], raw_text, global_mix[1], global_mix[2])
                if global_master and tr.masterer.mode == "MISSING":
                    tr.masterer = _make_field(global_master[0], raw_text, global_master[1], global_master[2])
                for gk_attr in ("lyricist", "composer", "arranger", "producer", "mixer", "masterer"):
                    gk_field = getattr(global_kr_template, gk_attr)
                    if gk_field.value and getattr(tr, gk_attr).mode == "MISSING":
                        setattr(tr, gk_attr, gk_field.model_copy(deep=True))

                tracks.append(tr)
        else:
            # 5. Parse KakaoTalk-style inline or conversational track mentions
            kakao_pat = re.compile(
                r"(?im)(?:^|\n)[ \t]*(\d+)\s*번?\s*(?:트랙|곡)?[.\s:：]+([^\n]+)"
            )
            for m in kakao_pat.finditer(work_text):
                tno = int(m.group(1))
                rest = m.group(2).strip()
                if re.match(r"^(?:(?:트랙|은|는|이|가)\s+)?(?:19금|AI\b|욕)", rest, re.I):
                    continue
                line_end = m.end()
                next_slice = work_text[line_end : line_end + 160]
                block_txt = rest
                extra_end = line_end
                next_cred = re.match(r"^\n([^\n]*(?:작사|작곡|편곡|프로듀|피처링|믹스|믹싱|마스터|믹마)[^\n]*)", next_slice)
                if next_cred:
                    block_txt = rest + "\n" + next_cred.group(1)
                    extra_end = line_end + next_cred.end()
                mark_used(m.start(), extra_end)

                title_part = re.split(r"\s*/\s*|\n|\s+(?=작사|작곡|편곡|피처링|믹스|믹싱|마스터|믹마)", rest)[0].strip()
                cleaned_badges, is_title_trk, explicit_flag = _strip_track_badges(title_part)
                title_norm = re.sub(r"\(\s*피처링\s+([^\)]+)\)", r"(feat. \1)", cleaned_badges)
                base_title, feats = _extract_feat_variants(title_norm)
                kr_part, en_part = _split_bilingual_title(base_title)
                ts, te = _find_span(raw_text, kr_part, m.start(2))

                tr = TrackMetadata(
                    disc_no=1,
                    track_no=tno,
                    is_title_track=is_title_trk,
                    is_instrumental=bool(re.search(r"\binst\.?\b|\binstrumental\b|연주곡", cleaned_badges, re.I)),
                    explicit=explicit_flag or "NOT_EXPLICIT",  # type: ignore[arg-type]
                    title_kr=_make_field(kr_part, raw_text, ts, te),
                )
                if en_part:
                    ens, ene = _find_span(raw_text, en_part, m.start(2))
                    tr.title_en = _make_field(en_part, raw_text, ens, ene)
                if feats:
                    tr.featured_artists = _make_field(feats, raw_text, m.start(2), m.start(2) + len(title_part))

                self._extract_english_credits(block_txt, raw_text, m.start(), tr)
                self._extract_korean_credits(block_txt, raw_text, m.start(), tr, album)
                self._extract_track_extras(block_txt, raw_text, m.start(), tr)
                tracks.append(tr)

        # 5b. Conversational multi-track fallback (e.g. "1번은 그냥 인트로(Inst.)고 2번이 타이틀 불면증임 (feat. 릴보이)")
        if not tracks:
            conv_pat = re.compile(
                r"(\d{1,2})\s*번(?:째|\s*트랙)?\s*(?:은|는|이|가)\s+([^\n]+?)(?=(?:\s+\d{1,2}\s*번(?:째|\s*트랙)?\s*(?:은|는|이|가)|\n|$))"
            )
            for cm in conv_pat.finditer(work_text):
                tno = int(cm.group(1))
                seg = cm.group(2).strip()
                if re.match(r"^(?:19금|AI\b)", seg, re.I):
                    continue
                mark_used(cm.start(), cm.end())
                is_title_trk = bool(re.search(r"타이틀", seg))
                seg_clean = re.sub(r"^(?:그냥|아마)\s+", "", seg)
                seg_clean = re.sub(r"(?:^|\s)타이틀(?:곡)?\s+", " ", seg_clean).strip()
                base_with_feats, feats = _extract_feat_variants(seg_clean)
                base_clean = re.sub(r"(?:이고|고|이야|임|예요|에요)(?=\s|$)", "", base_with_feats).strip()
                base_clean = re.sub(r"\s+", " ", base_clean).strip()
                is_inst = bool(re.search(r"\binst\.?\b|\binstrumental\b|연주곡|인트로", base_clean, re.I))
                ts, te = _find_span(raw_text, base_clean, cm.start(2))
                tr = TrackMetadata(
                    disc_no=1,
                    track_no=tno,
                    is_title_track=is_title_trk,
                    is_instrumental=is_inst,
                    title_kr=_make_field(base_clean or seg_clean, raw_text, ts, te, mode="INFERRED", confidence=0.8),
                )
                if feats:
                    tr.featured_artists = _make_field(feats, raw_text, cm.start(2), cm.end(2))
                tracks.append(tr)
            if tracks:
                non_inst_targets = [t for t in tracks if not t.is_instrumental] or tracks
                for t in non_inst_targets:
                    self._extract_korean_credits(work_text, raw_text, 0, t, album)

        # 5b2. Bulleted unnumbered tracklist after "트랙리스트:" / "Tracklist:" header
        if not tracks:
            tl_hdr = re.search(r"(?im)^[ \t]*(?:트랙\s*리스트|track\s*list|수록곡)[ \t]*[:：]?[ \t]*$", pre_lyrics_raw)
            if tl_hdr:
                tl_sec = pre_lyrics_raw[tl_hdr.end() :]
                tl_offset = tl_hdr.end()
                mark_used(tl_hdr.start(), tl_hdr.end())
                bullet_items = list(re.finditer(r"(?m)^[ \t]*[-*•][ \t]+([^\n]+)$", tl_sec))
                for idx, bm in enumerate(bullet_items):
                    b_start = tl_offset + bm.start()
                    b_end = tl_offset + bullet_items[idx + 1].start() if idx + 1 < len(bullet_items) else len(pre_lyrics_raw)
                    sub_block = pre_lyrics_raw[b_start:b_end]
                    mark_used(b_start, b_end)
                    raw_t = bm.group(1).strip()
                    cleaned_badges, is_title_trk, explicit_flag = _strip_track_badges(raw_t)
                    base_with_bi, feats = _extract_feat_variants(cleaned_badges)
                    title_kr_part, title_en_part = _split_bilingual_title(base_with_bi)
                    ts, te = _find_span(raw_text, title_kr_part, tl_offset + bm.start(1))
                    tr = TrackMetadata(
                        disc_no=resolve_disc_no(b_start),
                        track_no=idx + 1,
                        is_title_track=is_title_trk,
                        is_instrumental=bool(re.search(r"\binst\.?\b|\binstrumental\b|\bmr\b|연주곡|반주", cleaned_badges, re.I)),
                        explicit=explicit_flag or "NOT_EXPLICIT",  # type: ignore[arg-type]
                        title_kr=_make_field(title_kr_part, raw_text, ts, te),
                    )
                    if title_en_part:
                        ens, ene = _find_span(raw_text, title_en_part, tl_offset + bm.start(1))
                        tr.title_en = _make_field(title_en_part, raw_text, ens, ene)
                    if feats:
                        tr.featured_artists = _make_field(feats, raw_text, tl_offset + bm.start(1), tl_offset + bm.end(1))
                    self._extract_english_credits(sub_block, raw_text, b_start, tr)
                    self._extract_korean_credits(sub_block, raw_text, b_start, tr, album)
                    self._extract_track_extras(sub_block, raw_text, b_start, tr)
                    tracks.append(tr)

        # 5b3. Merge tabular tracks (CSV/TSV/XLSX) if any exist alongside or instead of text tracklists
        tabular_tracks = _parse_tabular_tracks(work_text, raw_text)
        if tabular_tracks:
            tracks.extend(tabular_tracks)
        if tracks:
            tracks = _merge_duplicate_tracks(tracks)

        # 5c. Single-track prose fallback (e.g. 1-2 sentence single release memo without "1." header)
        if not tracks and (
            album.title_kr.mode != "MISSING"
            or re.search(r"(?:작사|작곡|편곡|프로듀|믹스|믹마)", work_text)
        ):
            t_title = album.title_kr.value or "Untitled Track"
            tr = TrackMetadata(
                disc_no=1,
                track_no=1,
                is_title_track=True,
                title_kr=ExtractedField[str](
                    value=t_title,
                    source_quote=album.title_kr.source_quote,
                    char_start=album.title_kr.char_start,
                    char_end=album.title_kr.char_end,
                    mode="INFERRED",
                    confidence=0.75,
                ),
            )
            if album.title_en.value:
                tr.title_en = album.title_en.model_copy(deep=True)
            self._extract_english_credits(work_text, raw_text, 0, tr)
            self._extract_korean_credits(work_text, raw_text, 0, tr, album)
            self._extract_track_extras(work_text, raw_text, 0, tr)
            tracks.append(tr)

        # Apply standalone "타이틀곡: ..." hint (e.g. "타이틀곡: 2번 새벽버스")
        if title_track_hint and tracks:
            m_tnum = re.search(r"(\d{1,2})\s*번?", title_track_hint)
            matched_title = False
            if m_tnum:
                target_no = int(m_tnum.group(1))
                for t in tracks:
                    if t.track_no == target_no:
                        t.is_title_track = True
                        matched_title = True
                    else:
                        t.is_title_track = False
            if not matched_title:
                norm_hint = re.sub(r"\s+", "", title_track_hint.lower())
                for t in tracks:
                    tk = re.sub(r"\s+", "", (t.title_kr.value or "").lower())
                    if tk and tk in norm_hint:
                        t.is_title_track = True
                    else:
                        t.is_title_track = False

        # Infer album primary artists if still missing
        if album.primary_artists.mode == "MISSING" and tracks:
            first_writers = tracks[0].lyricist.value or []
            if first_writers:
                album.primary_artists = ExtractedField[list[str]](
                    value=[first_writers[0]],
                    source_quote=tracks[0].lyricist.source_quote,
                    char_start=tracks[0].lyricist.char_start,
                    char_end=tracks[0].lyricist.char_end,
                    mode="INFERRED",
                    confidence=0.6,
                )

        # Propagate album primary_artists down to tracks
        if album.primary_artists.value:
            for tr in tracks:
                if tr.primary_artists.mode == "MISSING":
                    tr.primary_artists = ExtractedField[list[str]](
                        value=list(album.primary_artists.value),
                        source_quote=album.primary_artists.source_quote,
                        char_start=album.primary_artists.char_start,
                        char_end=album.primary_artists.char_end,
                        mode="INFERRED",
                        confidence=0.8,
                    )

        # Infer album type if missing
        if album.album_type.mode == "MISSING" and tracks:
            title_hint = f"{album.title_kr.value or ''} {album.title_en.value or ''}"
            if re.search(r"\bEP\b|미니", title_hint, re.I):
                inferred_type = "EP"
            elif re.search(r"정규|\bLP\b", title_hint, re.I):
                inferred_type = "정규"
            else:
                n_tracks = len(tracks)
                inferred_type = "싱글" if n_tracks <= 3 else ("미니" if n_tracks <= 6 else "정규")
            album.album_type = ExtractedField[str](
                value=inferred_type,
                mode="INFERRED",
                confidence=0.75,
            )

        # Infer explicit from informal memo ("19금 아님" vs track/album-level "19금")
        if re.search(r"19금\s*아님|비\s*19금", work_text):
            for tr in tracks:
                tr.explicit = "NOT_EXPLICIT"
        else:
            # Track-specific mentions like "2번 트랙 19금"
            for m_exp in re.finditer(r"(\d{1,2})\s*번\s*(?:트랙|곡)?[^\n]*?(?:19금|청불|explicit|욕(?:설)?\s*(?:좀\s*)?있)", work_text, re.I):
                tno = int(m_exp.group(1))
                for tr in tracks:
                    if tr.track_no == tno:
                        tr.explicit = "EXPLICIT"
            if re.search(r"(?:전체|전곡)\s*19금", work_text):
                for tr in tracks:
                    tr.explicit = "EXPLICIT"

        # Risk gates & track-level YouTube AI hints from memo
        self._apply_risk_and_ai_hints(work_text, risk_gates, tracks)

        # Inline lyrics section fallback mapping
        if inline_lyrics_block and tracks:
            self._attach_inline_lyrics(tracks, inline_lyrics_block)

        # 6. Attach lyrics_files by track number or title match
        if lyrics_files and tracks:
            self._attach_lyrics_files(tracks, lyrics_files)

        # 7. Default first track as title track if none marked
        if tracks and not any(tr.is_title_track for tr in tracks):
            tracks[0].is_title_track = True

        # 8. Collect unmapped spans from lines not covered by used_ranges
        unmapped = self._collect_unmapped_spans(work_text, used_ranges)

        return CanonicalRelease(
            album=album,
            tracks=tracks,
            risk_gates=risk_gates,
            unmapped_spans=unmapped,
            raw_memo=raw_text,
        )

    @staticmethod
    def _extract_english_credits(
        sub_block: str,
        raw_text: str,
        block_start: int,
        tr: TrackMetadata,
    ) -> None:
        stop_en = r"(?=[ \t]*(?:/|\n|$|\b(?:Prod(?:uced)?|Lyrics|Written|Composed|Music|Arranged|Arrange|Mixed|Mix|Mastered|Master)\b))"
        prefix = r"(?:^[ \t]*|(?<=-\s)|(?<=/\s)|(?<=/))"
        by_or_colon = r"(?:[ \t]+by[ \t]*[:：]?[ \t]*|[ \t]*[:：.][ \t]*)"

        prod_m = re.search(rf"(?im){prefix}Prod(?:uced)?{by_or_colon}([^\n/]+?){stop_en}", sub_block)
        if not prod_m:
            prod_m = re.search(r"\(\s*Prod(?:uced)?\.?(?:\s+by)?[ \t]+([^\)\n]+?)\s*\)", sub_block, re.I)
        if prod_m:
            ps, pe = _find_span(raw_text, prod_m.group(1).strip(), block_start)
            p_names = _split_names(prod_m.group(1))
            tr.producer = _make_field(p_names, raw_text, ps, pe)
            if tr.composer.mode == "MISSING":
                tr.composer = _make_field(p_names, raw_text, ps, pe, mode="INFERRED", confidence=0.85)
            if tr.arranger.mode == "MISSING":
                tr.arranger = _make_field(p_names, raw_text, ps, pe, mode="INFERRED", confidence=0.85)

        lc_m = re.search(rf"(?im){prefix}(?:Written|Lyrics)\s*(?:&|and|/)\s*(?:Composed|Music){by_or_colon}([^\n/]+?){stop_en}", sub_block)
        if lc_m:
            ls, le = _find_span(raw_text, lc_m.group(1).strip(), block_start)
            names = _split_names(lc_m.group(1))
            tr.lyricist = _make_field(names, raw_text, ls, le)
            tr.composer = _make_field(names, raw_text, ls, le)
        else:
            writ_m = re.search(rf"(?im){prefix}(?:Written|Lyrics){by_or_colon}([^\n/]+?){stop_en}", sub_block)
            if writ_m:
                ws, we = _find_span(raw_text, writ_m.group(1).strip(), block_start)
                tr.lyricist = _make_field(_split_names(writ_m.group(1)), raw_text, ws, we)

            comp_m = re.search(rf"(?im){prefix}(?:Composed|Music){by_or_colon}([^\n/]+?){stop_en}", sub_block)
            if comp_m:
                cs, ce = _find_span(raw_text, comp_m.group(1).strip(), block_start)
                tr.composer = _make_field(_split_names(comp_m.group(1)), raw_text, cs, ce)

        arr_m = re.search(rf"(?im){prefix}(?:Prod\.?\s*/\s*)?(?:Arranged|Arrange){by_or_colon}([^\n/]+?){stop_en}", sub_block)
        if arr_m:
            ars, are = _find_span(raw_text, arr_m.group(1).strip(), block_start)
            tr.arranger = _make_field(_split_names(arr_m.group(1)), raw_text, ars, are)

        mm_m = re.search(rf"(?im){prefix}(?:Mixing|Mixed|Mix)\s*(?:&|and|/)\s*(?:Mastering|Mastered|Master){by_or_colon}([^\n/]+?){stop_en}", sub_block)
        if mm_m:
            ms, me = _find_span(raw_text, mm_m.group(1).strip(), block_start)
            names = _split_names(mm_m.group(1))
            tr.mixer = _make_field(names, raw_text, ms, me)
            tr.masterer = _make_field(names, raw_text, ms, me)
        else:
            mix_m = re.search(rf"(?im){prefix}(?:Mixing|Mixed|Mix){by_or_colon}([^\n/]+?){stop_en}", sub_block)
            if mix_m:
                ms, me = _find_span(raw_text, mix_m.group(1).strip(), block_start)
                tr.mixer = _make_field(_split_names(mix_m.group(1)), raw_text, ms, me)
            mast_m = re.search(rf"(?im){prefix}(?:Mastering|Mastered|Master){by_or_colon}([^\n/]+?){stop_en}", sub_block)
            if mast_m:
                ms, me = _find_span(raw_text, mast_m.group(1).strip(), block_start)
                tr.masterer = _make_field(_split_names(mast_m.group(1)), raw_text, ms, me)

    @staticmethod
    def _extract_track_extras(
        sub_block: str,
        raw_text: str,
        block_start: int,
        tr: TrackMetadata,
    ) -> None:
        m_feat = re.search(r"(?im)^[ \t]*(?:피처링|feat\.?)[ \t]*[:：][ \t]*([^\n]+)", sub_block)
        if m_feat and tr.featured_artists.mode == "MISSING":
            fs, fe = _find_span(raw_text, m_feat.group(1).strip(), block_start)
            tr.featured_artists = _make_field(_split_names(m_feat.group(1)), raw_text, fs, fe)

        m_isrc = re.search(r"(?im)\bISRC\b(?:\s*코드)?[ \t]*[:：]?[ \t]*([A-Z]{2}-?[A-Z0-9]{3}-?\d{2}-?\d{5})", sub_block)
        if m_isrc and tr.isrc.mode == "MISSING":
            code = m_isrc.group(1).upper()
            cs, ce = _find_span(raw_text, m_isrc.group(1), block_start)
            tr.isrc = _make_field(code, raw_text, cs, ce)

    def _extract_korean_credits(
        self,
        block_txt: str,
        raw_text: str,
        search_from: int,
        tr: TrackMetadata,
        album: AlbumMetadata,
    ) -> None:
        artist_fallback = (album.primary_artists.value or ["나 (실명 확인 필요)"])[0]
        stop_tokens = r"(?<![A-Za-z가-힣0-9])(?:작사|작곡|작/?편곡|편곡|프로듀|믹스|믹싱|마스터|믹마|리릭|컴포즈|어레인지|피처링|ISRC|비트)"

        compound_rules: list[tuple[str, list[str]]] = [
            (r"작사[ \t]*[·・/,&]?[ \t]*작곡[ \t]*[·・/,&]?[ \t]*편곡", ["lyricist", "composer", "arranger"]),
            (r"작사[ \t]*[·・/,&]?[ \t]*작곡", ["lyricist", "composer"]),
            (r"작[ \t]*[·・/,&]?[ \t]*편곡", ["composer", "arranger"]),
            (r"믹스[ \t]*[·・/,&]?[ \t]*마스터(?:링)?|믹마", ["mixer", "masterer"]),
            (r"작사(?:자|가)?|리릭(?:스)?", ["lyricist"]),
            (r"작곡(?:자|가)?|컴포즈", ["composer"]),
            (r"편곡(?:자|가)?|어레인지", ["arranger"]),
            (r"프로듀(?:서|싱)", ["producer"]),
            (r"믹싱|믹스", ["mixer"]),
            (r"마스터링|마스터", ["masterer"]),
        ]

        # Match role label followed by "(val)" OR separator/space (or newline) and values
        for label_pat, attrs in compound_rules:
            pat = re.compile(
                rf"(?:^|(?<=[\s/,]))(?:{label_pat})(?:은|는)?(?:"
                rf"[ \t]*\(\s*([^\)\n]+?)\s*\)"
                rf"|(?:[ \t]*[:：][ \t]*(?:\n[ \t]*)?|[ \t]*\n[ \t]*(?!{stop_tokens})|[ \t]+)([^\n/|]+?(?:[ \t]*,[ \t]*(?!{stop_tokens})[^\n/|]+?)*)(?=[ \t]*(?:/|\||\n|$|,?[ \t]*{stop_tokens}))"
                rf")",
                re.M,
            )
            for m in pat.finditer(block_txt):
                raw_grp = m.group(1) if m.group(1) is not None else m.group(2)
                raw_val = (raw_grp or "").strip().rstrip(",|").strip()
                if not raw_val or re.match(r"^(?:리스|타입|유튜브|없음|instrumental\b|n/?a\b)", raw_val, re.I):
                    continue
                s, e = _find_span(raw_text, raw_val, search_from)
                names = _split_names(raw_val)
                if not names:
                    continue
                resolved: list[str] = []
                mode = "EXPLICIT"
                conf = 0.95
                for n in names:
                    if n in ("나", "본인", "저"):
                        resolved.append(artist_fallback)
                        mode = "INFERRED"
                        conf = 0.65
                    else:
                        resolved.append(n)
                for attr in attrs:
                    existing: ExtractedField = getattr(tr, attr)
                    if existing.mode == "EXPLICIT" and existing.value:
                        if attr == "composer" and resolved != existing.value:
                            merged_vals = list(dict.fromkeys([*existing.value, *resolved]))
                            setattr(tr, attr, _make_field(merged_vals, raw_text, existing.char_start, e or existing.char_end, mode="EXPLICIT", confidence=0.95))
                        continue
                    setattr(tr, attr, _make_field(list(resolved), raw_text, s, e, mode=mode, confidence=conf))
                    if attr == "producer":
                        if tr.composer.mode == "MISSING":
                            tr.composer = _make_field(list(resolved), raw_text, s, e, mode="INFERRED", confidence=0.85)
                        if tr.arranger.mode == "MISSING":
                            tr.arranger = _make_field(list(resolved), raw_text, s, e, mode="INFERRED", confidence=0.85)

    @staticmethod
    def _apply_risk_and_ai_hints(
        work_text: str,
        risk_gates: RiskGates,
        tracks: list[TrackMetadata],
    ) -> None:
        if re.search(r"리스\s*비트|타입\s*비트|type\s*beat|비독점\s*비트|리스\s*함", work_text, re.I):
            risk_gates.uses_leased_beat_or_nonexclusive_sample = True
        if re.search(r"(?:content\s*id|cid)\s*(?:등록\s*)?(?:제외|안\s*함|미등록|금지|꺼|off)", work_text, re.I):
            risk_gates.youtube_content_id = False

        # Track-level AI disclosure hints
        if re.search(r"(?:전\s*트랙|전체)\s*(?:생성형\s*)?AI\s*미사용", work_text, re.I):
            for tr in tracks:
                tr.ai_disclosure = TrackAIDisclosure(used_ai=False)
            return

        for m_ai in re.finditer(r"(\d{1,2})\s*번\s*(?:트랙|곡)?[^\n]*?AI[^\n]*", work_text, re.I):
            tno = int(m_ai.group(1))
            line_txt = m_ai.group(0)
            if re.search(r"미사용|안\s*씀|없음", line_txt):
                disc = TrackAIDisclosure(used_ai=False)
            elif re.search(r"전체\s*AI|100%\s*AI|완전\s*AI", line_txt, re.I):
                disc = TrackAIDisclosure(
                    used_ai=True,
                    composition="AI",
                    arrangement="AI",
                    lyrics="AI",
                    vocal="AI",
                )
            else:
                disc = TrackAIDisclosure(
                    used_ai=True,
                    composition="HUMAN_AND_AI" if re.search(r"작곡", line_txt) else "HUMAN",
                    arrangement="HUMAN_AND_AI" if re.search(r"반주|편곡|비트|일부", line_txt) else "HUMAN",
                    lyrics="HUMAN_AND_AI" if re.search(r"작사|가사", line_txt) else "HUMAN",
                    vocal="HUMAN_AND_AI" if re.search(r"보컬|가창", line_txt) else "HUMAN",
                )
            for tr in tracks:
                if tr.track_no == tno:
                    tr.ai_disclosure = disc

    @staticmethod
    def _attach_inline_lyrics(tracks: list[TrackMetadata], lyrics_block: str) -> None:
        if not lyrics_block.strip() or not tracks:
            return
        sec_pat = re.compile(r"(?m)^[ \t]*(?:[-–—]{2,}|#{2,}|<|\[)?[ \t]*(\d{1,2})[.)][ \t]+([^\n]+)$")
        matches = list(sec_pat.finditer(lyrics_block))
        if matches:
            for idx, m in enumerate(matches):
                tno = int(m.group(1))
                start = m.end()
                end = matches[idx + 1].start() if idx + 1 < len(matches) else len(lyrics_block)
                body = lyrics_block[start:end].strip()
                if not body:
                    continue
                for tr in tracks:
                    if tr.track_no == tno and tr.lyrics.mode == "MISSING":
                        tr.lyrics = ExtractedField[str](value=body, source_quote="inline-lyrics", mode="EXPLICIT", confidence=0.95)
                        break
        elif len(tracks) == 1 and tracks[0].lyrics.mode == "MISSING":
            tracks[0].lyrics = ExtractedField[str](value=lyrics_block.strip(), source_quote="inline-lyrics", mode="EXPLICIT", confidence=0.9)

    @staticmethod
    def _attach_lyrics_files(tracks: list[TrackMetadata], lyrics_files: dict[str, str]) -> None:
        def norm_match(s: str) -> str:
            base, _ = extract_feat_from_title(s)
            cleaned = re.sub(r"\.(txt|md)$", "", base, flags=re.I)
            cleaned = re.sub(r"\(\s*(?:inst\.?|instrumental|타이틀곡?|title)\s*\)", "", cleaned, flags=re.I)
            return re.sub(r"[^0-9a-z가-힣]+", "", cleaned.lower())

        attached_tracks: set[int] = set()
        remaining_files: dict[str, str] = dict(lyrics_files)

        def bind(track_idx: int, fname: str, content: str) -> None:
            tr = tracks[track_idx]
            tr.lyrics = ExtractedField[str](
                value=content,
                source_quote=fname,
                mode="EXPLICIT",
                confidence=1.0,
            )
            if "가사 없음" in content:
                tr.is_instrumental = True
            attached_tracks.add(track_idx)
            remaining_files.pop(fname, None)

        # Pass 0: Multi-track combined lyrics file (e.g. 전체가사.txt with "--- 1. Title ---" sections)
        multi_sec_pat = re.compile(r"(?m)^[ \t]*(?:[-–—]{2,}|#{2,}|<|\[)?[ \t]*(\d{1,2})[.)][ \t]+([^\n]+)$")
        for fname, content in list(remaining_files.items()):
            sec_matches = list(multi_sec_pat.finditer(content))
            if len(sec_matches) >= 2:
                RuleMemoParser._attach_inline_lyrics(tracks, content)
                for i, tr in enumerate(tracks):
                    if tr.lyrics.mode != "MISSING":
                        attached_tracks.add(i)
                remaining_files.pop(fname, None)

        # Pass 0b: Multi-track lyrics separated by "*** Title ***"
        star_sec_pat = re.compile(r"(?m)^[ \t]*\*{2,}[ \t]*([^\n*]+?)[ \t]*\*{2,}[ \t]*$")
        for fname, content in list(remaining_files.items()):
            s_matches = list(star_sec_pat.finditer(content))
            if s_matches:
                matched_any = False
                for idx, m in enumerate(s_matches):
                    hdr_title = norm_match(m.group(1))
                    start = m.end()
                    end = s_matches[idx + 1].start() if idx + 1 < len(s_matches) else len(content)
                    body = content[start:end].strip()
                    if not body or not hdr_title:
                        continue
                    for ti, tr in enumerate(tracks):
                        if ti in attached_tracks:
                            continue
                        t_kr = norm_match(tr.title_kr.value or "")
                        t_en = norm_match(tr.title_en.value or "")
                        if (t_kr and (hdr_title in t_kr or t_kr in hdr_title)) or (t_en and (hdr_title in t_en or t_en in hdr_title)):
                            bind(ti, fname, body)
                            matched_any = True
                            break
                if matched_any:
                    remaining_files.pop(fname, None)

        # Pass 1: Track number in filename
        for fname, content in list(remaining_files.items()):
            num_m = re.match(r"^\s*(?:트랙|track|no\.?)?\s*0?(\d{1,2})(?:\s*(?:번|트랙)?[.\s_\-])", fname, re.I)
            if not num_m:
                num_m = re.match(r"^\s*0?(\d{1,2})번트랙", fname, re.I)
            if num_m:
                tno = int(num_m.group(1))
                idx = next((i for i, t in enumerate(tracks) if t.track_no == tno and i not in attached_tracks), None)
                if idx is not None:
                    bind(idx, fname, content)

        # Pass 2: Normalized base title substring in filename
        for fname, content in list(remaining_files.items()):
            fn_norm = norm_match(fname)
            if not fn_norm:
                continue
            for idx, tr in enumerate(tracks):
                if idx in attached_tracks:
                    continue
                base_kr, _ = extract_feat_from_title(tr.title_kr.value or "")
                base_en, _ = extract_feat_from_title(tr.title_en.value or "")
                t_norms = [norm_match(x) for x in (base_kr, base_en) if x]
                if any(tn and len(tn) >= 2 and tn in fn_norm for tn in t_norms):
                    bind(idx, fname, content)
                    break

        # Pass 2.5: RapidFuzz fuzzy filename-to-title match
        if remaining_files and len(attached_tracks) < len(tracks):
            try:
                from rapidfuzz import fuzz as rf_fuzz
            except ImportError:
                rf_fuzz = None
            if rf_fuzz is not None:
                scored_pairs: list[tuple[float, int, str, str]] = []
                for fname, content in remaining_files.items():
                    fn_stripped = re.sub(r"(?:가사|노랫말|최종본?|수정본?|완본|lyrics?)", "", fname, flags=re.I)
                    fn_norm = norm_match(fn_stripped)
                    if len(fn_norm) < 2:
                        continue
                    for idx, tr in enumerate(tracks):
                        if idx in attached_tracks or tr.is_instrumental:
                            continue
                        base_kr, _ = extract_feat_from_title(tr.title_kr.value or "")
                        base_en, _ = extract_feat_from_title(tr.title_en.value or "")
                        for title_cand in (base_kr, base_en):
                            tn = norm_match(title_cand)
                            if len(tn) < 2:
                                continue
                            ratio = float(rf_fuzz.ratio(fn_norm, tn))
                            if ratio >= 78.0:
                                scored_pairs.append((ratio, idx, fname, content))
                scored_pairs.sort(key=lambda x: x[0], reverse=True)
                for _, idx, fname, content in scored_pairs:
                    if idx not in attached_tracks and fname in remaining_files:
                        bind(idx, fname, content)

        # Pass 3: Normalized base title inside lyrics body text
        for fname, content in list(remaining_files.items()):
            body_norm = norm_match(content)
            if not body_norm:
                continue
            for idx, tr in enumerate(tracks):
                if idx in attached_tracks:
                    continue
                base_kr, _ = extract_feat_from_title(tr.title_kr.value or "")
                base_en, _ = extract_feat_from_title(tr.title_en.value or "")
                t_norms = [norm_match(x) for x in (base_kr, base_en) if x]
                if any(tn and len(tn) >= 3 and tn in body_norm for tn in t_norms):
                    bind(idx, fname, content)
                    break

        # Pass 4: Unique leftover 1:1 non-instrumental track & non-empty lyrics file
        unattached_non_inst = [i for i, t in enumerate(tracks) if i not in attached_tracks and not t.is_instrumental]
        non_empty_left = [(fn, ct) for fn, ct in remaining_files.items() if ct.strip()]
        if len(unattached_non_inst) == 1 and len(non_empty_left) == 1:
            bind(unattached_non_inst[0], non_empty_left[0][0], non_empty_left[0][1])

    @staticmethod
    def _collect_unmapped_spans(
        raw_text: str, used_ranges: list[tuple[int, int]]
    ) -> list[UnmappedSpan]:
        if not raw_text:
            return []
        sorted_r = sorted(used_ranges)
        merged: list[tuple[int, int]] = []
        for s, e in sorted_r:
            if not merged or s > merged[-1][1]:
                merged.append((s, e))
            else:
                merged[-1] = (merged[-1][0], max(merged[-1][1], e))

        unmapped: list[UnmappedSpan] = []
        for line_m in re.finditer(r"[^\n]+", raw_text):
            ls, le = line_m.start(), line_m.end()
            line_txt = line_m.group(0).strip()
            if not line_txt:
                continue
            covered = 0
            for us, ue in merged:
                ov = max(0, min(le, ue) - max(ls, us))
                covered += ov
            if covered < len(line_txt) * 0.4:
                hint = None
                if "http" in line_txt or "@" in line_txt:
                    hint = "SNS/링크 정보"
                elif re.search(r"\d{1,2}월|\d{4}[.\-/]", line_txt):
                    hint = "일정/날짜 메모"
                unmapped.append(
                    UnmappedSpan(text=line_txt, char_start=ls, char_end=le, hint=hint)
                )
        return unmapped
