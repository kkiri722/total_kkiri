from __future__ import annotations

import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT_DIR / "backend"))

from app.qa.precision_gate import (
    apply_precision_gate,
    evaluate_field_trust,
    resolve_column_trust_tier,
    run_field_sanity_checks,
)
from app.schemas.qa import AudioFileQAReport, LocalMediaQAReport
from app.schemas.release import CanonicalRelease, ExtractedField, TrackMetadata


def test_sanity_checks_block_green_auto():
    long_credit = "이 곡은 아주 긴 앨범 소개 문장이 잘못 들어가 버린 크레딧 칸입니다 " * 3
    ef_long = ExtractedField[list[str]](
        value=[long_credit], mode="EXPLICIT", confidence=1.0
    )
    tier, warns = evaluate_field_trust(ef_long, "composer", {})
    assert tier == "yellow_check"
    assert "credit_too_long_maybe_intro_or_lyrics" in warns

    ef_colon_lyrics = ExtractedField[str](
        value="작사: 홍길동\n작곡: 홍길동\n편곡: 김철수\n믹스: 박영희\n마스터: 이민수",
        mode="EXPLICIT",
        confidence=0.99,
    )
    tier_lyr, warns_lyr = evaluate_field_trust(ef_colon_lyrics, "lyrics", {})
    assert tier_lyr == "yellow_check"
    assert "looks_like_credits_not_lyrics" in warns_lyr

    ef_bad_isrc = ExtractedField[str](value="INVALID123", mode="EXPLICIT", confidence=0.99)
    tier_isrc, warns_isrc = evaluate_field_trust(ef_bad_isrc, "isrc", {})
    assert tier_isrc == "yellow_check"
    assert "invalid_isrc_format" in warns_isrc


def test_evaluate_field_trust_tiers():
    green_ef = ExtractedField[str](value="밤산책", mode="EXPLICIT", confidence=0.95)
    assert evaluate_field_trust(green_ef, "title_kr", {}) == ("green_auto", [])

    inferred_ef = ExtractedField[str](value="인디", mode="INFERRED", confidence=0.78)
    tier_y, _ = evaluate_field_trust(inferred_ef, "genre_primary", {})
    assert tier_y == "yellow_check"

    missing_ef = ExtractedField[str](value=None, mode="MISSING", confidence=0.0)
    tier_r, _ = evaluate_field_trust(missing_ef, "upc", {})
    assert tier_r == "red_manual"


def test_apply_precision_gate_track_count_mismatch():
    rel = CanonicalRelease(
        tracks=[
            TrackMetadata(
                track_no=1,
                title_kr=ExtractedField[str](value="트랙1", mode="EXPLICIT", confidence=0.99),
            ),
            TrackMetadata(
                track_no=2,
                title_kr=ExtractedField[str](value="트랙2", mode="EXPLICIT", confidence=0.99),
            ),
        ]
    )
    media = LocalMediaQAReport(
        audio_files=[
            AudioFileQAReport(
                filename="01_트랙1.wav",
                sample_rate=44100,
                bit_depth=24,
                channels=2,
                format_tag=1,
                duration_sec=180.0,
            )
        ]
    )
    apply_precision_gate(rel, media)
    assert rel.tracks[0].title_kr.trust_tier == "yellow_check"
    assert any("track_count_mismatch" in w for w in rel.tracks[0].title_kr.trust_warnings)


def test_column_trust_tiers():
    assert resolve_column_trust_tier("FINGERPRINT", 0.8) == "green_auto"
    assert resolve_column_trust_tier("USER_OVERRIDE", 0.5) == "green_auto"
    assert resolve_column_trust_tier("SYNONYM", 1.0) == "green_auto"
    assert resolve_column_trust_tier("SYNONYM", 0.72) == "yellow_check"
    assert resolve_column_trust_tier("UNMAPPED", 0.0) == "red_manual"
    assert run_field_sanity_checks("isrc", "KRABC2600001", {}) == []


def test_dropdown_grounding_handles_explicit_focus_and_genres():
    from app.compiler.layout_mapper import ground_dropdown_value

    assert ground_dropdown_value("NOT_EXPLICIT", ["Y", "N"]) == ("N", True)
    assert ground_dropdown_value("EXPLICIT", ["Clean", "Explicit"]) == ("Explicit", True)
    assert ground_dropdown_value("Title", ["Y1", "Y2", "N"]) == ("Y1", True)
    assert ground_dropdown_value("랩/힙합", ["Ballad", "Hip Hop / Rap", "Indie"]) == ("Hip Hop / Rap", True)
    assert ground_dropdown_value("싱글", ["Single", "EP", "Album"]) == ("Single", True)
