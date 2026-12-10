from __future__ import annotations

import csv
import io
import zipfile
import xml.etree.ElementTree as ET

from fastapi.testclient import TestClient

from app.compiler.ddex_ern43 import (
    build_ddex_batch_bundle,
    compile_ddex_ern43_xml,
    compile_ddex_mead11_xml,
)
from app.compiler.royalty_seed import export_royalty_seed_csv_bytes
from app.main import app
from app.schemas.qa import AudioFileQAReport, CoverArtQAReport, LocalMediaQAReport
from app.schemas.release import (
    AlbumMetadata,
    CanonicalRelease,
    EditorialPitchMeta,
    ExtractedField,
    TrackAIDisclosure,
    TrackMetadata,
)


def _ef(val):
    return ExtractedField(value=val, mode="EXPLICIT", confidence=1.0)


def _sample_complex_release() -> tuple[CanonicalRelease, LocalMediaQAReport]:
    rel = CanonicalRelease(
        album=AlbumMetadata(
            title_kr=_ef("밤의 온도"),
            title_en=_ef("Night Temperature"),
            primary_artists=_ef(["하윤"]),
            primary_artists_en=_ef(["Hayoon"]),
            album_type=_ef("싱글"),
            release_date=_ef("2027-03-20"),
            release_time=_ef("18:00"),
            label_name=_ef("미드나잇사운드"),
            genre_primary=_ef("R&B/Soul"),
            upc=_ef("8801234567890"),
            description=_ef("차가운 밤 공기를 담은 싱글 앨범입니다."),
        ),
        editorial_pitch=EditorialPitchMeta(
            primary_mood="Melancholic",
            key_instruments=["Electric Piano", "Synth Bass"],
            language_iso="ko",
            marketing_drivers="Spotify Radar Korea pitch",
        ),
        tracks=[
            TrackMetadata(
                track_no=1,
                is_title_track=True,
                title_kr=_ef("새벽 두 시"),
                title_en=_ef("Two AM"),
                featured_artists=_ef(["지호"]),
                lyricist=_ef(["하윤", "지호"]),
                composer=_ef(["하윤", "박준혁"]),
                arranger=_ef(["박준혁"]),
                producer=_ef(["박준혁"]),
                isrc=_ef("KRA122700001"),
                uci=_ef("UCI-0001"),
                duration=_ef("03:25"),
                explicit="EXPLICIT",
                is_instrumental=False,
                lyrics=_ef("새벽 두 시 거리를 걸어"),
                audio_filename=_ef("01_two_am.wav"),
                rights_shares={"하윤": 60, "박준혁": 40},
                ai_disclosure=TrackAIDisclosure(
                    used_ai=True,
                    composition="HUMAN_AND_AI",
                    lyrics="HUMAN",
                    vocal="HUMAN",
                    arrangement="HUMAN_AND_AI",
                ),
            ),
            TrackMetadata(
                track_no=2,
                is_title_track=False,
                title_kr=_ef("새벽 두 시 (Inst.)"),
                composer=_ef(["하윤", "박준혁"]),
                arranger=_ef(["박준혁"]),
                mixer=_ef(["김믹스"]),
                masterer=_ef(["이마스터"]),
                isrc=_ef("KRA122700002"),
                duration=_ef("03:25"),
                explicit="NOT_EXPLICIT",
                is_instrumental=True,
                audio_filename=_ef("02_two_am_inst.wav"),
                ai_disclosure=TrackAIDisclosure(
                    used_ai=True,
                    composition="AI",
                    lyrics="NA",
                    vocal="NA",
                    arrangement="AI",
                ),
            ),
        ],
    )
    media = LocalMediaQAReport(
        audio_files=[
            AudioFileQAReport(
                filename="01_two_am.wav",
                sample_rate=44100,
                bit_depth=24,
                channels=2,
                format_tag=1,
                duration_sec=205.0,
                sha256="1" * 64,
                byte_size=123456,
            ),
            AudioFileQAReport(
                filename="02_two_am_inst.wav",
                sample_rate=44100,
                bit_depth=24,
                channels=2,
                format_tag=1,
                duration_sec=205.0,
                sha256="2" * 64,
                byte_size=123400,
            ),
        ],
        cover_art=CoverArtQAReport(
            filename="cover.jpg",
            width=3000,
            height=3000,
            file_size_mb=2.4,
            sha256="c" * 64,
            byte_size=240000,
        ),
    )
    return rel, media


