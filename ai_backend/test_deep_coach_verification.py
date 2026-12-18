"""Unit & integration tests for Deep Coach Sound Doctor anchoring and 3-stage verification."""

from __future__ import annotations

import io
import json
import sys
import urllib.error
from pathlib import Path
from unittest.mock import patch

AI_DIR = Path(__file__).resolve().parent
if str(AI_DIR) not in sys.path:
    sys.path.insert(0, str(AI_DIR))

import deep_coach  # noqa: E402
import deep_coach_verifier  # noqa: E402


def _sample_metering(lufs: float = -9.1, tp: float = -1.02) -> dict:
    return {
        "loudness_standard": {"integrated_lufs": lufs, "lra_lu": 5.2},
        "true_peak": {"true_peak_dbtp": tp},
        "stereo_phase": {
            "phase_correlation": 0.82,
            "low_120hz_side_pct": 8.4,
            "low_120hz_phase_corr": 0.91,
        },
        "mix_separation_proxy": {
            "vocal_to_mud_db": -3.1,
            "transient_punch_db": 11.4,
        },
        "spectral_bands_ms": {
            "mud_peak_hz": 225,
            "sibilance_peak_hz": 6700,
        },
        "tonal_balance_pink": {
            "low_mid_250_500_db": 1.2,
            "hi_mid_2000_6000_db": 0.4,
            "air_6000_14000_db": -0.3,
        },
        "source_is_lossy": False,
    }


def _sample_context(is_instrumental: bool = False) -> dict:
    return {
        "file_name": "test_demo.wav",
        "source_is_lossy": False,
        "detected_genre": "pop",
        "bpm": 120.0,
        "key_name": "C Major",
        "is_instrumental": is_instrumental,
        "spectral_profile": {
            "sub_pct": 18.0,
            "low_mud_pct": 29.0,
            "mid_body_pct": 26.0,
            "presence_pct": 20.0,
            "air_pct": 7.0,
            "mud_peak_hz": 225,
            "boxy_peak_hz": 450,
            "harsh_peak_hz": 3300,
            "sibilance_peak_hz": 6700,
            "kick_fund_hz": 62,
            "crest_factor_db": 9.4,
            "stereo_width_pct": 34,
        },
    }


def _sample_rx(
    title: str = "저음 뭉침 정리",
    fact: str = "중저역 공명 225Hz · 저역 비중 47.0%",
    why: str = "현재 평균 음압 -9.1 LUFS 상태에서 225Hz를 정리하면 보컬이 선명해집니다.",
    knob: str = "Channel EQ: 225Hz -2.5dB (Q 2.2)",
) -> dict:
    return {
        "target_element": title,
        "measured_fact": fact,
        "why_and_effect": why,
        "plugin_and_knob": knob,
        "daw_plugins": {
            "logic": knob,
            "ableton": knob,
            "fl": knob,
            "cubase": knob,
            "free": knob,
        },
    }


def test_fix_mode_anchor_order_and_server_fallback() -> None:
    metering = _sample_metering(lufs=-14.2, tp=0.25)
    ctx = _sample_context()
    doctor_items = [
        {"module_id": "M01_MUD_LOW", "status": "critical"},
        {"module_id": "M04_SIBILANCE", "status": "warning"},
        {"module_id": "M08_UNDER_LOUDNESS", "status": "warning"},
    ]

    anchor = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=doctor_items,
        final_score=58.0,
        lang="ko",
    )
    assert anchor["coaching_mode"] == "fix"
    assert anchor["doctor_source"] == "client_passed"
    assert [s["slot_id"] for s in anchor["anchor_slots"]] == [
        "M01_MUD_LOW",
        "M04_SIBILANCE",
        "M08_UNDER_LOUDNESS",
    ]

    # Legacy client with no sound_doctor_items -> server recomputes automatically
    recomputed = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=None,
        final_score=None,
        lang="ko",
    )
    assert recomputed["doctor_source"] == "server_recomputed"
    assert len(recomputed["anchor_slots"]) == 3


