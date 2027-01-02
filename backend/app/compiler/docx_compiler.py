from __future__ import annotations

import hashlib
import io
import re
import zipfile
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from typing import Any, Optional

from app.compiler.char_ngram_matcher import match_header_char_ngram
from app.compiler.ooxml_reader import (
    ParsedCell,
    ParsedSheet,
    ParsedWorkbook,
    make_cell_ref,
    read_zip_entry_bounded,
)
from app.compiler.romanizer import has_hangul, romanize_korean, romanize_person_name
from app.compiler.web_portal_cards import format_melon_credit_block
from app.dictionaries.synonyms import normalize_header
from app.qa.helpers import clean_lyrics, to_apple_title_case
from app.schemas.qa import CellSeverity, QAIssue
from app.schemas.release import CanonicalRelease, TargetMarket, derive_participants
from app.schemas.sheet import ColumnMapping, SheetCellPreview, SheetPreview

WORD_NS = "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
XML_NS = "http://www.w3.org/XML/1998/namespace"
W_PREFIX = f"{{{WORD_NS}}}"

SENSITIVE_PII_KEYWORDS = (
    "주민등록번호",
    "계좌번호",
    "통장",
    "예금주",
    "은행",
    "주소",
    "휴대폰",
    "핸드폰",
    "생년월일",
    "이메일",
    "사업자등록번호",
)

DOCX_KV_SYNONYMS: list[tuple[str, str]] = [
    ("영문 앨범명", "album.title_en"),
    ("앨범명(영문)", "album.title_en"),
    ("앨범명 (영문)", "album.title_en"),
    ("앨범명", "album.title_kr"),
    ("영문 아티스트명", "album.primary_artists_en"),
    ("아티스트명(영문)", "album.primary_artists_en"),
    ("아티스트명 (영문)", "album.primary_artists_en"),
    ("아티스트명", "album.primary_artists"),
    ("artists", "album.primary_artists"),
    ("타이틀곡", "album.title_track"),
    ("앨범타입", "album.album_type"),
    ("앨범유형", "album.album_type"),
    ("장르", "album.genre_primary"),
    ("발매시각", "album.release_time"),
    ("발매시간", "album.release_time"),
    ("발매일", "album.release_date"),
    ("영문 기획사명", "album.label_name_en"),
    ("제작사 (영문)", "album.label_name_en"),
    ("기획사 (영문)", "album.label_name_en"),
    ("기획사", "album.label_name"),
    ("제작사", "album.label_name"),
    ("레이블", "album.label_name"),
    ("인스타그램 id", "album.instagram_url"),
    ("인스타그램", "album.instagram_url"),
    ("아티스트 소개 글", "album.artist_bio"),
    ("아티스트 소개글", "album.artist_bio"),
]

PARTICIPANT_COL_SYNONYMS: list[tuple[str, str]] = [
    ("신규 아티스트 여부", "participants[].is_new"),
    ("신규여부", "participants[].is_new"),
    ("역할", "participants[].role"),
    ("아티스트 멜론 채널 url", "participants[].melon_url"),
    ("멜론 채널링크", "participants[].melon_url"),
    ("멜론 url", "participants[].melon_url"),
    ("스포티파이", "participants[].spotify_url"),
    ("애플뮤직", "participants[].apple_music_url"),
    ("유튜브뮤직", "participants[].youtube_music_url"),
    ("본명", "participants[].real_name"),
    ("아티스트명", "participants[].name"),
]

PARAGRAPH_PLACEHOLDERS: list[tuple[re.Pattern[str], str, str]] = [
    (re.compile(r"발매년도\.\s*발매월\.\s*발매일(?:자)?\.?"), "album.release_date_dotted", "계약/발매 기준일"),
    (re.compile(r"발매년\s+발매월\s+발매일"), "album.release_date_kr", "계약일/발매일"),
    (re.compile(r"권리자명\s*\(아티스트명\s*OR\s*회사명\)"), "album.rights_holder", "권리자명 (아티스트/회사)"),
    (re.compile(r"권리자명"), "album.rights_holder", "권리자명"),
]