def test_ddex_ern43_and_mead11_well_formed_and_referential_integrity() -> None:
    rel, media = _sample_complex_release()
    ern_bytes = compile_ddex_ern43_xml(rel, media_report=media)
    mead_bytes = compile_ddex_mead11_xml(rel)

    ern_root = ET.fromstring(ern_bytes)
    mead_root = ET.fromstring(mead_bytes)

    assert ern_root.tag.endswith("NewReleaseMessage")
    assert mead_root.tag.endswith("MeadMessage")

    # Collect declared PartyReferences, ResourceReferences, and ReleaseReferences
    declared_parties = {
        el.text.strip()
        for el in ern_root.findall(".//PartyList/Party/PartyReference")
        if el.text
    }
    referenced_parties = {
        el.text.strip()
        for el in ern_root.findall(".//ContributorPartyReference")
        if el.text
    }
    assert referenced_parties
    assert referenced_parties <= declared_parties

    declared_resources = {
        el.text.strip()
        for el in ern_root.findall(".//ResourceList/*/ResourceReference")
        if el.text
    }
    referenced_resources = {
        el.text.strip()
        for el in ern_root.findall(".//ReleaseResourceReference")
        if el.text
    }
    assert {"A1", "A2", "A3"} <= declared_resources
    assert referenced_resources <= declared_resources

    declared_releases = {
        el.text.strip()
        for el in ern_root.findall(".//ReleaseList/*/ReleaseReference")
        if el.text
    }
    deal_releases = {
        el.text.strip()
        for el in ern_root.findall(".//DealList/ReleaseDeal/DealReleaseReference")
        if el.text
    }
    assert {"R0", "R1", "R2"} <= declared_releases
    assert deal_releases <= declared_releases

    warnings = [el.text for el in ern_root.findall(".//ParentalWarningType")]
    assert warnings == ["Explicit", "NotExplicit"]

    ai_flags = [el.text for el in ern_root.findall(".//SoundRecording/ContainsAI")]
    assert ai_flags == ["Partly", "All"]

    hashes = {el.text for el in ern_root.findall(".//HashSum/HashSumValue")}
    assert {"1" * 64, "2" * 64, "c" * 64} <= hashes

    lyrics_langs = [el.text for el in mead_root.findall(".//LanguageAndScriptOfLyrics")]
    assert lyrics_langs == ["ko"]


def test_royalty_seed_csv_bom_and_splits() -> None:
    rel, _ = _sample_complex_release()
    csv_bytes = export_royalty_seed_csv_bytes(rel)
    assert csv_bytes.startswith(b"\xef\xbb\xbf")

    rows = list(csv.DictReader(io.StringIO(csv_bytes.decode("utf-8-sig"))))
    # Track 1 has 2 rightsholders (60/40), Track 2 has 1 fallback artist row (100)
    assert len(rows) == 3
    assert rows[0]["UPC"] == "8801234567890"
    assert rows[0]["Payee_Name"] == "하윤"
    assert rows[0]["Share_Percent"] == "60"
    assert rows[0]["AI_Classification"] == "PARTIAL"
    assert rows[1]["Payee_Name"] == "박준혁"
    assert rows[1]["Share_Percent"] == "40"
    assert rows[2]["Payee_Name"] == "하윤"
    assert rows[2]["Share_Percent"] == "100"
    assert rows[2]["AI_Classification"] == "FULL"


def test_phase4_export_endpoints_ddex_zip_and_royalty_seed() -> None:
    rel, media = _sample_complex_release()
    bundle = build_ddex_batch_bundle(rel, media_report=media)
    assert any(k.endswith(".xml") and not k.endswith("_mead.xml") for k in bundle)
    assert any(k.endswith("_mead.xml") for k in bundle)
    assert any(k.endswith("resources/manifest.json") for k in bundle)

    client = TestClient(app)
    payload = {
        "release": rel.model_dump(),
        "target_market": "BOTH",
        "media_report": media.model_dump(),
    }

    ddex_resp = client.post("/api/export/ddex-zip", json=payload)
    assert ddex_resp.status_code == 200
    assert ddex_resp.headers["content-type"] == "application/zip"
    with zipfile.ZipFile(io.BytesIO(ddex_resp.content)) as zf:
        names = set(zf.namelist())
        assert "royalty_seed.csv" in names
        assert "qa_report.json" in names
        assert any(n.endswith("_mead.xml") for n in names)
        assert any(n.endswith("resources/manifest.json") for n in names)

    seed_resp = client.post("/api/export/royalty-seed-csv", json=payload)
    assert seed_resp.status_code == 200
    assert seed_resp.content.startswith(b"\xef\xbb\xbf")
    assert "하윤".encode("utf-8") in seed_resp.content