def test_keep_and_shine_and_polish_modes() -> None:
    metering = _sample_metering(lufs=-8.7, tp=-1.02)
    ctx = _sample_context()

    # Chart-ready track (only status == "good") -> keep_and_shine
    anchor_ks = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=[{"module_id": "M15_CHART_READY_STRENGTH", "status": "good"}],
        final_score=88.0,
        lang="ko",
    )
    assert anchor_ks["coaching_mode"] == "keep_and_shine"
    assert [s["slot_id"] for s in anchor_ks["anchor_slots"]] == [
        "KS1_TONAL_PRESERVE",
        "KS2_CHORUS_AUTOMATION",
        "KS3_EXPORT_GUARD",
    ]

    # Destructive EQ in KS1 + MIX_BOTTLENECK tag in keep_and_shine must be repaired
    bad_coaching = {
        "headline": "밸런스가 좋아요.",
        "ear_audit": {
            "vocal_tone_and_diction": "선명해요 → 이렇게 해보세요: 유지하세요",
            "arrangement_and_groove": "탄탄해요 → 이렇게 해보세요: 유지하세요",
            "hook_memorability": "좋아요 → 이렇게 해보세요: 유지하세요",
        },
        "timecode_notes": [
            {"clip_sec": 4, "song_sec": 4.0, "time_label": "0:04", "tag": "MIX_BOTTLENECK", "comment": "후렴 진입", "action_fix": "유지"},
            {"clip_sec": 12, "song_sec": 12.0, "time_label": "0:12", "tag": "KILLING_PART", "comment": "하이라이트", "action_fix": "숏폼 추천"},
        ],
        "daw_prescriptions": [
            _sample_rx(
                title="저음 컷",
                fact="평균 음압 -8.7 LUFS",
                knob="Channel EQ: 225Hz -3.0dB 컷 적용",
            ),
            _sample_rx(
                title="후렴 공간감 오토메이션",
                fact="템포 120 BPM",
                knob="ChromaVerb Send +0.8dB",
            ),
            _sample_rx(
                title="출고 실링 체크",
                fact="최대 피크 -1.02 dBTP",
                knob="Adaptive Limiter Out Ceiling -1.0 dBTP",
            ),
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP 확인",
            "shortform_cut_strategy": "0:12부터 15초 컷",
        },
    }

    repaired, meta = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=bad_coaching,
        anchor=anchor_ks,
        metering=metering,
        context_info=ctx,
        lang="ko",
        text_repair_fn=None,  # force Stage 3 KB fallback for slot 0
    )
    assert repaired["coaching_mode"] == "keep_and_shine"
    assert repaired["timecode_notes"][0]["tag"] == "ARRANGEMENT_TIP"
    assert meta["tag_repaired"] == 1
    assert 0 in meta["kb_fallback_slots"]
    assert "바이패스" in repaired["daw_prescriptions"][0]["plugin_and_knob"]

    # High-score track with 1 tip -> polish mode + remaining slots filled safely
    anchor_polish = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=[
            {"module_id": "M15_CHART_READY_STRENGTH", "status": "good"},
            {"module_id": "M04_SIBILANCE", "status": "tip"},
        ],
        final_score=81.5,
        lang="ko",
    )
    assert anchor_polish["coaching_mode"] == "polish"
    assert anchor_polish["anchor_slots"][0]["slot_id"] == "M04_SIBILANCE"
    assert anchor_polish["anchor_slots"][0]["slot_role"] == "gentle_polish"
    assert len(anchor_polish["anchor_slots"]) == 3


