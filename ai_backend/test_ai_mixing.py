"""Verification suite for KKIRI AI Mixing (mix_recipe, mix_dsp_engine, handoff, & endpoints)."""

from __future__ import annotations

import os
import sys
import wave
import tempfile

import numpy as np
from fastapi.testclient import TestClient

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

from mix_dsp_engine import process_mix_48k  # noqa: E402
from mix_recipe import build_mix_recipe, quick_analyze_for_mixing  # noqa: E402
import mastering_engine  # noqa: E402
import pro_dsp  # noqa: E402


def _make_synthetic_muddy_vocal_track(sr: int = 48000, sec: float = 12.0) -> np.ndarray:
    """Create a 48kHz stereo track with strong 245Hz mud, buried center vocal, 6.8kHz sib, and wide 90Hz low-end."""
    t = np.linspace(0.0, sec, int(sr * sec), endpoint=False)
    # Kick/sub + wide 90Hz mud + 245Hz mud
    mud_mid = 0.14 * np.sin(2.0 * np.pi * 245.0 * t)
    bass_l = 0.11 * np.sin(2.0 * np.pi * 92.0 * t)
    bass_r = 0.08 * np.sin(2.0 * np.pi * 92.0 * t + 1.1)
    # Center vocal (~1.8k-2.6k) + sibilance burst
    voc = (0.045 * np.sin(2.0 * np.pi * 1950.0 * t) + 0.035 * np.sin(2.0 * np.pi * 2450.0 * t)) * (
        0.5 + 0.5 * np.sin(2.0 * np.pi * 1.2 * t)
    )
    sib = 0.055 * np.sin(2.0 * np.pi * 6800.0 * t) * np.maximum(0.0, np.sin(2.0 * np.pi * 2.5 * t)) ** 6
    # Wide side synth overlapping 2.4k vocal pocket
    side_synth = 0.09 * np.sin(2.0 * np.pi * 2450.0 * t + 0.4) + 0.05 * np.sin(2.0 * np.pi * 440.0 * t)
    l = bass_l + mud_mid + voc + sib + side_synth
    r = bass_r + mud_mid + voc + sib - side_synth
    return np.vstack([l, r]).astype(np.float32) * 0.45


def test_five_archetype_recipes_respect_guardrails():
    # Case 1: Muddy vocal + 3250Hz harsh peak (should shift vp_hz away from 3250Hz)
    c1 = build_mix_recipe(
        {
            "detected_genre": "k-pop",
            "is_instrumental": False,
            "studio_metering": {
                "source_is_lossy": False,
                "loudness_standard": {"integrated_lufs": -11.8},
                "true_peak": {"true_peak_dbtp": -1.2},
                "stereo_phase": {"phase_correlation": 0.72, "low_120hz_side_pct": 18.5, "low_120hz_phase_corr": 0.70},
                "mix_separation_proxy": {"vocal_to_mud_db": -1.4, "center_vocal_focus_db": 1.1, "transient_punch_db": 9.8},
                "spectral_bands_ms": {"mud_peak_hz": 245, "mud_vs_body_db": 2.3, "sibilance_peak_hz": 6800, "sibilance_vs_vocal_db": -1.5, "sibilance_4500_8000_pct": 11.2},
                "tonal_corridor": {"bands": {"mud": {"delta_db": 2.6}, "presence": {"delta_db": -2.1}, "air": {"delta_db": -1.4}}},
            },
            "extracted_features": {"tempo": 124.0, "spectral_profile": {"harsh_peak_hz": 3250, "crest_factor_db": 10.4, "stereo_width_pct": 34}},
            "clap_diag": {"top_defect": "mud_low", "top_defect_pct": 24.5, "second_defect": "vocal_buried", "second_defect_pct": 19.8, "clean_master_pct": 12.0},
        },
        intensity="standard",
        file_name="demo.wav",
    )
    assert c1["vp_hz"] <= 2450
    assert -3.0 <= c1["mud_max_cut_db"] <= -0.5
    assert 0.0 < c1["vp_mid_boost_db"] <= 2.2
    assert -2.2 <= c1["vp_side_duck_max_db"] < 0.0
    assert 80.0 <= c1["side_hpf_hz"] <= 120.0

    # Case 2: Lossy MP3 -> must block 12kHz+ air shelf and enable 9.2kHz silk + 18kHz LPF
    c2 = build_mix_recipe(
        {
            "detected_genre": "pop",
            "studio_metering": {
                "source_is_lossy": True,
                "tonal_corridor": {"bands": {"air_6000_14000": {"delta_db": -2.5}}},
            },
            "clap_diag": {"top_defect": "harsh_high", "top_defect_pct": 22.0, "clean_master_pct": 14.0},
        },
        file_name="demo.mp3",
    )
    assert c2["source_is_lossy"] is True
    assert c2["air_gain_db"] == 0.0
    assert 0.0 <= c2["silk_gain_db"] <= 1.0
    assert c2["lossy_lpf_hz"] == 18000.0

    # Case 3: Instrumental -> vocal pocket completely disabled
    c3 = build_mix_recipe(
        {
            "is_instrumental": True,
            "studio_metering": {"mix_separation_proxy": {"transient_punch_db": 9.2}},
            "clap_diag": {"top_defect": "weak_transient", "top_defect_pct": 28.0, "clean_master_pct": 15.0},
        },
        file_name="beat.wav",
    )
    assert c3["vp_mid_boost_db"] == 0.0
    assert c3["vp_side_duck_max_db"] == 0.0
    assert c3["tr_attack_db"] > 0.5

    # Case 4: Over-compressed hot track -> symmetric A/B trim to -9.5 LUFS
    c4 = build_mix_recipe(
        {
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -7.4},
                "true_peak": {"true_peak_dbtp": 0.3},
            },
            "extracted_features": {"spectral_profile": {"crest_factor_db": 7.6}},
            "clap_diag": {"top_defect": "over_compressed", "top_defect_pct": 30.0, "clean_master_pct": 18.0},
        },
        file_name="hot.wav",
    )
    assert c4["target_lufs"] == -9.5
    assert abs(c4["ab_ref_trim_db"] - (-2.1)) <= 0.05
    assert c4["tr_sustain_db"] < 0.0

    # Case 5: Clean studio master -> Do-No-Harm gamma_clean and Side HPF bypass
    c5 = build_mix_recipe(
        {
            "studio_metering": {
                "stereo_phase": {"low_120hz_side_pct": 4.0, "low_120hz_phase_corr": 0.90},
            },
            "clap_diag": {"top_defect": "mud_low", "top_defect_pct": 6.0, "clean_master_pct": 78.0},
        },
        file_name="clean.wav",
    )
    assert c5["gamma_clean"] == 0.25
    assert c5["side_hpf_hz"] == 0.0
    assert abs(c5["mud_max_cut_db"]) <= 0.4

    # Case 6: Sparse warm acoustic / lo-fi narrow track -> restrained mud/silk + narrow_width_db + intensity scaling
    c6_narrow = build_mix_recipe(
        {
            "detected_genre": "acoustic",
            "studio_metering": {
                "source_is_lossy": True,
                "stereo_phase": {"phase_correlation": 0.96, "low_120hz_side_pct": 1.0, "low_120hz_phase_corr": 0.96},
                "mix_separation_proxy": {"vocal_to_mud_db": -6.2, "center_vocal_focus_db": 16.5},
                "spectral_bands_ms": {"mud_vs_body_db": 4.9},
                "tonal_corridor": {"bands": {"hi_mid_2000_6000": {"delta_db": -3.0}, "air_6000_14000": {"delta_db": -2.2}}},
            },
            "extracted_features": {"spectral_profile": {"crest_factor_db": 13.0, "stereo_width_pct": 14}},
        },
        intensity="standard",
        file_name="lofi_acoustic.mp3",
    )
    assert c6_narrow["sparse_warm_factor"] >= 0.7
    assert c6_narrow["vp_hz"] <= 2600
    assert abs(c6_narrow["mud_max_cut_db"]) <= 1.85
    assert c6_narrow["silk_gain_db"] <= 0.45
    assert c6_narrow["narrow_width_db"] > 0.3

    # Heavy mud track intensity separation (gentle < standard < strong)
    heavy_mud_payload = {
        "detected_genre": "pop",
        "studio_metering": {
            "mix_separation_proxy": {"vocal_to_mud_db": -14.0, "center_vocal_focus_db": 14.0},
            "spectral_bands_ms": {"mud_vs_body_db": 5.5},
            "tonal_corridor": {"bands": {"hi_mid_2000_6000": {"delta_db": -7.0}, "low_mid_250_500": {"delta_db": 1.8}}},
        },
        "extracted_features": {"spectral_profile": {"crest_factor_db": 10.5, "stereo_width_pct": 34}},
    }
    rg = build_mix_recipe(heavy_mud_payload, intensity="gentle", file_name="heavy.wav")
    rs = build_mix_recipe(heavy_mud_payload, intensity="standard", file_name="heavy.wav")
    rx = build_mix_recipe(heavy_mud_payload, intensity="strong", file_name="heavy.wav")
    assert abs(rg["mud_max_cut_db"]) < abs(rs["mud_max_cut_db"]) < abs(rx["mud_max_cut_db"])
    assert rg["vp_mid_boost_db"] < rs["vp_mid_boost_db"] < rx["vp_mid_boost_db"]


