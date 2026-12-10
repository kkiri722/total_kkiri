from __future__ import annotations

import io
import re
import zipfile
import xml.etree.ElementTree as ET

from app.compiler.layout_mapper import analyze_workbook
from app.compiler.ooxml_reader import make_cell_ref, read_template_bytes
from app.schemas.sheet import TemplateClassificationResult

_FILENAME_EXAMPLE_RE = re.compile(r"(\(예시\)|예시|예제|\bsample\b|\bexample\b|\bguide\b|가이드)", re.I)
_CONTENT_EXAMPLE_MARKERS = (
    "010-0000-0000",
    "홍길동",
    "8recordz",
    "swing@314.co.kr",
    "example@",
    "sample@",
)
_STATIC_INDEX_KEYS = {"tracks[].disc_no", "tracks[].track_no"}
_STATIC_SCRIPT_VALUES = {"한글", "영문", "국문", "영어", "kr", "en", "ko", "-", ""}


def _is_placeholder_or_empty(val: str) -> bool:
    s = val.strip()
    if s in ("", "@", "-"):
        return True
    if any(tok in s for tok in ("기입 금지", "기발행", "미기입시", "YYYY-MM-DD", "○○", "{{", "예:")):
        return True
    return False


def classify_template_bytes(raw_bytes: bytes, filename: str) -> TemplateClassificationResult:
    has_fn_example = bool(_FILENAME_EXAMPLE_RE.search(filename))
    try:
        wb = read_template_bytes(raw_bytes, filename)
    except Exception as exc:
        return TemplateClassificationResult(
            filename=filename,
            file_format="xlsx",
            role="UNKNOWN",
            empty_ratio=0.0,
            slot_count=0,
            has_example_marker=has_fn_example,
            confidence=0.2,
            reason=f"양식 파싱 실패: {exc}",
        )

    if wb.file_format == "docx":
        sheet = wb.sheets[0]
        targets = sheet.docx_targets
        slot_count = len(targets)
        empty_cnt = sum(
            1
            for sl in targets.values()
            if sl.get("kind") == "paragraph_placeholder"
            or str(sl.get("existing_text", "")).strip() in ("", "@", "-")
        )
        empty_ratio = round(empty_cnt / slot_count, 3) if slot_count > 0 else 0.0

        doc_has_ref_notice = False
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as z:
                root = ET.fromstring(z.read("word/document.xml"))
                full_txt = "".join(t.text or "" for t in root.iter() if t.tag.endswith("}t"))
                if "참고용" in full_txt and "작성하여 전달주시는 서류가 아니며" in full_txt:
                    doc_has_ref_notice = True
        except Exception:
            pass

        has_ex = has_fn_example or doc_has_ref_notice
        if has_ex:
            return TemplateClassificationResult(
                filename=filename,
                file_format="docx",
                role="EXAMPLE_TEMPLATE",
                empty_ratio=empty_ratio,
                slot_count=slot_count,
                has_example_marker=True,
                confidence=0.95,
                reason="예시/참고용 표식 감지 — 채울 양식이 아닌 참고 문서",
            )
        if slot_count >= 2 and empty_ratio >= 0.5:
            return TemplateClassificationResult(
                filename=filename,
                file_format="docx",
                role="TARGET_TEMPLATE",
                empty_ratio=empty_ratio,
                slot_count=slot_count,
                has_example_marker=False,
                confidence=0.92,
                reason=f"기입 가능 슬롯 {slot_count}개 감지 (공란률 {int(empty_ratio * 100)}%) — 채울 Word 양식",
            )
        if slot_count >= 2:
            return TemplateClassificationResult(
                filename=filename,
                file_format="docx",
                role="SOURCE_SHEET",
                empty_ratio=empty_ratio,
                slot_count=slot_count,
                has_example_marker=False,
                confidence=0.85,
                reason=f"슬롯 대부분이 이미 작성됨 (공란률 {int(empty_ratio * 100)}%)",
            )
        return TemplateClassificationResult(
            filename=filename,
            file_format="docx",
            role="UNKNOWN",
            empty_ratio=empty_ratio,
            slot_count=slot_count,
            has_example_marker=False,
            confidence=0.4,
            reason="자동 기입 가능한 표/플레이스홀더 슬롯이 부족한 Word 문서",
        )

    # xlsx / csv — inspect ALL sheets so multi-sheet workbooks (e.g. album sheet + track sheet) are detected properly
    plans = analyze_workbook(wb, allow_llm=False)

    total_cells = 0
    empty_cells = 0
    slot_count = 0
    found_content_example = False

    for plan, psheet in zip(plans, wb.sheets):
        slot_count += len(plan.album_kv_targets) + len(plan.table_col_mappings)

        # Check KV target cells
        for _, target_ref in plan.album_kv_targets.items():
            total_cells += 1
            cell = psheet.cells.get(target_ref)
            val = cell.value if cell else ""
            if any(m in val.lower() for m in _CONTENT_EXAMPLE_MARKERS):
                found_content_example = True
            if _is_placeholder_or_empty(val):
                empty_cells += 1

        # Check first 5 track rows (excluding static index/script columns)
        if plan.track_start_row is not None and plan.table_col_mappings:
            stride = max(1, plan.track_row_stride)
            max_sample_row = min(
                plan.track_end_row or (plan.track_start_row + 5 * stride - 1),
                plan.track_start_row + 5 * stride - 1,
            )
            for r in range(plan.track_start_row, max_sample_row + 1):
                for col_idx, key in plan.table_col_mappings.items():
                    if key in _STATIC_INDEX_KEYS:
                        continue
                    cell = psheet.cells.get(make_cell_ref(r, col_idx))
                    if cell and cell.is_merged_non_anchor:
                        continue
                    val = cell.value if cell else ""
                    if val.strip().lower() in _STATIC_SCRIPT_VALUES and key not in ("tracks[].title_kr",):
                        empty_cells += 1
                        total_cells += 1
                        continue
                    total_cells += 1
                    if any(m in val.lower() for m in _CONTENT_EXAMPLE_MARKERS):
                        found_content_example = True
                    if _is_placeholder_or_empty(val):
                        empty_cells += 1

        # Also scan top 15 rows for any obvious example contact values
        if not found_content_example:
            for r in range(1, min(psheet.max_row + 1, 18)):
                for c in range(1, min(psheet.max_col + 1, 16)):
                    cell = psheet.cells.get(make_cell_ref(r, c))
                    if cell and cell.value and any(m in cell.value.lower() for m in _CONTENT_EXAMPLE_MARKERS):
                        found_content_example = True
                        break
                if found_content_example:
                    break

    empty_ratio = round(empty_cells / total_cells, 3) if total_cells > 0 else 1.0
    has_ex = has_fn_example or found_content_example

    if has_ex:
        return TemplateClassificationResult(
            filename=filename,
            file_format=wb.file_format,
            role="EXAMPLE_TEMPLATE",
            empty_ratio=empty_ratio,
            slot_count=slot_count,
            has_example_marker=True,
            confidence=0.96,
            reason="예시/샘플 표식 감지 — 빈 양식이 아닌 참고용 예시 파일",
        )
    if slot_count == 0:
        return TemplateClassificationResult(
            filename=filename,
            file_format=wb.file_format,
            role="UNKNOWN",
            empty_ratio=empty_ratio,
            slot_count=0,
            has_example_marker=False,
            confidence=0.3,
            reason="발매정보 라벨/트랙 헤더가 감지되지 않은 시트",
        )
    if empty_ratio >= 0.65:
        return TemplateClassificationResult(
            filename=filename,
            file_format=wb.file_format,
            role="TARGET_TEMPLATE",
            empty_ratio=empty_ratio,
            slot_count=slot_count,
            has_example_marker=False,
            confidence=0.94,
            reason=f"데이터 칸 공란률 {int(empty_ratio * 100)}% — 채워야 할 빈 유통 양식",
        )
    return TemplateClassificationResult(
        filename=filename,
        file_format=wb.file_format,
        role="SOURCE_SHEET",
        empty_ratio=empty_ratio,
        slot_count=slot_count,
        has_example_marker=False,
        confidence=0.9,
        reason=f"이미 데이터 {int((1 - empty_ratio) * 100)}% 작성됨 — 기존 작성본/참고 시트",
    )
