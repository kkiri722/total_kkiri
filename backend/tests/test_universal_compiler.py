from __future__ import annotations

import base64
import io
import zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

import pytest

from fastapi.testclient import TestClient

from app.compiler.docx_compiler import compile_docx_preview_and_bytes
from app.compiler.layout_mapper import analyze_workbook
from app.compiler.ooxml_patcher import patch_xlsx_bytes
from app.compiler.ooxml_reader import read_template_bytes
from app.main import app
from app.qa.engine import QARuleEngine
from app.schemas.release import CanonicalRelease
from tests.test_ooxml_compiler import _build_bakkiri_release

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
ASSETS_DIR = ROOT_DIR / "assets"
_314_XLSX = (
    ASSETS_DIR
    / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
    / "1. [필수]발매자료"
    / "1. 발매정보"
    / "2. [발매정보]아티스트명_앨범명.xlsx"
)
_CANDID_XLSX = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_트랙리스트.xlsx"
_CANDID_ESS_DOCX = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_음원발매 필수서류.docx"
_CANDID_NEW_DOCX = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_아티스트 신규등록.docx"
_314_CONTRACT_DOCX = (
    ASSETS_DIR
    / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
    / "1. [필수]발매자료"
    / "7. 계약서"
    / "발매년도_발매월_발매일_표준_아티스트명_앨범명.docx"
)
_BAKKIRI_CREDIT = ROOT_DIR / "assets" / "4. 곡 소개및 크레딧.txt"
_SONY_KR_FILLED = (
    ASSETS_DIR
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
    / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
    / "1. 바끼리 - HELL of the scream (국내).xlsx"
)
_SORA_EP_MEMO = ROOT_DIR / "test" / "04_소라_유리창_EP_제출본" / "앨범정리_보도자료_크레딧.txt"


def _docx_all_text(docx_bytes: bytes) -> str:
    with zipfile.ZipFile(io.BytesIO(docx_bytes), "r") as z:
        root = ET.fromstring(z.read("word/document.xml"))
    ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
    return "\n".join(
        "".join(t.text or "" for t in p.findall(".//w:t", ns))
        for p in root.findall(".//w:p", ns)
    )


@pytest.mark.skipif(
    not (_314_XLSX.exists() and _BAKKIRI_CREDIT.exists()),
    reason="private local assets fixture not present in repo",
)
def test_universal_314_paired_row_excel_expansion_and_participants():
    xlsx_path = (
        ASSETS_DIR
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "1. 발매정보"
        / "2. [발매정보]아티스트명_앨범명.xlsx"
    )
    raw = xlsx_path.read_bytes()
    wb = read_template_bytes(raw, xlsx_path.name)
    plans = analyze_workbook(wb, allow_llm=False)
    plan = plans[0]

    assert plan.layout_type == "MULTI_TABLE"
    assert plan.track_row_stride == 2
    assert plan.header_row == 15
    assert plan.track_start_row == 16
    assert plan.track_end_row == 27
    assert plan.footer_start_row == 29
    assert plan.album_kv_targets["album.label_name"] == "G6"
    assert plan.album_kv_targets["album.title_kr"] == "K6"
    assert plan.album_kv_targets["album.primary_artists"] == "M6"
    assert plan.album_kv_targets["album.title_en"] == "K7"
    assert plan.secondary_table is not None
    assert plan.secondary_table.kind == "PARTICIPANTS"

    rel = _build_bakkiri_release()
    rel.album.title_en.value = "HELL of the scream"
    rel.album.primary_artists_en.value = ["BAKKIRI"]
    rel.tracks[0].is_title_track = True

    patched, dv_v, _ = patch_xlsx_bytes(wb, plans, rel, target_market="BOTH")
    assert dv_v == []

    # Untouched styles XML must stay byte-for-byte identical
    with zipfile.ZipFile(io.BytesIO(raw), "r") as z_orig, zipfile.ZipFile(
        io.BytesIO(patched), "r"
    ) as z_new:
        assert z_orig.read("xl/styles.xml") == z_new.read("xl/styles.xml")

    re_wb = read_template_bytes(patched, "compiled_314.xlsx")
    s1 = re_wb.sheets[0]
    assert s1.cells["G6"].value == "Passport Seoul"
    assert s1.cells["K6"].value == "HELL of the scream"
    assert s1.cells["M6"].value == "BAKKIRI"
    # Track 1 paired KR/EN rows (rows 16 & 17)
    assert s1.cells["G16"].value == "more scream"
    assert s1.cells["G17"].value == "More Scream"
    # Expanded Track 8 paired KR/EN rows (6 original slots + 2 extra slots => rows 30 & 31)
    assert s1.cells["G30"].value == "the worst dist"
    assert s1.cells["G31"].value == "The Worst Dist"
    assert "B16:B31" in s1.merged_ranges
    # Shifted secondary participant table (row 31 + 4 = row 35)
    assert s1.cells["G35"].value == "BAKKIRI"
    assert s1.cells["J35"].value == "신규"


