"""Rebuild synthetic built-in release `.xlsx` presets to strict ECMA-376 OOXML.

Uses Python standard library only (`zipfile`, `xml.sax.saxutils`) and writes:
- `backend/templates/standard_release_preset.xlsx` (3 sheets: data, code table, guide)
- `backend/templates/mipi_bulk_preset.xlsx` (2 sheets: flat bulk sheet, genre code table)
- `backend/templates/riak_mims_preset.xlsx` (1 sheet: multi-table form with exact merge count)
- `backend/templates/global_orchard_preset.xlsx` (1 sheet: English flat release sheet)

Real Excel-exported templates (`sony_kr_preset.xlsx`, `sony_global_preset.xlsx`) are untouched.
"""

from __future__ import annotations

import zipfile
from dataclasses import dataclass, field
from pathlib import Path
from xml.sax.saxutils import escape

TEMPLATES_DIR = Path(__file__).resolve().parent.parent / "templates"
CREATED_ISO = "2026-12-19T00:00:00Z"

# Style indices matching xl/styles.xml <cellXfs>
STYLE_BODY = 0
STYLE_HEADER = 1
STYLE_LABEL = 2
STYLE_INPUT = 3
STYLE_BANNER = 4
STYLE_GUIDE_TEXT = 5


@dataclass
class CellSpec:
    col: int
    value: str = ""
    style: int = STYLE_BODY


@dataclass
class RowSpec:
    row: int
    cells: list[CellSpec] = field(default_factory=list)
    height: float | None = None


@dataclass
class DataValidationSpec:
    sqref: str
    formula1: str  # Must NOT start with '=' per ECMA-376


@dataclass
class SheetSpec:
    name: str
    dimension: str
    col_widths: list[tuple[int, int, float]]  # (min_col, max_col, width)
    rows: list[RowSpec]
    merges: list[str] = field(default_factory=list)
    data_validations: list[DataValidationSpec] = field(default_factory=list)
    freeze_top_row: bool = False


def col_letter(col_idx: int) -> str:
    """Convert 1-based column index to Excel column letters (1 -> A, 27 -> AA)."""
    out = ""
    n = col_idx
    while n > 0:
        n, rem = divmod(n - 1, 26)
        out = chr(65 + rem) + out
    return out


def _build_content_types(num_sheets: int) -> str:
    sheet_overrides = "".join(
        f'<Override PartName="/xl/worksheets/sheet{i}.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'
        for i in range(1, num_sheets + 1)
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
        '<Default Extension="xml" ContentType="application/xml"/>'
        '<Override PartName="/xl/workbook.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
        '<Override PartName="/xl/styles.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
        f"{sheet_overrides}"
        '<Override PartName="/docProps/core.xml" '
        'ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
        '<Override PartName="/docProps/app.xml" '
        'ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
        "</Types>"
    )


def _build_root_rels() -> str:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        '<Relationship Id="rId1" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" '
        'Target="xl/workbook.xml"/>'
        '<Relationship Id="rId2" '
        'Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" '
        'Target="docProps/core.xml"/>'
        '<Relationship Id="rId3" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" '
        'Target="docProps/app.xml"/>'
        "</Relationships>"
    )


def _build_core_xml(title: str) -> str:
    t = escape(title)
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<cp:coreProperties '
        'xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
        'xmlns:dc="http://purl.org/dc/elements/1.1/" '
        'xmlns:dcterms="http://purl.org/dc/terms/" '
        'xmlns:dcmitype="http://purl.org/dc/dcmitype/" '
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">'
        f"<dc:title>{t}</dc:title>"
        "<dc:creator>Release Metadata</dc:creator>"
        "<cp:lastModifiedBy>Release Metadata</cp:lastModifiedBy>"
        f'<dcterms:created xsi:type="dcterms:W3CDTF">{CREATED_ISO}</dcterms:created>'
        f'<dcterms:modified xsi:type="dcterms:W3CDTF">{CREATED_ISO}</dcterms:modified>'
        "</cp:coreProperties>"
    )


