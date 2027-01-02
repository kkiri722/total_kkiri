from __future__ import annotations

import copy
import csv
import io
import json
import re
import zipfile
import xml.etree.ElementTree as ET
from typing import Optional

from app.compiler.layout_mapper import MappedSheetPlan, ground_dropdown_value
from app.compiler.romanizer import (
    has_hangul,
    romanize_korean,
    romanize_person_name,
    translate_genre_to_en,
)
from app.compiler.ooxml_reader import (
    MAIN_NS,
    ParsedSheet,
    ParsedWorkbook,
    col_letters_to_index,
    index_to_col_letters,
    make_cell_ref,
    parse_cell_ref,
    parse_range_ref,
    read_zip_entry_bounded,
)
from app.qa.helpers import (
    clean_lyrics,
    extract_feat_from_title,
    normalize_global_version,
    to_apple_title_case,
)
from app.schemas.release import (
    CanonicalRelease,
    TargetMarket,
    TrackMetadata,
    derive_participants,
)


ILLEGAL_XML_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f]")
XML_NS = "http://www.w3.org/XML/1998/namespace"


def sanitize_xml_text(text: str) -> str:
    return ILLEGAL_XML_RE.sub("", text)


def _extract_ns_decls(xml_bytes: bytes) -> dict[str, str]:
    """Extract xmlns declarations from root tag so we preserve original prefixes (e.g. x:, r:, c:)."""
    head = xml_bytes[:2048].decode("utf-8", errors="ignore")
    decls: dict[str, str] = {}
    for m in re.finditer(r'xmlns(?::([A-Za-z0-9_\-]+))?=["\']([^"\']+)["\']', head):
        prefix = m.group(1) or ""
        uri = m.group(2)
        decls[prefix] = uri
    return decls


def _serialize_xml_with_decls(root: ET.Element, decls: dict[str, str]) -> bytes:
    # Register namespaces matching original root element
    for prefix, uri in decls.items():
        ET.register_namespace(prefix, uri)
    if "" not in decls and MAIN_NS not in decls.values():
        ET.register_namespace("", MAIN_NS)
    xml_body = ET.tostring(root, encoding="unicode")
    # Preserve unused xmlns:* declarations required by mc:Ignorable (e.g. xr2, xr3)
    open_m = re.match(r"^<([A-Za-z0-9_:\-]+)([^>]*?)(/?)>", xml_body)
    if open_m:
        tag_name, attrs_part, self_close = open_m.group(1), open_m.group(2), open_m.group(3)
        extra_decls: list[str] = []
        for prefix, uri in decls.items():
            if prefix and f"xmlns:{prefix}=" not in attrs_part:
                extra_decls.append(f'xmlns:{prefix}="{uri}"')
        if extra_decls:
            injected = f"<{tag_name}{attrs_part} {' '.join(extra_decls)}{self_close}>"
            xml_body = injected + xml_body[open_m.end():]
    return ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + xml_body).encode("utf-8")


def _shift_ref(ref: str, after_row: int, delta: int) -> str:
    r, c = parse_cell_ref(ref)
    if r > after_row:
        return make_cell_ref(r + delta, c)
    return ref


def _shift_range(rng: str, after_row: int, delta: int) -> str:
    parts = rng.split(":")
    if len(parts) == 1:
        return _shift_ref(parts[0], after_row, delta)
    r1, c1 = parse_cell_ref(parts[0])
    r2, c2 = parse_cell_ref(parts[1])
    nr1 = r1 + delta if r1 > after_row else r1
    nr2 = r2 + delta if r2 >= after_row and r1 <= after_row and r2 > after_row else (r2 + delta if r2 > after_row else r2)
    return f"{make_cell_ref(nr1, c1)}:{make_cell_ref(nr2, c2)}"


def _ensure_row_element(sheet_data: ET.Element, row_num: int, template_row: Optional[ET.Element] = None) -> ET.Element:
    for r_el in sheet_data.findall(f"{{{MAIN_NS}}}row"):
        if int(r_el.attrib.get("r", "0")) == row_num:
            return r_el

    if template_row is not None:
        new_row = copy.deepcopy(template_row)
        new_row.attrib["r"] = str(row_num)
        for c_el in new_row.findall(f"{{{MAIN_NS}}}c"):
            old_ref = c_el.attrib.get("r", "")
            if old_ref:
                _, col_idx = parse_cell_ref(old_ref)
                c_el.attrib["r"] = make_cell_ref(row_num, col_idx)
            # Clear values/formulas on cloned template row while keeping style 's'
            c_el.attrib.pop("t", None)
            for child in list(c_el):
                c_el.remove(child)
    else:
        new_row = ET.Element(f"{{{MAIN_NS}}}row", {"r": str(row_num)})

    # Insert in ascending row order
    rows = list(sheet_data)
    inserted = False
    for idx, existing in enumerate(rows):
        if existing.tag == f"{{{MAIN_NS}}}row" and int(existing.attrib.get("r", "0")) > row_num:
            sheet_data.insert(idx, new_row)
            inserted = True
            break
    if not inserted:
        sheet_data.append(new_row)
    return new_row