def test_stage1_metric_snap_no_false_positives_and_knob_clamp() -> None:
    metering = _sample_metering(lufs=-9.1, tp=-1.02)
    ctx = _sample_context()
    anchor = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=[
            {"module_id": "M01_MUD_LOW", "status": "warning"},
            {"module_id": "M08_UNDER_LOUDNESS", "status": "warning"},
            {"module_id": "M16_TRUE_PEAK_CLIP", "status": "warning"},
        ],
        final_score=64.0,
        lang="ko",
    )

    coaching = {
        "headline": "현재 통합 음압 -15.8 LUFS 상태이지만, 스포티파이 목표 -14 LUFS 환경에 맞춰야 해요.",
        "ear_audit": {
            "vocal_tone_and_diction": "좋아요 → 이렇게 해보세요: 유지",
            "arrangement_and_groove": "좋아요 → 이렇게 해보세요: 유지",
            "hook_memorability": "좋아요 → 이렇게 해보세요: 유지",
        },
        "timecode_notes": [
            {"clip_sec": 3, "song_sec": 3.0, "time_label": "0:03", "tag": "MIX_BOTTLENECK", "comment": "저음", "action_fix": "컷"},
            {"clip_sec": 10, "song_sec": 10.0, "time_label": "0:10", "tag": "KILLING_PART", "comment": "후렴", "action_fix": "강조"},
        ],
        "daw_prescriptions": [
            _sample_rx(
                title="저음 뭉침 정리",
                fact="중저역 공명 900Hz · 평균 음압 -19.5 LUFS",  # hallucinated -> must snap
                why="현재 평균 음압 -16.0 LUFS 기준에서 225Hz가 두껍습니다.",
                knob="Channel EQ: 225Hz -6.5dB (Q 2.2) · Compressor Threshold -18.0dB · 24dB/oct",
            ),
            _sample_rx(
                title="상업 표준 음압 확보",
                fact="현재 평균 음압 -9.1 LUFS (장르 목표 -8.5 LUFS)",
                why="스포티파이 -14 LUFS 노멀라이제이션에 맞춰 목표 -8.5 LUFS로 정돈하세요.",
                knob="Adaptive Limiter: Input Gain +4.2dB, Out Ceiling -1.0 dBTP",
            ),
            _sample_rx(
                title="최대 피크 제어",
                fact="최대 피크 -1.02 dBTP",
                why="현재 최대 피크 +1.50 dBTP 초과를 막아야 합니다.",
                knob="Adaptive Limiter: Out Ceiling -1.0 dBTP · 4x Oversampling ON",
            ),
        ],
        "release_action": {
            "mastering_target": "목표 -8.5 LUFS 및 스포티파이 -14 LUFS 대응",
            "shortform_cut_strategy": "0:10부터 15초",
        },
    }

    repaired, meta = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=coaching,
        anchor=anchor,
        metering=metering,
        context_info=ctx,
        lang="ko",
    )

    # Explicit current metrics snapped, while target/normalization numbers untouched
    assert "-9.1 LUFS" in repaired["headline"]
    assert "목표 -14 LUFS" in repaired["headline"]
    assert "-14 LUFS 노멀라이제이션" in repaired["daw_prescriptions"][1]["why_and_effect"]
    assert "목표 -8.5 LUFS" in repaired["release_action"]["mastering_target"]
    assert "-1.02 dBTP" in repaired["daw_prescriptions"][2]["why_and_effect"]

    # Hallucinated measured_fact snapped to anchor canonical_fact
    assert meta["snapped_facts"] >= 1
    assert "225Hz" in repaired["daw_prescriptions"][0]["measured_fact"]

    # Excessive EQ -6.5dB clamped to -3.0dB, while Threshold -18.0dB & Limiter Gain +4.2dB preserved
    slot0_knob = repaired["daw_prescriptions"][0]["plugin_and_knob"]
    assert "-3.0dB" in slot0_knob
    assert "-6.5dB" not in slot0_knob
    assert "Threshold -18.0dB" in slot0_knob
    assert "+4.2dB" in repaired["daw_prescriptions"][1]["plugin_and_knob"]