@dataclass
class DocxSlot:
    ref: str
    row: int
    label: str
    mapped_key: str
    kind: str  # "table_cell" | "paragraph_placeholder"
    table_idx: Optional[int] = None
    row_idx: Optional[int] = None
    cell_idx: Optional[int] = None
    para_idx: Optional[int] = None
    placeholder_pattern: Optional[str] = None
    participant_idx: Optional[int] = None
    include_credits: bool = False
    existing_text: str = ""
    is_protected_pii: bool = False


def _cell_text(tc: ET.Element) -> str:
    paras = []
    for p in tc.findall(f"./{W_PREFIX}p"):
        t = "".join(x.text or "" for x in p.findall(f".//{W_PREFIX}t")).strip()
        if t:
            paras.append(t)
    return "\n".join(paras).strip()


def _para_text(p: ET.Element) -> str:
    return "".join(x.text or "" for x in p.findall(f".//{W_PREFIX}t")).strip()


def _is_sensitive_label(text: str) -> bool:
    low = normalize_header(text)
    return any(k in low for k in SENSITIVE_PII_KEYWORDS)


def _match_docx_kv_label(text: str) -> Optional[str]:
    if not text or _is_sensitive_label(text):
        return None
    norm = normalize_header(text)
    if not norm:
        return None
    for syn, key in DOCX_KV_SYNONYMS:
        if norm == syn:
            return key
    for syn, key in DOCX_KV_SYNONYMS:
        if len(syn) >= 3 and norm.startswith(syn):
            return key
    if norm in {"유형", "아티스트유형", "역할", "활동유형"}:
        return None
    ngram_hit = match_header_char_ngram(
        text,
        allow_levels={"album"},
        prefer_level="album",
        threshold=0.54,
    )
    if ngram_hit:
        key = ngram_hit[0]
        if key in ("album.type", "album.album_type") and not any(
            tok in norm for tok in ("앨범", "음반", "타입", "album", "type", "형태")
        ):
            return None
        return "album.album_type" if key == "album.type" else key
    return None


def _match_participant_col(text: str) -> Optional[str]:
    norm = normalize_header(text)
    if not norm:
        return None
    for syn, key in PARTICIPANT_COL_SYNONYMS:
        if syn in norm:
            return key
    ngram_hit = match_header_char_ngram(
        text,
        allow_levels={"participant"},
        prefer_level="participant",
        threshold=0.54,
    )
    if ngram_hit:
        return ngram_hit[0]
    return None


def _is_blank_or_prompt_cell(txt: str) -> bool:
    s = txt.strip()
    return s == "" or s == "@" or s == "-"


