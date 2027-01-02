from __future__ import annotations

import base64
import io
import zipfile

from fastapi.testclient import TestClient

from app.compiler.presets import get_preset_bytes
from app.core.security import RELEASE_RATE_LIMITER
from app.main import app
from app.schemas.release import CanonicalRelease, ExtractedField, TrackMetadata

client = TestClient(app)


def _sample_release() -> CanonicalRelease:
    return CanonicalRelease(
        album={
            "title_kr": ExtractedField(value="보안 테스트 앨범", mode="EXPLICIT", confidence=1.0),
            "primary_artists": ExtractedField(value=["끼리아티스트"], mode="EXPLICIT", confidence=1.0),
            "release_date": ExtractedField(value="2027-05-01", mode="EXPLICIT", confidence=1.0),
            "genre_primary": ExtractedField(value="힙합/랩", mode="EXPLICIT", confidence=1.0),
            "label_name": ExtractedField(value="끼리뮤직", mode="EXPLICIT", confidence=1.0),
        },
        tracks=[
            TrackMetadata(
                track_no=1,
                is_title_track=True,
                title_kr=ExtractedField(value="테스트 트랙", mode="EXPLICIT", confidence=1.0),
                primary_artists=ExtractedField(value=["끼리아티스트"], mode="EXPLICIT", confidence=1.0),
            )
        ],
    )


def _make_zip_bomb_xlsx() -> bytes:
    buf = io.BytesIO()
    payload = b"A" * (16 * 1024 * 1024)  # 16MB uncompressed > 15MB single-entry cap
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml", "<workbook/>")
        z.writestr("xl/huge.xml", payload)
    return buf.getvalue()


def _make_many_entries_xlsx(count: int = 505) -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml", "<workbook/>")
        for i in range(count):
            z.writestr(f"xl/worksheets/s{i}.xml", "<worksheet/>")
    return buf.getvalue()


def _make_dtd_xlsx() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "xl/workbook.xml",
            '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe "boom">]><workbook/>',
        )
    return buf.getvalue()


def _make_minimal_docx() -> bytes:
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr(
            "[Content_Types].xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
            '<Default Extension="xml" ContentType="application/xml"/>'
            '<Override PartName="/word/document.xml" '
            'ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
            "</Types>",
        )
        z.writestr(
            "word/document.xml",
            '<?xml version="1.0" encoding="UTF-8"?>'
            '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
            "<w:body><w:tbl><w:tr>"
            "<w:tc><w:p><w:r><w:t>앨범명</w:t></w:r></w:p></w:tc>"
            "<w:tc><w:p><w:r><w:t></w:t></w:r></w:p></w:tc>"
            "</w:tr></w:tbl></w:body></w:document>",
        )
    return buf.getvalue()


def test_compile_sheet_rejects_zip_bomb() -> None:
    raw = _make_zip_bomb_xlsx()
    res = client.post(
        "/api/compile-sheet",
        json={
            "release": _sample_release().model_dump(),
            "template_base64": base64.b64encode(raw).decode("ascii"),
            "template_filename": "bomb.xlsx",
        },
    )
    assert res.status_code == 400
    assert "35MB" in res.json()["detail"]


def test_compile_sheet_rejects_too_many_zip_entries() -> None:
    raw = _make_many_entries_xlsx(505)
    res = client.post(
        "/api/compile-sheet",
        json={
            "release": _sample_release().model_dump(),
            "template_base64": base64.b64encode(raw).decode("ascii"),
            "template_filename": "many.xlsx",
        },
    )
    assert res.status_code == 400
    assert "항목" in res.json()["detail"]


def test_compile_sheet_rejects_xml_doctype_entity() -> None:
    raw = _make_dtd_xlsx()
    res = client.post(
        "/api/compile-sheet",
        json={
            "release": _sample_release().model_dump(),
            "template_base64": base64.b64encode(raw).decode("ascii"),
            "template_filename": "xxe.xlsx",
        },
    )
    assert res.status_code == 400
    assert "DOCTYPE" in res.json()["detail"]


def test_compile_sheet_rejects_oversized_base64_before_decode() -> None:
    huge_b64 = "A" * (15 * 1024 * 1024 + 10)
    res = client.post(
        "/api/compile-sheet",
        json={
            "release": _sample_release().model_dump(),
            "template_base64": huge_b64,
            "template_filename": "huge.xlsx",
        },
    )
    assert res.status_code == 400
    assert "10MB" in res.json()["detail"]


def test_batch_endpoints_reject_over_limit_templates() -> None:
    raw, fname = get_preset_bytes("standard")
    b64 = base64.b64encode(raw).decode("ascii")
    templates = [{"filename": f"{i}_{fname}", "base64": b64} for i in range(13)]

    r_classify = client.post("/api/classify-templates", json={"templates": templates})
    assert r_classify.status_code == 400

    r_batch = client.post(
        "/api/export/batch-zip",
        json={"release": _sample_release().model_dump(), "templates": templates},
    )
    assert r_batch.status_code == 400