def _build_app_xml(sheet_names: list[str]) -> str:
    n = len(sheet_names)
    parts = "".join(f"<vt:lpstr>{escape(name)}</vt:lpstr>" for name in sheet_names)
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" '
        'xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
        "<Application>Microsoft Excel</Application>"
        "<DocSecurity>0</DocSecurity>"
        "<ScaleCrop>false</ScaleCrop>"
        "<HeadingPairs>"
        '<vt:vector size="2" baseType="variant">'
        "<vt:variant><vt:lpstr>Worksheets</vt:lpstr></vt:variant>"
        f"<vt:variant><vt:i4>{n}</vt:i4></vt:variant>"
        "</vt:vector>"
        "</HeadingPairs>"
        "<TitlesOfParts>"
        f'<vt:vector size="{n}" baseType="lpstr">{parts}</vt:vector>'
        "</TitlesOfParts>"
        "<LinksUpToDate>false</LinksUpToDate>"
        "<SharedDoc>false</SharedDoc>"
        "<HyperlinksChanged>false</HyperlinksChanged>"
        "<AppVersion>16.0300</AppVersion>"
        "</Properties>"
    )


def _build_workbook_xml(sheet_names: list[str]) -> str:
    sheets_xml = "".join(
        f'<sheet name="{escape(name)}" sheetId="{i}" r:id="rId{i}"/>'
        for i, name in enumerate(sheet_names, start=1)
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" '
        'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
        '<workbookPr defaultThemeVersion="166925"/>'
        "<bookViews>"
        '<workbookView xWindow="0" yWindow="0" windowWidth="24000" windowHeight="14000" activeTab="0"/>'
        "</bookViews>"
        f"<sheets>{sheets_xml}</sheets>"
        '<calcPr calcId="191029"/>'
        "</workbook>"
    )


def _build_workbook_rels(num_sheets: int) -> str:
    rels = "".join(
        f'<Relationship Id="rId{i}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" '
        f'Target="worksheets/sheet{i}.xml"/>'
        for i in range(1, num_sheets + 1)
    )
    styles_rid = num_sheets + 1
    rels += (
        f'<Relationship Id="rId{styles_rid}" '
        'Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" '
        'Target="styles.xml"/>'
    )
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        f"{rels}"
        "</Relationships>"
    )


def _build_styles_xml() -> str:
    # ECMA-376 strict order:
    # fonts -> fills (index 0=none, 1=gray125 mandatory) -> borders -> cellStyleXfs -> cellXfs -> cellStyles -> dxfs -> tableStyles
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<fonts count="4">'
        '<font><sz val="10"/><color rgb="FF1E293B"/><name val="Malgun Gothic"/></font>'
        '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Malgun Gothic"/></font>'
        '<font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Malgun Gothic"/></font>'
        '<font><b/><sz val="12"/><color rgb="FFFFFFFF"/><name val="Malgun Gothic"/></font>'
        "</fonts>"
        '<fills count="4">'
        '<fill><patternFill patternType="none"/></fill>'
        '<fill><patternFill patternType="gray125"/></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FF1E293B"/></patternFill></fill>'
        '<fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>'
        "</fills>"
        '<borders count="2">'
        "<border><left/><right/><top/><bottom/><diagonal/></border>"
        "<border>"
        '<left style="thin"><color rgb="FFCBD5E1"/></left>'
        '<right style="thin"><color rgb="FFCBD5E1"/></right>'
        '<top style="thin"><color rgb="FFCBD5E1"/></top>'
        '<bottom style="thin"><color rgb="FFCBD5E1"/></bottom>'
        "<diagonal/>"
        "</border>"
        "</borders>"
        '<cellStyleXfs count="1">'
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>'
        "</cellStyleXfs>"
        '<cellXfs count="6">'
        # 0: body default
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1">'
        '<alignment vertical="center"/>'
        "</xf>"
        # 1: table header (dark slate, bold white, centered, wrap)
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" '
        'applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
        '<alignment horizontal="center" vertical="center" wrapText="1"/>'
        "</xf>"
        # 2: label cell (soft slate, bold dark, left, wrap)
        '<xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" '
        'applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
        '<alignment horizontal="left" vertical="center" wrapText="1"/>'
        "</xf>"
        # 3: input cell (white, bordered, left, wrap)
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" '
        'applyFont="1" applyBorder="1" applyAlignment="1">'
        '<alignment horizontal="left" vertical="center" wrapText="1"/>'
        "</xf>"
        # 4: banner title (dark slate, bold white 12pt, left, wrap)
        '<xf numFmtId="0" fontId="3" fillId="2" borderId="1" xfId="0" '
        'applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">'
        '<alignment horizontal="left" vertical="center" wrapText="1"/>'
        "</xf>"
        # 5: guide body text (white, bordered, left, wrap)
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" '
        'applyFont="1" applyBorder="1" applyAlignment="1">'
        '<alignment horizontal="left" vertical="center" wrapText="1"/>'
        "</xf>"
        "</cellXfs>"
        '<cellStyles count="1">'
        '<cellStyle name="Normal" xfId="0" builtinId="0"/>'
        "</cellStyles>"
        '<dxfs count="0"/>'
        '<tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/>'
        "</styleSheet>"
    )