@pytest.mark.skipif(
    not (_CANDID_XLSX.exists() and _BAKKIRI_CREDIT.exists()),
    reason="private local assets fixture not present in repo",
)
def test_universal_candid_dual_table_excel():
    xlsx_path = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_트랙리스트.xlsx"
    wb = read_template_bytes(xlsx_path.read_bytes(), xlsx_path.name)
    plans = analyze_workbook(wb, allow_llm=False)
    plan = plans[0]

    assert plan.layout_type == "MULTI_TABLE"
    assert plan.album_kv_targets["album.title_kr"] == "C2"
    assert plan.album_kv_targets["album.primary_artists"] == "C3"
    assert plan.table_col_mappings[3] == "tracks[].title_kr"
    assert plan.table_col_mappings[5] == "tracks[].genre"
    assert plan.table_col_mappings[9] == "tracks[].beat_purchased"
    assert plan.table_col_markets[3] == "KR"
    assert plan.table_col_markets[12] == "GLOBAL"

    rel = _build_bakkiri_release()
    patched, _, _ = patch_xlsx_bytes(wb, plans, rel, target_market="BOTH")
    re_wb = read_template_bytes(patched, "compiled_candid.xlsx")
    s1 = re_wb.sheets[0]
    assert s1.cells["C2"].value == "HELL of the scream"
    assert s1.cells["C3"].value == "BAKKIRI"
    # Track 6 keeps (feat. ...) in both KR and GLOBAL columns labeled "곡명 (피처링 포함)"
    assert s1.cells["C12"].value == "짖어 (feat. CNBA trapboy)"
    assert "CNBA trapboy" in s1.cells["L12"].value
    assert s1.cells["E12"].value == "랩·힙합"
    assert s1.cells["I12"].value == "X"


@pytest.mark.skipif(
    not (_CANDID_ESS_DOCX.exists() and _CANDID_NEW_DOCX.exists() and _BAKKIRI_CREDIT.exists()),
    reason="private local assets fixture not present in repo",
)
def test_universal_candid_essential_and_new_artist_docx():
    rel = _build_bakkiri_release()
    rel.album.title_en.value = "HELL of the scream"
    rel.album.album_type.value = "Album"
    rel.album.release_time.value = "18:00"
    rel.album.instagram_url.value = "@bakkiri_official"
    rel.album.artist_bio.value = "BAKKIRI bio text"
    rel.tracks[0].is_title_track = True

    ess_path = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_음원발매 필수서류.docx"
    wb1 = read_template_bytes(ess_path.read_bytes(), ess_path.name)
    assert wb1.file_format == "docx"
    previews1, out1, warns1 = compile_docx_preview_and_bytes(wb1, rel, "BOTH")
    assert warns1 == []
    txt1 = _docx_all_text(out1)
    assert "HELL of the scream" in txt1
    assert "Hell of the Scream" in txt1
    assert "Passport Seoul" in txt1
    assert "[Credit]" in txt1
    assert "I can't sleep" in txt1
    assert "@bakkiri_official" in txt1
    # Example row must remain untouched
    assert "기리보이" in txt1
    # Sensitive contractor PII must never be fabricated
    assert not any(c.mapped_key and "주민" in c.mapped_key for c in previews1[0].cells)

    new_art_path = ASSETS_DIR / "캔디드뮤직_필수서류 양식" / "캔디드뮤직_아티스트 신규등록.docx"
    wb2 = read_template_bytes(new_art_path.read_bytes(), new_art_path.name)
    assert wb2.file_format == "docx"
    _, out2, _ = compile_docx_preview_and_bytes(wb2, rel, "KR")
    txt2 = _docx_all_text(out2)
    assert "BAKKIRI" in txt2
    assert "랩·힙합" in txt2
    assert "BAKKIRI bio text" in txt2


