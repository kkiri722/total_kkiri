"""Deterministic White-Box M/S Dynamic Mixing Recipe Builder.

Maps 1-track analysis output (`/api/predict` or quick lightweight metering)
directly to a bounded, artifact-safe 7-stage M/S Dynamic DSP recipe with
zero external API cost ($0).

Phase 1 / P0 Upgrade (AES/ITU-R calibrated):
  - Structural 3-mode separation (_MODE_SPEC: Polish / Balanced / Rescue)
  - Temporal-median 1/2-octave Spectral Tilt + Local Residual Prominence +
    2-8 Hz Vocal Syllable Modulation Index (distinguishes warm aesthetic vs mud)
  - Strict Priority & Conflict Lock Matrix (prevents spectral seesaw)
  - PLR-based Headroom Scaling (h_scale) + adaptive HPF order (0/1/2)
  - Extension-agnostic 13-21 kHz Spectral Cliff Lossy Detector
"""

from __future__ import annotations

from typing import Any

import numpy as np
from scipy import signal

import pro_dsp
from scoring_engine import is_lossy_filename

VALID_MIX_INTENSITIES = ("gentle", "standard", "strong")

_MODE_SPEC: dict[str, dict[str, Any]] = {
    "gentle": {
        "mode_name": "polish",
        "kappa": 0.72,
        "cap_scale": 0.78,
        "clean_bypass": 45.0,
        "allow_boxy": False,
        "allow_vp_mid_boost": False,
        "allow_narrow_width": False,
        "allow_transient": False,
        "mud_q_min": 2.00,
        "mud_cap": 1.20,
        "boxy_cap": 0.00,
        "harsh_cap": 1.80,
        "vp_mid_cap": 0.00,
        "vp_side_cap": 1.20,
        "deess_cap": 2.20,
        "air_pos_cap": 0.50,
        "air_neg_cap": -0.80,
        "silk_cap": 0.35,
        "narrow_width_cap": 0.00,
        "tr_att_cap": 0.00,
        "tr_sus_cap": 0.00,
        "side_hpf_min_pct": 14.0,
        "side_hpf_max_corr": 0.68,
        "side_hpf_max_hz": 100.0,
        "hpf_plr_bypass": 9.5,
        "hpf_plr_demote": 10.5,
        "deadzone_db": 3.2,
    },
    "standard": {
        "mode_name": "balanced",
        "kappa": 1.00,
        "cap_scale": 1.00,
        "clean_bypass": 68.0,
        "allow_boxy": True,
        "allow_vp_mid_boost": True,
        "allow_narrow_width": True,
        "allow_transient": True,
        "mud_q_min": 1.50,
        "mud_cap": 2.60,
        "boxy_cap": 1.40,
        "harsh_cap": 2.60,
        "vp_mid_cap": 1.60,
        "vp_side_cap": 2.20,
        "deess_cap": 3.20,
        "air_pos_cap": 1.40,
        "air_neg_cap": -1.20,
        "silk_cap": 0.80,
        "narrow_width_cap": 1.10,
        "tr_att_cap": 1.60,
        "tr_sus_cap": 0.80,
        "side_hpf_min_pct": 9.0,
        "side_hpf_max_corr": 0.75,
        "side_hpf_max_hz": 115.0,
        "hpf_plr_bypass": 0.0,
        "hpf_plr_demote": 8.5,
        "deadzone_db": 2.4,
    },
    "strong": {
        "mode_name": "rescue",
        "kappa": 1.25,
        "cap_scale": 1.18,
        "clean_bypass": 82.0,
        "allow_boxy": True,
        "allow_vp_mid_boost": True,
        "allow_narrow_width": True,
        "allow_transient": True,
        "mud_q_min": 1.35,
        "mud_cap": 3.80,
        "boxy_cap": 2.20,
        "harsh_cap": 3.40,
        "vp_mid_cap": 2.50,
        "vp_side_cap": 3.00,
        "deess_cap": 4.20,
        "air_pos_cap": 2.00,
        "air_neg_cap": -1.50,
        "silk_cap": 1.10,
        "narrow_width_cap": 1.50,
        "tr_att_cap": 2.40,
        "tr_sus_cap": 1.30,
        "side_hpf_min_pct": 7.0,
        "side_hpf_max_corr": 0.78,
        "side_hpf_max_hz": 125.0,
        "hpf_plr_bypass": 0.0,
        "hpf_plr_demote": 8.0,
        "deadzone_db": 1.8,
    },
}


def normalize_mix_intensity(raw: str | None) -> str:
    clean = str(raw or "standard").strip().lower()
    if clean in _MODE_SPEC:
        return clean
    aliases = {
        "soft": "gentle",
        "polish": "gentle",
        "원곡 보존": "gentle",
        "약하게": "gentle",
        "balanced": "standard",
        "표준": "standard",
        "표준 보정": "standard",
        "loud": "strong",
        "rescue": "strong",
        "적극 보정": "strong",
        "강하게": "strong",
    }
    return aliases.get(clean, "standard")


def _f(val: Any, default: float) -> float:
    try:
        if val is None or val == "":
            return float(default)
        out = float(val)
        return out if np.isfinite(out) else float(default)
    except Exception:
        return float(default)


def _opt_f(val: Any) -> float | None:
    try:
        if val is None or val == "":
            return None
        out = float(val)
        return out if np.isfinite(out) else None
    except Exception:
        return None


def _i(val: Any, default: int) -> int:
    try:
        if val is None or val == "":
            return int(default)
        return int(round(float(val)))
    except Exception:
        return int(default)


