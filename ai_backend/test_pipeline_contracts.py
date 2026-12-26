"""Cross-module pipeline contract tests for KKIRI AI Sound Engine.

Prevents regressions where two modules drift out of sync (e.g., Sound Doctor IDs
vs. doctor_qa_kb.json vs. frontend EN localization, CORS headers vs. frontend
requests, or standard mastering outputs triggering contradictions on re-analysis).
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pytest

AI_DIR = Path(__file__).resolve().parent
ROOT_DIR = AI_DIR.parent
FRONTEND_SRC = ROOT_DIR / "frontend" / "src"

if str(AI_DIR) not in sys.path:
    sys.path.insert(0, str(AI_DIR))

import deep_coach  # noqa: E402
import deep_coach_verifier  # noqa: E402
import mastering_engine  # noqa: E402
import pro_dsp  # noqa: E402
import scoring_engine  # noqa: E402
import sound_doctor  # noqa: E402


def _extract_js_genre_lufs_targets(js_text: str) -> dict[str, float]:
    m = re.search(r"const\s+GENRE_LUFS_TARGETS\s*=\s*\{(.*?)\};", js_text, re.DOTALL)
    assert m is not None, "GENRE_LUFS_TARGETS missing from localizeCoachingEn.js"
    out: dict[str, float] = {}
    for line in m.group(1).splitlines():
        kv = re.match(r"""^\s*['"]?([a-z0-9-]+)['"]?\s*:\s*(-?\d+(?:\.\d+)?)\s*,?""", line)
        if kv:
            out[kv.group(1)] = float(kv.group(2))
    return out


def test_sound_doctor_kb_and_frontend_module_parity() -> None:
    doctor_py = (AI_DIR / "sound_doctor.py").read_text(encoding="utf-8")
    emitted_ids = set(re.findall(r'"module_id"\s*:\s*"(M\d{2}_[A-Z0-9_]+)"', doctor_py))
    assert len(emitted_ids) >= 18, f"Unexpectedly few module IDs found: {sorted(emitted_ids)}"

    kb = json.loads((AI_DIR / "doctor_qa_kb.json").read_text(encoding="utf-8"))
    kb_modules = kb.get("defect_modules") or {}
    assert emitted_ids.issubset(kb_modules.keys()), (
        f"sound_doctor module IDs missing from doctor_qa_kb.json: {sorted(emitted_ids - set(kb_modules.keys()))}"
    )
    for mod_id in emitted_ids:
        entry = kb_modules[mod_id]
        assert str(entry.get("title") or "").strip(), f"{mod_id} missing title in doctor_qa_kb.json"
        assert str(entry.get("root_cause") or "").strip(), f"{mod_id} missing root_cause in doctor_qa_kb.json"

    loc_js_path = FRONTEND_SRC / "features" / "studio" / "utils" / "localizeCoachingEn.js"
    if loc_js_path.exists():
        loc_js = loc_js_path.read_text(encoding="utf-8")
        en_ids = set(re.findall(r"\b(M\d{2}_[A-Z0-9_]+)\s*:", loc_js))
        assert emitted_ids.issubset(en_ids), (
            f"sound_doctor module IDs missing EN translations in localizeCoachingEn.js: "
            f"{sorted(emitted_ids - en_ids)}"
        )


def test_genre_lufs_targets_parity_across_backend_kb_and_frontend() -> None:
    kb = json.loads((AI_DIR / "doctor_qa_kb.json").read_text(encoding="utf-8"))
    kb_bench = kb.get("genre_benchmarks") or {}
    for genre, bench in kb_bench.items():
        if genre in scoring_engine.GENRE_LUFS_TARGETS and "target_lufs" in bench:
            assert float(bench["target_lufs"]) == scoring_engine.GENRE_LUFS_TARGETS[genre], (
                f"target_lufs mismatch for {genre}: KB={bench['target_lufs']} vs scoring_engine={scoring_engine.GENRE_LUFS_TARGETS[genre]}"
            )

    loc_js_path = FRONTEND_SRC / "features" / "studio" / "utils" / "localizeCoachingEn.js"
    if loc_js_path.exists():
        js_targets = _extract_js_genre_lufs_targets(loc_js_path.read_text(encoding="utf-8"))
        assert js_targets == scoring_engine.GENRE_LUFS_TARGETS, (
            f"GENRE_LUFS_TARGETS drift between scoring_engine.py ({scoring_engine.GENRE_LUFS_TARGETS}) "
            f"and localizeCoachingEn.js ({js_targets})"
        )


