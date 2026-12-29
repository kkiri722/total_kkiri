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
    assert cfg1["maxOutputTokens"] == 8192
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


def test_deep_fields_normalization_and_stage1_metric_snap() -> None:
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

    rich_raw = {
        "headline": "현재 통합 음압 -15.0 LUFS 상태에서 후렴 보컬 임팩트가 좋습니다.",
        "producer_directing": {
            "title": "후렴 직전 반박자 뮤트 드롭",
            "moment_sec": 12,
            "observation": "현재 통합 음압 -14.8 LUFS 구간에서 low_mud_pct가 높아 반주가 보컬을 살짝 누릅니다.",
            "studio_move": "후렴 진입 직전 0.5박자 동안 드럼과 패드를 뮤트해 보컬 첫 단어가 꽂히게 만드세요.",
        },
        "ear_audit": {
            "vocal_tone_and_diction": "호흡감이 좋습니다 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "킥과 베이스가 단단합니다 → 프로듀서 제안: 유지",
            "hook_memorability": "후렴 멜로디가 귀에 꽂힙니다 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {"clip_sec": 2, "tag": "ARRANGEMENT_TIP", "comment": "도입 패드", "action_fix": "유지"},
            {"clip_sec": 8, "tag": "MIX_BOTTLENECK", "comment": "저역 뭉침", "action_fix": "컷"},
            {"clip_sec": 14, "tag": "KILLING_PART", "comment": "후렴 폭발", "action_fix": "더블링"},
            {"clip_sec": 24, "tag": "KILLING_PART", "comment": "브리지 전환", "action_fix": "딜레이 스로우"},
        ],
        "daw_prescriptions": [
            {
                **_sample_rx(
                    title="보컬을 가리는 저음 정리",
                    fact="중저역 공명 225Hz",
                    knob="1) 반주 버스 225Hz -2.5dB (Q 2.0) → 2) 보컬 1176 Ratio 4:1, GR -3.0dB",
                ),
                "audio_cue": "현재 통합 음압 -15.0 LUFS 후렴에서 low_mud_pct 때문에 보컬 자음이 묻힙니다.",
                "ear_check": "모노 전환 시 보컬 자음이 또렷하면 완료입니다.",
                "daw_plugins": {
                    "logic": "1) 반주 버스 Channel EQ 225Hz -6.0dB (Q 1.8) → 2) 보컬 Compressor Ratio 4:1, Attack 15ms, GR -3.0dB",
                    "ableton": "1) EQ Eight 225Hz -2.5dB → 2) Glue Compressor GR -3.0dB",
                    "fl": "1) Fruity Parametric EQ 2 225Hz -2.5dB → 2) Fruity Limiter Soft Clipper +2.0dB",
                    "cubase": "1) Frequency 2 225Hz -2.5dB → 2) VintageCompressor Ratio 4:1",
                    "free": "1) TDR Nova 225Hz -2.5dB → 2) Kotelnikov GR -3.0dB",
                },
            },
            {
                **_sample_rx(
                    title="상업 음압 확보",
                    fact="현재 평균 음압 -9.1 LUFS",
                    knob="1) Soft Clipper +2.0dB 피크 정리 → 2) Limiter Input Gain +4.5dB, Ceiling -1.0 dBTP",
                ),
                "audio_cue": "후렴 드롭 직전 음압 여유가 넉넉합니다.",
                "ear_check": "A/B 볼륨 매칭 후 찌그러짐이 없으면 완료입니다.",
                "daw_plugins": {
                    "logic": "1) Phat FX Soft Clipper +2.0dB → 2) Adaptive Limiter Input Gain +4.5dB, Out Ceiling -1.0 dBTP",
                    "ableton": "1) Saturator Soft Clipper +2.0dB → 2) Limiter Gain +4.5dB, Ceiling -1.0 dBTP",
                    "fl": "1) Fruity Soft Clipper +2.0dB → 2) Maximus Input Gain +4.5dB, Ceiling -1.0 dBTP",
                    "cubase": "1) Magneto Drive +2.0dB → 2) Maximizer Input Gain +4.5dB, Ceiling -1.0 dBTP",
                    "free": "1) GClip Soft Clipper +2.0dB → 2) LoudMax Input Gain +4.5dB, Ceiling -1.0 dBTP",
                },
            },
            {
                **_sample_rx(
                    title="최대 피크 보호",
                    fact="최대 피크 -1.02 dBTP",
                    knob="1) 리미터 4x 오버샘플링 ON → 2) Ceiling -1.0 dBTP 고정",
                ),
                "audio_cue": "스네어와 킥이 동시에 터지는 0:14 피크가 높습니다.",
                "ear_check": "트루피크 미터가 -1.0 dBTP 아래에 머물면 완료입니다.",
            },
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP, 24bit/48kHz WAV",
            "shortform_cut_strategy": "0:14부터 15초",
        },
    }

    normalized = deep_coach._validate_and_normalize_coaching_json(
        rich_raw, highlight_offset=20.0, clip_dur=36.0, lang="ko"
    )
    assert len(normalized["timecode_notes"]) == 4
    assert normalized["producer_directing"]["song_sec"] == 32.0
    assert normalized["producer_directing"]["time_label"] == "0:32"
    assert "low_mud_pct" not in normalized["producer_directing"]["observation"]
    assert "low_mud_pct" not in normalized["daw_prescriptions"][0]["audio_cue"]

    repaired, meta = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=normalized,
        anchor=anchor,
        metering=metering,
        context_info=ctx,
        lang="ko",
    )
    assert meta["kb_fallback_slots"] == []
    # Stage 1 snapped wrong current LUFS inside producer_directing & audio_cue
    assert "-9.1 LUFS" in repaired["producer_directing"]["observation"]
    assert "-9.1 LUFS" in repaired["daw_prescriptions"][0]["audio_cue"]
    # Unsafe EQ -6.0dB clamped to -3.0dB, while GR -3.0dB, Soft Clipper +2.0dB, Input Gain +4.5dB preserved
    logic_chain0 = repaired["daw_prescriptions"][0]["daw_plugins"]["logic"]
    assert "-3.0dB" in logic_chain0
    assert "-6.0dB" not in logic_chain0
    assert "GR -3.0dB" in logic_chain0
    assert "Soft Clipper +2.0dB" in repaired["daw_prescriptions"][1]["daw_plugins"]["logic"]
    assert "Input Gain +4.5dB" in repaired["daw_prescriptions"][1]["daw_plugins"]["logic"]

    # Backwards compatibility: payload omitting new deep fields validates & verifies cleanly
    legacy_raw = {
        "headline": "현재 통합 음압 -9.1 LUFS 상태입니다.",
        "ear_audit": rich_raw["ear_audit"],
        "timecode_notes": rich_raw["timecode_notes"][:2],
        "daw_prescriptions": [
            _sample_rx(title="저음 정리", fact="중저역 공명 225Hz", knob="Channel EQ: 225Hz -2.5dB"),
            _sample_rx(title="음압 확보", fact="현재 평균 음압 -9.1 LUFS", knob="Limiter Input Gain +3.0dB"),
            _sample_rx(title="피크 보호", fact="최대 피크 -1.02 dBTP", knob="Limiter Ceiling -1.0 dBTP"),
        ],
        "release_action": rich_raw["release_action"],
    }
    legacy_norm = deep_coach._validate_and_normalize_coaching_json(
        legacy_raw, highlight_offset=0.0, clip_dur=36.0, lang="ko"
    )
    assert "producer_directing" not in legacy_norm
    assert legacy_norm["daw_prescriptions"][0]["audio_cue"] == ""
    assert legacy_norm["daw_prescriptions"][0]["ear_check"] == ""
    legacy_repaired, legacy_meta = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=legacy_norm,
        anchor=anchor,
        metering=metering,
        context_info=ctx,
        lang="ko",
    )
    assert legacy_meta["kb_fallback_slots"] == []
    assert len(legacy_repaired["daw_prescriptions"]) == 3


