"""
KKIRI AI v5.0 — Tier 2 Audio-Native Hybrid Coaching Engine & Supabase Shell Guard

Combines:
- Exact CPU studio physical metering facts (pro_dsp.py) to prevent LLM hallucination
- 45s 96kbps MP3 highlight clip sent to Gemini 2.5 Flash Audio API (Structured JSON)
- Server-side Supabase JWT verification, per-user concurrency lock, IP/day quota guard,
  and post-success shell deduction (consume_shells RPC).
"""

from __future__ import annotations

import base64
import json
import re
import time
import urllib.error
import urllib.request
from typing import Any

from deep_coach_support import (
    _DAW_LABELS,
    _HERE_DIR,
    _RESPONSE_SCHEMA,
    _ROOT_DIR,
    SupabaseShellGuard,
    _fmt_sec,
    _load_runtime_config,
    _parse_env_file,
    _resolve_ffmpeg_binary,
    slice_highlight_mp3_bytes,
)
from scoring_engine import evaluate_tonal_corridor, is_lossy_filename


def _build_coaching_prompt(
    metering: dict[str, Any],
    context_info: dict[str, Any],
    highlight_offset: float,
    clip_dur: float,
    daw_id: str,
    lang: str,
) -> str:
    daw_desc = _DAW_LABELS.get(daw_id, _DAW_LABELS["universal"])
    is_instrumental = bool(context_info.get("is_instrumental", False))
    file_name_hint = str(context_info.get("file_name", "Untitled Track"))
    source_is_lossy = bool(
        context_info.get("source_is_lossy")
        or metering.get("source_is_lossy")
        or is_lossy_filename(file_name_hint)
    )
    detected_genre = str(context_info.get("detected_genre", "unknown"))
    tonal_pink = metering.get("tonal_balance_pink")
    tonal_corridor = metering.get("tonal_corridor")
    if not isinstance(tonal_corridor, dict) and isinstance(tonal_pink, dict):
        tonal_corridor = evaluate_tonal_corridor(tonal_pink, detected_genre.lower(), is_lossy=source_is_lossy)

    facts_payload = {
        "track_title_hint": file_name_hint,
        "detected_genre": detected_genre,
        "source_is_lossy": source_is_lossy,
        "is_instrumental": is_instrumental,
        "bpm": context_info.get("bpm"),
        "key_name": context_info.get("key_name"),
        "highlight_clip_start_sec_in_song": round(highlight_offset, 1),
        "highlight_clip_duration_sec": round(clip_dur, 1),
        "studio_metering": {
            "loudness_standard": metering.get("loudness_standard"),
            "true_peak": metering.get("true_peak"),
            "stereo_phase": metering.get("stereo_phase"),
            "mix_separation_proxy": metering.get("mix_separation_proxy"),
            "spectral_bands_ms": metering.get("spectral_bands_ms"),
            "tonal_balance_pink": tonal_pink,
            "tonal_corridor": tonal_corridor,
            "structure_analysis": {
                k: v
                for k, v in (metering.get("structure_analysis") or {}).items()
                if k != "sections"
            },
        },
        "spectral_profile": context_info.get("spectral_profile", {}),
        "target_daw": daw_desc,
    }

    if lang == "en":
        lang_rule = (
            "LANGUAGE & TONE REQUIREMENT: Write 100% of all JSON string values in warm, clear, "
            "approachable US producer English for indie / self-producing musicians (NOT intimidating lab jargon). "
            "NEVER use Korean characters. NEVER leak raw JSON snake_case key names like `low_mud_pct` or `true_peak_dbtp`. "
            "Explain *why* something matters to the listener's ear, and keep knob instructions to the 2–3 essential controls."
        )
    else:
        lang_rule = (
            "LANGUAGE & TONE REQUIREMENT (매우 중요 — 비전문가·인디 뮤지션도 단번에 이해할 수 있게 작성):\n"
            "- 모든 문장은 친절하고 실용적인 한국어 음악 프로듀서 말투(`~해요`, `~됩니다`)로 작성하세요.\n"
            "- 전문 음향 엔지니어만 아는 어려운 영어 용어·콩글리시·JSON 변수명을 절대 그대로 쓰지 마세요.\n"
            "  * `target_element` (처방 제목): 반드시 쉬운 한국어로 작성 (예: '전체 소리 찢어짐(클리핑) 방지', '보컬을 가리는 저음 먹먹함 정리', '귀를 찌르는 고음·치찰음 다듬기'). 'Master Bus True Peak & ISP headroom Control' 같은 영어 제목 절대 금지!\n"
            "  * `measured_fact` (실측 수치 배지): `low_mud_pct`, `harsh_peak_hz`, `sibilance_peak_hz`, `integrated_lufs`, `true_peak_dbtp` 같은 영어 변수명(snake_case) 복사 절대 금지! 반드시 읽기 쉬운 한국어로 번역 (예: '최대 피크 +0.22 dBTP (소리 찢어짐 주의)', '215Hz 저음 뭉침 (저역 비중 20.4%)', '2.5kHz 날카로운 고음 · 6kHz 치찰음').\n"
            "  * `why_and_effect`: 청취자가 귀로 느끼는 문제점과 고쳤을 때 좋아지는 점을 쉬운 한국어 1문장으로 설명 (`clean headroom`, `dynamic EQ`, `널멀라이제이션` 같은 불필요한 영어/오타 표현 금지 → '여유 공간', '다이나믹 EQ', '음량 자동 맞춤'으로 표현).\n"
            "  * `plugin_and_knob` & `daw_plugins`: 초보자도 바로 따라 할 수 있게 **플러그인 이름 + 핵심 수치 2~3개 + 쉬운 행동 설명**만 간결하게 적으세요. (예: 'Channel EQ 열기 → 215Hz를 -2.5dB 낮추기 (폭 Q 2.2 · 먹먹한 저음 정리)'). Attack/Release/Lookahead/Bandwidth 같은 세부 노브를 5~6개씩 나열해 부담을 주지 마세요.\n"
            "  * 단위(`Hz`, `dB`, `LUFS`, `dBTP`)와 실제 DAW 플러그인 이름(`Channel EQ`, `EQ Eight` 등)만 영문 표기를 유지하세요."
        )

    json_contract = (
        "OUTPUT JSON SCHEMA (return ONLY a single valid JSON object matching these exact keys):\n"
        "{\n"
        '  "headline": "1-sentence clear, encouraging verdict on the song\'s biggest strength and the #1 fix that will make it sound pro",\n'
        '  "ear_audit": {\n'
        '    "vocal_tone_and_diction": "what the vocal sounds like to a listener (or if is_instrumental is true or no vocals are heard, how the lead melody & center space feel), ending with one easy-to-follow tip (`→ 이렇게 해보세요: ...` in Korean / `→ Fix: ...` in English)",\n'
        '    "arrangement_and_groove": "how the drums, bass, and groove feel together, ending with one direct tip (`→ 이렇게 해보세요: ...` in Korean / `→ Fix: ...` in English)",\n'
        '    "hook_memorability": "how memorable the chorus/hook is for listeners and short-form clips, ending with one direct tip (`→ 이렇게 해보세요: ...` in Korean / `→ Fix: ...` in English)"\n'
        "  },\n"
        '  "timecode_notes": [\n'
        '    {\n'
        '      "clip_sec": 0,\n'
        '      "tag": "KILLING_PART | MIX_BOTTLENECK | ARRANGEMENT_TIP",\n'
        '      "comment": "plain-language description of what stands out or feels slightly off at that exact second",\n'
        '      "action_fix": "simple, actionable edit to apply at this moment (only key Hz/dB or arrangement cue, easy to follow)"\n'
        '    }\n'
        "  ],\n"
        '  "daw_prescriptions": [\n'
        '    {\n'
        '      "target_element": "plain-language problem title (MUST be plain Korean when lang=ko, NEVER English-only)",\n'
        '      "measured_fact": "human-readable measured stat from studio_metering/spectral_profile (NO raw snake_case keys)",\n'
        '      "why_and_effect": "1 friendly, plain-language sentence: [What sounds off now] → [How much cleaner/punchier it sounds after]",\n'
        '      "plugin_and_knob": "beginner-friendly step: [Processor] → [2–3 key knob numbers: e.g. Hz & dB, or Limiter Ceiling dBTP] + [what it does in plain words]",\n'
        '      "daw_plugins": {\n'
        '        "logic": "easy Logic Pro plugin step (Channel EQ, Compressor, Multipressor, ChromaVerb, Adaptive Limiter) with 2–3 essential numbers",\n'
        '        "ableton": "easy Ableton Live plugin step (EQ Eight, Glue Compressor, Multiband Dynamics, Utility, Limiter) with 2–3 essential numbers",\n'
        '        "fl": "easy FL Studio plugin step (Fruity Parametric EQ 2, Fruity Limiter, Maximus, Fruity Reeverb 2) with 2–3 essential numbers",\n'
        '        "cubase": "easy Cubase plugin step (Frequency 2, VintageCompressor, MultibandCompressor, REVerence, Maximizer) with 2–3 essential numbers",\n'
        '        "free": "easy Free Plugin step (TDR Nova, OTT, LoudMax, Valhalla Supermassive, Youlean Loudness Meter) with 2–3 essential numbers"\n'
        '      }\n'
        '    }\n'
        "  ],\n"
        '  "release_action": {\n'
        '    "mastering_target": "easy-to-understand loudness/peak goal for Spotify/YouTube/Melon release",\n'
        '    "shortform_cut_strategy": "concrete Reels/TikTok/Shorts 15s highlight cut & visual/hook tip"\n'
        "  }\n"
        "}\n"
        "Constraints: `timecode_notes` MUST have 2 or 3 items (`clip_sec` integer 0..clip_dur, `tag` strictly one of KILLING_PART, MIX_BOTTLENECK, ARRANGEMENT_TIP). "
        "`daw_prescriptions` MUST have exactly 3 items ordered strictly from Priority 1 (most urgent sonic fix) -> Priority 2 -> Priority 3.\n\n"
    )

    rx_rule = (
        "4. For `daw_prescriptions`, order strictly by urgency (Priority 1 = biggest fix -> Priority 2 -> Priority 3). "
        "In `plugin_and_knob`, give a beginner-friendly studio step with ONLY the 2–3 essential numeric settings (Hz, dB, Q, or Ceiling dBTP) plus a short plain-language explanation—avoid overwhelming micro-knobs. "
        "In `daw_plugins`, translate the EXACT same 2–3 essential numbers into clear stock/free plugin steps for all 5 keys (`logic`, `ableton`, `fl`, `cubase`, `free`).\n"
        if daw_id == "universal"
        else f"4. For `daw_prescriptions`, order strictly by urgency (Priority 1 -> Priority 2 -> Priority 3), give a beginner-friendly step tailored for `{daw_desc}` in `plugin_and_knob` using only 2–3 essential numeric settings, and populate `daw_plugins` (`logic`, `ableton`, `fl`, `cubase`, `free`) with identical essential settings.\n"
    )
    return (
        "You are a friendly, practical music producer & mixing mentor coaching an independent artist.\n"
        "Assume the artist is NOT a veteran mastering engineer—keep explanations clear, warm, encouraging, and jargon-light, "
        "while staying grounded in the exact audio clip and calibrated DSP measurements below.\n\n"
        "STRICT ACCURACY & CLARITY RULES:\n"
        "1. NEVER invent or guess LUFS, dBTP, Phase Correlation, BPM, or Hz measurements that contradict the JSON facts below. "
        "Quote accurate numbers from `studio_metering` or `spectral_profile`, but ALWAYS write them in human-friendly words (NEVER copy raw JSON snake_case field names).\n"
        "2. Ground `daw_prescriptions` in real measured deviations: prioritize bands marked `\"HIGH\"` or `\"LOW\"` in `tonal_corridor` (and `recommended_dsp_hints`), `sibilance_vs_vocal_db > 2.2`, `low_120hz_side_pct > 15`, `vocal_to_mud_db < -2.2`, or clearly audible balance issues in the audio. NEVER invent EQ problems for frequency bands marked `\"OK\"`.\n"
        "3. SAFE DAW KNOB GUARDRAILS (so the user's mix genuinely improves when they apply your steps): keep Master / Stereo Bus EQ adjustments within safe surgical bounds (`±1.0 to ±3.0 dB` max; never suggest destructive ±5–6dB master EQ cuts/boosts), and explicitly specify whether each edit targets an individual Track/Bus (Vocal / Bass / Synth Bus) or Master Bus Mid/Side channel.\n"
        "4. FORMAT-AWARE TRUE PEAK RULE: if `source_is_lossy` is `true` and `integrated_lufs >= -9.5` and `true_peak_dbtp <= 2.4`, do NOT waste Priority 1 of `daw_prescriptions` on MP3 codec inter-sample overshoot; mention `-1.0 dBTP` WAV export safety inside `release_action.mastering_target` instead.\n"
        "5. Use your ears on the attached audio for what numbers cannot hear: vocal tone/emotion, "
        "melodic hook catchiness, drum pocket/groove, arrangement excitement vs monotony, and whether vocals sit cleanly or clash. "
        "Pair every observation with one practical, easy-to-try fix.\n"
        f"6. For `timecode_notes`, provide 2 to 3 concrete moments INSIDE this attached clip, using `clip_sec` as an integer from 0 to {int(clip_dur)}. "
        "Every note MUST include `action_fix` with a clear, practical edit for that second. "
        "Do NOT add the song offset yourself; Python will convert clip_sec to the full-song timestamp.\n"
        f"{rx_rule}"
        f"7. {lang_rule}\n\n"
        f"{json_contract}"
        "MEASURED STUDIO FACTS JSON:\n"
        f"{json.dumps(facts_payload, ensure_ascii=False)}"
    )