def _set_cell_value(
    sheet_data: ET.Element,
    ref: str,
    value: Optional[str | int | float],
    force_string: bool = False,
    template_row: Optional[ET.Element] = None,
) -> bool:
    """Set or clear a cell in sheetData. Returns False if cell contains a formula (protected)."""
    r_num, c_num = parse_cell_ref(ref)
    row_el = _ensure_row_element(sheet_data, r_num, template_row=template_row)

    target_cell: Optional[ET.Element] = None
    cells = row_el.findall(f"{{{MAIN_NS}}}c")
    for c_el in cells:
        if c_el.attrib.get("r", "").upper() == ref.upper():
            target_cell = c_el
            break

    if target_cell is None:
        target_cell = ET.Element(f"{{{MAIN_NS}}}c", {"r": ref})
        # Insert in ascending column order
        inserted = False
        for idx, existing in enumerate(list(row_el)):
            ex_ref = existing.attrib.get("r", "")
            if ex_ref:
                _, ex_col = parse_cell_ref(ex_ref)
                if ex_col > c_num:
                    row_el.insert(idx, target_cell)
                    inserted = True
                    break
        if not inserted:
            row_el.append(target_cell)

    # Protect formula cells
    if target_cell.find(f"{{{MAIN_NS}}}f") is not None:
        return False

    # Clear existing value children
    target_cell.attrib.pop("t", None)
    for child in list(target_cell):
        target_cell.remove(child)

    if value is None or (isinstance(value, str) and value == ""):
        return True

    if isinstance(value, (int, float)) and not force_string:
        v_el = ET.SubElement(target_cell, f"{{{MAIN_NS}}}v")
        v_el.text = str(value)
        return True

    s_val = sanitize_xml_text(str(value))
    target_cell.attrib["t"] = "inlineStr"
    is_el = ET.SubElement(target_cell, f"{{{MAIN_NS}}}is")
    t_el = ET.SubElement(is_el, f"{{{MAIN_NS}}}t")
    if s_val.startswith(" ") or s_val.endswith(" ") or "\n" in s_val:
        t_el.attrib[f"{{{XML_NS}}}space"] = "preserve"
    t_el.text = s_val
    return True


def _format_target_title(
    tr: TrackMetadata,
    target_market: TargetMarket,
    include_feat: bool = False,
    known_en_map: Optional[dict[str, str]] = None,
) -> str:
    if target_market == "GLOBAL":
        raw = (
            tr.title_en.value
            if (tr.title_en.value and not has_hangul(tr.title_en.value))
            else (tr.title_kr.value or tr.title_en.value or "")
        )
    else:
        raw = tr.title_kr.value or tr.title_en.value or ""
    base, feats = extract_feat_from_title(raw)
    all_feats = tr.featured_artists.value or feats
    if target_market == "GLOBAL":
        if has_hangul(base):
            base = romanize_korean(base)
        out = to_apple_title_case(base)
        out = normalize_global_version(out)
        if tr.version.value and tr.version.value.lower() not in out.lower():
            v_str = romanize_korean(tr.version.value) if has_hangul(tr.version.value) else tr.version.value
            ver = normalize_global_version(f"({v_str})")
            out = f"{out} {ver}".strip()
        if include_feat and all_feats:
            feats_en = [romanize_person_name(f, known_en_map) for f in all_feats]
            out = f"{out} (feat. {', '.join(feats_en)})"
        return out
    elif target_market == "BOTH":
        if include_feat and all_feats:
            return f"{base} (feat. {', '.join(all_feats)})"
        return raw
    else:
        # KR market: include (feat. X) in title if featured_artists present
        if all_feats:
            return f"{base} (feat. {', '.join(all_feats)})"
        return raw