def test_stage2_patch_preserves_audio_cue_and_ear_check() -> None:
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

    coaching = {
        "headline": "처방 안내",
        "ear_audit": {
            "vocal_tone_and_diction": "좋아요 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "좋아요 → 프로듀서 제안: 유지",
            "hook_memorability": "좋아요 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {"clip_sec": 2, "song_sec": 2.0, "time_label": "0:02", "tag": "MIX_BOTTLENECK", "comment": "뭉침", "action_fix": "컷"},
            {"clip_sec": 14, "song_sec": 14.0, "time_label": "0:14", "tag": "KILLING_PART", "comment": "훅", "action_fix": "유지"},
        ],
        "daw_prescriptions": [
            {
                **_sample_rx(
                    title="저음 부스트",
                    fact="중저역 공명 225Hz",
                    knob="Channel EQ: 225Hz +3.0dB 부스트로 저음을 키우세요",
                ),
                "audio_cue": "0:08 후렴 첫 마디에서 저역 패드가 보컬을 가립니다.",
                "ear_check": "모노 체크 시 보컬 가슴 울림만 남고 멍함은 사라져야 합니다.",
            },
            _sample_rx(title="치찰음 정리", fact="치찰음 피크 6700Hz", knob="DeEsser 2: 6700Hz -3.0dB 감쇄"),
            _sample_rx(title="트루피크 제어", fact="최대 피크 -1.00 dBTP", knob="Adaptive Limiter Out Ceiling -1.0 dBTP"),
        ],
        "release_action": {"mastering_target": "-1.0 dBTP", "shortform_cut_strategy": "0:14"},
    }

    def _mock_repair_minimal(rx_list, bad_indices, _anchor):
        assert bad_indices == [0]
        patched = list(rx_list)
        patched[0] = _sample_rx(
            title="저음 뭉침 정리",
            fact="중저역 공명 225Hz",
            knob="Channel EQ: 225Hz -2.5dB (Q 2.2) 컷",
        )
        return patched

    fixed, meta = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=coaching,
        anchor=anchor,
        metering=metering,
        context_info=ctx,
        lang="ko",
        text_repair_fn=_mock_repair_minimal,
    )
    assert meta["text_patch_applied"] is True
    assert meta["kb_fallback_slots"] == []
    assert fixed["daw_prescriptions"][0]["audio_cue"] == "0:08 후렴 첫 마디에서 저역 패드가 보컬을 가립니다."
    assert fixed["daw_prescriptions"][0]["ear_check"] == "모노 체크 시 보컬 가슴 울림만 남고 멍함은 사라져야 합니다."


