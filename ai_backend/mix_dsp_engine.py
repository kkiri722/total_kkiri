"""KKIRI AI MIX — Lightweight 5-Second Chunk Streaming White-Box M/S Dynamic DSP Engine.

Pure BSD/MIT NumPy/SciPy implementation (zero GPLv3 / zero external API cost):
  - Continuous-state 5s chunk streaming + 5s overlap-save chunked 4x True-Peak limiter
  - Parallel Constant-0dB-Peak BPF Dynamic EQ (time-invariant SOS + subblock gain)
  - Stage 3 M/S Harshness Guard (Mid + Side)
  - Mid-triggered Side Vocal Pocket Unmasking vs Instrumental branch
  - Broadband-to-Sibilance Ratio De-Esser & Spectral Lossy Silk Guard
  - Mono-compatibility guard on narrow stereo widening
  - Fused ITU-R BS.1770-4 K-weighted LUFS meter + clip-synced 30s A/B preview
"""

from __future__ import annotations

import base64
from concurrent.futures import ThreadPoolExecutor
import math
import subprocess
import time
from typing import Any

import numpy as np
import soundfile as sf
from scipy import ndimage, signal

import mastering_engine
import pro_dsp
from deep_coach import _resolve_ffmpeg_binary
from mix_recipe import build_mix_recipe, enrich_analysis_with_physical_diagnostics_48k

_SR = 48000
_CHUNK_FRAMES = _SR * 5       # 240,000 samples (5s streaming chunk)
_SUBBLOCK_H = 64              # 1.333 ms @ 48kHz (3750 blocks per 5s chunk)
_HOP_100MS = 4800             # 100 ms BS.1770-4 accumulation block

# ITU-R BS.1770-4 48kHz K-weighting biquad cascade
_K_STAGE1_SOS = np.array(
    [[1.53512485958697, -2.69169618940638, 1.19839281085285, 1.0, -1.69065929318241, 0.73248077421585]],
    dtype=np.float64,
)
_K_STAGE2_SOS = np.array(
    [[1.0, -2.0, 1.0, 1.0, -1.99004745483398, 0.99007225036621]],
    dtype=np.float64,
)
_K_TOTAL_SOS = np.vstack([_K_STAGE1_SOS, _K_STAGE2_SOS])


# ---------------------------------------------------------------------------
# RBJ Biquad & Butterworth Designers (48kHz float64 SOS)
# ---------------------------------------------------------------------------
def _sos_butter_hpf(order: int, fc: float, sr: int = _SR) -> np.ndarray:
    return signal.butter(order, float(np.clip(fc, 10.0, 0.45 * sr)), btype="high", fs=sr, output="sos")


def _sos_butter_lpf(order: int, fc: float, sr: int = _SR) -> np.ndarray:
    return signal.butter(order, float(np.clip(fc, 100.0, 0.48 * sr)), btype="low", fs=sr, output="sos")


def _sos_bpf0_peak(fc: float, q: float, max_gain_db: float, sr: int = _SR) -> np.ndarray:
    """Constant-0dB-Peak BPF algebraically equivalent to RBJ Peaking at midpoint A_nom."""
    w0 = 2.0 * math.pi * float(np.clip(fc, 20.0, 0.46 * sr)) / float(sr)
    cw = math.cos(w0)
    sw = math.sin(w0)
    a_nom = 10.0 ** (float(max_gain_db) / 80.0)
    q_eff = max(0.2, float(q) * a_nom)
    alpha = sw / (2.0 * q_eff)
    a0 = 1.0 + alpha
    return np.array(
        [[alpha / a0, 0.0, -alpha / a0, 1.0, (-2.0 * cw) / a0, (1.0 - alpha) / a0]],
        dtype=np.float64,
    )


def _sos_peaking(fc: float, gain_db: float, q: float, sr: int = _SR) -> np.ndarray:
    return mastering_engine._rbj_peaking_sos(float(sr), float(fc), float(gain_db), float(q))


def _sos_highshelf(fc: float, gain_db: float, slope: float = 0.7, sr: int = _SR) -> np.ndarray:
    return mastering_engine._rbj_highshelf_sos(float(sr), float(fc), float(gain_db), float(slope))


# ---------------------------------------------------------------------------
# Subblock Envelope Follower & Gain Computers (State Preserved Across Chunks)
# ---------------------------------------------------------------------------
def _subblock_rms(x: np.ndarray, hop: int = _SUBBLOCK_H) -> np.ndarray:
    n = len(x)
    n_blk = (n + hop - 1) // hop
    pad = n_blk * hop - n
    xp = np.pad(x, (0, pad), mode="constant") if pad > 0 else x
    return np.sqrt(np.mean(xp.reshape(n_blk, hop) ** 2, axis=1) + 1e-24)


def _smooth_env_blocks(
    rms_blk: np.ndarray,
    att_ms: float,
    rel_ms: float,
    env_init: float = 0.0,
    hop: int = _SUBBLOCK_H,
    sr: int = _SR,
) -> tuple[np.ndarray, float]:
    n_blk = len(rms_blk)
    if n_blk == 0:
        return rms_blk, env_init
    a_att = math.exp(-float(hop) / max(1e-6, (att_ms * 1e-3) * sr))
    a_rel = math.exp(-float(hop) / max(1e-6, (rel_ms * 1e-3) * sr))
    b_att = 1.0 - a_att
    b_rel = 1.0 - a_rel
    out = np.empty(n_blk, dtype=np.float64)
    e = float(env_init)
    for i in range(n_blk):
        r = float(rms_blk[i])
        if r > e:
            e = a_att * e + b_att * r
        else:
            e = a_rel * e + b_rel * r
        out[i] = e
    return out, e


def _soft_knee_gr_db(
    env_blk: np.ndarray,
    thresh_db: float,
    ratio: float,
    knee_db: float,
    max_cut_db: float,
) -> np.ndarray:
    """Giannoulis et al. (JAES 2012) vectorized soft-knee downward gain reduction in dB (<= 0)."""
    if max_cut_db >= -0.02 or len(env_blk) == 0:
        return np.zeros(len(env_blk), dtype=np.float64)
    lvl_db = 20.0 * np.log10(env_blk + 1e-12)
    dl = lvl_db - float(thresh_db)
    half_w = 0.5 * max(0.5, float(knee_db))
    slope = 1.0 - 1.0 / max(1.05, float(ratio))

    gr = np.zeros_like(dl)
    knee_mask = (dl > -half_w) & (dl < half_w)
    over_mask = dl >= half_w
    if np.any(knee_mask):
        v = dl[knee_mask] + half_w
        gr[knee_mask] = -slope * (v * v) / (2.0 * max(0.5, float(knee_db)))
    if np.any(over_mask):
        gr[over_mask] = -slope * dl[over_mask]
    return np.maximum(float(max_cut_db), gr)


def _interp_blocks_to_samples(
    vals_blk: np.ndarray,
    n_samples: int,
    last_tail: float,
    hop: int = _SUBBLOCK_H,
) -> tuple[np.ndarray, float]:
    """Linearly interpolate block-rate gain values cleanly to n_samples with zero step zips."""
    n_blk = len(vals_blk)
    if n_blk == 0 or n_samples == 0:
        return np.ones(n_samples, dtype=np.float64), last_tail
    x_knots = np.concatenate([[0.0], (np.arange(n_blk, dtype=np.float64) + 0.5) * hop])
    y_knots = np.concatenate([[last_tail], vals_blk])
    t = np.arange(n_samples, dtype=np.float64)
    out = np.interp(t, x_knots, y_knots)
    return out, float(vals_blk[-1])