def test_export_rate_limiter_returns_429() -> None:
    orig_max = RELEASE_RATE_LIMITER.max_requests
    RELEASE_RATE_LIMITER.max_requests = 2
    RELEASE_RATE_LIMITER.reset()
    try:
        payload = {"release": _sample_release().model_dump(), "target_market": "BOTH"}
        assert client.post("/api/export/csv", json=payload).status_code == 200
        assert client.post("/api/export/csv", json=payload).status_code == 200
        r3 = client.post("/api/export/csv", json=payload)
        assert r3.status_code == 429
    finally:
        RELEASE_RATE_LIMITER.max_requests = orig_max
        RELEASE_RATE_LIMITER.reset()


def test_export_xlsx_and_docx_parity_return_valid_ooxml() -> None:
    rel = _sample_release()
    res_xlsx = client.post(
        "/api/export/xlsx",
        json={"release": rel.model_dump(), "target_market": "BOTH", "preset_id": "standard"},
    )
    assert res_xlsx.status_code == 200
    with zipfile.ZipFile(io.BytesIO(res_xlsx.content), "r") as z:
        assert "xl/workbook.xml" in z.namelist()

    docx_bytes = _make_minimal_docx()
    res_docx = client.post(
        "/api/export/docx",
        json={
            "release": rel.model_dump(),
            "target_market": "BOTH",
            "preset_id": None,
            "template_base64": base64.b64encode(docx_bytes).decode("ascii"),
            "template_filename": "release_info.docx",
        },
    )
    assert res_docx.status_code == 200
    with zipfile.ZipFile(io.BytesIO(res_docx.content), "r") as z:
        assert "word/document.xml" in z.namelist()


def test_compile_sheet_rejects_cumulative_non_xml_zip_bomb() -> None:
    buf = io.BytesIO()
    chunk = b"Z" * (12 * 1024 * 1024)  # each entry < 15MB, cumulative 36MB > 35MB
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/workbook.xml", "<workbook/>")
        z.writestr("xl/media/a.bin", chunk)
        z.writestr("xl/media/b.bin", chunk)
        z.writestr("xl/media/c.bin", chunk)
    raw = buf.getvalue()
    res = client.post(
        "/api/compile-sheet",
        json={
            "release": _sample_release().model_dump(),
            "template_base64": base64.b64encode(raw).decode("ascii"),
            "template_filename": "cumulative_bomb.xlsx",
        },
    )
    assert res.status_code == 400
    assert "35MB" in res.json()["detail"]


def test_validate_template_bytes_rejects_spoofed_zip_header_size() -> None:
    import pytest
    from app.compiler.ooxml_reader import validate_template_bytes

    buf = io.BytesIO()
    payload = b"X" * (16 * 1024 * 1024)  # actual > 15MB single-entry cap
    with zipfile.ZipFile(buf, "w", compression=zipfile.ZIP_DEFLATED) as z:
        z.writestr("xl/media/fake.bin", payload)
    raw = bytearray(buf.getvalue())
    # Spoof uncompressed file_size (bytes 22..26 in LFH and 24..28 in CDH) to 100 bytes
    lfh_pos = raw.find(b"PK\x03\x04")
    cdh_pos = raw.find(b"PK\x01\x02")
    assert lfh_pos != -1 and cdh_pos != -1
    raw[lfh_pos + 22 : lfh_pos + 26] = (100).to_bytes(4, "little")
    raw[cdh_pos + 24 : cdh_pos + 28] = (100).to_bytes(4, "little")

    with pytest.raises(ValueError, match=r"35MB|손상되었을 수"):
        validate_template_bytes(bytes(raw), "spoofed.xlsx")


def test_csv_exports_sanitize_formula_injection_cells() -> None:
    from app.compiler.ooxml_patcher import export_csv_bytes, sanitize_csv_cell
    from app.compiler.royalty_seed import export_royalty_seed_csv_bytes

    assert sanitize_csv_cell("=CMD|' /C calc'!A0") == "'=CMD|' /C calc'!A0"
    assert sanitize_csv_cell("+SUM(1,2)") == "'+SUM(1,2)"
    assert sanitize_csv_cell("@SUM(A1)") == "'@SUM(A1)"
    assert sanitize_csv_cell("-6.8") == "-6.8"
    assert sanitize_csv_cell("-track") == "'-track"

    rel = _sample_release()
    rel.album.title_kr.value = "=1+1"
    rel.album.label_name.value = "@evil"
    rel.tracks[0].title_kr.value = "+HYPERLINK(\"https://x\")"
    rel.tracks[0].lyricist.value = ["-cmd"]

    csv_text = export_csv_bytes(rel, target_market="BOTH").decode("utf-8-sig")
    assert "'=1+1" in csv_text
    assert "'@evil" in csv_text
    assert "'+HYPERLINK" in csv_text
    assert "'-cmd" in csv_text

    royalty_text = export_royalty_seed_csv_bytes(rel).decode("utf-8-sig")
    assert "'=1+1" in royalty_text
    assert "'@evil" in royalty_text