def test_truncated_json_retries_once_without_thinking() -> None:
    metering = _sample_metering(lufs=-9.4, tp=-1.0)
    ctx = _sample_context()
    calls: list[dict] = []

    valid_json = {
        "headline": "현재 통합 음압 -9.4 LUFS 상태입니다.",
        "producer_directing": {
            "title": "후렴 직전 브레스 뮤트",
            "moment_sec": 12,
            "observation": "후렴 직전 리듬 공간이 촘촘합니다.",
            "studio_move": "0.5박자 반주 뮤트로 보컬 진입을 띄우세요.",
        },
        "ear_audit": {
            "vocal_tone_and_diction": "선명합니다 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "단단합니다 → 프로듀서 제안: 유지",
            "hook_memorability": "기억에 남습니다 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {"clip_sec": 3, "tag": "MIX_BOTTLENECK", "comment": "저음", "action_fix": "컷"},
            {"clip_sec": 12, "tag": "KILLING_PART", "comment": "훅", "action_fix": "강조"},
        ],
        "daw_prescriptions": [
            _sample_rx(title="저음 뭉침 정리", fact="중저역 공명 225Hz", knob="Channel EQ: 225Hz -2.5dB (Q 2.2) 컷"),
            _sample_rx(title="치찰음 정리", fact="치찰음 피크 6700Hz", knob="DeEsser 2: 6700Hz -3.0dB 감쇄"),
            _sample_rx(title="피크 보호", fact="최대 피크 -1.00 dBTP", knob="Limiter Ceiling -1.0 dBTP"),
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP",
            "shortform_cut_strategy": "0:12부터 15초",
        },
    }

    def _fake_post(api_key, model, payload, timeout_sec=28.0):
        calls.append(payload)
        if len(calls) == 1:
            return {
                "candidates": [
                    {
                        "finishReason": "MAX_TOKENS",
                        "content": {"parts": [{"text": '{"headline": "truncated '}]},
                    }
                ],
                "usageMetadata": {"promptTokenCount": 1000, "candidatesTokenCount": 8192},
            }
        return {
            "candidates": [
                {
                    "finishReason": "STOP",
                    "content": {"parts": [{"text": json.dumps(valid_json, ensure_ascii=False)}]},
                }
            ],
            "usageMetadata": {"promptTokenCount": 1020, "candidatesTokenCount": 900},
        }

    with (
        patch.object(deep_coach, "_load_runtime_config", return_value={"gemini_api_key": "fake-key", "gemini_audio_model": "gemini-4-hydrogen"}),
        patch.object(deep_coach, "_post_gemini_generate", side_effect=_fake_post),
    ):
        res = deep_coach.generate_deep_audio_coaching(
            mp3_bytes=b"FAKE_MP3",
            clip_dur=36.0,
            highlight_offset=10.0,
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

    assert len(calls) == 2
    assert "thinkingConfig" in calls[0]["generationConfig"]
    assert "thinkingConfig" not in calls[1]["generationConfig"]
    assert calls[1]["generationConfig"]["maxOutputTokens"] == 8192
    assert res["coaching"]["producer_directing"]["title"] == "후렴 직전 브레스 뮤트"


def test_clip_relative_prose_timestamps_rewritten_to_full_song_time() -> None:
    raw_reviewer = {
        "headline": "후렴 진입 임팩트가 좋습니다.",
        "producer_directing": {
            "title": "코러스 직전 반 박자 뮤트 드롭",
            "moment_sec": 8,
            "observation": "08초 부근, 09초 코러스 진입 시 반주와 보컬이 동시에 붙습니다.",
            "studio_move": "08초 직전 반 박자만 반주를 덜어내세요.",
        },
        "ear_audit": {
            "vocal_tone_and_diction": "좋습니다 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "좋습니다 → 프로듀서 제안: 유지",
            "hook_memorability": "좋습니다 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {
                "clip_sec": 15,
                "tag": "KILLING_PART",
                "comment": "15초 '나를 태워도 좋아' 후렴 구간에서도 보컬이 또렷합니다.",
                "action_fix": "15초 후렴에 더블링을 10% 열어주세요.",
            },
            {
                "clip_sec": 24,
                "tag": "ARRANGEMENT_TIP",
                "comment": "24초 부근에서 브리지로 넘어갑니다.",
                "action_fix": "24초 직전에 리버브 테일을 정리하세요.",
            },
        ],
        "daw_prescriptions": [
            {
                **_sample_rx(title="초반 훅 배치", fact="Intro 18%", knob="딜레이 470ms → 0~3초 구간에만 은은하게 오토메이션"),
                "audio_cue": "클립 시작 0~4초 구간에서 반주가 깔리며 보컬이 바로 들어옵니다.",
                "ear_check": "초반 5초 안에 곡을 넘기지 않고 15초 숏폼 공략도 수월한지 확인하세요.",
            },
            _sample_rx(title="음압 확보", fact="-14.6 LUFS", knob="Limiter Ceiling -1.0 dBTP"),
            _sample_rx(title="보컬 존재감", fact="Presence 16.1%", knob="EQ 3kHz +1.5dB"),
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP",
            "shortform_cut_strategy": "0:55부터 15초",
        },
    }

    norm_rev = deep_coach._validate_and_normalize_coaching_json(
        raw_reviewer, highlight_offset=47.0, clip_dur=36.0, lang="ko"
    )
    assert norm_rev["producer_directing"]["time_label"] == "0:55"
    assert "0:55 부근" in norm_rev["producer_directing"]["observation"]
    assert "0:56 코러스" in norm_rev["producer_directing"]["observation"]
    assert "0:55 직전" in norm_rev["producer_directing"]["studio_move"]

    norm_shot = deep_coach._validate_and_normalize_coaching_json(
        raw_reviewer, highlight_offset=112.0, clip_dur=36.0, lang="ko"
    )
    assert norm_shot["timecode_notes"][0]["time_label"] == "2:07"
    assert "2:07 '나를 태워도 좋아' 후렴" in norm_shot["timecode_notes"][0]["comment"]
    assert norm_shot["timecode_notes"][1]["time_label"] == "2:16"
    assert "2:16 부근" in norm_shot["timecode_notes"][1]["comment"]
    assert "2:16 직전" in norm_shot["timecode_notes"][1]["action_fix"]
    assert "1:52~1:56 구간에서" in norm_shot["daw_prescriptions"][0]["audio_cue"]
    # Duration guards MUST stay intact
    assert "초반 5초 안에" in norm_shot["daw_prescriptions"][0]["ear_check"]
    assert "15초 숏폼 공략" in norm_shot["daw_prescriptions"][0]["ear_check"]
    assert "0~3초 구간에만" in norm_shot["daw_prescriptions"][0]["plugin_and_knob"]


