"""Offline unit tests for chart reference collector, aggregation, and v2 runtime protection."""

from __future__ import annotations

import io
import json
import math
import sys
import urllib.error
from datetime import date
from email.message import Message
from pathlib import Path
from unittest.mock import patch

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"
AI_DIR = REPO_ROOT / "ai_backend"
for p in (str(SCRIPTS_DIR), str(AI_DIR)):
    if p not in sys.path:
        sys.path.insert(0, p)

import sync_chart_references as scr  # noqa: E402


def test_build_canonical_key_collapses_variants() -> None:
    k1 = scr.build_canonical_key("NewJeans", "Super Shy")
    k2 = scr.build_canonical_key("newjeans", "Super Shy (Remastered 2025)")
    k3 = scr.build_canonical_key("NewJeans", "Super Shy (feat. Someone) [Live]")
    assert k1 == k2 == k3 == "newjeans::supershy"


def test_is_recent_valid_track_filters_throwbacks_and_carols() -> None:
    today = date(2026, 12, 28)

    ok_old, reason_old = scr.is_recent_valid_track(
        "2013-10-17", "Love Options", "베스티", now_date=today, max_age_months=24
    )
    assert ok_old is False
    assert "older_than" in reason_old

    ok_xmas, reason_xmas = scr.is_recent_valid_track(
        "2026-11-15", "White Christmas Carol", "Artist", now_date=today, max_age_months=24
    )
    assert ok_xmas is False
    assert reason_xmas == "seasonal_or_non_music"

    ok_new, reason_new = scr.is_recent_valid_track(
        "2026-10-26", "체포하겠어", "아일릿", now_date=today, max_age_months=24
    )
    assert ok_new is True
    assert reason_new == "ok"


def test_fetch_json_with_backoff_recovers_from_429() -> None:
    calls = {"n": 0}
    sleeps: list[float] = []

    class _FakeResp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self) -> bytes:
            return json.dumps({"ok": True}).encode("utf-8")

    def fake_opener(req, timeout=25.0):  # noqa: ARG001
        calls["n"] += 1
        if calls["n"] == 1:
            hdrs = Message()
            hdrs["Retry-After"] = "12"
            raise urllib.error.HTTPError(
                req.full_url, 429, "Too Many Requests", hdrs, io.BytesIO(b"")
            )
        return _FakeResp()

    out = scr.fetch_json_with_backoff(
        "https://example.com/test.json",
        backoff_schedule=(5.0, 10.0),
        sleep_fn=sleeps.append,
        opener=fake_opener,
    )
    assert out == {"ok": True}
    assert calls["n"] == 2
    assert sleeps == [12.0]


def test_aggregate_enforces_min_samples_ema_loudness_guard_and_unit_centroid() -> None:
    today = date(2026, 12, 28)
    existing = {
        "chart_dna_targets": {
            "k-pop": {"bpm": 120.0, "loudness": -6.8, "energy": 0.75, "danceability": 0.70, "valence": 0.60},
            "jazz": {"bpm": 105.0, "loudness": -13.0, "energy": 0.40, "danceability": 0.56, "valence": 0.55},
        },
        "charts": {"KR": {"count": 1, "tracks": [{"title": "Demo"}]}},
    }

    rows = []
    # 16 recent k-pop rows with intentionally extreme preview_lufs (-4.0) to verify loudness guard
    for i in range(16):
        vec = [1.0 if j == (i % 4) else 0.0 for j in range(512)]
        rows.append(
            {
                "apple_track_id": f"kp-{i}",
                "canonical_key": f"a::t{i}",
                "genre": "k-pop",
                "release_date": "2026-08-01",
                "last_seen_at": "2026-12-20T00:00:00+00:00",
                "is_active": True,
                "bpm": 130.0,
                "energy": 0.85,
                "danceability": 0.80,
                "valence": 0.50,
                "vocal_to_mud_db": 2.4,
                "preview_lufs": -4.0,
                "tonal_balance_pink": {
                    "sub_20_80_db": -1.5,
                    "low_mid_250_500_db": 0.8,
                    "hi_mid_2000_6000_db": 1.2,
                    "air_6000_14000_db": -0.4,
                },
                "clap_embedding": vec,
            }
        )
    # Only 3 jazz rows (< 15) -> must fall back safely
    for i in range(3):
        rows.append(
            {
                "apple_track_id": f"jz-{i}",
                "canonical_key": f"j::t{i}",
                "genre": "jazz",
                "release_date": "2026-09-01",
                "last_seen_at": "2026-12-20T00:00:00+00:00",
                "is_active": True,
                "bpm": 160.0,
            }
        )

    snap = scr.aggregate_genre_references(rows, existing, now_date=today, min_samples=15, ema_prev_weight=0.70)
    assert snap["reference_version"] == 2
    assert snap["charts"] == existing["charts"]

    kp_dna = snap["chart_dna_targets"]["k-pop"]
    # 0.70 * 120 + 0.30 * 130 = 123.0
    assert abs(kp_dna["bpm"] - 123.0) < 1e-6
    # CRITICAL: loudness must NEVER be overwritten by preview_lufs (-4.0)
    assert kp_dna["loudness"] == -6.8

    kp_ref = snap["genre_references"]["k-pop"]
    assert kp_ref["sample_count"] == 16
    assert kp_ref["fallback_used"] is False
    centroid = kp_ref["clap_centroid"]
    assert isinstance(centroid, list) and len(centroid) == 512
    assert abs(math.sqrt(sum(x * x for x in centroid)) - 1.0) < 1e-3

    # Jazz stays untouched at baseline
    assert snap["genre_references"]["jazz"]["fallback_used"] is True
    assert snap["chart_dna_targets"]["jazz"]["bpm"] == 105.0