def _discover_docx_slots(xml_bytes: bytes) -> list[DocxSlot]:
    root = ET.fromstring(xml_bytes)
    body = root.find(f"{W_PREFIX}body")
    if body is None:
        return []

    slots: list[DocxSlot] = []
    grid_row = 1

    def next_ref() -> tuple[int, str]:
        nonlocal grid_row
        r = grid_row
        grid_row += 1
        return r, make_cell_ref(r, 2)

    t_idx = 0
    p_idx = 0
    seen_kv_keys: set[str] = set()

    for child in body:
        tag = child.tag
        if tag == f"{W_PREFIX}tbl":
            rows = child.findall(f"./{W_PREFIX}tr")
            row_texts = [[_cell_text(tc) for tc in tr.findall(f"./{W_PREFIX}tc")] for tr in rows]
            consumed_rows: set[int] = set()

            for r_i, cells in enumerate(row_texts):
                if r_i in consumed_rows:
                    continue

                # 1. Check multi-column table headers (Participant table OR Summary Album table)
                if len(cells) >= 2:
                    p_cols = {c_i: k for c_i, c_t in enumerate(cells) if (k := _match_participant_col(c_t))}
                    if len(p_cols) >= 2 and any("url" in k for k in p_cols.values()):
                        consumed_rows.add(r_i)
                        p_slot_idx = 0
                        for rr in range(r_i + 1, len(row_texts)):
                            rcells = row_texts[rr]
                            if len(rcells) < 2:
                                break
                            joined = " ".join(rcells).strip()
                            if "예시" in joined or "example" in joined.lower():
                                consumed_rows.add(rr)
                                continue
                            if any(rc.strip() for rc in rcells):
                                break
                            consumed_rows.add(rr)
                            for c_i, pkey in p_cols.items():
                                if c_i < len(rcells):
                                    r_num, ref = next_ref()
                                    slots.append(
                                        DocxSlot(
                                            ref=ref,
                                            row=r_num,
                                            label=f"참여자 {p_slot_idx + 1} ({cells[c_i].splitlines()[0]})",
                                            mapped_key=pkey,
                                            kind="table_cell",
                                            table_idx=t_idx,
                                            row_idx=rr,
                                            cell_idx=c_i,
                                            participant_idx=p_slot_idx,
                                        )
                                    )
                            p_slot_idx += 1
                        continue

                    alb_cols = {c_i: k for c_i, c_t in enumerate(cells) if (k := _match_docx_kv_label(c_t))}
                    if len(alb_cols) >= 2 and r_i + 1 < len(row_texts):
                        next_cells = row_texts[r_i + 1]
                        if len(next_cells) == len(cells):
                            consumed_rows.add(r_i)
                            consumed_rows.add(r_i + 1)
                            for c_i, akey in alb_cols.items():
                                if _is_blank_or_prompt_cell(next_cells[c_i]):
                                    r_num, ref = next_ref()
                                    slots.append(
                                        DocxSlot(
                                            ref=ref,
                                            row=r_num,
                                            label=cells[c_i].splitlines()[0],
                                            mapped_key=akey,
                                            kind="table_cell",
                                            table_idx=t_idx,
                                            row_idx=r_i + 1,
                                            cell_idx=c_i,
                                            existing_text=next_cells[c_i],
                                        )
                                    )
                            continue

                # 2. Section-header row above a 1-cell box row (Intro, Lyrics, Instagram, Artist Bio)
                if len(cells) == 1 and r_i + 1 < len(row_texts) and len(row_texts[r_i + 1]) == 1:
                    hdr = cells[0]
                    box = row_texts[r_i + 1][0]
                    hdr_norm = normalize_header(hdr)
                    box_key: Optional[str] = None
                    inc_credits = False
                    if any(k in hdr_norm for k in ("앨범 소개", "앨범소개", "보도자료", "앨범해설")):
                        box_key = "album.description"
                        inc_credits = "크레딧 포함" in hdr_norm
                    elif "아티스트 소개" in hdr_norm:
                        box_key = "album.artist_bio"
                    elif "가사" in hdr_norm and not hdr_norm.startswith("*"):
                        box_key = "tracks[].lyrics"
                    elif "인스타그램" in hdr_norm:
                        box_key = "album.instagram_url"

                    if box_key and _is_blank_or_prompt_cell(box):
                        consumed_rows.add(r_i)
                        consumed_rows.add(r_i + 1)
                        r_num, ref = next_ref()
                        slots.append(
                            DocxSlot(
                                ref=ref,
                                row=r_num,
                                label=hdr.splitlines()[0][:40],
                                mapped_key=box_key,
                                kind="table_cell",
                                table_idx=t_idx,
                                row_idx=r_i + 1,
                                cell_idx=0,
                                include_credits=inc_credits,
                                existing_text=box,
                            )
                        )
                        continue

                # 3. Horizontal KV pairs inside row (supports 2-col, 3-col with hint, 4-col paired)
                for c_i in range(0, len(cells) - 1):
                    lbl = cells[c_i]
                    val = cells[c_i + 1]
                    if not lbl or not _is_blank_or_prompt_cell(val):
                        continue
                    if _is_sensitive_label(lbl):
                        continue
                    akey = _match_docx_kv_label(lbl)
                    if akey and akey not in seen_kv_keys:
                        seen_kv_keys.add(akey)
                        r_num, ref = next_ref()
                        slots.append(
                            DocxSlot(
                                ref=ref,
                                row=r_num,
                                label=lbl.splitlines()[0][:40],
                                mapped_key=akey,
                                kind="table_cell",
                                table_idx=t_idx,
                                row_idx=r_i,
                                cell_idx=c_i + 1,
                                existing_text=val,
                            )
                        )

            t_idx += 1
        elif tag == f"{W_PREFIX}p":
            ptxt = _para_text(child)
            if ptxt:
                for pat, mkey, lbl in PARAGRAPH_PLACEHOLDERS:
                    if pat.search(ptxt):
                        r_num, ref = next_ref()
                        slots.append(
                            DocxSlot(
                                ref=ref,
                                row=r_num,
                                label=lbl,
                                mapped_key=mkey,
                                kind="paragraph_placeholder",
                                para_idx=p_idx,
                                placeholder_pattern=pat.pattern,
                                existing_text=ptxt,
                            )
                        )
                        break
            p_idx += 1

    return slots


