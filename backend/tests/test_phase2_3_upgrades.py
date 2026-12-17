import base64
import io
import json
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.compiler.char_ngram_matcher import match_header_char_ngram
from app.compiler.ooxml_reader import read_template_bytes
from app.compiler.presets import get_preset_bytes
from app.main import app
from app.parser.rule_parser import RuleMemoParser

ROOT_DIR = Path(__file__).resolve().parents[2]
ASSETS_DIR = ROOT_DIR / "assets"
_CANDID_DOCX = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_음원발매 필수서류.docx"
_CANDID_XLSX = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_트랙리스트.xlsx"
_314_XLSX = (
    ASSETS_DIR
    / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
    / "1. [필수]발매자료"
    / "1. 발매정보"
    / "2. [발매정보]아티스트명_앨범명.xlsx"
)


def test_rapidfuzz_boosted_header_matcher_with_safety_guards():
    m_track = match_header_char_ngram("트렉제목", allow_levels={"track"}, prefer_level="track")
    assert m_track is not None and m_track[0] == "tracks[].title_kr"

    m_lyr = match_header_char_ngram("작사자명", allow_levels={"track"}, prefer_level="track")
    assert m_lyr is not None and m_lyr[0] == "tracks[].lyricist"

    m_feat = match_header_char_ngram("피쳐링아티스트", allow_levels={"track"}, prefer_level="track")
    assert m_feat is not None and m_feat[0] == "tracks[].featured_artists"

    # PII & unrelated headers must still be strictly rejected
    assert match_header_char_ngram("주민등록번호") is None
    assert match_header_char_ngram("계좌번호") is None
    assert match_header_char_ngram("임의메모란") is None


def test_rapidfuzz_lyrics_filename_typo_matching():
    memo = """앨범명: 유리창
아티스트: 소라
크레딧:
1. 유리창
작사: 소라 / 작곡: 소라
2. 새벽산책길
작사: 소라 / 작곡: 이안
3. 밤의노래
작사: 소라 / 작곡: 이안
"""
    rel = RuleMemoParser().parse(
        memo,
        lyrics_files={
            "유리창.txt": "투명한 유리창 너머로",
            "새벽산첵길_가사.txt": "가로등 아래를 걷는다",
            "밤의노레_최종.txt": "어둠 속에서 부르는 노래",
        },
    )
    assert "투명한 유리창" in (rel.tracks[0].lyrics.value or "")
    assert "가로등 아래" in (rel.tracks[1].lyrics.value or "")
    assert "어둠 속에서" in (rel.tracks[2].lyrics.value or "")


def test_xlsx_style_and_col_width_hints_extracted():
    raw, fname = get_preset_bytes("sony_kr")
    wb = read_template_bytes(raw, fname)
    sh = wb.sheets[0]
    assert len(sh.col_widths) > 0
    # At least one styled cell (bold header or shaded background) should be captured
    assert any(c.is_bold or c.bg_hex is not None for c in sh.cells.values())