def test_closed_loop_dsp_gates_and_mastering_handoff():
    y = _make_synthetic_muddy_vocal_track(sec=10.0)
    analysis = quick_analyze_for_mixing(y, file_name="test_muddy.wav", genre="pop")
    recipe = build_mix_recipe(analysis, intensity="standard", file_name="test_muddy.wav")

    # 1. Mixed for download (True-Peak limited & LUFS matched)
    y_mixed, metrics, handoff = process_mix_48k(y, recipe, bypass_output_limiter=False)
    b = metrics["before"]
    a = metrics["after"]
    assert abs(a["lufs"] - recipe["target_lufs"]) <= 0.20
    assert a["true_peak_dbtp"] <= -1.00
    assert a["sub_120hz_side_pct"] < b["sub_120hz_side_pct"]
    assert a["vocal_vs_mud_db"] > b["vocal_vs_mud_db"]

    # 2. Mixed for mastering handoff (output limiter bypassed) + Mastering handoff vs naive mastering
    y_mixed_pre, _, handoff_pre = process_mix_48k(y, recipe, bypass_output_limiter=True)
    _, naive_master_metrics = mastering_engine.process_master_dsp(
        y_mixed_pre, style="balanced", intensity="standard", genre="pop", mix_handoff=None
    )
    _, protected_master_metrics = mastering_engine.process_master_dsp(
        y_mixed_pre, style="balanced", intensity="standard", genre="pop", mix_handoff=handoff_pre
    )
    assert protected_master_metrics["handoff_protected"] is True
    assert protected_master_metrics["after"]["true_peak_dbtp"] <= -1.00
    # Note: multiband_max_gr_db stores negative gain reduction (e.g. -0.15 dB vs -0.94 dB)
    assert abs(protected_master_metrics["multiband_max_gr_db"]["mid"]) < abs(
        naive_master_metrics["multiband_max_gr_db"]["mid"]
    )
    assert abs(protected_master_metrics["applied_eq"]["mud_cut_270hz_db"]) <= abs(
        naive_master_metrics["applied_eq"]["mud_cut_270hz_db"]
    )