def read_docx_workbook(raw_bytes: bytes) -> ParsedWorkbook:
    with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as z:
        doc_bytes = z.read("word/document.xml")

    slots = _discover_docx_slots(doc_bytes)
    sheet = ParsedSheet(name="Word 문서 양식", xml_path="word/document.xml")
    sheet.cells["A1"] = ParsedCell(ref="A1", row=1, col=1, value="항목 / 라벨")
    sheet.cells["B1"] = ParsedCell(ref="B1", row=1, col=2, value="자동 기입 값")
    sheet.max_col = 2
    sheet.max_row = max(2, len(slots) + 1)

    targets: dict[str, dict[str, Any]] = {}
    sig_parts: list[str] = ["DOCX"]
    for idx, sl in enumerate(slots):
        r = idx + 2
        sl.row = r
        sl.ref = make_cell_ref(r, 2)
        l_ref = make_cell_ref(r, 1)
        sheet.cells[l_ref] = ParsedCell(ref=l_ref, row=r, col=1, value=sl.label)
        sheet.cells[sl.ref] = ParsedCell(ref=sl.ref, row=r, col=2, value=sl.existing_text)
        targets[sl.ref] = {
            "ref": sl.ref,
            "row": sl.row,
            "label": sl.label,
            "mapped_key": sl.mapped_key,
            "kind": sl.kind,
            "table_idx": sl.table_idx,
            "row_idx": sl.row_idx,
            "cell_idx": sl.cell_idx,
            "para_idx": sl.para_idx,
            "placeholder_pattern": sl.placeholder_pattern,
            "participant_idx": sl.participant_idx,
            "include_credits": sl.include_credits,
            "existing_text": sl.existing_text,
        }
        sig_parts.append(f"{sl.kind}:{sl.label}:{sl.mapped_key}")

    fp = hashlib.sha256("\n".join(sig_parts).encode("utf-8")).hexdigest()[:16]
    sheet.docx_targets = targets
    return ParsedWorkbook(
        file_format="docx",
        sheets=[sheet],
        template_fingerprint=fp,
        raw_bytes=raw_bytes,
    )


def _format_kr_date(date_str: str, dotted: bool = False) -> str:
    m = re.match(r"^\s*(\d{4})[-./](\d{1,2})[-./](\d{1,2})", date_str.strip())
    if not m:
        return date_str
    y, mo, d = m.group(1), int(m.group(2)), int(m.group(3))
    if dotted:
        return f"{y}. {mo:02d}. {d:02d}."
    return f"{y}년 {mo:02d}월 {d:02d}일"


