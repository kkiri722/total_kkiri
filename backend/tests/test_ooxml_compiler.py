from __future__ import annotations

import io
import zipfile
from pathlib import Path

import pytest

from app.compiler.layout_mapper import analyze_workbook
from app.compiler.ooxml_patcher import export_csv_bytes, patch_xlsx_bytes
from app.compiler.ooxml_reader import read_template_bytes
from app.compiler.presets import get_preset_bytes
from app.parser.rule_parser import RuleMemoParser
from app.schemas.release import TrackMetadata

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_SONY_FORMS_DIR = (
    ROOT_DIR
    / "assets"
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
)
_BAKKIRI_ASSETS_READY = (
    (ROOT_DIR / "assets" / "4. 곡 소개및 크레딧.txt").exists()
    and (ROOT_DIR / "assets" / "5. 곡 가사 폴더-20261203T041512Z-1-001" / "5. 곡 가사 폴더").exists()
)
_skip_bakkiri_assets = pytest.mark.skipif(
    not _BAKKIRI_ASSETS_READY,
    reason="private local assets fixture not present in repo",
)
_skip_sony_forms = pytest.mark.skipif(
    not _SONY_FORMS_DIR.exists(),
    reason="private local Sony forms fixture not present in repo",
)


def _build_bakkiri_release():
    raw_text = (ROOT_DIR / "assets" / "4. 곡 소개및 크레딧.txt").read_text(encoding="utf-8")
    lyrics_dir = ROOT_DIR / "assets" / "5. 곡 가사 폴더-20261203T041512Z-1-001" / "5. 곡 가사 폴더"
    lyrics_files = {p.name: p.read_text(encoding="utf-8") for p in sorted(lyrics_dir.glob("*.txt"))}
    rel = RuleMemoParser().parse(raw_text, lyrics_files=lyrics_files)
    rel.album.primary_artists.value = ["BAKKIRI"]
    rel.album.label_name.value = "Passport Seoul"
    rel.album.genre_primary.value = "랩·힙합"
    rel.album.release_date.value = "2027-01-15"
    for tr in rel.tracks:
        tr.primary_artists.value = ["BAKKIRI"]
    return rel


@_skip_sony_forms
def test_real_sony_templates_layout_detection():
    forms_dir = ROOT_DIR / "assets" / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001" / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
    kr_wb = read_template_bytes((forms_dir / "1. 바끼리 - HELL of the scream (국내).xlsx").read_bytes())
    gl_wb = read_template_bytes((forms_dir / "2. 바끼리 - HELL of the scream (해외).xlsx").read_bytes())

    kr_plans = analyze_workbook(kr_wb)
    assert kr_plans[0].layout_type == "MULTI_TABLE"
    assert kr_plans[0].album_kv_targets["album.primary_artists"] == "D15"
    assert kr_plans[0].album_kv_targets["album.title_kr"] == "D16"
    assert kr_plans[0].album_kv_targets["album.description"] == "B33"
    assert kr_plans[0].header_row == 23
    assert kr_plans[0].table_col_mappings[4] == "tracks[].title_kr"
    assert kr_plans[0].table_col_mappings[9] == "tracks[].isrc"

    gl_plans = analyze_workbook(gl_wb)
    assert gl_plans[0].layout_type == "MULTI_TABLE"
    assert gl_plans[0].album_kv_targets["album.primary_artists"] == "D15"
    assert gl_plans[0].album_kv_targets["album.title_en"] == "D16"
    assert gl_plans[0].header_row == 23
    assert gl_plans[0].table_col_mappings[4] == "tracks[].title_kr"


