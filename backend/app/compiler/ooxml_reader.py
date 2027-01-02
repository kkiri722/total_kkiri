from __future__ import annotations

import csv
import hashlib
import io
import re
import zipfile
import zlib
import xml.etree.ElementTree as ET
from dataclasses import dataclass, field
from typing import Any, Literal, Optional


MAIN_NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
REL_NS = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
NS = {"m": MAIN_NS, "r": REL_NS}

MAX_TEMPLATE_FILE_BYTES = 10 * 1024 * 1024
MAX_ZIP_ENTRIES = 500
MAX_ZIP_UNCOMPRESSED_BYTES = 35 * 1024 * 1024
MAX_ZIP_SINGLE_ENTRY_BYTES = 15 * 1024 * 1024
_XML_FORBIDDEN_DECL_RE = re.compile(rb"<!(?:DOCTYPE|ENTITY)\b", re.IGNORECASE)


_ZIP_READ_CHUNK_BYTES = 64 * 1024


def read_zip_entry_bounded(
    zf: zipfile.ZipFile,
    info: zipfile.ZipInfo | str,
    budget_state: list[int] | None = None,
) -> bytes:
    """Stream a single ZIP entry while enforcing actual decompressed single and cumulative caps."""
    chunks: list[bytes] = []
    entry_size = 0
    with zf.open(info, "r") as fp:
        while True:
            chunk = fp.read(_ZIP_READ_CHUNK_BYTES)
            if not chunk:
                break
            entry_size += len(chunk)
            if entry_size > MAX_ZIP_SINGLE_ENTRY_BYTES:
                raise ValueError(
                    "압축 해제 크기가 비정상적으로 큰 양식 파일은 안전을 위해 처리할 수 없어요(최대 35MB)."
                )
            if budget_state is not None:
                budget_state[0] += len(chunk)
                if budget_state[0] > MAX_ZIP_UNCOMPRESSED_BYTES:
                    raise ValueError(
                        "압축 해제 크기가 비정상적으로 큰 양식 파일은 안전을 위해 처리할 수 없어요(최대 35MB)."
                    )
            chunks.append(chunk)
    return b"".join(chunks)


def validate_template_bytes(raw_bytes: bytes, filename: str = "") -> None:
    """Guard against oversized templates, zip bombs, and DTD/XXE XML declarations."""
    if len(raw_bytes) > MAX_TEMPLATE_FILE_BYTES:
        raise ValueError(
            "양식 파일 크기가 너무 커요(최대 10MB). 불필요한 시트나 이미지를 정리한 뒤 다시 올려주세요."
        )

    if raw_bytes.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as z:
                infos = z.infolist()
                if len(infos) > MAX_ZIP_ENTRIES:
                    raise ValueError(
                        "양식 파일 내부 항목이 너무 많아 안전을 위해 차단했어요. 표준 .xlsx/.docx 파일로 다시 저장해 올려주세요."
                    )
                header_total = 0
                for info in infos:
                    if info.file_size < 0 or info.file_size > MAX_ZIP_SINGLE_ENTRY_BYTES:
                        raise ValueError(
                            "압축 해제 크기가 비정상적으로 큰 양식 파일은 안전을 위해 처리할 수 없어요(최대 35MB)."
                        )
                    header_total += info.file_size
                    if header_total > MAX_ZIP_UNCOMPRESSED_BYTES:
                        raise ValueError(
                            "압축 해제 크기가 비정상적으로 큰 양식 파일은 안전을 위해 처리할 수 없어요(최대 35MB)."
                        )

                actual_budget = [0]
                for info in infos:
                    data = read_zip_entry_bounded(z, info, actual_budget)
                    name_low = info.filename.lower()
                    if name_low.endswith((".xml", ".rels")) and _XML_FORBIDDEN_DECL_RE.search(data):
                        raise ValueError(
                            "보안상 허용되지 않는 XML 선언(DOCTYPE/ENTITY)이 포함된 양식 파일입니다."
                        )
        except ValueError:
            raise
        except (zipfile.BadZipFile, OSError, zlib.error) as exc:
            raise ValueError(
                "끼리가 양식 파일을 열지 못했어요! 파일이 손상되었을 수 있으니 엑셀(.xlsx)이나 워드(.docx)에서 다시 저장해 올려주세요."
            ) from exc


