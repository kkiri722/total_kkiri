from __future__ import annotations

import base64
import io
import zipfile
from pathlib import Path

import pytest

from fastapi.testclient import TestClient

from app.main import app

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
_BAKKIRI_E2E_READY = (
    (ROOT_DIR / "assets" / "4. 곡 소개및 크레딧.txt").exists()
    and (ROOT_DIR / "assets" / "5. 곡 가사 폴더-20261203T041512Z-1-001" / "5. 곡 가사 폴더").exists()
    and (
        ROOT_DIR
        / "assets"
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001"
        / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
        / "1. 바끼리 - HELL of the scream (국내).xlsx"
    ).exists()
)
client = TestClient(app)


def test_health_and_presets():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"

    p = client.get("/api/presets")
    assert p.status_code == 200
    ids = {item["id"] for item in p.json()["presets"]}
    assert {"sony_kr", "sony_global", "riak_mims", "mipi_bulk", "global_orchard", "standard"} <= ids

    dl = client.get("/api/presets/riak_mims/download")
    assert dl.status_code == 200
    assert dl.content.startswith(b"PK")


@pytest.mark.skipif(not _BAKKIRI_E2E_READY, reason="private local assets fixture not present in repo")
def test_end_to_end_parse_inspect_compile_and_exports():
    raw_memo = (ROOT_DIR / "assets" / "4. 곡 소개및 크레딧.txt").read_text(encoding="utf-8")
    lyrics_dir = ROOT_DIR / "assets" / "5. 곡 가사 폴더-20261203T041512Z-1-001" / "5. 곡 가사 폴더"
    lyrics_files = {p.name: p.read_text(encoding="utf-8") for p in sorted(lyrics_dir.glob("*.txt"))}

    # 1. Parse memo
    parse_resp = client.post(
        "/api/parse-memo",
        json={
            "raw_memo": raw_memo,
            "lyrics_files": lyrics_files,
            "target_market": "BOTH",
            "risk_gates": {
                "ai_usage_audio": "NONE",
                "ai_usage_composition": "NONE",
                "ai_usage_artwork": "NONE",
            },
        },
    )
    assert parse_resp.status_code == 200
    parsed = parse_resp.json()
    release = parsed["release"]
    assert len(release["tracks"]) == 8

    # 2. Inspect Sony KR preset & uploaded file
    insp_resp = client.post("/api/inspect-template?preset_id=sony_kr")
    assert insp_resp.status_code == 200
    insp = insp_resp.json()
    assert insp["file_format"] == "xlsx"
    assert insp["sheets"][0]["layout_type"] == "MULTI_TABLE"

    forms_dir = ROOT_DIR / "assets" / "1. 디지털릴리즈양식 (엑셀 국내,해외)-20261203T041510Z-1-001" / "1. 디지털릴리즈양식 (엑셀 국내,해외)"
    with open(forms_dir / "1. 바끼리 - HELL of the scream (국내).xlsx", "rb") as f:
        up_resp = client.post(
            "/api/inspect-template",
            files={"file": ("sony_kr.xlsx", f, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")},
        )
    assert up_resp.status_code == 200
    assert up_resp.json()["sheets"][0]["layout_type"] == "MULTI_TABLE"

    # 3. Validate
    val_resp = client.post(
        "/api/validate",
        json={"release": release, "target_market": "BOTH"},
    )
    assert val_resp.status_code == 200
    assert "qa_summary" in val_resp.json()

    # 4. Compile sheet
    comp_resp = client.post(
        "/api/compile-sheet",
        json={
            "release": release,
            "target_market": "BOTH",
            "preset_id": "sony_kr",
        },
    )
    assert comp_resp.status_code == 200
    comp = comp_resp.json()
    assert comp["layout_type"] == "MULTI_TABLE"
    assert comp["patched_xlsx_base64"] is not None
    assert len(comp["web_portal_cards"]["cards"]) >= 4

    # 5. Web portal cards
    cards_resp = client.post(
        "/api/web-portal-cards",
        json={"release": release, "target_market": "KR"},
    )
    assert cards_resp.status_code == 200
    card_ids = {c["id"] for c in cards_resp.json()["cards"]}
    assert "credit_block" in card_ids
    assert "album_description" in card_ids

    # 6. Export XLSX, CSV, ZIP
    xlsx_resp = client.post(
        "/api/export/xlsx",
        json={"release": release, "target_market": "KR", "preset_id": "sony_kr"},
    )
    assert xlsx_resp.status_code == 200
    assert xlsx_resp.content.startswith(b"PK")

    csv_resp = client.post(
        "/api/export/csv",
        json={"release": release, "target_market": "KR"},
    )
    assert csv_resp.status_code == 200
    assert csv_resp.content.startswith(b"\xef\xbb\xbf")

    zip_resp = client.post(
        "/api/export/zip",
        json={"release": release, "target_market": "BOTH", "preset_id": "sony_kr"},
    )
    assert zip_resp.status_code == 200
    with zipfile.ZipFile(io.BytesIO(zip_resp.content), "r") as z:
        names = set(z.namelist())
        assert "release_KR.xlsx" in names
        assert "release_GLOBAL.xlsx" in names
        assert "release_flat.csv" in names
        assert "credits.txt" in names
        assert "qa_report.json" in names


def test_unsupported_or_malformed_templates_return_friendly_400():
    # 1. Plain ZIP archive
    z_buf = io.BytesIO()
    with zipfile.ZipFile(z_buf, "w") as z:
        z.writestr("hello.txt", "inside zip archive")
    r_zip = client.post(
        "/api/inspect-template",
        files={"file": ("archive.zip", z_buf.getvalue(), "application/zip")},
    )
    assert r_zip.status_code == 400
    assert "압축" in r_zip.json()["detail"]

    # 2. HWPX ZIP container
    hwpx_buf = io.BytesIO()
    with zipfile.ZipFile(hwpx_buf, "w") as z:
        z.writestr("Contents/header.xml", "<hh:head/>")
    r_hwpx = client.post(
        "/api/inspect-template",
        files={"file": ("doc.hwpx", hwpx_buf.getvalue(), "application/octet-stream")},
    )
    assert r_hwpx.status_code == 400
    assert "한글" in r_hwpx.json()["detail"]

    # 3. Binary audio WAV
    wav_bytes = b"RIFF\x24\x00\x00\x00WAVEfmt " + b"\x00" * 32
    r_wav = client.post(
        "/api/inspect-template",
        files={"file": ("song.wav", wav_bytes, "audio/wav")},
    )
    assert r_wav.status_code == 400
    assert "아티스트 자료" in r_wav.json()["detail"]

    # 4. PDF signature
    r_pdf = client.post(
        "/api/inspect-template",
        files={"file": ("sheet.pdf", b"%PDF-1.7\n...", "application/pdf")},
    )
    assert r_pdf.status_code == 400
    assert "PDF" in r_pdf.json()["detail"]

    # 5. OLE binary (.xls / .doc)
    r_ole = client.post(
        "/api/inspect-template",
        files={"file": ("old.xls", b"\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1" + b"\x00" * 64, "application/vnd.ms-excel")},
    )
    assert r_ole.status_code == 400
    assert ".xlsx" in r_ole.json()["detail"]

    # 6. Corrupted .xlsx via /api/compile-sheet
    r_comp = client.post(
        "/api/compile-sheet",
        json={
            "release": {
                "album": {"title_kr": {"value": "테스트", "mode": "EXPLICIT"}},
                "tracks": [],
            },
            "target_market": "KR",
            "template_base64": base64.b64encode(b"PK\x03\x04corrupted-zip-data").decode("ascii"),
            "template_filename": "broken.xlsx",
        },
    )
    assert r_comp.status_code == 400
    assert "끼리" in r_comp.json()["detail"]


def test_compile_sheet_defaults_to_standard_not_sony_when_preset_omitted():
    r_comp = client.post(
        "/api/compile-sheet",
        json={
            "release": {
                "album": {"title_kr": {"value": "기본양식테스트", "mode": "EXPLICIT"}},
                "tracks": [],
            },
            "target_market": "BOTH",
            "preset_id": None,
            "template_base64": None,
        },
    )
    assert r_comp.status_code == 200
    sheet_names = [s["name"] for s in r_comp.json()["sheets"]]
    assert "릴리즈 시트" in sheet_names
    assert "Album Info" not in sheet_names
    assert "Track Info" not in sheet_names