def test_standard_mastering_output_does_not_trigger_contradictory_underloud_or_clip() -> None:
    """Re-analyzing a Standard-mastered pop track must not trigger M08_UNDER_LOUDNESS or M16_TRUE_PEAK_CLIP."""
    sr = 48000
    dur_s = 6.0
    t = np.linspace(0.0, dur_s, int(sr * dur_s), endpoint=False, dtype=np.float32)

    # Rich broadband synthetic mix at quiet demo level (~ -18 LUFS)
    rng = np.random.default_rng(42)
    body = (
        0.045 * np.sin(2.0 * np.pi * 65.0 * t)
        + 0.035 * np.sin(2.0 * np.pi * 220.0 * t)
        + 0.030 * np.sin(2.0 * np.pi * 1100.0 * t)
        + 0.015 * np.sin(2.0 * np.pi * 3600.0 * t)
        + 0.004 * rng.standard_normal(t.size).astype(np.float32)
    )
    # Periodic kick-like amplitude envelope for realistic crest/dynamics
    env = 0.72 + 0.28 * np.maximum(0.0, np.sin(2.0 * np.pi * 2.0 * t))
    left = (body * env).astype(np.float32)
    right = (body * env * 0.96).astype(np.float32)
    y_in = np.vstack([left, right])

    y_mastered, m_info = mastering_engine.process_master_dsp(
        y_in,
        style="balanced",
        intensity="standard",
        sr=sr,
        genre="pop",
    )
    assert y_mastered.shape[0] == 2

    metering: dict[str, Any] = pro_dsp.extract_studio_pro_metering(
        y_mastered.astype(np.float32),
        0.0,
        sr_full=sr,
        include_hpss_and_structure=False,
    )
    out_lufs = float(metering["loudness_standard"]["integrated_lufs"])
    out_tp = float(metering["true_peak"]["true_peak_dbtp"])
    assert -11.5 <= out_lufs <= -8.5, f"Unexpected Standard mastering LUFS: {out_lufs}"
    assert out_tp <= -0.85, f"Standard mastering True Peak too hot: {out_tp} dBTP"

    features = {
        "danceability": 0.72,
        "energy": 0.74,
        "loudness": out_lufs,
        "tempo": 120.0,
        "speechiness": 0.08,
        "acousticness": 0.15,
        "valence": 0.55,
        "key_name": "C Major",
        "spectral_profile": {
            "sub_pct": 16.0,
            "low_mud_pct": 21.0,
            "mid_body_pct": 27.0,
            "presence_pct": 25.0,
            "air_pct": 11.0,
            "crest_factor_db": 9.2,
            "stereo_width_pct": 34,
        },
    }
    timeline = [
        {"energy": 55, "loudness": out_lufs - 2.0},
        {"energy": 65, "loudness": out_lufs - 1.0},
        {"energy": 80, "loudness": out_lufs},
        {"energy": 70, "loudness": out_lufs - 0.5},
    ]
    feedback = sound_doctor.generate_sound_doctor(
        features=features,
        timeline=timeline,
        genre="pop",
        chart_target={"loudness": -8.5, "energy": 0.74, "danceability": 0.72, "bpm": 120},
        final_score=74.0,
        studio_metering=metering,
    )
    triggered_ids = {item.get("module_id") for item in feedback}
    assert "M08_UNDER_LOUDNESS" not in triggered_ids, (
        f"Contradictory M08_UNDER_LOUDNESS after Standard mastering (LUFS={out_lufs}): {feedback}"
    )
    assert "M16_TRUE_PEAK_CLIP" not in triggered_ids, (
        f"Contradictory M16_TRUE_PEAK_CLIP after Standard mastering (TP={out_tp}): {feedback}"
    )