def col_letters_to_index(letters: str) -> int:
    idx = 0
    for ch in letters.upper():
        idx = idx * 26 + (ord(ch) - ord("A") + 1)
    return idx


def index_to_col_letters(idx: int) -> str:
    chars: list[str] = []
    n = idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        chars.append(chr(65 + rem))
    return "".join(reversed(chars))


def parse_cell_ref(ref: str) -> tuple[int, int]:
    m = re.match(r"^([A-Za-z]+)(\d+)$", ref.strip())
    if not m:
        raise ValueError(f"Invalid cell ref: {ref}")
    return int(m.group(2)), col_letters_to_index(m.group(1))


def make_cell_ref(row: int, col: int) -> str:
    return f"{index_to_col_letters(col)}{row}"


def parse_range_ref(rng: str) -> tuple[int, int, int, int]:
    parts = rng.split(":")
    r1, c1 = parse_cell_ref(parts[0])
    if len(parts) == 2:
        r2, c2 = parse_cell_ref(parts[1])
    else:
        r2, c2 = r1, c1
    return min(r1, r2), min(c1, c2), max(r1, r2), max(c1, c2)


@dataclass
class ParsedCell:
    ref: str
    row: int
    col: int
    value: str = ""
    formula: Optional[str] = None
    style_idx: Optional[str] = None
    data_type: Optional[str] = None
    row_span: int = 1
    col_span: int = 1
    is_merged_non_anchor: bool = False
    anchor_ref: Optional[str] = None
    bg_hex: Optional[str] = None
    is_bold: bool = False
    text_align: Optional[str] = None


@dataclass
class ParsedSheet:
    name: str
    xml_path: str
    max_row: int = 1
    max_col: int = 1
    cells: dict[str, ParsedCell] = field(default_factory=dict)
    merged_ranges: list[str] = field(default_factory=list)
    # (row, col) -> (anchor_ref, row_span, col_span)
    merge_anchor_map: dict[tuple[int, int], tuple[str, int, int]] = field(default_factory=dict)
    data_validations: dict[str, list[str]] = field(default_factory=dict)
    docx_targets: dict[str, dict[str, Any]] = field(default_factory=dict)
    col_widths: dict[int, float] = field(default_factory=dict)


@dataclass
class ParsedWorkbook:
    file_format: Literal["xlsx", "csv", "docx"]
    sheets: list[ParsedSheet]
    template_fingerprint: str
    raw_bytes: bytes