def _post_gemini_generate(
    api_key: str,
    model: str,
    payload: dict[str, Any],
    timeout_sec: float = 28.0,
) -> dict[str, Any]:
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
    body = json.dumps(payload).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "x-goog-api-key": api_key,
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        return json.loads(resp.read().decode("utf-8"))


_ALLOWED_TIMECODE_TAGS = {"KILLING_PART", "MIX_BOTTLENECK", "ARRANGEMENT_TIP"}

_SNAKE_KEY_LABELS_KO = {
    "low_mud_pct": "중저음 뭉침 비중",
    "sub_pct": "초저음 비중",
    "mid_body_pct": "중역대 밀도",
    "presence_pct": "보컬·선명도 비중",
    "air_pct": "고음 공기감 비중",
    "mud_peak_hz": "저음 뭉침 대역",
    "boxy_peak_hz": "답답한 중역대",
    "harsh_peak_hz": "거친 고음 대역",
    "sibilance_peak_hz": "치찰음(ㅅ/ㅊ) 대역",
    "kick_fund_hz": "킥 저음 중심",
    "true_peak_dbtp": "최대 피크",
    "integrated_lufs": "평균 음압",
    "low_120hz_side_pct": "저역 좌우 퍼짐",
    "vocal_to_mud_db": "보컬·저음 균형",
    "crest_factor_db": "펀치감 여유",
    "stereo_width_pct": "스테레오 넓이",
    "plr_db": "음압 대비 피크 여유(PLR)",
    "psr_db": "단기 피크 여유(PSR)",
    "sibilance_vs_vocal_db": "치찰음 대비 보컬 밀도",
    "mud_vs_body_db": "중저역 뭉침 밀도",
    "air_10000_16000_pct": "초고역 공기감 비중",
    "low_mid_250_500_db": "250~500Hz 중저역 밸런스",
    "hi_mid_2000_6000_db": "2~6kHz 보컬·선명도 밸런스",
    "air_6000_14000_db": "6~14kHz 고역 공기감",
    "air_6000_16000_db": "6~16kHz 초고역 공기감",
    "source_is_lossy": "손실 압축 포맷 여부",
    "tonal_balance_pink": "대역별 토널 밸런스",
    "tonal_corridor": "장르 표준 밸런스 범위",
}