def test_full_track_schema_c_without_daw_prescriptions_and_note_stage1_clamp() -> None:
    schema = deep_coach._RESPONSE_SCHEMA
    assert "daw_prescriptions" not in schema["required"]
    assert "daw_prescriptions" not in schema["properties"]
    note_props = schema["properties"]["timecode_notes"]["items"]["properties"]
    note_req = schema["properties"]["timecode_notes"]["items"]["required"]
    assert "section_label" in note_props
    assert "section_label" in note_req
    assert "measured_fact" in note_props
    assert "measured_fact" in note_req
    assert "ear_check" in note_props
    assert "ear_check" in note_req

    metering = _sample_metering(lufs=-9.2, tp=-1.0)
    ctx = _sample_context()
    raw_c = {
        "headline": "도입부 기타와 후렴 보컬 대비가 뚜렷합니다.",
        "producer_directing": {
            "title": "아웃트로 속삭임 여백 연출",
            "moment_sec": 182,
            "observation": "마지막 속삭임 직전 잔향이 살짝 남습니다.",
            "studio_move": "리버브 테일을 반 박자 일찍 페이드아웃하세요.",
        },
        "ear_audit": {
            "vocal_tone_and_diction": "또렷합니다 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "구성이 안정적입니다 → 프로듀서 제안: 유지",
            "hook_memorability": "후렴 각인력이 좋습니다 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {
                "clip_sec": 12,
                "section_label": "인트로 · 벌스 1",
                "tag": "ARRANGEMENT_TIP",
                "measured_fact": "템포 120 BPM · 인트로 도입부",
                "comment": "잔잔한 어쿠스틱 도입이 좋습니다.",
                "action_fix": "보컬 150Hz 이하 HPF 정리하세요.",
                "ear_check": "모노 전환 시 보컬 중심이 또렷한지 확인하세요.",
            },
            {
                "clip_sec": 135,
                "section_label": "최종 후렴",
                "tag": "KILLING_PART",
                "measured_fact": "스테레오 폭 34%",
                "comment": "클라이맥스 폭발력이 좋습니다.",
                "action_fix": "코러스 화음 폭을 살짝 넓히세요.",
                "ear_check": "볼륨 매칭 A/B에서 답답하지 않고 좌우로 펼쳐지는지 확인하세요.",
            },
            {
                "clip_sec": 55,
                "section_label": "코러스 1 진입",
                "tag": "MIX_BOTTLENECK",
                "measured_fact": "현재 평균 음압 -15.4 LUFS · low_mud_pct 29%",
                "comment": "현재 평균 음압 -15.4 LUFS 구간에서 low_mud_pct 때문에 보컬이 살짝 묻힙니다.",
                "action_fix": "반주 버스 EQ 225Hz -6.5dB (Q 2.0) 다이나믹 컷 적용하세요.",
                "ear_check": "현재 평균 음압 -15.4 LUFS 기준 모노 체크 시 보컬 자음이 또렷하면 완료입니다.",
            },
            {
                "clip_sec": 100,
                "section_label": "벌스 2 전환",
                "tag": "MIX_BOTTLENECK",
                "measured_fact": "280Hz 중저역 공명",
                "comment": "전환부 저음이 두껍습니다.",
                "action_fix": "신스 버스 EQ 280Hz -5.0dB 컷 적용하세요.",
                "ear_check": "드럼과 베이스만 솔로로 들었을 때 킥 어택이 살아나는지 확인하세요.",
            },
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP, 24bit/48kHz WAV",
            "shortform_cut_strategy": "0:55~1:10 15초 숏폼 추천",
        },
    }

    norm = deep_coach._validate_and_normalize_coaching_json(
        raw_c, highlight_offset=0.0, clip_dur=190.0, lang="ko"
    )
    assert norm["daw_prescriptions"] == []
    # Chronologically sorted across full song
    assert [n["song_sec"] for n in norm["timecode_notes"]] == [12.0, 55.0, 100.0, 135.0]
    assert norm["timecode_notes"][0]["section_label"] == "인트로 · 벌스 1"
    assert "low_mud_pct" not in norm["timecode_notes"][1]["measured_fact"]
    assert "low_mud_pct" not in norm["timecode_notes"][1]["comment"]

    # Fix mode: Stage 1 snaps LUFS & clamps -6.5dB -> -3.0dB
    anchor_fix = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=[{"module_id": "M01_MUD_LOW", "status": "warning"}],
        final_score=64.0,
        lang="ko",
    )
    rep_fix, meta_fix = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=norm,
        anchor=anchor_fix,
        metering=metering,
        context_info=ctx,
        lang="ko",
    )
    assert "-9.2 LUFS" in rep_fix["timecode_notes"][1]["measured_fact"]
    assert "-9.2 LUFS" in rep_fix["timecode_notes"][1]["comment"]
    assert "-9.2 LUFS" in rep_fix["timecode_notes"][1]["ear_check"]
    assert "-3.0dB" in rep_fix["timecode_notes"][1]["action_fix"]
    assert "-6.5dB" not in rep_fix["timecode_notes"][1]["action_fix"]
    assert meta_fix["snapped_metrics"] >= 3
    assert meta_fix["clamped_knobs"] >= 1

    # Polish mode: clamps -6.5dB -> -1.8dB
    anchor_polish = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=[
            {"module_id": "M15_CHART_READY_STRENGTH", "status": "good"},
            {"module_id": "M01_MUD_LOW", "status": "tip"},
        ],
        final_score=82.0,
        lang="ko",
    )
    rep_polish, _ = deep_coach_verifier.verify_and_repair_coaching(
        coaching_obj=norm,
        anchor=anchor_polish,
        metering=metering,
        context_info=ctx,
        lang="ko",
    )
    assert "-1.8dB" in rep_polish["timecode_notes"][1]["action_fix"]


