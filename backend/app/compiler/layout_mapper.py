from __future__ import annotations

import json
import re
from dataclasses import dataclass, field
from pathlib import Path
from typing import Literal, Optional

import httpx
from rapidfuzz import fuzz

from app.compiler.char_ngram_matcher import match_header_char_ngram
from app.compiler.ooxml_reader import (
    ParsedCell,
    ParsedSheet,
    ParsedWorkbook,
    make_cell_ref,
    parse_range_ref,
)
from app.config import get_settings
from app.dictionaries.synonyms import (
    COLUMN_SYNONYMS,
    SYNONYM_LOOKUP,
    SYNONYM_LOOKUP_BY_LEVEL,
    normalize_header,
)
from app.qa.precision_gate import resolve_column_trust_tier
from app.schemas.sheet import ColumnMapping, LayoutType


@dataclass
class SecondaryTablePlan:
    kind: Literal["PARTICIPANTS"]
    header_row: int
    start_row: int
    end_row: int
    col_mappings: dict[int, str] = field(default_factory=dict)


@dataclass
class MappedSheetPlan:
    sheet_name: str
    layout_type: LayoutType
    # canonical album key -> target anchor cell ref
    album_kv_targets: dict[str, str] = field(default_factory=dict)
    # column index (1-based) -> canonical key (either tracks[].* or album.*)
    table_col_mappings: dict[int, str] = field(default_factory=dict)
    table_col_markets: dict[int, str] = field(default_factory=dict)
    table_col_headers: dict[int, str] = field(default_factory=dict)
    header_row: Optional[int] = None
    track_start_row: Optional[int] = None
    track_end_row: Optional[int] = None
    track_row_stride: int = 1
    paired_row_locales: tuple[str, str] = ("KR", "EN")
    footer_start_row: Optional[int] = None
    secondary_table: Optional[SecondaryTablePlan] = None
    column_mappings: list[ColumnMapping] = field(default_factory=list)
    matched_from_cache: bool = False