@_skip_bakkiri_assets
def test_lossless_patch_sony_kr_preserves_media_styles_and_patches_values():
    raw_preset, _ = get_preset_bytes("sony_kr")
    wb = read_template_bytes(raw_preset, "sony_kr_preset.xlsx")
    plans = analyze_workbook(wb)
    rel = _build_bakkiri_release()

    patched_bytes, dv_violations, warnings = patch_xlsx_bytes(wb, plans, rel, target_market="KR")
    assert dv_violations == []
    assert warnings == []

    # Verify untouched ZIP entries (styles, drawings, media) are byte-for-byte identical
    with zipfile.ZipFile(io.BytesIO(raw_preset), "r") as z_orig, zipfile.ZipFile(
        io.BytesIO(patched_bytes), "r"
    ) as z_new:
        for entry in ("xl/styles.xml", "xl/drawings/drawing0.xml", "xl/media/image0.png"):
            assert z_orig.read(entry) == z_new.read(entry), f"Modified {entry}!"

    # Read back patched workbook and check values at exact anchors
    re_wb = read_template_bytes(patched_bytes, "compiled.xlsx")
    s1 = re_wb.sheets[0]
    assert s1.cells["D15"].value == "BAKKIRI"
    assert s1.cells["D16"].value == "HELL of the scream"
    assert s1.cells["D19"].value == "Passport Seoul"
    assert s1.cells["D24"].value == "more scream"
    assert s1.cells["D29"].value == "짖어 (feat. CNBA trapboy)"
    assert s1.cells["I24"].value == ""  # ISRC kept blank (no placeholder)
    assert s1.cells["H31"].value == "TRAP Anti-hero"
    assert s1.cells["F31"].value == ""  # Track 8 instrumental has cleared lyricist
    assert "삶은 지옥 같다" in s1.cells["B33"].value


@_skip_bakkiri_assets
def test_dynamic_row_expansion_shifts_footer_and_merges():
    raw_preset, _ = get_preset_bytes("sony_kr")
    wb = read_template_bytes(raw_preset)
    plans = analyze_workbook(wb)
    rel = _build_bakkiri_release()

    # Expand from 8 tracks to 11 tracks (delta = +3 rows)
    for extra in range(9, 12):
        t = rel.tracks[0].model_copy(deep=True)
        t.track_no = extra
        t.title_kr.value = f"Bonus Track {extra}"
        rel.tracks.append(t)

    patched_bytes, _, _ = patch_xlsx_bytes(wb, plans, rel, target_market="KR")
    re_wb = read_template_bytes(patched_bytes)
    s1 = re_wb.sheets[0]

    # Tracks 9, 10, 11 written at rows 32, 33, 34
    assert s1.cells["D32"].value == "Bonus Track 9"
    assert s1.cells["D34"].value == "Bonus Track 11"
    # Footer label shifted from Row 32 -> Row 35, Description shifted B33 -> B36
    assert s1.cells["B35"].value == "앨범 소개글"
    assert "삶은 지옥 같다" in s1.cells["B36"].value
    assert "B36:J49" in s1.merged_ranges


@_skip_bakkiri_assets
def test_standard_preset_cross_sheet_dv_grounding_and_formula_and_calcchain():
    raw_preset, _ = get_preset_bytes("standard")
    wb = read_template_bytes(raw_preset)
    plans = analyze_workbook(wb)
    assert plans[0].layout_type == "FLAT_ROW"
    assert "E2:E20" in wb.sheets[0].data_validations
    assert "싱글" in wb.sheets[0].data_validations["E2:E20"]

    rel = _build_bakkiri_release()
    rel.album.album_type.value = "Album"  # Should ground to "정규"
    rel.album.genre_primary.value = "Hip-Hop"  # Should ground to "랩·힙합"
    patched_bytes, dv_v, _ = patch_xlsx_bytes(wb, plans, rel, target_market="KR")
    assert dv_v == []

    re_wb = read_template_bytes(patched_bytes)
    assert re_wb.sheets[0].cells["E2"].value == "정규"
    assert re_wb.sheets[0].cells["H2"].value == "랩·힙합"