def test_frontend_custom_headers_match_ai_backend_cors() -> None:
    main_py = (AI_DIR / "main.py").read_text(encoding="utf-8")

    allow_m = re.search(r"allow_headers\s*=\s*\[(.*?)\]", main_py, re.DOTALL)
    expose_m = re.search(r"expose_headers\s*=\s*\[(.*?)\]", main_py, re.DOTALL)
    assert allow_m and expose_m, "CORS allow_headers / expose_headers block missing in ai_backend/main.py"

    allowed = {h.lower() for h in re.findall(r"""['"]([^'"]+)['"]""", allow_m.group(1))}
    exposed = {h.lower() for h in re.findall(r"""['"]([^'"]+)['"]""", expose_m.group(1))}

    if not FRONTEND_SRC.exists():
        return

    sent_headers: set[str] = set()
    read_headers: set[str] = set()
    for p in FRONTEND_SRC.rglob("*"):
        if p.suffix not in {".js", ".jsx", ".ts", ".tsx"}:
            continue
        text = p.read_text(encoding="utf-8", errors="ignore")
        for m in re.finditer(r"headers\.get\(\s*['\"](X-KKIRI-[A-Za-z0-9-]+)['\"]", text):
            read_headers.add(m.group(1).lower())
        for m in re.finditer(r"['\"](X-KKIRI-[A-Za-z0-9-]+)['\"]\s*:", text):
            sent_headers.add(m.group(1).lower())
        for m in re.finditer(r"headers\[['\"](X-KKIRI-[A-Za-z0-9-]+)['\"]\]\s*=", text):
            sent_headers.add(m.group(1).lower())

    assert sent_headers <= allowed, f"Frontend request headers blocked by CORS allow_headers: {sorted(sent_headers - allowed)}"
    assert read_headers <= exposed, f"Frontend response headers missing from CORS expose_headers: {sorted(read_headers - exposed)}"


def test_deep_coach_split_exports_intact() -> None:
    for attr in (
        "SupabaseShellGuard",
        "slice_highlight_mp3_bytes",
        "_load_runtime_config",
        "_build_coaching_prompt",
        "build_deep_coach_anchor",
        "verify_and_repair_coaching",
    ):
        assert hasattr(deep_coach, attr), f"deep_coach missing expected symbol: {attr}"


def test_deep_coach_verifier_covers_all_sound_doctor_modules() -> None:
    kb = json.loads((AI_DIR / "doctor_qa_kb.json").read_text(encoding="utf-8"))
    kb_modules = {k for k in (kb.get("defect_modules") or {}).keys() if re.match(r"^M\d{2}_", k)}
    assert len(kb_modules) >= 18
    missing = sorted(kb_modules - set(deep_coach_verifier._MODULE_SPECS.keys()))
    assert not missing, f"deep_coach_verifier._MODULE_SPECS missing Sound Doctor modules: {missing}"