def build_cell_assignments(
    release: CanonicalRelease,
    sheet: ParsedSheet,
    plan: MappedSheetPlan,
    target_market: TargetMarket,
    cell_overrides: Optional[dict[str, str]] = None,
) -> tuple[dict[str, tuple[str | int | None, bool, str]], list[tuple[str, str, list[str]]], int]:
    """
    Build desired cell writes for a sheet.
    Returns:
      writes: ref -> (value, force_string, mapped_key)
      dv_violations: list of (cell_ref, bad_value, allowed_options)
      row_expansion_delta: number of inserted rows if tracks > template capacity
    """
    cell_overrides = cell_overrides or {}
    writes: dict[str, tuple[str | int | None, bool, str]] = {}
    dv_violations: list[tuple[str, str, list[str]]] = []

    def check_dv(ref: str, val_str: str) -> str:
        # Find any dataValidation covering ref
        r_ref, c_ref = parse_cell_ref(ref)
        for sqref, opts in sheet.data_validations.items():
            try:
                r1, c1, r2, c2 = parse_range_ref(sqref)
            except ValueError:
                continue
            if r1 <= r_ref <= r2 and c1 <= c_ref <= c2:
                grounded, ok = ground_dropdown_value(val_str, opts)
                if not ok and val_str:
                    dv_violations.append((ref, val_str, opts))
                return grounded
        return val_str

    # Map Korean artist names to known English counterparts when available
    known_en_map: dict[str, str] = {}
    kr_alb_artists = release.album.primary_artists.value or []
    en_alb_artists = release.album.primary_artists_en.value or []
    for k_art, e_art in zip(kr_alb_artists, en_alb_artists):
        if k_art.strip() and e_art.strip():
            known_en_map[k_art.strip().lower()] = e_art.strip()
            # Also map parenthesized alias if e.g. "루나 (LUNA)"
            m_al = re.match(r"^([^\(]+?)\s*\(\s*([A-Za-z0-9\s.&'\-]+)\s*\)$", k_art.strip())
            if m_al:
                known_en_map[m_al.group(1).strip().lower()] = m_al.group(2).strip()

    def resolve_album_value(key: str, eff_mkt: TargetMarket = target_market) -> Optional[str]:
        a = release.album
        if key == "album.title_kr":
            v = a.title_kr.value or a.title_en.value
            if v and eff_mkt == "GLOBAL":
                v_en = a.title_en.value or (romanize_korean(v) if has_hangul(v) else v)
                return to_apple_title_case(v_en)
            return v
        if key == "album.title_en":
            v = a.title_en.value or a.title_kr.value
            if v and has_hangul(v):
                v = romanize_korean(v)
            return to_apple_title_case(v) if v else v
        if key == "album.primary_artists":
            if eff_mkt == "GLOBAL":
                if a.primary_artists_en.value:
                    return ", ".join(romanize_person_name(x, known_en_map) for x in a.primary_artists_en.value)
                if a.primary_artists.value:
                    return ", ".join(romanize_person_name(x, known_en_map) for x in a.primary_artists.value)
            return ", ".join(a.primary_artists.value) if a.primary_artists.value else None
        if key == "album.primary_artists_en":
            val = a.primary_artists_en.value or a.primary_artists.value
            return ", ".join(romanize_person_name(x, known_en_map) for x in val) if val else None
        if key == "album.type":
            return a.album_type.value
        if key == "album.release_category":
            return a.release_category.value or "신보"
        if key == "album.release_date":
            if a.release_date.value and a.release_time.value and a.release_time.value not in a.release_date.value:
                return f"{a.release_date.value} {a.release_time.value}"
            return a.release_date.value
        if key == "album.service_date":
            return a.service_date.value or a.release_date.value
        if key == "album.release_country":
            if a.release_country.value:
                return a.release_country.value
            return "Republic of Korea" if eff_mkt == "GLOBAL" else "대한민국"
        if key == "album.label_name":
            if eff_mkt == "GLOBAL" and a.label_name_en.value:
                return a.label_name_en.value
            if eff_mkt == "GLOBAL" and a.label_name.value and has_hangul(a.label_name.value):
                return romanize_korean(a.label_name.value)
            return a.label_name.value
        if key == "album.label_name_en":
            val = a.label_name_en.value or a.label_name.value
            return romanize_korean(val) if (val and has_hangul(val)) else val
        if key == "album.title_track":
            titles = [
                _format_target_title(tr, eff_mkt, known_en_map=known_en_map)
                for tr in release.tracks
                if tr.is_title_track and (tr.title_kr.value or tr.title_en.value)
            ]
            if not titles and release.tracks:
                first = _format_target_title(release.tracks[0], eff_mkt, known_en_map=known_en_map)
                if first:
                    titles = [first]
            return ", ".join(titles) if titles else None
        if key == "album.artist_bio":
            return a.artist_bio.value
        if key == "album.genre_primary":
            if a.genre_primary.value and eff_mkt == "GLOBAL":
                return translate_genre_to_en(a.genre_primary.value)
            return a.genre_primary.value
        if key == "album.album_code":
            # Keep blank unless real code (no placeholder)
            return a.album_code.value or ""
        if key == "album.upc":
            return a.upc.value or ""
        if key == "album.description":
            return a.description.value
        if key == "album.instagram_url":
            if a.instagram_url.value:
                return f"인스타그램 : {a.instagram_url.value}"
            return None
        if key == "album.youtube_url":
            return a.youtube_url.value
        if key == "album.melon_artist_url":
            return release.risk_gates.melon_artist_url or a.melon_artist_url.value
        return None

    # 1. Album Key-Value targets
    self_contained_kv_refs = {
        cm.target_cell_ref
        for cm in plan.column_mappings
        if cm.target_cell_ref and cm.target_cell_ref == cm.header_ref
    }
    for key, target_ref in plan.album_kv_targets.items():
        if key == "album.album_code":
            writes[target_ref] = ("", True, key)
            continue
        val = resolve_album_value(key)
        if val is not None and val != "":
            val = check_dv(target_ref, val)
            writes[target_ref] = (val, True, key)
        elif target_ref not in self_contained_kv_refs:
            existing_cell = sheet.cells.get(target_ref)
            if existing_cell and existing_cell.value.strip() and not existing_cell.formula:
                writes[target_ref] = ("", True, key)

    # 2. Track Table rows
    delta = 0
    if plan.track_start_row is not None and plan.table_col_mappings and release.tracks:
        stride = max(1, getattr(plan, "track_row_stride", 1))
        capacity_tracks = (
            max(1, (plan.track_end_row - plan.track_start_row + 1) // stride)
            if plan.track_end_row is not None
            else len(release.tracks)
        )
        if len(release.tracks) > capacity_tracks and plan.footer_start_row is not None:
            delta = (len(release.tracks) - capacity_tracks) * stride

        # Shift album_kv_targets that sit at/below footer_start_row (like B33 description)
        if delta > 0 and plan.footer_start_row is not None:
            shifted_writes: dict[str, tuple[str | int | None, bool, str]] = {}
            for ref, payload in writes.items():
                r_ref, c_ref = parse_cell_ref(ref)
                if r_ref >= plan.footer_start_row:
                    shifted_writes[make_cell_ref(r_ref + delta, c_ref)] = payload
                else:
                    shifted_writes[ref] = payload
            writes = shifted_writes

        merged_pair_cols: set[int] = set()
        if stride > 1:
            for col_idx in plan.table_col_mappings:
                m_info = sheet.merge_anchor_map.get((plan.track_start_row, col_idx))
                if m_info and m_info[1] >= stride:
                    merged_pair_cols.add(col_idx)

        def write_track_cell(
            row_num: int,
            col_idx: int,
            tr: TrackMetadata,
            key: str,
            eff_market: TargetMarket,
        ) -> None:
            ref = make_cell_ref(row_num, col_idx)
            hdr_text = plan.table_col_headers.get(col_idx, "")
            has_feat_col = "tracks[].featured_artists" in plan.table_col_mappings.values()
            include_feat = ("피처링 포함" in hdr_text) or ("피쳐링 포함" in hdr_text) or (not has_feat_col)

            if key.startswith("album."):
                val = resolve_album_value(key, eff_market)
                if val is not None:
                    val = check_dv(ref, val)
                    writes[ref] = (val, True, key)
                return

            def fmt_names(raw_list: Optional[list[str]]) -> str:
                items = raw_list or []
                if eff_market == "GLOBAL":
                    return ", ".join(romanize_person_name(x, known_en_map) for x in items)
                return ", ".join(items)

            if key == "tracks[].disc_no":
                writes[ref] = (tr.disc_no, False, key)
            elif key == "tracks[].track_no":
                writes[ref] = (tr.track_no, False, key)
            elif key == "tracks[].title_kr":
                writes[ref] = (_format_target_title(tr, eff_market, include_feat=include_feat, known_en_map=known_en_map), True, key)
            elif key == "tracks[].title_en":
                writes[ref] = (_format_target_title(tr, "GLOBAL", include_feat=include_feat, known_en_map=known_en_map), True, key)
            elif key == "tracks[].primary_artists":
                if eff_market == "GLOBAL" and release.album.primary_artists_en.value:
                    alb_kr = release.album.primary_artists.value or []
                    tr_p = tr.primary_artists.value or []
                    if not tr_p or tr_p == alb_kr:
                        p = release.album.primary_artists_en.value
                    else:
                        p = tr_p
                else:
                    p = tr.primary_artists.value or release.album.primary_artists.value or []
                writes[ref] = (fmt_names(p), True, key)
            elif key == "tracks[].featured_artists":
                writes[ref] = (fmt_names(tr.featured_artists.value), True, key)
            elif key == "tracks[].lyricist":
                if tr.is_instrumental:
                    writes[ref] = ("", True, key)
                else:
                    writes[ref] = (fmt_names(tr.lyricist.value), True, key)
            elif key == "tracks[].composer":
                writes[ref] = (fmt_names(tr.composer.value), True, key)
            elif key == "tracks[].arranger":
                writes[ref] = (fmt_names(tr.arranger.value), True, key)
            elif key == "tracks[].producer":
                writes[ref] = (fmt_names(tr.producer.value), True, key)
            elif key == "tracks[].mixer":
                writes[ref] = (fmt_names(tr.mixer.value), True, key)
            elif key == "tracks[].is_instrumental":
                writes[ref] = ("Y" if tr.is_instrumental else "N", True, key)
            elif key == "tracks[].isrc":
                writes[ref] = (tr.isrc.value or "", True, key)
            elif key == "tracks[].track_code":
                writes[ref] = (tr.track_code.value or "", True, key)
            elif key == "tracks[].is_title_track":
                val = "Title" if tr.is_title_track else ""
                writes[ref] = (val, True, key)
            elif key == "tracks[].remarks":
                rem = tr.remarks.value or ("Title" if tr.is_title_track else "")
                writes[ref] = (rem, True, key)
            elif key == "tracks[].lyrics":
                if tr.lyrics.value:
                    cleaned_lyr, _ = clean_lyrics(tr.lyrics.value)
                    writes[ref] = (cleaned_lyr, True, key)
                else:
                    ex = sheet.cells.get(ref)
                    if ex and ex.value.strip() and not ex.formula:
                        writes[ref] = ("", True, key)
            elif key == "tracks[].explicit":
                writes[ref] = (tr.explicit, True, key)
            elif key == "tracks[].language_audio":
                lang = "zxx" if tr.is_instrumental else (tr.language_audio.value or "ko")
                writes[ref] = (lang, True, key)
            elif key == "tracks[].duration":
                if tr.duration.value:
                    writes[ref] = (tr.duration.value, True, key)
                else:
                    ex = sheet.cells.get(ref)
                    if ex and ex.value.strip() and not ex.formula:
                        writes[ref] = ("", True, key)
            elif key == "tracks[].audio_filename":
                if tr.audio_filename.value:
                    writes[ref] = (tr.audio_filename.value, True, key)
                else:
                    ex = sheet.cells.get(ref)
                    if ex and ex.value.strip() and not ex.formula:
                        writes[ref] = ("", True, key)
            elif key == "tracks[].genre":
                g = tr.genre.value or release.album.genre_primary.value or ""
                if g and eff_market == "GLOBAL":
                    g = translate_genre_to_en(g)
                if g:
                    writes[ref] = (g, True, key)
                else:
                    ex = sheet.cells.get(ref)
                    if ex and ex.value.strip() and not ex.formula:
                        writes[ref] = ("", True, key)
            elif key == "tracks[].beat_purchased":
                bp = tr.beat_purchased if tr.beat_purchased is not None else release.risk_gates.uses_leased_beat_or_nonexclusive_sample
                writes[ref] = ("O" if bp else "X", True, key)
            elif key == "tracks[].ai_disclosure":
                lvl = tr.ai_disclosure.classify(tr.is_instrumental) if tr.ai_disclosure else "NONE"
                ai_label = {
                    "NONE": "생성형 AI 미사용",
                    "PARTIAL": "일부 생성형 AI",
                    "FULL": "전체 생성형 AI",
                }.get(lvl, "생성형 AI 미사용")
                writes[ref] = (ai_label, True, key)

        single_row_only_keys = {
            "tracks[].disc_no",
            "tracks[].track_no",
            "tracks[].is_title_track",
            "tracks[].genre",
            "tracks[].duration",
            "tracks[].isrc",
            "tracks[].track_code",
            "tracks[].explicit",
            "tracks[].beat_purchased",
            "tracks[].ai_disclosure",
            "album.genre_primary",
        }
        kr_off = 0 if plan.paired_row_locales[0] == "KR" else 1
        en_off = 1 - kr_off

        for t_idx, tr in enumerate(release.tracks):
            base_row = plan.track_start_row + t_idx * stride
            for col_idx, key in plan.table_col_mappings.items():
                col_mkt: TargetMarket = plan.table_col_markets.get(col_idx, target_market)  # type: ignore[assignment]
                if stride == 2 and col_idx not in merged_pair_cols and key not in single_row_only_keys:
                    en_key = "tracks[].title_en" if key == "tracks[].title_kr" else key
                    write_track_cell(base_row + kr_off, col_idx, tr, key, "KR")
                    write_track_cell(base_row + en_off, col_idx, tr, en_key, "GLOBAL")
                else:
                    write_track_cell(base_row, col_idx, tr, key, col_mkt)

        # Clear any leftover data in unused trailing track rows (e.g., overwriting an already-filled sheet)
        if plan.track_end_row is not None:
            used_end_row = plan.track_start_row + len(release.tracks) * stride - 1
            if plan.track_end_row > used_end_row:
                index_keys = {"tracks[].disc_no", "tracks[].track_no"}
                for slot_base in range(used_end_row + 1, plan.track_end_row + 1, stride):
                    slot_end = min(slot_base + stride - 1, plan.track_end_row)
                    has_leftover_data = any(
                        (
                            (co := sheet.cells.get(make_cell_ref(rr, col_idx))) is not None
                            and not co.is_merged_non_anchor
                            and not co.formula
                            and bool(co.value.strip())
                        )
                        for rr in range(slot_base, slot_end + 1)
                        for col_idx, key in plan.table_col_mappings.items()
                        if key not in index_keys
                    )
                    for rr in range(slot_base, slot_end + 1):
                        for col_idx, key in plan.table_col_mappings.items():
                            co = sheet.cells.get(make_cell_ref(rr, col_idx))
                            if co and not co.is_merged_non_anchor and not co.formula and co.value.strip():
                                if key not in index_keys or has_leftover_data:
                                    writes[co.ref] = ("", True, key)

    # 3. Secondary Participant Table (e.g. below track table)
    sec = getattr(plan, "secondary_table", None)
    if sec is not None and sec.kind == "PARTICIPANTS" and sec.col_mappings:
        participants = derive_participants(release)
        sec_capacity = max(0, sec.end_row - sec.start_row + 1)
        for p_idx, p in enumerate(participants[:sec_capacity]):
            row_num = sec.start_row + delta + p_idx
            is_new_val = "신규" if (p.is_new is True or (p.is_new is None and not p.melon_url)) else "기존"
            for col_idx, pkey in sec.col_mappings.items():
                ref = make_cell_ref(row_num, col_idx)
                if pkey == "participants[].is_new":
                    writes[ref] = (is_new_val, True, pkey)
                elif pkey == "participants[].role":
                    writes[ref] = (p.role or "", True, pkey)
                elif pkey == "participants[].name":
                    writes[ref] = (p.name, True, pkey)
                elif pkey == "participants[].real_name":
                    if p.real_name:
                        writes[ref] = (p.real_name, True, pkey)
                elif pkey == "participants[].melon_url":
                    writes[ref] = (p.melon_url or "신규", True, pkey)
                elif pkey == "participants[].spotify_url":
                    writes[ref] = (p.spotify_url or "신규", True, pkey)
                elif pkey == "participants[].apple_music_url":
                    writes[ref] = (p.apple_music_url or "신규", True, pkey)
                elif pkey == "participants[].youtube_music_url":
                    writes[ref] = (p.youtube_music_url or "신규", True, pkey)
        for p_idx in range(len(participants), sec_capacity):
            row_num = sec.start_row + delta + p_idx
            for col_idx, pkey in sec.col_mappings.items():
                ref = make_cell_ref(row_num, col_idx)
                co = sheet.cells.get(ref)
                if co and not co.is_merged_non_anchor and not co.formula and co.value.strip():
                    writes[ref] = ("", True, pkey)

    # Apply explicit user cell overrides last
    for ref, override_val in cell_overrides.items():
        existing = writes.get(ref)
        mkey = existing[2] if existing else "user_override"
        writes[ref.upper()] = (override_val, True, mkey)

    return writes, dv_violations, delta


def patch_xlsx_bytes(
    wb: ParsedWorkbook,
    plans: list[MappedSheetPlan],
    release: CanonicalRelease,
    target_market: TargetMarket = "BOTH",
    cell_overrides: Optional[dict[str, str]] = None,
) -> tuple[bytes, list[tuple[str, str, list[str]]], list[str]]:
    """
    Lossless surgical OOXML patcher.
    Preserves styles, drawings, media, theme, customXml, formulas verbatim;
    removes xl/calcChain.xml & its rel/content-type entries cleanly.
    """
    if wb.file_format != "xlsx":
        raise ValueError("patch_xlsx_bytes requires an .xlsx template.")

    plan_by_sheet = {p.sheet_name: p for p in plans}
    sheet_by_path = {s.xml_path: s for s in wb.sheets}
    all_dv_violations: list[tuple[str, str, list[str]]] = []
    warnings: list[str] = []

    out_buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(wb.raw_bytes), "r") as zin:
        has_calc_chain = any(n.lower() == "xl/calcchain.xml" for n in zin.namelist())

        zip_budget = [0]
        with zipfile.ZipFile(out_buf, "w") as zout:
            for item in zin.infolist():
                low_name = item.filename.lower()

                # Remove xl/calcChain.xml so Excel recalculates cleanly without repair warning
                if low_name == "xl/calcchain.xml":
                    continue

                raw_entry = read_zip_entry_bounded(zin, item, zip_budget)

                if has_calc_chain and low_name == "xl/_rels/workbook.xml.rels":
                    raw_entry = _strip_calc_chain_rel(raw_entry)
                elif has_calc_chain and low_name == "[content_types].xml":
                    raw_entry = _strip_calc_chain_ct(raw_entry)
                elif item.filename in sheet_by_path:
                    psheet = sheet_by_path[item.filename]
                    plan = plan_by_sheet.get(psheet.name)
                    if plan and (plan.album_kv_targets or plan.table_col_mappings):
                        writes, dv_v, delta = build_cell_assignments(
                            release, psheet, plan, target_market, cell_overrides
                        )
                        all_dv_violations.extend(dv_v)
                        raw_entry, f_skips = _patch_sheet_xml(
                            raw_entry, psheet, plan, writes, delta
                        )
                        for fref in f_skips:
                            warnings.append(f"수식 셀 보호로 덮어쓰기를 건너뛰었습니다: {fref}")

                # Preserve original ZipInfo compression method and flags for untouched entries
                new_info = zipfile.ZipInfo(item.filename, date_time=item.date_time)
                new_info.compress_type = item.compress_type
                new_info.external_attr = item.external_attr
                zout.writestr(new_info, raw_entry)

    return out_buf.getvalue(), all_dv_violations, warnings