_SNAKE_KEY_LABELS_EN = {
    "low_mud_pct": "low-mid mud ratio",
    "sub_pct": "sub-bass ratio",
    "mid_body_pct": "midrange body",
    "presence_pct": "vocal presence ratio",
    "air_pct": "high-end air ratio",
    "mud_peak_hz": "mud peak",
    "boxy_peak_hz": "boxy mid peak",
    "harsh_peak_hz": "harsh peak",
    "sibilance_peak_hz": "sibilance peak",
    "kick_fund_hz": "kick fundamental",
    "true_peak_dbtp": "True Peak",
    "integrated_lufs": "integrated loudness",
    "low_120hz_side_pct": "low-end side width",
    "vocal_to_mud_db": "vocal-to-mud balance",
    "crest_factor_db": "dynamic punch",
    "stereo_width_pct": "stereo width",
    "plr_db": "PLR dynamic headroom",
    "psr_db": "PSR short-term dynamics",
    "sibilance_vs_vocal_db": "sibilance-to-vocal density",
    "mud_vs_body_db": "low-mid mud density",
    "air_10000_16000_pct": "top-end air ratio",
    "low_mid_250_500_db": "250–500Hz low-mid balance",
    "hi_mid_2000_6000_db": "2–6kHz presence balance",
    "air_6000_14000_db": "6–14kHz air balance",
    "air_6000_16000_db": "6–16kHz top-end air",
    "source_is_lossy": "lossy format source",
    "tonal_balance_pink": "tonal balance curve",
    "tonal_corridor": "genre tonal target range",
}