def test_stage2_text_only_patch_and_stage3_kb_fallback() -> None:
    metering = _sample_metering(lufs=-9.5, tp=-1.0)
    ctx = _sample_context(is_instrumental=False)
    anchor = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=[
            {"module_id": "M01_MUD_LOW", "status": "warning"},
            {"module_id": "M04_SIBILANCE", "status": "warning"},
            {"module_id": "M16_TRUE_PEAK_CLIP", "status": "warning"},
        ],
        final_score=62.0,
        lang="ko",
    )

    inverted_coaching = {
        "headline": "처방 안내",
        "ear_audit": {
            "vocal_tone_and_diction": "좋아요 → 이렇게 해보세요: 유지",
            "arrangement_and_groove": "좋아요 → 이렇게 해보세요: 유지",
            "hook_memorability": "좋아요 → 이렇게 해보세요: 유지",
        },
        "timecode_notes": [
            {"clip_sec": 2, "song_sec": 2.0, "time_label": "0:02", "tag": "MIX_BOTTLENECK", "comment": "뭉침", "action_fix": "컷"},
            {"clip_sec": 14, "song_sec": 14.0, "time_label": "0:14", "tag": "KILLING_PART", "comment": "훅", "action_fix": "유지"},
        ],
        "daw_prescriptions": [
            _sample_rx(
                title="저음 부스트",
                fact="중저역 공명 225Hz",
                knob="Channel EQ: 225Hz +3.0dB 부스트로 저음을 키우세요",  # inverted CUT
            ),
            _sample_rx(
                title="치찰음 정리",
                fact="치찰음 피크 6700Hz",
                knob="DeEsser 2: 6700Hz -3.0dB 감쇄",
            ),
            _sample_rx(
                title="트루피크 제어",
                fact="최대 피크 -1.00 dBTP",
                knob="Adaptive Limiter Out Ceiling -1.0 dBTP",
            ),
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP",
            "shortform_cut_strategy": "0:14",
        },
    }

    # Case A: Stage 2 succeeds
    def _mock_repair(rx_list, bad_indices, _anchor):
        assert bad_indices == [0]
        patched = list(rx_list)
        patched[0] = _sample_rx(
            title="저음 뭉침 정리",
            fact="중저역 공명 225Hz",
            knob="Channel EQ: 225Hz -2.5dB (Q 2.2) 컷",
        )
        return patched

    fixed_a, meta_a = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=inverted_coaching,
        anchor=anchor,
        metering=metering,
        context_info=ctx,
        lang="ko",
        text_repair_fn=_mock_repair,
    )
    assert meta_a["text_patch_attempted"] is True
    assert meta_a["text_patch_applied"] is True
    assert meta_a["kb_fallback_slots"] == []
    assert "-2.5dB" in fixed_a["daw_prescriptions"][0]["plugin_and_knob"]

    # Case B: Stage 2 fails -> Stage 3 KB fallback (EN & KO)
    def _failing_repair(_rx_list, _bad_indices, _anchor):
        raise RuntimeError("simulated timeout")

    fixed_b, meta_b = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=inverted_coaching,
        anchor=anchor,
        metering=metering,
        context_info=ctx,
        lang="ko",
        text_repair_fn=_failing_repair,
    )
    assert meta_b["kb_fallback_slots"] == [0]
    assert set(fixed_b["daw_prescriptions"][0]["daw_plugins"].keys()) == {
        "logic", "ableton", "fl", "cubase", "free"
    }

    anchor_en = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=[{"module_id": "M01_MUD_LOW", "status": "warning"}],
        final_score=62.0,
        lang="en",
    )
    fixed_en, meta_en = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=inverted_coaching,
        anchor=anchor_en,
        metering=metering,
        context_info=ctx,
        lang="en",
        text_repair_fn=None,
    )
    assert 0 in meta_en["kb_fallback_slots"]
    assert set(fixed_en["daw_prescriptions"][0]["daw_plugins"].keys()) == {
        "logic", "ableton", "fl", "cubase", "free"
    }