def test_mix_endpoints_recipe_and_preview(monkeypatch):
    from fastapi import FastAPI
    import routers.studio as studio_mod
    from routers.studio import build_studio_router, reset_mix_preview_daily_counts

    reset_mix_preview_daily_counts()
    monkeypatch.setattr(
        studio_mod,
        "verify_supabase_user_token",
        lambda token: {"user_id": "test-user-1", "email": "user@example.com"},
    )

    app = FastAPI()
    app.include_router(build_studio_router(lambda p: ({}, [], {}, 0.0, None)))
    client = TestClient(app)

    r_rec = client.post(
        "/api/mix/recipe",
        json={"analysis_payload": {"detected_genre": "k-pop"}, "intensity": "strong", "file_name": "song.wav"},
    )
    assert r_rec.status_code == 200
    body_r = r_rec.json()
    assert body_r["status"] == "success"
    assert body_r["recipe"]["intensity"] == "strong"

    # Write short 4s WAV clip and test /api/mix/preview
    sr = 48000
    y = _make_synthetic_muddy_vocal_track(sr=sr, sec=4.0)
    pcm = np.clip(y.T * 32767.0, -32768, 32767).astype(np.int16)
    tmp_wav = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as f:
            tmp_wav = f.name
        with wave.open(tmp_wav, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm.tobytes())

        with open(tmp_wav, "rb") as f:
            r_prev = client.post(
                "/api/mix/preview",
                headers={"Authorization": "Bearer test-token"},
                files={"file": ("test.wav", f, "audio/wav")},
                data={"intensity": "standard"},
            )
        assert r_prev.status_code == 200
        prev_json = r_prev.json()
        assert prev_json["status"] == "success"
        assert prev_json["preview_id"]
        assert prev_json["daily_preview_limit"] == 6
        assert prev_json["daily_preview_remaining"] == 5
        assert prev_json["mix_handoff"]["already_mixed"] is True
        assert "after_audio_url" in prev_json and "before_audio_url" in prev_json
    finally:
        if tmp_wav and os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def test_phase1_three_mode_structural_separation():
    payload = {
        "detected_genre": "pop",
        "studio_metering": {
            "stereo_phase": {"phase_correlation": 0.90, "low_120hz_side_pct": 12.0, "low_120hz_phase_corr": 0.72},
            "mix_separation_proxy": {"vocal_to_mud_db": -9.0, "center_vocal_focus_db": 2.0, "transient_punch_db": 8.5},
            "spectral_bands_ms": {"mud_vs_body_db": 4.2},
            "tonal_corridor": {"bands": {"hi_mid_2000_6000": {"delta_db": -3.0}, "low_mid_250_500": {"delta_db": 1.8}}},
        },
        "extracted_features": {"spectral_profile": {"crest_factor_db": 8.0, "stereo_width_pct": 18.0}},
        "clap_diag": {"clean_master_pct": 18.0},
    }
    r_pol = build_mix_recipe(payload, intensity="gentle", file_name="demo.wav")
    r_bal = build_mix_recipe(payload, intensity="standard", file_name="demo.wav")
    r_res = build_mix_recipe(payload, intensity="strong", file_name="demo.wav")

    assert r_pol["mode_name"] == "polish"
    assert r_bal["mode_name"] == "balanced"
    assert r_res["mode_name"] == "rescue"

    # Polish disables additive mid lift, boxy cut, narrow stereo expansion, and transient shaping
    assert r_pol["vp_mid_boost_db"] == 0.0
    assert r_pol["boxy_max_cut_db"] == 0.0
    assert r_pol["narrow_width_db"] == 0.0
    assert r_pol["tr_attack_db"] == 0.0

    assert r_bal["vp_mid_boost_db"] > 0.0
    assert r_res["vp_mid_boost_db"] > r_bal["vp_mid_boost_db"]
    assert abs(r_pol["mud_max_cut_db"]) < abs(r_bal["mud_max_cut_db"]) < abs(r_res["mud_max_cut_db"])


def test_phase1_conflict_locks_and_intentional_warm():
    # Harsh primary defect locks vp_mid_boost_db == 0, air <= 0, and maintains >=700Hz distance
    harsh_payload = {
        "detected_genre": "pop",
        "studio_metering": {
            "mix_separation_proxy": {"vocal_to_mud_db": -8.0, "center_vocal_focus_db": 2.0},
            "spectral_bands_ms": {"mud_vs_body_db": 4.0, "sibilance_vs_vocal_db": -1.0},
            "tonal_corridor": {"bands": {"hi_mid_2000_6000": {"delta_db": 1.6}, "air_6000_14000": {"delta_db": -2.0}}},
        },
        "extracted_features": {"spectral_profile": {"harsh_peak_hz": 3200, "harsh_prominence_db": 4.2, "harsh_hump_db": 3.1}},
        "clap_diag": {"top_defect": "harsh_high", "top_defect_pct": 35.0, "clean_master_pct": 12.0},
    }
    r_h = build_mix_recipe(harsh_payload, intensity="strong", file_name="harsh.wav")
    assert r_h["vp_mid_boost_db"] == 0.0
    assert r_h["air_gain_db"] <= 0.0
    assert r_h["silk_gain_db"] == 0.0
    assert abs(r_h["vp_hz"] - 3200) >= 700
    assert r_h["mud_max_cut_db"] >= -1.2

    # Intentional dark warm aesthetic protects mud & air
    warm_payload = {
        "detected_genre": "r-n-b",
        "studio_metering": {
            "mix_separation_proxy": {"vocal_to_mud_db": -6.0, "center_vocal_focus_db": 14.0},
            "spectral_bands_ms": {"mud_vs_body_db": 3.2},
            "tonal_corridor": {"bands": {"air_6000_14000": {"delta_db": -3.0}}},
        },
        "extracted_features": {
            "spectral_profile": {
                "crest_factor_db": 12.5,
                "psd_tilt_db_oct": -5.3,
                "mud_hump_db": 1.3,
                "vocal_mod_4hz": 0.11,
            }
        },
    }
    r_w = build_mix_recipe(warm_payload, intensity="standard", file_name="warm.wav")
    assert r_w["intentional_warm"] >= 0.55
    assert r_w["mud_max_cut_db"] == 0.0
    assert r_w["air_gain_db"] <= 0.4