def _extract_physical_diagnostics_48k(y_mid_48k: np.ndarray, sr: int = 48000) -> dict[str, Any]:
    """Extract temporal-median 1/2-oct tilt, local humps, 2-8 Hz vocal mod, and 13-21 kHz lossy cliff."""
    y_seg = np.asarray(y_mid_48k, dtype=np.float64)
    if y_seg.ndim > 1:
        y_seg = np.mean(y_seg, axis=0)
    if len(y_seg) < 4096:
        return {
            "psd_tilt_db_oct": -3.5,
            "mud_hump_db": 0.0,
            "harsh_hump_db": 0.0,
            "vocal_mod_4hz": 0.05,
            "spectral_lossy": False,
            "lossy_onset_hz": 24000.0,
            "sub_25hz_rel_db": -30.0,
        }

    f, _, zxx = signal.stft(y_seg, fs=sr, nperseg=4096, noverlap=2048)
    power_tf = (np.abs(zxx) ** 2) + 1e-18
    p_med = np.median(power_tf, axis=1)

    # 1. Temporal-median 1/2-octave bands (15 centers from 80 Hz to ~10.2 kHz / 12.8 kHz span)
    centers = 80.0 * (2.0 ** (0.5 * np.arange(15)))
    half_factor = 2.0 ** 0.25
    band_db = np.zeros(len(centers), dtype=np.float64)
    x_oct = np.log2(centers / 1000.0)
    anchor_mask = np.ones(len(centers), dtype=bool)
    for idx, fc in enumerate(centers):
        lo = fc / half_factor
        hi = fc * half_factor
        m = (f >= lo) & (f <= hi)
        if np.any(m):
            band_db[idx] = 10.0 * np.log10(float(np.sum(p_med[m])) + 1e-18)
        else:
            band_db[idx] = -120.0
        if (170.0 <= fc <= 400.0) or (2000.0 <= fc <= 4800.0):
            anchor_mask[idx] = False

    if np.sum(anchor_mask) >= 3:
        a_slope, b_inter = np.polyfit(x_oct[anchor_mask], band_db[anchor_mask], 1)
    else:
        a_slope, b_inter = -0.5, float(np.median(band_db))

    psd_tilt_db_oct = float(np.clip(a_slope - 3.01, -9.0, 2.0))
    residuals = band_db - (a_slope * x_oct + b_inter)
    mud_mask = (centers >= 170.0) & (centers <= 400.0)
    harsh_mask = (centers >= 2000.0) & (centers <= 4800.0)
    mud_hump_db = float(np.clip(np.max(residuals[mud_mask]) if np.any(mud_mask) else 0.0, -4.0, 12.0))
    harsh_hump_db = float(np.clip(np.max(residuals[harsh_mask]) if np.any(harsh_mask) else 0.0, -4.0, 12.0))

    # 2. Vocal-band 2-8 Hz syllable modulation index (800 Hz - 4 kHz)
    sos_voc = signal.butter(2, [800.0, 4000.0], btype="band", fs=sr, output="sos")
    y_voc = signal.sosfilt(sos_voc, y_seg)
    hop_10ms = max(1, sr // 100)
    n_frames = len(y_voc) // hop_10ms
    if n_frames >= 32:
        env = np.sqrt(np.mean(y_voc[: n_frames * hop_10ms].reshape(n_frames, hop_10ms) ** 2, axis=1) + 1e-18)
        mean_e = float(np.mean(env)) + 1e-9
        win = np.hanning(n_frames)
        centered = (env - mean_e) * win
        spec_env = np.fft.rfft(centered)
        f_mod = np.fft.rfftfreq(n_frames, d=hop_10ms / float(sr))
        m_2_8 = (f_mod >= 2.0) & (f_mod <= 8.0)
        mod_energy = float(np.sqrt(np.sum(np.abs(spec_env[m_2_8]) ** 2))) if np.any(m_2_8) else 0.0
        # Normalized against FFT window energy scale
        vocal_mod_4hz = float(np.clip(mod_energy / (float(np.sum(win)) * mean_e + 1e-9), 0.0, 1.0))
    else:
        vocal_mod_4hz = 0.05

    # 3. 13-21 kHz Spectral Cliff Lossy Detector (500 Hz bands from 8 to 22 kHz)
    edges = np.arange(8000.0, 22000.0, 500.0)
    band_edges_db = np.full(len(edges), -120.0, dtype=np.float64)
    for i, f_lo in enumerate(edges):
        m = (f >= f_lo) & (f < f_lo + 500.0)
        if np.any(m):
            band_edges_db[i] = 10.0 * np.log10(float(np.median(p_med[m])) + 1e-18)

    ref_mask = (edges >= 10000.0) & (edges < 13000.0)
    l_ref = float(np.median(band_edges_db[ref_mask])) if np.any(ref_mask) else -60.0

    max_cliff_db = 0.0
    cliff_hz = 24000.0
    for i in range(len(edges) - 3):
        fc = float(edges[i])
        if 13000.0 <= fc <= 21000.0:
            drop_1500 = float(band_edges_db[i] - band_edges_db[i + 3])
            upper_med = float(np.median(band_edges_db[i + 3 :]))
            if (l_ref - upper_med) >= 18.0 and drop_1500 > max_cliff_db:
                max_cliff_db = drop_1500
                cliff_hz = fc

    ultra_mask = edges >= 19500.0
    ultra_drop_19_5k = l_ref - (float(np.median(band_edges_db[ultra_mask])) if np.any(ultra_mask) else l_ref)
    spectral_lossy = bool(
        (max_cliff_db >= 14.0 and cliff_hz <= 20500.0)
        or (ultra_drop_19_5k >= 32.0 and max_cliff_db >= 10.0)
    )

    lossy_onset_hz = 24000.0
    if spectral_lossy:
        for i, fc in enumerate(edges):
            if fc >= 13000.0 and band_edges_db[i] < (l_ref - 12.0):
                lossy_onset_hz = float(fc)
                break
        if lossy_onset_hz >= 23999.0:
            lossy_onset_hz = float(cliff_hz)

    # 4. Sub-25 Hz energy relative ratio
    tot_energy = float(np.sum(p_med[(f >= 20.0) & (f <= 20000.0)])) + 1e-18
    sub25_energy = float(np.sum(p_med[f < 25.0])) + 1e-18
    sub_25hz_rel_db = float(10.0 * np.log10(sub25_energy / tot_energy))

    return {
        "psd_tilt_db_oct": round(psd_tilt_db_oct, 2),
        "mud_hump_db": round(mud_hump_db, 2),
        "harsh_hump_db": round(harsh_hump_db, 2),
        "vocal_mod_4hz": round(vocal_mod_4hz, 4),
        "spectral_lossy": spectral_lossy,
        "lossy_onset_hz": round(lossy_onset_hz, 0),
        "sub_25hz_rel_db": round(sub_25hz_rel_db, 2),
    }


def _build_summary_actions(recipe: dict[str, Any]) -> list[str]:
    actions: list[str] = []
    mode_label = {
        "polish": "원곡 보존(Polish)",
        "balanced": "표준 보정(Balanced)",
        "rescue": "적극 보정(Rescue)",
    }.get(recipe.get("mode_name", "balanced"), "표준 보정")

    if recipe.get("mid_hpf_order", 0) == 0:
        actions.append(f"[{mode_label}] 고밀도·초저역 안정 트랙으로 저역 위상 보호를 위해 Mid 로우컷 바이패스")
    elif recipe.get("mid_hpf_order", 2) == 1:
        actions.append(
            f"[{mode_label}] 고밀도 음원 오버슈트 방지를 위해 1차 완만 로우컷({recipe['mid_hpf_hz']:.0f}Hz)으로 안전 강등"
        )
    if recipe["side_hpf_hz"] > 0.0:
        actions.append(
            f"저역 Side {recipe['side_hpf_hz']:.0f}Hz 로우컷으로 킥·베이스 모노 중심 고정"
        )
    if recipe.get("intentional_warm", 0.0) >= 0.55 and recipe["mud_max_cut_db"] > -0.35:
        actions.append("어두운 감성의 따뜻함 보호: 의도된 톤 훼손을 막기 위해 중저역 컷과 고역 부스트를 잠금")
    if recipe["mud_max_cut_db"] <= -0.35:
        actions.append(
            f"Mid {recipe['mud_hz']}Hz 중저역 먹먹함 최대 {recipe['mud_max_cut_db']:.1f}dB 다이나믹 정리"
        )
    if recipe["boxy_max_cut_db"] <= -0.35:
        actions.append(
            f"Mid {recipe['boxy_hz']}Hz 통울림 최대 {recipe['boxy_max_cut_db']:.1f}dB 보조 정리"
        )
    if recipe["harsh_max_cut_db"] <= -0.35:
        actions.append(
            f"M/S {recipe['harsh_hz']}Hz 거친 중고역 피크 최대 {recipe['harsh_max_cut_db']:.1f}dB 동적 억제"
        )
    if recipe["is_instrumental"]:
        if recipe["inst_kick_boost_db"] >= 0.25 or recipe["inst_lead_gain_db"] != 0.0:
            actions.append(
                f"인스트루멘탈 모드: Mid 킥({recipe['kick_fund_hz']}Hz) +{recipe['inst_kick_boost_db']:.1f}dB · 리드 2.6kHz {recipe['inst_lead_gain_db']:+.1f}dB 보정"
            )
    else:
        if recipe["vp_mid_boost_db"] >= 0.25 or recipe["vp_side_duck_max_db"] <= -0.30:
            if recipe["vp_mid_boost_db"] >= 0.25:
                actions.append(
                    f"보컬 포켓({recipe['vp_hz']}Hz): Mid +{recipe['vp_mid_boost_db']:.1f}dB 전진 · 반주 Side 최대 {recipe['vp_side_duck_max_db']:.1f}dB 동적 공간 확보"
                )
            else:
                actions.append(
                    f"보컬 포켓({recipe['vp_hz']}Hz): 원곡 톤 유지(Mid +0dB) · 반주 Side만 최대 {recipe['vp_side_duck_max_db']:.1f}dB 비워 명료도 확보"
                )
    if recipe["deess_max_cut_db"] <= -0.45:
        actions.append(
            f"모음 대비 비율 디에서({recipe['sib_hz']}Hz) 치찰음 파열 최대 {recipe['deess_max_cut_db']:.1f}dB 억제"
        )
    if recipe["source_is_lossy"]:
        if recipe["silk_gain_db"] >= 0.20:
            actions.append(
                f"손실/대역폭 제한 보호: 12kHz+ 차단 유지 · 9.2kHz 실크 벨 +{recipe['silk_gain_db']:.1f}dB + {recipe['lossy_lpf_hz']:.0f}Hz LPF"
            )
        else:
            actions.append(
                f"대역폭 제한/손실 음원 보호({recipe['lossy_onset_hz']:.0f}Hz 컷오프 감지): 고역 부스트 0dB 잠금"
            )
    elif abs(recipe["air_gain_db"]) >= 0.20:
        actions.append(
            f"11.5kHz 에어 쉘프 {recipe['air_gain_db']:+.1f}dB (무손실 고역 광채 조율)"
        )
    if recipe.get("narrow_width_db", 0.0) >= 0.30:
        actions.append(
            f"좁은 스테레오 보완: 950Hz+ 고역 Side 공간감 +{recipe['narrow_width_db']:.1f}dB 확장"
        )
    if recipe["tr_attack_db"] >= 0.25 or recipe["tr_sustain_db"] <= -0.20:
        actions.append(
            f"트랜지언트 셰이퍼: 어택 {recipe['tr_attack_db']:+.1f}dB · 서스테인 {recipe['tr_sustain_db']:+.1f}dB 펀치 복원"
        )
    if not actions:
        actions.append("원곡 밸런스가 이미 매우 안정적이어서 위상·피크 안전망만 최소 개입합니다 (Do-No-Harm)")
    return actions


def build_mix_recipe(
    analysis_payload: dict[str, Any] | None = None,
    intensity: str = "standard",
    file_name: str | None = None,
) -> dict[str, Any]:
    """Deterministically map 1-track analysis output into a structurally mode-separated M/S mix recipe."""
    payload = analysis_payload if isinstance(analysis_payload, dict) else {}
    inten_k = normalize_mix_intensity(intensity)
    spec_cfg = _MODE_SPEC[inten_k]
    kappa = float(spec_cfg["kappa"])
    cap_scale = float(spec_cfg["cap_scale"])

    extracted = payload.get("extracted_features") if isinstance(payload.get("extracted_features"), dict) else {}
    sm = (
        payload.get("studio_metering")
        if isinstance(payload.get("studio_metering"), dict)
        else extracted.get("studio_metering")
    )
    if not isinstance(sm, dict):
        sm = {}
    spec = (
        extracted.get("spectral_profile")
        if isinstance(extracted.get("spectral_profile"), dict)
        else payload.get("spectral_profile")
    )
    if not isinstance(spec, dict):
        spec = {}

    ls = sm.get("loudness_standard") if isinstance(sm.get("loudness_standard"), dict) else {}
    tp = sm.get("true_peak") if isinstance(sm.get("true_peak"), dict) else {}
    sp = sm.get("stereo_phase") if isinstance(sm.get("stereo_phase"), dict) else {}
    mx = sm.get("mix_separation_proxy") if isinstance(sm.get("mix_separation_proxy"), dict) else {}
    bms = sm.get("spectral_bands_ms") if isinstance(sm.get("spectral_bands_ms"), dict) else {}
    tc = sm.get("tonal_corridor") if isinstance(sm.get("tonal_corridor"), dict) else {}
    tc_bands = tc.get("bands") if isinstance(tc.get("bands"), dict) else {}

    clap_diag = payload.get("clap_diag")
    if not isinstance(clap_diag, dict):
        clap_diag = (
            ((payload.get("dual_brain") or {}).get("right_brain_dl") or {}).get("clap_diag")
            if isinstance(payload.get("dual_brain"), dict)
            else {}
        )
    if not isinstance(clap_diag, dict):
        clap_diag = {}

    detected_genre = str(payload.get("detected_genre") or payload.get("genre") or "pop").strip().lower()
    is_instrumental = bool(payload.get("is_instrumental", False))
    ext_is_lossy = bool(
        sm.get("source_is_lossy")
        or is_lossy_filename(file_name or payload.get("original_file_name") or payload.get("file_name"))
    )

    # Extract CLAP defect probabilities on 0..1 scale
    prob_map: dict[str, float] = {}
    raw_all_probs = clap_diag.get("all_probs")
    if isinstance(raw_all_probs, dict):
        for k, v in raw_all_probs.items():
            prob_map[str(k)] = float(np.clip(_f(v, 0.0) / 100.0, 0.0, 1.0))
    top_defect = str(clap_diag.get("top_defect") or "")
    top_pct = _f(clap_diag.get("top_defect_pct"), 0.0)
    sec_defect = str(clap_diag.get("second_defect") or "")
    sec_pct = _f(clap_diag.get("second_defect_pct"), 0.0)
    if top_defect and top_defect not in prob_map:
        prob_map[top_defect] = float(np.clip(top_pct / 100.0, 0.0, 1.0))
    if sec_defect and sec_defect not in prob_map:
        prob_map[sec_defect] = float(np.clip(sec_pct / 100.0, 0.0, 1.0))

    clean_master_pct = _f(clap_diag.get("clean_master_pct"), 14.0)

    # Parse upstream 1-track diagnosis (sound_score + AI Sound Doctor warnings)
    dual_scores = payload.get("dual_scores") if isinstance(payload.get("dual_scores"), dict) else {}
    right_dl = (
        (payload.get("dual_brain") or {}).get("right_brain_dl")
        if isinstance(payload.get("dual_brain"), dict)
        else {}
    )
    sound_score = _opt_f(
        dual_scores.get("engine_b_score")
        if dual_scores.get("engine_b_score") is not None
        else (
            payload.get("engine_b_score")
            if payload.get("engine_b_score") is not None
            else (right_dl.get("score") if isinstance(right_dl, dict) else None)
        )
    )

    doctor_need_air = False
    doctor_need_presence = False
    doctor_need_mud = False
    doctor_need_harsh = False
    doctor_need_sib = False
    doctor_need_phase = False
    doctor_need_punch = False
    doctor_need_clip = False
    doctor_mix_issues: list[str] = []

    raw_feedback = payload.get("feedback")
    if isinstance(raw_feedback, list):
        for fb in raw_feedback:
            if not isinstance(fb, dict):
                continue
            status_str = str(fb.get("status") or "").strip().lower()
            prio_str = str(fb.get("priority") or "").strip().lower()
            mod_id = str(fb.get("module_id") or "").strip().upper()
            if status_str in ("good", "tip") or "유지" in prio_str or "제안" in prio_str:
                continue
            if mod_id in {
                "M05_NARROW_STEREO",
                "M07_OVER_COMPRESSED",
                "M08_UNDER_LOUDNESS",
                "M09_GAIN_CEILING",
                "M10_FLAT_CHORUS",
                "M11_WEAK_GROOVE",
                "M12_SUB_EXCESS",
                "M14_INTRO_HOOK",
                "M15_CHART_READY_STRENGTH",
                "M16_TRUE_PEAK_CLIP",
                "M18_INSTRUMENTAL_POCKET",
            }:
                continue
            cat_str = str(fb.get("category") or "").strip().lower()
            # Skip pure loudness / arrangement / groove / stereo-scale / true-peak modules so
            # mastering-only or codec overshoot warnings never force mix EQ/dynamics interventions.
            if any(
                k in cat_str
                for k in (
                    "모듈 07",
                    "모듈 08",
                    "모듈 09",
                    "모듈 10",
                    "모듈 11",
                    "모듈 12",
                    "모듈 14",
                    "모듈 15",
                    "모듈 16",
                    "표준 음압",
                    "마스터 출력",
                    "후렴구",
                    "기승전결",
                    "리듬 포켓",
                    "첫 5초",
                    "인트로",
                    "스테레오 스케일",
                    "와이드 스테레오",
                    "트루 피크",
                    "트루피크",
                    "클리핑",
                    "chorus",
                    "groove",
                    "intro",
                    "loudness alignment",
                    "output ceiling",
                    "true peak",
                    "clipping",
                    "stereo scale",
                )
            ):
                continue
            if mod_id in ("M13_AIR_DEFICIENCY", "M13_AIR_DEFICIT", "M17_AIR_DEFICIT") or any(
                k in cat_str for k in ("공기감", "air", "초고역", "10khz")
            ):
                doctor_need_air = True
                if "초고역 공기감 부족" not in doctor_mix_issues:
                    doctor_mix_issues.append("초고역 공기감 부족")
            if mod_id == "M01_MUD_LOW" or any(
                k in cat_str for k in ("먹먹", "mud", "저중역", "중저역")
            ):
                doctor_need_mud = True
                if "중저역 먹먹함" not in doctor_mix_issues:
                    doctor_mix_issues.append("중저역 먹먹함")
            if mod_id == "M04_SIBILANCE" or any(
                k in cat_str for k in ("치찰", "디에싱", "스파이크", "sibilan")
            ):
                doctor_need_sib = True
                if "치찰음 과다" not in doctor_mix_issues:
                    doctor_mix_issues.append("치찰음 과다")
            if mod_id == "M03_HARSH_HIGH" or any(
                k in cat_str for k in ("피로도", "거침", "거친", "harsh")
            ):
                doctor_need_harsh = True
                if "거친 중고역" not in doctor_mix_issues:
                    doctor_mix_issues.append("거친 중고역")
            if mod_id == "M02_VOCAL_BURIED" or (
                mod_id != "M04_SIBILANCE"
                and not any(k in cat_str for k in ("치찰", "디에싱", "스파이크", "sibilan"))
                and any(k in cat_str for k in ("보컬", "리드", "존재감", "포켓", "presence", "vocal"))
            ):
                doctor_need_presence = True
                if "보컬·리드 존재감 부족" not in doctor_mix_issues:
                    doctor_mix_issues.append("보컬·리드 존재감 부족")
            if mod_id in ("M17_LOW_MONO_PHASE", "M06_PHASE_RISK") or any(
                k in cat_str for k in ("위상", "모노", "phase")
            ):
                doctor_need_phase = True
                if "저역 스테레오 위상" not in doctor_mix_issues:
                    doctor_mix_issues.append("저역 스테레오 위상")
            if mod_id in ("M06_WEAK_TRANSIENT", "M18_TRANSIENT_SOFT") or any(
                k in cat_str for k in ("트랜지언트", "어택", "펀치", "transient", "punch")
            ):
                doctor_need_punch = True
                if "어택·펀치 부족" not in doctor_mix_issues:
                    doctor_mix_issues.append("어택·펀치 부족")

    gamma_clean = float(np.clip(1.0 - max(0.0, clean_master_pct - 35.0) / 50.0, 0.25, 1.00))
    if doctor_mix_issues or (sound_score is not None and sound_score < 68.0):
        gamma_clean = max(gamma_clean, 0.65)

    # Core metering signals
    in_lufs = _f(ls.get("integrated_lufs"), _f(extracted.get("loudness"), -12.0))
    in_tp_dbtp = _f(tp.get("true_peak_dbtp"), -1.0)
    phase_corr = _f(sp.get("phase_correlation"), 0.72)
    low_120_side_pct = _f(sp.get("low_120hz_side_pct"), 12.0)
    low_120_phase_corr = _f(sp.get("low_120hz_phase_corr"), 0.80)
    vocal_to_mud_db = _f(mx.get("vocal_to_mud_db"), 0.0)
    center_vocal_focus_db = _f(mx.get("center_vocal_focus_db"), 1.5)
    transient_punch_db = _f(mx.get("transient_punch_db"), 11.0)

    tempo = max(60.0, _f(extracted.get("tempo"), 118.0))
    low_mud_pct = _f(spec.get("low_mud_pct"), 28.0)
    crest_factor_db = _f(spec.get("crest_factor_db"), 10.2)
    stereo_width_pct = _f(spec.get("stereo_width_pct"), 32.0)
    harsh_prominence_db = _f(spec.get("harsh_prominence_db"), 0.0)
    kick_fund_hz = int(np.clip(_i(spec.get("kick_fund_hz"), 62), 45, 96))
    mud_peak_hz = int(np.clip(_i(bms.get("mud_peak_hz") or spec.get("mud_peak_hz"), 245), 180, 360))
    boxy_peak_hz = int(np.clip(_i(spec.get("boxy_peak_hz"), 450), 370, 580))
    harsh_peak_hz = int(np.clip(_i(spec.get("harsh_peak_hz"), 3250), 2100, 4500))
    sib_peak_hz = int(np.clip(_i(bms.get("sibilance_peak_hz") or spec.get("sibilance_peak_hz"), 6800), 5200, 9000))

    # Physical diagnostics (optional when built from quick_analyze_for_mixing or enriched /api/predict)
    psd_tilt_opt = _opt_f(spec.get("psd_tilt_db_oct"))
    mud_hump_opt = _opt_f(spec.get("mud_hump_db"))
    harsh_hump_opt = _opt_f(spec.get("harsh_hump_db"))
    vocal_mod_opt = _opt_f(spec.get("vocal_mod_4hz"))
    spectral_lossy = bool(spec.get("spectral_lossy", False))
    lossy_onset_hz = _f(spec.get("lossy_onset_hz"), 18000.0 if ext_is_lossy else 24000.0)
    sub_25hz_rel_db = _opt_f(spec.get("sub_25hz_rel_db"))
    air_pct_opt = _opt_f(spec.get("air_pct") if spec.get("air_pct") is not None else spec.get("high_air_pct"))

    source_is_lossy = bool(ext_is_lossy or spectral_lossy)

    mud_vs_body_db = _f(bms.get("mud_vs_body_db"), 0.5)
    sib_vs_vocal_db = _f(bms.get("sibilance_vs_vocal_db"), -4.5)
    sib_pct = _f(bms.get("sibilance_4500_8000_pct"), 8.5)

    def _band_delta(key: str) -> float:
        b = tc_bands.get(key)
        return _f(b.get("delta_db"), 0.0) if isinstance(b, dict) else 0.0

    delta_mud = _band_delta("bass_80_250") if "bass_80_250" in tc_bands else _band_delta("mud")
    delta_low_mid = _band_delta("low_mid_250_500")
    delta_pres = _band_delta("hi_mid_2000_6000") if "hi_mid_2000_6000" in tc_bands else _band_delta("presence")
    delta_air = _band_delta("air_6000_14000") if "air_6000_14000" in tc_bands else _band_delta("air")
    eff_delta_mud = max(delta_mud, delta_low_mid * 0.85)

    # P4. Intentional Warm / Dark Aesthetic Guard (separates warm aesthetic from real mud)
    _warm_genres = ("acoustic", "ballad", "indie", "jazz", "folk", "rnb", "r-n-b", "lofi")
    genre_warm = 0.55 if any(g in detected_genre for g in _warm_genres) else 0.0
    phys_warm_sparse = (
        0.45 * float(np.clip((crest_factor_db - 11.2) / 2.5, 0.0, 1.0))
        + 0.35 * float(np.clip((phase_corr - 0.86) / 0.10, 0.0, 1.0))
        + 0.25 * float(np.clip((center_vocal_focus_db - 12.0) / 5.0, 0.0, 1.0))
    )
    severe_bury_override = float(np.clip(1.0 - max(0.0, (-delta_pres - 4.5)) / 3.0, 0.20, 1.0))
    sparse_warm_factor = float(np.clip((genre_warm + phys_warm_sparse) * severe_bury_override, 0.0, 1.0))

    if psd_tilt_opt is not None and mud_hump_opt is not None:
        dark_tilt_score = float(np.clip((-4.1 - psd_tilt_opt) / 1.5, 0.0, 1.0))
        no_mud_hump_guard = float(np.clip((2.4 - mud_hump_opt) / 1.2, 0.0, 1.0))
        mod_val = vocal_mod_opt if vocal_mod_opt is not None else 0.05
        mod_healthy = float(np.clip((mod_val - 0.025) / 0.045, 0.0, 1.0))
        phys_warm_aesthetic = dark_tilt_score * no_mud_hump_guard * (0.5 + 0.5 * mod_healthy)
    else:
        phys_warm_aesthetic = 0.0
    intentional_warm = float(np.clip(max(phys_warm_aesthetic, 0.72 * sparse_warm_factor), 0.0, 1.0))

    # P2. PLR Headroom Scaling (h_scale) & Adaptive HPF Order (0/1/2)
    plr_lu = float(in_tp_dbtp - in_lufs)
    s_plr = float(np.clip((plr_lu - 6.8) / 4.2, 0.0, 1.0))
    s_lufs = float(np.clip((-9.0 - in_lufs) / 4.5, 0.0, 1.0))
    h_scale = float(np.clip(min(1.0, 0.55 * s_plr + 0.45 * s_lufs), 0.0, 1.0))
    headroom_tight = bool(plr_lu < 8.5 or in_lufs > -10.5)

    # 1. Adaptive M/S Bass HPF
    if sub_25hz_rel_db is not None and sub_25hz_rel_db <= -22.0:
        mid_hpf_order = 0
        mid_hpf_hz = 0.0
    elif inten_k == "gentle":
        if plr_lu < spec_cfg["hpf_plr_bypass"]:
            mid_hpf_order = 0
            mid_hpf_hz = 0.0
        else:
            mid_hpf_order = 1
            mid_hpf_hz = 20.0
    elif headroom_tight:
        mid_hpf_order = 1
        mid_hpf_hz = 20.0 if inten_k == "standard" else 22.0
    else:
        mid_hpf_order = 2
        mid_hpf_hz = float(np.clip(0.48 * kick_fund_hz, 26.0, 35.0))

    if low_120_side_pct > spec_cfg["side_hpf_min_pct"] or low_120_phase_corr < spec_cfg["side_hpf_max_corr"]:
        side_hpf_hz = float(
            np.clip(
                75.0
                + 1.8 * max(0.0, low_120_side_pct - spec_cfg["side_hpf_min_pct"])
                + 25.0 * max(0.0, spec_cfg["side_hpf_max_corr"] - low_120_phase_corr),
                80.0,
                spec_cfg["side_hpf_max_hz"],
            )
        )
    else:
        side_hpf_hz = 0.0
    if doctor_need_phase and side_hpf_hz == 0.0:
        # Conservative 85 Hz bass-mono floor: tightens sub-bass mono focus with near-zero tonal risk.
        side_hpf_hz = float(np.clip(85.0, 80.0, spec_cfg["side_hpf_max_hz"]))

    # 2. Mid Dynamic Mud & Boxy Cut
    mud_body_base = 2.2 + 1.4 * sparse_warm_factor
    voc_mud_base = -5.5 - 1.3 * sparse_warm_factor
    mud_hump_bonus = max(0.0, (mud_hump_opt or 0.0) - spec_cfg["deadzone_db"]) * 0.55
    e_mud = (
        0.55 * max(0.0, eff_delta_mud - 0.4)
        + 0.38 * max(0.0, mud_vs_body_db - mud_body_base)
        + 0.22 * max(0.0, voc_mud_base - vocal_to_mud_db)
        + 0.90 * prob_map.get("mud_low", 0.0)
        + mud_hump_bonus
    )
    mud_q = float(np.clip(max(spec_cfg["mud_q_min"], 1.35 + 0.15 * e_mud + 0.45 * sparse_warm_factor), 1.35, 2.5))
    mud_cap = min(spec_cfg["mud_cap"], max(0.6, spec_cfg["mud_cap"] - 1.10 * sparse_warm_factor))
    mud_max_cut_db = -float(np.clip(kappa * gamma_clean * 0.88 * e_mud, 0.0, mud_cap))
    if doctor_need_mud:
        mud_max_cut_db = min(mud_max_cut_db, -float(np.clip(0.90 * kappa, 0.0, mud_cap)))
    if clean_master_pct >= spec_cfg["clean_bypass"] and mud_max_cut_db > -0.45 and not doctor_need_mud:
        mud_max_cut_db = 0.0
    mud_thresh_db = float(
        np.clip(in_lufs + 10.0 * np.log10(max(low_mud_pct, 5.0) / 100.0) - 2.5, -36.0, -8.0)
    )
    mud_rel_ms = float(np.clip(6000.0 / tempo, 45.0, 110.0))

    if spec_cfg["allow_boxy"] and e_mud > 0.95 and abs(boxy_peak_hz - mud_peak_hz) >= 95:
        boxy_cap = min(spec_cfg["boxy_cap"], max(0.0, spec_cfg["boxy_cap"] - 0.70 * sparse_warm_factor))
        boxy_max_cut_db = -float(np.clip(kappa * gamma_clean * 0.45 * (e_mud - 0.65), 0.0, boxy_cap))
    else:
        boxy_max_cut_db = 0.0

    # 3. Dynamic Harshness Guard (M/S)
    harsh_hump_val = harsh_hump_opt if harsh_hump_opt is not None else 0.0
    e_harsh = (
        0.55 * max(0.0, delta_pres - 0.4)
        + 0.45 * max(0.0, harsh_prominence_db - 2.2)
        + 0.45 * max(0.0, harsh_hump_val - spec_cfg["deadzone_db"])
        + 2.20 * prob_map.get("harsh_high", 0.0)
    )
    harsh_cap = float(spec_cfg["harsh_cap"])
    harsh_max_cut_db = -float(np.clip(kappa * (0.5 + 0.5 * gamma_clean) * 0.90 * e_harsh, 0.0, harsh_cap))
    if doctor_need_harsh:
        # Gentle dynamic-only floor (-0.61 dB polish / -0.85 dB balanced / -1.06 dB rescue):
        # only ducks peaks above harsh_thresh_db so overall tone stays intact.
        # Do NOT force harsh_high_primary here, to avoid aggressive P3 conflict locks on borderline tracks.
        harsh_max_cut_db = min(harsh_max_cut_db, -float(np.clip(0.85 * kappa, 0.0, harsh_cap)))
    harsh_thresh_db = float(np.clip(in_lufs - 11.5, -38.0, -10.0))
    harsh_high_primary = bool(
        harsh_hump_val >= 2.5 or e_harsh >= 1.1 or (top_defect == "harsh_high" and e_harsh >= 0.45)
    )

    # 4. M/S Vocal Pocket vs Instrumental Branch
    if 2800 <= harsh_peak_hz <= 3900:
        vp_hz = min(2450, harsh_peak_hz - 700)
    elif 2000 <= harsh_peak_hz < 2800:
        vp_hz = max(3300, harsh_peak_hz + 700)
    else:
        vp_hz = 2750
    if sparse_warm_factor > 0.35:
        vp_hz = min(vp_hz, 2600)

    vp_mid_boost_db = 0.0
    vp_side_duck_max_db = 0.0
    vp_side_thresh_db = float(np.clip(in_lufs - 10.5, -38.0, -10.0))
    inst_kick_boost_db = 0.0
    inst_lead_gain_db = 0.0

    if not is_instrumental:
        e_voc = (
            0.48 * max(0.0, -delta_pres - 0.4)
            + 0.38 * max(0.0, 4.0 - center_vocal_focus_db)
            + 0.25 * max(0.0, voc_mud_base - vocal_to_mud_db)
            + 0.95 * prob_map.get("vocal_buried", 0.0)
        )
        if spec_cfg["allow_vp_mid_boost"]:
            mid_base_cap = spec_cfg["vp_mid_cap"] * (1.0 - 0.40 * sparse_warm_factor)
            vp_mid_boost_db = float(np.clip(kappa * gamma_clean * 0.85 * e_voc, 0.0, mid_base_cap))
        else:
            vp_mid_boost_db = 0.0

        width_scale = 0.35 if stereo_width_pct < 15.0 else (0.70 if stereo_width_pct < 22.0 else 1.0)
        side_cap = min(spec_cfg["vp_side_cap"], max(0.4, spec_cfg["vp_side_cap"] - 0.50 * sparse_warm_factor))
        vp_side_duck_max_db = -float(np.clip(kappa * gamma_clean * width_scale * 0.95 * e_voc, 0.0, side_cap))
        if doctor_need_presence and not harsh_high_primary:
            if spec_cfg["allow_vp_mid_boost"]:
                vp_mid_boost_db = max(
                    vp_mid_boost_db,
                    float(np.clip(0.85 * kappa, 0.0, spec_cfg["vp_mid_cap"])),
                )
            vp_side_duck_max_db = min(
                vp_side_duck_max_db,
                -float(np.clip(0.90 * kappa, 0.0, spec_cfg["vp_side_cap"])),
            )
        if (
            clean_master_pct >= spec_cfg["clean_bypass"]
            and vp_mid_boost_db < 0.45
            and not doctor_need_presence
        ):
            vp_mid_boost_db = 0.0
            vp_side_duck_max_db = 0.0
    else:
        kick_deficit = 1.0 if (transient_punch_db < 10.8 or prob_map.get("weak_transient", 0.0) >= 0.16) else 0.45
        inst_kick_boost_db = float(np.clip(kappa * gamma_clean * 0.95 * kick_deficit, 0.0, 1.2 * cap_scale))
        lead_raw = (-delta_pres * 0.45) if abs(delta_pres) > 0.6 else 0.55
        inst_lead_gain_db = float(np.clip(kappa * gamma_clean * lead_raw, -1.2, 1.5))
        if doctor_need_presence and not harsh_high_primary:
            inst_lead_gain_db = max(
                inst_lead_gain_db,
                float(np.clip(0.95 * kappa, 0.55, 1.5)),
            )

    # 5. Ratio-Based Sibilance De-Esser
    e_sib = (
        0.55 * max(0.0, sib_vs_vocal_db + 2.5)
        + 0.25 * max(0.0, sib_pct - 12.5)
        + 1.20 * prob_map.get("harsh_high", 0.0)
        + 0.28 * vp_mid_boost_db
    )
    lossy_sib_extra = 0.45 if (source_is_lossy and e_sib > 0.45) else 0.0
    deess_cap = float(spec_cfg["deess_cap"])
    deess_max_cut_db = -float(
        np.clip(kappa * (0.4 + 0.6 * gamma_clean) * 1.15 * e_sib + lossy_sib_extra, 0.0, deess_cap)
    )
    if clean_master_pct >= max(75.0, spec_cfg["clean_bypass"]) and not doctor_need_sib:
        deess_max_cut_db = max(deess_max_cut_db, -0.5)
    if doctor_need_sib:
        # Gentle ratio-gated dynamic de-ess floor (-0.72 dB polish / -1.00 dB balanced / -1.25 dB rescue):
        # engages only when sibilance spikes exceed the vowel ratio threshold.
        deess_max_cut_db = min(deess_max_cut_db, -float(np.clip(1.00 * kappa, 0.0, deess_cap)))
    deess_thresh_db = float(np.clip(in_lufs - 14.5, -42.0, -12.0))
    deess_ratio_thresh_db = -6.0 if inten_k != "strong" else -7.0

    # 6. Spectral Lossy / Air Shelf / Narrow Stereo Polish
    air_gain_db = 0.0
    air_side_ratio = 0.0
    silk_gain_db = 0.0
    lossy_lpf_hz = 0.0
    narrow_width_db = 0.0

    if source_is_lossy:
        if spectral_lossy and lossy_onset_hz <= 16500.0:
            lossy_lpf_hz = float(max(14500.0, lossy_onset_hz - 600.0))
            silk_gain_db = 0.0
        else:
            if spectral_lossy and lossy_onset_hz <= 19200.0:
                lossy_lpf_hz = float(min(18000.0, lossy_onset_hz - 500.0))
            else:
                lossy_lpf_hz = 18000.0
            silk_need = max(0.0, -delta_air - 0.8) * 0.42
            if delta_air > 0.5:
                silk_need = 0.0
            silk_warm_scale = 1.0 - 0.65 * sparse_warm_factor
            silk_gain_db = float(np.clip(kappa * gamma_clean * silk_warm_scale * silk_need, 0.0, spec_cfg["silk_cap"]))
            if (doctor_need_air or (air_pct_opt is not None and air_pct_opt < 4.5)) and not harsh_high_primary:
                silk_gain_db = max(
                    silk_gain_db,
                    float(np.clip(0.60 * kappa, 0.0, spec_cfg["silk_cap"])),
                )
            elif clean_master_pct >= spec_cfg["clean_bypass"]:
                silk_gain_db = 0.0
    else:
        air_raw = (-delta_air - 0.5) * 0.42 if delta_air < -0.5 else (-delta_air * 0.35 if delta_air > 1.0 else 0.0)
        air_gain_db = float(
            np.clip(kappa * gamma_clean * air_raw, spec_cfg["air_neg_cap"], spec_cfg["air_pos_cap"])
        )
        if (doctor_need_air or (air_pct_opt is not None and air_pct_opt < 4.5)) and not harsh_high_primary:
            air_gain_db = max(
                air_gain_db,
                float(np.clip(0.85 * kappa, 0.0, spec_cfg["air_pos_cap"])),
            )
        elif clean_master_pct >= spec_cfg["clean_bypass"]:
            air_gain_db = float(np.clip(air_gain_db, -0.2, 0.0 if inten_k == "gentle" else 0.2))
        air_side_ratio = 0.7 if (phase_corr >= 0.55 and abs(air_gain_db) > 0.15) else 0.0

    if (
        spec_cfg["allow_narrow_width"]
        and (not is_instrumental)
        and phase_corr >= 0.86
        and stereo_width_pct < 26.0
    ):
        width_need = (26.0 - stereo_width_pct) / 14.0
        narrow_width_db = float(
            np.clip(kappa * gamma_clean * min(1.0, width_need) * 1.15, 0.0, spec_cfg["narrow_width_cap"])
        )

    # 7. Differential Envelope Transient Shaper
    # Intentionally do NOT force a floor from doctor_need_punch (M06_WEAK_TRANSIENT):
    # M06 can fire on low-groove ballads where broadband transient boost would harm
    # vocals/acoustic instruments, so attack stays strictly driven by physical tr_att_need.
    tr_att_need = (
        0.55 * max(0.0, 10.8 - transient_punch_db)
        + 0.45 * max(0.0, 9.8 - crest_factor_db)
        + 2.40 * prob_map.get("weak_transient", 0.0)
        + 1.60 * prob_map.get("over_compressed", 0.0)
    )
    if spec_cfg["allow_transient"]:
        tr_sens = 1.20 if is_instrumental else 1.00
        tr_attack_db = float(
            np.clip(kappa * gamma_clean * tr_sens * 0.85 * tr_att_need, 0.0, spec_cfg["tr_att_cap"])
        )
        is_over_compressed = crest_factor_db < 8.5 or prob_map.get("over_compressed", 0.0) >= 0.20
        if is_over_compressed:
            sus_need = max(0.3, 8.8 - crest_factor_db) * 0.55 + 1.5 * prob_map.get("over_compressed", 0.0)
            tr_sustain_db = -float(
                np.clip(kappa * gamma_clean * 0.7 * sus_need, 0.0, spec_cfg["tr_sus_cap"])
            )
        else:
            tr_sustain_db = 0.0
    else:
        tr_attack_db = 0.0
        tr_sustain_db = 0.0

    # ------------------------------------------------------------------
    # Priority & Conflict Lock Matrix (P1 Lossy -> P7 Narrow Width)
    # ------------------------------------------------------------------
    # Polish mode clean-master strict bypass (safety net only)
    if inten_k == "gentle" and clean_master_pct >= spec_cfg["clean_bypass"]:
        mud_max_cut_db = 0.0
        boxy_max_cut_db = 0.0
        vp_mid_boost_db = 0.0
        vp_side_duck_max_db = 0.0
        air_gain_db = 0.0
        silk_gain_db = 0.0
        narrow_width_db = 0.0
        tr_attack_db = 0.0
        tr_sustain_db = 0.0

    # P3: Harsh / High Sibilance Conflict Locks
    if harsh_high_primary:
        vp_mid_boost_db = 0.0
        air_gain_db = min(0.0, air_gain_db)
        silk_gain_db = 0.0
        mud_max_cut_db = max(-1.2, mud_max_cut_db * 0.45)
        boxy_max_cut_db = max(-0.8, boxy_max_cut_db * 0.45)
        vp_side_duck_max_db = vp_side_duck_max_db * 0.65
        if abs(vp_hz - harsh_peak_hz) < 700:
            vp_hz = max(2100, harsh_peak_hz - 700) if harsh_peak_hz >= 2800 else min(3900, harsh_peak_hz + 700)
        narrow_width_db *= 0.40
        tr_attack_db *= 0.50
    elif e_sib >= 1.5:
        vp_mid_boost_db *= 0.50
        air_gain_db = min(0.0, air_gain_db)
        silk_gain_db = 0.0
        tr_attack_db *= 0.70

    # P4: Intentional Warm / Dark Aesthetic Locks
    if intentional_warm >= 0.55:
        if mud_hump_opt is not None and mud_hump_opt < 2.5:
            mud_max_cut_db = 0.0
            boxy_max_cut_db = 0.0
        if air_gain_db > 0.0:
            air_gain_db *= max(0.0, 1.0 - intentional_warm)
        if silk_gain_db > 0.0:
            silk_gain_db *= max(0.0, 1.0 - intentional_warm)
        vp_mid_boost_db *= max(0.0, 1.0 - 0.60 * intentional_warm)
        tr_attack_db *= 0.60

    # P2: Tight Headroom Scaling (h_scale)
    if headroom_tight or h_scale < 0.99:
        if air_gain_db > 0.0:
            air_gain_db *= h_scale
        if silk_gain_db > 0.0:
            silk_gain_db *= h_scale
        vp_mid_boost_db *= max(0.35, h_scale)
        narrow_width_db = 0.0 if plr_lu < 6.8 else (narrow_width_db * h_scale)
        tr_attack_db = 0.0 if plr_lu < 6.8 else (tr_attack_db * h_scale)

    # P1: Spectral Lossy Swirl Lock
    if spectral_lossy:
        narrow_width_db *= 0.60

    # P7: Phase / Over-Wide Lock
    if phase_corr < 0.55 or stereo_width_pct > 65.0:
        narrow_width_db = 0.0
        air_side_ratio = 0.0

    # Symmetric A/B reference trim for hot clipped masters (> -9.5 LUFS & > -1.0 dBTP)
    if in_lufs > -9.5 and in_tp_dbtp > -1.0:
        target_lufs = -9.5
        ab_ref_trim_db = round(target_lufs - in_lufs, 2)
    else:
        target_lufs = round(float(np.clip(in_lufs, -26.0, -7.5)), 2)
        ab_ref_trim_db = 0.0

    # Empirically calibrated 2-axis mix readiness (loudness/PLR x core mix defect need)
    # Includes instrumental lead/kick, air/silk recovery, and upstream 1-track Doctor warnings.
    core_mix_need_db = float(
        abs(mud_max_cut_db)
        + abs(boxy_max_cut_db)
        + abs(vp_mid_boost_db)
        + abs(vp_side_duck_max_db)
        + abs(inst_lead_gain_db)
        + abs(inst_kick_boost_db)
        + abs(air_gain_db)
        + abs(silk_gain_db)
        + 0.7 * abs(narrow_width_db)
        + 0.5 * abs(tr_attack_db)
        + (0.9 if side_hpf_hz > 0.0 else 0.0)
        + max(0.0, abs(harsh_max_cut_db) - 1.4)
    )
    if doctor_mix_issues or (sound_score is not None and sound_score < 68.0):
        core_mix_need_db = max(core_mix_need_db, 1.35)

    is_hot_loud = bool(in_lufs >= -10.5 or plr_lu <= 8.5)
    detected_issues: list[str] = list(doctor_mix_issues)

    def _add_issue(label: str) -> None:
        if label not in detected_issues:
            detected_issues.append(label)

    if mud_max_cut_db <= -0.5 or boxy_max_cut_db <= -0.5:
        _add_issue("중저역 먹먹함")
    if vp_mid_boost_db >= 0.4 or vp_side_duck_max_db <= -0.5:
        _add_issue("보컬 묻힘")
    if is_instrumental and inst_lead_gain_db >= 0.65:
        _add_issue("리드 존재감 부족")
    if air_gain_db >= 0.5 or silk_gain_db >= 0.45:
        _add_issue("초고역 공기감 부족")
    if harsh_max_cut_db <= -1.4:
        _add_issue("거친 중고역")
    if deess_max_cut_db <= -1.8:
        _add_issue("치찰음 과다")
    if side_hpf_hz > 0.0:
        _add_issue("저역 스테레오 번짐")

    if sound_score is not None and sound_score >= 74.0 and not doctor_mix_issues:
        hot_need_threshold = 2.2
    elif not doctor_mix_issues and (sound_score is None or sound_score >= 70.0):
        hot_need_threshold = 2.0
    else:
        hot_need_threshold = 1.2

    if is_hot_loud and core_mix_need_db < hot_need_threshold:
        readiness_status = "already_mastered_clean"
    elif is_hot_loud:
        readiness_status = "loud_but_unmixed"
    elif core_mix_need_db < 1.0:
        readiness_status = "clean_mix_needs_master"
    else:
        readiness_status = "needs_polish"

    mix_readiness = {
        "status": readiness_status,
        "is_hot_loud": is_hot_loud,
        "core_mix_need_db": round(core_mix_need_db, 2),
        "input_lufs": round(in_lufs, 2),
        "plr_lu": round(plr_lu, 2),
        "sound_score": round(sound_score, 1) if sound_score is not None else None,
        "has_doctor_mix_issues": bool(doctor_mix_issues),
        "detected_issues": detected_issues,
    }

    recipe: dict[str, Any] = {
        "intensity": inten_k,
        "mode_name": spec_cfg["mode_name"],
        "kappa": kappa,
        "gamma_clean": round(gamma_clean, 3),
        "sparse_warm_factor": round(sparse_warm_factor, 3),
        "intentional_warm": round(intentional_warm, 3),
        "clean_master_pct": round(clean_master_pct, 1),
        "detected_genre": detected_genre,
        "is_instrumental": is_instrumental,
        "source_is_lossy": source_is_lossy,
        "spectral_lossy": spectral_lossy,
        "lossy_onset_hz": round(lossy_onset_hz, 0),
        "plr_lu": round(plr_lu, 2),
        "h_scale": round(h_scale, 3),
        "tempo": round(tempo, 1),
        "kick_fund_hz": kick_fund_hz,
        "mid_hpf_hz": round(mid_hpf_hz, 1),
        "mid_hpf_order": int(mid_hpf_order),
        "side_hpf_hz": round(side_hpf_hz, 1),
        "mud_hz": mud_peak_hz,
        "mud_q": round(mud_q, 2),
        "mud_max_cut_db": round(mud_max_cut_db, 2),
        "mud_thresh_db": round(mud_thresh_db, 2),
        "mud_rel_ms": round(mud_rel_ms, 1),
        "boxy_hz": boxy_peak_hz,
        "boxy_max_cut_db": round(boxy_max_cut_db, 2),
        "harsh_hz": harsh_peak_hz,
        "harsh_max_cut_db": round(harsh_max_cut_db, 2),
        "harsh_thresh_db": round(harsh_thresh_db, 2),
        "vp_hz": int(vp_hz),
        "vp_mid_boost_db": round(vp_mid_boost_db, 2),
        "vp_side_duck_max_db": round(vp_side_duck_max_db, 2),
        "vp_side_thresh_db": round(vp_side_thresh_db, 2),
        "inst_kick_boost_db": round(inst_kick_boost_db, 2),
        "inst_lead_gain_db": round(inst_lead_gain_db, 2),
        "sib_hz": sib_peak_hz,
        "deess_max_cut_db": round(deess_max_cut_db, 2),
        "deess_thresh_db": round(deess_thresh_db, 2),
        "deess_ratio_thresh_db": float(deess_ratio_thresh_db),
        "air_gain_db": round(air_gain_db, 2),
        "air_side_ratio": round(air_side_ratio, 2),
        "silk_gain_db": round(silk_gain_db, 2),
        "narrow_width_db": round(narrow_width_db, 2),
        "lossy_lpf_hz": lossy_lpf_hz,
        "tr_attack_db": round(tr_attack_db, 2),
        "tr_sustain_db": round(tr_sustain_db, 2),
        "input_lufs": round(in_lufs, 2),
        "target_lufs": target_lufs,
        "ab_ref_trim_db": ab_ref_trim_db,
        "input_phase_correlation": round(phase_corr, 3),
        "mix_readiness": mix_readiness,
    }
    recipe["summary_actions"] = _build_summary_actions(recipe)
    return recipe


def enrich_analysis_with_physical_diagnostics_48k(
    analysis_payload: dict[str, Any],
    y_48k: np.ndarray,
    file_name: str | None = None,
) -> dict[str, Any]:
    """Attach 48kHz physical diagnostics (tilt/humps/vocal_mod/spectral_lossy/sub_25hz) to `/api/predict` payloads."""
    if not isinstance(analysis_payload, dict):
        return analysis_payload

    extracted = dict(analysis_payload.get("extracted_features") or {})
    if not extracted and isinstance(analysis_payload.get("studio_metering"), dict):
        # Partial synthetic metering stub (e.g., unit tests without extracted_features):
        # avoid synthesizing mud/tilt artifacts from a pure sine fixture.
        return analysis_payload

    spec = dict(extracted.get("spectral_profile") or {})
    if (
        spec.get("psd_tilt_db_oct") is not None
        and "spectral_lossy" in spec
        and spec.get("sub_25hz_rel_db") is not None
    ):
        return analysis_payload

    y_2ch = pro_dsp._normalize_channels_48k(y_48k, 48000)
    mid_seg = 0.5 * (y_2ch[0] + y_2ch[1]) if y_2ch.shape[0] >= 2 else y_2ch[0]
    n_seg = len(mid_seg)
    s0 = max(0, (n_seg // 2) - 48000 * 15) if n_seg > 48000 * 35 else 0
    s1 = min(n_seg, s0 + 48000 * 30)
    y_clip = mid_seg[s0:s1]

    phys_diag = _extract_physical_diagnostics_48k(y_clip, sr=48000)
    merged_spec = {**spec, **phys_diag}
    extracted["spectral_profile"] = merged_spec

    sm = dict(analysis_payload.get("studio_metering") or {})
    sm["source_is_lossy"] = bool(
        sm.get("source_is_lossy") or is_lossy_filename(file_name) or phys_diag.get("spectral_lossy")
    )

    return {
        **analysis_payload,
        "extracted_features": extracted,
        "studio_metering": sm,
    }


def quick_analyze_for_mixing(
    y_48k: np.ndarray,
    file_name: str | None = None,
    genre: str = "auto",
) -> dict[str, Any]:
    """Fast (~0.3s) standalone analysis fallback when user uploads directly in AI Mixing tab."""
    y_2ch = pro_dsp._normalize_channels_48k(y_48k, 48000)
    sm = pro_dsp.extract_studio_pro_metering(
        y_2ch.astype(np.float32),
        highlight_offset=0.0,
        sr_full=48000,
        include_hpss_and_structure=False,
    )
    ext_lossy = is_lossy_filename(file_name)

    # Quick 48kHz spectral peak extraction on middle 30s segment
    mid_seg = 0.5 * (y_2ch[0] + y_2ch[1]) if y_2ch.shape[0] >= 2 else y_2ch[0]
    n_seg = len(mid_seg)
    s0 = max(0, (n_seg // 2) - 48000 * 15) if n_seg > 48000 * 35 else 0
    s1 = min(n_seg, s0 + 48000 * 30)
    y_clip = mid_seg[s0:s1]

    phys_diag = _extract_physical_diagnostics_48k(y_clip, sr=48000)
    lossy = bool(ext_lossy or phys_diag["spectral_lossy"])
    sm["source_is_lossy"] = lossy

    f, _, zxx = signal.stft(y_clip, fs=48000, nperseg=4096, noverlap=2048)
    psd = np.mean(np.abs(zxx) ** 2, axis=1) + 1e-18
    tilt = np.power(np.maximum(f, 20.0) / 250.0, 0.72)
    w_psd = psd * tilt

    def _peak_hz(lo: float, hi: float, fb: int) -> int:
        m = (f >= lo) & (f <= hi)
        if not np.any(m):
            return fb
        sub_f = f[m]
        sub_p = w_psd[m]
        return int(round(float(sub_f[int(np.argmax(sub_p))])))

    rms = float(np.sqrt(np.mean(y_clip ** 2)) + 1e-9)
    peak_999 = float(np.percentile(np.abs(y_clip), 99.9) + 1e-9)
    crest_db = float(np.clip(20.0 * np.log10(peak_999 / rms), 3.5, 22.0))

    if y_2ch.shape[0] >= 2:
        m_w = 0.5 * (y_2ch[0, s0:s1] + y_2ch[1, s0:s1])
        s_w = 0.5 * (y_2ch[0, s0:s1] - y_2ch[1, s0:s1])
        width_pct = int(round(float(np.clip((np.sqrt(np.mean(s_w ** 2)) / (np.sqrt(np.mean(m_w ** 2)) + 1e-6)) * 100.0, 3.0, 95.0))))
    else:
        width_pct = 28

    # Real low_mud_pct + local harshness prominence from 48kHz PSD
    m_full = (f >= 20.0) & (f <= 16000.0)
    m_mud = (f >= 180.0) & (f <= 400.0)
    tot_p = float(np.sum(psd[m_full])) + 1e-18
    mud_pct_real = float(np.clip((float(np.sum(psd[m_mud])) / tot_p) * 100.0, 8.0, 55.0))

    p_pink = psd * np.maximum(f, 20.0)
    sm_pink = np.convolve(p_pink, np.ones(5) / 5.0, mode="same")
    hi_band = sm_pink[(f >= 2100.0) & (f <= 4400.0)]
    ref_lo = sm_pink[(f >= 700.0) & (f <= 1800.0)]
    ref_hi = sm_pink[(f >= 4600.0) & (f <= 6200.0)]
    if len(hi_band) and len(ref_lo) and len(ref_hi):
        pk_db = 10.0 * np.log10(float(np.percentile(hi_band, 90)) + 1e-18)
        ref_db = 10.0 * np.log10(0.65 * float(np.median(ref_lo)) + 0.35 * float(np.median(ref_hi)) + 1e-18)
        harsh_prom_db = round(float(np.clip(pk_db - ref_db, -6.0, 12.0)), 2)
    else:
        harsh_prom_db = 0.0

    bms = sm.get("spectral_bands_ms") or {}
    from scoring_engine import evaluate_tonal_corridor

    g_clean = (genre or "pop").strip().lower()
    if g_clean == "auto":
        g_clean = "pop"
    sm["tonal_corridor"] = evaluate_tonal_corridor(sm.get("tonal_balance_pink"), g_clean, is_lossy=lossy)

    # Heuristic lightweight defect tags + clean_master + instrumental detection
    mx_sep = sm.get("mix_separation_proxy") or {}
    voc_mud = _f(mx_sep.get("vocal_to_mud_db"), 0.0)
    center_voc_focus = _f(mx_sep.get("center_vocal_focus_db"), 2.0)
    mud_body = _f(bms.get("mud_vs_body_db"), 0.0)
    sib_pct_q = _f(bms.get("sibilance_4500_8000_pct"), 8.5)
    tc_b = (sm["tonal_corridor"] or {}).get("bands") or {}
    tc_abs_sum = sum(abs(_f((v or {}).get("delta_db"), 0.0)) for v in tc_b.values())

    est_instrumental = bool(
        phys_diag["vocal_mod_4hz"] < 0.018 and center_voc_focus < 1.0 and sib_pct_q < 6.5
    )

    if harsh_prom_db > 2.6 or phys_diag["harsh_hump_db"] >= 2.5:
        top_defect = "harsh_high"
        clean_est = 15.0
    elif mud_body > 3.6 or voc_mud < -7.0 or phys_diag["mud_hump_db"] >= 2.8:
        top_defect = "mud_low"
        clean_est = 15.0
    elif tc_abs_sum <= 1.2 and mud_body < 3.4 and voc_mud > -6.5 and sib_pct_q < 16.0:
        top_defect = "clean_master"
        clean_est = 30.0
    elif tc_abs_sum <= 2.4 and mud_body < 4.0 and harsh_prom_db <= 1.5:
        top_defect = "vocal_buried" if voc_mud < -5.5 else "clean_master"
        clean_est = 38.0
    else:
        top_defect = "mud_low" if mud_body > 2.8 else "vocal_buried"
        clean_est = 15.0

    return {
        "detected_genre": g_clean,
        "is_instrumental": est_instrumental,
        "studio_metering": sm,
        "extracted_features": {
            "tempo": 118.0,
            "spectral_profile": {
                "low_mud_pct": round(mud_pct_real, 1),
                "harsh_prominence_db": harsh_prom_db,
                "kick_fund_hz": _peak_hz(48.0, 96.0, 62),
                "mud_peak_hz": int(bms.get("mud_peak_hz") or _peak_hz(180.0, 360.0, 245)),
                "boxy_peak_hz": _peak_hz(370.0, 580.0, 450),
                "harsh_peak_hz": _peak_hz(2100.0, 4500.0, 3250),
                "sibilance_peak_hz": int(bms.get("sibilance_peak_hz") or _peak_hz(5200.0, 9000.0, 6800)),
                "crest_factor_db": round(crest_db, 1),
                "stereo_width_pct": width_pct,
                **phys_diag,
            },
        },
        "clap_diag": {
            "top_defect": top_defect,
            "top_defect_pct": 18.0,
            "clean_master_pct": clean_est,
            "all_probs": {
                "mud_low": 22.0 if top_defect == "mud_low" else 10.0,
                "harsh_high": 22.0 if top_defect == "harsh_high" else 8.0,
                "vocal_buried": 20.0 if top_defect == "vocal_buried" else 10.0,
                "clean_master": clean_est,
            },
        },
    }