def test_single_analyzer_to_mix_enriches_48k_lossy_and_physical_diagnostics(tmp_path: Path) -> None:
    """Passing a `/api/predict`-style payload (without 48kHz spectral_lossy) must still run 48kHz diagnostics & lock Air boost."""
    import soundfile as sf
    import mix_dsp_engine

    sr = 48000
    dur = 4.0
    t = np.linspace(0.0, dur, int(sr * dur), endpoint=False, dtype=np.float32)
    rng = np.random.default_rng(7)
    # Broadband mix restricted strictly below 12 kHz (simulating lossy MP3/AI audio transcoded into .wav)
    raw = (
        0.06 * np.sin(2.0 * np.pi * 110.0 * t)
        + 0.05 * np.sin(2.0 * np.pi * 1000.0 * t)
        + 0.04 * np.sin(2.0 * np.pi * 10500.0 * t)
        + 0.02 * np.sin(2.0 * np.pi * 11500.0 * t)
        + 0.003 * rng.standard_normal(t.size).astype(np.float32)
    )
    from scipy import signal

    sos_lp = signal.butter(8, 12000.0, btype="low", fs=sr, output="sos")
    y_mono = signal.sosfilt(sos_lp, raw).astype(np.float32)
    wav_path = tmp_path / "transcoded_ai_track.wav"
    sf.write(str(wav_path), np.vstack([y_mono, y_mono]).T, sr, subtype="PCM_16")

    # /api/predict payload omits spectral_lossy / psd_tilt_db_oct / sub_25hz_rel_db
    predict_like_payload = {
        "detected_genre": "pop",
        "is_instrumental": False,
        "studio_metering": {
            "loudness_standard": {"integrated_lufs": -12.0, "lra_lu": 6.0},
            "true_peak": {"true_peak_dbtp": -1.5},
            "stereo_phase": {"phase_correlation": 0.9, "low_120hz_side_pct": 1.0, "low_120hz_phase_corr": 0.95},
            "mix_separation_proxy": {"vocal_to_mud_db": 0.5, "center_vocal_focus_db": 4.0, "transient_punch_db": 10.0},
            "tonal_corridor": {"bands": {"air_6000_14000": {"delta_db": -6.0}}},
            "source_is_lossy": False,
        },
        "extracted_features": {
            "tempo": 120.0,
            "spectral_profile": {
                "low_mud_pct": 22.0,
                "crest_factor_db": 10.0,
                "stereo_width_pct": 25.0,
            },
        },
    }

    prev = mix_dsp_engine.render_mix_preview(
        str(wav_path),
        analysis_payload=predict_like_payload,
        intensity="standard",
        file_name="transcoded_ai_track.wav",
        skip_before=True,
        force_preview=True,
    )
    recipe = prev["recipe"]
    assert recipe["spectral_lossy"] is True
    assert recipe["source_is_lossy"] is True
    assert float(recipe["air_gain_db"]) == 0.0


def test_direct_mix_preview_to_full_anchors_target_lufs_to_full_track(tmp_path: Path) -> None:
    """Direct upload 30s chorus preview must NOT force +3~6 dB boost onto a quieter full-track render."""
    import soundfile as sf
    import mix_dsp_engine

    sr = 48000
    t_seg = np.linspace(0.0, 20.0, int(sr * 20.0), endpoint=False, dtype=np.float32)
    quiet = 0.025 * np.sin(2.0 * np.pi * 220.0 * t_seg) + 0.02 * np.sin(2.0 * np.pi * 880.0 * t_seg)
    loud = 0.25 * np.sin(2.0 * np.pi * 220.0 * t_seg) + 0.20 * np.sin(2.0 * np.pi * 880.0 * t_seg)
    # 20s quiet verse + 20s loud chorus (center 30s highlight leans toward the loud chorus)
    full_mono = np.concatenate([quiet, loud]).astype(np.float32)
    y_full = np.vstack([full_mono, full_mono * 0.96])

    wav_path = tmp_path / "dynamic_verse_chorus.wav"
    sf.write(str(wav_path), y_full.T, sr, subtype="PCM_24")

    full_in_lufs = mix_dsp_engine._compute_lufs_streaming(y_full)
    prev = mix_dsp_engine.render_mix_preview(
        str(wav_path),
        analysis_payload=None,
        intensity="standard",
        highlight_offset=20.0,
        clip_seconds=18.0,
        file_name="dynamic_verse_chorus.wav",
        skip_before=True,
        force_preview=True,
    )
    assert prev["recipe"]["_measured_on_clip"] is True

    _, _, _, metrics, _ = mix_dsp_engine.render_mix_full(
        str(wav_path),
        analysis_payload=None,
        intensity="standard",
        output_format="wav",
        file_name="dynamic_verse_chorus.wav",
        preview_id=prev["preview_id"],
    )
    assert abs(float(metrics["before"]["lufs"]) - full_in_lufs) <= 0.35
    assert abs(float(metrics["after"]["lufs"]) - full_in_lufs) <= 1.8, (
        f"Full-track render jumped toward loud chorus clip: in={full_in_lufs:.2f}, after={metrics['after']['lufs']:.2f}"
    )


