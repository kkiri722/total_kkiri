"""Unit tests for genre-adaptive hook scoring and fair demo Title Picker scoring."""

from __future__ import annotations

from scoring_engine import (
    _combine_dual_scores_with_gate,
    compute_fair_title_scores,
    compute_genre_adaptive_hook_score,
)


def test_genre_adaptive_hook_score_is_fair_to_rnb_ballad() -> None:
    timeline = [
        {"name": "Intro", "energy": 32},
        {"name": "Verse", "energy": 44},
        {"name": "Chorus", "energy": 68},  # +24%p lift
        {"name": "Outro", "energy": 42},
    ]
    rnb_target = {"energy": 0.52, "danceability": 0.62, "loudness": -9.5}
    score, lift = compute_genre_adaptive_hook_score(
        timeline_sections=timeline,
        viral_start_sec=42.0,
        danceability=0.60,
        energy=0.50,
        presence_pct=27.0,
        crest_factor_db=11.0,
        chart_target=rnb_target,
    )
    assert lift == 24
    assert score >= 78, f"Expected R&B/ballad hook score >= 78, got {score}"


def test_fair_title_scores_lift_rough_demo_without_breaking_single_gate() -> None:
    # Unmastered rough demo with top songwriting & hook
    demo_g, demo_gl, demo_lift = compute_fair_title_scores(
        engine_a_genre=84.0,
        engine_a_global=80.0,
        engine_b=61.0,
        trend_bonus=1.2,
        hook_viral_score=88.0,
        clap_similarity=0.62,
        hard_clip_ratio=0.0,
    )
    # Mediocre mastered B-side
    bside_g, _, bside_lift = compute_fair_title_scores(
        engine_a_genre=63.0,
        engine_a_global=62.0,
        engine_b=79.0,
        trend_bonus=0.2,
        hook_viral_score=68.0,
        clap_similarity=0.45,
        hard_clip_ratio=0.0,
    )

    assert demo_lift is True
    assert bside_lift is False
    assert demo_g > 76.0, f"Rough demo should not be capped at 74.5: {demo_g}"
    assert demo_gl > 74.5
    assert demo_g > bside_g, f"Expected rough demo ({demo_g}) > mediocre B-side ({bside_g})"

    # Heavily clipped audio must NOT receive demo fair-play cushion
    clipped_g, _, clipped_lift = compute_fair_title_scores(
        engine_a_genre=84.0,
        engine_a_global=80.0,
        engine_b=61.0,
        trend_bonus=1.2,
        hook_viral_score=88.0,
        clap_similarity=0.62,
        hard_clip_ratio=0.03,
    )
    assert clipped_lift is False
    assert clipped_g < demo_g

    # Single-track RELEASE SCORE Rough Diamond gate remains intact
    single_g, _ = _combine_dual_scores_with_gate(84.0, 80.0, 61.0, 1.2, 0.30, 0.70)
    assert single_g <= 74.5