# ---------------------------------------------------------------------------
# Streaming Fused BS.1770-4 K-Weighted LUFS & 5s Overlap-Save 4x True-Peak Limiter
# ---------------------------------------------------------------------------
def _integrate_100ms_powers_to_lufs(hop_powers: list[float]) -> float:
    if not hop_powers:
        return -70.0
    p_arr = np.asarray(hop_powers, dtype=np.float64)
    if len(p_arr) >= 4:
        csum = np.concatenate([[0.0], np.cumsum(p_arr)])
        blk_p = (csum[4:] - csum[:-4]) / 4.0
    else:
        blk_p = np.array([float(np.mean(p_arr))], dtype=np.float64)
    blk_lufs = -0.691 + 10.0 * np.log10(np.maximum(blk_p, 1e-18))
    abs_mask = blk_lufs >= -70.0
    if not np.any(abs_mask):
        return -70.0
    gamma_abs = -0.691 + 10.0 * math.log10(max(float(np.mean(blk_p[abs_mask])), 1e-18))
    rel_mask = abs_mask & (blk_lufs >= (gamma_abs - 10.0))
    if not np.any(rel_mask):
        return round(gamma_abs, 3)
    return round(-0.691 + 10.0 * math.log10(max(float(np.mean(blk_p[rel_mask])), 1e-18)), 3)