def test_2track_handoff_with_vocal_only_hpf_still_cleans_beat_subsonic_and_submono() -> None:
    """When 2-track sends mid_hpf_hz=0 / side_hpf_hz=0 / vocal_hpf_hz=90, mastering must clean beat 18Hz rumble & sub-115Hz side."""
    sr = 48000
    dur = 4.0
    t = np.linspace(0.0, dur, int(sr * dur), endpoint=False, dtype=np.float64)
    # 18 Hz subsonic rumble + stereo 60 Hz side bass + musical mid content
    subsonic = 0.08 * np.sin(2.0 * np.pi * 18.0 * t)
    side_sub = 0.05 * np.sin(2.0 * np.pi * 60.0 * t)
    music = 0.09 * np.sin(2.0 * np.pi * 220.0 * t) + 0.06 * np.sin(2.0 * np.pi * 1200.0 * t)
    y_in = np.vstack([music + subsonic + side_sub, music + subsonic - side_sub]).astype(np.float32)

    y_mastered, _ = mastering_engine.process_master_dsp(
        y_in,
        style="balanced",
        intensity="standard",
        sr=sr,
        genre="hip-hop",
        mix_handoff={
            "already_mixed": True,
            "flow": "2track",
            "applied_filters": {"mid_hpf_hz": 0.0, "side_hpf_hz": 0.0, "vocal_hpf_hz": 90.0},
            "realized_spectral_deltas_db": {"mud_200_360_mean_db": -1.0},
        },
    )
    y_broken_legacy, _ = mastering_engine.process_master_dsp(
        y_in,
        style="balanced",
        intensity="standard",
        sr=sr,
        genre="hip-hop",
        mix_handoff={
            "already_mixed": True,
            "flow": "2track",
            "applied_filters": {"mid_hpf_hz": 90.0, "side_hpf_hz": 90.0},
            "realized_spectral_deltas_db": {"mud_200_360_mean_db": -1.0},
        },
    )

    mid_out = 0.5 * (y_mastered[0] + y_mastered[1])
    mid_broken = 0.5 * (y_broken_legacy[0] + y_broken_legacy[1])
    side_out = 0.5 * (y_mastered[0] - y_mastered[1])
    side_broken = 0.5 * (y_broken_legacy[0] - y_broken_legacy[1])

    from scipy import signal

    sos_music = signal.butter(4, 150.0, btype="high", fs=sr, output="sos")
    sos_25 = signal.butter(4, 25.0, btype="low", fs=sr, output="sos")
    mid_out_music = float(np.sqrt(np.mean(signal.sosfilt(sos_music, mid_out)[int(sr * 0.2):] ** 2))) + 1e-12
    mid_broken_music = float(np.sqrt(np.mean(signal.sosfilt(sos_music, mid_broken)[int(sr * 0.2):] ** 2))) + 1e-12
    sub_out_ratio = float(np.sqrt(np.mean(signal.sosfilt(sos_25, mid_out)[int(sr * 0.2):] ** 2))) / mid_out_music
    sub_broken_ratio = float(np.sqrt(np.mean(signal.sosfilt(sos_25, mid_broken)[int(sr * 0.2):] ** 2))) / mid_broken_music

    sos_100 = signal.butter(4, 100.0, btype="low", fs=sr, output="sos")
    side_out_ratio = float(np.sqrt(np.mean(signal.sosfilt(sos_100, side_out)[int(sr * 0.2):] ** 2))) / mid_out_music
    side_broken_ratio = float(np.sqrt(np.mean(signal.sosfilt(sos_100, side_broken)[int(sr * 0.2):] ** 2))) / mid_broken_music

    assert sub_out_ratio < sub_broken_ratio * 0.60, (
        f"Beat subsonic 18Hz ratio not lower than skipped legacy path: fixed={sub_out_ratio:.4f} vs legacy={sub_broken_ratio:.4f}"
    )
    assert side_out_ratio < side_broken_ratio * 0.70, (
        f"Beat sub-100Hz side ratio not tighter than weakened legacy path: fixed={side_out_ratio:.4f} vs legacy={side_broken_ratio:.4f}"
    )