def detect_file_format(raw_bytes: bytes, filename: str = "") -> Literal["xlsx", "csv", "docx"]:
    low_name = (filename or "").lower()
    if not raw_bytes or not raw_bytes.strip():
        raise ValueError(
            "끼리가 열어봤는데 비어 있는 파일이에요! 유통사 빈 양식(.xlsx, .docx, .csv)을 확인한 뒤 다시 올려주세요."
        )

    validate_template_bytes(raw_bytes, filename)

    if raw_bytes.startswith((b"PK\x03\x04", b"PK\x05\x06", b"PK\x07\x08")):
        try:
            with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as z:
                names_low = {n.lower() for n in z.namelist()}
        except (zipfile.BadZipFile, OSError, zlib.error) as exc:
            raise ValueError(
                "끼리가 양식 파일을 열지 못했어요! 파일이 손상되었을 수 있으니 엑셀(.xlsx)이나 워드(.docx)에서 다시 저장해 올려주세요."
            ) from exc

        if "word/document.xml" in names_low:
            return "docx"
        if "xl/workbook.xml" in names_low:
            return "xlsx"
        if "contents/header.xml" in names_low or low_name.endswith(".hwpx"):
            raise ValueError(
                "한글(.hwpx) 문서는 끼리가 바로 칸을 채울 수 없어요! 워드(.docx)나 엑셀(.xlsx) 양식으로 저장해서 올려주시면 끼리가 바로 정리해 드릴게요!"
            )
        if (
            "content.xml" in names_low
            or any(n.startswith("index/") or n == "index.zip" for n in names_low)
            or low_name.endswith((".pages", ".numbers", ".odt", ".ods"))
        ):
            raise ValueError(
                "이 문서 형식은 끼리가 바로 편집할 수 없어요! 엑셀(.xlsx), 워드(.docx), 또는 .csv 형식으로 내보내기 한 뒤 올려주세요!"
            )
        raise ValueError(
            "앗, 압축 파일(.zip) 통째로는 양식 칸에서 바로 읽을 수 없어요! 압축을 먼저 풀고 안에 있는 엑셀(.xlsx)·워드(.docx) 양식이나 폴더를 올려주시면 끼리가 바로 채워드릴게요!"
        )

    if raw_bytes.startswith(b"\xd0\xcf\x11\xe0"):
        raise ValueError(
            "구버전 엑셀(.xls)·워드(.doc)·한글(.hwp) 또는 암호가 걸린 문서는 끼리가 바로 편집할 수 없어요! 암호를 해제하고 [다른 이름으로 저장 → .xlsx 또는 .docx]로 바꾼 뒤 올려주시면 끼리가 바로 채워드릴게요!"
        )

    if raw_bytes.startswith((b"Rar!\x1a\x07", b"7z\xbc\xaf\x27\x1c")) or low_name.endswith(
        (".zip", ".rar", ".7z", ".tar", ".gz")
    ):
        raise ValueError(
            "앗, 압축 파일 통째로는 양식 칸에서 바로 읽을 수 없어요! 압축을 먼저 풀고 안에 있는 엑셀(.xlsx)·워드(.docx) 양식이나 폴더를 올려주시면 끼리가 바로 채워드릴게요!"
        )

    if raw_bytes.startswith(b"%PDF") or low_name.endswith(".pdf"):
        raise ValueError(
            "PDF 문서는 글자가 고정되어 있어서 끼리가 양식 칸을 채울 수 없어요! 유통사에서 받은 원본 엑셀(.xlsx)이나 워드(.docx) 파일을 올려주시면 바로 작성해 드릴게요!"
        )

    if (
        raw_bytes.startswith(
            (b"RIFF", b"fLaC", b"ID3", b"OggS", b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff", b"GIF87a", b"GIF89a")
        )
        or raw_bytes[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2")
    ):
        raise ValueError(
            "음원이나 커버 이미지는 양식 칸이 아니라 왼쪽 [아티스트 자료] 칸에 놓아주시면 끼리가 규격 검수를 도와드릴게요! 양식 칸에는 .xlsx, .docx, .csv 문서만 올려주세요."
        )

    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        return "csv"

    if b"\x00" in raw_bytes[:4096]:
        raise ValueError(
            "끼리가 읽을 수 없는 바이너리 파일 형식이에요! 유통사 제출용 엑셀(.xlsx), 워드(.docx), 또는 .csv 양식 파일을 올려주세요."
        )

    if low_name.endswith((".xlsx", ".docx")):
        raise ValueError(
            "끼리가 양식 파일을 열지 못했어요! 올바른 엑셀(.xlsx) 또는 워드(.docx) 파일인지 확인하고 다시 저장해 올려주세요."
        )

    # Plain-text CSV (including .xls-disguised CSV exports)
    return "csv"


def decode_csv_bytes(raw_bytes: bytes) -> str:
    if raw_bytes.startswith((b"\xff\xfe", b"\xfe\xff")):
        try:
            return raw_bytes.decode("utf-16")
        except UnicodeDecodeError:
            pass
    for enc in ("utf-8-sig", "utf-8", "cp949", "euc-kr"):
        try:
            return raw_bytes.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw_bytes.decode("utf-8", errors="replace")


def read_template_bytes(raw_bytes: bytes, filename: str = "template.xlsx") -> ParsedWorkbook:
    fmt = detect_file_format(raw_bytes, filename)
    try:
        if fmt == "csv":
            return _read_csv_workbook(raw_bytes)
        if fmt == "docx":
            from app.compiler.docx_compiler import read_docx_workbook
            return read_docx_workbook(raw_bytes)
        return _read_xlsx_workbook(raw_bytes)
    except ValueError:
        raise
    except (zipfile.BadZipFile, KeyError, ET.ParseError, csv.Error, UnicodeError, IndexError, OSError, zlib.error) as exc:
        raise ValueError(
            "끼리가 문서 구조를 읽는 중 막혔어요! 엑셀(.xlsx)이나 워드(.docx)에서 [다른 이름으로 저장]으로 한 번 다시 저장해 올려주시면 깔끔하게 읽을 수 있어요."
        ) from exc


def _read_csv_workbook(raw_bytes: bytes) -> ParsedWorkbook:
    text = decode_csv_bytes(raw_bytes)
    reader = csv.reader(io.StringIO(text))
    sheet = ParsedSheet(name="CSV", xml_path="csv")
    max_r = 1
    max_c = 1
    for r_idx, row_vals in enumerate(reader, start=1):
        max_r = max(max_r, r_idx)
        for c_idx, val in enumerate(row_vals, start=1):
            max_c = max(max_c, c_idx)
            ref = make_cell_ref(r_idx, c_idx)
            sheet.cells[ref] = ParsedCell(ref=ref, row=r_idx, col=c_idx, value=val)
    sheet.max_row = max_r
    sheet.max_col = max_c
    fp = _compute_fingerprint([sheet])
    return ParsedWorkbook(
        file_format="csv",
        sheets=[sheet],
        template_fingerprint=fp,
        raw_bytes=raw_bytes,
    )


def _parse_styles_xml(xml_bytes: bytes) -> dict[str, tuple[Optional[str], bool, Optional[str]]]:
    """Parse xl/styles.xml into xf_idx -> (bg_hex, is_bold, text_align)."""
    out: dict[str, tuple[Optional[str], bool, Optional[str]]] = {}
    try:
        root = ET.fromstring(xml_bytes)
    except Exception:
        return out

    font_bolds: list[bool] = []
    fonts_el = root.find("m:fonts", NS)
    if fonts_el is not None:
        for f_el in fonts_el.findall("m:font", NS):
            font_bolds.append(f_el.find("m:b", NS) is not None)

    fill_colors: list[Optional[str]] = []
    fills_el = root.find("m:fills", NS)
    if fills_el is not None:
        for fl_el in fills_el.findall("m:fill", NS):
            pf = fl_el.find("m:patternFill", NS)
            bg: Optional[str] = None
            if pf is not None and pf.attrib.get("patternType") == "solid":
                fg = pf.find("m:fgColor", NS)
                if fg is not None:
                    rgb = (fg.attrib.get("rgb") or "").strip().upper()
                    if len(rgb) == 8:
                        rgb = rgb[2:]
                    if len(rgb) == 6 and re.fullmatch(r"[0-9A-F]{6}", rgb) and rgb not in ("FFFFFF", "000000"):
                        bg = f"#{rgb}"
            fill_colors.append(bg)

    xfs_el = root.find("m:cellXfs", NS)
    if xfs_el is not None:
        for idx, xf_el in enumerate(xfs_el.findall("m:xf", NS)):
            is_bold = False
            bg_hex: Optional[str] = None
            align: Optional[str] = None

            fid_raw = xf_el.attrib.get("fontId")
            if fid_raw and fid_raw.isdigit():
                fid = int(fid_raw)
                if 0 <= fid < len(font_bolds):
                    is_bold = font_bolds[fid]

            fill_id_raw = xf_el.attrib.get("fillId")
            if fill_id_raw and fill_id_raw.isdigit():
                flid = int(fill_id_raw)
                if 0 <= flid < len(fill_colors):
                    bg_hex = fill_colors[flid]

            al_el = xf_el.find("m:alignment", NS)
            if al_el is not None:
                horiz = al_el.attrib.get("horizontal")
                if horiz in ("left", "center", "right"):
                    align = horiz

            out[str(idx)] = (bg_hex, is_bold, align)
    return out


def _read_xlsx_workbook(raw_bytes: bytes) -> ParsedWorkbook:
    with zipfile.ZipFile(io.BytesIO(raw_bytes), "r") as z:
        names = z.namelist()
        # Shared strings (case-insensitive lookup for HanCell compatibility)
        shared_strings: list[str] = []
        ss_name = next((n for n in names if n.lower() == "xl/sharedstrings.xml"), None)
        if ss_name:
            ss_root = ET.fromstring(z.read(ss_name))
            for si in ss_root.findall("m:si", NS):
                parts = [t.text or "" for t in si.findall(".//m:t", NS)]
                shared_strings.append("".join(parts))

        style_hints: dict[str, tuple[Optional[str], bool, Optional[str]]] = {}
        styles_name = next((n for n in names if n.lower() == "xl/styles.xml"), None)
        if styles_name:
            try:
                style_hints = _parse_styles_xml(z.read(styles_name))
            except Exception:
                style_hints = {}

        # Workbook relationships
        rels: dict[str, str] = {}
        rels_name = next((n for n in names if n.lower() == "xl/_rels/workbook.xml.rels"), None)
        if rels_name:
            rels_root = ET.fromstring(z.read(rels_name))
            for rel in rels_root:
                rid = rel.attrib.get("Id", "")
                tgt = rel.attrib.get("Target", "").lstrip("/")
                if not tgt.startswith("xl/"):
                    tgt = f"xl/{tgt}"
                rels[rid] = tgt

        wb_name = next((n for n in names if n.lower() == "xl/workbook.xml"), None)
        if not wb_name:
            raise ValueError("유효한 .xlsx 파일이 아닙니다 (xl/workbook.xml 누락).")
        wb_root = ET.fromstring(z.read(wb_name))

        sheets: list[ParsedSheet] = []
        raw_dvs_per_sheet: list[tuple[ParsedSheet, list[tuple[str, str]]]] = []

        for sh_el in wb_root.findall(".//m:sheet", NS):
            sname = sh_el.attrib.get("name", "Sheet1")
            rid = sh_el.attrib.get(f"{{{REL_NS}}}id", "")
            spath = rels.get(rid, "")
            if spath not in names:
                spath = next((n for n in names if n.lower() == spath.lower()), spath)
            if spath not in names:
                continue

            sroot = ET.fromstring(z.read(spath))
            psheet = ParsedSheet(name=sname, xml_path=spath)

            # Parse column widths (<cols><col min="..." max="..." width="..."/></cols>)
            for col_el in sroot.findall(".//m:cols/m:col", NS):
                w_raw = col_el.attrib.get("width")
                c_min_raw = col_el.attrib.get("min")
                c_max_raw = col_el.attrib.get("max")
                if w_raw and c_min_raw and c_max_raw:
                    try:
                        width_val = float(w_raw)
                        c_min = max(1, int(c_min_raw))
                        c_max = min(22, int(c_max_raw))
                        for c_idx in range(c_min, c_max + 1):
                            psheet.col_widths[c_idx] = width_val
                    except ValueError:
                        pass

            # Parse merges
            for mc in sroot.findall(".//m:mergeCell", NS):
                rng = mc.attrib.get("ref", "")
                if not rng:
                    continue
                psheet.merged_ranges.append(rng)
                r1, c1, r2, c2 = parse_range_ref(rng)
                anchor_ref = make_cell_ref(r1, c1)
                r_span = r2 - r1 + 1
                c_span = c2 - c1 + 1
                for rr in range(r1, r2 + 1):
                    for cc in range(c1, c2 + 1):
                        psheet.merge_anchor_map[(rr, cc)] = (anchor_ref, r_span, c_span)

            max_r = 1
            max_c = 1
            for row_el in sroot.findall(".//m:sheetData/m:row", NS):
                for c_el in row_el.findall("m:c", NS):
                    ref = c_el.attrib.get("r", "")
                    if not ref:
                        continue
                    r, c = parse_cell_ref(ref)
                    max_r = max(max_r, r)
                    max_c = max(max_c, c)
                    t_attr = c_el.attrib.get("t")
                    s_attr = c_el.attrib.get("s")
                    f_el = c_el.find("m:f", NS)
                    v_el = c_el.find("m:v", NS)
                    is_el = c_el.find("m:is", NS)

                    val_str = ""
                    if t_attr == "s" and v_el is not None and v_el.text is not None:
                        try:
                            idx = int(v_el.text.strip())
                        except ValueError:
                            idx = -1
                        val_str = shared_strings[idx] if 0 <= idx < len(shared_strings) else ""
                    elif t_attr == "inlineStr" and is_el is not None:
                        val_str = "".join(t.text or "" for t in is_el.findall(".//m:t", NS))
                    elif v_el is not None and v_el.text is not None:
                        val_str = v_el.text

                    formula = f_el.text if (f_el is not None and f_el.text) else None
                    merge_info = psheet.merge_anchor_map.get((r, c))
                    is_non_anchor = False
                    anchor_ref = ref
                    r_span = 1
                    c_span = 1
                    if merge_info:
                        anchor_ref, mr_span, mc_span = merge_info
                        if anchor_ref == ref:
                            r_span = mr_span
                            c_span = mc_span
                        else:
                            is_non_anchor = True

                    s_bg, s_bold, s_align = style_hints.get(s_attr or "", (None, False, None))
                    psheet.cells[ref] = ParsedCell(
                        ref=ref,
                        row=r,
                        col=c,
                        value=val_str,
                        formula=formula,
                        style_idx=s_attr,
                        data_type=t_attr,
                        row_span=r_span,
                        col_span=c_span,
                        is_merged_non_anchor=is_non_anchor,
                        anchor_ref=anchor_ref,
                        bg_hex=s_bg,
                        is_bold=s_bold,
                        text_align=s_align,
                    )

            # Expand max_row / max_col from merges
            for rng in psheet.merged_ranges:
                _, _, r2, c2 = parse_range_ref(rng)
                max_r = max(max_r, r2)
                max_c = max(max_c, c2)

            psheet.max_row = max_r
            psheet.max_col = max_c

            # Collect raw dataValidations for post-resolution across sheets
            dv_raw: list[tuple[str, str]] = []
            for dv_el in sroot.findall(".//m:dataValidation", NS):
                if dv_el.attrib.get("type") != "list":
                    continue
                sqref = dv_el.attrib.get("sqref", "")
                f1 = dv_el.find("m:formula1", NS)
                if sqref and f1 is not None and f1.text:
                    dv_raw.append((sqref, f1.text.strip()))
            raw_dvs_per_sheet.append((psheet, dv_raw))
            sheets.append(psheet)

        # Resolve list dataValidations (inline "A,B,C" or cross-sheet Sheet2!$A$1:$A$10)
        sheet_by_name = {s.name: s for s in sheets}
        for psheet, dv_raw in raw_dvs_per_sheet:
            for sqref, formula1 in dv_raw:
                options = _resolve_dv_options(formula1, psheet, sheet_by_name)
                if options:
                    for token in sqref.split():
                        psheet.data_validations[token] = options

        if not sheets:
            raise ValueError(
                "엑셀 파일 안에 데이터를 채울 일반 시트가 보이지 않아요! 빈 유통 양식 시트가 들어 있는 .xlsx 파일을 올려주세요."
            )

        fp = _compute_fingerprint(sheets)
        return ParsedWorkbook(
            file_format="xlsx",
            sheets=sheets,
            template_fingerprint=fp,
            raw_bytes=raw_bytes,
        )


def _resolve_dv_options(
    formula1: str,
    current_sheet: ParsedSheet,
    sheet_by_name: dict[str, ParsedSheet],
) -> list[str]:
    if formula1.startswith('"') and formula1.endswith('"'):
        inner = formula1[1:-1]
        return [opt.strip() for opt in inner.split(",") if opt.strip()]
    # Cross-sheet or same-sheet range e.g. ='장르목록'!$A$2:$A$20 or Sheet2!$A$1:$A$10
    cleaned = formula1.lstrip("=")
    target_sheet = current_sheet
    range_part = cleaned
    if "!" in cleaned:
        sname_part, range_part = cleaned.split("!", 1)
        sname_part = sname_part.strip().strip("'")
        if sname_part in sheet_by_name:
            target_sheet = sheet_by_name[sname_part]
        else:
            return []
    range_clean = range_part.replace("$", "").strip()
    try:
        r1, c1, r2, c2 = parse_range_ref(range_clean)
    except ValueError:
        return []
    opts: list[str] = []
    for rr in range(r1, r2 + 1):
        for cc in range(c1, c2 + 1):
            c = target_sheet.cells.get(make_cell_ref(rr, cc))
            if c and c.value.strip():
                opts.append(c.value.strip())
    return opts


def _compute_fingerprint(sheets: list[ParsedSheet]) -> str:
    sig_parts: list[str] = []
    for sh in sheets:
        sig_parts.append(f"SHEET:{sh.name}")
        sig_parts.append("MERGES:" + ",".join(sorted(sh.merged_ranges)[:40]))
        # Include first 35 rows of non-empty labels/headers
        for r in range(1, min(sh.max_row + 1, 36)):
            row_strs: list[str] = []
            for c in range(1, min(sh.max_col + 1, 20)):
                cell = sh.cells.get(make_cell_ref(r, c))
                if cell and not cell.is_merged_non_anchor and cell.value.strip():
                    row_strs.append(f"{c}:{cell.value.strip()[:30]}")
            if row_strs:
                sig_parts.append(f"R{r}:" + "|".join(row_strs))
    digest = hashlib.sha256("\n".join(sig_parts).encode("utf-8")).hexdigest()[:16]
    return digest