def _escape_attr(val: str) -> str:
    return escape(val, {'"': "&quot;"})


def _build_worksheet_xml(spec: SheetSpec, *, is_first: bool) -> str:
    # Strict ECMA-376 child order:
    # dimension -> sheetViews -> sheetFormatPr -> cols -> sheetData -> mergeCells -> dataValidations
    tab_attr = ' tabSelected="1"' if is_first else ""
    if spec.freeze_top_row:
        sheet_views = (
            "<sheetViews>"
            f'<sheetView{tab_attr} workbookViewId="0">'
            '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>'
            '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/>'
            "</sheetView>"
            "</sheetViews>"
        )
    else:
        sheet_views = f'<sheetViews><sheetView{tab_attr} workbookViewId="0"/></sheetViews>'

    cols_xml = ""
    if spec.col_widths:
        col_items = "".join(
            f'<col min="{cmin}" max="{cmax}" width="{w:g}" customWidth="1"/>'
            for cmin, cmax, w in spec.col_widths
        )
        cols_xml = f"<cols>{col_items}</cols>"

    rows_xml_parts: list[str] = []
    for rspec in spec.rows:
        ht_attr = f' ht="{rspec.height:g}" customHeight="1"' if rspec.height is not None else ""
        if not rspec.cells:
            rows_xml_parts.append(f'<row r="{rspec.row}"{ht_attr}/>')
            continue
        cell_parts: list[str] = []
        for cspec in rspec.cells:
            ref = f"{col_letter(cspec.col)}{rspec.row}"
            if cspec.value != "":
                txt = escape(cspec.value)
                space_attr = (
                    ' xml:space="preserve"'
                    if (cspec.value != cspec.value.strip() or "\n" in cspec.value)
                    else ""
                )
                cell_parts.append(
                    f'<c r="{ref}" s="{cspec.style}" t="inlineStr"><is><t{space_attr}>{txt}</t></is></c>'
                )
            else:
                cell_parts.append(f'<c r="{ref}" s="{cspec.style}"/>')
        rows_xml_parts.append(f'<row r="{rspec.row}"{ht_attr}>{"".join(cell_parts)}</row>')

    sheet_data_xml = f'<sheetData>{"".join(rows_xml_parts)}</sheetData>'

    merges_xml = ""
    if spec.merges:
        merge_items = "".join(f'<mergeCell ref="{rng}"/>' for rng in spec.merges)
        merges_xml = f'<mergeCells count="{len(spec.merges)}">{merge_items}</mergeCells>'

    dvs_xml = ""
    if spec.data_validations:
        dv_items: list[str] = []
        for dv in spec.data_validations:
            if dv.formula1.startswith("="):
                raise ValueError(f"ECMA-376 forbids leading '=' in dataValidation formula1: {dv.formula1}")
            # Omit showDropDown (in OOXML, 0/omitted shows the dropdown arrow; 1 hides it)
            dv_items.append(
                f'<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1" '
                f'sqref="{_escape_attr(dv.sqref)}">'
                f"<formula1>{escape(dv.formula1)}</formula1>"
                "</dataValidation>"
            )
        dvs_xml = f'<dataValidations count="{len(spec.data_validations)}">{"".join(dv_items)}</dataValidations>'

    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f'<dimension ref="{spec.dimension}"/>'
        f"{sheet_views}"
        '<sheetFormatPr defaultRowHeight="20"/>'
        f"{cols_xml}"
        f"{sheet_data_xml}"
        f"{merges_xml}"
        f"{dvs_xml}"
        "</worksheet>"
    )