def test_runtime_v2_snapshot_skips_legacy_overwrite() -> None:
    import types  # noqa: PLC0415
    from unittest.mock import MagicMock  # noqa: PLC0415
    import runtime  # noqa: PLC0415

    fake_legacy = types.ModuleType("update_monthly_chart_db")
    mock_build = MagicMock()
    fake_legacy.build_monthly_chart_benchmark = mock_build  # type: ignore[attr-defined]

    fake_cover = types.ModuleType("build_cover_trends")
    fake_cover.refresh_cover_trends_delta = MagicMock(return_value=0)  # type: ignore[attr-defined]

    orig = dict(runtime.MONTHLY_CHART_DB)
    try:
        runtime.MONTHLY_CHART_DB = {"reference_version": 2, "updated_at": "2026-12-01"}
        with patch.dict(
            sys.modules,
            {"update_monthly_chart_db": fake_legacy, "build_cover_trends": fake_cover},
        ):
            runtime._background_chart_refresh_worker("2026-12")
            mock_build.assert_not_called()
    finally:
        runtime.MONTHLY_CHART_DB = orig


def test_compute_v2_trend_adjustment_bounds_and_context() -> None:
    from scoring_engine import compute_v2_trend_adjustment  # noqa: PLC0415

    centroid = np.zeros(512, dtype=float)
    centroid[0] = 1.0
    embed_match = centroid.tolist()

    default_dna = {
        "k-pop": {"bpm": 122.0, "loudness": -6.8, "energy": 0.78, "danceability": 0.74, "valence": 0.62},
        "pop": {"bpm": 118.0, "loudness": -7.2, "energy": 0.74, "danceability": 0.72, "valence": 0.58},
    }
    monthly_db = {
        "updated_at": "2026-12-28",
        "chart_dna_targets": default_dna,
        "genre_references": {
            "k-pop": {
                "sample_count": 32,
                "fallback_used": False,
                "window_months": 24,
                "bpm_median": 124.0,
                "relative_tonal_medians": {"low_mid_250_500_db": 0.5},
                "vocal_to_mud_median_db": 2.1,
                "clap_centroid": centroid.tolist(),
            }
        },
    }
    bonus, ctx = compute_v2_trend_adjustment(
        monthly_db, "k-pop", -6.8, 0.78, 0.74, default_dna, embed_match
    )
    assert -2.5 <= bonus <= 3.5
    assert bonus > 0.0
    assert ctx is not None
    assert ctx["sample_count"] == 32
    assert ctx["clap_similarity"] == 1.0

    bonus_no_emb, ctx_no_emb = compute_v2_trend_adjustment(
        monthly_db, "k-pop", -20.0, 0.10, 0.10, default_dna, None
    )
    assert -2.5 <= bonus_no_emb <= 3.5
    assert ctx_no_emb is not None
    assert ctx_no_emb["clap_similarity"] is None