def _resolve_docx_slot_value(
    slot: dict[str, Any],
    release: CanonicalRelease,
    target_market: TargetMarket,
) -> Optional[str]:
    key = str(slot["mapped_key"])
    a = release.album

    if key == "album.title_kr":
        return a.title_kr.value or a.title_en.value
    if key == "album.title_en":
        v = a.title_en.value or a.title_kr.value
        if v and has_hangul(v):
            v = romanize_korean(v)
        return to_apple_title_case(v) if v else None
    if key == "album.primary_artists":
        return ", ".join(a.primary_artists.value) if a.primary_artists.value else None
    if key == "album.primary_artists_en":
        val = a.primary_artists_en.value or a.primary_artists.value
        if not val:
            return None
        return ", ".join(romanize_person_name(x) if has_hangul(x) else x for x in val)
    if key == "album.title_track":
        titles = [
            (tr.title_kr.value or tr.title_en.value or "")
            for tr in release.tracks
            if tr.is_title_track and (tr.title_kr.value or tr.title_en.value)
        ]
        if not titles and release.tracks:
            first = release.tracks[0].title_kr.value or release.tracks[0].title_en.value or ""
            if first:
                titles = [first]
        return ", ".join(titles) if titles else None
    if key == "album.album_type":
        return a.album_type.value
    if key == "album.genre_primary":
        return a.genre_primary.value
    if key == "album.release_time":
        return a.release_time.value or "12:00"
    if key == "album.release_date":
        return a.release_date.value
    if key == "album.release_date_dotted":
        return _format_kr_date(a.release_date.value, dotted=True) if a.release_date.value else None
    if key == "album.release_date_kr":
        return _format_kr_date(a.release_date.value, dotted=False) if a.release_date.value else None
    if key == "album.rights_holder":
        if a.label_name.value:
            return a.label_name.value
        if a.primary_artists.value:
            return ", ".join(a.primary_artists.value)
        return None
    if key == "album.label_name":
        return a.label_name.value
    if key == "album.label_name_en":
        val = a.label_name_en.value or a.label_name.value
        return romanize_korean(val) if (val and has_hangul(val)) else val
    if key == "album.instagram_url":
        if not a.instagram_url.value:
            return None
        ig = a.instagram_url.value.strip()
        if slot.get("existing_text", "").strip() == "@":
            return ig if ig.startswith("@") else f"@{ig.lstrip('@')}"
        return ig
    if key == "album.artist_bio":
        return a.artist_bio.value
    if key == "album.description":
        desc = (a.description.value or "").strip()
        if slot.get("include_credits"):
            cred = format_melon_credit_block(release)
            if "[credit]" not in desc.lower() and cred:
                return f"{desc}\n\n{cred}".strip() if desc else cred
        return desc or None
    if key == "tracks[].lyrics":
        blocks: list[str] = []
        for tr in release.tracks:
            if tr.is_instrumental or not tr.lyrics.value:
                continue
            cleaned, _ = clean_lyrics(tr.lyrics.value)
            if cleaned.strip():
                title = tr.title_kr.value or tr.title_en.value or f"Track {tr.track_no}"
                blocks.append(f"{tr.track_no}. {title}\n{cleaned.strip()}")
        return "\n\n".join(blocks) if blocks else None
    if key.startswith("participants[]."):
        participants = derive_participants(release)
        p_idx = slot.get("participant_idx")
        if p_idx is None or not (0 <= p_idx < len(participants)):
            return None
        p = participants[p_idx]
        if key == "participants[].name":
            return p.name
        if key == "participants[].real_name":
            return p.real_name
        if key == "participants[].role":
            return p.role
        if key == "participants[].melon_url":
            return p.melon_url or "신규"
        if key == "participants[].spotify_url":
            return p.spotify_url or "신규"
        if key == "participants[].apple_music_url":
            return p.apple_music_url or "신규"
        if key == "participants[].youtube_music_url":
            return p.youtube_music_url or "신규"
    return None


def _extract_root_open_tag_and_ns(xml_bytes: bytes) -> tuple[str, dict[str, str]]:
    full_text = xml_bytes.decode("utf-8", errors="ignore")
    m = re.search(r"<w:document\b[^>]*>", full_text)
    open_tag = m.group(0) if m else f'<w:document xmlns:w="{WORD_NS}">'
    decls: dict[str, str] = {}
    for nm in re.finditer(r'xmlns(?::([A-Za-z0-9_\-]+))?=["\']([^"\']+)["\']', full_text):
        prefix = nm.group(1) or ""
        if prefix not in decls:
            decls[prefix] = nm.group(2)
    return open_tag, decls