def write_workbook(output_path: Path, title: str, sheets: list[SheetSpec]) -> None:
    output_path.parent.mkdir(parents=True, exist_ok=True)
    sheet_names = [s.name for s in sheets]
    with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", _build_content_types(len(sheets)).encode("utf-8"))
        zf.writestr("_rels/.rels", _build_root_rels().encode("utf-8"))
        zf.writestr("docProps/core.xml", _build_core_xml(title).encode("utf-8"))
        zf.writestr("docProps/app.xml", _build_app_xml(sheet_names).encode("utf-8"))
        zf.writestr("xl/workbook.xml", _build_workbook_xml(sheet_names).encode("utf-8"))
        zf.writestr("xl/_rels/workbook.xml.rels", _build_workbook_rels(len(sheets)).encode("utf-8"))
        zf.writestr("xl/styles.xml", _build_styles_xml().encode("utf-8"))
        for idx, spec in enumerate(sheets, start=1):
            xml = _build_worksheet_xml(spec, is_first=(idx == 1))
            zf.writestr(f"xl/worksheets/sheet{idx}.xml", xml.encode("utf-8"))


def _header_row(headers: list[str], *, row: int = 1, height: float = 28) -> RowSpec:
    return RowSpec(
        row=row,
        height=height,
        cells=[CellSpec(col=i, value=h, style=STYLE_HEADER) for i, h in enumerate(headers, start=1)],
    )


def _code_table_sheet(name: str) -> SheetSpec:
    album_types = ["싱글", "미니", "정규", "컴필레이션"]
    genres = [
        "랩·힙합",
        "R&B/Soul",
        "인디음악",
        "발라드",
        "록/메탈",
        "일렉트로니카",
        "POP",
        "재즈",
        "포크/블루스",
    ]
    rows: list[RowSpec] = [
        RowSpec(
            row=1,
            height=26,
            cells=[
                CellSpec(col=1, value="앨범타입", style=STYLE_HEADER),
                CellSpec(col=2, value="장르", style=STYLE_HEADER),
            ],
        )
    ]
    max_len = max(len(album_types), len(genres))
    for i in range(max_len):
        cells: list[CellSpec] = []
        if i < len(album_types):
            cells.append(CellSpec(col=1, value=album_types[i], style=STYLE_GUIDE_TEXT))
        if i < len(genres):
            cells.append(CellSpec(col=2, value=genres[i], style=STYLE_GUIDE_TEXT))
        rows.append(RowSpec(row=i + 2, height=20, cells=cells))
    return SheetSpec(
        name=name,
        dimension=f"A1:B{max_len + 1}",
        col_widths=[(1, 1, 18), (2, 2, 22)],
        rows=rows,
        freeze_top_row=True,
    )