def test_main_predict_hit_has_no_missing_chart_target_binding() -> None:
    """AST guard preventing NameError regressions on chart_target inside predict_hit."""
    import ast  # noqa: PLC0415

    source = (AI_DIR / "main.py").read_text(encoding="utf-8")
    tree = ast.parse(source)

    predict_fn = None
    for node in tree.body:
        if isinstance(node, (ast.AsyncFunctionDef, ast.FunctionDef)) and node.name == "predict_hit":
            predict_fn = node
            break
    assert predict_fn is not None, "predict_hit function not found in ai_backend/main.py"

    stored_line: int | None = None
    loaded_lines: list[int] = []
    for node in ast.walk(predict_fn):
        if isinstance(node, ast.Name) and node.id == "chart_target":
            if isinstance(node.ctx, ast.Store):
                stored_line = node.lineno if stored_line is None else min(stored_line, node.lineno)
            elif isinstance(node.ctx, ast.Load):
                loaded_lines.append(node.lineno)

    assert stored_line is not None, "chart_target must be assigned inside predict_hit"
    assert loaded_lines, "chart_target should be passed to Sound Doctor / QA context"
    assert all(line > stored_line for line in loaded_lines), (
        f"chart_target used before assignment: stored={stored_line}, loaded={loaded_lines}"
    )


def test_deep_coach_prompt_and_doctor_with_latest_chart_reference() -> None:
    """Ensure latest_chart_reference passes cleanly into Deep Coach & Sound Doctor without errors."""
    import deep_coach  # noqa: PLC0415
    from deep_coach_verifier import build_deep_coach_anchor  # noqa: PLC0415
    from sound_doctor import generate_sound_doctor  # noqa: PLC0415

    metering = {
        "source_is_lossy": False,
        "loudness_standard": {"integrated_lufs": -9.4, "lra_lu": 6.2},
        "true_peak": {"true_peak_dbtp": -0.9},
        "stereo_phase": {"correlation": 0.72, "low_120hz_side_pct": 9.0, "low_120hz_phase_corr": 0.88},
        "mix_separation_proxy": {"vocal_to_mud_db": -1.2, "center_vocal_focus_db": 1.1},
        "tonal_balance_pink": {
            "sub_20_80_db": -1.0,
            "low_mid_250_500_db": 1.2,
            "hi_mid_2000_6000_db": 0.4,
            "air_6000_16000_db": -0.5,
        },
        "latest_chart_reference": {
            "updated_at": "2026-12-28",
            "genre": "k-pop",
            "sample_count": 30,
            "window_months": 24,
            "bpm_median": 124.0,
            "relative_tonal_medians": {"low_mid_250_500_db": 0.4},
            "vocal_to_mud_median_db": 1.8,
            "clap_similarity": 0.71,
        },
    }
    context_info = {
        "file_name": "demo_track.wav",
        "detected_genre": "k-pop",
        "is_instrumental": False,
        "bpm": 120,
        "key_name": "C Minor",
        "spectral_profile": {
            "sub_pct": 18.0,
            "low_mud_pct": 22.0,
            "mid_body_pct": 28.0,
            "presence_pct": 20.0,
            "air_pct": 12.0,
            "stereo_width_pct": 34.0,
            "crest_factor_db": 9.8,
        },
    }
    v2_target = {"bpm": 124.0, "loudness": -6.8, "energy": 0.78, "danceability": 0.74}
    features = {
        "danceability": 0.72,
        "energy": 0.74,
        "loudness": -9.4,
        "tempo": 120.0,
        "speechiness": 0.08,
        "acousticness": 0.12,
        "valence": 0.55,
        "key_name": "C Minor",
        "spectral_profile": context_info["spectral_profile"],
    }
    doctor_items = generate_sound_doctor(
        features=features,
        timeline=[],
        genre="k-pop",
        chart_target=v2_target,
        clap_diag=None,
        top_ref=None,
        final_score=70.0,
        studio_metering=metering,
    )
    assert isinstance(doctor_items, list) and len(doctor_items) >= 1

    anchor = build_deep_coach_anchor(
        metering=metering,
        context_info=context_info,
        sound_doctor_items=doctor_items,
        final_score=70.0,
        lang="ko",
    )
    assert anchor["coaching_mode"] in ("fix", "polish", "keep_and_shine")

    prompt = deep_coach._build_coaching_prompt(
        metering=metering,
        context_info=context_info,
        daw_id="logic",
        lang="ko",
        highlight_offset=42.0,
        clip_dur=30.0,
        anchor=anchor,
    )
    assert "latest_chart_reference" in prompt
    assert "NEVER quote `latest_chart_reference` numbers as this track's own measured values" in prompt


