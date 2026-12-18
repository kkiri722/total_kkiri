from __future__ import annotations

import re
from typing import Optional

from app.compiler.layout_mapper import MappedSheetPlan
from app.compiler.ooxml_patcher import build_cell_assignments
from app.compiler.ooxml_reader import ParsedSheet, ParsedWorkbook, make_cell_ref, parse_cell_ref
from app.qa.helpers import to_apple_title_case
from app.schemas.qa import CellSeverity, QAIssue
from app.schemas.release import CanonicalRelease, ExtractedField, TargetMarket, TrustTier
from app.schemas.sheet import ProvenanceSpan, SheetCellPreview, SheetPreview


def _get_field_meta(
    release: CanonicalRelease,
    mapped_key: str,
    track_idx: Optional[int],
) -> tuple[Optional[ProvenanceSpan], bool, Optional[TrustTier], list[str]]:
    """Return (ProvenanceSpan, is_inferred, trust_tier, trust_warnings) for a canonical key."""
    ef: Optional[ExtractedField] = None
    if mapped_key.startswith("album."):
        attr = mapped_key.split(".", 1)[1]
        if attr == "type":
            attr = "album_type"
        ef = getattr(release.album, attr, None)
    elif mapped_key.startswith("tracks[].") and track_idx is not None:
        if 0 <= track_idx < len(release.tracks):
            attr = mapped_key.split(".", 1)[1]
            ef = getattr(release.tracks[track_idx], attr, None)
    if not isinstance(ef, ExtractedField):
        return None, False, None, []
    span = None
    if ef.char_start is not None and ef.char_end is not None:
        span = ProvenanceSpan(char_start=ef.char_start, char_end=ef.char_end)
    return span, (ef.mode == "INFERRED"), ef.trust_tier, list(ef.trust_warnings)


def _match_issue_for_cell(
    issues: list[QAIssue],
    ref: str,
    mapped_key: Optional[str],
    track_idx: Optional[int],
    release: Optional[CanonicalRelease] = None,
    has_title_en_col: bool = False,
) -> Optional[QAIssue]:
    # Direct cell_ref match first
    for iss in issues:
        if iss.cell_ref and iss.cell_ref.upper() == ref.upper():
            return iss
    if not mapped_key:
        return None
    expected_keys = [
        mapped_key.replace("[]", f"[{track_idx}]")
        if (mapped_key.startswith("tracks[]") and track_idx is not None)
        else mapped_key
    ]
    # On single-title sheets without a separate title_en column, surface English-title issues
    # (e.g. TTL-02 Apple Title Case, TTL-04 Inst. formatting) on the title_kr cell when identical.
    if (
        mapped_key == "tracks[].title_kr"
        and not has_title_en_col
        and track_idx is not None
        and release is not None
        and 0 <= track_idx < len(release.tracks)
    ):
        tr = release.tracks[track_idx]
        if (tr.title_kr.value or "") and (tr.title_kr.value or "") == (tr.title_en.value or ""):
            expected_keys.append(f"tracks[{track_idx}].title_en")
    # Prefer ERROR over WARN
    matched = [i for i in issues if i.field_key in expected_keys]
    if not matched:
        return None
    matched.sort(key=lambda i: 0 if i.severity == "ERROR" else 1)
    return matched[0]