def build_standard_preset() -> None:
    headers = [
        "CD번호",
        "트랙번호",
        "앨범명",
        "아티스트명",
        "앨범타입",
        "발매일",
        "기획사명",
        "장르",
        "UPC",
        "곡명",
        "트랙아티스트",
        "피처링",
        "작사",
        "작곡",
        "편곡",
        "ISRC",
        "19금",
        "타이틀곡",
        "영문 곡명",
        "음원 파일명",
        "재생시간",
        "비고",
    ]
    widths = [
        (1, 1, 10),   # CD번호
        (2, 2, 10),   # 트랙번호
        (3, 3, 24),   # 앨범명
        (4, 4, 18),   # 아티스트명
        (5, 5, 13),   # 앨범타입
        (6, 6, 15),   # 발매일
        (7, 7, 18),   # 기획사명
        (8, 8, 16),   # 장르
        (9, 9, 17),   # UPC
        (10, 10, 26), # 곡명
        (11, 11, 18), # 트랙아티스트
        (12, 12, 18), # 피처링
        (13, 13, 16), # 작사
        (14, 14, 16), # 작곡
        (15, 15, 16), # 편곡
        (16, 16, 17), # ISRC
        (17, 17, 9),  # 19금
        (18, 18, 10), # 타이틀곡
        (19, 19, 24), # 영문 곡명
        (20, 20, 26), # 음원 파일명
        (21, 21, 12), # 재생시간
        (22, 22, 24), # 비고
    ]
    # Keep sheetData strictly row 1 only so formula-injection/patch expansion tests keep working.
    sheet1 = SheetSpec(
        name="릴리즈 시트",
        dimension="A1:V20",
        col_widths=widths,
        rows=[_header_row(headers)],
        data_validations=[
            DataValidationSpec(sqref="E2:E20", formula1="'코드표'!$A$2:$A$5"),
            DataValidationSpec(sqref="H2:H20", formula1="'코드표'!$B$2:$B$10"),
        ],
        freeze_top_row=True,
    )
    sheet2 = _code_table_sheet("코드표")

    guide_entries = [
        (
            "앨범타입 · 장르",
            "릴리즈 시트의 E열(앨범타입)·H열(장르)은 '코드표' 시트와 연동된 드롭다운 목록에서 선택해 주세요.",
        ),
        (
            "UPC · ISRC 코드",
            "신보(최초 발매)는 빈칸으로 비워 두시면 유통사에서 자동 발급합니다. 기발급 코드가 있는 재발매·이관 곡만 입력하세요.",
        ),
        (
            "발매일 형식",
            "YYYY-MM-DD 형식(예: 2027-03-15)으로 입력하며, 국내외 음원사 심사를 고려해 발매일 최소 2주 전 제출을 권장합니다.",
        ),
        (
            "작사 · 작곡 · 편곡",
            "실명 또는 저작권협회(KOMCA) 등록 명의로 입력하고, 공동 참여자는 쉼표(,)로 구분하세요. 연주곡(Inst.)은 작사란을 비워 둡니다.",
        ),
        (
            "피처링 · 19금 · 타이틀곡",
            "피처링 아티스트는 '피처링' 열에 별도 기재하고, 19금은 EXPLICIT/NOT_EXPLICIT/CLEAN, 타이틀곡은 Title로 표기해 주세요(수록곡은 공란).",
        ),
        (
            "음원 · 커버 제출 규격",
            "음원은 무손실 WAV/FLAC(16-bit/44.1kHz 이상 권장), 앨범 커버는 3000×3000px 이상 RGB JPG/PNG 파일로 함께 준비해 주세요.",
        ),
    ]
    guide_rows = [
        RowSpec(
            row=1,
            height=26,
            cells=[
                CellSpec(col=1, value="항목", style=STYLE_HEADER),
                CellSpec(col=2, value="작성 기준 및 유통 제출 안내", style=STYLE_HEADER),
            ],
        )
    ]
    for idx, (label, desc) in enumerate(guide_entries, start=2):
        guide_rows.append(
            RowSpec(
                row=idx,
                height=34,
                cells=[
                    CellSpec(col=1, value=label, style=STYLE_LABEL),
                    CellSpec(col=2, value=desc, style=STYLE_GUIDE_TEXT),
                ],
            )
        )
    sheet3 = SheetSpec(
        name="작성 가이드",
        dimension=f"A1:B{len(guide_rows)}",
        col_widths=[(1, 1, 24), (2, 2, 86)],
        rows=guide_rows,
        freeze_top_row=True,
    )

    write_workbook(
        TEMPLATES_DIR / "standard_release_preset.xlsx",
        "표준 음원 유통 릴리즈 시트",
        [sheet1, sheet2, sheet3],
    )


def build_mipi_bulk_preset() -> None:
    headers = [
        "구분",
        "앨범명",
        "아티스트명",
        "앨범타입",
        "발매일",
        "기획사명",
        "장르",
        "CD번호",
        "트랙번호",
        "곡명",
        "트랙아티스트",
        "피처링",
        "작사",
        "작곡",
        "편곡",
        "ISRC",
        "19금",
        "타이틀곡",
        "비고",
    ]
    widths = [
        (1, 1, 11),
        (2, 2, 24),
        (3, 3, 18),
        (4, 4, 13),
        (5, 5, 15),
        (6, 6, 18),
        (7, 7, 16),
        (8, 8, 10),
        (9, 9, 10),
        (10, 10, 26),
        (11, 11, 18),
        (12, 12, 18),
        (13, 13, 16),
        (14, 14, 16),
        (15, 15, 16),
        (16, 16, 17),
        (17, 17, 9),
        (18, 18, 10),
        (19, 19, 24),
    ]
    sheet1 = SheetSpec(
        name="일괄등록",
        dimension="A1:S20",
        col_widths=widths,
        rows=[_header_row(headers)],
        data_validations=[
            DataValidationSpec(sqref="A2:A20", formula1='"신보,양수,재발매"'),
            DataValidationSpec(sqref="D2:D20", formula1="'장르코드표'!$A$2:$A$5"),
            DataValidationSpec(sqref="G2:G20", formula1="'장르코드표'!$B$2:$B$10"),
        ],
        freeze_top_row=True,
    )
    sheet2 = _code_table_sheet("장르코드표")
    write_workbook(
        TEMPLATES_DIR / "mipi_bulk_preset.xlsx",
        "MiPi 일괄등록 양식",
        [sheet1, sheet2],
    )