def test_supabase_client_supports_sb_secret_and_legacy_jwt() -> None:
    new_client = scr.SupabaseLedgerClient("https://example.supabase.co", "sb_secret_test123")
    assert new_client.headers["apikey"] == "sb_secret_test123"
    assert "Authorization" not in new_client.headers

    legacy_jwt = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.signature"
    legacy_client = scr.SupabaseLedgerClient("https://example.supabase.co", legacy_jwt)
    assert legacy_client.headers["apikey"] == legacy_jwt
    assert legacy_client.headers["Authorization"] == f"Bearer {legacy_jwt}"


def test_parse_classic_itunes_rss_entries_extracts_preview_url() -> None:
    today = date(2026, 12, 28)
    raw = {
        "feed": {
            "entry": [
                {
                    "id": {"attributes": {"im:id": "10001"}},
                    "im:name": {"label": "Fresh Track"},
                    "im:artist": {"label": "Test Artist"},
                    "im:releaseDate": {"label": "2026-08-07T05:00:00-07:00"},
                    "category": {"attributes": {"label": "Jazz", "term": "Jazz"}},
                    "link": [
                        {"attributes": {"rel": "alternate", "href": "https://music.apple.com/track"}},
                        {
                            "attributes": {
                                "rel": "enclosure",
                                "type": "audio/x-m4a",
                                "href": "https://audio-ssl.itunes.apple.com/preview.m4a",
                            }
                        },
                    ],
                },
                {
                    "id": {"attributes": {"im:id": "10002"}},
                    "im:name": {"label": "Old Classic"},
                    "im:artist": {"label": "Vintage"},
                    "im:releaseDate": {"label": "2010-01-01T00:00:00-07:00"},
                    "category": {"attributes": {"label": "Jazz"}},
                },
                {
                    "id": {"attributes": {"im:id": "10003"}},
                    "im:name": {"label": "Christmas Carol Swing"},
                    "im:artist": {"label": "Santa Band"},
                    "im:releaseDate": {"label": "2026-11-01T00:00:00-07:00"},
                    "category": {"attributes": {"label": "Jazz"}},
                },
            ]
        }
    }
    items = scr.parse_classic_itunes_rss_entries(
        raw, market="us", feed_genre="jazz", now_date=today, max_age_months=24
    )
    assert len(items) == 1
    assert items[0]["apple_track_id"] == "10001"
    assert items[0]["genre"] == "jazz"
    assert items[0]["release_date"] == "2026-08-07"
    assert items[0]["peak_rank"] == 1
    assert items[0]["preview_url"] == "https://audio-ssl.itunes.apple.com/preview.m4a"


def test_strategy_b_weights_and_rough_diamond_gate_no_floor_inflation() -> None:
    from scoring_engine import _combine_dual_scores_with_gate  # noqa: PLC0415

    # Clean commercial track (30:70 favors real 48kHz sound quality over Spotify tabular ML)
    g_clean, _ = _combine_dual_scores_with_gate(74.0, 72.0, 88.0, 1.5, 0.30, 0.70)
    assert abs(g_clean - 85.3) < 1e-6

    # Catchy tempo rough demo must NOT be artificially inflated to 65.0 by the gate
    g_rough, gl_rough = _combine_dual_scores_with_gate(78.0, 76.0, 40.0, 0.0, 0.30, 0.70)
    assert abs(g_rough - 51.4) < 1e-6
    assert abs(gl_rough - 50.8) < 1e-6

    # High-composition medium-sound track is still capped at <= 74.5 when EngB < 70
    g_capped, _ = _combine_dual_scores_with_gate(84.0, 82.0, 68.0, 2.0, 0.30, 0.70)
    assert g_capped <= 74.5