def build_sheet_previews(
    wb: ParsedWorkbook,
    plans: list[MappedSheetPlan],
    release: Optional[CanonicalRelease] = None,
    issues: Optional[list[QAIssue]] = None,
    target_market: TargetMarket = "BOTH",
    cell_overrides: Optional[dict[str, str]] = None,
) -> tuple[list[SheetPreview], list[tuple[str, str, list[str]]]]:
    """Build UI-ready SheetPreview list for inspection or compiled review."""
    issues = issues or []
    plan_by_sheet = {p.sheet_name: p for p in plans}
    previews: list[SheetPreview] = []
    all_dv_violations: list[tuple[str, str, list[str]]] = []

    for psheet in wb.sheets:
        plan = plan_by_sheet.get(psheet.name)
        writes: dict[str, tuple[str | int | None, bool, str]] = {}
        delta = 0
        if release is not None and plan is not None and (plan.album_kv_targets or plan.table_col_mappings):
            writes, dv_v, delta = build_cell_assignments(
                release, psheet, plan, target_market, cell_overrides
            )
            all_dv_violations.extend(dv_v)

        header_refs = {cm.header_ref for cm in (plan.column_mappings if plan else [])}
        has_title_en_col = bool(
            plan and any(v == "tracks[].title_en" for v in (plan.table_col_mappings or {}).values())
        )
        # Map cell_ref -> mapped_key + track_idx
        ref_meta: dict[str, tuple[str, Optional[int]]] = {}
        stride = max(1, getattr(plan, "track_row_stride", 1)) if plan else 1
        for ref, (_, _, mkey) in writes.items():
            t_idx: Optional[int] = None
            if plan and plan.track_start_row is not None and mkey.startswith("tracks[]"):
                r_num, _ = parse_cell_ref(ref)
                if r_num >= plan.track_start_row:
                    t_idx = (r_num - plan.track_start_row) // stride
            ref_meta[ref.upper()] = (mkey, t_idx)

        max_written_row = max((parse_cell_ref(ref)[0] for ref in writes), default=0)
        max_written_col = max((parse_cell_ref(ref)[1] for ref in writes), default=0)
        effective_max_row = max(psheet.max_row + delta, max_written_row)
        effective_max_col = min(max(psheet.max_col, max_written_col), 22)

        cells_out: list[SheetCellPreview] = []
        seen_refs: set[str] = set()

        # Render existing cells + newly written/expanded cells
        for r in range(1, effective_max_row + 1):
            for c in range(1, effective_max_col + 1):
                ref = make_cell_ref(r, c)
                orig_r = r - delta if (delta > 0 and plan and plan.footer_start_row and r >= plan.footer_start_row + delta) else r
                orig_cell = psheet.cells.get(make_cell_ref(orig_r, c)) if orig_r >= 1 else None
                if delta > 0 and plan and plan.track_end_row and plan.track_end_row < r < (plan.footer_start_row or 9999) + delta:
                    src_r = plan.track_end_row - stride + 1 + ((r - plan.track_end_row - 1) % stride)
                    orig_cell = psheet.cells.get(make_cell_ref(src_r, c))

                if orig_cell and orig_cell.is_merged_non_anchor:
                    continue

                write_entry = writes.get(ref)
                orig_val = orig_cell.value if orig_cell else ""
                if orig_cell and orig_cell.formula:
                    orig_val = f"={orig_cell.formula}"

                if write_entry is None and not orig_val and not (orig_cell and (orig_cell.row_span > 1 or orig_cell.col_span > 1)):
                    continue

                val_str = orig_val
                original_before_autofix: Optional[str] = None
                mapped_key: Optional[str] = None
                track_idx: Optional[int] = None
                severity: CellSeverity = "PASS"
                trust_tier: Optional[TrustTier] = None
                trust_warnings: list[str] = []
                provenance: Optional[ProvenanceSpan] = None

                if write_entry is not None:
                    w_val, _, mkey = write_entry
                    val_str = "" if w_val is None else str(w_val)
                    mapped_key = mkey
                    _, track_idx = ref_meta.get(ref.upper(), (mkey, None))

                    if release is not None:
                        provenance, is_inferred, trust_tier, trust_warnings = _get_field_meta(
                            release, mkey, track_idx
                        )
                        # Mark AUTO_FIXED when target transform modified original raw input
                        if mkey in ("tracks[].title_kr", "tracks[].title_en") and track_idx is not None and 0 <= track_idx < len(release.tracks):
                            raw_t = release.tracks[track_idx].title_kr.value or ""
                            if raw_t and val_str != raw_t:
                                original_before_autofix = raw_t
                                severity = "AUTO_FIXED"
                        elif mkey == "tracks[].lyrics" and track_idx is not None and 0 <= track_idx < len(release.tracks):
                            raw_l = release.tracks[track_idx].lyrics.value or ""
                            if raw_l and val_str != raw_l:
                                original_before_autofix = "(원문 섹션라벨/문장부호 포함)"
                                severity = "AUTO_FIXED"
                        elif is_inferred:
                            severity = "WARN"

                iss = (
                    _match_issue_for_cell(
                        issues,
                        ref,
                        mapped_key,
                        track_idx,
                        release=release,
                        has_title_en_col=has_title_en_col,
                    )
                    if release
                    else None
                )
                if iss is not None:
                    severity = iss.severity

                is_hdr = ref in header_refs or (
                    plan is not None and plan.header_row is not None and r == plan.header_row
                )
                r_span = orig_cell.row_span if orig_cell else 1
                c_span = orig_cell.col_span if orig_cell else 1

                if ref not in seen_refs:
                    seen_refs.add(ref)
                    cells_out.append(
                        SheetCellPreview(
                            ref=ref,
                            row=r,
                            col=c,
                            value=val_str,
                            original_value=original_before_autofix,
                            row_span=r_span,
                            col_span=c_span,
                            is_header=is_hdr,
                            mapped_key=mapped_key,
                            track_index=track_idx,
                            severity=severity,
                            trust_tier=trust_tier,
                            trust_warnings=trust_warnings,
                            issue=iss,
                            provenance=provenance,
                            bg_hex=orig_cell.bg_hex if orig_cell else None,
                            is_bold=orig_cell.is_bold if orig_cell else False,
                            text_align=orig_cell.text_align if orig_cell else None,
                        )
                    )

        previews.append(
            SheetPreview(
                name=psheet.name,
                max_row=effective_max_row,
                max_col=effective_max_col,
                layout_type=plan.layout_type if plan else "UNKNOWN",
                cells=cells_out,
                column_mappings=plan.column_mappings if plan else [],
                data_validations=psheet.data_validations,
                col_widths=psheet.col_widths,
            )
        )

    return previews, all_dv_violations