class FingerprintStore:
    def __init__(self, path: Optional[Path] = None) -> None:
        self.path = path or get_settings().fingerprint_store_path

    def load_all(self) -> dict[str, dict[str, str]]:
        if not self.path.exists():
            return {}
        try:
            return json.loads(self.path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def get(self, fingerprint: str) -> Optional[dict[str, str]]:
        return self.load_all().get(fingerprint)

    def save(self, fingerprint: str, header_ref_to_key: dict[str, str]) -> None:
        if not header_ref_to_key:
            return
        self.path.parent.mkdir(parents=True, exist_ok=True)
        data = self.load_all()
        existing = data.get(fingerprint, {})
        existing.update(header_ref_to_key)
        data[fingerprint] = existing
        self.path.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")


_LANG_PAREN_RE = re.compile(r"(영문|국문|한글|영어|\ben\b|\bko\b|\bkr\b)", re.I)
_TRAILING_PAREN_RE = re.compile(r"\s*[\(\[][^\)\]]*[\)\]]\s*$")
_EN_QUALIFIER_RE = re.compile(r"(영문|영어|\benglish\b|\(en\))", re.I)
_KR_TEXT_RE = re.compile(r"[가-힣]")
_NON_INPUT_BANNER_RE = re.compile(
    r"^(?:필수\s*전달\s*자료|전달\s*자료|첨부\s*서류|유의\s*사항|필독\s*사항|권리사\s*/?\s*권리자\s*정보|기본\s*정보|트랙\s*정보\s*등록|참여자\s*정보\s*등록)$",
    re.I,
)
_REFERENCE_SHEET_NAME_RE = re.compile(
    r"(?:코드표|장르코드|코드\s*목록|참조표|드롭다운|작성\s*가이드|가이드|안내|유의\s*사항|dropdown|lookup|code\s*list|code\s*table|reference|guide|readme|instructions)",
    re.I,
)
_SORTED_SYNONYM_ITEMS = sorted(SYNONYM_LOOKUP.items(), key=lambda kv: len(kv[0]), reverse=True)


def _is_reference_lookup_sheet(sheet: ParsedSheet, column_overrides: dict[str, str]) -> bool:
    """Return True for read-only dropdown/code lookup sheets that must never be overwritten."""
    if column_overrides:
        return False
    if _REFERENCE_SHEET_NAME_RE.search((sheet.name or "").strip()):
        return True
    # Structural check: compact sheet with <= 3 columns, no track header, and multi-row static code table
    if 1 < sheet.max_col <= 3 and sheet.max_row >= 3:
        hdr_syn_cols = 0
        for c in range(1, sheet.max_col + 1):
            c1 = sheet.cells.get(make_cell_ref(1, c))
            if c1 and not c1.is_merged_non_anchor and c1.value.strip():
                if _match_synonym(c1.value.strip(), allow_levels={"album", "track", "participant"}):
                    hdr_syn_cols += 1
        row2_filled = sum(
            1
            for c in range(1, sheet.max_col + 1)
            if (c2 := sheet.cells.get(make_cell_ref(2, c))) and c2.value.strip()
        )
        if hdr_syn_cols >= 2 and row2_filled >= 2:
            return True
    return False


def _lookup_exact(norm: str, prefer_level: Optional[str], allow_levels: set[str]) -> Optional[tuple[str, str]]:
    if prefer_level and prefer_level in allow_levels:
        hit_key = SYNONYM_LOOKUP_BY_LEVEL.get(prefer_level, {}).get(norm)
        if hit_key:
            return hit_key, prefer_level
    if norm in SYNONYM_LOOKUP:
        key, lvl = SYNONYM_LOOKUP[norm]
        if lvl in allow_levels:
            return key, lvl
    for lvl in allow_levels:
        hit_key = SYNONYM_LOOKUP_BY_LEVEL.get(lvl, {}).get(norm)
        if hit_key:
            return hit_key, lvl
    return None


def _match_synonym(
    text: str,
    prefer_level: Optional[str] = None,
    allow_levels: Optional[set[str]] = None,
) -> Optional[tuple[str, str, float]]:
    """Return (canonical_key, level, confidence) or None."""
    allowed = allow_levels if allow_levels is not None else {"album", "track"}
    norm = normalize_header(text)
    if not norm or _NON_INPUT_BANNER_RE.match(norm):
        return None

    exact = _lookup_exact(norm, prefer_level, allowed)
    if exact:
        return exact[0], exact[1], 1.0

    # Strip non-language trailing parentheticals like "곡명 (피처링 포함)" or "재생시간 (분:초)"
    paren_m = _TRAILING_PAREN_RE.search(norm)
    if paren_m and not _LANG_PAREN_RE.search(paren_m.group(0)):
        base = _TRAILING_PAREN_RE.sub("", norm).strip()
        if base:
            base_hit = _lookup_exact(base, prefer_level, allowed)
            if base_hit:
                return base_hit[0], base_hit[1], 0.95

    # Partial prefix match for labels like "인스타그램 id : iamnotfuckinhero..."
    prefix = norm.split(":")[0].strip()
    if prefix:
        prefix_hit = _lookup_exact(prefix, prefer_level, allowed)
        if prefix_hit:
            return prefix_hit[0], prefix_hit[1], 0.9

    has_en_qual = bool(_EN_QUALIFIER_RE.search(norm))
    has_kr_text = bool(_KR_TEXT_RE.search(norm))

    # Prioritize prefix substring match over interior substring, longest synonym first
    for syn, (key, lvl) in _SORTED_SYNONYM_ITEMS:
        if lvl not in allowed or len(syn) < 3:
            continue
        if has_en_qual and key.endswith("_kr"):
            continue
        if has_kr_text and not has_en_qual and key.endswith("_en"):
            continue
        if norm.startswith(syn):
            return key, lvl, 0.88

    for syn, (key, lvl) in _SORTED_SYNONYM_ITEMS:
        if lvl not in allowed or len(syn) < 3 or len(norm) > 30:
            continue
        if has_en_qual and key.endswith("_kr"):
            continue
        if has_kr_text and not has_en_qual and key.endswith("_en"):
            continue
        if syn in norm:
            return key, lvl, 0.85

    ngram_hit = match_header_char_ngram(
        text,
        allow_levels=allowed,
        prefer_level=prefer_level,
        threshold=0.62,
    )
    if ngram_hit:
        return ngram_hit

    return None


def _tier_c_gemini_map(
    candidates: list[dict[str, str]],
    sheet_title: str,
) -> dict[str, str]:
    """Tier-C semantic mapping for unknown headers via Gemini JSON mode."""
    if not candidates:
        return {}
    from app.core.security import HUB_CIRCUIT_BREAKER
    from app.parser.llm_adapter import (
        _GEMINI_DEFAULT_MODEL,
        build_gemini_generation_config,
        call_anthropic_json_sync,
        extract_gemini_text,
        llm_enabled,
    )

    if not llm_enabled():
        return {}
    if HUB_CIRCUIT_BREAKER.status()["state"] == "halted":
        return {}

    settings = get_settings()
    anthropic_key = (getattr(settings, "anthropic_api_key", "") or "").strip()
    if settings.llm_provider not in ("gemini", "anthropic") or not (
        settings.gemini_api_key or anthropic_key
    ):
        return {}

    allowed_keys = sorted(COLUMN_SYNONYMS.keys())
    system_prompt = (
        "You map unfamiliar music-distribution spreadsheet headers or field labels to canonical keys.\n"
        f"ALLOWED_KEYS: {json.dumps(allowed_keys, ensure_ascii=False)}\n"
        "Return a JSON object mapping each input `ref` to either one exact string from ALLOWED_KEYS "
        "or \"UNMAPPED\" if the header does not clearly correspond to any allowed key (never guess). "
        "Note: `kind` tells you whether the cell is a track table column (`table_col`) or an album form label (`album_kv`)."
    )
    user_payload = json.dumps(
        {"sheet": sheet_title, "headers": candidates},
        ensure_ascii=False,
    )

    primary_model = settings.llm_model or _GEMINI_DEFAULT_MODEL
    models_to_try: list[str] = []
    for m in [primary_model, "gemini-flash-lite-latest", "gemini-flash-latest"]:
        if m and m not in models_to_try:
            models_to_try.append(m)

    headers = {"x-goog-api-key": settings.gemini_api_key}
    raw_text: Optional[str] = None
    if settings.llm_provider == "gemini" and settings.gemini_api_key:
        try:
            with httpx.Client(timeout=12.0) as client:
                for model in models_to_try:
                    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
                    body = {
                        "systemInstruction": {"parts": [{"text": system_prompt}]},
                        "contents": [{"role": "user", "parts": [{"text": user_payload}]}],
                        "generationConfig": build_gemini_generation_config(model),
                    }
                    resp = client.post(url, headers=headers, json=body)
                    if resp.status_code == 404 and model != models_to_try[-1]:
                        continue
                    resp.raise_for_status()
                    HUB_CIRCUIT_BREAKER.record_spend(0.0004)
                    raw_text = extract_gemini_text(resp.json())
                    break
        except Exception:
            raw_text = None

    if not raw_text and anthropic_key:
        try:
            raw_text, _ = call_anthropic_json_sync(
                anthropic_key,
                system_prompt=system_prompt,
                user_prompt=user_payload,
                model=getattr(settings, "anthropic_model", "") or "",
                max_tokens=1024,
                timeout_sec=12.0,
            )
            HUB_CIRCUIT_BREAKER.record_spend(0.0008)
        except Exception:
            return {}

    if not raw_text:
        return {}
    try:
        parsed = json.loads(raw_text)
    except Exception:
        m = re.search(r"\{.*\}", raw_text, re.S)
        if not m:
            return {}
        try:
            parsed = json.loads(m.group(0))
        except Exception:
            return {}

    if not isinstance(parsed, dict):
        return {}

    valid_set = set(COLUMN_SYNONYMS.keys())
    mapped: dict[str, str] = {}
    for ref, key in parsed.items():
        if isinstance(ref, str) and isinstance(key, str) and key in valid_set:
            mapped[ref] = key
    return mapped


def analyze_workbook(
    wb: ParsedWorkbook,
    column_overrides: Optional[dict[str, str]] = None,
    fingerprint_store: Optional[FingerprintStore] = None,
    allow_llm: bool = False,
) -> list[MappedSheetPlan]:
    store = fingerprint_store or FingerprintStore()
    cached_map = store.get(wb.template_fingerprint) or {}
    column_overrides = column_overrides or {}

    plans: list[MappedSheetPlan] = []
    llm_discovered: dict[str, str] = {}
    for sheet in wb.sheets:
        plan, new_llm = _analyze_single_sheet(
            sheet,
            cached_map,
            column_overrides,
            allow_llm=allow_llm,
        )
        plans.append(plan)
        llm_discovered.update(new_llm)

    if llm_discovered and wb.template_fingerprint:
        try:
            store.save(wb.template_fingerprint, llm_discovered)
        except Exception:
            pass
    return plans


def _is_participant_header_row(sheet: ParsedSheet, row: int) -> dict[int, str]:
    hits: dict[int, str] = {}
    for c in range(1, sheet.max_col + 1):
        cell = sheet.cells.get(make_cell_ref(row, c))
        if not cell or cell.is_merged_non_anchor or not cell.value.strip():
            continue
        hit = _match_synonym(cell.value.strip(), prefer_level="participant", allow_levels={"participant"})
        if hit:
            hits[c] = hit[0]
    return hits


def _detect_track_row_stride(
    sheet: ParsedSheet,
    header_row: int,
    mapped_cols: dict[int, str],
) -> tuple[int, tuple[str, str]]:
    r1 = header_row + 1
    r2 = header_row + 2
    if r2 > sheet.max_row:
        return 1, ("KR", "EN")

    kr_tokens = {"한글", "국문", "kr", "ko"}
    en_tokens = {"영문", "영어", "en"}
    for c in range(1, sheet.max_col + 1):
        c1 = sheet.cells.get(make_cell_ref(r1, c))
        c2 = sheet.cells.get(make_cell_ref(r2, c))
        v1 = c1.value.strip().lower() if c1 else ""
        v2 = c2.value.strip().lower() if c2 else ""
        if v1 in kr_tokens and v2 in en_tokens:
            return 2, ("KR", "EN")
        if v1 in en_tokens and v2 in kr_tokens:
            return 2, ("EN", "KR")

    vert_merged_cols = 0
    for c in mapped_cols:
        cell = sheet.cells.get(make_cell_ref(r1, c))
        if cell and cell.row_span == 2:
            vert_merged_cols += 1
    if vert_merged_cols >= 2:
        return 2, ("KR", "EN")
    return 1, ("KR", "EN")


def _detect_dual_table_markets(
    sheet: ParsedSheet,
    header_row: int,
    table_col_mappings: dict[int, str],
) -> dict[int, str]:
    if not table_col_mappings:
        return {}
    sorted_cols = sorted(table_col_mappings.keys())
    groups: list[list[int]] = []
    cur_group: list[int] = []
    cur_keys: set[str] = set()
    prev_end_col: Optional[int] = None

    for c in sorted_cols:
        hcell = sheet.cells.get(make_cell_ref(header_row, c))
        c_span = hcell.col_span if hcell else 1
        key = table_col_mappings[c]
        has_gap = prev_end_col is not None and c > prev_end_col + 1
        repeated_anchor = key in ("tracks[].track_no", "tracks[].title_kr") and key in cur_keys
        if cur_group and (has_gap or repeated_anchor):
            groups.append(cur_group)
            cur_group = []
            cur_keys = set()
        cur_group.append(c)
        cur_keys.add(key)
        prev_end_col = c + c_span - 1
    if cur_group:
        groups.append(cur_group)

    if len(groups) < 2:
        return {}

    col_markets: dict[int, str] = {}
    for grp in groups:
        g_min = grp[0]
        g_max = grp[-1]
        detected: Optional[str] = None
        for r in range(max(1, header_row - 2), header_row):
            for c in range(1, sheet.max_col + 1):
                bcell = sheet.cells.get(make_cell_ref(r, c))
                if not bcell or bcell.is_merged_non_anchor or not bcell.value.strip():
                    continue
                b_start = c
                b_end = c + bcell.col_span - 1
                if b_end < g_min or b_start > g_max:
                    continue
                txt_low = bcell.value.strip().lower()
                if re.search(r"해외|영문|global|english", txt_low):
                    detected = "GLOBAL"
                    break
                if re.search(r"국내|국문|한글|domestic", txt_low):
                    detected = "KR"
                    break
            if detected:
                break
        if detected:
            for c in grp:
                col_markets[c] = detected
    return col_markets


def _analyze_single_sheet(
    sheet: ParsedSheet,
    cached_map: dict[str, str],
    column_overrides: dict[str, str],
    allow_llm: bool = False,
) -> tuple[MappedSheetPlan, dict[str, str]]:
    if _is_reference_lookup_sheet(sheet, column_overrides):
        return MappedSheetPlan(sheet_name=sheet.name, layout_type="UNKNOWN"), {}

    # 1. Find the track table header row (row with >= 3 track-level or table column matches)
    best_header_row: Optional[int] = None
    best_score = 0
    best_cols: dict[int, tuple[str, str, str, float]] = {}  # col -> (ref, header_text, key, conf)

    for r in range(1, min(sheet.max_row + 1, 60)):
        row_matches: dict[int, tuple[str, str, str, float]] = {}
        track_hits = 0
        for c in range(1, sheet.max_col + 1):
            cell = sheet.cells.get(make_cell_ref(r, c))
            if not cell or cell.is_merged_non_anchor or not cell.value.strip():
                continue
            txt = cell.value.strip()
            ref = cell.ref

            override_key = column_overrides.get(ref) or cached_map.get(ref)
            if override_key:
                row_matches[c] = (ref, txt, override_key, 1.0)
                if override_key.startswith("tracks[]"):
                    track_hits += 1
                continue

            hit = _match_synonym(txt, prefer_level="track", allow_levels={"album", "track"})
            if hit:
                key, lvl, conf = hit
                row_matches[c] = (ref, txt, key, conf)
                if lvl == "track":
                    track_hits += 1
        # Guard against matching a secondary participant table header row as the primary track header
        p_hits = _is_participant_header_row(sheet, r)
        if len(p_hits) >= 3 and track_hits < 3:
            continue
        score = track_hits * 2 + len(row_matches)
        if track_hits >= 3 and score > best_score:
            best_score = score
            best_header_row = r
            best_cols = row_matches

    # 2. Scan rows above (and footer-only rows below) best_header_row for Key-Value album metadata pairs
    album_kv_targets: dict[str, str] = {}
    kv_mappings: list[ColumnMapping] = []
    matched_cache = bool(cached_map)

    kv_scan_rows = (
        list(range(1, best_header_row)) + list(range(best_header_row + 1, sheet.max_row + 1))
        if best_header_row
        else list(range(1, sheet.max_row + 1))
    )
    footer_only_kv_keys = {"album.description", "album.instagram_url", "album.youtube_url", "album.artist_bio"}
    footer_start_row: Optional[int] = None

    for r in kv_scan_rows:
        is_below_table = best_header_row is not None and r > best_header_row
        row_non_empty_count = sum(
            1
            for cc in range(1, sheet.max_col + 1)
            if (co := sheet.cells.get(make_cell_ref(r, cc)))
            and not co.is_merged_non_anchor
            and co.value.strip()
        )
        for c in range(1, min(sheet.max_col + 1, 22)):
            cell = sheet.cells.get(make_cell_ref(r, c))
            if not cell or cell.is_merged_non_anchor or not cell.value.strip():
                continue
            txt = cell.value.strip()
            ref = cell.ref

            mapped_key: Optional[str] = column_overrides.get(ref) or cached_map.get(ref)
            src: str = "USER_OVERRIDE" if ref in column_overrides else ("FINGERPRINT" if ref in cached_map else "SYNONYM")
            conf = 1.0

            if not mapped_key:
                hit = _match_synonym(txt, prefer_level="album", allow_levels={"album"})
                if not hit:
                    continue
                cand_key, lvl, conf = hit
                if lvl != "album":
                    continue
                mapped_key = cand_key

            if is_below_table and mapped_key not in footer_only_kv_keys and ref not in column_overrides:
                continue

            right_col = c + cell.col_span
            target_ref: Optional[str] = None
            if right_col <= sheet.max_col or (c == 1 and sheet.max_col <= 3 and right_col <= 4):
                right_cell = sheet.cells.get(make_cell_ref(r, right_col))
                # Do not overwrite adjacent header labels on a multi-column table header row
                if (
                    right_cell is not None
                    and right_cell.value.strip()
                    and (row_non_empty_count >= 3 or (r == 1 and sheet.max_row >= 3))
                    and _match_synonym(right_cell.value.strip(), allow_levels={"album", "track", "participant"})
                ):
                    continue
                if mapped_key == "album.description" and (
                    (right_cell is None or not right_cell.value.strip())
                    and _has_large_merged_below(sheet, r, c)
                ):
                    target_ref = make_cell_ref(r + 1, c)
                    footer_start_row = min(footer_start_row, r) if footer_start_row else r
                elif (cell.col_span >= 3 and cell.col_span >= sheet.max_col - 2) or "인스타그램 id" in txt.lower():
                    target_ref = ref
                else:
                    target_ref = make_cell_ref(r, right_col)
                    if right_cell and right_cell.anchor_ref:
                        target_ref = right_cell.anchor_ref
            else:
                if mapped_key == "album.description" and _has_large_merged_below(sheet, r, c):
                    target_ref = make_cell_ref(r + 1, c)
                    footer_start_row = min(footer_start_row, r) if footer_start_row else r

            if target_ref and mapped_key not in album_kv_targets:
                album_kv_targets[mapped_key] = target_ref
                kv_mappings.append(
                    ColumnMapping(
                        header_ref=ref,
                        header_text=txt,
                        mapped_key=mapped_key,
                        confidence=conf,
                        trust_tier=resolve_column_trust_tier(src, conf),
                        source=src,  # type: ignore[arg-type]
                        target_cell_ref=target_ref,
                        row_index=r,
                        col_index=c,
                    )
                )

    # Detect footer / secondary tables below the primary track table
    secondary_table: Optional[SecondaryTablePlan] = None
    if best_header_row:
        banner_kw = ("소개", "참여자", "아티스트 정보", "계약자", "권리자", "유의사항", "안내", "participant")
        for r in range(best_header_row + 2, sheet.max_row + 1):
            p_hits = _is_participant_header_row(sheet, r)
            if len(p_hits) >= 3:
                footer_start_row = min(footer_start_row, r) if footer_start_row else r
                break
            for c in range(1, min(sheet.max_col + 1, 6)):
                cell = sheet.cells.get(make_cell_ref(r, c))
                if cell and not cell.is_merged_non_anchor and any(k in cell.value.lower() for k in banner_kw):
                    footer_start_row = min(footer_start_row, r) if footer_start_row else r
                    break
            if footer_start_row and r >= footer_start_row:
                break

        # Scan for secondary participant table header at/after footer_start_row
        sec_scan_start = footer_start_row if footer_start_row else (best_header_row + 2)
        for r in range(sec_scan_start, sheet.max_row + 1):
            p_hits = _is_participant_header_row(sheet, r)
            if len(p_hits) >= 3:
                footer_start_row = min(footer_start_row, r) if footer_start_row else r
                sec_start = r + 1
                sec_end = sheet.max_row
                for rr in range(sec_start, sheet.max_row + 1):
                    c_first = sheet.cells.get(make_cell_ref(rr, 1)) or sheet.cells.get(make_cell_ref(rr, 2))
                    if c_first and c_first.col_span >= sheet.max_col - 2 and c_first.value.strip():
                        sec_end = rr - 1
                        break
                if sec_end >= sec_start:
                    secondary_table = SecondaryTablePlan(
                        kind="PARTICIPANTS",
                        header_row=r,
                        start_row=sec_start,
                        end_row=sec_end,
                        col_mappings=p_hits,
                    )
                break

    # 3. Determine layout_type, stride, dual-table markets & track row bounds
    table_col_mappings: dict[int, str] = {}
    table_col_headers: dict[int, str] = {}
    table_col_markets: dict[int, str] = {}
    table_column_list: list[ColumnMapping] = []
    track_row_stride = 1
    paired_row_locales: tuple[str, str] = ("KR", "EN")

    if best_header_row is not None:
        for c in range(1, sheet.max_col + 1):
            cell = sheet.cells.get(make_cell_ref(best_header_row, c))
            if not cell or cell.is_merged_non_anchor or not cell.value.strip():
                continue
            ref = cell.ref
            txt = cell.value.strip()
            if c in best_cols:
                _, _, key, conf = best_cols[c]
                src = (
                    "USER_OVERRIDE"
                    if ref in column_overrides
                    else ("FINGERPRINT" if ref in cached_map else "SYNONYM")
                )
                table_col_mappings[c] = key
                table_col_headers[c] = txt
                table_column_list.append(
                    ColumnMapping(
                        header_ref=ref,
                        header_text=txt,
                        mapped_key=key,
                        confidence=conf,
                        trust_tier=resolve_column_trust_tier(src, conf),
                        source=src,  # type: ignore[arg-type]
                        col_index=c,
                        row_index=best_header_row,
                    )
                )
            else:
                table_column_list.append(
                    ColumnMapping(
                        header_ref=ref,
                        header_text=txt,
                        mapped_key="UNMAPPED",
                        confidence=0.0,
                        trust_tier="red_manual",
                        source="UNMAPPED",
                        col_index=c,
                        row_index=best_header_row,
                    )
                )

        track_row_stride, paired_row_locales = _detect_track_row_stride(
            sheet, best_header_row, table_col_mappings
        )
        table_col_markets = _detect_dual_table_markets(
            sheet, best_header_row, table_col_mappings
        )

        track_start_row = best_header_row + 1
        if footer_start_row and footer_start_row > track_start_row:
            track_end_row = footer_start_row - 1
            if track_row_stride == 2:
                # Skip trailing blank spacer rows that have neither values nor merges
                while track_end_row > track_start_row:
                    has_content_or_merge = any(
                        (
                            (co := sheet.cells.get(make_cell_ref(track_end_row, cc))) is not None
                            and (co.value.strip() or (track_end_row, cc) in sheet.merge_anchor_map)
                        )
                        for cc in range(1, sheet.max_col + 1)
                    )
                    if has_content_or_merge:
                        break
                    track_end_row -= 1
                if (track_end_row - track_start_row + 1) % 2 != 0 and track_end_row > track_start_row:
                    track_end_row -= 1
        else:
            track_end_row = max(track_start_row, sheet.max_row)

        has_album_cols_in_table = any(k.startswith("album.") for k in table_col_mappings.values())
        layout_type: LayoutType = (
            "MULTI_TABLE" if (album_kv_targets or not has_album_cols_in_table) else "FLAT_ROW"
        )
        if not album_kv_targets and has_album_cols_in_table:
            layout_type = "FLAT_ROW"
    else:
        track_start_row = None
        track_end_row = None
        layout_type = "MULTI_TABLE" if album_kv_targets else "UNKNOWN"

    # 4. Tier-C Gemini semantic fallback for unmapped headers / unfamiliar templates
    llm_discovered: dict[str, str] = {}
    if allow_llm:
        unmapped_table_items = [m for m in table_column_list if m.mapped_key == "UNMAPPED"]
        fallback_row: Optional[int] = None
        fallback_cells: list[ParsedCell] = []

        if best_header_row is None:
            for r in range(1, min(sheet.max_row + 1, 40)):
                row_cells = [
                    c_obj
                    for col_i in range(1, sheet.max_col + 1)
                    if (c_obj := sheet.cells.get(make_cell_ref(r, col_i)))
                    and not c_obj.is_merged_non_anchor
                    and 1 <= len(c_obj.value.strip()) <= 35
                    and not c_obj.value.strip().isdigit()
                ]
                if len(row_cells) >= 3:
                    fallback_row = r
                    fallback_cells = row_cells
                    break

        tier_c_candidates: list[dict[str, str]] = []
        for m in unmapped_table_items:
            tier_c_candidates.append({"ref": m.header_ref, "text": m.header_text, "kind": "table_col"})
        for c_obj in fallback_cells:
            tier_c_candidates.append({"ref": c_obj.ref, "text": c_obj.value.strip(), "kind": "table_col"})

        kv_candidate_meta: dict[str, tuple[int, int, str]] = {}
        if tier_c_candidates or best_header_row is None:
            kv_limit_row = (best_header_row or fallback_row or min(sheet.max_row + 1, 30))
            already_kv_refs = {m.header_ref for m in kv_mappings}
            for r in range(1, kv_limit_row):
                for c in range(1, min(sheet.max_col, 22)):
                    c_obj = sheet.cells.get(make_cell_ref(r, c))
                    if not c_obj or c_obj.is_merged_non_anchor:
                        continue
                    txt = c_obj.value.strip()
                    if not txt or len(txt) > 30 or txt.isdigit() or c_obj.ref in already_kv_refs:
                        continue
                    right_col = c + c_obj.col_span
                    if right_col > sheet.max_col:
                        continue
                    right_cell = sheet.cells.get(make_cell_ref(r, right_col))
                    if right_cell is not None and right_cell.value.strip():
                        continue
                    target_ref = right_cell.anchor_ref if (right_cell and right_cell.anchor_ref) else make_cell_ref(r, right_col)
                    kv_candidate_meta[c_obj.ref] = (r, c, target_ref)
                    tier_c_candidates.append({"ref": c_obj.ref, "text": txt, "kind": "album_kv"})

        if tier_c_candidates:
            llm_hits = _tier_c_gemini_map(tier_c_candidates, sheet.name)
            if llm_hits:
                for m in table_column_list:
                    if m.mapped_key == "UNMAPPED" and m.header_ref in llm_hits:
                        new_key = llm_hits[m.header_ref]
                        m.mapped_key = new_key
                        m.source = "LLM"
                        m.confidence = 0.85
                        if m.col_index is not None:
                            table_col_mappings[m.col_index] = new_key
                            table_col_headers[m.col_index] = m.header_text
                        llm_discovered[m.header_ref] = new_key

                if best_header_row is None and fallback_row is not None:
                    matched_fallback = 0
                    for c_obj in fallback_cells:
                        col_i = c_obj.col
                        mapped = llm_hits.get(c_obj.ref, "UNMAPPED")
                        if mapped != "UNMAPPED":
                            matched_fallback += 1
                            table_col_mappings[col_i] = mapped
                            table_col_headers[col_i] = c_obj.value.strip()
                            llm_discovered[c_obj.ref] = mapped
                        table_column_list.append(
                            ColumnMapping(
                                header_ref=c_obj.ref,
                                header_text=c_obj.value.strip(),
                                mapped_key=mapped,
                                confidence=0.85 if mapped != "UNMAPPED" else 0.0,
                                trust_tier=resolve_column_trust_tier("LLM", 0.85) if mapped != "UNMAPPED" else "red_manual",
                                source="LLM" if mapped != "UNMAPPED" else "UNMAPPED",
                                col_index=col_i,
                                row_index=fallback_row,
                            )
                        )
                    if matched_fallback >= 2:
                        best_header_row = fallback_row
                        track_start_row = fallback_row + 1
                        track_end_row = (
                            footer_start_row - 1
                            if (footer_start_row and footer_start_row > track_start_row)
                            else max(track_start_row, sheet.max_row)
                        )

                for ref, (r, c, target_ref) in kv_candidate_meta.items():
                    key = llm_hits.get(ref)
                    if key and key.startswith("album.") and key not in album_kv_targets:
                        album_kv_targets[key] = target_ref
                        llm_discovered[ref] = key
                        c_obj = sheet.cells[ref]
                        kv_mappings.append(
                            ColumnMapping(
                                header_ref=ref,
                                header_text=c_obj.value.strip(),
                                mapped_key=key,
                                confidence=0.85,
                                trust_tier=resolve_column_trust_tier("LLM", 0.85),
                                source="LLM",
                                target_cell_ref=target_ref,
                                row_index=r,
                                col_index=c,
                            )
                        )

                if best_header_row is not None:
                    has_album_cols_in_table = any(k.startswith("album.") for k in table_col_mappings.values())
                    layout_type = (
                        "MULTI_TABLE" if (album_kv_targets or not has_album_cols_in_table) else "FLAT_ROW"
                    )
                    if not album_kv_targets and has_album_cols_in_table:
                        layout_type = "FLAT_ROW"

    return (
        MappedSheetPlan(
            sheet_name=sheet.name,
            layout_type=layout_type,
            album_kv_targets=album_kv_targets,
            table_col_mappings=table_col_mappings,
            table_col_markets=table_col_markets,
            table_col_headers=table_col_headers,
            header_row=best_header_row,
            track_start_row=track_start_row,
            track_end_row=track_end_row,
            track_row_stride=track_row_stride,
            paired_row_locales=paired_row_locales,
            footer_start_row=footer_start_row,
            secondary_table=secondary_table,
            column_mappings=kv_mappings + table_column_list,
            matched_from_cache=matched_cache,
        ),
        llm_discovered,
    )


def _has_large_merged_below(sheet: ParsedSheet, row: int, col: int) -> bool:
    c_below = sheet.cells.get(make_cell_ref(row + 1, col))
    if c_below and (c_below.row_span > 1 or c_below.col_span > 2):
        return True
    for rng in sheet.merged_ranges:
        r1, c1, r2, c2 = parse_range_ref(rng)
        if r1 == row + 1 and c1 == col and (r2 > r1 or c2 - c1 >= 2):
            return True
    return False


def ground_dropdown_value(
    value: str,
    allowed_options: list[str],
) -> tuple[str, bool]:
    """Match a canonical value against Excel DataValidation options. Returns (matched, exact_or_close)."""
    if not value or not allowed_options:
        return value, True
    v_norm = value.strip().lower()
    for opt in allowed_options:
        if opt.strip().lower() == v_norm:
            return opt, True

    # Ordered explicit/title/boolean & KR <-> EN release value mappings
    alias_groups: list[list[str]] = [
        ["not_explicit", "clean", "n", "no", "아니오", "x", "미해당", "비19금"],
        ["explicit", "y", "yes", "예", "o", "19금"],
        ["title", "타이틀", "대표곡", "y1", "y", "yes", "예", "o"],
        ["싱글", "single", "디지털 싱글", "digital single", "single album"],
        ["미니", "ep", "mini", "mini album", "미니앨범"],
        ["정규", "album", "lp", "full album", "정규앨범"],
        ["발라드", "ballad"],
        ["랩·힙합", "랩/힙합", "힙합/랩", "힙합", "랩", "hip-hop", "hip hop", "hip hop / rap", "rap/hip-hop", "rap"],
        ["r&b/soul", "r&b / soul", "r&b/소울", "r&b", "알앤비", "알앤비/소울", "소울", "soul", "r&b/어반"],
        ["인디음악", "인디", "indie", "korean indie"],
        ["록/메탈", "록", "락", "rock", "modern rock", "indie rock", "록/포크"],
        ["일렉트로닉", "일렉트로니카", "electronic", "electronica", "edm", "edm / club music", "하우스"],
        ["댄스", "dance", "k-pop", "케이팝", "가요"],
        ["포크", "포크/블루스", "포크&컨트리", "folk", "blues"],
        ["ost", "사운드트랙", "soundtrack", "soundtrack / ost"],
        ["트로트", "성인가요", "trot"],
        ["재즈", "jazz"],
        ["클래식", "classical"],
        ["뉴에이지", "new age"],
        ["ccm", "종교음악", "복음성가", "christian / gospel / ccm"],
        ["대한민국", "한국", "kr", "korea", "republic of korea", "south korea"],
        ["전세계", "worldwide", "global", "all", "ww"],
    ]
    opt_by_lower = {opt.strip().lower(): opt for opt in allowed_options}
    for grp in alias_groups:
        if v_norm in grp:
            for candidate in grp:
                if candidate in opt_by_lower:
                    return opt_by_lower[candidate], True

    # Punctuation-normalized + RapidFuzz fallback (e.g. "Hip-Hop/Rap" vs "Hip Hop / Rap")
    v_tok = re.sub(r"[\s·/_\-&]+", " ", v_norm).strip()
    for opt in allowed_options:
        o_tok = re.sub(r"[\s·/_\-&]+", " ", opt.strip().lower()).strip()
        if o_tok == v_tok and v_tok:
            return opt, True

    if len(v_tok) >= 3:
        best_opt: Optional[str] = None
        best_score = 0.0
        for opt in allowed_options:
            o_tok = re.sub(r"[\s·/_\-&]+", " ", opt.strip().lower()).strip()
            if len(o_tok) < 3:
                continue
            score = float(fuzz.token_set_ratio(v_tok, o_tok))
            if score > best_score:
                best_score = score
                best_opt = opt
        if best_opt is not None and best_score >= 82.0:
            return best_opt, True

    return value, False
