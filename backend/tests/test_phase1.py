from __future__ import annotations

from fastapi.testclient import TestClient

from app.compiler.presets import list_presets
from app.compiler.web_portal_cards import build_web_portal_copy_cards
from app.main import app
from app.schemas.qa import AudioFileQAReport, CoverArtQAReport
from app.schemas.release import (
    AlbumMetadata,
    CanonicalRelease,
    EditorialPitchMeta,
    ExtractedField,
    TrackAIDisclosure,
    TrackMetadata,
    derive_participants,
)


def _ef(val):
    return ExtractedField(value=val, mode="EXPLICIT", confidence=1.0)


def test_derive_participants_includes_engineers_and_ddex_roles() -> None:
    rel = CanonicalRelease(
        album=AlbumMetadata(
            title_kr=_ef("Midnight Test"),
            primary_artists=_ef(["Luna"]),
        ),
        tracks=[
            TrackMetadata(
                track_no=1,
                title_kr=_ef("Track One"),
                with_artists=_ef(["Sora"]),
                remixer=_ef(["DJ Kai"]),
                producer=_ef(["Park PD"]),
                mixer=_ef(["Kim Mix"]),
                masterer=_ef(["Lee Master"]),
            )
        ],
    )
    participants = derive_participants(rel)
    by_name = {p.name: p for p in participants}

    assert by_name["Luna"].party_id == "P001"
    assert "MainArtist" in by_name["Luna"].ddex_roles
    assert "AssociatedPerformer" in by_name["Sora"].ddex_roles
    assert "Remixer" in by_name["DJ Kai"].ddex_roles
    assert "MusicProducer" in by_name["Park PD"].ddex_roles
    assert "MixingEngineer" in by_name["Kim Mix"].ddex_roles
    assert "MasteringEngineer" in by_name["Lee Master"].ddex_roles


def test_qa_hash_fields_and_editorial_pitch_backward_compatible() -> None:
    aud = AudioFileQAReport(
        filename="01_test.wav",
        sample_rate=44100,
        bit_depth=16,
        channels=2,
        format_tag=1,
        duration_sec=180.0,
        sha256="a" * 64,
        byte_size=1024,
    )
    cov = CoverArtQAReport(
        filename="cover.jpg",
        width=3000,
        height=3000,
        file_size_mb=2.1,
        sha256="b" * 64,
        byte_size=2048,
    )
    assert aud.sha256 == "a" * 64
    assert cov.byte_size == 2048

    # Legacy JSON without editorial_pitch still deserializes cleanly
    rel = CanonicalRelease.model_validate({"raw_memo": "legacy payload"})
    assert isinstance(rel.editorial_pitch, EditorialPitchMeta)
    assert rel.editorial_pitch.language_iso == "ko"


def test_web_portal_cards_include_pitching_rights_and_mims() -> None:
    rel = CanonicalRelease(
        album=AlbumMetadata(
            title_kr=_ef("새벽산책"),
            title_en=_ef("Dawn Walk"),
            primary_artists=_ef(["민수"]),
            primary_artists_en=_ef(["Minsu"]),
            release_date=_ef("2027-02-14"),
            label_name=_ef("달빛레코드"),
            genre_primary=_ef("인디음악"),
            description=_ef("차가운 새벽 공기 속 감정을 담은 싱글입니다."),
        ),
        tracks=[
            TrackMetadata(
                track_no=1,
                is_title_track=True,
                title_kr=_ef("새벽산책"),
                lyricist=_ef(["민수"]),
                composer=_ef(["민수"]),
                arranger=_ef(["한결"]),
                duration=_ef("03:20"),
                rights_shares={"민수": 50, "한결": 50},
            ),
            TrackMetadata(
                track_no=2,
                title_kr=_ef("네온 AI"),
                is_instrumental=False,
                ai_disclosure=TrackAIDisclosure(
                    used_ai=True,
                    composition="AI",
                    lyrics="AI",
                    vocal="AI",
                    arrangement="AI",
                ),
            ),
        ],
    )
    res = build_web_portal_copy_cards(rel)
    by_id = {c.id: c for c in res.cards}

    assert "spotify_editorial_pitch" in by_id
    assert by_id["spotify_editorial_pitch"].category == "pitching"
    assert by_id["spotify_editorial_pitch"].recommended_max_chars == 500
    assert "Release Radar" in by_id["spotify_editorial_pitch"].content

    assert "komca_fkmp_kit" in by_id
    assert by_id["komca_fkmp_kit"].category == "rights"
    assert "전체 AI 생성곡" in by_id["komca_fkmp_kit"].content
    assert "민수(50%)" in by_id["komca_fkmp_kit"].content

    assert "riak_mims_summary" in by_id
    assert by_id["riak_mims_summary"].category == "codes"
    assert "신규 발급 필요" in by_id["riak_mims_summary"].content

    client = TestClient(app)
    resp = client.post(
        "/api/web-portal-cards",
        json={"release": rel.model_dump(), "target_market": "BOTH"},
    )
    assert resp.status_code == 200
    api_ids = {c["id"] for c in resp.json()["cards"]}
    assert {"spotify_editorial_pitch", "komca_fkmp_kit", "riak_mims_summary"} <= api_ids


def test_list_presets_includes_category() -> None:
    presets = list_presets()
    assert len(presets) >= 1
    by_id = {p["id"]: p for p in presets}
    assert by_id["mipi_bulk"]["category"] == "erp"
    assert by_id["standard"]["category"] == "distributor"