def _patch_sheet_xml(
    xml_bytes: bytes,
    psheet: ParsedSheet,
    plan: MappedSheetPlan,
    writes: dict[str, tuple[str | int | None, bool, str]],
    row_delta: int,
) -> tuple[bytes, list[str]]:
    decls = _extract_ns_decls(xml_bytes)
    root = ET.fromstring(xml_bytes)
    sheet_data = root.find(f"{{{MAIN_NS}}}sheetData")
    if sheet_data is None:
        return xml_bytes, []

    formula_skips: list[str] = []

    # Dynamic row insertion if tracks exceed template track capacity
    template_row_el: Optional[ET.Element] = None
    stride = max(1, getattr(plan, "track_row_stride", 1))
    extra_pair_merges: dict[tuple[int, int], str] = {}

    if row_delta > 0 and plan.track_end_row is not None and plan.footer_start_row is not None:
        anchor_row_num = plan.track_end_row
        pair_row_els: list[Optional[ET.Element]] = [None] * stride
        for r_el in sheet_data.findall(f"{{{MAIN_NS}}}row"):
            r_idx = int(r_el.attrib.get("r", "0"))
            if stride == 1 and r_idx == anchor_row_num:
                template_row_el = copy.deepcopy(r_el)
                break
            if stride > 1 and (anchor_row_num - stride + 1) <= r_idx <= anchor_row_num:
                pair_row_els[r_idx - (anchor_row_num - stride + 1)] = copy.deepcopy(r_el)
        if stride > 1:
            template_row_el = pair_row_els[-1]

        # Shift all rows >= footer_start_row downward by row_delta
        rows_to_shift = [
            r_el
            for r_el in sheet_data.findall(f"{{{MAIN_NS}}}row")
            if int(r_el.attrib.get("r", "0")) >= plan.footer_start_row
        ]
        for r_el in sorted(rows_to_shift, key=lambda x: int(x.attrib["r"]), reverse=True):
            old_r = int(r_el.attrib["r"])
            new_r = old_r + row_delta
            r_el.attrib["r"] = str(new_r)
            for c_el in r_el.findall(f"{{{MAIN_NS}}}c"):
                old_ref = c_el.attrib.get("r", "")
                if old_ref:
                    _, col_idx = parse_cell_ref(old_ref)
                    c_el.attrib["r"] = make_cell_ref(new_r, col_idx)

        # Shift mergeCells below anchor_row_num and clone pair merges if stride > 1
        merge_parent = root.find(f"{{{MAIN_NS}}}mergeCells")
        pair_merge_templates: list[tuple[int, int, int, int]] = []
        if merge_parent is not None:
            pair_start = anchor_row_num - stride + 1
            for mc in merge_parent.findall(f"{{{MAIN_NS}}}mergeCell"):
                rng = mc.attrib.get("ref", "")
                if not rng:
                    continue
                r1, c1, r2, c2 = parse_range_ref(rng)
                if stride > 1 and r1 >= pair_start and r2 <= anchor_row_num:
                    pair_merge_templates.append((r1 - pair_start, c1, r2 - pair_start, c2))
                elif stride > 1 and plan.track_start_row is not None and r1 == plan.track_start_row and r2 == anchor_row_num:
                    mc.attrib["ref"] = f"{make_cell_ref(r1, c1)}:{make_cell_ref(r2 + row_delta, c2)}"
                else:
                    mc.attrib["ref"] = _shift_range(rng, anchor_row_num, row_delta)

        # Create cloned rows & merges for newly added paired track slots
        if stride > 1 and any(pair_row_els):
            extra_slots = row_delta // stride
            for slot_idx in range(extra_slots):
                base_new_r = anchor_row_num + 1 + slot_idx * stride
                for off in range(stride):
                    new_r = base_new_r + off
                    tmpl = pair_row_els[off]
                    if tmpl is not None:
                        new_row = _ensure_row_element(sheet_data, new_r, template_row=tmpl)
                        # Preserve static script-indicator labels (like "한글" / "영문") on unmapped cols
                        orig_src_r = anchor_row_num - stride + 1 + off
                        for c_idx in range(1, psheet.max_col + 1):
                            if c_idx in plan.table_col_mappings:
                                continue
                            orig_c = psheet.cells.get(make_cell_ref(orig_src_r, c_idx))
                            if orig_c and not orig_c.is_merged_non_anchor and orig_c.value.strip() in ("한글", "영문", "국문", "영어", "KR", "EN", "KO"):
                                _set_cell_value(sheet_data, make_cell_ref(new_r, c_idx), orig_c.value.strip(), force_string=True)
                if merge_parent is not None:
                    for dr1, c1, dr2, c2 in pair_merge_templates:
                        nr1 = base_new_r + dr1
                        nr2 = base_new_r + dr2
                        n_anc = make_cell_ref(nr1, c1)
                        new_rng = f"{n_anc}:{make_cell_ref(nr2, c2)}"
                        ET.SubElement(merge_parent, f"{{{MAIN_NS}}}mergeCell", {"ref": new_rng})
                        for rr in range(nr1, nr2 + 1):
                            for cc in range(c1, c2 + 1):
                                extra_pair_merges[(rr, cc)] = n_anc
            if merge_parent is not None:
                merge_parent.attrib["count"] = str(len(merge_parent.findall(f"{{{MAIN_NS}}}mergeCell")))

        # Shift dataValidations
        for dv in root.findall(f".//{{{MAIN_NS}}}dataValidation"):
            sq = dv.attrib.get("sqref", "")
            if sq:
                dv.attrib["sqref"] = " ".join(
                    _shift_range(part, anchor_row_num, row_delta) for part in sq.split()
                )

        # Update dimension ref
        dim_el = root.find(f"{{{MAIN_NS}}}dimension")
        if dim_el is not None and "ref" in dim_el.attrib:
            dim_el.attrib["ref"] = _shift_range(dim_el.attrib["ref"], anchor_row_num, row_delta)

    # Build authoritative final merge map from all <mergeCell> entries in the patched sheet
    final_merge_anchor_map: dict[tuple[int, int], str] = {}
    merge_parent_final = root.find(f"{{{MAIN_NS}}}mergeCells")
    if merge_parent_final is not None:
        for mc in merge_parent_final.findall(f"{{{MAIN_NS}}}mergeCell"):
            rng = mc.attrib.get("ref", "")
            if not rng:
                continue
            r1, c1, r2, c2 = parse_range_ref(rng)
            anc = make_cell_ref(r1, c1)
            for rr in range(r1, r2 + 1):
                for cc in range(c1, c2 + 1):
                    final_merge_anchor_map[(rr, cc)] = anc

    # Apply cell writes (always target anchor if merged; never write into non-anchor merged cells)
    written_anchors: set[str] = set()
    for ref, (val, force_str, _) in writes.items():
        r, c = parse_cell_ref(ref)
        target_ref = final_merge_anchor_map.get((r, c), ref)
        if target_ref != ref and (target_ref in writes or target_ref in written_anchors):
            continue
        written_anchors.add(target_ref)
        ok = _set_cell_value(
            sheet_data,
            target_ref,
            val,
            force_string=force_str,
            template_row=template_row_el,
        )
        if not ok:
            formula_skips.append(target_ref)

    return _serialize_xml_with_decls(root, decls), formula_skips