@_skip_bakkiri_assets
def test_calc_chain_removal_and_formula_protection():
    # Inject a formula cell + xl/calcChain.xml into standard preset and verify removal + protection
    raw_preset, _ = get_preset_bytes("standard")
    buf = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw_preset), "r") as zin, zipfile.ZipFile(buf, "w") as zout:
        for item in zin.infolist():
            data = zin.read(item.filename)
            if item.filename == "[Content_Types].xml":
                data = data.replace(
                    b"</Types>",
                    b'<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/></Types>',
                )
            elif item.filename == "xl/_rels/workbook.xml.rels":
                data = data.replace(
                    b"</Relationships>",
                    b'<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/></Relationships>',
                )
            elif item.filename == "xl/worksheets/sheet1.xml":
                # Add a formula cell at R2 (타이틀곡 column)
                data = data.replace(
                    b"</sheetData>",
                    b'<row r="2"><c r="R2"><f>IF(B2=1,"Y","N")</f></c></row></sheetData>',
                )
            zout.writestr(item.filename, data)
        zout.writestr("xl/calcChain.xml", b"<calcChain xmlns='http://schemas.openxmlformats.org/spreadsheetml/2006/main'/>")

    wb = read_template_bytes(buf.getvalue())
    plans = analyze_workbook(wb)
    rel = _build_bakkiri_release()
    rel.tracks = [rel.tracks[0]]

    patched_bytes, _, warnings = patch_xlsx_bytes(wb, plans, rel, target_market="KR")
    assert any("R2" in w for w in warnings)

    with zipfile.ZipFile(io.BytesIO(patched_bytes), "r") as zout:
        names = [n.lower() for n in zout.namelist()]
        assert "xl/calcchain.xml" not in names
        assert b"calcChain" not in zout.read("[Content_Types].xml")
        assert b"calcChain" not in zout.read("xl/_rels/workbook.xml.rels")

    re_wb = read_template_bytes(patched_bytes)
    assert re_wb.sheets[0].cells["R2"].formula == 'IF(B2=1,"Y","N")'


@_skip_bakkiri_assets
def test_csv_export_bom_and_xls_disguised_csv_detection():
    rel = _build_bakkiri_release()
    kr_csv = export_csv_bytes(rel, target_market="KR")
    gl_csv = export_csv_bytes(rel, target_market="GLOBAL")

    assert kr_csv.startswith(b"\xef\xbb\xbf")
    assert not gl_csv.startswith(b"\xef\xbb\xbf")

    # Test reading .xls-disguised CSV via magic bytes
    wb_csv = read_template_bytes(kr_csv, filename="disguised.xls")
    assert wb_csv.file_format == "csv"
    assert wb_csv.sheets[0].cells["C1"].value == "Album Title"


@_skip_bakkiri_assets
def test_new_distributor_presets_riak_mipi_and_orchard():
    rel = _build_bakkiri_release()
    rel.album.album_type.value = "Album"
    rel.album.genre_primary.value = "Hip-Hop"

    # 1. RIAK MIMS (MULTI_TABLE)
    riak_raw, _ = get_preset_bytes("riak_mims")
    riak_wb = read_template_bytes(riak_raw)
    riak_plans = analyze_workbook(riak_wb)
    assert riak_plans[0].layout_type == "MULTI_TABLE"
    assert riak_plans[0].album_kv_targets["album.title_kr"] == "C3"
    riak_patched, dv_v1, _ = patch_xlsx_bytes(riak_wb, riak_plans, rel, target_market="KR")
    assert dv_v1 == []
    re_riak = read_template_bytes(riak_patched)
    assert re_riak.sheets[0].cells["C3"].value == "HELL of the scream"

    # 2. MiPi Bulk (FLAT_ROW + 2-sheet dropdowns)
    mipi_raw, _ = get_preset_bytes("mipi_bulk")
    mipi_wb = read_template_bytes(mipi_raw)
    mipi_plans = analyze_workbook(mipi_wb)
    assert mipi_plans[0].layout_type == "FLAT_ROW"
    mipi_patched, dv_v2, _ = patch_xlsx_bytes(mipi_wb, mipi_plans, rel, target_market="KR")
    assert dv_v2 == []
    re_mipi = read_template_bytes(mipi_patched)
    assert re_mipi.sheets[0].cells["D2"].value == "정규"
    assert re_mipi.sheets[0].cells["G2"].value == "랩·힙합"

    # 3. Global Orchard (English FLAT_ROW + feat. separation + Title Case)
    orch_raw, _ = get_preset_bytes("global_orchard")
    orch_wb = read_template_bytes(orch_raw)
    orch_plans = analyze_workbook(orch_wb)
    assert orch_plans[0].layout_type == "FLAT_ROW"
    orch_patched, dv_v3, _ = patch_xlsx_bytes(orch_wb, orch_plans, rel, target_market="GLOBAL")
    assert dv_v3 == []
    re_orch = read_template_bytes(orch_patched)
    assert re_orch.sheets[0].cells["C2"].value == "Album"
    assert re_orch.sheets[0].cells["J7"].value == "Jijeo"
    assert re_orch.sheets[0].cells["L7"].value == "CNBA trapboy"


