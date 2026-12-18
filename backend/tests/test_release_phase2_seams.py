from __future__ import annotations

import io
import zipfile
import xml.etree.ElementTree as ET

from app.compiler.ddex_ern43 import compile_ddex_ern43_xml
from app.compiler.docx_compiler import compile_docx_preview_and_bytes
from app.compiler.layout_mapper import analyze_workbook
from app.compiler.ooxml_reader import read_template_bytes
from app.compiler.presets import get_preset_bytes
from app.compiler.preview import build_sheet_previews
from app.compiler.web_portal_cards import build_web_portal_copy_cards
from app.schemas.release import (
    AlbumMetadata,
    CanonicalRelease,
    ExtractedField,
    RiskGates,
    TrackMetadata,
)


def _ef(val):
    return ExtractedField(value=val, mode="EXPLICIT", confidence=1.0)


def _build_two_track_release(*, artwork_ai: str = "NONE", with_tracks: bool = True) -> CanonicalRelease:
    tracks = (
        [
            TrackMetadata(
                track_no=1,
                is_title_track=True,
                title_kr=_ef("첫번째트랙"),
                title_en=_ef("First Track"),
                primary_artists=_ef(["테스트아티스트"]),
                isrc=_ef("KRA122700001"),
            ),
            TrackMetadata(
                track_no=2,
                is_title_track=False,
                title_kr=_ef("두번째트랙"),
                title_en=_ef("Second Track"),
                primary_artists=_ef(["테스트아티스트"]),
                isrc=_ef("KRA122700002"),
            ),
        ]
        if with_tracks
        else []
    )
    return CanonicalRelease(
        album=AlbumMetadata(
            title_kr=_ef("테스트 앨범"),
            title_en=_ef("Test Album"),
            primary_artists=_ef(["테스트아티스트"]),
            primary_artists_en=_ef(["Test Artist"]),
            album_type=_ef("싱글"),
            release_date=_ef("2027-04-01"),
            release_time=_ef("12:00"),
            label_name=_ef("끼리뮤직"),
            genre_primary=_ef("힙합/랩"),
            upc=_ef("8801234567890"),
        ),
        tracks=tracks,
        risk_gates=RiskGates(ai_usage_artwork=artwork_ai),
    )


def _build_minimal_kv_docx_bytes(existing_artist_cell: str = "이전아티스트") -> bytes:
    doc_xml = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:tbl>
      <w:tr>
        <w:tc><w:p><w:r><w:t>아티스트명</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>{existing_artist_cell}</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
  </w:body>
</w:document>"""
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("word/document.xml", doc_xml.encode("utf-8"))
    return buf.getvalue()


def test_docx_compiler_respects_empty_string_cell_override():
    docx_bytes = _build_minimal_kv_docx_bytes(existing_artist_cell="")
    wb = read_template_bytes(docx_bytes, "kv_test.docx")
    rel = _build_two_track_release()

    previews_default, out_default, _ = compile_docx_preview_and_bytes(wb, rel, "BOTH")
    artist_cell = next(
        c for c in previews_default[0].cells if c.mapped_key == "album.primary_artists"
    )
    assert artist_cell.value == "테스트아티스트"
    with zipfile.ZipFile(io.BytesIO(out_default), "r") as z:
        assert "테스트아티스트" in z.read("word/document.xml").decode("utf-8")

    # Explicit empty-string override must clear both preview and compiled DOCX text
    previews_cleared, out_cleared, _ = compile_docx_preview_and_bytes(
        wb, rel, "BOTH", cell_overrides={artist_cell.ref: ""}
    )
    cleared_cell = next(
        c for c in previews_cleared[0].cells if c.ref == artist_cell.ref
    )
    assert cleared_cell.value == ""
    with zipfile.ZipFile(io.BytesIO(out_cleared), "r") as z:
        assert "테스트아티스트" not in z.read("word/document.xml").decode("utf-8")


def test_sheet_preview_populates_exact_track_index():
    raw_preset, fname = get_preset_bytes("standard")
    wb = read_template_bytes(raw_preset, fname)
    plans = analyze_workbook(wb)
    rel = _build_two_track_release()

    previews, _ = build_sheet_previews(wb, plans, rel, target_market="BOTH")
    track_title_cells = [
        c
        for s in previews
        for c in s.cells
        if not c.is_header and c.mapped_key == "tracks[].title_kr"
    ]
    assert [c.track_index for c in track_title_cells[:2]] == [0, 1]


def test_artwork_ai_disclosure_propagates_to_portal_cards_and_ddex():
    rel_full = _build_two_track_release(artwork_ai="FULL", with_tracks=False)
    cards = build_web_portal_copy_cards(rel_full, target_market="BOTH")
    yt_card = next(c for c in cards.cards if c.id == "youtube_ai_disclosure")
    assert "앨범 커버 아트워크" in yt_card.content
    assert "전체 생성형 AI" in yt_card.content

    xml_str = compile_ddex_ern43_xml(rel_full)
    root = ET.fromstring(xml_str)
    img_el = root.find(".//Image")
    assert img_el is not None
    contains_ai = img_el.find("ContainsAI")
    assert contains_ai is not None
    assert contains_ai.text == "Full"
