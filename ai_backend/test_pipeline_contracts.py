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