@_skip_bakkiri_assets
def test_tier_c_gemini_header_mapping_and_auto_sanitizer(monkeypatch, tmp_path):
    import json
    import types
    import httpx
    from app.compiler.layout_mapper import FingerprintStore
    from app.parser.sanitizer import auto_sanitize_release

    # 1. Verify auto_sanitize_release strips LYR-02/LYR-03 & TTL-01/COD-01 placeholders
    rel = _build_bakkiri_release()
    rel.tracks[0].title_kr.value = "  more scream 🔥  "
    rel.tracks[0].isrc.value = "기발행한 ISRC 있을 시 입력"
    fixes = auto_sanitize_release(rel)
    assert any(f.rule_id == "TTL-01" for f in fixes)
    assert any(f.rule_id == "COD-01" for f in fixes)
    assert any(f.rule_id == "LYR-AUTO" for f in fixes)
    assert rel.tracks[0].title_kr.value == "more scream"
    assert rel.tracks[0].isrc.value is None

    # 2. Verify Tier-C Gemini header mapping maps unfamiliar headers and prevents hallucination
    csv_bytes = (
        "트랙순서,곡제목_커스텀,노래부른사람,음원등록고유번호,임의메모란\n"
        "1,,,,\n"
    ).encode("utf-8")
    wb = read_template_bytes(csv_bytes, "custom_distributor.csv")

    fake_settings = types.SimpleNamespace(
        llm_provider="gemini",
        llm_model="gemini-flash-latest",
        gemini_api_key="fake-test-key",
        fingerprint_store_path=tmp_path / "fp.json",
    )
    monkeypatch.setattr("app.compiler.layout_mapper.get_settings", lambda: fake_settings)

    class FakeResp:
        status_code = 200

        def raise_for_status(self):
            return None

        def json(self):
            payload = {
                "A1": "tracks[].track_no",
                "B1": "tracks[].title_kr",
                "C1": "tracks[].primary_artists",
                "D1": "tracks[].isrc",
                "E1": "UNMAPPED",
                "Z99": "invented.hallucinated_key",
            }
            return {
                "candidates": [{"content": {"parts": [{"text": json.dumps(payload)}]}}]
            }

    monkeypatch.setattr(httpx.Client, "post", lambda self, *a, **kw: FakeResp())

    fp_store = FingerprintStore(tmp_path / "fp.json")
    plans = analyze_workbook(wb, fingerprint_store=fp_store, allow_llm=True)
    assert plans[0].table_col_mappings[3] == "tracks[].primary_artists"
    assert plans[0].table_col_mappings[4] == "tracks[].isrc"
    c1_map = next(m for m in plans[0].column_mappings if m.header_ref == "C1")
    assert c1_map.source == "LLM"
    e1_map = next(m for m in plans[0].column_mappings if m.header_ref == "E1")
    assert e1_map.mapped_key == "UNMAPPED"
    assert "Z99" not in plans[0].album_kv_targets

    # Verify saved to FingerprintStore so subsequent analyze_workbook uses cache
    cached_plans = analyze_workbook(wb, fingerprint_store=fp_store, allow_llm=False)
    assert cached_plans[0].matched_from_cache is True
    assert cached_plans[0].table_col_mappings[3] == "tracks[].primary_artists"