@pytest.mark.skipif(not _CANDID_DOCX.exists(), reason="private local assets fixture not present in repo")
def test_api_export_batch_zip_with_xlsx_and_docx():
    p_xlsx, _ = get_preset_bytes("sony_kr")
    p_docx = (ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_음원발매 필수서류.docx").read_bytes()

    memo = """앨범명: 유리창 (Glass Window)
아티스트: 소라 (SORA)
발매일: 2027-05-20
장르: R&B/Soul
레이블: Blue Glass Records
유리창 너머의 밤을 담은 EP.
크레딧:
1. 유리창 (타이틀)
작사 소라 / 작곡 소라, 이안 / 편곡 이안
"""
    parsed = RuleMemoParser().parse(
        memo,
        lyrics_files={"1_유리창.txt": "가사 첫 줄\n가사 둘째 줄"},
    )
    payload = {
        "release": parsed.model_dump(),
        "target_market": "BOTH",
        "templates": [
            {
                "filename": "sony_kr_blank.xlsx",
                "base64": base64.b64encode(p_xlsx).decode("ascii"),
            },
            {
                "filename": "candid_blank.docx",
                "base64": base64.b64encode(p_docx).decode("ascii"),
            },
        ],
    }
    res = TestClient(app).post("/api/export/batch-zip", json=payload)
    assert res.status_code == 200
    assert res.headers["content-type"] == "application/zip"

    with zipfile.ZipFile(io.BytesIO(res.content), "r") as z:
        names = z.namelist()
        assert "compiled/sony_kr_blank_compiled.xlsx" in names
        assert "compiled/candid_blank_compiled.docx" in names
        assert "release_flat.csv" in names
        assert "credits.txt" in names
        assert "qa_report.json" in names
        assert "batch_manifest.json" in names
        assert any(n.startswith("lyrics/01_") for n in names)
        manifest = json.loads(z.read("batch_manifest.json").decode("utf-8"))
        assert all(item["status"] == "OK" for item in manifest)


@pytest.mark.skipif(not _314_XLSX.exists(), reason="private local assets fixture not present in repo")
def test_paired_row_english_title_mapped_key_distinct():
    from app.compiler.layout_mapper import analyze_workbook
    from app.compiler.ooxml_patcher import build_cell_assignments

    p = (
        ROOT_DIR
        / "assets"
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "1. 발매정보"
        / "2. [발매정보]아티스트명_앨범명.xlsx"
    )
    wb = read_template_bytes(p.read_bytes(), p.name)
    plans = analyze_workbook(wb)
    memo = """앨범명: HELL of the scream
아티스트: 바끼리
크레딧:
1. More Scream
2. 짖어 (feat. CNBA trapboy)
"""
    rel = RuleMemoParser().parse(memo)
    writes, _, _ = build_cell_assignments(rel, wb.sheets[0], plans[0], "BOTH")
    # Track 1 paired rows: 16 (KR) & 17 (EN)
    assert writes["G16"][2] == "tracks[].title_kr"
    assert writes["G17"][2] == "tracks[].title_en"
    assert writes["G18"][2] == "tracks[].title_kr"
    assert writes["G19"][2] == "tracks[].title_en"
    assert writes["G18"][0] == "짖어 (feat. CNBA trapboy)"
    assert writes["G19"][0] == "Jijeo"


@pytest.mark.skipif(not _314_XLSX.exists(), reason="private local assets fixture not present in repo")
def test_patched_314_xlsx_preserves_ignorable_xmlns_and_no_non_anchor_writes():
    import re
    import xml.etree.ElementTree as ET
    from app.compiler.layout_mapper import analyze_workbook
    from app.compiler.ooxml_patcher import patch_xlsx_bytes
    from app.compiler.ooxml_reader import MAIN_NS, parse_cell_ref, parse_range_ref

    p = (
        ROOT_DIR
        / "assets"
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "1. 발매정보"
        / "2. [발매정보]아티스트명_앨범명.xlsx"
    )
    wb = read_template_bytes(p.read_bytes(), p.name)
    memo = "앨범명: HELL\n아티스트: 바끼리\n크레딧:\n" + "\n".join(
        f"{i}. Song {i}\nComposed by A\nArranged by B\nWritten by C" for i in range(1, 9)
    )
    rel = RuleMemoParser().parse(memo)
    patched, _, _ = patch_xlsx_bytes(wb, analyze_workbook(wb), rel, "BOTH")

    with zipfile.ZipFile(io.BytesIO(patched), "r") as z:
        sxml = z.read(wb.sheets[0].xml_path)
        head = sxml[:2048].decode("utf-8")
        ign_m = re.search(r'mc:Ignorable="([^"]+)"', head)
        assert ign_m is not None
        for prefix in ign_m.group(1).split():
            assert f"xmlns:{prefix}=" in head, f"Missing xmlns:{prefix} for mc:Ignorable"

        root = ET.fromstring(sxml)
        ns = {"m": MAIN_NS}
        non_anchors: set[tuple[int, int]] = set()
        for mc in root.findall(".//m:mergeCell", ns):
            r1, c1, r2, c2 = parse_range_ref(mc.attrib["ref"])
            for rr in range(r1, r2 + 1):
                for cc in range(c1, c2 + 1):
                    if (rr, cc) != (r1, c1):
                        non_anchors.add((rr, cc))

        for c_el in root.findall(".//m:sheetData/m:row/m:c", ns):
            r, c = parse_cell_ref(c_el.attrib["r"])
            if (r, c) in non_anchors:
                assert c_el.find("m:v", ns) is None, f"Non-anchor {c_el.attrib['r']} has <v>"
                assert c_el.find("m:is", ns) is None, f"Non-anchor {c_el.attrib['r']} has <is>"


@pytest.mark.skipif(not _CANDID_XLSX.exists(), reason="private local assets fixture not present in repo")
def test_global_dual_table_english_auto_localization():
    from app.compiler.layout_mapper import analyze_workbook
    from app.compiler.ooxml_patcher import patch_xlsx_bytes
    from app.schemas.release import ExtractedField

    xlsx_path = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_트랙리스트.xlsx"
    wb = read_template_bytes(xlsx_path.read_bytes(), xlsx_path.name)
    plans = analyze_workbook(wb, allow_llm=False)

    memo = """앨범명: Moonlight
아티스트: 루나
장르: 발라드
크레딧:
1. 달빛 아래서 (타이틀)
Lyrics by 루나
Composed by 루나, 김태오
Arranged by 김태오
2. Starlight (feat. Kai)
Lyrics by 루나, Kai
Composed by 김태오
Arranged by 김태오
3. Outro (Inst.)
Composed by 김태오
Arranged by 김태오
"""
    rel = RuleMemoParser().parse(memo)
    rel.album.primary_artists_en = ExtractedField(value=["LUNA"], mode="EXPLICIT", confidence=1.0)
    patched, _, _ = patch_xlsx_bytes(wb, plans, rel, target_market="BOTH")
    re_wb = read_template_bytes(patched, "compiled_luna_candid.xlsx")
    s1 = re_wb.sheets[0]

    # Left KR table stays Korean
    assert s1.cells["C7"].value == "달빛 아래서"
    assert s1.cells["D7"].value == "루나"
    assert s1.cells["E7"].value == "발라드"
    assert s1.cells["F7"].value == "루나"
    assert s1.cells["G7"].value == "루나, 김태오"
    assert s1.cells["H7"].value == "김태오"

    # Right GLOBAL table auto-localizes to English
    assert s1.cells["L7"].value == "Dalbit Araeseo"
    assert s1.cells["M7"].value == "LUNA"
    assert s1.cells["N7"].value == "Ballad"
    assert s1.cells["O7"].value == "LUNA"
    assert s1.cells["P7"].value == "LUNA, Kim Taeo"
    assert s1.cells["Q7"].value == "Kim Taeo"
    assert s1.cells["L8"].value == "Starlight (feat. Kai)"
    assert s1.cells["L9"].value == "Outro (Instrumental)"
