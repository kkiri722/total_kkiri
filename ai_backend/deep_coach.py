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
    encode_full_track_mp3_bytes,
    slice_highlight_mp3_bytes,
)
from deep_coach_verifier import build_deep_coach_anchor, verify_and_repair_coaching
from scoring_engine import evaluate_tonal_corridor, is_lossy_filename


def _build_coaching_prompt(
    metering: dict[str, Any],
    context_info: dict[str, Any],
    highlight_offset: float,
    clip_dur: float,
    daw_id: str,
    lang: str,
    anchor: dict[str, Any] | None = None,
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

    if anchor is None:
        anchor = build_deep_coach_anchor(
            metering=metering,
            context_info=context_info,
            lang=lang,
        )

    compact_slots = [
        {
            "slot_index": s["slot_index"],
            "slot_id": s["slot_id"],
            "slot_role": s["slot_role"],
            "title": s["title"],
            "measured_fact": s["measured_fact"],
            "reference_direction": s["reference_direction"],
        }
        for s in anchor.get("anchor_slots", [])
    ]

    is_full_track = float(clip_dur) >= 75.0
    step_sec = 30 if is_full_track else 10
    facts_payload = {
        "track_title_hint": file_name_hint,
        "detected_genre": detected_genre,
        "source_is_lossy": source_is_lossy,
        "is_instrumental": is_instrumental,
        "bpm": context_info.get("bpm"),
        "key_name": context_info.get("key_name"),
        "highlight_clip_start_sec_in_song": round(highlight_offset, 1),
        "highlight_clip_start_label": _fmt_sec(highlight_offset),
        "highlight_clip_duration_sec": round(clip_dur, 1),
        "peak_highlight_sec_hint": context_info.get("peak_highlight_offset_sec"),
        "clip_to_song_time_map": {
            f"clip_{s}s": _fmt_sec(highlight_offset + s)
            for s in range(0, int(round(clip_dur)) + 1, step_sec)
        },
        "sound_doctor_anchor": {
            "coaching_mode": anchor.get("coaching_mode"),
            "final_score": anchor.get("final_score"),
            "slots": compact_slots,
        },
        "studio_metering": {
            "loudness_standard": metering.get("loudness_standard"),
            "true_peak": metering.get("true_peak"),
            "stereo_phase": metering.get("stereo_phase"),
            "mix_separation_proxy": metering.get("mix_separation_proxy"),
            "spectral_bands_ms": metering.get("spectral_bands_ms"),
            "tonal_balance_pink": tonal_pink,
            "tonal_corridor": tonal_corridor,
            "structure_analysis": metering.get("structure_analysis") or {},
        },
        "spectral_profile": context_info.get("spectral_profile", {}),
    }
    latest_chart_ref = metering.get("latest_chart_reference")
    if isinstance(latest_chart_ref, dict) and int(latest_chart_ref.get("sample_count") or 0) >= 15:
        facts_payload["latest_chart_reference"] = latest_chart_ref

    if lang == "en":
        lang_rule = (
            "LANGUAGE & TONE REQUIREMENT: Write 100% of all JSON string values in authentic, sharp, "
            "encouraging US commercial mixing & mastering producer English (NOT robotic lab prose). "
            "NEVER use Korean characters. NEVER leak raw JSON snake_case key names like `low_mud_pct` or `true_peak_dbtp`. "
            "In each `timecode_notes` item: put a concise human-readable metric badge in `measured_fact`, "
            "the audible cue in `comment`, a DAW-agnostic 1–2 step studio prescription (`1) ... → 2) ...`) in `action_fix` "
            "(target track/bus, exact Hz / dB / Q / Dynamic EQ / Compressor Ratio·Attack·Release·GR / automation moves), "
            "and a crisp 1-sentence Mono or loudness-matched A/B verification cue in `ear_check`."
        )
    else:
        lang_rule = (
            "LANGUAGE & TONE REQUIREMENT (매우 중요 — 탑 프로듀서의 1:1 전곡 작업실 청음 피드백 톤):\n"
            "- 모든 문장은 실제 상업 음원을 작업하는 베테랑 프로듀서가 아티스트 옆에서 직접 들려주듯 구체적이고 신뢰감 있게(`~해요`, `~됩니다`) 작성하세요.\n"
            "- JSON 변수명(snake_case: `low_mud_pct`, `harsh_peak_hz`, `sibilance_peak_hz`, `integrated_lufs`, `true_peak_dbtp` 등)을 절대 복사하지 말고, 읽기 쉬운 한국어 표현으로 적으세요(예: '평균 음압 -9.1 LUFS', '최대 피크 -1.02 dBTP', '215Hz 저음 뭉침').\n"
            "- 오타 금지 (`널멀라이제이션` → '음량 자동 맞춤').\n"
            "- `section_label`은 곡의 흐름이 한눈에 보이게 짧은 한국어로 적으세요 (예: '인트로 · 벌스 1', '코러스 1 진입', '벌스 2 브레이크', '브리지 · 전환', '최종 후렴 · 아웃트로').\n"
            "- `measured_fact`는 해당 구간과 직접 연결되는 간결한 실측 수치 배지 1줄로 적으세요 (예: '중고역 공진 2498Hz · Presence 45.4%', '225Hz 저음 뭉침 · 저역 비중 47%', '템포 162 BPM · 1/16박자 93ms'). `latest_chart_reference` 수치는 여기 넣지 마세요.\n"
            "- `comment`는 실제 음원을 듣고 귀로 잡아낸 구체적 순간(가사 어절, 악기 진입/퇴장, 호흡·자음, 에너지 낙차)과 청취 체감을 짚어 주세요.\n"
            "- `action_fix`는 특정 DAW 플러그인 이름에 묶이지 않은 **범용 실전 처방 1~2단계(`1) ... → 2) ...`)**로 적으세요(대상 트랙/버스, 정확한 Hz/dB/Q, Dynamic EQ/사이드체인/컴프 Ratio·Attack·Release·GR, 볼륨/뮤트 오토메이션). `ear_check` 문장을 중복해서 적지 마세요.\n"
            "- `ear_check`는 수정 후 **귀로 확인하는 완료 기준 1문장**으로 적으세요 (모노(Mono) 전환 확인, 볼륨 매칭 A/B 비교, 드럼+베이스 솔로 포켓 확인 등)."
        )

    note_count_rule = (
        "When `highlight_clip_duration_sec >= 75`, `timecode_notes` MUST have **4 items in strictly ascending `clip_sec` order**, "
        "spread across distinct song sections from early (Intro/Verse 1) -> mid (Chorus 1/Verse 2) -> late-mid (Bridge/Transition) -> ending (Final Climax/Outro) "
        "with at least 18–25s spacing between consecutive notes. NEVER cluster 3–4 notes inside the final repeated chorus."
        if is_full_track
        else "`timecode_notes` MUST have 3 items in strictly ascending `clip_sec` order spread across early, mid, and late clip."
    )

    json_contract = (
        "OUTPUT JSON SCHEMA (return ONLY a single valid JSON object matching these exact keys):\n"
        "{\n"
        '  "headline": "1-sentence sharp producer verdict highlighting the specific sonic charm heard across the song and the #1 studio move that elevates it to commercial release quality",\n'
        '  "producer_directing": {\n'
        '    "title": "short catchy directing title for ONE ear-only producer/arrangement/vocal move that DSP meters CANNOT detect (plain Korean if lang=ko)",\n'
        '    "moment_sec": 0,\n'
        '    "observation": "what your ears specifically caught in the performance, vocal phrasing/layering, drum pocket, or chorus transition at that exact moment",\n'
        '    "studio_move": "concrete, high-taste studio directing trick (e.g. chorus vocal double pan ±25%, lyric tail 1/4 delay throw, drum fill lift; MUST NOT overlap within ±12s of any timecode_notes[*].clip_sec and MUST NOT repeat the same move)"\n'
        '  },\n'
        '  "ear_audit": {\n'
        '    "vocal_tone_and_diction": "deep ear critique of vocal breath, resonance, consonant bite & mic presence (or lead instrument tone & vocal pocket if is_instrumental=true), ending with `→ 프로듀서 제안: ...` (KO) / `→ Producer Move: ...` (EN)",\n'
        '    "arrangement_and_groove": "deep critique of kick-bass lock, drum pocket, instrument separation & section tension/contrast across the full song, ending with `→ 프로듀서 제안: ...` (KO) / `→ Producer Move: ...` (EN)",\n'
        '    "hook_memorability": "critique of chorus drop impact, ear-candy replay value & 15s short-form payoff, ending with `→ 프로듀서 제안: ...` (KO) / `→ Producer Move: ...` (EN)"\n'
        '  },\n'
        '  "timecode_notes": [\n'
        '    {\n'
        '      "clip_sec": 0,\n'
        '      "section_label": "short section name (e.g. 인트로 · 벌스 1 / 코러스 1 진입 / 브리지 · 전환 / 최종 후렴 · 아웃트로)",\n'
        '      "tag": "KILLING_PART | MIX_BOTTLENECK | ARRANGEMENT_TIP",\n'
        '      "measured_fact": "concise human-readable measured badge for this moment grounded in studio_metering/sound_doctor_anchor/BPM (NO raw snake_case keys, NO latest_chart_reference values)",\n'
        '      "comment": "concrete audible observation quoting specific vocal phrasing/lyric word, groove shift, or instrument clash heard at that exact second",\n'
        '      "action_fix": "DAW-agnostic 1–2 step studio prescription (`1) ... → 2) ...`): target track/bus + exact Hz/dB/Q, dynamic EQ/comp/automation (without duplicating ear_check)",\n'
        '      "ear_check": "1 crisp sentence explaining how to verify by ear when dialed in (e.g. Mono check, loudness-matched A/B, or drum+bass solo pocket check)"\n'
        '    }\n'
        '  ],\n'
        '  "release_action": {\n'
        '    "mastering_target": "commercial loudness & ceiling target (-1.0 dBTP, 24bit/48kHz WAV) plus streaming -14 LUFS playback note",\n'
        '    "shortform_cut_strategy": "concrete Reels/TikTok/Shorts 15s highlight cut with start/end M:SS timestamp, lyric/drop cue & visual hook tip"\n'
        '  }\n'
        '}\n'
        f"Constraints: {note_count_rule} "
        "`clip_sec` and `moment_sec` must be integer seconds within `0..clip_dur`. "
        "`tag` must be strictly one of KILLING_PART, MIX_BOTTLENECK, ARRANGEMENT_TIP. "
        "Keep every note crisp (1–2 sharp sentences) for fast, complete JSON.\n\n"
    )

    coaching_mode = str(anchor.get("coaching_mode") or "fix")
    if coaching_mode == "keep_and_shine":
        mode_contract = (
            "SOUND DOCTOR ANCHOR & MODE CONTRACT (`coaching_mode = keep_and_shine` — CHART-READY MASTER):\n"
            "- The 1-track Sound Doctor ALREADY passed this track as balanced & release-ready. NEVER invent fake flaws or static EQ cuts!\n"
            "- `headline`, `producer_directing`, & `ear_audit`: dissect why the vocal/lead, groove, and hook already work well across the full track, offer 1 tasteful non-destructive arrangement/hook-emphasis tip in `producer_directing`, and explicitly name what to PRESERVE untouched.\n"
            "- `timecode_notes`: use ONLY `KILLING_PART` and `ARRANGEMENT_TIP` tags (DO NOT emit `MIX_BOTTLENECK`). NO static EQ cuts in `action_fix`; focus on what to preserve, 1% chorus spatial/automation polish, and `-1.0 dBTP` 24-bit/48kHz WAV export readiness.\n"
        )
    elif coaching_mode == "polish":
        mode_contract = (
            "SOUND DOCTOR ANCHOR & MODE CONTRACT (`coaching_mode = polish` — HIGH-SCORING TRACK):\n"
            "- First acknowledge that the overall mix is already strong and commercial-leaning.\n"
            "- Weave `sound_doctor_anchor.slots` gentle polish directions directly into the `timecode_notes` moments where they are most audible, without forcing fake defects.\n"
            "- Keep `gentle_polish` EQ moves subtle (`±0.5 to ±1.8 dB` max), and keep `preserve_and_export` guidance non-destructive.\n"
        )
    else:
        mode_contract = (
            "SOUND DOCTOR ANCHOR & MODE CONTRACT (`coaching_mode = fix`):\n"
            "- Weave `sound_doctor_anchor.slots` (`defect_fix` priorities) directly into `MIX_BOTTLENECK` entries inside `timecode_notes` at the exact timestamps where each issue is most audible.\n"
            "- Quote `measured_fact` accurately from each slot's measured numbers inside the matching note (in human-readable prose, NO raw snake_case), while covering the rest of the song with `KILLING_PART` and `ARRANGEMENT_TIP` notes.\n"
        )

    return (
        "You are a top-tier commercial mixing & mastering producer conducting an intimate 1:1 full-track studio audition session.\n"
        "Your coaching MUST feel unmistakably deeper and more personal than automated DSP rules—prove with your words that you actually listened from the intro through the outro, "
        "while staying 100% consistent with the calibrated DSP measurements and `sound_doctor_anchor` below.\n\n"
        f"{mode_contract}\n"
        "STRICT ACCURACY & DEPTH RULES:\n"
        "1. NEVER invent or guess LUFS, dBTP, Phase Correlation, BPM, or Hz measurements that contradict the JSON facts below. "
        "Quote accurate numbers from `studio_metering` or `spectral_profile`, always in human-friendly words (NEVER copy raw JSON snake_case field names).\n"
        "2. Ground mix fixes inside `timecode_notes[*].action_fix` in `sound_doctor_anchor.slots` and real measured deviations: prioritize bands marked `\"HIGH\"` or `\"LOW\"` in `tonal_corridor`, `sibilance_vs_vocal_db > 2.2`, `low_120hz_side_pct > 15`, `vocal_to_mud_db < -2.2`, or clearly audible issues in the audio. NEVER invent EQ problems for frequency bands marked `\"OK\"`.\n"
        "3. SAFE EQ & MIX GUARDRAILS: keep Master / Stereo Bus static EQ adjustments within safe surgical bounds (`±1.0 to ±3.0 dB` max; `±0.5 to ±1.8 dB` in `polish` mode; NO destructive static EQ cuts in `keep_and_shine` mode). Always specify target Track/Bus vs Master Bus M/S and include a short Mono or loudness-matched A/B ear-check.\n"
        "4. FORMAT-AWARE TRUE PEAK RULE: if `source_is_lossy` is `true` and `integrated_lufs >= -9.5` and `true_peak_dbtp <= 2.4`, do NOT waste a mix bottleneck note on MP3 codec inter-sample overshoot; mention `-1.0 dBTP` WAV export safety inside `release_action.mastering_target` instead.\n"
        "5. Use your ears across the full track for what numbers cannot measure (`producer_directing` + `ear_audit` + `timecode_notes`): vocal breath/emotion/diction, "
        "melodic hook catchiness, drum-bass pocket, section contrast, and whether backing instruments mask specific lyrics. If `is_instrumental` is true, focus strictly on lead synth/guitar/drum transitions and NEVER hallucinate vocal tracks.\n"
        "6. ANTI-DUPLICATION & EXISTING-BREAK AWARENESS: `producer_directing.moment_sec` MUST be at least 12s away from every `timecode_notes[*].clip_sec` and MUST NOT repeat the same trick as any note. "
        "Before recommending a pre-chorus silence/mute drop, listen carefully: if the track ALREADY has an intentional break/silence right before a chorus, acknowledge and refine it instead of telling the artist to add one!\n"
        f"7. Keep JSON integer fields `clip_sec` and `moment_sec` strictly clip-relative (integer `0` to `{int(clip_dur)}`)—Python converts them to clickable `▶ M:SS` buttons. "
        "Inside prose (`observation`, `studio_move`, `comment`, `action_fix`, `shortform_cut_strategy`), always write full-song `M:SS` timestamps matching `clip_to_song_time_map`.\n"
        "8. If `latest_chart_reference` is present, you may cite its contemporary market context (recent chart BPM median & relative 250Hz–14kHz tonal medians) briefly inside summaries/notes, "
        "but NEVER quote `latest_chart_reference` numbers as this track's own measured values (quote ONLY this track's own measurements from `sound_doctor_anchor.slots` / `studio_metering`), "
        "and NEVER let it override `tonal_corridor`, safe `±1.0 to ±3.0 dB` EQ bounds, True Peak `-1.0 dBTP`, or 16kHz+ absolute rules (it comes from 30s AAC previews).\n"
        f"9. {lang_rule}\n\n"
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


def _post_openai_audio_generate(
    api_key: str,
    model: str,
    b64_mp3: str,
    prompt: str,
    timeout_sec: float = 45.0,
) -> dict[str, Any]:
    """Call OpenAI Chat Completions with input_audio (omitting `response_format`, which gpt-audio-* rejects)."""
    payload: dict[str, Any] = {
        "model": model,
        "modalities": ["text"],
        "messages": [
            {
                "role": "system",
                "content": (
                    "You are an elite commercial music producer and mixing/mastering engineer. "
                    "Return ONLY a single valid JSON object matching the requested contract, "
                    "with no markdown code fences or extra commentary."
                ),
            },
            {
                "role": "user",
                "content": [
                    {"type": "text", "text": prompt},
                    {"type": "input_audio", "input_audio": {"data": b64_mp3, "format": "mp3"}},
                ],
            },
        ],
    }
    req = urllib.request.Request(
        "https://api.openai.com/v1/chat/completions",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    choice = (data.get("choices") or [{}])[0]
    msg_content = (choice.get("message") or {}).get("content", "")
    if isinstance(msg_content, list):
        content_text = "".join(
            part.get("text", "")
            for part in msg_content
            if isinstance(part, dict) and isinstance(part.get("text"), str)
        )
    else:
        content_text = str(msg_content or "")
    finish_reason = str(choice.get("finish_reason") or "")
    usage = data.get("usage") or {}
    return {
        "candidates": [
            {
                "finishReason": finish_reason,
                "content": {"parts": [{"text": content_text}]},
            }
        ],
        "usageMetadata": {
            "promptTokenCount": int(usage.get("prompt_tokens") or 0),
            "candidatesTokenCount": int(usage.get("completion_tokens") or 0),
            "thoughtsTokenCount": 0,
            "totalTokenCount": int(usage.get("total_tokens") or 0),
        },
    }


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


def _rewrite_clip_relative_timestamps(
    text: str,
    highlight_offset: float,
    clip_dur: float,
    anchor_clip_sec: int | None = None,
) -> str:
    """
    Convert accidental clip-relative timestamps inside prose (e.g. '클립 시작 0~4초', '08초 부근', '24초 직전')
    to full-song M:SS labels when highlight_offset >= 5s, while preserving duration phrases like '초반 5초' or '15초 숏폼'.
    """
    if not text or float(highlight_offset) < 5.0:
        return text

    max_c = max(1, int(round(clip_dur))) + 1
    out = str(text)

    # Rule A: Explicit '클립 ... N~M초' or '클립 ... N초'
    def _repl_clip_range(m: re.Match[str]) -> str:
        a, b = int(m.group(1)), int(m.group(2))
        if 0 <= a <= b <= max_c:
            return f"{_fmt_sec(highlight_offset + a)}~{_fmt_sec(highlight_offset + b)}"
        return m.group(0)

    def _repl_clip_single(m: re.Match[str]) -> str:
        s = int(m.group(1))
        if 0 <= s <= max_c:
            return _fmt_sec(highlight_offset + s)
        return m.group(0)

    out = re.sub(r"클립\s*(?:시작\s*)?(\d{1,2})\s*[~-]\s*(\d{1,2})\s*초", _repl_clip_range, out)
    out = re.sub(r"클립\s*(?:시작\s*)?(\d{1,2})\s*초", _repl_clip_single, out)

    # Rule B: Contextual Korean position cues ('08초 부근', '09초 코러스', '24초 직전', "15초 '가사'")
    _dur_guard_re = re.compile(r"^\s*(?:숏폼|하이라이트|컷|안에|이내|동안|간|정도)")
    _pos_cue_re = re.compile(
        r"^\s*(?:부근|경|직전|즈음|지점|부터|에서|쯤|후렴|코러스|브리지|벌스|드롭|진입|구간|에(?:\s|$)|['\"‘“])"
    )
    _bad_prefix_re = re.compile(r"(?:초반|첫|약|최소|총|매)\s*$")

    def _repl_ko_sec(m: re.Match[str]) -> str:
        raw_num = m.group(1)
        s = int(raw_num)
        if s > max_c:
            return m.group(0)
        start, end = m.start(), m.end()
        if start > 0 and (out[start - 1].isdigit() or out[start - 1] in ":~-"):
            return m.group(0)
        before = out[max(0, start - 10) : start]
        if _bad_prefix_re.search(before):
            return m.group(0)
        after = out[end : end + 16]
        if s == 15 and re.match(r"^\s*(?:숏폼|하이라이트|컷)", after):
            return m.group(0)
        if _dur_guard_re.match(after):
            return m.group(0)
        if _pos_cue_re.match(after):
            return _fmt_sec(highlight_offset + s)
        if len(raw_num) == 2 and raw_num.startswith("0"):
            return _fmt_sec(highlight_offset + s)
        if anchor_clip_sec is not None and abs(s - anchor_clip_sec) <= 2:
            return _fmt_sec(highlight_offset + s)
        return m.group(0)

    out = re.sub(r"(\d{1,2})\s*초", _repl_ko_sec, out)

    # Rule C: Explicit English clip-second cue ('at 24s', 'around 8s')
    def _repl_en_sec(m: re.Match[str]) -> str:
        s = int(m.group(2))
        if 0 <= s <= max_c:
            return f"{m.group(1)}{_fmt_sec(highlight_offset + s)}"
        return m.group(0)

    out = re.sub(r"\b(at\s+|around\s+|near\s+|clip\s+)(\d{1,2})s\b", _repl_en_sec, out, flags=re.IGNORECASE)
    return out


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
    for idx, note in enumerate(notes_raw[:5]):
        if not isinstance(note, dict):
            raise ValueError(f"timecode_notes[{idx}] must be an object")
        raw_csec = int(round(float(note.get("clip_sec", 0))))
        clamped_csec = max(0, min(max_clip_i, raw_csec))
        raw_tag = str(note.get("tag", "ARRANGEMENT_TIP")).strip().upper()
        tag = raw_tag if raw_tag in _ALLOWED_TIMECODE_TAGS else "ARRANGEMENT_TIP"
        section_label = _humanize_jargon(str(note.get("section_label") or "").strip(), lang=lang)
        measured_fact = _humanize_jargon(str(note.get("measured_fact") or "").strip(), lang=lang)
        comment = _rewrite_clip_relative_timestamps(
            _req_str(note, "comment", f"timecode_notes[{idx}].comment"),
            highlight_offset=highlight_offset,
            clip_dur=clip_dur,
            anchor_clip_sec=clamped_csec,
        )
        action_fix = _rewrite_clip_relative_timestamps(
            _humanize_jargon(str(note.get("action_fix") or "").strip(), lang=lang),
            highlight_offset=highlight_offset,
            clip_dur=clip_dur,
            anchor_clip_sec=clamped_csec,
        )
        ear_check = _rewrite_clip_relative_timestamps(
            _humanize_jargon(str(note.get("ear_check") or "").strip(), lang=lang),
            highlight_offset=highlight_offset,
            clip_dur=clip_dur,
            anchor_clip_sec=clamped_csec,
        )
        song_sec = round(float(highlight_offset) + clamped_csec, 1)
        resolved_notes.append(
            {
                "clip_sec": clamped_csec,
                "song_sec": song_sec,
                "time_label": _fmt_sec(song_sec),
                "section_label": section_label,
                "measured_fact": measured_fact,
                "tag": tag,
                "comment": comment,
                "action_fix": action_fix,
                "ear_check": ear_check,
            }
        )

    resolved_notes.sort(key=lambda n: n["song_sec"])

    # Full-track anti-clustering guard (kept off for short clips <= 75s so legacy unit tests stay intact)
    if float(clip_dur) >= 75.0 and len(resolved_notes) > 3:
        deduped_notes: list[dict[str, Any]] = []
        for idx, note in enumerate(resolved_notes):
            remaining_after = len(resolved_notes) - idx - 1
            if (
                deduped_notes
                and (note["song_sec"] - deduped_notes[-1]["song_sec"]) < 8.0
                and (len(deduped_notes) + remaining_after) >= 3
            ):
                continue
            deduped_notes.append(note)
        resolved_notes = deduped_notes[:4]
    else:
        resolved_notes = resolved_notes[:4]

    rx_raw = coaching_obj.get("daw_prescriptions")
    resolved_rx: list[dict[str, Any]] = []
    if rx_raw is None or rx_raw == []:
        resolved_rx = []
    elif not isinstance(rx_raw, list) or len(rx_raw) != 3:
        raise ValueError(
            f"daw_prescriptions must contain exactly 3 items when provided, got {len(rx_raw) if isinstance(rx_raw, list) else 'non-list'}"
        )
    else:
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
                    "audio_cue": _rewrite_clip_relative_timestamps(
                        _humanize_jargon(str(rx.get("audio_cue") or "").strip(), lang=lang),
                        highlight_offset=highlight_offset,
                        clip_dur=clip_dur,
                        anchor_clip_sec=None,
                    ),
                    "why_and_effect": _humanize_jargon(str(rx.get("why_and_effect") or "").strip(), lang=lang),
                    "plugin_and_knob": _req_str(rx, "plugin_and_knob", f"daw_prescriptions[{idx}].plugin_and_knob"),
                    "ear_check": _rewrite_clip_relative_timestamps(
                        _humanize_jargon(str(rx.get("ear_check") or "").strip(), lang=lang),
                        highlight_offset=highlight_offset,
                        clip_dur=clip_dur,
                        anchor_clip_sec=None,
                    ),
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

    result_obj: dict[str, Any] = {
        "headline": headline,
        "ear_audit": ear_audit,
        "timecode_notes": resolved_notes,
        "daw_prescriptions": resolved_rx,
        "release_action": release_action,
    }

    pd_raw = coaching_obj.get("producer_directing")
    if isinstance(pd_raw, dict):
        pd_title = _humanize_jargon(str(pd_raw.get("title") or "").strip(), lang=lang)
        pd_obs = _humanize_jargon(str(pd_raw.get("observation") or "").strip(), lang=lang)
        pd_move = _humanize_jargon(str(pd_raw.get("studio_move") or "").strip(), lang=lang)
        if pd_title and (pd_obs or pd_move):
            try:
                raw_msec = int(round(float(pd_raw.get("moment_sec", 0))))
            except (TypeError, ValueError):
                raw_msec = 0
            clamped_msec = max(0, min(max_clip_i, raw_msec))
            pd_song_sec = round(float(highlight_offset) + clamped_msec, 1)
            result_obj["producer_directing"] = {
                "title": pd_title,
                "moment_sec": clamped_msec,
                "song_sec": pd_song_sec,
                "time_label": _fmt_sec(pd_song_sec),
                "observation": _rewrite_clip_relative_timestamps(
                    pd_obs,
                    highlight_offset=highlight_offset,
                    clip_dur=clip_dur,
                    anchor_clip_sec=clamped_msec,
                ),
                "studio_move": _rewrite_clip_relative_timestamps(
                    pd_move,
                    highlight_offset=highlight_offset,
                    clip_dur=clip_dur,
                    anchor_clip_sec=clamped_msec,
                ),
            }
            # Avoid duplicate moment with producer_directing when 4 full-track notes are returned
            if float(clip_dur) >= 75.0 and len(resolved_notes) >= 4:
                closest_idx = min(
                    range(len(resolved_notes)),
                    key=lambda i: abs(resolved_notes[i]["song_sec"] - pd_song_sec),
                )
                if abs(resolved_notes[closest_idx]["song_sec"] - pd_song_sec) < 8.0:
                    resolved_notes.pop(closest_idx)
                    result_obj["timecode_notes"] = resolved_notes

    return result_obj


def _post_gemini_with_400_fallback(
    api_key: str,
    model_name: str,
    payload: dict[str, Any],
    timeout_sec: float,
) -> dict[str, Any]:
    """Post to Gemini API, stripping thinkingConfig / responseSchema on HTTP 400 compatibility rejections."""
    try:
        return _post_gemini_generate(api_key, model_name, payload, timeout_sec=timeout_sec)
    except urllib.error.HTTPError as e:
        if e.code != 400:
            raise
        err_body = ""
        try:
            err_body = e.read().decode("utf-8", errors="ignore")
        except Exception:
            pass
        low_body = err_body.lower()
        gen_cfg = dict(payload.get("generationConfig") or {})
        stripped = False
        if "thinking" in low_body and "thinkingConfig" in gen_cfg:
            gen_cfg.pop("thinkingConfig", None)
            stripped = True
        if ("schema" in low_body or "response_schema" in low_body or "responseschema" in low_body) and "responseSchema" in gen_cfg:
            gen_cfg.pop("responseSchema", None)
            stripped = True
        if not stripped:
            raise
        retry_payload = {**payload, "generationConfig": gen_cfg}
        return _post_gemini_generate(api_key, model_name, retry_payload, timeout_sec=timeout_sec)


def generate_deep_audio_coaching(
    mp3_bytes: bytes,
    clip_dur: float,
    highlight_offset: float,
    metering: dict[str, Any],
    context_info: dict[str, Any],
    daw_id: str = "universal",
    lang: str = "ko",
    sound_doctor_items: list[dict[str, Any]] | None = None,
    final_score: float | None = None,
) -> dict[str, Any]:
    """Call Gemini Flash Audio API with Sound Doctor anchoring, fast failover (incl. OpenAI gpt-audio), 3-stage verification & cost tracking."""
    cfg = _load_runtime_config()
    api_key = cfg.get("gemini_api_key", "")
    openai_key = cfg.get("openai_api_key", "")
    openai_audio_model = cfg.get("openai_audio_model") or "gpt-audio-1.5"
    if not api_key and not openai_key:
        raise RuntimeError("GEMINI_API_KEY is not configured")

    primary_model = cfg.get("gemini_audio_model") or "gemini-helium"
    candidate_models = [primary_model]
    if primary_model != "gemini-3.8-flash":
        candidate_models.append("gemini-3.8-flash")

    lang_norm = "en" if str(lang).lower().startswith("en") else "ko"
    daw_norm = daw_id if daw_id in _DAW_LABELS else "universal"

    anchor = build_deep_coach_anchor(
        metering=metering,
        context_info=context_info,
        sound_doctor_items=sound_doctor_items,
        final_score=final_score,
        lang=lang_norm,
    )

    prompt = _build_coaching_prompt(
        metering=metering,
        context_info=context_info,
        highlight_offset=highlight_offset,
        clip_dur=clip_dur,
        daw_id=daw_norm,
        lang=lang_norm,
        anchor=anchor,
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
            "temperature": 0.3,
            "maxOutputTokens": 8192,
            "responseMimeType": "application/json",
            "responseSchema": _RESPONSE_SCHEMA,
            "thinkingConfig": {"thinkingLevel": "LOW"},
        },
    }

    raw_resp = None
    used_model = primary_model
    used_provider = "gemini"
    last_err: Exception | None = None
    t0 = time.perf_counter()

    if api_key:
        for m_idx, model_name in enumerate(candidate_models):
            payload = json.loads(json.dumps(base_payload))
            try:
                raw_resp = _post_gemini_with_400_fallback(api_key, model_name, payload, timeout_sec=42.0)
                used_model = model_name
                used_provider = "gemini"
                break
            except urllib.error.HTTPError as e:
                err_body = ""
                try:
                    err_body = e.read().decode("utf-8", errors="ignore")
                except Exception:
                    pass
                if e.code in (429, 500, 502, 503, 504) and m_idx < len(candidate_models) - 1:
                    last_err = RuntimeError(f"{model_name} HTTP {e.code}: {err_body[:200]}")
                    continue
                if openai_key:
                    last_err = RuntimeError(f"Gemini API HTTP {e.code} ({model_name}): {err_body[:300]}")
                    break
                raise RuntimeError(f"Gemini API HTTP {e.code} ({model_name}): {err_body[:300]}") from e
            except (TimeoutError, urllib.error.URLError, OSError) as net_err:
                last_err = net_err
                if m_idx < len(candidate_models) - 1:
                    continue
                if openai_key:
                    break
                raise RuntimeError(f"Gemini API timeout/network failure ({model_name}): {net_err}") from net_err

    def _extract_raw_json_text(resp_obj: dict[str, Any]) -> tuple[str, str]:
        cands = resp_obj.get("candidates") or []
        if not cands:
            raise RuntimeError("Gemini API returned no candidates")
        f_reason = str(cands[0].get("finishReason") or "")
        p_list = cands[0].get("content", {}).get("parts", [])
        txt = "".join(
            p.get("text", "") for p in p_list if isinstance(p, dict) and not p.get("thought")
        ).strip()
        if not txt:
            raise RuntimeError(f"Gemini API returned empty text (finishReason={f_reason})")
        if txt.startswith("```"):
            txt = txt.split("\n", 1)[1] if "\n" in txt else txt[3:]
            if txt.rstrip().endswith("```"):
                txt = txt.rstrip()[:-3]
            txt = txt.strip()
        return txt, f_reason

    def _try_openai_audio_candidates(prompt_text: str) -> tuple[dict[str, Any], str]:
        oa_candidates: list[str] = []
        for m in (openai_audio_model, "gpt-audio-1.5", "gpt-audio-mini"):
            if m and m not in oa_candidates:
                oa_candidates.append(m)
        oa_last: Exception | None = None
        for oa_model in oa_candidates:
            try:
                oa_resp = _post_openai_audio_generate(
                    openai_key, oa_model, b64_mp3, prompt_text, timeout_sec=45.0
                )
                return oa_resp, oa_model
            except urllib.error.HTTPError as e:
                err_body = ""
                try:
                    err_body = e.read().decode("utf-8", errors="ignore")
                except Exception:
                    pass
                if e.code in (401, 403):
                    raise RuntimeError(f"OpenAI Audio HTTP {e.code} ({oa_model}): {err_body[:300]}") from e
                oa_last = RuntimeError(f"OpenAI Audio HTTP {e.code} ({oa_model}): {err_body[:200]}")
                continue
            except Exception as oa_err:
                oa_last = oa_err
                continue
        raise oa_last or RuntimeError("OpenAI audio fallback failed")

    if raw_resp is None and openai_key:
        try:
            raw_resp, used_model = _try_openai_audio_candidates(prompt)
            used_provider = "openai"
        except Exception as oa_err:
            last_err = oa_err

    if raw_resp is None:
        raise RuntimeError(f"All audio coaching candidate models failed: {last_err}")

    extra_prompt_tokens = 0
    extra_cand_tokens = 0
    extra_thought_tokens = 0
    parsed_coaching: Any = None

    try:
        raw_text, finish_reason = _extract_raw_json_text(raw_resp)
        try:
            parsed_coaching = json.loads(raw_text)
        except json.JSONDecodeError as parse_err:
            retry_hint = (
                "\n\nIMPORTANT: Keep each field concise (1 crisp sentence; compact 1–2 step action_fix in timecode_notes) "
                "and return strictly complete valid JSON."
            )
            if used_provider == "openai":
                retry_resp = _post_openai_audio_generate(
                    openai_key, used_model, b64_mp3, prompt + retry_hint, timeout_sec=40.0
                )
            else:
                retry_payload = json.loads(json.dumps(base_payload))
                retry_cfg = dict(retry_payload.get("generationConfig") or {})
                retry_cfg.pop("thinkingConfig", None)
                retry_cfg["maxOutputTokens"] = 8192
                retry_cfg["temperature"] = 0.2
                retry_payload["generationConfig"] = retry_cfg
                retry_payload["contents"][0]["parts"].append({"text": retry_hint})
                retry_resp = _post_gemini_with_400_fallback(api_key, used_model, retry_payload, timeout_sec=36.0)
            r_usage = retry_resp.get("usageMetadata") or {}
            extra_prompt_tokens += int(r_usage.get("promptTokenCount") or 0)
            extra_cand_tokens += int(r_usage.get("candidatesTokenCount") or 0)
            extra_thought_tokens += int(r_usage.get("thoughtsTokenCount") or 0)
            raw_retry_text, retry_finish = _extract_raw_json_text(retry_resp)
            try:
                parsed_coaching = json.loads(raw_retry_text)
            except json.JSONDecodeError as retry_err:
                raise RuntimeError(
                    f"Gemini returned invalid/truncated JSON ({used_model}, finishReason={finish_reason}, retryFinish={retry_finish}): {retry_err}"
                ) from parse_err
    except RuntimeError:
        if used_provider == "gemini" and openai_key:
            raw_resp, used_model = _try_openai_audio_candidates(prompt)
            used_provider = "openai"
            extra_prompt_tokens = 0
            extra_cand_tokens = 0
            extra_thought_tokens = 0
            oa_text, _ = _extract_raw_json_text(raw_resp)
            parsed_coaching = json.loads(oa_text)
        else:
            raise

    coaching_obj = _validate_and_normalize_coaching_json(
        parsed_coaching,
        highlight_offset=highlight_offset,
        clip_dur=clip_dur,
        lang=lang_norm,
    )

    def _text_only_micro_patch(
        rx_list: list[dict[str, Any]],
        bad_indices: list[int],
        anchor_ref: dict[str, Any],
    ) -> list[dict[str, Any]] | None:
        nonlocal extra_prompt_tokens, extra_cand_tokens, extra_thought_tokens
        if used_provider != "gemini" or not api_key:
            return None
        if (time.perf_counter() - t0) >= 20.0:
            return None

        target_slots = [
            {
                "slot_index": idx,
                "slot_id": anchor_ref["anchor_slots"][idx]["slot_id"],
                "slot_role": anchor_ref["anchor_slots"][idx]["slot_role"],
                "measured_fact": anchor_ref["anchor_slots"][idx]["measured_fact"],
                "required_direction": anchor_ref["anchor_slots"][idx]["reference_direction"],
                "current_rx": rx_list[idx],
            }
            for idx in bad_indices
            if idx < len(anchor_ref.get("anchor_slots", [])) and idx < len(rx_list)
        ]
        if not target_slots:
            return None

        patch_prompt = (
            f"Fix ONLY the contradicted slots in `daw_prescriptions` (lang={lang_norm}). "
            "Return JSON `{\"daw_prescriptions\": [ ...3 items... ]}` where each contradicted slot strictly follows `required_direction` and `measured_fact`, keeps EQ within ±3.0 dB (or untouched in keep_and_shine), preserves `audio_cue` and `ear_check`, and keeps 2–3 stage pro signal chains across all 5 `daw_plugins` keys (`logic`, `ableton`, `fl`, `cubase`, `free`).\n"
            f"SLOTS_TO_FIX: {json.dumps(target_slots, ensure_ascii=False)}\n"
            f"FULL_RX_LIST: {json.dumps(rx_list, ensure_ascii=False)}"
        )
        patch_payload: dict[str, Any] = {
            "contents": [{"parts": [{"text": patch_prompt}]}],
            "generationConfig": {
                "temperature": 0.1,
                "maxOutputTokens": 2048,
                "responseMimeType": "application/json",
                "thinkingConfig": {"thinkingLevel": "LOW"},
            },
        }
        patch_resp = _post_gemini_with_400_fallback(api_key, used_model, patch_payload, timeout_sec=10.0)
        p_usage = patch_resp.get("usageMetadata") or {}
        extra_prompt_tokens += int(p_usage.get("promptTokenCount") or 0)
        extra_cand_tokens += int(p_usage.get("candidatesTokenCount") or 0)
        extra_thought_tokens += int(p_usage.get("thoughtsTokenCount") or 0)

        p_cands = patch_resp.get("candidates") or []
        if not p_cands:
            return None
        p_parts = p_cands[0].get("content", {}).get("parts", [])
        p_text = "".join(
            p.get("text", "") for p in p_parts if isinstance(p, dict) and not p.get("thought")
        ).strip()
        if not p_text:
            return None
        if p_text.startswith("```"):
            p_text = p_text.strip("`").lstrip("json").strip()
        parsed_patch = json.loads(p_text)
        patched_list = parsed_patch.get("daw_prescriptions") if isinstance(parsed_patch, dict) else None
        return patched_list if isinstance(patched_list, list) else None

    coaching_obj, verification_meta = verify_and_repair_coaching(
        coaching_obj=coaching_obj,
        anchor=anchor,
        metering=metering,
        context_info=context_info,
        lang=lang_norm,
        text_repair_fn=_text_only_micro_patch,
    )

    latency_ms = round((time.perf_counter() - t0) * 1000.0, 1)

    usage = raw_resp.get("usageMetadata") or {}
    prompt_tokens = int(usage.get("promptTokenCount") or 0) + extra_prompt_tokens
    cand_tokens = int(usage.get("candidatesTokenCount") or 0) + extra_cand_tokens
    thought_tokens = int(usage.get("thoughtsTokenCount") or 0) + extra_thought_tokens
    total_tokens = int(usage.get("totalTokenCount") or 0) + extra_prompt_tokens + extra_cand_tokens + extra_thought_tokens
    if total_tokens <= 0:
        total_tokens = prompt_tokens + cand_tokens + thought_tokens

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
    elif "helium" in used_model or "4-hydrogen" in used_model:
        # Gemini Helium / Gemini 4 Hydrogen: Input $1.50/1M, Output (incl. thoughts) $7.50/1M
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
    elif used_model.startswith("gpt-audio"):
        # Conservative estimate for OpenAI audio text-out fallback
        in_rate, out_rate = (0.60, 2.40) if "mini" in used_model else (2.50, 10.00)
        usd_cost = (prompt_tokens / 1_000_000.0) * in_rate + (output_tokens_billed / 1_000_000.0) * out_rate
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
        "verification": verification_meta,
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
    "build_deep_coach_anchor",
    "encode_full_track_mp3_bytes",
    "generate_deep_audio_coaching",
    "slice_highlight_mp3_bytes",
    "verify_and_repair_coaching",
]