@_skip_bakkiri_assets
def test_standard_preset_compile_preview_includes_all_track_rows() -> None:
    """Header-only flat templates (standard preset) must include written track rows in SheetPreview."""
    from fastapi.testclient import TestClient
    from app.main import app

    client = TestClient(app)
    rel = _build_bakkiri_release()
    res = client.post(
        "/api/compile-sheet",
        json={
            "release": rel.model_dump(mode="json"),
            "preset_id": "standard",
            "target_market": "BOTH",
        },
    )
    assert res.status_code == 200
    body = res.json()
    sheet0 = body["sheets"][0]
    assert sheet0["max_row"] >= 5
    rows_present = {c["row"] for c in sheet0["cells"]}
    assert {1, 2, 3, 4, 5}.issubset(rows_present)
    cell_values_by_row = {
        r: [c["value"] for c in sheet0["cells"] if c["row"] == r]
        for r in range(2, 6)
    }
    assert any("more scream" in v for v in cell_values_by_row[2])
    assert any("D.E.M.O.N" in v for v in cell_values_by_row[4])


def test_reference_code_sheets_preserve_headers_and_attach_single_title_qa() -> None:
    """Reference code sheets must not overwrite B1 header and single-title sheets must surface TTL issues."""
    from fastapi.testclient import TestClient
    from app.compiler.presets import get_preset_bytes
    from app.compiler.ooxml_reader import read_template_bytes
    from app.compiler.layout_mapper import analyze_workbook
    from app.parser.rule_parser import RuleMemoParser
    from app.main import app

    for pid, ref_name in (("standard", "코드표"), ("mipi_bulk", "장르코드표")):
        raw, fn = get_preset_bytes(pid)
        wb = read_template_bytes(raw, fn)
        plans = analyze_workbook(wb)
        ref_plan = next(p for p in plans if p.sheet_name == ref_name)
        assert ref_plan.layout_type == "UNKNOWN"
        assert ref_plan.album_kv_targets == {}
        assert ref_plan.table_col_mappings == {}

    memo = """미드나잇 플러그 (Midnight Plug)
아티스트: 끼리 (KKIRI)
레이블: 끼리유통사
장르: R&B/Soul
발매일: 2027-03-15 12:00

앨범 소개:
테스트 소개글입니다.

크레딧:
1. midnight signal
Written by 끼리
Composed by 끼리
Arranged by 끼리

2. Midnight Signal (Inst.)
Composed by 끼리
Arranged by 끼리"""
    rel = RuleMemoParser().parse(memo)
    assert rel.album.title_kr.value == "미드나잇 플러그"
    assert rel.album.title_en.value == "Midnight Plug"

    client = TestClient(app)
    res = client.post(
        "/api/compile-sheet",
        json={
            "release": rel.model_dump(mode="json"),
            "preset_id": "standard",
            "target_market": "BOTH",
        },
    )
    assert res.status_code == 200
    body = res.json()

    code_sheet = next(s for s in body["sheets"] if s["name"] == "코드표")
    b1 = next(c for c in code_sheet["cells"] if c["ref"] == "B1")
    assert b1["value"] == "장르"
    assert b1["severity"] == "PASS"

    rel_sheet = next(s for s in body["sheets"] if s["name"] == "릴리즈 시트")
    j2 = next(c for c in rel_sheet["cells"] if c["ref"] == "J2")
    j3 = next(c for c in rel_sheet["cells"] if c["ref"] == "J3")
    assert j2["severity"] == "WARN" and j2["issue"]["rule_id"] == "TTL-02"
    assert j3["severity"] == "WARN" and j3["issue"]["rule_id"] == "TTL-04"

    album_card = next(
        c for c in body["web_portal_cards"]["cards"] if c["id"] == "album_info"
    )
    assert "앨범명(국문): 미드나잇 플러그" in album_card["content"]
    assert "앨범명(영문): Midnight Plug" in album_card["content"]