def test_hub_economy_ai_mixing_and_mission_keys_parity(tmp_path: Path) -> None:
    """ai_backend.hub_economy must accept ai_mixing (2 shells) and emit newly_completed alongside already_completed."""
    import hub_economy

    svc = hub_economy.HubEconomyService(db_path=tmp_path / "ai_eco.sqlite3")
    with pytest.raises(hub_economy.EconomyError) as exc_info:
        svc.consume_feature("u-phase3", "ai_mixing")
    assert exc_info.value.status_code == 402

    m1 = svc.complete_mission("u-phase3", "attendance")
    assert m1["newly_completed"] is True
    assert m1["already_completed"] is False
    assert m1["shells_awarded"] == 1
    assert m1["awarded_shells"] == 1

    m1_dup = svc.complete_mission("u-phase3", "attendance")
    assert m1_dup["newly_completed"] is False
    assert m1_dup["already_completed"] is True

    m2 = svc.complete_mission("u-phase3", "single_analysis")
    assert m2["newly_completed"] is True
    assert svc.get_status("u-phase3")["mission_shells"] == 2

    spent = svc.consume_feature("u-phase3", "ai_mixing")
    assert spent["allowed"] is True
    assert spent["shells_spent"] == 2
    assert spent["economy"]["mission_shells"] == 0

    refunded = svc.refund_feature("u-phase3", "ai_mixing", shells_spent=2)
    assert refunded["refunded"] is True
    assert refunded["economy"]["mission_shells"] == 2


