from __future__ import annotations

import io
import zipfile
from pathlib import Path

from fastapi.testclient import TestClient

from app.main import app

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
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