def test_full_track_anti_overlap_deduplicates_clustered_timestamps() -> None:
    raw = {
        "headline": "전곡 밸런스가 탄탄합니다.",
        "producer_directing": {
            "title": "아웃트로 여운 정리",
            "moment_sec": 160,
            "observation": "마지막 후렴 끝자락 여백",
            "studio_move": "리버브 테일을 짧게 정리하세요.",
        },
        "ear_audit": {
            "vocal_tone_and_diction": "좋습니다 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "좋습니다 → 프로듀서 제안: 유지",
            "hook_memorability": "좋습니다 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {"clip_sec": 15, "section_label": "인트로", "tag": "ARRANGEMENT_TIP", "comment": "도입", "action_fix": "유지"},
            {"clip_sec": 19, "section_label": "인트로2", "tag": "MIX_BOTTLENECK", "comment": "중복 근접", "action_fix": "정리"},
            {"clip_sec": 65, "section_label": "코러스 1", "tag": "KILLING_PART", "comment": "후렴", "action_fix": "강조"},
            {"clip_sec": 120, "section_label": "브리지", "tag": "ARRANGEMENT_TIP", "comment": "전환", "action_fix": "유지"},
            {"clip_sec": 163, "section_label": "아웃트로", "tag": "KILLING_PART", "comment": "디렉팅 중복", "action_fix": "유지"},
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP",
            "shortform_cut_strategy": "1:05~1:20",
        },
    }

    norm = deep_coach._validate_and_normalize_coaching_json(
        raw, highlight_offset=0.0, clip_dur=190.0, lang="ko"
    )
    secs = [n["song_sec"] for n in norm["timecode_notes"]]
    assert len(secs) == 3
    assert 19.0 not in secs
    assert 163.0 not in secs
    assert secs == [15.0, 65.0, 120.0]