def _write_text_into_cell(tc: ET.Element, value: str) -> None:
    p = tc.find(f"./{W_PREFIX}p")
    if p is None:
        p = ET.SubElement(tc, f"{W_PREFIX}p")
    p_pr = p.find(f"./{W_PREFIX}pPr")
    first_r = p.find(f"./{W_PREFIX}r")
    r_pr = first_r.find(f"./{W_PREFIX}rPr") if first_r is not None else None

    for child in list(p):
        if child is not p_pr:
            p.remove(child)

    run = ET.SubElement(p, f"{W_PREFIX}r")
    if r_pr is not None:
        run.append(r_pr)
    lines = value.split("\n")
    for idx, line in enumerate(lines):
        if idx > 0:
            ET.SubElement(run, f"{W_PREFIX}br")
        t_el = ET.SubElement(run, f"{W_PREFIX}t")
        if line.startswith(" ") or line.endswith(" "):
            t_el.attrib[f"{{{XML_NS}}}space"] = "preserve"
        t_el.text = line


def _replace_placeholder_in_para(p: ET.Element, pattern_str: str, replacement: str) -> None:
    pat = re.compile(pattern_str)
    runs = p.findall(f".//{W_PREFIX}r")
    if not runs:
        return
    t_elems = []
    full_parts = []
    for r in runs:
        for t in r.findall(f"./{W_PREFIX}t"):
            txt = t.text or ""
            t_elems.append((t, len(txt)))
            full_parts.append(txt)
    full_text = "".join(full_parts)
    m = pat.search(full_text)
    if not m:
        return
    new_full = full_text[: m.start()] + replacement + full_text[m.end() :]
    # Put replaced full text in first t element and clear subsequent ones within the paragraph
    # while keeping surrounding text intact cleanly
    pos = 0
    written = False
    for t_el, orig_len in t_elems:
        end = pos + orig_len
        if end <= m.start() or pos >= m.end():
            pos = end
            continue
        if not written:
            prefix = (t_el.text or "")[: max(0, m.start() - pos)]
            suffix = (t_el.text or "")[max(0, m.end() - pos) :] if end >= m.end() else ""
            val = prefix + replacement + suffix
            if val.startswith(" ") or val.endswith(" "):
                t_el.attrib[f"{{{XML_NS}}}space"] = "preserve"
            t_el.text = val
            written = True
        else:
            if end <= m.end():
                t_el.text = ""
            else:
                t_el.text = (t_el.text or "")[m.end() - pos :]
        pos = end
    if not written and t_elems:
        t_elems[0][0].text = new_full