def test_sound_doctor_expected_gain_scales_with_real_breakdown_and_avoids_fake_pct() -> None:
    from scoring_engine import compute_studio_engine_b
    from sound_doctor import build_doctor_qa_context, generate_sound_doctor

    def _make_feats(lufs: float, tp_dbtp: float, crest_db: float, chorus_e: int = 60, intro_e: int = 38):
        feats = {
            "danceability": 0.50,
            "energy": 0.55,
            "loudness": lufs,
            "tempo": 120.0,
            "speechiness": 0.08,
            "acousticness": 0.15,
            "valence": 0.5,
            "key_name": "C Minor",
            "spectral_profile": {
                "sub_pct": 18.0,
                "low_mud_pct": 22.0,
                "mid_body_pct": 26.0,
                "presence_pct": 26.0,
                "air_pct": 8.0,
                "crest_factor_db": crest_db,
                "stereo_width_pct": 32,
                "kick_fund_hz": 62,
                "mud_peak_hz": 240,
                "boxy_peak_hz": 450,
                "harsh_peak_hz": 3200,
                "sibilance_peak_hz": 6800,
            },
            "studio_metering": {
                "loudness_standard": {"integrated_lufs": lufs, "lra_lu": 5.5, "short_term_max_lufs": lufs + 2.0},
                "true_peak": {"true_peak_dbtp": tp_dbtp},
                "stereo_phase": {
                    "phase_correlation": 0.78,
                    "min_phase_corr_1s": 0.60,
                    "low_120hz_side_pct": 8.0,
                    "low_120hz_phase_corr": 0.88,
                    "is_mono_source": False,
                },
                "mix_separation_proxy": {
                    "vocal_to_mud_db": 0.2,
                    "center_vocal_focus_db": 6.0,
                    "perc_to_harm_db": 0.0,
                    "transient_punch_db": 11.5,
                },
                "spectral_bands_ms": {
                    "air_10000_16000_pct": 4.5,
                    "sibilance_vs_vocal_db": -1.5,
                    "mud_vs_body_db": 0.5,
                },
            },
        }
        timeline = [
            {"energy": intro_e, "loudness": lufs - 3.0},
            {"energy": 56, "loudness": lufs - 0.5},
            {"energy": chorus_e, "loudness": lufs + 0.1},
            {"energy": 48, "loudness": lufs - 2.0},
        ]
        return feats, timeline

    target = {"loudness": -8.0, "bpm": 120, "energy": 0.72, "danceability": 0.70}

    mild_feats, mild_tl = _make_feats(lufs=-10.8, tp_dbtp=0.4, crest_db=11.4)
    sev_feats, sev_tl = _make_feats(lufs=-16.5, tp_dbtp=1.8, crest_db=12.6)

    mild_b, mild_bd = compute_studio_engine_b(mild_feats, mild_feats["studio_metering"], "pop", 70.0, is_lossy=False)
    sev_b, sev_bd = compute_studio_engine_b(sev_feats, sev_feats["studio_metering"], "pop", 70.0, is_lossy=False)

    assert "module_headroom_b" in mild_bd
    assert "module_headroom_b" in sev_bd
    assert sev_bd["module_headroom_b"]["M08_UNDER_LOUDNESS"] > mild_bd["module_headroom_b"]["M08_UNDER_LOUDNESS"]
    assert sev_bd["module_headroom_b"]["M16_TRUE_PEAK_CLIP"] > mild_bd["module_headroom_b"]["M16_TRUE_PEAK_CLIP"]

    sev_fb = generate_sound_doctor(
        sev_feats,
        sev_tl,
        "pop",
        target,
        clap_diag={"top_defect": "under_loudness", "clean_master_pct": 10.0},
        final_score=50.0,
        studio_metering=sev_feats["studio_metering"],
        is_lossy=False,
        sound_breakdown=sev_bd,
    )
    assert sev_fb
    for item in sev_fb:
        assert "%p" not in str(item.get("expected_gain") or "")

    # Ensure structural / non-score modules never emit fake %p even when selected
    struct_fb = generate_sound_doctor(
        mild_feats,
        mild_tl,
        "pop",
        target,
        clap_diag={"top_defect": "mud_low", "clean_master_pct": 25.0},
        final_score=62.0,
        studio_metering=mild_feats["studio_metering"],
        is_lossy=False,
        sound_breakdown=mild_bd,
    )
    for item in struct_fb:
        assert "%p" not in str(item.get("expected_gain") or "")

    # build_doctor_qa_context must preserve dynamic expected_gain over static doctor_qa_kb.json
    qa_ctx = build_doctor_qa_context(
        audio_feats=sev_feats,
        detected_genre="pop",
        chart_target=target,
        feedback_list=sev_fb,
        similar_tracks=[],
        engine_a_score=65.0,
        engine_b_score=sev_b,
        viral_hook={"label": "1:00 ~ 1:15", "viral_score": 80},
        final_score=58.0,
    )
    assert qa_ctx["spotlight_issue"]["expected_gain"] == sev_fb[0]["expected_gain"]
    assert "%p" not in qa_ctx["spotlight_issue"]["expected_gain"]
    fb_gain_by_mod = {x["module_id"]: x["expected_gain"] for x in sev_fb}
    for md in qa_ctx["matched_defects"]:
        assert md["expected_gain"] == fb_gain_by_mod[md["module_id"]]
        assert "%p" not in md["expected_gain"]