def test_generate_deep_audio_coaching_optimized_payload_and_text_patch() -> None:
    metering = _sample_metering(lufs=-9.4, tp=-1.0)
    ctx = _sample_context()
    calls: list[dict] = []

    first_json = {
        "headline": "현재 통합 음압 -9.4 LUFS 상태입니다.",
        "ear_audit": {
            "vocal_tone_and_diction": "좋아요 → 이렇게 해보세요: 유지",
            "arrangement_and_groove": "좋아요 → 이렇게 해보세요: 유지",
            "hook_memorability": "좋아요 → 이렇게 해보세요: 유지",
        },
        "timecode_notes": [
            {"clip_sec": 3, "tag": "MIX_BOTTLENECK", "comment": "저음", "action_fix": "컷"},
            {"clip_sec": 12, "tag": "KILLING_PART", "comment": "훅", "action_fix": "강조"},
        ],
        "daw_prescriptions": [
            _sample_rx(title="저음 부스트", fact="225Hz", knob="Channel EQ: 225Hz +3.0dB 부스트"),
            _sample_rx(title="치찰음 정리", fact="6700Hz", knob="DeEsser 2: 6700Hz -3.0dB 감쇄"),
            _sample_rx(title="피크 보호", fact="-1.00 dBTP", knob="Limiter Ceiling -1.0 dBTP"),
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP",
            "shortform_cut_strategy": "0:12부터 15초",
        },
    }
    patch_json = {
        "daw_prescriptions": [
            _sample_rx(title="저음 뭉침 정리", fact="중저역 공명 225Hz", knob="Channel EQ: 225Hz -2.5dB (Q 2.2) 컷"),
            _sample_rx(title="치찰음 정리", fact="치찰음 피크 6700Hz", knob="DeEsser 2: 6700Hz -3.0dB 감쇄"),
            _sample_rx(title="피크 보호", fact="최대 피크 -1.00 dBTP", knob="Limiter Ceiling -1.0 dBTP"),
        ]
    }

    def _fake_post(api_key, model, payload, timeout_sec=28.0):
        calls.append({"model": model, "payload": payload, "timeout_sec": timeout_sec})
        if len(calls) == 1:
            # Simulate HTTP 400 on responseSchema for first attempt to verify 400 compatibility fallback
            raise urllib.error.HTTPError(
                url="https://example.com",
                code=400,
                msg="Bad Request",
                hdrs=None,
                fp=io.BytesIO(b'{"error":{"message":"Unknown name responseSchema"}}'),
            )
        if len(calls) == 2:
            return {
                "candidates": [{"content": {"parts": [{"text": json.dumps(first_json, ensure_ascii=False)}]}}],
                "usageMetadata": {
                    "promptTokenCount": 1200,
                    "candidatesTokenCount": 300,
                    "thoughtsTokenCount": 50,
                    "totalTokenCount": 1550,
                },
            }
        return {
            "candidates": [{"content": {"parts": [{"text": json.dumps(patch_json, ensure_ascii=False)}]}}],
            "usageMetadata": {
                "promptTokenCount": 400,
                "candidatesTokenCount": 150,
                "thoughtsTokenCount": 20,
                "totalTokenCount": 570,
            },
        }

    with (
        patch.object(deep_coach, "_load_runtime_config", return_value={"gemini_api_key": "fake-key", "gemini_audio_model": "gemini-4-hydrogen"}),
        patch.object(deep_coach, "_post_gemini_generate", side_effect=_fake_post),
    ):
        res = deep_coach.generate_deep_audio_coaching(
            mp3_bytes=b"FAKE_MP3",
            clip_dur=36.0,
            highlight_offset=30.0,
            metering=metering,
            context_info=ctx,
            daw_id="logic",
            lang="ko",
            sound_doctor_items=[
                {"module_id": "M01_MUD_LOW", "status": "warning"},
                {"module_id": "M04_SIBILANCE", "status": "warning"},
                {"module_id": "M16_TRUE_PEAK_CLIP", "status": "warning"},
            ],
            final_score=66.0,
        )

    assert len(calls) == 3
    # Call 1 had thinkingLevel LOW + responseSchema + audio inline_data
    cfg1 = calls[0]["payload"]["generationConfig"]
    assert cfg1["thinkingConfig"] == {"thinkingLevel": "LOW"}
    assert "responseSchema" in cfg1
    assert cfg1["maxOutputTokens"] == 4096
    # Call 2 stripped responseSchema after 400
    assert "responseSchema" not in calls[1]["payload"]["generationConfig"]
    # Call 3 (text-only patch) MUST NOT contain inline_data audio
    patch_parts = calls[2]["payload"]["contents"][0]["parts"]
    assert all("inline_data" not in p for p in patch_parts)

    assert res["verification"]["text_patch_applied"] is True
    assert res["usage"]["prompt_tokens"] == 1600
    assert res["usage"]["candidates_tokens"] == 450
    assert res["usage"]["thoughts_tokens"] == 70
    assert res["usage"]["total_tokens"] == 2120
    assert res["coaching"]["coaching_mode"] == "fix"
    assert "-2.5dB" in res["coaching"]["daw_prescriptions"][0]["plugin_and_knob"]