def _humanize_jargon(text: str, lang: str = "ko") -> str:
    """Replace accidentally leaked raw JSON snake_case keys and awkward loanword typos."""
    s = str(text or "").strip()
    if not s:
        return s
    mapping = _SNAKE_KEY_LABELS_EN if lang == "en" else _SNAKE_KEY_LABELS_KO
    for raw_key, friendly in mapping.items():
        s = re.sub(rf"(?<![A-Za-z0-9_]){re.escape(raw_key)}(?![A-Za-z0-9_])", friendly, s)
    if lang != "en":
        s = s.replace("널멀라이제이션", "음량 자동 조절").replace("노멀라이제이션", "음량 자동 조절")
    return s


def _validate_and_normalize_coaching_json(
    coaching_obj: Any,
    highlight_offset: float,
    clip_dur: float,
    lang: str = "ko",
) -> dict[str, Any]:
    if not isinstance(coaching_obj, dict):
        raise ValueError("Coaching JSON root must be an object")

    def _req_str(obj: dict[str, Any], key: str, label: str) -> str:
        val = obj.get(key)
        if not isinstance(val, str) or not val.strip():
            raise ValueError(f"Missing or empty string field: {label}")
        return _humanize_jargon(val.strip(), lang=lang)

    headline = _req_str(coaching_obj, "headline", "headline")

    ear_raw = coaching_obj.get("ear_audit")
    if not isinstance(ear_raw, dict):
        raise ValueError("Missing ear_audit object")
    ear_audit = {
        "vocal_tone_and_diction": _req_str(ear_raw, "vocal_tone_and_diction", "ear_audit.vocal_tone_and_diction"),
        "arrangement_and_groove": _req_str(ear_raw, "arrangement_and_groove", "ear_audit.arrangement_and_groove"),
        "hook_memorability": _req_str(ear_raw, "hook_memorability", "ear_audit.hook_memorability"),
    }

    notes_raw = coaching_obj.get("timecode_notes")
    if not isinstance(notes_raw, list) or len(notes_raw) < 2:
        raise ValueError("timecode_notes must contain at least 2 items")
    max_clip_i = max(1, int(round(clip_dur)))
    resolved_notes = []
    for idx, note in enumerate(notes_raw[:3]):
        if not isinstance(note, dict):
            raise ValueError(f"timecode_notes[{idx}] must be an object")
        raw_csec = int(round(float(note.get("clip_sec", 0))))
        clamped_csec = max(0, min(max_clip_i, raw_csec))
        raw_tag = str(note.get("tag", "ARRANGEMENT_TIP")).strip().upper()
        tag = raw_tag if raw_tag in _ALLOWED_TIMECODE_TAGS else "ARRANGEMENT_TIP"
        comment = _req_str(note, "comment", f"timecode_notes[{idx}].comment")
        song_sec = round(float(highlight_offset) + clamped_csec, 1)
        resolved_notes.append(
            {
                "clip_sec": clamped_csec,
                "song_sec": song_sec,
                "time_label": _fmt_sec(song_sec),
                "tag": tag,
                "comment": comment,
                "action_fix": _humanize_jargon(str(note.get("action_fix") or "").strip(), lang=lang),
            }
        )

    rx_raw = coaching_obj.get("daw_prescriptions")
    if not isinstance(rx_raw, list) or len(rx_raw) != 3:
        raise ValueError(f"daw_prescriptions must contain exactly 3 items, got {len(rx_raw) if isinstance(rx_raw, list) else 'non-list'}")
    resolved_rx = []
    for idx, rx in enumerate(rx_raw):
        if not isinstance(rx, dict):
            raise ValueError(f"daw_prescriptions[{idx}] must be an object")
        raw_daws = rx.get("daw_plugins")
        daw_plugins = (
            {
                k: _humanize_jargon(str(raw_daws.get(k) or "").strip(), lang=lang)
                for k in ("logic", "ableton", "fl", "cubase", "free")
                if str(raw_daws.get(k) or "").strip()
            }
            if isinstance(raw_daws, dict)
            else {}
        )
        resolved_rx.append(
            {
                "target_element": _req_str(rx, "target_element", f"daw_prescriptions[{idx}].target_element"),
                "measured_fact": _req_str(rx, "measured_fact", f"daw_prescriptions[{idx}].measured_fact"),
                "why_and_effect": _humanize_jargon(str(rx.get("why_and_effect") or "").strip(), lang=lang),
                "plugin_and_knob": _req_str(rx, "plugin_and_knob", f"daw_prescriptions[{idx}].plugin_and_knob"),
                "daw_plugins": daw_plugins,
            }
        )

    rel_raw = coaching_obj.get("release_action")
    if not isinstance(rel_raw, dict):
        raise ValueError("Missing release_action object")
    release_action = {
        "mastering_target": _req_str(rel_raw, "mastering_target", "release_action.mastering_target"),
        "shortform_cut_strategy": _req_str(rel_raw, "shortform_cut_strategy", "release_action.shortform_cut_strategy"),
    }

    return {
        "headline": headline,
        "ear_audit": ear_audit,
        "timecode_notes": resolved_notes,
        "daw_prescriptions": resolved_rx,
        "release_action": release_action,
    }