def _strip_calc_chain_rel(xml_bytes: bytes) -> bytes:
    decls = _extract_ns_decls(xml_bytes)
    root = ET.fromstring(xml_bytes)
    for rel in list(root):
        tgt = rel.attrib.get("Target", "").lower()
        typ = rel.attrib.get("Type", "").lower()
        if "calcchain" in tgt or "calcchain" in typ:
            root.remove(rel)
    return _serialize_xml_with_decls(root, decls)


def _strip_calc_chain_ct(xml_bytes: bytes) -> bytes:
    decls = _extract_ns_decls(xml_bytes)
    root = ET.fromstring(xml_bytes)
    for ov in list(root):
        if "calcchain" in ov.attrib.get("PartName", "").lower():
            root.remove(ov)
    return _serialize_xml_with_decls(root, decls)


_CSV_FORMULA_RE = re.compile(r"^[=+\-@\t\r]")
_CSV_NUMERIC_RE = re.compile(r"^[+-]?\d+(?:\.\d+)?$")


def sanitize_csv_cell(value: object) -> object:
    """Neutralize spreadsheet formula injection on string CSV cells while preserving numbers."""
    if not isinstance(value, str) or not value:
        return value
    if _CSV_FORMULA_RE.match(value) and not _CSV_NUMERIC_RE.match(value):
        return f"'{value}"
    return value


