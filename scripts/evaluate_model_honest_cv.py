"""Reproducible honest validation for Left-Brain ML (5-Fold + Artist GroupKFold) & Right-Brain 48kHz Engine B.

Default model matches the deployed CatBoostRegressor family (`ai_backend/requirements.txt`).
Pass `--model lightgbm` only if LightGBM is installed locally for cross-model comparison.

Usage:
  ai_backend\\.venv\\Scripts\\python.exe scripts/evaluate_model_honest_cv.py
  ai_backend\\.venv\\Scripts\\python.exe scripts/evaluate_model_honest_cv.py --model catboost
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path
from typing import Any

import joblib
import librosa
import numpy as np
import pandas as pd
from scipy import signal
from scipy.stats import spearmanr
from sklearn.metrics import (
    average_precision_score,
    f1_score,
    mean_absolute_error,
    precision_score,
    r2_score,
    recall_score,
    roc_auc_score,
    root_mean_squared_error,
)
from sklearn.model_selection import GroupKFold, KFold

REPO_ROOT = Path(__file__).resolve().parents[1]
AI_DIR = REPO_ROOT / "ai_backend"
if str(AI_DIR) not in sys.path:
    sys.path.insert(0, str(AI_DIR))

import mastering_engine  # noqa: E402
import pro_dsp  # noqa: E402
import scoring_engine  # noqa: E402

SR = 48000


def _load_clean_spotify_dataset(model_kind: str) -> tuple[pd.DataFrame, list[str]]:
    cols = joblib.load(AI_DIR / "model_columns.pkl")
    raw = pd.read_csv(AI_DIR / "musicdata.csv")
    df = raw.dropna(subset=["track_name", "artists"]).drop_duplicates(subset=["track_id"])
    df = (
        df[(df["popularity"] > 0) & (df["speechiness"] < 0.66) & (df["duration_ms"] >= 60000)]
        .drop_duplicates(subset=["track_name", "artists"])
        .reset_index(drop=True)
    )
    df["party_index"] = df["danceability"] * df["energy"]
    df["emotional_depth"] = df["acousticness"] * (1.0 - df["valence"])
    df["bright_energy"] = df["valence"] * df["energy"]
    df["sound_density"] = df["loudness"] / (df["tempo"] + 1.0)
    df["vocal_presence"] = (1.0 - df["instrumentalness"]) * df["speechiness"]
    df["explicit"] = df["explicit"].astype(int)
    if model_kind == "catboost":
        df["track_genre"] = df["track_genre"].astype(str)
    else:
        df["track_genre"] = df["track_genre"].astype("category")
    return df, list(cols)


def _fit_predict_fold(
    X_tr: pd.DataFrame,
    y_tr: np.ndarray,
    X_va: pd.DataFrame,
    model_kind: str,
) -> np.ndarray:
    if model_kind == "catboost":
        try:
            from catboost import CatBoostRegressor
        except ImportError as exc:
            raise RuntimeError(
                "catboost is required for default validation. Install with `pip install catboost` "
                "or run with `--model lightgbm`."
            ) from exc
        model = CatBoostRegressor(
            iterations=600,
            learning_rate=0.06,
            depth=6,
            random_seed=42,
            verbose=0,
            thread_count=-1,
            allow_writing_files=False,
        )
        cat_cols = ["track_genre"] if "track_genre" in X_tr.columns else None
        model.fit(X_tr, y_tr, cat_features=cat_cols)
        return np.asarray(model.predict(X_va), dtype=float)

    from lightgbm import LGBMRegressor

    model = LGBMRegressor(
        n_estimators=500,
        learning_rate=0.06,
        num_leaves=63,
        random_state=42,
        verbose=-1,
        n_jobs=-1,
    )
    model.fit(X_tr, y_tr)
    return np.asarray(model.predict(X_va), dtype=float)


def _eval_split(
    df: pd.DataFrame,
    cols: list[str],
    splits: list[tuple[np.ndarray, np.ndarray]],
    split_name: str,
    model_kind: str,
) -> dict[str, Any]:
    X = df[cols]
    y = df["popularity"].values.astype(float)
    genre_p85 = df.groupby("track_genre", observed=False)["popularity"].transform(
        lambda s: np.percentile(s, 85)
    )
    y_top15 = (df["popularity"] >= genre_p85).astype(int).values

    oof_pred = np.zeros_like(y)
    oof_gmean = np.zeros_like(y)
    g_global = float(y.mean())

    for tr, va in splits:
        gmap = df.iloc[tr].groupby("track_genre", observed=False)["popularity"].mean().to_dict()
        oof_gmean[va] = df.iloc[va]["track_genre"].astype(str).map(gmap).fillna(g_global).values
        oof_pred[va] = _fit_predict_fold(X.iloc[tr], y[tr], X.iloc[va], model_kind)

    r2_base = float(r2_score(y, oof_gmean))
    r2_ml = float(r2_score(y, oof_pred))
    mae_base = float(mean_absolute_error(y, oof_gmean))
    mae_ml = float(mean_absolute_error(y, oof_pred))
    rmse_base = float(root_mean_squared_error(y, oof_gmean))
    rmse_ml = float(root_mean_squared_error(y, oof_pred))

    pred_s = pd.Series(oof_pred, index=df.index)
    pred_p85 = pred_s.groupby(df["track_genre"], observed=False).transform(
        lambda s: np.percentile(s, 85)
    )
    yhat_bin = (pred_s >= pred_p85).astype(int).values
    pred_z = pred_s.groupby(df["track_genre"], observed=False).transform(
        lambda s: (s - s.mean()) / (s.std() + 1e-6)
    ).values

    rhos = []
    for _, sub in df.assign(_p=oof_pred).groupby("track_genre", observed=False):
        if len(sub) >= 30 and sub["popularity"].nunique() > 3:
            val = spearmanr(sub["popularity"], sub["_p"]).statistic
            if np.isfinite(val):
                rhos.append(float(val))

    return {
        "split": split_name,
        "model": model_kind,
        "n_samples": int(len(df)),
        "genre_mean_r2": round(r2_base, 4),
        "gbdt_r2": round(r2_ml, 4),
        "delta_r2": round(r2_ml - r2_base, 4),
        "genre_mean_mae": round(mae_base, 2),
        "gbdt_mae": round(mae_ml, 2),
        "genre_mean_rmse": round(rmse_base, 2),
        "gbdt_rmse": round(rmse_ml, 2),
        "top15_pos_rate": round(float(y_top15.mean()), 4),
        "majority_zero_acc": round(float((y_top15 == 0).mean()), 4),
        "precision_at_top15": round(float(precision_score(y_top15, yhat_bin)), 4),
        "recall_at_top15": round(float(recall_score(y_top15, yhat_bin)), 4),
        "f1_at_top15": round(float(f1_score(y_top15, yhat_bin)), 4),
        "pr_auc": round(float(average_precision_score(y_top15, pred_z)), 4),
        "roc_auc": round(float(roc_auc_score(y_top15, pred_z)), 4),
        "mean_within_genre_spearman": round(float(np.mean(rhos)), 4),
    }


def _make_ref_stereo(seconds: float = 12.0, target_lufs: float = -8.0, seed: int = 7) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(SR * seconds)
    t = np.linspace(0.0, seconds, n, endpoint=False, dtype=np.float64)
    beat = (t * 2.0) % 1.0
    kick = np.sin(2.0 * math.pi * np.cumsum(55.0 + 75.0 * np.exp(-beat * 28.0)) / SR) * np.exp(-beat * 14.0)
    sub = 0.50 * np.sin(2.0 * math.pi * 62.0 * t)
    chord = 0.20 * np.sin(2.0 * math.pi * 330.0 * t) + 0.16 * np.sin(2.0 * math.pi * 440.0 * t) + 0.14 * np.sin(2.0 * math.pi * 660.0 * t)
    pad_s = 0.22 * np.sin(2.0 * math.pi * 523.25 * t + 0.5) + 0.18 * np.sin(2.0 * math.pi * 783.99 * t + 1.2)
    vocal = (0.7 + 0.3 * np.sin(2.0 * math.pi * 0.8 * t)) * (0.24 * np.sin(2.0 * math.pi * 1750.0 * t) + 0.26 * np.sin(2.0 * math.pi * 2600.0 * t))
    hat = rng.standard_normal(n) * np.exp(-(((t * 4.0) % 1.0) * 26.0))
    hat_air = signal.sosfilt(signal.butter(4, [7500.0, 16500.0], btype="band", fs=SR, output="sos"), hat) * 0.45
    mid = 0.9 * (0.85 * kick + 0.5 * sub) + 0.7 * chord + 1.1 * vocal + 0.7 * hat_air
    side = 0.55 * (pad_s + 0.8 * hat_air)
    st = np.vstack([mid + side, mid - side])
    lufs = float(pro_dsp._compute_loudness_standard(st)["integrated_lufs"])
    gain = 10.0 ** ((target_lufs - lufs) / 20.0)
    st = st * gain
    peak = float(np.max(np.abs(st))) + 1e-9
    ceil = 10.0 ** (-1.0 / 20.0)
    if peak > ceil:
        st = st * (ceil / peak)
    return st.astype(np.float32)


def _score_case(name: str, y_2ch: np.ndarray, genre: str = "k-pop", eng_a: float = 76.0) -> dict[str, Any]:
    meter = pro_dsp.extract_studio_pro_metering(y_2ch, highlight_offset=0.0, sr_full=SR, include_hpss_and_structure=False)
    y_mono = np.mean(y_2ch, axis=0)
    y_22k = librosa.resample(y_mono, orig_sr=SR, target_sr=22050)
    stft_mag = np.abs(librosa.stft(y_22k, n_fft=2048))
    raw_spec = np.mean(stft_mag ** 2, axis=1) + 1e-12
    freqs = librosa.fft_frequencies(sr=22050, n_fft=2048)
    mean_spec = raw_spec * np.power(np.maximum(freqs, 20.0) / 250.0, 0.72)

    def bpct(lo: float, hi: float) -> float:
        m = (freqs >= lo) & (freqs < hi)
        return float(np.sum(mean_spec[m])) if np.any(m) else 1e-12

    e_sub, e_low, e_mid, e_pres, e_air = bpct(20, 68), bpct(68, 280), bpct(280, 1200), bpct(1200, 4800), bpct(4800, 11000)
    tot = e_sub + e_low + e_mid + e_pres + e_air
    rms = float(np.mean(librosa.feature.rms(y=y_22k)[0]))
    peak = float(np.percentile(np.abs(y_22k), 99.9) + 1e-6)
    feats = {
        "loudness": float((meter.get("loudness_standard") or {}).get("integrated_lufs", -9.0)),
        "energy": 0.78,
        "danceability": 0.74,
        "spectral_profile": {
            "sub_pct": round(e_sub / tot * 100.0, 1),
            "low_mud_pct": round(e_low / tot * 100.0, 1),
            "mid_body_pct": round(e_mid / tot * 100.0, 1),
            "presence_pct": round(e_pres / tot * 100.0, 1),
            "air_pct": round(e_air / tot * 100.0, 1),
            "crest_factor_db": round(20.0 * math.log10(peak / (rms + 1e-6)), 1),
            "stereo_width_pct": 38,
        },
    }
    eng_b, bd = scoring_engine.compute_studio_engine_b(feats, meter, genre, clap_raw_score=74.0, is_lossy=False)
    old_55_45, _ = scoring_engine._combine_dual_scores_with_gate(eng_a, eng_a, eng_b, 0.0, 0.55, 0.45)
    new_30_70, _ = scoring_engine._combine_dual_scores_with_gate(eng_a, eng_a, eng_b, 0.0, 0.30, 0.70)
    return {
        "case": name,
        "lufs": float((meter.get("loudness_standard") or {}).get("integrated_lufs", 0.0)),
        "true_peak_dbtp": float((meter.get("true_peak") or {}).get("true_peak_dbtp", 0.0)),
        "clipped_sample_pct": float(bd.get("clipped_sample_pct", 0.0)),
        "pen_hard_clip": float(bd.get("pen_hard_clip", 0.0)),
        "eng_a": eng_a,
        "eng_b": round(eng_b, 1),
        "old_55_45": old_55_45,
        "new_30_70": new_30_70,
    }


def main() -> None:
    parser = argparse.ArgumentParser(description="Honest CV & 48kHz DSP sensitivity audit.")
    parser.add_argument(
        "--model",
        choices=("catboost", "lightgbm"),
        default="catboost",
        help="GBDT model family for CV audit (default: catboost, matching production).",
    )
    args = parser.parse_args()

    df, cols = _load_clean_spotify_dataset(args.model)
    kf_splits = list(KFold(n_splits=5, shuffle=True, random_state=42).split(df))
    gkf_splits = list(GroupKFold(n_splits=5).split(df, groups=df["artists"]))

    res_kf = _eval_split(df, cols, kf_splits, "5-Fold Random KFold", args.model)
    res_gkf = _eval_split(df, cols, gkf_splits, "5-Fold Artist GroupKFold (Zero Artist Leak)", args.model)

    raw_ref = _make_ref_stereo()
    clean = mastering_engine.process_master_dsp(raw_ref, style="balanced", intensity="loud", sr=SR)[0].astype(np.float32)
    lufs_clean = float(pro_dsp._compute_loudness_standard(clean)["integrated_lufs"])
    lp6k = signal.sosfilt(signal.butter(6, 6000.0, btype="low", fs=SR, output="sos"), clean, axis=1).astype(np.float32)
    quiet_demo = (clean * (10.0 ** (-8.0 / 20.0))).astype(np.float32)
    clipped_6db = np.clip(clean * (10.0 ** (6.0 / 20.0)), -1.0, 1.0).astype(np.float32)
    lufs_clip6 = float(pro_dsp._compute_loudness_standard(clipped_6db)["integrated_lufs"])
    clipped_6db_matched = (clipped_6db * (10.0 ** ((lufs_clean - lufs_clip6) / 20.0))).astype(np.float32)

    dsp_bench = [
        _score_case("Clean Commercial Master (-8 LUFS, -1 dBTP)", clean),
        _score_case("6kHz Low-Pass Degraded", lp6k),
        _score_case("Quiet Rough Demo (-16 LUFS)", quiet_demo),
        _score_case("Hard-Clipped Brickwall (+6dB drive)", clipped_6db),
        _score_case("Hard-Clipped Brickwall (+6dB, LUFS-Matched)", clipped_6db_matched),
    ]
    print(
        json.dumps(
            {
                "deployed_model_artifact": "best_catboost_regressor.cbm (73,975-track earlier clean split)",
                "cv_audit_dataset_n": int(len(df)),
                "cv_model": args.model,
                "cv": [res_kf, res_gkf],
                "dsp_sensitivity": dsp_bench,
            },
            ensure_ascii=False,
            indent=2,
        )
    )


if __name__ == "__main__":
    main()