def generate_deep_audio_coaching(
    mp3_bytes: bytes,
    clip_dur: float,
    highlight_offset: float,
    metering: dict[str, Any],
    context_info: dict[str, Any],
    daw_id: str = "universal",
    lang: str = "ko",
) -> dict[str, Any]:
    """Call Gemini Flash Audio API with fast failover, JSON validation & cost tracking."""
    cfg = _load_runtime_config()
    api_key = cfg["gemini_api_key"]
    if not api_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    primary_model = cfg["gemini_audio_model"]
    candidate_models = [primary_model]
    if primary_model != "gemini-3.8-flash":
        candidate_models.append("gemini-3.8-flash")

    lang_norm = "en" if str(lang).lower().startswith("en") else "ko"
    daw_norm = daw_id if daw_id in _DAW_LABELS else "universal"

    prompt = _build_coaching_prompt(
        metering=metering,
        context_info=context_info,
        highlight_offset=highlight_offset,
        clip_dur=clip_dur,
        daw_id=daw_norm,
        lang=lang_norm,
    )

    b64_mp3 = base64.b64encode(mp3_bytes).decode("ascii")
    base_payload: dict[str, Any] = {
        "contents": [
            {
                "parts": [
                    {
                        "inline_data": {
                            "mime_type": "audio/mp3",
                            "data": b64_mp3,
                        }
                    },
                    {"text": prompt},
                ]
            }
        ],
        "generationConfig": {
            "temperature": 0.35,
            "maxOutputTokens": 32768,
            "responseMimeType": "application/json",
            "thinkingConfig": {"thinkingLevel": "MEDIUM"},
        },
    }

    raw_resp = None
    used_model = primary_model
    last_err: Exception | None = None
    t0 = time.perf_counter()

    for m_idx, model_name in enumerate(candidate_models):
        payload = json.loads(json.dumps(base_payload))
        try:
            raw_resp = _post_gemini_generate(api_key, model_name, payload, timeout_sec=42.0)
            used_model = model_name
            break
        except urllib.error.HTTPError as e:
            err_body = ""
            try:
                err_body = e.read().decode("utf-8", errors="ignore")
            except Exception:
                pass
            if e.code == 400 and "thinking" in err_body.lower():
                payload["generationConfig"].pop("thinkingConfig", None)
                try:
                    raw_resp = _post_gemini_generate(api_key, model_name, payload, timeout_sec=42.0)
                    used_model = model_name
                    break
                except Exception as retry_err:
                    last_err = retry_err
            elif e.code in (429, 500, 502, 503, 504) and m_idx < len(candidate_models) - 1:
                last_err = RuntimeError(f"{model_name} HTTP {e.code}: {err_body[:200]}")
                continue
            else:
                raise RuntimeError(f"Gemini API HTTP {e.code} ({model_name}): {err_body[:300]}") from e
        except (TimeoutError, urllib.error.URLError, OSError) as net_err:
            last_err = net_err
            if m_idx < len(candidate_models) - 1:
                continue
            raise RuntimeError(f"Gemini API timeout/network failure ({model_name}): {net_err}") from net_err

    if raw_resp is None:
        raise RuntimeError(f"All Gemini candidate models failed: {last_err}")

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    candidates = raw_resp.get("candidates") or []
    if not candidates:
        raise RuntimeError("Gemini API returned no candidates")

    parts = candidates[0].get("content", {}).get("parts", [])
    raw_text = "".join(
        p.get("text", "") for p in parts if isinstance(p, dict) and not p.get("thought")
    ).strip()
    if not raw_text:
        raise RuntimeError("Gemini API returned empty text")

    if raw_text.startswith("```"):
        raw_text = raw_text.strip("`").lstrip("json").strip()
    coaching_obj = _validate_and_normalize_coaching_json(
        json.loads(raw_text),
        highlight_offset=highlight_offset,
        clip_dur=clip_dur,
        lang=lang_norm,
    )

    usage = raw_resp.get("usageMetadata") or {}
    prompt_tokens = int(usage.get("promptTokenCount") or 0)
    cand_tokens = int(usage.get("candidatesTokenCount") or 0)
    thought_tokens = int(usage.get("thoughtsTokenCount") or 0)
    total_tokens = int(usage.get("totalTokenCount") or (prompt_tokens + cand_tokens + thought_tokens))

    audio_tokens = None
    for detail in usage.get("promptTokensDetails") or []:
        if isinstance(detail, dict) and detail.get("modality") == "AUDIO":
            audio_tokens = int(detail.get("tokenCount") or 0)
            break
    if audio_tokens is None:
        audio_tokens = min(prompt_tokens, int(round(clip_dur * 25)))
    text_prompt_tokens = max(0, prompt_tokens - audio_tokens)
    output_tokens_billed = cand_tokens + thought_tokens

    if "4-carbon" in used_model:
        # Gemini 4 Carbon: Input $4.00/1M, Output (incl. thoughts) $20.00/1M
        usd_cost = (prompt_tokens / 1_000_000.0) * 4.00 + (output_tokens_billed / 1_000_000.0) * 20.00
        krw_cost = round(usd_cost * 1400.0, 2)
        usage_payload: dict[str, Any] = {
            "prompt_tokens": prompt_tokens,
            "audio_tokens": audio_tokens,
            "text_prompt_tokens": text_prompt_tokens,
            "candidates_tokens": cand_tokens,
            "thoughts_tokens": thought_tokens,
            "total_tokens": total_tokens,
            "estimated_usd": round(usd_cost, 6),
            "estimated_krw": krw_cost,
        }
    elif "4-neon" in used_model:
        # Gemini 4 Neon: Input $3.00/1M, Output (incl. thoughts) $15.00/1M
        usd_cost = (prompt_tokens / 1_000_000.0) * 3.00 + (output_tokens_billed / 1_000_000.0) * 15.00
        krw_cost = round(usd_cost * 1400.0, 2)
        usage_payload = {
            "prompt_tokens": prompt_tokens,
            "audio_tokens": audio_tokens,
            "text_prompt_tokens": text_prompt_tokens,
            "candidates_tokens": cand_tokens,
            "thoughts_tokens": thought_tokens,
            "total_tokens": total_tokens,
            "estimated_usd": round(usd_cost, 6),
            "estimated_krw": krw_cost,
        }
    elif "4-hydrogen" in used_model:
        # Gemini 4 Hydrogen: Input $1.50/1M, Output (incl. thoughts) $7.50/1M
        usd_cost = (prompt_tokens / 1_000_000.0) * 1.50 + (output_tokens_billed / 1_000_000.0) * 7.50
        krw_cost = round(usd_cost * 1400.0, 2)
        usage_payload = {
            "prompt_tokens": prompt_tokens,
            "audio_tokens": audio_tokens,
            "text_prompt_tokens": text_prompt_tokens,
            "candidates_tokens": cand_tokens,
            "thoughts_tokens": thought_tokens,
            "total_tokens": total_tokens,
            "estimated_usd": round(usd_cost, 6),
            "estimated_krw": krw_cost,
        }
    elif "3.5-flash" in used_model:
        # Gemini 3.5 Flash: Input $1.50/1M, Output (incl. thoughts) $9.00/1M
        usd_cost = (prompt_tokens / 1_000_000.0) * 1.50 + (output_tokens_billed / 1_000_000.0) * 9.00
        krw_cost = round(usd_cost * 1400.0, 2)
        usage_payload = {
            "prompt_tokens": prompt_tokens,
            "audio_tokens": audio_tokens,
            "text_prompt_tokens": text_prompt_tokens,
            "candidates_tokens": cand_tokens,
            "thoughts_tokens": thought_tokens,
            "total_tokens": total_tokens,
            "estimated_usd": round(usd_cost, 6),
            "estimated_krw": krw_cost,
        }
    else:
        # Gemini 3.8 Flash: Intro $0.75 / $3.75 (2026), Standard $1.50 / $7.50 (2027+)
        usd_cost_intro = (prompt_tokens / 1_000_000.0) * 0.75 + (output_tokens_billed / 1_000_000.0) * 3.75
        usd_cost_std = (prompt_tokens / 1_000_000.0) * 1.50 + (output_tokens_billed / 1_000_000.0) * 7.50
        krw_cost = round(usd_cost_intro * 1400.0, 2)
        usage_payload = {
            "prompt_tokens": prompt_tokens,
            "audio_tokens": audio_tokens,
            "text_prompt_tokens": text_prompt_tokens,
            "candidates_tokens": cand_tokens,
            "thoughts_tokens": thought_tokens,
            "total_tokens": total_tokens,
            "estimated_usd": round(usd_cost_intro, 6),
            "estimated_krw": krw_cost,
            "estimated_usd_2027_std": round(usd_cost_std, 6),
            "estimated_krw_2027_std": round(usd_cost_std * 1400.0, 2),
        }

    return {
        "model": used_model,
        "lang": lang_norm,
        "daw_id": daw_norm,
        "latency_ms": latency_ms,
        "audio_payload_kb": round(len(mp3_bytes) / 1024.0, 1),
        "coaching": coaching_obj,
        "usage": usage_payload,
    }


__all__ = [
    "_DAW_LABELS",
    "_HERE_DIR",
    "_RESPONSE_SCHEMA",
    "_ROOT_DIR",
    "SupabaseShellGuard",
    "_build_coaching_prompt",
    "_fmt_sec",
    "_humanize_jargon",
    "_load_runtime_config",
    "_parse_env_file",
    "_post_gemini_generate",
    "_resolve_ffmpeg_binary",
    "_validate_and_normalize_coaching_json",
    "generate_deep_audio_coaching",
    "slice_highlight_mp3_bytes",
]