def export_csv_bytes(
    release: CanonicalRelease,
    target_market: TargetMarket = "BOTH",
    encoding: Optional[str] = None,
) -> bytes:
    """Export flat-row release CSV. Defaults to utf-8-sig (BOM) for KR/BOTH and utf-8 for GLOBAL."""
    if encoding is None:
        encoding = "utf-8" if target_market == "GLOBAL" else "utf-8-sig"

    buf = io.StringIO()
    writer = csv.writer(buf, lineterminator="\r\n")
    headers = [
        "Disc#",
        "Track#",
        "Album Title",
        "Album Artist",
        "Album Type",
        "Release Date",
        "Label",
        "Genre",
        "UPC",
        "Track Title",
        "Track Artist",
        "Featured Artist",
        "Lyricist",
        "Composer",
        "Arranger",
        "Producer",
        "ISRC",
        "Explicit",
        "Audio Language",
        "Title Track",
    ]
    writer.writerow(headers)
    a = release.album
    alb_title = (
        to_apple_title_case(a.title_en.value or a.title_kr.value or "")
        if target_market == "GLOBAL"
        else (a.title_kr.value or a.title_en.value or "")
    )
    alb_artist = ", ".join(a.primary_artists.value or [])

    for tr in release.tracks:
        t_artist = ", ".join(tr.primary_artists.value or a.primary_artists.value or [])
        row = [
            tr.disc_no,
            tr.track_no,
            alb_title,
            alb_artist,
            a.album_type.value or "",
            a.release_date.value or "",
            a.label_name.value or "",
            a.genre_primary.value or "",
            a.upc.value or "",
            _format_target_title(tr, target_market),
            t_artist,
            ", ".join(tr.featured_artists.value or []),
            "" if tr.is_instrumental else ", ".join(tr.lyricist.value or []),
            ", ".join(tr.composer.value or []),
            ", ".join(tr.arranger.value or []),
            ", ".join(tr.producer.value or []),
            tr.isrc.value or "",
            tr.explicit,
            "zxx" if tr.is_instrumental else (tr.language_audio.value or "ko"),
            "Y" if tr.is_title_track else "N",
        ]
        writer.writerow([sanitize_csv_cell(v) for v in row])
    return buf.getvalue().encode(encoding)


def export_zip_bytes(files: dict[str, bytes]) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        for fname, content in files.items():
            z.writestr(fname, content)
    return buf.getvalue()