def test_server_fallback_anchor_handles_sections_without_energy_key() -> None:
    metering = _sample_metering(lufs=-10.2, tp=-0.95)
    metering["structure_analysis"] = {
        "sections": [
            {"name": "Intro", "start_sec": 0.0, "end_sec": 20.0, "time_label": "0:00 ~ 0:20"},
            {"name": "Verse 1", "start_sec": 20.0, "end_sec": 60.0, "time_label": "0:20 ~ 1:00"},
            {"name": "Chorus 1", "start_sec": 60.0, "end_sec": 100.0, "time_label": "1:00 ~ 1:40"},
            {"name": "Outro", "start_sec": 100.0, "end_sec": 140.0, "time_label": "1:40 ~ 2:20"},
        ]
    }
    ctx = _sample_context()
    anchor = deep_coach_verifier.build_deep_coach_anchor(
        metering=metering,
        context_info=ctx,
        sound_doctor_items=None,
        final_score=68.0,
        lang="ko",
    )
    assert anchor["doctor_source"] == "server_recomputed"
    assert len(anchor["anchor_slots"]) == 3


def test_deep_coach_falls_back_to_openai_gpt_audio_without_response_format() -> None:
    import urllib.error
    import io

    metering = _sample_metering(lufs=-10.2, tp=-1.0)
    ctx = _sample_context()
    valid_json = {
        "headline": "후렴 에너지가 잘 살아 있습니다.",
        "producer_directing": {
            "title": "후렴 직전 반 박자 뮤트",
            "moment_sec": 30,
            "observation": "후렴 진입 전 드럼 필인이 겹칩니다.",
            "studio_move": "반 박자 뮤트를 적용하세요.",
        },
        "ear_audit": {
            "vocal_tone_and_diction": "또렷합니다 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "안정적입니다 → 프로듀서 제안: 유지",
            "hook_memorability": "선명합니다 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {
                "clip_sec": 12,
                "section_label": "벌스 1",
                "tag": "MIX_BOTTLENECK",
                "measured_fact": "평균 음압 -10.2 LUFS",
                "comment": "중저역이 살짝 뭉칩니다.",
                "action_fix": "300Hz 부근을 1.5dB 감쇠하세요.",
                "ear_check": "모노에서 보컬 중심을 확인하세요.",
            },
            {
                "clip_sec": 45,
                "section_label": "후렴 1",
                "tag": "KILLING_PART",
                "measured_fact": "최대 피크 -1.0 dBTP",
                "comment": "후렴 보컬 에너지가 선명하게 살아 있습니다.",
                "action_fix": "후렴 직전 리버브 테일을 살짝 정리하세요.",
                "ear_check": "이어폰에서 보컬 진입이 또렷한지 확인하세요.",
            },
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP",
            "shortform_cut_strategy": "0:30부터 15초",
        },
    }

    seen_oa: list[dict] = []

    def _fail_gemini(api_key, model, payload, timeout_sec=28.0):
        raise urllib.error.HTTPError("https://example.com", 503, "Unavailable", None, io.BytesIO(b"down"))

    class _FakeResp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self) -> bytes:
            return json.dumps(
                {
                    "choices": [
                        {
                            "finish_reason": "stop",
                            "message": {"content": json.dumps(valid_json, ensure_ascii=False)},
                        }
                    ],
                    "usage": {"prompt_tokens": 1000, "completion_tokens": 500, "total_tokens": 1500},
                }
            ).encode("utf-8")

    def _fake_urlopen(req, timeout=45.0):
        seen_oa.append({"url": req.full_url, "body": json.loads(req.data.decode("utf-8"))})
        return _FakeResp()

    with (
        patch.object(
            deep_coach,
            "_load_runtime_config",
            return_value={
                "gemini_api_key": "fake-gem",
                "gemini_audio_model": "gemini-helium",
                "openai_api_key": "sk-oa-test",
                "openai_audio_model": "gpt-audio-1.5",
            },
        ),
        patch.object(deep_coach, "_post_gemini_generate", side_effect=_fail_gemini),
        patch.object(deep_coach.urllib.request, "urlopen", side_effect=_fake_urlopen),
    ):
        res = deep_coach.generate_deep_audio_coaching(
            mp3_bytes=b"FAKE_MP3",
            clip_dur=60.0,
            highlight_offset=0.0,
            metering=metering,
            context_info=ctx,
            lang="ko",
        )

    assert res["model"] == "gpt-audio-1.5"
    assert len(seen_oa) == 1
    assert seen_oa[0]["url"] == "https://api.openai.com/v1/chat/completions"
    assert "response_format" not in seen_oa[0]["body"]
    assert res["usage"]["estimated_usd"] == round((1000 / 1e6) * 2.50 + (500 / 1e6) * 10.00, 6)

    # Also verify gemini-helium pricing branch ($1.50 / $7.50)
    def _ok_gemini(api_key, model, payload, timeout_sec=28.0):
        return {
            "candidates": [
                {"finishReason": "STOP", "content": {"parts": [{"text": json.dumps(valid_json, ensure_ascii=False)}]}}
            ],
            "usageMetadata": {"promptTokenCount": 1_000_000, "candidatesTokenCount": 1_000_000},
        }

    with (
        patch.object(
            deep_coach,
            "_load_runtime_config",
            return_value={
                "gemini_api_key": "fake-gem",
                "gemini_audio_model": "gemini-helium",
                "openai_api_key": "",
                "openai_audio_model": "gpt-audio-1.5",
            },
        ),
        patch.object(deep_coach, "_post_gemini_generate", side_effect=_ok_gemini),
    ):
        res_gem = deep_coach.generate_deep_audio_coaching(
            mp3_bytes=b"FAKE_MP3",
            clip_dur=60.0,
            highlight_offset=0.0,
            metering=metering,
            context_info=ctx,
            lang="ko",
        )
    assert res_gem["model"] == "gemini-helium"
    assert res_gem["usage"]["estimated_usd"] == 9.0