def test_phase1_spectral_cliff_lossy_detector():
    from mix_recipe import _extract_physical_diagnostics_48k
    from scipy import signal as sp_signal

    sr = 48000
    rng = np.random.default_rng(42)
    white = rng.standard_normal(sr * 3)
    # Pink-like gentle slope (-3dB/oct + slight rolloff) up to 21 kHz
    b_pink, a_pink = sp_signal.butter(1, 900.0, btype="low", fs=sr)
    warm_lossless = sp_signal.lfilter(b_pink, a_pink, white)
    diag_lossless = _extract_physical_diagnostics_48k(warm_lossless, sr=sr)
    assert diag_lossless["spectral_lossy"] is False

    # Brickwall ~16 kHz lowpass (LAME 128k profile) even saved with .wav extension
    sos_16k = sp_signal.butter(16, 15800.0, btype="low", fs=sr, output="sos")
    brick_16k = sp_signal.sosfilt(sos_16k, white)
    diag_16k = _extract_physical_diagnostics_48k(brick_16k, sr=sr)
    assert diag_16k["spectral_lossy"] is True
    assert diag_16k["lossy_onset_hz"] <= 16500.0

    r_wav_lossy = build_mix_recipe(
        {
            "studio_metering": {"tonal_corridor": {"bands": {"air_6000_14000": {"delta_db": -3.5}}}},
            "extracted_features": {"spectral_profile": diag_16k},
        },
        intensity="strong",
        file_name="ripped_128k.wav",
    )
    assert r_wav_lossy["source_is_lossy"] is True
    assert r_wav_lossy["air_gain_db"] == 0.0
    assert r_wav_lossy["silk_gain_db"] == 0.0


def test_phase1_high_density_brickwall_hpf_demotion_and_chunked_limiter():
    sr = 48000
    sec = 6.5  # crosses 5s chunk boundary
    t = np.linspace(0.0, sec, int(sr * sec), endpoint=False)
    raw = (
        0.55 * np.sin(2.0 * np.pi * 55.0 * t)
        + 0.35 * np.sin(2.0 * np.pi * 220.0 * t)
        + 0.25 * np.sin(2.0 * np.pi * 1800.0 * t)
    )
    # Brickwall clip at -1.0 dBFS (~0.891)
    clipped = np.clip(raw, -0.89, 0.89).astype(np.float32)
    y_hot = np.vstack([clipped, clipped * 0.96])

    recipe = build_mix_recipe(
        {
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -6.8},
                "true_peak": {"true_peak_dbtp": -0.9},
            },
            "extracted_features": {"spectral_profile": {"crest_factor_db": 5.5, "sub_25hz_rel_db": -15.0}},
        },
        intensity="standard",
        file_name="hot_trap.wav",
    )
    assert recipe["mid_hpf_order"] == 1
    assert recipe["h_scale"] < 0.5

    y_out, metrics, _ = process_mix_48k(y_hot, recipe, bypass_output_limiter=False)
    assert metrics["after"]["true_peak_dbtp"] <= -1.00
    assert abs(metrics["after"]["lufs"] - recipe["target_lufs"]) <= 0.40
    assert np.all(np.isfinite(y_out))


def test_phase1_preview_clip_lufs_sync():
    from mix_dsp_engine import _render_mix_preview_payload_from_clip

    # Chorus clip ~ -10 LUFS while full-track recipe assumed -15.5 LUFS
    y_chorus = _make_synthetic_muddy_vocal_track(sec=6.0) * 1.4
    recipe = build_mix_recipe(
        {"studio_metering": {"loudness_standard": {"integrated_lufs": -15.5}, "true_peak": {"true_peak_dbtp": -1.5}}},
        intensity="standard",
        file_name="song.wav",
    )
    assert recipe["target_lufs"] == -15.5

    prev = _render_mix_preview_payload_from_clip(
        y_chorus, offset_sec=30.0, total_sec=180.0, recipe=recipe, preview_id="sync-test"
    )
    b_lufs = prev["metrics"]["before"]["lufs"]
    a_lufs = prev["metrics"]["after"]["lufs"]
    assert abs(a_lufs - b_lufs) <= 0.35


def test_phase1_mastering_2track_handoff_and_chunked_limiter():
    sr = 48000
    sec = 6.2  # crosses 5s mastering chunk boundary
    t = np.linspace(0.0, sec, int(sr * sec), endpoint=False, dtype=np.float32)
    l_ch = 0.14 * np.sin(2.0 * np.pi * 80.0 * t) + 0.08 * np.sin(2.0 * np.pi * 2400.0 * t)
    r_ch = 0.13 * np.sin(2.0 * np.pi * 80.0 * t) + 0.06 * np.sin(2.0 * np.pi * 3200.0 * t)
    y_pre = np.vstack([l_ch, r_ch]).astype(np.float32)

    handoff_2track = {
        "already_mixed": True,
        "flow": "2track",
        "source_is_lossy": True,
        "applied_filters": {"mid_hpf_hz": 24.0, "side_hpf_hz": 90.0},
        "realized_spectral_deltas_db": {"mud_200_360_mean_db": -0.5, "presence_mid_static_db": 0.4, "air_mid_db": 0.0},
        "realized_dynamics": {"bus_glue_gr_db": -0.8, "transient_attack_boost_db": 0.0},
    }
    y_master, m = mastering_engine.process_master_dsp(
        y_pre, style="bright", intensity="standard", genre="pop", mix_handoff=handoff_2track
    )
    assert m["handoff_protected"] is True
    assert m["after"]["true_peak_dbtp"] <= -1.00
    assert m["applied_eq"]["mid_vocal_2900hz_db"] <= 0.8
    assert m["applied_eq"]["mud_cut_270hz_db"] >= -1.0
    assert m["applied_eq"]["air_shelf_11500hz_db"] == 0.0
    assert np.all(np.isfinite(y_master))