def build_riak_mims_preset() -> None:
    merges = ["A1:J1"]
    rows: list[RowSpec] = [
        RowSpec(
            row=1,
            height=30,
            cells=[
                CellSpec(
                    col=1,
                    value="RIAK / MIMS 음반정보지 표준 양식 (신보는 UCI/ISRC 공란 유지)",
                    style=STYLE_BANNER,
                ),
                *[CellSpec(col=c, value="", style=STYLE_BANNER) for c in range(2, 11)],
            ],
        )
    ]
    kv_labels = [
        (3, "앨범명"),
        (4, "아티스트명"),
        (5, "등록구분"),
        (6, "앨범타입"),
        (7, "발매일"),
        (8, "기획사명"),
        (9, "장르"),
        (10, "UCI 앨범코드"),
        (11, "UPC"),
    ]
    for r, label in kv_labels:
        merges.append(f"A{r}:B{r}")
        merges.append(f"C{r}:J{r}")
        rows.append(
            RowSpec(
                row=r,
                height=22,
                cells=[
                    CellSpec(col=1, value=label, style=STYLE_LABEL),
                    CellSpec(col=2, value="", style=STYLE_LABEL),
                    *[CellSpec(col=c, value="", style=STYLE_INPUT) for c in range(3, 11)],
                ],
            )
        )
    track_headers = [
        "CD번호",
        "트랙번호",
        "곡명",
        "트랙아티스트",
        "작사",
        "작곡",
        "편곡",
        "ISRC",
        "UCI 트랙코드",
        "타이틀곡",
    ]
    rows.append(_header_row(track_headers, row=13, height=26))
    for r in range(14, 22):
        rows.append(
            RowSpec(
                row=r,
                height=20,
                cells=[CellSpec(col=c, value="", style=STYLE_INPUT) for c in range(1, 11)],
            )
        )

    sheet1 = SheetSpec(
        name="음반정보지",
        dimension="A1:J21",
        col_widths=[
            (1, 1, 11),
            (2, 2, 11),
            (3, 3, 28),
            (4, 4, 20),
            (5, 5, 16),
            (6, 6, 16),
            (7, 7, 16),
            (8, 8, 17),
            (9, 9, 17),
            (10, 10, 11),
        ],
        rows=rows,
        merges=merges,
        data_validations=[
            DataValidationSpec(sqref="C5", formula1='"신보,양수,양도,재발매"'),
            DataValidationSpec(sqref="C6", formula1='"싱글,미니,정규,컴필레이션"'),
        ],
        freeze_top_row=False,
    )
    write_workbook(
        TEMPLATES_DIR / "riak_mims_preset.xlsx",
        "RIAK MIMS 음반정보지",
        [sheet1],
    )


def build_global_orchard_preset() -> None:
    headers = [
        "Release Title",
        "Primary Artist",
        "Release Type",
        "Release Date",
        "Label",
        "Primary Genre",
        "UPC",
        "Disc#",
        "Track#",
        "Track Title",
        "Track Artist",
        "Featured Artist",
        "Lyricist",
        "Composer",
        "Producer",
        "ISRC",
        "Explicit",
        "Audio Language",
    ]
    widths = [
        (1, 1, 24),
        (2, 2, 20),
        (3, 3, 14),
        (4, 4, 15),
        (5, 5, 18),
        (6, 6, 18),
        (7, 7, 17),
        (8, 8, 9),
        (9, 9, 9),
        (10, 10, 26),
        (11, 11, 20),
        (12, 12, 20),
        (13, 13, 16),
        (14, 14, 16),
        (15, 15, 16),
        (16, 16, 17),
        (17, 17, 15),
        (18, 18, 16),
    ]
    sheet1 = SheetSpec(
        name="Global Release Sheet",
        dimension="A1:R20",
        col_widths=widths,
        rows=[_header_row(headers)],
        data_validations=[
            DataValidationSpec(sqref="C2:C20", formula1='"Single,EP,Album"'),
            DataValidationSpec(sqref="Q2:Q20", formula1='"NOT_EXPLICIT,EXPLICIT,CLEAN"'),
        ],
        freeze_top_row=True,
    )
    write_workbook(
        TEMPLATES_DIR / "global_orchard_preset.xlsx",
        "Global Release Sheet",
        [sheet1],
    )


def main() -> None:
    build_standard_preset()
    build_mipi_bulk_preset()
    build_riak_mims_preset()
    build_global_orchard_preset()
    print(f"Rebuilt 4 synthetic presets in {TEMPLATES_DIR}")


if __name__ == "__main__":
    main()