def test_deep_coach_falls_back_on_gemini_empty_candidates_and_strips_env_bom(tmp_path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_bytes("\ufeffexport GEMINI_AUDIO_MODEL='gemini-helium'\n".encode("utf-8"))
    parsed = deep_coach._parse_env_file(env_file)
    assert parsed == {"GEMINI_AUDIO_MODEL": "gemini-helium"}

    metering = _sample_metering(lufs=-10.2, tp=-1.0)
    ctx = _sample_context()
    valid_json = {
        "headline": "후렴 에너지가 잘 살아 있습니다.",
        "producer_directing": {
            "title": "후렴 직전 반 박자 뮤트",
            "moment_sec": 30,
            "observation": "후렴 진입 전 드럼 필인이 겹칩니다.",
            "studio_move": "반 박자 뮤트를 적용하세요.",
        },
        "ear_audit": {
            "vocal_tone_and_diction": "또렷합니다 → 프로듀서 제안: 유지",
            "arrangement_and_groove": "안정적입니다 → 프로듀서 제안: 유지",
            "hook_memorability": "선명합니다 → 프로듀서 제안: 유지",
        },
        "timecode_notes": [
            {
                "clip_sec": 12,
                "section_label": "벌스 1",
                "tag": "MIX_BOTTLENECK",
                "measured_fact": "평균 음압 -10.2 LUFS",
                "comment": "중저역이 살짝 뭉칩니다.",
                "action_fix": "300Hz 부근을 1.5dB 감쇠하세요.",
                "ear_check": "모노에서 보컬 중심을 확인하세요.",
            },
            {
                "clip_sec": 45,
                "section_label": "후렴 1",
                "tag": "KILLING_PART",
                "measured_fact": "최대 피크 -1.0 dBTP",
                "comment": "후렴 보컬 에너지가 선명하게 살아 있습니다.",
                "action_fix": "후렴 직전 리버브 테일을 살짝 정리하세요.",
                "ear_check": "이어폰에서 보컬 진입이 또렷한지 확인하세요.",
            },
        ],
        "release_action": {
            "mastering_target": "-1.0 dBTP",
            "shortform_cut_strategy": "0:30부터 15초",
        },
    }

    class _FakeResp:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self) -> bytes:
            return json.dumps(
                {
                    "choices": [
                        {
                            "finish_reason": "stop",
                            "message": {"content": json.dumps(valid_json, ensure_ascii=False)},
                        }
                    ],
                    "usage": {"prompt_tokens": 200, "completion_tokens": 100, "total_tokens": 300},
                }
            ).encode("utf-8")

    with (
        patch.object(
            deep_coach,
            "_load_runtime_config",
            return_value={
                "gemini_api_key": "fake-gem",
                "gemini_audio_model": "gemini-helium",
                "openai_api_key": "sk-oa-test",
                "openai_audio_model": "gpt-audio-1.5",
            },
        ),
        patch.object(deep_coach, "_post_gemini_generate", return_value={"candidates": []}),
        patch.object(deep_coach.urllib.request, "urlopen", return_value=_FakeResp()),
    ):
        res = deep_coach.generate_deep_audio_coaching(
            mp3_bytes=b"FAKE_MP3",
            clip_dur=60.0,
            highlight_offset=0.0,
            metering=metering,
            context_info=ctx,
            lang="ko",
        )
    assert res["model"] == "gpt-audio-1.5"