@pytest.mark.skipif(
    not (_314_CONTRACT_DOCX.exists() and _BAKKIRI_CREDIT.exists()),
    reason="private local assets fixture not present in repo",
)
def test_universal_314_contract_docx_and_api_e2e():
    rel = _build_bakkiri_release()
    contract_path = (
        ASSETS_DIR
        / "[3.14] 음원 유통 정보 포맷 & 앨범소개 서식 (1)"
        / "1. [필수]발매자료"
        / "7. 계약서"
        / "발매년도_발매월_발매일_표준_아티스트명_앨범명.docx"
    )
    raw = contract_path.read_bytes()
    wb = read_template_bytes(raw, contract_path.name)
    assert wb.file_format == "docx"
    _, out_bytes, _ = compile_docx_preview_and_bytes(wb, rel, "KR")
    txt = _docx_all_text(out_bytes)
    assert "2027. 01. 15." in txt
    assert "2027년 01월 15일" in txt
    assert "Passport Seoul" in txt
    assert "HELL of the scream" in txt
    assert "제1조 목적" in txt

    # Verify API endpoints for .docx
    client = TestClient(app)
    insp_res = client.post(
        "/api/inspect-template",
        files={
            "file": (
                contract_path.name,
                raw,
                "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
            )
        },
    )
    assert insp_res.status_code == 200
    assert insp_res.json()["file_format"] == "docx"

    b64 = base64.b64encode(raw).decode("ascii")
    payload = {
        "release": rel.model_dump(),
        "target_market": "KR",
        "preset_id": None,
        "template_base64": b64,
        "template_filename": contract_path.name,
    }
    comp_res = client.post("/api/compile-sheet", json=payload)
    assert comp_res.status_code == 200
    comp_json = comp_res.json()
    assert comp_json["file_format"] == "docx"
    assert comp_json["patched_docx_base64"]

    exp_res = client.post("/api/export/docx", json=payload)
    assert exp_res.status_code == 200
    assert "2027. 01. 15." in _docx_all_text(exp_res.content)

    zip_res = client.post("/api/export/zip", json=payload)
    assert zip_res.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zip_res.content), "r") as z:
        assert "compiled_document.docx" in z.namelist()


def test_qa_sns_url_in_melon_field_triggers_error():
    rel = CanonicalRelease()
    rel.risk_gates.has_prev_melon_release = True
    rel.risk_gates.melon_artist_url = "https://www.instagram.com/bakkiri"
    issues, _ = QARuleEngine().run(rel, target_market="KR")
    assert any(i.rule_id == "ART-06" and i.severity == "ERROR" for i in issues)


@pytest.mark.skipif(
    not (_SONY_KR_FILLED.exists() and _SORA_EP_MEMO.exists()),
    reason="private local assets/test fixture not present in repo",
)
def test_overwriting_already_filled_8track_sheet_with_4track_ep_clears_leftovers():
    from app.parser.rule_parser import RuleMemoParser

    filled_path = (
        ASSETS_DIR
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
        / "1. 바끼리 - HELL of the scream (국내).xlsx"
    )
    wb = read_template_bytes(filled_path.read_bytes(), filled_path.name)
    plans = analyze_workbook(wb, allow_llm=False)

    ep_memo = (ROOT_DIR / "test" / "04_소라_유리창_EP_제출본" / "앨범정리_보도자료_크레딧.txt").read_text(
        encoding="utf-8"
    )
    rel = RuleMemoParser().parse(ep_memo)

    patched, _, _ = patch_xlsx_bytes(wb, plans, rel, target_market="KR")
    re_wb = read_template_bytes(patched, "compiled.xlsx")
    s1 = re_wb.sheets[0]

    assert s1.cells["D15"].value == "소라"
    assert s1.cells["D16"].value == "유리창"
    assert s1.cells["D24"].value == "유리창"
    assert s1.cells["D27"].value == "유리창 (Inst.)"
    # Rows 28..31 (previous tracks 5..8) must be completely wiped!
    for r in range(28, 32):
        for col in ("B", "C", "D", "E", "F", "G", "H", "I", "J"):
            cell = s1.cells.get(f"{col}{r}")
            assert (cell is None or cell.value == ""), f"Leftover value at {col}{r}: {cell.value if cell else ''!r}"