def test_mix_readiness_four_way_classification_and_early_return_gate(monkeypatch):
    from fastapi import FastAPI
    import routers.studio as studio_mod
    from routers.studio import build_studio_router, reset_mix_preview_daily_counts
    from mix_dsp_engine import render_mix_full

    reset_mix_preview_daily_counts()
    monkeypatch.setattr(
        studio_mod,
        "verify_supabase_user_token",
        lambda token: {"user_id": "test-user-readiness", "email": "user@example.com"},
    )

    # 1. Loud bright commercial master with pop hi-hat sibilance -> must still be already_mastered_clean
    bright_commercial = build_mix_recipe(
        {
            "detected_genre": "pop",
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -7.8},
                "true_peak": {"true_peak_dbtp": 0.4},
                "stereo_phase": {"low_120hz_side_pct": 2.0, "low_120hz_phase_corr": 0.94},
                "spectral_bands_ms": {"mud_vs_body_db": 0.8, "sibilance_vs_vocal_db": -0.2, "sibilance_4500_8000_pct": 18.0},
                "tonal_corridor": {"bands": {"bass_80_250": {"delta_db": 0.1}, "hi_mid_2000_6000": {"delta_db": 0.2}}},
            },
            "clap_diag": {"clean_master_pct": 62.0},
        },
        intensity="standard",
        file_name="commercial.wav",
    )
    assert bright_commercial["mix_readiness"]["status"] == "already_mastered_clean"
    assert bright_commercial["mix_readiness"]["core_mix_need_db"] < 1.2

    # 2. Loud brickwall indie self-master with remaining mud & buried vocal -> loud_but_unmixed
    loud_indie = build_mix_recipe(
        {
            "detected_genre": "k-pop",
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -8.9},
                "true_peak": {"true_peak_dbtp": -0.3},
                "stereo_phase": {"low_120hz_side_pct": 16.0, "low_120hz_phase_corr": 0.65},
                "mix_separation_proxy": {"vocal_to_mud_db": -10.5, "center_vocal_focus_db": 0.8},
                "spectral_bands_ms": {"mud_vs_body_db": 4.8},
                "tonal_corridor": {"bands": {"bass_80_250": {"delta_db": 2.4}, "hi_mid_2000_6000": {"delta_db": -2.8}}},
            },
            "clap_diag": {"top_defect": "mud_low", "clean_master_pct": 15.0},
        },
        intensity="standard",
        file_name="indie_self_master.wav",
    )
    assert loud_indie["mix_readiness"]["status"] == "loud_but_unmixed"
    assert loud_indie["mix_readiness"]["core_mix_need_db"] >= 1.2
    assert "중저역 먹먹함" in loud_indie["mix_readiness"]["detected_issues"]

    # 3. Clean mix needing only mastering (-16 LUFS, zero mud/vocal flaws) -> clean_mix_needs_master
    clean_mix = build_mix_recipe(
        {
            "detected_genre": "pop",
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -16.0},
                "true_peak": {"true_peak_dbtp": -3.2},
                "stereo_phase": {"low_120hz_side_pct": 2.0, "low_120hz_phase_corr": 0.95},
                "mix_separation_proxy": {"vocal_to_mud_db": -1.5, "center_vocal_focus_db": 8.0},
                "spectral_bands_ms": {"mud_vs_body_db": 0.6},
            },
            "clap_diag": {"clean_master_pct": 85.0},
        },
        intensity="standard",
        file_name="clean_premix.wav",
    )
    assert clean_mix["mix_readiness"]["status"] == "clean_mix_needs_master"

    # 4. Unmixed quiet demo -> needs_polish
    unmixed_demo = build_mix_recipe(
        {
            "detected_genre": "pop",
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -15.5},
                "true_peak": {"true_peak_dbtp": -2.0},
                "mix_separation_proxy": {"vocal_to_mud_db": -11.0, "center_vocal_focus_db": 1.0},
                "spectral_bands_ms": {"mud_vs_body_db": 4.9},
                "tonal_corridor": {"bands": {"bass_80_250": {"delta_db": 2.5}, "hi_mid_2000_6000": {"delta_db": -3.0}}},
            },
        },
        intensity="standard",
        file_name="raw_demo.wav",
    )
    assert unmixed_demo["mix_readiness"]["status"] == "needs_polish"

    # 5. /api/mix/preview early return on clean hot clip + force_preview=1 override via preview_id cache
    sr = 48000
    sec = 3.5
    t = np.linspace(0.0, sec, int(sr * sec), endpoint=False)
    clean_hot_clip = np.vstack([
        0.52 * np.sin(2.0 * np.pi * 220.0 * t) + 0.25 * np.sin(2.0 * np.pi * 1000.0 * t),
        0.50 * np.sin(2.0 * np.pi * 220.0 * t) + 0.24 * np.sin(2.0 * np.pi * 1000.0 * t),
    ]).astype(np.float32)
    pcm = np.clip(clean_hot_clip.T * 32767.0, -32768, 32767).astype(np.int16)

    app = FastAPI()
    app.include_router(build_studio_router(lambda p: ({}, [], {}, 0.0, None)))
    client = TestClient(app)

    tmp_wav = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as f:
            tmp_wav = f.name
        with wave.open(tmp_wav, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm.tobytes())

        import json

        clean_analysis = {
            "detected_genre": "pop",
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -7.8},
                "true_peak": {"true_peak_dbtp": 0.4},
                "stereo_phase": {"low_120hz_side_pct": 2.0, "low_120hz_phase_corr": 0.94},
                "mix_separation_proxy": {"vocal_to_mud_db": -1.5, "center_vocal_focus_db": 8.0},
                "spectral_bands_ms": {"mud_vs_body_db": 0.8},
                "tonal_corridor": {"bands": {"bass_80_250": {"delta_db": 0.1}, "hi_mid_2000_6000": {"delta_db": 0.2}}},
            },
            "clap_diag": {"clean_master_pct": 62.0},
        }
        with open(tmp_wav, "rb") as f:
            r_skip = client.post(
                "/api/mix/preview",
                headers={"Authorization": "Bearer test-token"},
                files={"file": ("clean_hot.wav", f, "audio/wav")},
                data={"intensity": "standard", "force_preview": "0", "analysis_json": json.dumps(clean_analysis)},
            )
        assert r_skip.status_code == 200
        j_skip = r_skip.json()
        assert j_skip["skipped_dsp"] is True
        assert j_skip["mix_readiness"]["status"] in {"already_mastered_clean", "clean_mix_needs_master"}
        assert "after_audio_url" not in j_skip
        pid = j_skip["preview_id"]
        assert pid

        r_force = client.post(
            "/api/mix/preview",
            headers={"Authorization": "Bearer test-token"},
            data={
                "preview_id": pid,
                "intensity": "standard",
                "force_preview": "1",
                "file_name": "clean_hot.wav",
                "analysis_json": json.dumps(clean_analysis),
            },
        )
        assert r_force.status_code == 200
        j_force = r_force.json()
        assert j_force["skipped_dsp"] is False
        assert "after_audio_url" in j_force and "before_audio_url" in j_force

        # 6. render_mix_full reuses cached preview recipe (skipping quick_analyze_for_mixing) + valid WAV
        from unittest.mock import patch
        import mix_recipe

        with patch.object(mix_recipe, "quick_analyze_for_mixing", side_effect=AssertionError("should use cached recipe")):
            audio_bytes, media_type, ext, metrics, _ = render_mix_full(
                tmp_wav,
                analysis_payload=None,
                intensity="standard",
                output_format="wav",
                for_mastering=True,
                file_name="clean_hot.wav",
                preview_id=pid,
            )
        assert media_type == "audio/wav" and ext == "wav"
        assert len(audio_bytes) > 1000
        assert "lufs" in metrics["before"] and "lufs" in metrics["after"]
    finally:
        if tmp_wav and os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def test_mix_preview_requires_login_and_enforces_daily_6_cap(monkeypatch):
    from fastapi import FastAPI
    import routers.studio as studio_mod
    from routers.studio import build_studio_router, reset_mix_preview_daily_counts

    reset_mix_preview_daily_counts()
    app = FastAPI()
    app.include_router(build_studio_router(lambda p: ({}, [], {}, 0.0, None)))
    client = TestClient(app)

    sr = 48000
    y = _make_synthetic_muddy_vocal_track(sr=sr, sec=3.5)
    pcm = np.clip(y.T * 32767.0, -32768, 32767).astype(np.int16)
    tmp_wav = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as f:
            tmp_wav = f.name
        with wave.open(tmp_wav, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm.tobytes())

        # Unauthenticated request must return 401
        with open(tmp_wav, "rb") as f:
            r_unauth = client.post(
                "/api/mix/preview",
                files={"file": ("guest.wav", f, "audio/wav")},
                data={"intensity": "standard"},
            )
        assert r_unauth.status_code == 401

        # Authenticated normal user: skipped_dsp does not consume, real renders cap at 6/day
        monkeypatch.setattr(
            studio_mod,
            "verify_supabase_user_token",
            lambda token: {
                "user_id": "admin-user" if token == "admin-tok" else "normal-user",
                "email": "436dus@gmail.com" if token == "admin-tok" else "user@example.com",
            },
        )
        for i in range(6):
            with open(tmp_wav, "rb") as f:
                r = client.post(
                    "/api/mix/preview",
                    headers={"Authorization": "Bearer user-tok"},
                    files={"file": ("t.wav", f, "audio/wav")},
                    data={"intensity": "standard", "force_preview": "1"},
                )
            assert r.status_code == 200
            assert r.json()["daily_preview_remaining"] == 5 - i

        with open(tmp_wav, "rb") as f:
            r_7th = client.post(
                "/api/mix/preview",
                headers={"Authorization": "Bearer user-tok"},
                files={"file": ("t.wav", f, "audio/wav")},
                data={"intensity": "standard", "force_preview": "1"},
            )
        assert r_7th.status_code == 429

        # Admin email bypasses cap
        with open(tmp_wav, "rb") as f:
            r_admin = client.post(
                "/api/mix/preview",
                headers={"Authorization": "Bearer admin-tok"},
                files={"file": ("t.wav", f, "audio/wav")},
                data={"intensity": "standard", "force_preview": "1"},
            )
        assert r_admin.status_code == 200
        assert r_admin.json()["daily_preview_remaining"] >= 999
    finally:
        if tmp_wav and os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def test_linked_low_sound_score_and_doctor_warnings_never_skip_dsp(monkeypatch):
    from fastapi import FastAPI
    from fastapi.testclient import TestClient
    import json
    import tempfile
    import wave
    import routers.studio as studio_mod
    from routers.studio import build_studio_router, reset_mix_preview_daily_counts
    from mix_recipe import build_mix_recipe

    payload = {
        "detected_genre": "rock",
        "is_instrumental": True,
        "dual_scores": {"genre_score": 57, "engine_b_score": 55},
        "studio_metering": {
            "loudness_standard": {"integrated_lufs": -11.8},
            "true_peak": {"true_peak_dbtp": 0.33},
            "stereo_phase": {"low_120hz_side_pct": 2.5, "low_120hz_phase_corr": 0.94},
            "spectral_bands_ms": {"mud_vs_body_db": 0.6, "sibilance_vs_vocal_db": -5.2, "sibilance_4500_8000_pct": 5.5},
        },
        "extracted_features": {
            "tempo": 86.1,
            "spectral_profile": {"air_pct": 3.2, "crest_factor_db": 11.7},
        },
        "feedback": [
            {
                "status": "warning",
                "priority": "보완",
                "category": "초고역 공기감(10kHz+ Air 3.2%) & 윤기 보강",
                "text": "고역 Air 비중 3.2% (권장 6.0~14%)",
            },
            {
                "status": "warning",
                "priority": "보완",
                "category": "리드 악기 존재감 & 센터 멜로디 포켓 보강 (Presence 28.8%)",
                "text": "리드 Presence 대역 28.8% (권장 16~40%)",
            },
            {
                "status": "warning",
                "priority": "보완",
                "category": "[모듈 08] 상업 차트 표준 음압 확보 (내 곡 -11.8 LUFS vs 기준 -8.0 LUFS)",
                "text": "내 음압 -11.8 LUFS",
            },
        ],
    }

    recipe = build_mix_recipe(payload, intensity="standard", file_name="초록색_불.mp3")
    assert recipe["mix_readiness"]["status"] == "needs_polish"
    assert recipe["mix_readiness"]["core_mix_need_db"] >= 1.2
    assert recipe["inst_lead_gain_db"] >= 0.7
    assert recipe["silk_gain_db"] >= 0.4
    assert "초고역 공기감 부족" in recipe["mix_readiness"]["detected_issues"]
    assert "보컬·리드 존재감 부족" in recipe["mix_readiness"]["detected_issues"]

    reset_mix_preview_daily_counts()
    monkeypatch.setattr(
        studio_mod,
        "verify_supabase_user_token",
        lambda token: {"user_id": "test-user-doctor", "email": "user@example.com"},
    )

    sr = 48000
    sec = 3.5
    t = np.linspace(0.0, sec, int(sr * sec), endpoint=False)
    # Give synthetic clip realistic dynamic range (PLR > 10 LU) matching a -11.8 LUFS rock mix
    env = 0.18 + 0.82 * np.power(0.5 * (1.0 + np.sin(2.0 * np.pi * 1.5 * t)), 6.0)
    demo_clip = np.vstack([
        env * (0.28 * np.sin(2.0 * np.pi * 220.0 * t) + 0.14 * np.sin(2.0 * np.pi * 1000.0 * t)),
        env * (0.27 * np.sin(2.0 * np.pi * 220.0 * t) + 0.13 * np.sin(2.0 * np.pi * 1000.0 * t)),
    ]).astype(np.float32)
    pcm = np.clip(demo_clip.T * 32767.0, -32768, 32767).astype(np.int16)

    app = FastAPI()
    app.include_router(build_studio_router(lambda p: ({}, [], {}, 0.0, None)))
    client = TestClient(app)

    tmp_wav = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as f:
            tmp_wav = f.name
        with wave.open(tmp_wav, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm.tobytes())

        with open(tmp_wav, "rb") as f:
            res = client.post(
                "/api/mix/preview",
                headers={"Authorization": "Bearer test-token"},
                files={"file": ("초록색_불.mp3", f, "audio/mpeg")},
                data={"intensity": "standard", "force_preview": "0", "analysis_json": json.dumps(payload)},
            )
        assert res.status_code == 200
        body = res.json()
        assert body["skipped_dsp"] is False
        assert body["mix_readiness"]["status"] == "needs_polish"
        assert "after_audio_url" in body and body["after_audio_url"].startswith("data:audio/")
    finally:
        if tmp_wav and os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def test_commercial_master_with_tip_only_and_mp3_true_peak_skips_dsp(monkeypatch):
    import json
    from fastapi import FastAPI
    import routers.studio as studio_mod
    from routers.studio import build_studio_router, reset_mix_preview_daily_counts

    ateez_commercial_payload = {
        "detected_genre": "k-pop",
        "is_instrumental": False,
        "dual_scores": {"engine_b_score": 92.5},
        "studio_metering": {
            "loudness_standard": {"integrated_lufs": -9.3},
            "true_peak": {"true_peak_dbtp": 1.5},
            "stereo_phase": {"low_120hz_side_pct": 0.0, "low_120hz_phase_corr": 0.96},
            "mix_separation_proxy": {"vocal_to_mud_db": -1.74, "center_vocal_focus_db": 4.2},
            "spectral_bands_ms": {"mud_vs_body_db": 1.8, "sibilance_vs_vocal_db": -1.2},
            "tonal_corridor": {"bands": {"bass_80_250": {"delta_db": 0.6}, "hi_mid_2000_6000": {"delta_db": -0.2}}},
        },
        "extracted_features": {
            "tempo": 123.0,
            "spectral_profile": {
                "mud_peak_hz": 293,
                "crest_factor_db": 9.2,
                "stereo_width_pct": 17,
                "psd_tilt_db_oct": -4.2,
                "sub_25hz_rel_db": -24.0,
                "spectral_lossy": True,
                "mud_hump_db": 0.4,
                "harsh_hump_db": 0.2,
            },
        },
        "feedback": [
            {
                "module_id": "M07_NARROW_STEREO",
                "status": "tip",
                "priority": "제안",
                "category": "와이드 스테레오 스케일 확장 (현재 폭 17%)",
                "text": "보컬과 어택, 펀치 중심의 저역 먹먹함을 피해 사이드 공간을 넓혀보세요.",
            },
            {
                "module_id": "M16_TRUE_PEAK_CLIP",
                "status": "warning",
                "priority": "보완",
                "category": "[모듈 16] 트루피크 클리핑 방지 (+1.5 dBTP)",
                "text": "MP3 손실 인코딩 오버슈트 피크가 감지되었습니다.",
            },
        ],
    }

    recipe = build_mix_recipe(ateez_commercial_payload, intensity="standard", file_name="ATEEZ_BAD.mp3")
    assert recipe["mix_readiness"]["detected_issues"] == []
    assert recipe["mix_readiness"]["has_doctor_mix_issues"] is False
    assert recipe["mix_readiness"]["status"] == "already_mastered_clean"
    assert recipe["mix_readiness"]["core_mix_need_db"] < 2.2

    reset_mix_preview_daily_counts()
    monkeypatch.setattr(
        studio_mod,
        "verify_supabase_user_token",
        lambda token: {"user_id": "test-user-commercial", "email": "user@example.com"},
    )

    sr = 48000
    sec = 3.5
    t = np.linspace(0.0, sec, int(sr * sec), endpoint=False)
    hot_clip = np.vstack([
        0.54 * np.sin(2.0 * np.pi * 220.0 * t) + 0.24 * np.sin(2.0 * np.pi * 1000.0 * t),
        0.52 * np.sin(2.0 * np.pi * 220.0 * t) + 0.23 * np.sin(2.0 * np.pi * 1000.0 * t),
    ]).astype(np.float32)
    pcm = np.clip(hot_clip.T * 32767.0, -32768, 32767).astype(np.int16)

    app = FastAPI()
    app.include_router(build_studio_router(lambda p: ({}, [], {}, 0.0, None)))
    client = TestClient(app)

    tmp_wav = None
    try:
        with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as f:
            tmp_wav = f.name
        with wave.open(tmp_wav, "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(sr)
            wf.writeframes(pcm.tobytes())

        with open(tmp_wav, "rb") as f:
            res = client.post(
                "/api/mix/preview",
                headers={"Authorization": "Bearer test-token"},
                files={"file": ("ATEEZ_BAD.mp3", f, "audio/mpeg")},
                data={
                    "intensity": "standard",
                    "force_preview": "0",
                    "analysis_json": json.dumps(ateez_commercial_payload),
                },
            )
        assert res.status_code == 200
        body = res.json()
        assert body["skipped_dsp"] is True
        assert body["mix_readiness"]["status"] == "already_mastered_clean"
    finally:
        if tmp_wav and os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def test_doctor_subtractive_hygiene_floors_and_ballad_transient_safety():
    from mix_recipe import build_mix_recipe

    def _base_payload(genre="pop", clean_pct=80.0, feedback=None, sp=None, spec=None, bms=None, mx=None):
        return {
            "detected_genre": genre,
            "is_instrumental": False,
            "clap_diag": {"clean_master_pct": clean_pct},
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": -12.0},
                "true_peak": {"true_peak_dbtp": -1.0},
                "stereo_phase": sp or {"phase_correlation": 0.85, "low_120hz_side_pct": 5.0, "low_120hz_phase_corr": 0.85},
                "mix_separation_proxy": mx or {"vocal_to_mud_db": 0.5, "center_vocal_focus_db": 5.5, "transient_punch_db": 12.2},
                "spectral_bands_ms": bms or {"mud_vs_body_db": 0.5, "sibilance_vs_vocal_db": -4.0, "sibilance_4500_8000_pct": 9.0},
            },
            "extracted_features": {
                "tempo": 92.0,
                "spectral_profile": spec or {
                    "low_mud_pct": 24.0,
                    "crest_factor_db": 12.0,
                    "stereo_width_pct": 30.0,
                    "harsh_prominence_db": 1.5,
                    "harsh_hump_db": 0.8,
                },
            },
            "feedback": feedback or [],
        }

    # 1. M17_LOW_MONO_PHASE -> conservative 85 Hz bass-mono Side HPF
    phase_recipe = build_mix_recipe(
        _base_payload(
            feedback=[{"module_id": "M17_LOW_MONO_PHASE", "status": "warning", "priority": "보완", "category": "저역 정리"}]
        ),
        intensity="standard",
    )
    assert phase_recipe["side_hpf_hz"] == 85.0
    assert any("저역 Side 85Hz" in a for a in phase_recipe["summary_actions"])

    # 2. M04_SIBILANCE on high-clean track -> bypasses -0.5 clamp, no vocal presence boost
    sib_feedback = [{"module_id": "M04_SIBILANCE", "status": "warning", "priority": "보완", "category": "치찰 정리"}]
    sib_std = build_mix_recipe(_base_payload(clean_pct=80.0, feedback=sib_feedback), intensity="standard")
    sib_gentle = build_mix_recipe(_base_payload(clean_pct=80.0, feedback=sib_feedback), intensity="gentle")
    assert sib_std["deess_max_cut_db"] <= -0.95
    assert sib_gentle["deess_max_cut_db"] <= -0.70
    assert sib_std["vp_mid_boost_db"] == 0.0
    assert any("디에서" in a for a in sib_std["summary_actions"])

    # 3. M03_HARSH_HIGH on borderline track -> gentle dynamic-only harshness floor
    harsh_recipe = build_mix_recipe(
        _base_payload(
            feedback=[{"module_id": "M03_HARSH_HIGH", "status": "warning", "priority": "보완", "category": "중고역 정리"}]
        ),
        intensity="standard",
    )
    assert -1.2 <= harsh_recipe["harsh_max_cut_db"] <= -0.80
    assert any("거친 중고역" in a for a in harsh_recipe["summary_actions"])

    # 4. M06_WEAK_TRANSIENT on ballad with healthy punch -> never forces transient boost
    ballad_recipe = build_mix_recipe(
        _base_payload(
            genre="ballad",
            clean_pct=50.0,
            feedback=[{"module_id": "M06_WEAK_TRANSIENT", "status": "warning", "priority": "보완", "category": "리듬 그루브"}],
        ),
        intensity="standard",
    )
    assert ballad_recipe["tr_attack_db"] == 0.0
    assert "어택·펀치 부족" in ballad_recipe["mix_readiness"]["detected_issues"]