def compile_docx_preview_and_bytes(
    wb: ParsedWorkbook,
    release: CanonicalRelease,
    target_market: TargetMarket = "BOTH",
    cell_overrides: Optional[dict[str, str]] = None,
    issues: Optional[list[QAIssue]] = None,
) -> tuple[list[SheetPreview], bytes, list[str]]:
    cell_overrides = cell_overrides or {}
    issues = issues or []
    sheet = wb.sheets[0]
    targets = sheet.docx_targets

    with zipfile.ZipFile(io.BytesIO(wb.raw_bytes), "r") as zin:
        doc_bytes = zin.read("word/document.xml")

    open_tag, decls = _extract_root_open_tag_and_ns(doc_bytes)
    for prefix, uri in decls.items():
        ET.register_namespace(prefix, uri)
    root = ET.fromstring(doc_bytes)
    body = root.find(f"{W_PREFIX}body")
    tables = [ch for ch in (body or []) if ch.tag == f"{W_PREFIX}tbl"]
    paras = [ch for ch in (body or []) if ch.tag == f"{W_PREFIX}p"]

    cells_out: list[SheetCellPreview] = [
        SheetCellPreview(ref="A1", row=1, col=1, value="항목 / 라벨", is_header=True),
        SheetCellPreview(ref="B1", row=1, col=2, value="자동 기입 값", is_header=True),
    ]
    col_mappings: list[ColumnMapping] = []

    for ref, slot in targets.items():
        row_num = int(slot["row"])
        label = str(slot["label"])
        mkey = str(slot["mapped_key"])

        ref_upper = ref.upper()
        has_override = ref_upper in cell_overrides or ref in cell_overrides
        if ref_upper in cell_overrides:
            val = cell_overrides[ref_upper]
        elif ref in cell_overrides:
            val = cell_overrides[ref]
        else:
            val = _resolve_docx_slot_value(slot, release, target_market)

        if val is not None and (val != "" or has_override):
            if slot["kind"] == "table_cell":
                ti = int(slot["table_idx"])
                ri = int(slot["row_idx"])
                ci = int(slot["cell_idx"])
                if 0 <= ti < len(tables):
                    trs = tables[ti].findall(f"./{W_PREFIX}tr")
                    if 0 <= ri < len(trs):
                        tcs = trs[ri].findall(f"./{W_PREFIX}tc")
                        if 0 <= ci < len(tcs):
                            _write_text_into_cell(tcs[ci], val)
            elif slot["kind"] == "paragraph_placeholder":
                pi = int(slot["para_idx"])
                pat_str = str(slot["placeholder_pattern"])
                if 0 <= pi < len(paras):
                    _replace_placeholder_in_para(paras[pi], pat_str, val)

        matched_issue = next(
            (iss for iss in issues if iss.field_key == mkey or (iss.cell_ref and iss.cell_ref.upper() == ref.upper())),
            None,
        )
        sev: CellSeverity = matched_issue.severity if matched_issue else "PASS"

        l_ref = make_cell_ref(row_num, 1)
        cells_out.append(SheetCellPreview(ref=l_ref, row=row_num, col=1, value=label, is_header=True))
        cells_out.append(
            SheetCellPreview(
                ref=ref,
                row=row_num,
                col=2,
                value=val or "",
                mapped_key=mkey,
                track_index=slot.get("track_idx") if isinstance(slot.get("track_idx"), int) else None,
                severity=sev,
                issue=matched_issue,
            )
        )
        col_mappings.append(
            ColumnMapping(
                header_ref=l_ref,
                header_text=label,
                mapped_key=mkey,
                confidence=1.0,
                source="SYNONYM",
                target_cell_ref=ref,
                row_index=row_num,
                col_index=1,
            )
        )

    serialized = ET.tostring(root, encoding="unicode")
    m_ser = re.match(r"^<[^>]+>", serialized)
    if m_ser:
        ser_tag = m_ser.group(0)
        extra_attrs = []
        for nm in re.finditer(r'(xmlns(?::[A-Za-z0-9_\-]+)?=["\'][^"\']+["\'])', ser_tag):
            attr_str = nm.group(1)
            attr_name = attr_str.split("=", 1)[0]
            if f"{attr_name}=" not in open_tag:
                extra_attrs.append(attr_str)
        merged_open = open_tag[:-1] + (" " + " ".join(extra_attrs) if extra_attrs else "") + ">"
        serialized = merged_open + serialized[m_ser.end():]
    new_doc_bytes = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + serialized).encode("utf-8")

    out_buf = io.BytesIO()
    zip_budget = [0]
    with zipfile.ZipFile(io.BytesIO(wb.raw_bytes), "r") as zin, zipfile.ZipFile(out_buf, "w") as zout:
        for item in zin.infolist():
            raw_entry = (
                new_doc_bytes
                if item.filename == "word/document.xml"
                else read_zip_entry_bounded(zin, item, zip_budget)
            )
            new_info = zipfile.ZipInfo(item.filename, date_time=item.date_time)
            new_info.compress_type = item.compress_type
            new_info.external_attr = item.external_attr
            zout.writestr(new_info, raw_entry)

    preview = SheetPreview(
        name=sheet.name,
        max_row=max(2, len(targets) + 1),
        max_col=2,
        layout_type="MULTI_TABLE",
        cells=cells_out,
        column_mappings=col_mappings,
        data_validations={},
    )
    return [preview], out_buf.getvalue(), []