def _compute_lufs_streaming(y_2ch: np.ndarray) -> float:
    n = y_2ch.shape[-1]
    if n < 480:
        return -70.0
    zi0 = np.zeros((2, 2), dtype=np.float64)
    zi1 = np.zeros((2, 2), dtype=np.float64)
    powers: list[float] = []
    for s in range(0, n, _CHUNK_FRAMES):
        e = min(n, s + _CHUNK_FRAMES)
        k0, zi0 = signal.sosfilt(_K_TOTAL_SOS, y_2ch[0, s:e], zi=zi0)
        k1, zi1 = signal.sosfilt(_K_TOTAL_SOS, y_2ch[1, s:e], zi=zi1)
        sum_sq = k0 * k0 + k1 * k1
        n_c = len(sum_sq)
        for hs in range(0, n_c, _HOP_100MS):
            he = min(n_c, hs + _HOP_100MS)
            if (he - hs) >= (_HOP_100MS // 4):
                powers.append(float(np.mean(sum_sq[hs:he])))
    return _integrate_100ms_powers_to_lufs(powers)


def _chunked_4x_true_peak_limit(
    y_2ch: np.ndarray,
    ceiling_dbtp: float = -1.04,
    lookahead_ms: float = 2.0,
    rel_ms: float = 40.0,
    sr: int = _SR,
) -> tuple[np.ndarray, float]:
    """5-second overlap-save chunked 4x oversampled lookahead True-Peak safety limiter.

    Caps peak 4x oversampling buffer to ~14.6 MB regardless of track length while
    guaranteeing inter-sample peaks <= -1.00 dBTP without whole-track static trim.
    """
    n = y_2ch.shape[-1]
    if n == 0:
        return y_2ch, 0.0

    ceiling = 10.0 ** (float(ceiling_dbtp) / 20.0)
    chunk_frames = sr * 5
    ov = max(256, int(round(0.025 * sr)))  # 25 ms overlap on each boundary
    sr4 = sr * 4
    win = max(3, int(round(lookahead_ms * 1e-3 * sr4))) | 1
    hop4 = max(1, sr4 // 2000)
    sigma = max(1.0, 0.00035 * sr4)
    box_w = max(3, int(round(math.sqrt(4.0 * sigma * sigma + 1.0))) | 1)

    y_out = np.empty((2, n), dtype=np.float32)
    max_gr_db = 0.0

    for s in range(0, n, chunk_frames):
        e = min(n, s + chunk_frames)
        s_pad = max(0, s - ov)
        e_pad = min(n, e + ov)
        chunk = y_2ch[:, s_pad:e_pad].astype(np.float64)
        c_len = chunk.shape[-1]

        y4 = signal.resample_poly(chunk, up=4, down=1, axis=-1)
        n4 = y4.shape[-1]
        pk4 = np.maximum(np.abs(y4[0]), np.abs(y4[1]))
        pk_ahead = ndimage.maximum_filter1d(pk4, size=win, mode="nearest")

        n_blk = (n4 + hop4 - 1) // hop4
        pad4 = n_blk * hop4 - n4
        pk_pad = np.pad(pk_ahead, (0, pad4), mode="edge") if pad4 else pk_ahead
        pk_blk = pk_pad.reshape(n_blk, hop4).max(axis=1)

        req_gr_db = np.minimum(0.0, 20.0 * np.log10((ceiling + 1e-15) / (pk_blk + 1e-15)))
        gr_mag = -req_gr_db
        env_gr, _ = _smooth_env_blocks(gr_mag, att_ms=0.8, rel_ms=rel_ms, env_init=0.0, hop=hop4, sr=sr4)
        env_gr = np.maximum(gr_mag, env_gr)
        gain_blk = 10.0 ** (-env_gr / 20.0)

        t_blk = (np.arange(n_blk, dtype=np.float64) + 0.5) * hop4
        t_smp = np.arange(n4, dtype=np.float64)
        gain4 = np.interp(t_smp, t_blk, gain_blk)

        instant_safe = np.minimum(1.0, ceiling / (pk_ahead + 1e-15))
        gain4 = np.minimum(gain4, instant_safe)
        for _ in range(3):
            gain4 = ndimage.uniform_filter1d(gain4, size=box_w, mode="nearest")
        gain4 = np.minimum(gain4, instant_safe)

        y4_lim = y4 * gain4[np.newaxis, :]
        y_rec = signal.resample_poly(y4_lim, up=1, down=4, axis=-1)[:, :c_len]

        keep_l = s - s_pad
        keep_r = keep_l + (e - s)
        y_out[:, s:e] = np.clip(y_rec[:, keep_l:keep_r], -1.0, 1.0).astype(np.float32)

        b_l = max(0, (keep_l * 4) // hop4)
        b_r = min(len(env_gr), max(b_l + 1, (keep_r * 4) // hop4))
        if b_r > b_l:
            chunk_gr = round(float(-np.max(env_gr[b_l:b_r])), 2)
            max_gr_db = min(max_gr_db, chunk_gr)

    return y_out, max_gr_db


def _sparse_4x_true_peak_limit(
    y_2ch: np.ndarray,
    ceiling_dbtp: float = -1.04,
    lookahead_ms: float = 2.0,
    rel_ms: float = 40.0,
    sr: int = _SR,
) -> tuple[np.ndarray, float]:
    """Backward-compatible alias delegating to the overlap-save chunked 4x limiter."""
    return _chunked_4x_true_peak_limit(
        y_2ch, ceiling_dbtp=ceiling_dbtp, lookahead_ms=lookahead_ms, rel_ms=rel_ms, sr=sr
    )


def _clamp_narrow_width_for_mono(y_2ch: np.ndarray, narrow_w_db: float) -> float:
    """Prevent narrow_width_db from dragging stereo phase correlation below 0.45."""
    if narrow_w_db < 0.10 or y_2ch.shape[0] < 2 or y_2ch.shape[-1] < 256:
        return narrow_w_db
    n = y_2ch.shape[-1]
    s0 = max(0, (n // 2) - _SR * 15) if n > _SR * 30 else 0
    s1 = min(n, s0 + _SR * 30)
    l_s = y_2ch[0, s0:s1].astype(np.float64)
    r_s = y_2ch[1, s0:s1].astype(np.float64)
    m_s = 0.5 * (l_s + r_s)
    s_s = 0.5 * (l_s - r_s)
    m2 = float(np.mean(m_s * m_s)) + 1e-18
    s2 = float(np.mean(s_s * s_s)) + 1e-18
    k = 10.0 ** (narrow_w_db / 20.0)
    proj_corr = (m2 - (k * k) * s2) / (m2 + (k * k) * s2)
    if proj_corr >= 0.45:
        return narrow_w_db
    # Solve (m2 - k_max^2 * s2)/(m2 + k_max^2 * s2) = 0.45 -> k_max^2 = (0.55/1.45)*(m2/s2)
    k_max_sq = (0.55 / 1.45) * (m2 / s2)
    if k_max_sq <= 1.0:
        return 0.0
    max_db = 10.0 * math.log10(k_max_sq)
    return round(max(0.0, min(narrow_w_db, max_db)), 2)


# ---------------------------------------------------------------------------
# Core 7-Stage M/S Streaming Processor
# ---------------------------------------------------------------------------
def process_mix_48k(
    y_in_48k: np.ndarray,
    recipe: dict[str, Any],
    sr: int = _SR,
    bypass_output_limiter: bool = False,
    compute_before_after_metrics: bool = True,
) -> tuple[np.ndarray, dict[str, Any], dict[str, Any]]:
    """Apply the 7-stage M/S white-box dynamic mix recipe in 5-second streaming chunks."""
    t0 = time.perf_counter()
    y_norm = pro_dsp._normalize_channels_48k(y_in_48k, sr)
    if y_norm.shape[0] == 1:
        y_norm = np.vstack([y_norm, y_norm])
    n_total = y_norm.shape[-1]

    before_meter = (
        pro_dsp.extract_studio_pro_metering(y_norm.astype(np.float32), 0.0, sr_full=_SR, include_hpss_and_structure=False)
        if compute_before_after_metrics
        else None
    )

    # Stage 1: Adaptive order M/S Bass HPF (order 0/1/2)
    hpf_order = int(recipe.get("mid_hpf_order", 2))
    use_mid_hpf = hpf_order > 0 and recipe["mid_hpf_hz"] > 15.0
    sos_mid_hpf = _sos_butter_hpf(min(2, max(1, hpf_order)), recipe["mid_hpf_hz"]) if use_mid_hpf else None
    zi_mid_hpf = np.zeros((sos_mid_hpf.shape[0], 2), dtype=np.float64) if sos_mid_hpf is not None else None

    use_side_hpf = recipe["side_hpf_hz"] > 15.0
    sos_side_hpf = _sos_butter_hpf(2, recipe["side_hpf_hz"]) if use_side_hpf else None
    zi_side_hpf = np.zeros((sos_side_hpf.shape[0], 2), dtype=np.float64) if sos_side_hpf is not None else None

    # Stage 2: Mid mud + optional boxy dynamic BPF0
    use_mud = recipe["mud_max_cut_db"] <= -0.05
    sos_mud = _sos_bpf0_peak(recipe["mud_hz"], recipe["mud_q"], recipe["mud_max_cut_db"]) if use_mud else None
    zi_mud = np.zeros((1, 2), dtype=np.float64) if use_mud else None
    env_mud = 0.0
    tail_g_mud = 1.0

    use_boxy = recipe["boxy_max_cut_db"] <= -0.05
    sos_boxy = _sos_bpf0_peak(recipe["boxy_hz"], 2.0, recipe["boxy_max_cut_db"]) if use_boxy else None
    zi_boxy = np.zeros((1, 2), dtype=np.float64) if use_boxy else None
    env_boxy = 0.0
    tail_g_boxy = 1.0

    # Stage 3: M/S Harshness Dynamic Guard (Mid + gentler Side 0.65x)
    use_harsh = recipe["harsh_max_cut_db"] <= -0.05
    harsh_side_cap = round(float(recipe["harsh_max_cut_db"]) * 0.65, 2)
    sos_harsh_m = _sos_bpf0_peak(recipe["harsh_hz"], 2.2, recipe["harsh_max_cut_db"]) if use_harsh else None
    sos_harsh_s = _sos_bpf0_peak(recipe["harsh_hz"], 2.2, harsh_side_cap) if use_harsh else None
    zi_harsh_m = np.zeros((1, 2), dtype=np.float64) if use_harsh else None
    zi_harsh_s = np.zeros((1, 2), dtype=np.float64) if use_harsh else None
    env_harsh_m = 0.0
    env_harsh_s = 0.0
    tail_g_harsh_m = 1.0
    tail_g_harsh_s = 1.0

    # Stage 4: Vocal Pocket vs Instrumental Branch
    is_inst = bool(recipe["is_instrumental"])
    use_vp_mid = (not is_inst) and abs(recipe["vp_mid_boost_db"]) >= 0.05
    sos_vp_mid = _sos_peaking(recipe["vp_hz"], recipe["vp_mid_boost_db"], q=0.95) if use_vp_mid else None
    zi_vp_mid = np.zeros((1, 2), dtype=np.float64) if use_vp_mid else None

    use_vp_side = (not is_inst) and recipe["vp_side_duck_max_db"] <= -0.05
    sos_vp_sc = _sos_bpf0_peak(recipe["vp_hz"], 1.15, recipe["vp_side_duck_max_db"]) if use_vp_side else None
    sos_vp_side = _sos_bpf0_peak(recipe["vp_hz"], 1.15, recipe["vp_side_duck_max_db"]) if use_vp_side else None
    zi_vp_sc = np.zeros((1, 2), dtype=np.float64) if use_vp_side else None
    zi_vp_side = np.zeros((1, 2), dtype=np.float64) if use_vp_side else None
    env_vp_side = 0.0
    tail_g_vp_side = 1.0

    use_inst_kick = is_inst and abs(recipe["inst_kick_boost_db"]) >= 0.05
    sos_inst_kick = _sos_peaking(recipe["kick_fund_hz"], recipe["inst_kick_boost_db"], q=1.1) if use_inst_kick else None
    zi_inst_kick = np.zeros((1, 2), dtype=np.float64) if use_inst_kick else None

    use_inst_lead = is_inst and abs(recipe["inst_lead_gain_db"]) >= 0.05
    sos_inst_lead_m = _sos_peaking(2600.0, recipe["inst_lead_gain_db"], q=0.7) if use_inst_lead else None
    sos_inst_lead_s = _sos_peaking(2600.0, recipe["inst_lead_gain_db"], q=0.7) if use_inst_lead else None
    zi_inst_lead_m = np.zeros((1, 2), dtype=np.float64) if use_inst_lead else None
    zi_inst_lead_s = np.zeros((1, 2), dtype=np.float64) if use_inst_lead else None

    # Stage 5: Broadband-to-Sibilance Ratio De-Esser on Mid
    use_deess = recipe["deess_max_cut_db"] <= -0.05
    sos_deess = _sos_bpf0_peak(recipe["sib_hz"], 1.4, recipe["deess_max_cut_db"]) if use_deess else None
    sos_deess_body = signal.butter(2, [200.0, 3500.0], btype="band", fs=_SR, output="sos") if use_deess else None
    zi_deess = np.zeros((1, 2), dtype=np.float64) if use_deess else None
    zi_deess_body = np.zeros((sos_deess_body.shape[0], 2), dtype=np.float64) if sos_deess_body is not None else None
    env_deess_sib = 0.0
    env_deess_body = 0.0
    tail_g_deess = 1.0
    deess_ratio_thresh_db = float(recipe.get("deess_ratio_thresh_db", -6.0))

    # Stage 6: Lossless Air Shelf vs Lossy Silk Bell + LPF + Mono-Guarded Narrow Stereo Polish
    is_lossy = bool(recipe["source_is_lossy"])
    use_silk = is_lossy and abs(recipe["silk_gain_db"]) >= 0.05
    sos_silk_m = _sos_peaking(9200.0, recipe["silk_gain_db"], q=0.9) if use_silk else None
    sos_silk_s = _sos_peaking(9200.0, recipe["silk_gain_db"] * 0.65, q=0.9) if use_silk else None
    zi_silk_m = np.zeros((1, 2), dtype=np.float64) if use_silk else None
    zi_silk_s = np.zeros((1, 2), dtype=np.float64) if use_silk else None

    use_lossy_lpf = is_lossy and recipe["lossy_lpf_hz"] > 1000.0
    sos_lpf_m = _sos_butter_lpf(2, recipe["lossy_lpf_hz"]) if use_lossy_lpf else None
    sos_lpf_s = _sos_butter_lpf(2, recipe["lossy_lpf_hz"]) if use_lossy_lpf else None
    zi_lpf_m = np.zeros((sos_lpf_m.shape[0], 2), dtype=np.float64) if use_lossy_lpf else None
    zi_lpf_s = np.zeros((sos_lpf_s.shape[0], 2), dtype=np.float64) if use_lossy_lpf else None

    use_air = (not is_lossy) and abs(recipe["air_gain_db"]) >= 0.05
    sos_air_m = _sos_highshelf(11500.0, recipe["air_gain_db"], slope=0.68) if use_air else None
    use_air_s = use_air and abs(recipe["air_side_ratio"]) > 0.01
    sos_air_s = _sos_highshelf(11500.0, recipe["air_gain_db"] * recipe["air_side_ratio"], slope=0.68) if use_air_s else None
    zi_air_m = np.zeros((1, 2), dtype=np.float64) if use_air else None
    zi_air_s = np.zeros((1, 2), dtype=np.float64) if use_air_s else None

    narrow_w_db = _clamp_narrow_width_for_mono(y_norm, float(recipe.get("narrow_width_db", 0.0)))
    use_narrow_w = narrow_w_db >= 0.10
    sos_narrow_w = _sos_highshelf(950.0, narrow_w_db, slope=0.65) if use_narrow_w else None
    zi_narrow_w = np.zeros((1, 2), dtype=np.float64) if use_narrow_w else None

    # Stage 7: Differential-Envelope Transient Shaper Detector on Mid (200Hz-4.5kHz wideband BPF)
    tr_att = float(recipe["tr_attack_db"])
    tr_sus = float(recipe["tr_sustain_db"])
    use_tr = abs(tr_att) >= 0.05 or abs(tr_sus) >= 0.05
    sos_tr_bpf = _sos_bpf0_peak(1000.0, 0.48, 0.0) if use_tr else None
    zi_tr_bpf = np.zeros((1, 2), dtype=np.float64) if use_tr else None
    env_tr_fast = 0.0
    env_tr_slow = 0.0
    tail_g_tr = 1.0

    # Fused post-mix K-weighting LUFS accumulators
    zi_k0 = np.zeros((2, 2), dtype=np.float64)
    zi_k1 = np.zeros((2, 2), dtype=np.float64)
    lufs_hop_powers: list[float] = []

    # Realized dynamic GR trackers for mastering handoff
    mud_gr_hist: list[np.ndarray] = []
    boxy_gr_hist: list[np.ndarray] = []
    harsh_gr_hist: list[np.ndarray] = []
    vp_side_gr_hist: list[np.ndarray] = []
    deess_gr_hist: list[np.ndarray] = []

    y_out = np.empty((2, n_total), dtype=np.float32)

    for s in range(0, n_total, _CHUNK_FRAMES):
        e = min(n_total, s + _CHUNK_FRAMES)
        c_len = e - s
        l_ch = y_norm[0, s:e].astype(np.float64)
        r_ch = y_norm[1, s:e].astype(np.float64)
        mid = 0.5 * (l_ch + r_ch)
        side = 0.5 * (l_ch - r_ch)

        # 1. M/S Bass HPF
        if sos_mid_hpf is not None and zi_mid_hpf is not None:
            mid, zi_mid_hpf = signal.sosfilt(sos_mid_hpf, mid, zi=zi_mid_hpf)
        if sos_side_hpf is not None and zi_side_hpf is not None:
            side, zi_side_hpf = signal.sosfilt(sos_side_hpf, side, zi=zi_side_hpf)

        # 2. Mid Dynamic Mud & Boxy Cut
        if sos_mud is not None and zi_mud is not None:
            x_mud, zi_mud = signal.sosfilt(sos_mud, mid, zi=zi_mud)
            rms_b = _subblock_rms(x_mud)
            env_b, env_mud = _smooth_env_blocks(rms_b, att_ms=10.0, rel_ms=recipe["mud_rel_ms"], env_init=env_mud)
            gr_db = _soft_knee_gr_db(env_b, recipe["mud_thresh_db"], ratio=3.0, knee_db=4.0, max_cut_db=recipe["mud_max_cut_db"])
            mud_gr_hist.append(gr_db)
            g_blk = 10.0 ** (gr_db / 20.0)
            g_smp, tail_g_mud = _interp_blocks_to_samples(g_blk, c_len, tail_g_mud)
            mid = mid + (g_smp - 1.0) * x_mud

        if sos_boxy is not None and zi_boxy is not None:
            x_boxy, zi_boxy = signal.sosfilt(sos_boxy, mid, zi=zi_boxy)
            rms_b = _subblock_rms(x_boxy)
            env_b, env_boxy = _smooth_env_blocks(rms_b, att_ms=10.0, rel_ms=recipe["mud_rel_ms"], env_init=env_boxy)
            gr_db = _soft_knee_gr_db(env_b, recipe["mud_thresh_db"] - 1.5, ratio=2.6, knee_db=4.0, max_cut_db=recipe["boxy_max_cut_db"])
            boxy_gr_hist.append(gr_db)
            g_blk = 10.0 ** (gr_db / 20.0)
            g_smp, tail_g_boxy = _interp_blocks_to_samples(g_blk, c_len, tail_g_boxy)
            mid = mid + (g_smp - 1.0) * x_boxy

        # 3. M/S Dynamic Harshness Guard (Mid + Side)
        if sos_harsh_m is not None and zi_harsh_m is not None:
            x_harsh_m, zi_harsh_m = signal.sosfilt(sos_harsh_m, mid, zi=zi_harsh_m)
            rms_b = _subblock_rms(x_harsh_m)
            env_b, env_harsh_m = _smooth_env_blocks(rms_b, att_ms=3.0, rel_ms=45.0, env_init=env_harsh_m)
            gr_db = _soft_knee_gr_db(env_b, recipe["harsh_thresh_db"], ratio=3.2, knee_db=4.0, max_cut_db=recipe["harsh_max_cut_db"])
            harsh_gr_hist.append(gr_db)
            g_blk = 10.0 ** (gr_db / 20.0)
            g_smp, tail_g_harsh_m = _interp_blocks_to_samples(g_blk, c_len, tail_g_harsh_m)
            mid = mid + (g_smp - 1.0) * x_harsh_m

        if sos_harsh_s is not None and zi_harsh_s is not None and harsh_side_cap <= -0.05:
            x_harsh_s, zi_harsh_s = signal.sosfilt(sos_harsh_s, side, zi=zi_harsh_s)
            rms_bs = _subblock_rms(x_harsh_s)
            env_bs, env_harsh_s = _smooth_env_blocks(rms_bs, att_ms=3.0, rel_ms=45.0, env_init=env_harsh_s)
            gr_dbs = _soft_knee_gr_db(env_bs, recipe["harsh_thresh_db"] - 2.0, ratio=2.8, knee_db=4.0, max_cut_db=harsh_side_cap)
            g_blks = 10.0 ** (gr_dbs / 20.0)
            g_smps, tail_g_harsh_s = _interp_blocks_to_samples(g_blks, c_len, tail_g_harsh_s)
            side = side + (g_smps - 1.0) * x_harsh_s

        # 4. M/S Vocal Pocket (Mid-triggered Side Ducking) vs Instrumental Branch
        if sos_vp_side is not None and sos_vp_sc is not None and zi_vp_sc is not None and zi_vp_side is not None:
            x_vp_sc, zi_vp_sc = signal.sosfilt(sos_vp_sc, mid, zi=zi_vp_sc)
            rms_sc = _subblock_rms(x_vp_sc)
            env_sc, env_vp_side = _smooth_env_blocks(rms_sc, att_ms=6.0, rel_ms=75.0, env_init=env_vp_side)
            gr_db = _soft_knee_gr_db(env_sc, recipe["vp_side_thresh_db"], ratio=2.8, knee_db=4.0, max_cut_db=recipe["vp_side_duck_max_db"])
            vp_side_gr_hist.append(gr_db)
            g_blk = 10.0 ** (gr_db / 20.0)
            g_smp, tail_g_vp_side = _interp_blocks_to_samples(g_blk, c_len, tail_g_vp_side)
            x_vp_s, zi_vp_side = signal.sosfilt(sos_vp_side, side, zi=zi_vp_side)
            side = side + (g_smp - 1.0) * x_vp_s

        if sos_vp_mid is not None and zi_vp_mid is not None:
            mid, zi_vp_mid = signal.sosfilt(sos_vp_mid, mid, zi=zi_vp_mid)
        if sos_inst_kick is not None and zi_inst_kick is not None:
            mid, zi_inst_kick = signal.sosfilt(sos_inst_kick, mid, zi=zi_inst_kick)
        if sos_inst_lead_m is not None and sos_inst_lead_s is not None and zi_inst_lead_m is not None and zi_inst_lead_s is not None:
            mid, zi_inst_lead_m = signal.sosfilt(sos_inst_lead_m, mid, zi=zi_inst_lead_m)
            side, zi_inst_lead_s = signal.sosfilt(sos_inst_lead_s, side, zi=zi_inst_lead_s)

        # 5. Broadband-to-Sibilance Ratio De-Esser on Mid
        if sos_deess is not None and sos_deess_body is not None and zi_deess is not None and zi_deess_body is not None:
            x_sib, zi_deess = signal.sosfilt(sos_deess, mid, zi=zi_deess)
            x_body, zi_deess_body = signal.sosfilt(sos_deess_body, mid, zi=zi_deess_body)
            rms_sib = _subblock_rms(x_sib)
            rms_body = _subblock_rms(x_body)
            e_sib, env_deess_sib = _smooth_env_blocks(rms_sib, att_ms=1.5, rel_ms=35.0, env_init=env_deess_sib)
            e_body, env_deess_body = _smooth_env_blocks(rms_body, att_ms=5.0, rel_ms=60.0, env_init=env_deess_body)
            r_sib_db = 20.0 * np.log10((e_sib + 1e-9) / (e_body + 1e-9))
            sib_gate = (20.0 * np.log10(e_sib + 1e-12) > -45.0).astype(np.float64)
            gr_db = np.maximum(
                float(recipe["deess_max_cut_db"]),
                -0.75 * np.maximum(0.0, r_sib_db - deess_ratio_thresh_db) * sib_gate,
            )
            deess_gr_hist.append(gr_db)
            g_blk = 10.0 ** (gr_db / 20.0)
            g_smp, tail_g_deess = _interp_blocks_to_samples(g_blk, c_len, tail_g_deess)
            mid = mid + (g_smp - 1.0) * x_sib

        # 6. Lossless Air Shelf vs Lossy Silk Bell + LPF + Narrow Stereo Polish
        if sos_silk_m is not None and sos_silk_s is not None and zi_silk_m is not None and zi_silk_s is not None:
            mid, zi_silk_m = signal.sosfilt(sos_silk_m, mid, zi=zi_silk_m)
            side, zi_silk_s = signal.sosfilt(sos_silk_s, side, zi=zi_silk_s)
        if sos_lpf_m is not None and sos_lpf_s is not None and zi_lpf_m is not None and zi_lpf_s is not None:
            mid, zi_lpf_m = signal.sosfilt(sos_lpf_m, mid, zi=zi_lpf_m)
            side, zi_lpf_s = signal.sosfilt(sos_lpf_s, side, zi=zi_lpf_s)
        if sos_air_m is not None and zi_air_m is not None:
            mid, zi_air_m = signal.sosfilt(sos_air_m, mid, zi=zi_air_m)
        if sos_air_s is not None and zi_air_s is not None:
            side, zi_air_s = signal.sosfilt(sos_air_s, side, zi=zi_air_s)
        if sos_narrow_w is not None and zi_narrow_w is not None:
            side, zi_narrow_w = signal.sosfilt(sos_narrow_w, side, zi=zi_narrow_w)

        # 7. Differential-Envelope Transient Shaper (M/S linked gain)
        if sos_tr_bpf is not None and zi_tr_bpf is not None:
            x_tr, zi_tr_bpf = signal.sosfilt(sos_tr_bpf, mid, zi=zi_tr_bpf)
            rms_tr = _subblock_rms(x_tr)
            e_fast, env_tr_fast = _smooth_env_blocks(rms_tr, att_ms=1.2, rel_ms=18.0, env_init=env_tr_fast)
            e_slow, env_tr_slow = _smooth_env_blocks(rms_tr, att_ms=22.0, rel_ms=110.0, env_init=env_tr_slow)
            d_tr = 20.0 * np.log10((e_fast + 1e-9) / (e_slow + 1e-9))
            gate = np.clip((20.0 * np.log10(e_slow + 1e-12) + 60.0) / 12.0, 0.0, 1.0)
            g_tr_db = gate * (
                tr_att * np.tanh(np.maximum(d_tr, 0.0) / 6.0)
                + tr_sus * np.tanh(np.maximum(-d_tr, 0.0) / 6.0)
            )
            g_tr_blk = 10.0 ** (g_tr_db / 20.0)
            g_tr_smp, tail_g_tr = _interp_blocks_to_samples(g_tr_blk, c_len, tail_g_tr)
            mid = mid * g_tr_smp
            side = side * g_tr_smp

        # Recombine L/R
        l_out = mid + side
        r_out = mid - side

        # Accumulate K-weighted BS.1770-4 powers inside the chunk
        k0, zi_k0 = signal.sosfilt(_K_TOTAL_SOS, l_out, zi=zi_k0)
        k1, zi_k1 = signal.sosfilt(_K_TOTAL_SOS, r_out, zi=zi_k1)
        sq = k0 * k0 + k1 * k1
        for hs in range(0, c_len, _HOP_100MS):
            he = min(c_len, hs + _HOP_100MS)
            if (he - hs) >= (_HOP_100MS // 4):
                lufs_hop_powers.append(float(np.mean(sq[hs:he])))

        y_out[0, s:e] = l_out.astype(np.float32)
        y_out[1, s:e] = r_out.astype(np.float32)

    # Closed-loop LUFS matching + 5s Overlap-Save Chunked 4x True-Peak safety limiting
    target_lufs = float(recipe["target_lufs"])
    post_lufs = _integrate_100ms_powers_to_lufs(lufs_hop_powers)
    trim_db = float(np.clip(target_lufs - post_lufs, -9.0, 9.0))
    y_out *= np.float32(10.0 ** (trim_db / 20.0))

    max_lim_gr = 0.0
    if not bypass_output_limiter:
        y_out, max_lim_gr = _chunked_4x_true_peak_limit(
            y_out, ceiling_dbtp=-1.05, lookahead_ms=2.0, rel_ms=40.0
        )
        if max_lim_gr <= -0.15:
            lufs_after_lim = _compute_lufs_streaming(y_out)
            err_lu = target_lufs - lufs_after_lim
            if abs(err_lu) > 0.12:
                y_out *= np.float32(10.0 ** (float(np.clip(err_lu * 0.9, -2.0, 2.0)) / 20.0))
                y_out, lim2 = _chunked_4x_true_peak_limit(
                    y_out, ceiling_dbtp=-1.05, lookahead_ms=2.0, rel_ms=40.0
                )
                max_lim_gr = round(min(max_lim_gr, lim2), 2)
        # Strict post-check with pro_dsp 4x true-peak: re-limit softly instead of global volume drop
        tp_chk = float(pro_dsp._compute_true_peak(y_out)["true_peak_dbtp"])
        if tp_chk > -1.00:
            y_out, lim3 = _chunked_4x_true_peak_limit(
                y_out, ceiling_dbtp=-1.08, lookahead_ms=3.0, rel_ms=45.0
            )
            max_lim_gr = round(min(max_lim_gr, lim3), 2)
    else:
        # Ensure clean float32 headroom for direct mastering handoff
        peak_val = float(np.max(np.abs(y_out))) if n_total > 0 else 0.0
        if peak_val > 0.99:
            y_out = y_out * np.float32(0.98 / peak_val)

    def _agg_gr(chunks: list[np.ndarray]) -> tuple[float, float]:
        if not chunks:
            return 0.0, 0.0
        arr = np.concatenate(chunks)
        if len(arr) == 0:
            return 0.0, 0.0
        return round(float(np.mean(arr)), 2), round(float(np.percentile(arr, 10)), 2)

    mud_mean, mud_p10 = _agg_gr(mud_gr_hist)
    boxy_mean, _ = _agg_gr(boxy_gr_hist)
    harsh_mean, harsh_p10 = _agg_gr(harsh_gr_hist)
    vp_side_mean, _ = _agg_gr(vp_side_gr_hist)
    deess_mean, deess_p10 = _agg_gr(deess_gr_hist)

    mix_handoff: dict[str, Any] = {
        "already_mixed": True,
        "flow": "1track",
        "mix_intensity": recipe["intensity"],
        "detected_genre": recipe["detected_genre"],
        "is_instrumental": is_inst,
        "source_is_lossy": is_lossy,
        "bypassed_mix_output_limiter": bool(bypass_output_limiter),
        "applied_filters": {
            "mid_hpf_hz": recipe["mid_hpf_hz"],
            "mid_hpf_order": hpf_order,
            "side_hpf_hz": recipe["side_hpf_hz"],
        },
        "realized_spectral_deltas_db": {
            "mud_200_360_mean_db": mud_mean,
            "mud_200_360_p10_db": mud_p10,
            "boxy_370_580_mean_db": boxy_mean,
            "presence_mid_static_db": recipe["inst_lead_gain_db"] if is_inst else recipe["vp_mid_boost_db"],
            "presence_side_duck_mean_db": vp_side_mean,
            "harsh_cut_mean_db": harsh_mean,
            "harsh_cut_p10_db": harsh_p10,
            "deess_cut_mean_db": deess_mean,
            "deess_cut_p10_db": deess_p10,
            "air_mid_db": recipe["silk_gain_db"] if is_lossy else recipe["air_gain_db"],
            "air_side_db": round(
                (
                    recipe["silk_gain_db"] * 0.65
                    if is_lossy
                    else recipe["air_gain_db"] * recipe["air_side_ratio"]
                )
                + float(narrow_w_db),
                2,
            ),
        },
        "realized_dynamics": {
            "transient_attack_boost_db": recipe["tr_attack_db"],
            "transient_sustain_cut_db": recipe["tr_sustain_db"],
        },
    }

    after_meter = (
        pro_dsp.extract_studio_pro_metering(y_out, 0.0, sr_full=_SR, include_hpss_and_structure=False)
        if compute_before_after_metrics
        else None
    )
    elapsed_sec = round(time.perf_counter() - t0, 2)

    def _compact_meter(m: dict[str, Any] | None) -> dict[str, Any]:
        if not m:
            return {}
        return {
            "lufs": m["loudness_standard"]["integrated_lufs"],
            "lra": m["loudness_standard"]["lra_lu"],
            "true_peak_dbtp": m["true_peak"]["true_peak_dbtp"],
            "phase": m["stereo_phase"]["phase_correlation"],
            "sub_120hz_side_pct": m["stereo_phase"]["low_120hz_side_pct"],
            "vocal_pocket_db": m["mix_separation_proxy"].get("center_vocal_focus_db"),
            "vocal_vs_mud_db": m["mix_separation_proxy"]["vocal_to_mud_db"],
            "transient_punch_db": m["mix_separation_proxy"].get("transient_punch_db"),
        }

    if compute_before_after_metrics:
        before_compact = _compact_meter(before_meter)
        after_compact = _compact_meter(after_meter)
    else:
        after_lufs_light = round(_compute_lufs_streaming(y_out), 2)
        before_compact = {"lufs": round(float(recipe.get("input_lufs", target_lufs)), 2)}
        after_compact = {"lufs": after_lufs_light}

    metrics = {
        "intensity": recipe["intensity"],
        "mode_name": recipe.get("mode_name", "balanced"),
        "detected_genre": recipe["detected_genre"],
        "is_instrumental": is_inst,
        "source_is_lossy": is_lossy,
        "elapsed_sec": elapsed_sec,
        "target_lufs": target_lufs,
        "ab_ref_trim_db": recipe["ab_ref_trim_db"],
        "limiter_max_gr_db": max_lim_gr,
        "summary_actions": recipe["summary_actions"],
        "applied_deltas": mix_handoff["realized_spectral_deltas_db"],
        "applied_dynamics": mix_handoff["realized_dynamics"],
        "before": before_compact,
        "after": after_compact,
    }
    return y_out, metrics, mix_handoff


# ---------------------------------------------------------------------------
# Full-Track Decoder (soundfile first + ffmpeg pipe fallback for .m4a/.aac)
# ---------------------------------------------------------------------------
def _decode_audio_48k_stereo(source_audio_path: str) -> np.ndarray:
    try:
        data, sr_orig = sf.read(source_audio_path, dtype="float32", always_2d=True)
        y_2ch = data.T
        if int(sr_orig) != _SR:
            y_2ch = signal.resample_poly(y_2ch, up=_SR, down=int(sr_orig), axis=-1).astype(np.float32)
        if y_2ch.shape[0] == 1:
            y_2ch = np.vstack([y_2ch, y_2ch])
        elif y_2ch.shape[0] > 2:
            y_2ch = y_2ch[:2]
        return np.ascontiguousarray(y_2ch, dtype=np.float32)
    except Exception:
        ffmpeg_bin = _resolve_ffmpeg_binary()
        cmd = [
            ffmpeg_bin,
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            source_audio_path,
            "-vn",
            "-ar",
            str(_SR),
            "-ac",
            "2",
            "-f",
            "f32le",
            "pipe:1",
        ]
        res = subprocess.run(cmd, capture_output=True, timeout=90)
        if res.returncode != 0 or not res.stdout:
            raise RuntimeError("오디오 파일을 디코딩할 수 없습니다.")
        n_bytes = len(res.stdout) - (len(res.stdout) % 8)
        return np.frombuffer(res.stdout[:n_bytes], dtype="<f4").reshape(-1, 2).T.copy()


def _trim_clip_to_target_lufs(y_clip: np.ndarray, trim_db: float) -> np.ndarray:
    if abs(trim_db) < 0.05:
        return y_clip
    scaled = (y_clip.astype(np.float64) * (10.0 ** (trim_db / 20.0))).astype(np.float32)
    y_t, _ = _chunked_4x_true_peak_limit(
        scaled, ceiling_dbtp=-1.05, lookahead_ms=2.0, rel_ms=40.0
    )
    return y_t


def _render_mix_preview_payload_from_clip(
    y_clip: np.ndarray,
    offset_sec: float,
    total_sec: float,
    recipe: dict[str, Any],
    preview_id: str = "",
    skip_before: bool = False,
    force_preview: bool = True,
) -> dict[str, Any]:
    # P0 Fix: synchronize target_lufs & ab_ref_trim_db to the actual 30s highlight clip
    # so After is never dropped 2-3 LU below Before when full-track LUFS was quieter.
    clip_lufs = _compute_lufs_streaming(y_clip)
    clip_tp = float(pro_dsp._compute_true_peak(y_clip.astype(np.float32))["true_peak_dbtp"])
    if clip_lufs > -9.5 and clip_tp > -1.0:
        clip_target = -9.5
        clip_trim = round(clip_target - clip_lufs, 2)
    else:
        clip_target = round(float(np.clip(clip_lufs, -26.0, -7.5)), 2)
        clip_trim = 0.0

    base_readiness = recipe.get("mix_readiness") or {}
    core_mix_need_db = float(base_readiness.get("core_mix_need_db", 0.0))
    base_score = base_readiness.get("sound_score")
    base_has_doc_issues = bool(base_readiness.get("has_doctor_mix_issues", False))
    if base_score is not None and float(base_score) >= 74.0 and not base_has_doc_issues:
        hot_need_threshold = 2.2
    elif not base_has_doc_issues and (base_score is None or float(base_score) >= 70.0):
        hot_need_threshold = 2.0
    else:
        hot_need_threshold = 1.2
    clip_plr = round(clip_tp - clip_lufs, 2)
    clip_is_hot_loud = bool(clip_lufs >= -10.5 or clip_plr <= 8.5)
    if clip_is_hot_loud and core_mix_need_db < hot_need_threshold:
        clip_status = "already_mastered_clean"
    elif clip_is_hot_loud:
        clip_status = "loud_but_unmixed"
    elif core_mix_need_db < 1.0:
        clip_status = "clean_mix_needs_master"
    else:
        clip_status = "needs_polish"

    clip_readiness = {
        "status": clip_status,
        "is_hot_loud": clip_is_hot_loud,
        "core_mix_need_db": round(core_mix_need_db, 2),
        "input_lufs": round(clip_lufs, 2),
        "plr_lu": clip_plr,
        "detected_issues": list(base_readiness.get("detected_issues") or []),
    }

    clip_recipe = {
        **recipe,
        "target_lufs": clip_target,
        "ab_ref_trim_db": clip_trim,
        "mix_readiness": clip_readiness,
    }

    if not force_preview and clip_status in {"already_mastered_clean", "clean_mix_needs_master"}:
        return {
            "preview_id": preview_id,
            "skipped_dsp": True,
            "mix_readiness": clip_readiness,
            "highlight_offset": round(offset_sec, 2),
            "clip_duration": round(y_clip.shape[-1] / float(_SR), 2),
            "total_duration": round(total_sec, 2),
            "recipe": clip_recipe,
            "metrics": {
                "intensity": clip_recipe["intensity"],
                "mode_name": clip_recipe.get("mode_name", "balanced"),
                "elapsed_sec": 0.0,
                "ab_ref_trim_db": clip_trim,
                "before": {"lufs": round(clip_lufs, 2), "true_peak_dbtp": round(clip_tp, 2)},
                "after": {},
                "summary_actions": [],
            },
            "mix_handoff": {"already_mixed": False, "skipped_dsp": True},
        }

    y_after, metrics, mix_handoff = process_mix_48k(
        y_clip, clip_recipe, sr=_SR, bypass_output_limiter=False, compute_before_after_metrics=True
    )
    y_after_f = mastering_engine._apply_edge_fades(y_after, sr=_SR, fade_ms=25.0)

    if skip_before:
        b_after, mime_a = mastering_engine._encode_audio_bytes(y_after_f, fmt="mp3", bitrate="160k")
        b_before, mime_b = None, ""
    else:
        y_before_trimmed = _trim_clip_to_target_lufs(y_clip, float(clip_recipe.get("ab_ref_trim_db", 0.0)))
        y_before_f = mastering_engine._apply_edge_fades(y_before_trimmed, sr=_SR, fade_ms=25.0)
        with ThreadPoolExecutor(max_workers=2) as pool:
            fut_b = pool.submit(mastering_engine._encode_audio_bytes, y_before_f, "mp3", "160k")
            fut_a = pool.submit(mastering_engine._encode_audio_bytes, y_after_f, "mp3", "160k")
            b_before, mime_b = fut_b.result()
            b_after, mime_a = fut_a.result()

    out: dict[str, Any] = {
        "preview_id": preview_id,
        "skipped_dsp": False,
        "mix_readiness": clip_readiness,
        "highlight_offset": round(offset_sec, 2),
        "clip_duration": round(y_clip.shape[-1] / float(_SR), 2),
        "total_duration": round(total_sec, 2),
        "recipe": clip_recipe,
        "metrics": metrics,
        "mix_handoff": mix_handoff,
        "after_audio_url": f"data:{mime_a};base64,{base64.b64encode(b_after).decode('ascii')}",
    }
    if b_before is not None:
        out["before_audio_url"] = f"data:{mime_b};base64,{base64.b64encode(b_before).decode('ascii')}"
    return out


# ---------------------------------------------------------------------------
# Public Entrypoints for FastAPI
# ---------------------------------------------------------------------------
def _cache_mix_recipe(preview_id: str | None, intensity: str, recipe: dict[str, Any]) -> None:
    if not preview_id:
        return
    try:
        with mastering_engine._PREVIEW_CACHE_LOCK:
            entry = mastering_engine._PREVIEW_CLIP_CACHE.get(preview_id)
            if entry is not None:
                entry.setdefault("mix_recipes", {})[str(intensity)] = dict(recipe)
    except Exception:
        pass


def _get_cached_mix_recipe(preview_id: str | None, intensity: str) -> dict[str, Any] | None:
    if not preview_id:
        return None
    try:
        with mastering_engine._PREVIEW_CACHE_LOCK:
            entry = mastering_engine._PREVIEW_CLIP_CACHE.get(preview_id)
            if not entry:
                return None
            rec = (entry.get("mix_recipes") or {}).get(str(intensity))
            return dict(rec) if isinstance(rec, dict) else None
    except Exception:
        return None


def render_mix_preview_from_cache(
    preview_id: str,
    analysis_payload: dict[str, Any] | None = None,
    intensity: str = "standard",
    file_name: str | None = None,
    skip_before: bool = False,
    force_preview: bool = False,
) -> dict[str, Any] | None:
    """Zero-upload 30s AI mix preview reusing the cached clip from /api/predict."""
    entry = mastering_engine._get_cached_preview_clip(preview_id)
    if entry is None:
        return None
    y_clip = entry["y_clip"]
    has_ext_payload = isinstance(analysis_payload, dict) and bool(analysis_payload)
    if has_ext_payload:
        eff_payload = enrich_analysis_with_physical_diagnostics_48k(
            analysis_payload, y_clip, file_name=file_name
        )
    else:
        from mix_recipe import quick_analyze_for_mixing

        eff_payload = quick_analyze_for_mixing(y_clip, file_name=file_name)
    recipe = build_mix_recipe(eff_payload, intensity=intensity, file_name=file_name)
    recipe["_measured_on_clip"] = not has_ext_payload
    _cache_mix_recipe(preview_id, recipe["intensity"], recipe)
    return _render_mix_preview_payload_from_clip(
        y_clip,
        offset_sec=entry["offset_sec"],
        total_sec=entry["total_sec"],
        recipe=recipe,
        preview_id=preview_id,
        skip_before=skip_before,
        force_preview=force_preview,
    )


def render_mix_preview(
    source_audio_path: str,
    analysis_payload: dict[str, Any] | None = None,
    intensity: str = "standard",
    highlight_offset: float | None = None,
    clip_seconds: float = 30.0,
    file_name: str | None = None,
    skip_before: bool = False,
    force_preview: bool = False,
) -> dict[str, Any]:
    """Decode only the 30s highlight clip, cache it, and render A/B AI mix preview."""
    y_clip, offset_sec, total_sec = mastering_engine._load_preview_clip_fast(
        source_audio_path, highlight_offset=highlight_offset, clip_seconds=clip_seconds
    )
    preview_id = mastering_engine._put_cached_preview_clip(y_clip, offset_sec, total_sec)
    has_ext_payload = isinstance(analysis_payload, dict) and bool(analysis_payload)
    if has_ext_payload:
        eff_payload = enrich_analysis_with_physical_diagnostics_48k(
            analysis_payload, y_clip, file_name=file_name
        )
    else:
        from mix_recipe import quick_analyze_for_mixing

        eff_payload = quick_analyze_for_mixing(y_clip, file_name=file_name)
    recipe = build_mix_recipe(eff_payload, intensity=intensity, file_name=file_name)
    recipe["_measured_on_clip"] = not has_ext_payload
    _cache_mix_recipe(preview_id, recipe["intensity"], recipe)
    return _render_mix_preview_payload_from_clip(
        y_clip,
        offset_sec=offset_sec,
        total_sec=total_sec,
        recipe=recipe,
        preview_id=preview_id,
        skip_before=skip_before,
        force_preview=force_preview,
    )


def render_mix_full(
    source_audio_path: str,
    analysis_payload: dict[str, Any] | None = None,
    intensity: str = "standard",
    output_format: str = "wav",
    for_mastering: bool = False,
    file_name: str | None = None,
    preview_id: str | None = None,
) -> tuple[bytes, str, str, dict[str, Any], dict[str, Any]]:
    """Full-track 48kHz stereo AI mix render (WAV 24-bit by default, or MP3 320k)."""
    from mix_recipe import normalize_mix_intensity

    y_full = _decode_audio_48k_stereo(source_audio_path)
    norm_int = normalize_mix_intensity(intensity)
    recipe = _get_cached_mix_recipe(preview_id, norm_int)
    if recipe is None:
        has_ext_payload = isinstance(analysis_payload, dict) and bool(analysis_payload)
        if has_ext_payload:
            eff_payload = enrich_analysis_with_physical_diagnostics_48k(
                analysis_payload, y_full, file_name=file_name
            )
        else:
            from mix_recipe import quick_analyze_for_mixing

            eff_payload = quick_analyze_for_mixing(y_full, file_name=file_name)
        recipe = build_mix_recipe(eff_payload, intensity=norm_int, file_name=file_name)
    elif recipe.get("_measured_on_clip"):
        # Re-anchor preview-cached target_lufs to the full track's integrated LUFS so a loud
        # 30s chorus highlight does not force unintended +2~4 dB volume gain across the whole song.
        full_in_lufs = _compute_lufs_streaming(y_full)
        lufs_delta = float(
            np.clip(float(recipe["target_lufs"]) - float(recipe["input_lufs"]), -2.0, 2.0)
        )
        recipe = dict(recipe)
        recipe["input_lufs"] = round(full_in_lufs, 2)
        recipe["target_lufs"] = round(full_in_lufs + lufs_delta, 2)
        recipe["_measured_on_clip"] = False
    y_mixed, metrics, mix_handoff = process_mix_48k(
        y_full,
        recipe,
        sr=_SR,
        bypass_output_limiter=bool(for_mastering),
        compute_before_after_metrics=False,
    )
    fmt = "wav" if str(output_format).strip().lower() == "wav" else "mp3"
    audio_bytes, media_type = mastering_engine._encode_audio_bytes(y_mixed, fmt=fmt, bitrate="320k")
    ext = "wav" if media_type == "audio/wav" else "mp3"
    return audio_bytes, media_type, ext, metrics, mix_handoff
