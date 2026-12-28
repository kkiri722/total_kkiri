"""
KKIRI AI — Sound Doctor Anchor Builder, Mode Router & 3-Stage Coaching Verifier

Connects 1-track Sound Doctor diagnostics (M01~M18 + doctor_qa_kb.json) directly
to Deep Coach as a fixed anchor, routes tracks cleanly across:
- fix: real defects present (critical / warning)
- polish: high-scoring / tip-only tracks (gentle ±0.5~1.8dB micro-polish)
- keep_and_shine: CHART READY tracks (zero destructive EQ cuts; preserve & export guide)

Verification runs in 3 lightweight stages:
1. <1ms deterministic metric snap & EQ safety clamp (no false positives on targets)
2. Text-only 1-shot micro-patch ONLY when polarity/sign contradictions exist
3. 0ms DOCTOR_KB preset fallback so verification never causes 500 errors
"""

from __future__ import annotations

import copy
import re
from typing import Any, Callable

from scoring_engine import GENRE_LUFS_TARGETS, evaluate_tonal_corridor
from sound_doctor import DOCTOR_KB, _SafeFormatDict, generate_sound_doctor

_MODULE_SPECS: dict[str, dict[str, Any]] = {
    "M01_MUD_LOW": {
        "polarity": "CUT",
        "primary_hz_key": "mud_hz",
        "title_ko": "중저역 부밍 및 뭉침 정리",
        "title_en": "Low-Mid Mud & Masking Cleanup",
        "fact_ko": "중저역 공명 {mud_hz}Hz · 저역 비중 {low_sum}% · 보컬 대비 저역 {v_mud_db}dB",
        "fact_en": "Low-mid peak {mud_hz}Hz · Low-end ratio {low_sum}% · Vocal-to-mud {v_mud_db}dB",
        "direction_ko": "{mud_hz}Hz 부근 베이스·패드 중저역 마스킹을 다이나믹 EQ로 -1.5~-3.0dB 컷해 보컬/스네어 포켓을 여세요.",
        "direction_en": "Cut {mud_hz}Hz low-mid masking on bass/pad buses by -1.5 to -3.0dB with dynamic EQ to clear vocal/snare space.",
    },
    "M02_VOCAL_BURIED": {
        "polarity": "POCKET_OR_BOOST",
        "primary_hz_key": "boxy_hz",
        "title_ko": "보컬·리드 존재감 및 중역 포켓 확보",
        "title_en": "Vocal / Lead Presence & Center Pocket",
        "fact_ko": "보컬 선명도 대역 {presence_pct}% · 반주 중역 {boxy_hz}Hz",
        "fact_en": "Presence ratio {presence_pct}% · Accompaniment mid peak {boxy_hz}Hz",
        "direction_ko": "반주 버스 {boxy_hz}Hz~3kHz 포켓을 -1.5~-2.2dB 비우고 리드 3.2kHz 부근을 +1.5~+2.0dB 살려 전면 배치하세요.",
        "direction_en": "Carve -1.5 to -2.2dB around {boxy_hz}Hz–3kHz on the backing bus and lift lead presence by +1.5 to +2.0dB.",
    },
    "M03_HARSH_HIGH": {
        "polarity": "CUT",
        "primary_hz_key": "harsh_hz",
        "title_ko": "귀를 찌르는 중고역 공진 다듬기",
        "title_en": "Harsh High-Mid Resonance Taming",
        "fact_ko": "중고역 공진 피크 {harsh_hz}Hz · Presence 비중 {presence_pct}%",
        "fact_en": "Harsh peak {harsh_hz}Hz · Presence ratio {presence_pct}%",
        "direction_ko": "{harsh_hz}Hz 쏘는 공진 대역만 좁은 Q 다이나믹 EQ로 -1.8~-2.8dB 부드럽게 눌러 피로도를 줄이세요.",
        "direction_en": "Use narrow-Q dynamic EQ at {harsh_hz}Hz (-1.8 to -2.8dB) to tame harsh peaks without dulling the mix.",
    },
    "M04_SIBILANCE": {
        "polarity": "CUT",
        "primary_hz_key": "sib_hz",
        "title_ko": "치찰음(ㅅ/ㅊ) 및 고역 스파이크 제어",
        "title_en": "Vocal / Cymbal Sibilance Control",
        "fact_ko": "치찰음 피크 {sib_hz}Hz · 고역 비중 {air_pct}%",
        "fact_en": "Sibilance peak {sib_hz}Hz · High air ratio {air_pct}%",
        "direction_ko": "{sib_hz}Hz(5.5~9kHz) 구간을 디에서 또는 다이나믹 EQ로 -2.0~-3.5dB 눌러 날카로운 치찰음을 정돈하세요.",
        "direction_en": "Apply Split-Band De-Esser around {sib_hz}Hz (-2.0 to -3.5dB max reduction) to smooth sharp sibilance.",
    },
    "M05_NARROW_STEREO": {
        "polarity": "WIDEN",
        "primary_hz_key": None,
        "title_ko": "스테레오 좌우 공간감 및 입체감 확장",
        "title_en": "Stereo Width & Spatial Depth Expansion",
        "fact_ko": "현재 스테레오 폭 {stereo_w}% (권장 24~58%)",
        "fact_en": "Current stereo width {stereo_w}% (target 24–58%)",
        "direction_ko": "120Hz 이하 모노를 유지하면서 코러스·패드 좌우 폭과 Side 고역(+1.5~+2.0dB)으로 입체감을 넓히세요.",
        "direction_en": "Widen chorus/pad layers and add gentle Side air (+1.5 to +2.0dB) while keeping sub-120Hz mono.",
    },
    "M06_WEAK_TRANSIENT": {
        "polarity": "ENHANCE_ATTACK",
        "primary_hz_key": "kick_hz",
        "title_ko": "드럼 타격감(트랜지언트) 및 펀치 보강",
        "title_en": "Drum Transient Attack & Punch Boost",
        "fact_ko": "킥 중심 {kick_hz}Hz · 트랜지언트 펀치 {punch_db}dB",
        "fact_en": "Kick fundamental {kick_hz}Hz · Transient punch {punch_db}dB",
        "direction_ko": "드럼 버스 Attack 강조 및 컴프 Attack 25~30ms·사이드체인 {sc_release_ms}ms로 킥·스네어 타격감을 살리세요.",
        "direction_en": "Enhance drum bus Attack and use 25–30ms compressor attack + {sc_release_ms}ms sidechain release for punch.",
    },
    "M07_OVER_COMPRESSED": {
        "polarity": "REDUCE_COMPRESSION",
        "primary_hz_key": None,
        "title_ko": "과압축 완화 및 다이나믹 숨통 확보",
        "title_en": "Over-Compression Relief & Dynamic Recovery",
        "fact_ko": "피크 여유(Crest) {crest_db}dB · 평균 음압 {current_lufs} LUFS",
        "fact_en": "Crest Factor {crest_db}dB · Integrated {current_lufs} LUFS",
        "direction_ko": "마스터 리미터 입력 게인을 -1.5~-2.5dB 낮추고 앞단 클리퍼로 피크를 분산해 다이나믹을 복원하세요.",
        "direction_en": "Lower limiter input drive by -1.5 to -2.5dB (or raise threshold) to restore transient breathing room.",
    },
    "M08_UNDER_LOUDNESS": {
        "polarity": "BOOST_LOUDNESS",
        "primary_hz_key": None,
        "title_ko": "상업 표준 음압 및 마스터 체급 확보",
        "title_en": "Commercial Loudness & Master Leveling",
        "fact_ko": "현재 평균 음압 {current_lufs} LUFS (장르 목표 {target_lufs} LUFS) · Crest {crest_db}dB",
        "fact_en": "Current loudness {current_lufs} LUFS (genre target {target_lufs} LUFS) · Crest {crest_db}dB",
        "direction_ko": "클리퍼+리미터 2단 체인으로 -1.0dBTP 실링을 지키며 음압을 +{gain_needed}dB 끌어올리세요.",
        "direction_en": "Use a 2-stage clipper + limiter chain (+{gain_needed}dB toward {target_lufs} LUFS) with -1.0 dBTP ceiling.",
    },
    "M09_GAIN_CEILING": {
        "polarity": "BOOST_LOUDNESS",
        "primary_hz_key": None,
        "title_ko": "마스터 출력 볼륨(Ceiling) 여유 확보",
        "title_en": "Master Output Gain & Ceiling Optimization",
        "fact_ko": "현재 평균 음압 {current_lufs} LUFS (장르 목표 {target_lufs} LUFS) · Crest {crest_db}dB",
        "fact_en": "Current loudness {current_lufs} LUFS (target {target_lufs} LUFS) · Crest {crest_db}dB",
        "direction_ko": "압축 밀도는 이미 좋으므로 추가 압축 없이 리미터 게인만 +{gain_needed}dB(실링 -1.0dBTP) 확보하세요.",
        "direction_en": "Compression density is solid; raise limiter gain by +{gain_needed}dB with -1.0 dBTP ceiling without extra squashing.",
    },
    "M10_FLAT_CHORUS": {
        "polarity": "CONTRAST",
        "primary_hz_key": None,
        "title_ko": "후렴구(킬링파트) 에너지 낙차 및 폭발력 설계",
        "title_en": "Chorus Energy Contrast & Drop Impact",
        "fact_ko": "현재 스테레오 폭 {stereo_w}% · 평균 음압 {current_lufs} LUFS",
        "fact_en": "Stereo width {stereo_w}% · Integrated {current_lufs} LUFS",
        "direction_ko": "벌스 볼륨/스테레오 폭을 미세하게 줄이고 후렴 진입 직전 반 박자 정적 후 와이드 레이어를 열어 대비를 만드세요.",
        "direction_en": "Slightly narrow/dip the verse (-1 dB) and open stereo layers right into the chorus for stronger drop contrast.",
    },
    "M11_WEAK_GROOVE": {
        "polarity": "GROOVE",
        "primary_hz_key": None,
        "title_ko": "리듬 포켓 및 바운스(스윙) 감각 강화",
        "title_en": "Rhythm Pocket & Swing Bounce Groove",
        "fact_ko": "템포 {tempo} BPM · 사이드체인 1/16박자 {sc_release_ms}ms",
        "fact_en": "Tempo {tempo} BPM · 1/16th sidechain {sc_release_ms}ms",
        "direction_ko": "하이햇 벨로시티 강약·스윙 및 킥→베이스 {sc_release_ms}ms 사이드체인으로 그루브 바운스를 살리세요.",
        "direction_en": "Add hi-hat velocity groove/swing and {sc_release_ms}ms kick-to-bass sidechain pumping.",
    },
    "M12_SUB_EXCESS": {
        "polarity": "CUT",
        "primary_hz_key": "kick_hz",
        "title_ko": "초저역(Sub-Bass) 군살 정리 및 헤드룸 확보",
        "title_en": "Excess Sub-Bass Tightening & Headroom",
        "fact_ko": "초저역 비중 {sub_pct}% · 킥 중심 {kick_hz}Hz",
        "fact_en": "Sub-bass ratio {sub_pct}% · Kick fundamental {kick_hz}Hz",
        "direction_ko": "30Hz 이하 하이패스 필터와 45~65Hz -1.8~-2.5dB 정리로 리미터 펌핑을 막고 단단한 저역을 만드세요.",
        "direction_en": "Apply 30Hz HPF and trim 45–65Hz by -1.8 to -2.5dB to stop limiter pumping and tighten sub headroom.",
    },
    "M13_AIR_DEFICIENCY": {
        "polarity": "BOOST_AIR",
        "primary_hz_key": None,
        "title_ko": "초고역 공기감(Air) 및 화사한 윤기 보강",
        "title_en": "High-End Air & Top-End Shimmer Boost",
        "fact_ko": "고역 Air 비중 {air_pct}% · 평균 음압 {current_lufs} LUFS",
        "fact_en": "High-end Air ratio {air_pct}% · Integrated {current_lufs} LUFS",
        "direction_ko": "10~12kHz 하이쉘프 +1.5~+2.2dB 또는 투명한 익사이터로 답답한 막을 걷어 개방감을 주세요.",
        "direction_en": "Add +1.5 to +2.2dB high-shelf around 10–12kHz (or subtle exciter) to open up the top-end air.",
    },
    "M14_INTRO_HOOK": {
        "polarity": "ARRANGEMENT",
        "primary_hz_key": None,
        "title_ko": "초반 5초 인트로 스킵 방지 & 시그니처 훅 배치",
        "title_en": "First-5s Intro Hook & Skip Prevention",
        "fact_ko": "템포 {tempo} BPM · 딜레이 기준 {dotted_8th_ms}ms",
        "fact_en": "Tempo {tempo} BPM · Dotted-8th delay {dotted_8th_ms}ms",
        "direction_ko": "전주 길이를 4~8마디로 압축하고 초반 3초 안에 시그니처 훅·보컬 찹 또는 {dotted_8th_ms}ms 공간 예고음을 넣으세요.",
        "direction_en": "Tighten the intro to 4–8 bars and place a signature hook/motif or {dotted_8th_ms}ms echo tease within the first 3s.",
    },
    "M15_CHART_READY_STRENGTH": {
        "polarity": "NO_DESTRUCTIVE_EQ",
        "primary_hz_key": None,
        "title_ko": "현재 상업 마스터 톤 밸런스 보존",
        "title_en": "Preserve Chart-Ready Tonal Balance",
        "fact_ko": "평균 음압 {current_lufs} LUFS · 최대 피크 {tp_db} dBTP · Crest {crest_db}dB",
        "fact_en": "Integrated {current_lufs} LUFS · True Peak {tp_db} dBTP · Crest {crest_db}dB",
        "direction_ko": "전 대역 밸런스가 이미 안정적이므로 추가 정적 EQ 컷을 하지 말고 현재 톤과 다이나믹을 그대로 유지하세요.",
        "direction_en": "Tonal balance is already commercial-ready; avoid destructive static EQ cuts and preserve your current dynamics.",
    },
    "M16_TRUE_PEAK_CLIP": {
        "polarity": "CEILING_GUARD",
        "primary_hz_key": None,
        "title_ko": "최대 피크(True Peak) 소리 찢어짐 방지",
        "title_en": "True Peak Ceiling & Codec Clipping Guard",
        "fact_ko": "최대 피크 {tp_db} dBTP (안전 기준 -1.0 dBTP) · 평균 음압 {current_lufs} LUFS",
        "fact_en": "True Peak {tp_db} dBTP (safe target -1.0 dBTP) · Integrated {current_lufs} LUFS",
        "direction_ko": "마스터 리미터 Out Ceiling을 -1.0 dBTP로 고정(4x 오버샘플링 ON)해 스트리밍 인코딩 왜곡을 차단하세요.",
        "direction_en": "Lock master limiter Out Ceiling to -1.0 dBTP with 4x oversampling to prevent streaming codec clipping.",
    },
    "M17_LOW_MONO_PHASE": {
        "polarity": "LOW_MONO",
        "primary_hz_key": "kick_hz",
        "title_ko": "120Hz 이하 저역 모노 정렬 & 위상 안정화",
        "title_en": "Sub-120Hz Bass Mono & Phase Alignment",
        "fact_ko": "저역 좌우 퍼짐(Side) {low_120_side}% · 저역 위상 {low_120_corr} · 킥 {kick_hz}Hz",
        "fact_en": "Low-end Side {low_120_side}% · Low phase corr {low_120_corr} · Kick {kick_hz}Hz",
        "direction_ko": "M/S EQ 또는 Utility Bass Mono로 110~120Hz 이하 Side 성분을 모노화해 스마트폰·클럽 재생 펀치를 지키세요.",
        "direction_en": "Engage Bass Mono / Side HPF below 110–120Hz so kick and sub stay punchy on mono and club systems.",
    },
    "M18_INSTRUMENTAL_POCKET": {
        "polarity": "INSTRUMENTAL",
        "primary_hz_key": "boxy_hz",
        "title_ko": "인스트루멘탈 탑라인 포켓 및 마스터 정렬",
        "title_en": "Instrumental Topline Pocket & Master Alignment",
        "fact_ko": "평균 음압 {current_lufs} LUFS · 중역 중심 {boxy_hz}Hz · 포켓 대 저역비 {v_mud_db}dB",
        "fact_en": "Integrated {current_lufs} LUFS · Mid focus {boxy_hz}Hz · Pocket-to-mud {v_mud_db}dB",
        "direction_ko": "보컬 없는 인스트 트랙이므로 추후 탑라인 진입 시 {boxy_hz}Hz~2.8kHz 여유와 -1.0dBTP 마스터 기준을 챙기세요.",
        "direction_en": "Instrumental track: keep {boxy_hz}Hz–2.8kHz pocket ready if vocals are added later, and verify -1.0 dBTP master ceiling.",
    },
    # Keep & Shine (완성곡 전용 3슬롯)
    "KS1_TONAL_PRESERVE": {
        "polarity": "NO_DESTRUCTIVE_EQ",
        "primary_hz_key": None,
        "title_ko": "현재 상업 마스터 톤 밸런스 그대로 지키기",
        "title_en": "Preserve Your Chart-Ready Tonal Balance",
        "fact_ko": "평균 음압 {current_lufs} LUFS · Crest {crest_db}dB · 스테레오 폭 {stereo_w}%",
        "fact_en": "Integrated {current_lufs} LUFS · Crest {crest_db}dB · Stereo width {stereo_w}%",
        "direction_ko": "전 대역 밸런스가 이미 안정적이므로 불필요한 EQ 깎기(수술)를 멈추고 현재 사운드 밸런스를 고정하세요.",
        "direction_en": "Your tonal curve is already balanced—avoid extra static EQ cuts and lock in your current master tone.",
    },
    "KS2_CHORUS_AUTOMATION": {
        "polarity": "ARRANGEMENT",
        "primary_hz_key": None,
        "title_ko": "킬링파트(후렴) 1% 선택 공간·스테레오 오토메이션",
        "title_en": "Optional 1% Chorus Space & Width Automation",
        "fact_ko": "템포 {tempo} BPM · 추천 프리딜레이 {predelay_ms}ms · 폭 {stereo_w}%",
        "fact_en": "Tempo {tempo} BPM · Pre-delay {predelay_ms}ms · Width {stereo_w}%",
        "direction_ko": "정적 EQ 대신 후렴 진입 순간에만 공간 리버브 Send(+0.5~1.0dB) 또는 스테레오 폭 +5% 오토메이션만 선택 적용해 보세요.",
        "direction_en": "Instead of static EQ, optionally automate reverb send (+0.5–1.0dB) or +5% stereo width only on chorus entries.",
    },
    "KS3_EXPORT_GUARD": {
        "polarity": "CEILING_GUARD",
        "primary_hz_key": None,
        "title_ko": "스트리밍 출고 안전 체크 (-1.0 dBTP · 24bit WAV)",
        "title_en": "Streaming Release Export Check (-1.0 dBTP · 24-bit WAV)",
        "fact_ko": "최대 피크 {tp_db} dBTP · 현재 음압 {current_lufs} LUFS",
        "fact_en": "True Peak {tp_db} dBTP · Integrated {current_lufs} LUFS",
        "direction_ko": "스포티파이·멜론·유튜브 코덱 열화를 막기 위해 리미터 Out Ceiling -1.0 dBTP와 24bit/48kHz WAV 최종 출력을 확인하세요.",
        "direction_en": "Verify limiter Out Ceiling at -1.0 dBTP (4x oversampling) and export 24-bit/48kHz WAV for clean streaming transcoding.",
    },
}

_KEEP_AND_SHINE_SLOT_IDS = [
    "KS1_TONAL_PRESERVE",
    "KS2_CHORUS_AUTOMATION",
    "KS3_EXPORT_GUARD",
]

_SLOT_FALLBACK_KO: dict[str, dict[str, Any]] = {
    "KS1_TONAL_PRESERVE": {
        "target_element": "현재 상업 마스터 톤 밸런스 그대로 지키기",
        "why_and_effect": "모든 주파수 대역이 이미 상업 표준 범위 안에 들어와 있어, 추가 EQ 컷을 멈춰야 원곡의 펀치와 밀도가 온전히 보존됩니다.",
        "plugin_and_knob": "Master EQ 바이패스 유지 (추가 정적 EQ 컷 금지) · 현재 음압({current_lufs} LUFS)과 펀치(Crest {crest_db}dB) 그대로 고정",
        "daw_plugins": {
            "logic": "Channel EQ / Multipressor 추가 컷 없이 바이패스 유지 · Direction Mixer로 95Hz 이하 모노 호환만 최종 확인",
            "ableton": "EQ Eight 추가 수정 생략 · Utility Bass Mono 95Hz ON 상태만 확인해 현재 톤 밸런스 그대로 보존",
            "fl": "Fruity Parametric EQ 2 추가 개입 금지 · Maximus 저역 모노 정렬만 확인 후 현재 믹스 톤 유지",
            "cubase": "Frequency 2 추가 EQ 컷 없이 유지 · Control Room에서 현재 음압({current_lufs} LUFS) 밸런스 그대로 확정",
            "free": "Youlean Loudness Meter 2 (무료)로 현재 {current_lufs} LUFS · Crest {crest_db}dB 균형 확인 후 원곡 톤 유지",
        },
    },
    "KS2_CHORUS_AUTOMATION": {
        "target_element": "킬링파트(후렴) 1% 선택 공간·스테레오 오토메이션",
        "why_and_effect": "이미 밸런스가 완성된 곡은 정적 EQ보다 후렴 진입 순간의 미세한 공간감 오토메이션만으로도 15초 숏폼 몰입도가 한 단계 올라갑니다.",
        "plugin_and_knob": "선택 팁(생략 가능): 후렴 구간만 공간 리버브 Send +0.8dB (Pre-delay {predelay_ms}ms) · 스테레오 폭 +5% 오토메이션",
        "daw_plugins": {
            "logic": "ChromaVerb (Pre-delay {predelay_ms}ms): 후렴 구간만 Send +0.8dB 오토메이션 · Direction Mixer Spread 1.05 (선택 사항)",
            "ableton": "Hybrid Reverb (Pre-delay {predelay_ms}ms): 후렴만 Wet +1~2% · Utility Width 105% 구간 오토메이션 (선택 사항)",
            "fl": "Fruity Reeverb 2 (Pre-delay {predelay_ms}ms): 후렴 구간만 Send +0.8dB · Stereo Shaper 5% 미세 개방 (선택 사항)",
            "cubase": "REVerence (Pre-delay {predelay_ms}ms): 코러스 구간만 Send +0.8dB · StereoEnhancer Width 105% 오토메이션 (선택 사항)",
            "free": "Valhalla Supermassive (무료): Pre-delay {predelay_ms}ms, 후렴 킬링파트 구간만 Mix +1.5% 오토메이션 (선택 사항)",
        },
    },
    "KS3_EXPORT_GUARD": {
        "target_element": "스트리밍 출고 안전 체크 (-1.0 dBTP · 24bit WAV)",
        "why_and_effect": "유통사 업로드 후 AAC/Opus 변환 시 발생할 수 있는 미세 클리핑만 차단하면 릴리즈 단계로 바로 넘어갈 수 있습니다.",
        "plugin_and_knob": "True-Peak Limiter: Out Ceiling -1.0 dBTP 고정 · Oversampling 4x ON · 24-bit / 48kHz WAV 최종 바운스",
        "daw_plugins": {
            "logic": "Adaptive Limiter: Out Ceiling -1.0 dBTP · True Peak Detection ON 확인 후 24-bit/48kHz WAV 바운스",
            "ableton": "Limiter: Ceiling -1.0 dBTP · Dither Triangular 설정 후 무손실 24-bit/48kHz WAV 익스포트",
            "fl": "Maximus / Fruity Limiter: Ceiling -1.0 dBTP 고정 · 32-point Sinc 리샘플링으로 24-bit WAV 출력",
            "cubase": "Maximizer: Output -1.0 dBTP · Oversampling ON 확인 후 24-bit/48kHz WAV 마스터 추출",
            "free": "LoudMax (무료): Output -1.0 dB · ISP(Inter-Sample Peak) ON 체크 후 Youlean으로 -1.0 dBTP 이하 최종 검수",
        },
    },
}

_SLOT_FALLBACK_EN: dict[str, dict[str, Any]] = {
    "M01_MUD_LOW": {
        "target_element": "Clear Low-Mid Mud & Masking",
        "why_and_effect": "Trimming excess buildup around {mud_hz}Hz removes boxiness so vocals and snare snap forward cleanly.",
        "plugin_and_knob": "Dynamic EQ on Bass/Pad Bus: cut {mud_hz}Hz by -2.5dB (Q 2.2) + 30Hz HPF",
        "daw_plugins": {
            "logic": "Channel EQ: {mud_hz}Hz -2.5dB (Q 2.0) + 32Hz HPF | Multipressor: 80–250Hz GR -2dB",
            "ableton": "EQ Eight (M/S): Mid {mud_hz}Hz -2.5dB, Side 95Hz HPF | Multiband Low band -2dB",
            "fl": "Fruity Parametric EQ 2: {mud_hz}Hz Dip -2.8dB + 30Hz Steep 8 HPF",
            "cubase": "Frequency 2 (Dynamic): {mud_hz}Hz Dynamic -2.8dB (Q 2.2) + Side 90Hz Low-Cut",
            "free": "TDR Nova (Free): Band II {mud_hz}Hz Dynamic EQ -2.8dB + 32Hz HPF ON",
        },
    },
    "M02_VOCAL_BURIED": {
        "target_element": "Bring Lead Vocal / Melody Forward",
        "why_and_effect": "Carving space in the backing bus around {boxy_hz}Hz lets the lead melody sit up front without raising overall loudness.",
        "plugin_and_knob": "Backing Bus EQ: cut {boxy_hz}Hz by -2.0dB · Lead Track: lift 3.2kHz by +1.8dB",
        "daw_plugins": {
            "logic": "Channel EQ: Backing Bus 2.8kHz -2.0dB, Vocal 3.2kHz +2.0dB (Q 1.4)",
            "ableton": "EQ Eight: Backing 3.0kHz -1.8dB, Lead 3.2kHz +2.0dB | Glue Comp Wet 30%",
            "fl": "Fruity Parametric EQ 2: Backing 2.8kHz -2.0dB, Lead 3.4kHz +2.0dB",
            "cubase": "Frequency 2: Sidechain backing 2.5–3.5kHz -2.0dB | VintageCompressor GR 3dB",
            "free": "TDR Nova (Free): Sidechain backing bus 2.8kHz -2.2dB + MJUC jr. vocal density",
        },
    },
    "M03_HARSH_HIGH": {
        "target_element": "Smooth Harsh High-Mid Peaks",
        "why_and_effect": "Taming sharp resonance at {harsh_hz}Hz prevents ear fatigue at higher playback volumes.",
        "plugin_and_knob": "Dynamic EQ: narrow cut at {harsh_hz}Hz by -2.5dB (Q 3.5)",
        "daw_plugins": {
            "logic": "Channel EQ: {harsh_hz}Hz Narrow Bell -2.5dB (Q 3.5) | Multipressor 2.5–5kHz -2dB",
            "ableton": "EQ Eight: {harsh_hz}Hz -2.5dB (Q 3.2) | Multiband Dynamics High band -2dB",
            "fl": "Fruity Parametric EQ 2: {harsh_hz}Hz Narrow Bell -2.5dB | Maximus High band soften",
            "cubase": "Frequency 2 (Dynamic): {harsh_hz}Hz Dynamic Threshold -22dB, Max -3.0dB",
            "free": "TDR Nova (Free): {harsh_hz}Hz Dynamic Band -2.8dB (Attack 5ms / Release 45ms)",
        },
    },
    "M04_SIBILANCE": {
        "target_element": "Tame Sharp Sibilance & Hi-Hat Spikes",
        "why_and_effect": "Controlling {sib_hz}Hz spikes keeps vocals polished on phone speakers and prevents limiter harshness.",
        "plugin_and_knob": "De-Esser: target {sib_hz}Hz · Max Reduction -3.5dB (Split Band)",
        "daw_plugins": {
            "logic": "DeEsser 2: Target {sib_hz}Hz, Max Reduction -3.5dB, Split Band mode",
            "ableton": "Compressor (Sidechain EQ): {sib_hz}Hz Bandpass, Ratio 6:1, Attack 1ms",
            "fl": "Maximus (De-esser): High Band {sib_hz}Hz threshold set for -3.5dB attenuation",
            "cubase": "DeEsser: Center {sib_hz}Hz, Reduction -3.5dB, Auto Threshold ON",
            "free": "Techivation T-De-Esser (Free): {sib_hz}Hz Focus, Processing 35%, Soft Knee",
        },
    },
    "M05_NARROW_STEREO": {
        "target_element": "Widen Stereo Space & Chorus Depth",
        "why_and_effect": "Opening stereo width above 120Hz adds commercial scale without thinning out the kick and bass.",
        "plugin_and_knob": "M/S Imager: Width 120% (Bass Mono < 110Hz) · Reverb Pre-delay {predelay_ms}ms",
        "daw_plugins": {
            "logic": "Direction Mixer: >150Hz Spread 1.20 | ChromaVerb Pre-delay {predelay_ms}ms, Wet 14%",
            "ableton": "Utility: Width 122%, Bass Mono 110Hz ON | Hybrid Reverb Mix 14%",
            "fl": "Fruity Stereo Shaper: Side +2.2dB | Fruity Reeverb 2 Pre-delay {predelay_ms}ms",
            "cubase": "StereoEnhancer: Width 125%, Low-Mono 110Hz ON | REVerence Pre-delay {predelay_ms}ms",
            "free": "Ozone Imager 2 (Free): Stereoize 20% (keep <120Hz mono) + Supermassive Mix 12%",
        },
    },
    "M06_WEAK_TRANSIENT": {
        "target_element": "Restore Drum Punch & Transient Snap",
        "why_and_effect": "Letting the {kick_hz}Hz kick and snare attack cut through boosts short-form groove immediately.",
        "plugin_and_knob": "Transient Shaper / Drum Bus Comp: Attack +2.5dB · Comp Attack 28ms · Sidechain {sc_release_ms}ms",
        "daw_plugins": {
            "logic": "Enveloper: Drum Bus Attack +20% | VCA Comp Attack 28ms, GR -3dB",
            "ableton": "Drum Buss: Transients +0.25 | Glue Comp Attack 30ms + Sidechain {sc_release_ms}ms",
            "fl": "Transient Processor: Attack +25%, Release -10% | Limiter Sidechain {sc_release_ms}ms",
            "cubase": "Envelope Shaper: Attack +2.5dB | Compressor Attack 28ms, GR -3dB",
            "free": "Kilohearts Transient Shaper (Free): Attack +25% + TDR Kotelnikov Attack 25ms",
        },
    },
    "M07_OVER_COMPRESSED": {
        "target_element": "Ease Over-Compression & Recover Dynamics",
        "why_and_effect": "Backing off limiter drive restores punch so streaming -14 LUFS normalization won't flatten your track.",
        "plugin_and_knob": "Master Limiter: Input Gain -2.0dB · Out Ceiling -1.0 dBTP · True Peak ON",
        "daw_plugins": {
            "logic": "Adaptive Limiter: Input Gain -2.0dB, Out Ceiling -1.0 dBTP, True Peak ON",
            "ableton": "Limiter: Gain -2.0dB, Lookahead 3ms, Ceiling -1.0 dB",
            "fl": "Maximus: raise Master Saturation threshold & lower Post Gain -2.0dB",
            "cubase": "Maximizer: lower Optimize -2.0dB, Output -1.0 dBTP",
            "free": "LoudMax (Free): raise Threshold +2.0dB to ease squashing, Output -1.0 dB, ISP ON",
        },
    },
    "M08_UNDER_LOUDNESS": {
        "target_element": "Reach Commercial Streaming Loudness",
        "why_and_effect": "Raising integrated loudness toward {target_lufs} LUFS keeps your track competitive in playlists.",
        "plugin_and_knob": "Soft Clipper (-1.5dB peaks) → Limiter Gain +{gain_needed}dB (Ceiling -1.0 dBTP)",
        "daw_plugins": {
            "logic": "Compressor (GR -2dB) → Adaptive Limiter Gain +{gain_needed}dB (Ceiling -1.0 dBTP)",
            "ableton": "Glue Comp (Soft Clip ON, GR -2dB) → Limiter Gain +{gain_needed}dB (Ceiling -1.0 dB)",
            "fl": "Fruity Soft Clipper → Maximus Pre-Gain +{gain_needed}dB (Ceiling -1.0 dB)",
            "cubase": "VintageCompressor (GR -2dB) → Maximizer Optimize +{gain_needed}dB (Output -1.0 dBTP)",
            "free": "MJUC jr. (GR -2dB) → LoudMax (Free): Boost +{gain_needed}dB, Output -1.0 dB, ISP ON",
        },
    },
    "M09_GAIN_CEILING": {
        "target_element": "Restore Master Output Gain Margin",
        "why_and_effect": "Your density is already solid; bringing up output gain recovers full volume without extra compression.",
        "plugin_and_knob": "Master Limiter: Gain +{gain_needed}dB · Out Ceiling -1.0 dBTP",
        "daw_plugins": {
            "logic": "Adaptive Limiter: Out Ceiling -1.0 dBTP, raise Input Gain +{gain_needed}dB",
            "ableton": "Limiter: Ceiling -1.0 dB, raise Gain +{gain_needed}dB toward {target_lufs} LUFS",
            "fl": "Maximus: raise Master Post Gain +{gain_needed}dB, Ceiling -1.0 dBTP",
            "cubase": "Maximizer: Output -1.0 dBTP, raise Optimize +{gain_needed}dB",
            "free": "LoudMax + Youlean (Free): Output -1.0 dB, push threshold +{gain_needed}dB",
        },
    },
    "M10_FLAT_CHORUS": {
        "target_element": "Create Verse-to-Chorus Drop Contrast",
        "why_and_effect": "Giving the verse breathing room makes the chorus hit noticeably harder for listeners.",
        "plugin_and_knob": "Automation: Verse Gain -1.2dB / Width 92% → Chorus Gain 0dB / Width 115%",
        "daw_plugins": {
            "logic": "Gain & Direction Mixer Automation: Verse -1.2dB / Spread 0.9 → Chorus 0dB / Spread 1.15",
            "ableton": "Utility Automation: Verse Gain -1.2dB, Width 92% → Chorus Gain 0dB, Width 118%",
            "fl": "Fruity Balance & Stereo Shaper Automation: pull Verse back -1.2dB before Chorus drop",
            "cubase": "Volume & StereoEnhancer Automation: Verse -1.2dB → Chorus +0.3dB & 115% width",
            "free": "Blue Cat's Gain (Free): automate Verse -1.2dB down and open layers on Chorus bar 1",
        },
    },
    "M11_WEAK_GROOVE": {
        "target_element": "Tighten Rhythm Pocket & Groove Bounce",
        "why_and_effect": "Adding subtle swing and {sc_release_ms}ms kick-bass pumping makes the {tempo} BPM groove lock in.",
        "plugin_and_knob": "Sidechain Comp: Kick → Bass Release {sc_release_ms}ms · Hi-hat Swing 6–8%",
        "daw_plugins": {
            "logic": "Compressor (Kick Sidechain): Bass GR -3dB, Release {sc_release_ms}ms | Quantize Swing 56%",
            "ableton": "Compressor (Sidechain): Release {sc_release_ms}ms | Groove Pool 16th Swing 55%",
            "fl": "Fruity Limiter (Sidechain): Release {sc_release_ms}ms | Channel Rack Swing 20%",
            "cubase": "Compressor (Sidechain): Bass Release {sc_release_ms}ms | 1/16 Groove Quantize",
            "free": "TAL-Filter-2 / Duck: 1/16th ({sc_release_ms}ms) volume ducking from Kick",
        },
    },
    "M12_SUB_EXCESS": {
        "target_element": "Tighten Sub-Bass & Free Limiter Headroom",
        "why_and_effect": "Cleaning ultra-low rumble below 30Hz lets the limiter deliver cleaner volume and punch.",
        "plugin_and_knob": "Master / Sub EQ: 30Hz HPF (24dB/oct) · Trim 55Hz by -2.0dB · <120Hz Mono",
        "daw_plugins": {
            "logic": "Linear Phase EQ: 30Hz HPF 24dB/oct + 55Hz -2.0dB | Direction Mixer <100Hz Mono",
            "ableton": "EQ Eight (M/S): Side 110Hz HPF, Mid 55Hz -2.0dB | Utility Bass Mono 100Hz ON",
            "fl": "Fruity Parametric EQ 2: 30Hz Steep 8 HPF | Maximus Low Band 100% Mono",
            "cubase": "Frequency 2: 30Hz Cut + Side 100Hz Low-Cut + Mid 55Hz Dynamic -2.0dB",
            "free": "TDR Nova (Free): 30Hz HPF 24dB/oct + 55Hz Dynamic -2.0dB cut",
        },
    },
    "M13_AIR_DEFICIENCY": {
        "target_element": "Add Top-End Air & Polish",
        "why_and_effect": "Opening up 10–12kHz air lifts the veiled ceiling so vocals and cymbals shimmer like modern releases.",
        "plugin_and_knob": "High-Shelf EQ: 11kHz +1.8dB (Side +2.0dB) or subtle Top-End Exciter",
        "daw_plugins": {
            "logic": "Channel EQ / Pultec: 11kHz High Shelf +1.8dB | Exciter 8kHz+ Harmonics 10%",
            "ableton": "EQ Eight (M/S): Side 10kHz +2.0dB, Mid 12kHz +1.2dB | Saturator 5%",
            "fl": "Fruity Parametric EQ 2: Band 7 (11kHz) High Shelf +1.8dB",
            "cubase": "Frequency 2: 11kHz High Shelf +1.8dB (Side +2.2dB) | Magneto Tape Air",
            "free": "Fresh Air (Free): Mid Air 8%, High Air 12% for silky top-end clarity",
        },
    },
    "M14_INTRO_HOOK": {
        "target_element": "Hook Listeners in the First 5 Seconds",
        "why_and_effect": "Trimming intro length and teasing a motif within 3 seconds cuts early streaming skip rates.",
        "plugin_and_knob": "Arrangement Edit: trim intro to 4–8 bars · add {dotted_8th_ms}ms delay tease on bar 1",
        "daw_plugins": {
            "logic": "Arrangement: tighten intro to 4–8 bars + {dotted_8th_ms}ms delay tease on motif",
            "ableton": "Arrangement View: 4-bar intro + reverse-reverb vocal/lead preview at 0:00",
            "fl": "Playlist: trim intro to 4 bars + riser/chop cue on beat 1",
            "cubase": "Arranger Track: halve intro + filtered main melody tease in bar 1",
            "free": "Valhalla Supermassive (Free): {dotted_8th_ms}ms dotted-8th delay on intro motif",
        },
    },
    "M15_CHART_READY_STRENGTH": {
        "target_element": "Preserve Chart-Ready Master Balance",
        "why_and_effect": "Your frequency balance is already commercial-ready; keeping your current tone preserves punch.",
        "plugin_and_knob": "Keep Master EQ bypassed (no static cuts) · Verify -1.0 dBTP Limiter Ceiling",
        "daw_plugins": {
            "logic": "Bypass extra Master EQ · Direction Mixer <95Hz Mono · Adaptive Limiter -1.0 dBTP",
            "ableton": "Bypass extra Master EQ · Utility Bass Mono 95Hz ON · Limiter Ceiling -1.0 dBTP",
            "fl": "Keep EQ untouched · Maximus Low Mono check · Ceiling -1.0 dBTP 24-bit WAV",
            "cubase": "Keep EQ untouched · Maximizer Output -1.0 dBTP 24-bit/48kHz WAV export",
            "free": "Youlean Loudness Meter 2 (Free): verify {current_lufs} LUFS & ≤ -1.0 dBTP before upload",
        },
    },
    "M16_TRUE_PEAK_CLIP": {
        "target_element": "Prevent True Peak Codec Clipping",
        "why_and_effect": "Keeping True Peak at or below -1.0 dBTP prevents harsh distortion when Spotify/YouTube transcode to AAC.",
        "plugin_and_knob": "True-Peak Limiter: Out Ceiling -1.0 dBTP · 4x Oversampling ON",
        "daw_plugins": {
            "logic": "Adaptive Limiter: Out Ceiling -1.0 dBTP, True Peak Detection ON",
            "ableton": "Limiter: Ceiling -1.0 dBTP + Saturator Soft Clip on snare peaks",
            "fl": "Maximus: Master Ceiling -1.0 dBTP + 4x Oversampling ON",
            "cubase": "Maximizer: Output -1.0 dBTP, Oversampling ON",
            "free": "LoudMax + Youlean (Free): Output -1.0 dB, ISP ON, verify ≤ -1.0 dBTP",
        },
    },
    "M17_LOW_MONO_PHASE": {
        "target_element": "Mono-Lock Sub-120Hz Low End",
        "why_and_effect": "Centering bass below 120Hz stops phase cancellation on phone speakers and club PA systems.",
        "plugin_and_knob": "M/S Utility / EQ: Side HPF at 115Hz (24dB/oct) · Bass Mono ON",
        "daw_plugins": {
            "logic": "Direction Mixer + Side EQ: 115Hz Side HPF (100% Mono below 115Hz)",
            "ableton": "Utility: Bass Mono ON (120Hz) + EQ Eight Side 115Hz HPF",
            "fl": "Maximus: Low Band (20–120Hz) Stereo Separation 100% Merged",
            "cubase": "Frequency 2 (M/S): Side 115Hz Low-Cut 24dB/oct | Imager Band 1 Width 0%",
            "free": "Ozone Imager 2 + TDR Nova (Free): Side 120Hz HPF & Band 1 Width -100%",
        },
    },
    "M18_INSTRUMENTAL_POCKET": {
        "target_element": "Instrumental Topline Pocket & Master Check",
        "why_and_effect": "Keeps a clean 1.5–3.5kHz pocket if vocals are tracked later, or locks -1.0 dBTP for solo BGM release.",
        "plugin_and_knob": "Optional Topline Pocket: {boxy_hz}Hz -1.8dB · Release Ceiling -1.0 dBTP",
        "daw_plugins": {
            "logic": "Channel EQ: {boxy_hz}Hz -1.8dB if adding vocals | Adaptive Limiter -1.0 dBTP",
            "ableton": "EQ Eight: Mid {boxy_hz}Hz -1.8dB pocket | Limiter Ceiling -1.0 dBTP",
            "fl": "Fruity Parametric EQ 2: {boxy_hz}Hz -1.8dB pocket | Maximus Ceiling -1.0 dBTP",
            "cubase": "Frequency 2: {boxy_hz}Hz -1.8dB pocket | Maximizer Output -1.0 dBTP",
            "free": "TDR Nova (Free): {boxy_hz}Hz -1.8dB pocket + Youlean -1.0 dBTP check",
        },
    },
    "KS1_TONAL_PRESERVE": {
        "target_element": "Preserve Your Chart-Ready Tonal Balance",
        "why_and_effect": "All frequency bands already sit inside commercial targets—avoiding extra EQ cuts keeps your punch intact.",
        "plugin_and_knob": "Keep Master EQ bypassed (NO static EQ cuts) · Hold {current_lufs} LUFS & Crest {crest_db}dB",
        "daw_plugins": {
            "logic": "Bypass extra Master EQ · Direction Mixer <95Hz Mono check · keep current tone",
            "ableton": "Bypass extra Master EQ · Utility Bass Mono 95Hz ON · keep current balance",
            "fl": "Leave Master EQ untouched · verify Maximus low-end mono · keep current tone",
            "cubase": "Leave Frequency 2 untouched · confirm {current_lufs} LUFS balance in Control Room",
            "free": "Youlean Loudness Meter 2 (Free): confirm {current_lufs} LUFS & Crest {crest_db}dB intact",
        },
    },
    "KS2_CHORUS_AUTOMATION": {
        "target_element": "Optional 1% Chorus Space & Width Automation",
        "why_and_effect": "Instead of static EQ, subtle chorus-only spatial automation elevates your 15s short-form hook without altering tone.",
        "plugin_and_knob": "Optional Tip: automate Reverb Send +0.8dB (Pre-delay {predelay_ms}ms) & Width +5% on Chorus",
        "daw_plugins": {
            "logic": "ChromaVerb (Pre-delay {predelay_ms}ms): automate Chorus Send +0.8dB · Spread 1.05 (optional)",
            "ableton": "Hybrid Reverb ({predelay_ms}ms): automate Chorus Wet +1.5% · Utility Width 105% (optional)",
            "fl": "Fruity Reeverb 2 ({predelay_ms}ms): automate Chorus Send +0.8dB · Width +5% (optional)",
            "cubase": "REVerence ({predelay_ms}ms): automate Chorus Send +0.8dB · StereoEnhancer 105% (optional)",
            "free": "Valhalla Supermassive (Free): Pre-delay {predelay_ms}ms, Chorus-only Mix +1.5% (optional)",
        },
    },
    "KS3_EXPORT_GUARD": {
        "target_element": "Streaming Release Export Check (-1.0 dBTP · 24-bit WAV)",
        "why_and_effect": "Locking your true-peak ceiling before distribution prevents AAC/Opus transcoding distortion on streaming platforms.",
        "plugin_and_knob": "True-Peak Limiter: Out Ceiling -1.0 dBTP · 4x Oversampling ON · 24-bit / 48kHz WAV",
        "daw_plugins": {
            "logic": "Adaptive Limiter: Out Ceiling -1.0 dBTP · True Peak ON · 24-bit/48kHz WAV bounce",
            "ableton": "Limiter: Ceiling -1.0 dBTP · Triangular Dither · 24-bit/48kHz WAV export",
            "fl": "Maximus / Limiter: Ceiling -1.0 dBTP · 32-point Sinc · 24-bit WAV export",
            "cubase": "Maximizer: Output -1.0 dBTP · Oversampling ON · 24-bit/48kHz WAV export",
            "free": "LoudMax (Free): Output -1.0 dB, ISP ON + Youlean check ≤ -1.0 dBTP before release",
        },
    },
}


def _safe_float(val: Any, default: float) -> float:
    try:
        num = float(val)
        if num != num or num in (float("inf"), float("-inf")):
            return default
        return num
    except Exception:
        return default


def _safe_int(val: Any, default: int) -> int:
    try:
        return int(round(_safe_float(val, float(default))))
    except Exception:
        return default


def _extract_anchor_vars(
    metering: dict[str, Any],
    context_info: dict[str, Any],
) -> dict[str, Any]:
    sm = metering or {}
    ls = sm.get("loudness_standard") or {}
    tp_info = sm.get("true_peak") or {}
    sp_info = sm.get("stereo_phase") or {}
    mx_info = sm.get("mix_separation_proxy") or {}
    bands_ms = sm.get("spectral_bands_ms") or {}
    spec = context_info.get("spectral_profile") or {}

    tempo = max(60.0, _safe_float(context_info.get("bpm"), 120.0))
    genre_lower = str(context_info.get("detected_genre") or "pop").strip().lower()
    if genre_lower in ("auto", "unknown", ""):
        genre_lower = "pop"
    target_lufs = float(GENRE_LUFS_TARGETS.get(genre_lower, -8.5))
    current_lufs = round(_safe_float(ls.get("integrated_lufs"), -9.5), 1)
    gain_needed = round(max(0.5, target_lufs - current_lufs), 1)

    tp_val = round(_safe_float(tp_info.get("true_peak_dbtp"), -1.0), 2)
    tp_db = f"{tp_val:+.2f}"

    sub_pct = round(_safe_float(spec.get("sub_pct"), 18.0), 1)
    low_mud_pct = round(_safe_float(spec.get("low_mud_pct"), 28.0), 1)
    low_sum = round(sub_pct + low_mud_pct, 1)
    presence_pct = round(_safe_float(spec.get("presence_pct"), 20.0), 1)
    air_pct = round(_safe_float(spec.get("air_pct"), 8.0), 1)

    mud_hz = _safe_int(bands_ms.get("mud_peak_hz") or spec.get("mud_peak_hz"), 235)
    boxy_hz = _safe_int(spec.get("boxy_peak_hz"), 460)
    harsh_hz = _safe_int(spec.get("harsh_peak_hz"), 3350)
    sib_hz = _safe_int(bands_ms.get("sibilance_peak_hz") or spec.get("sibilance_peak_hz"), 6800)
    kick_hz = _safe_int(spec.get("kick_fund_hz"), 62)

    crest_db = round(_safe_float(spec.get("crest_factor_db"), 9.5), 1)
    stereo_w = _safe_int(spec.get("stereo_width_pct"), 32)
    low_120_side = round(_safe_float(sp_info.get("low_120hz_side_pct"), 10.0), 1)
    low_120_corr = f"{_safe_float(sp_info.get('low_120hz_phase_corr'), 0.85):.2f}"
    phase_corr = f"{_safe_float(sp_info.get('phase_correlation'), 0.75):.2f}"
    v_mud_db = f"{_safe_float(mx_info.get('vocal_to_mud_db'), 0.0):+.1f}"
    punch_db = round(_safe_float(mx_info.get("transient_punch_db"), 12.0), 1)

    sc_release_ms = int(round((60000.0 / tempo) / 4.0))
    predelay_ms = int(round((60000.0 / tempo) / 8.0))
    dotted_8th_ms = int(round((60000.0 / tempo) * 0.75))

    return {
        "genre_lower": genre_lower,
        "genre_upper": genre_lower.upper(),
        "tempo": int(round(tempo)),
        "current_lufs": current_lufs,
        "target_lufs": target_lufs,
        "gain_needed": gain_needed,
        "tp_val": tp_val,
        "tp_db": tp_db,
        "sub_pct": sub_pct,
        "low_mud_pct": low_mud_pct,
        "low_sum": low_sum,
        "presence_pct": presence_pct,
        "air_pct": air_pct,
        "mud_hz": mud_hz,
        "peak_freq": mud_hz,
        "boxy_hz": boxy_hz,
        "harsh_hz": harsh_hz,
        "sib_hz": sib_hz,
        "kick_hz": kick_hz,
        "crest_db": crest_db,
        "stereo_w": stereo_w,
        "stereo_width": stereo_w,
        "low_120_side": low_120_side,
        "low_120_corr": low_120_corr,
        "phase_corr": phase_corr,
        "v_mud_db": v_mud_db,
        "punch_db": punch_db,
        "sc_release_ms": sc_release_ms,
        "predelay_ms": predelay_ms,
        "dotted_8th_ms": dotted_8th_ms,
    }


def _build_fallback_rx(
    slot_id: str,
    vars_dict: dict[str, Any],
    canonical_fact: str,
    lang: str,
    doctor_item: dict[str, Any] | None = None,
) -> dict[str, Any]:
    fmt = _SafeFormatDict(vars_dict)
    spec = _MODULE_SPECS.get(slot_id, _MODULE_SPECS["KS1_TONAL_PRESERVE"])
    kb_defects = DOCTOR_KB.get("defect_modules") or {}
    kb_mod = kb_defects.get(slot_id) or {}

    default_ear_check_en = (
        "Loudness-match Before/After and toggle Mono—when only the bottleneck clears up without thinning the groove, you are done."
    )
    default_ear_check_ko = (
        "처리 전/후 볼륨을 동일하게 맞춘 A/B 비교와 모노(Mono) 체크에서 문제 대역만 깔끔히 정리되고 그루브가 살아있으면 완료입니다."
    )

    if lang == "en":
        tmpl = _SLOT_FALLBACK_EN.get(slot_id) or _SLOT_FALLBACK_EN["KS1_TONAL_PRESERVE"]
        return {
            "target_element": str(tmpl["target_element"]).format_map(fmt),
            "measured_fact": canonical_fact,
            "audio_cue": "",
            "why_and_effect": str(tmpl["why_and_effect"]).format_map(fmt),
            "plugin_and_knob": str(tmpl["plugin_and_knob"]).format_map(fmt),
            "ear_check": default_ear_check_en,
            "daw_plugins": {
                k: str(v).format_map(fmt)
                for k, v in (tmpl.get("daw_plugins") or {}).items()
            },
        }

    # Korean fallback: prefer KS templates for Keep & Shine slots, DOCTOR_KB for M01..M18
    if slot_id in _SLOT_FALLBACK_KO:
        tmpl = _SLOT_FALLBACK_KO[slot_id]
        return {
            "target_element": str(tmpl["target_element"]).format_map(fmt),
            "measured_fact": canonical_fact,
            "audio_cue": "",
            "why_and_effect": str(tmpl["why_and_effect"]).format_map(fmt),
            "plugin_and_knob": str(tmpl["plugin_and_knob"]).format_map(fmt),
            "ear_check": default_ear_check_ko,
            "daw_plugins": {
                k: str(v).format_map(fmt)
                for k, v in (tmpl.get("daw_plugins") or {}).items()
            },
        }

    title = str(kb_mod.get("title") or spec["title_ko"]).format_map(fmt)
    root_cause = str(kb_mod.get("root_cause") or "").format_map(fmt)
    impact = str(kb_mod.get("listening_impact") or "").format_map(fmt)
    why_parts = [p for p in (root_cause, impact) if p]
    why_text = " ".join(why_parts) if why_parts else str(spec["direction_ko"]).format_map(fmt)
    raw_presets = kb_mod.get("daw_presets") or {}
    daw_plugins = {
        k: str(raw_presets.get(k) or str(spec["direction_ko"])).format_map(fmt)
        for k in ("logic", "ableton", "fl", "cubase", "free")
    }
    pro_rx = (doctor_item or {}).get("pro_prescription") if isinstance(doctor_item, dict) else None
    step1 = str(pro_rx.get("step1") or "").strip() if isinstance(pro_rx, dict) else ""
    plugin_knob = step1 or daw_plugins.get("logic") or str(spec["direction_ko"]).format_map(fmt)

    return {
        "target_element": title,
        "measured_fact": canonical_fact,
        "audio_cue": "",
        "why_and_effect": why_text,
        "plugin_and_knob": plugin_knob,
        "ear_check": default_ear_check_ko,
        "daw_plugins": daw_plugins,
    }


def _synthesize_sound_doctor_fallback(
    metering: dict[str, Any],
    context_info: dict[str, Any],
    vars_dict: dict[str, Any],
    final_score: float | None,
) -> list[dict[str, Any]]:
    spec = context_info.get("spectral_profile") or {}
    is_inst = bool(context_info.get("is_instrumental", False))
    is_lossy = bool(context_info.get("source_is_lossy") or metering.get("source_is_lossy", False))
    genre_lower = vars_dict["genre_lower"]
    target_lufs = vars_dict["target_lufs"]
    tempo = float(vars_dict["tempo"])
    current_lufs = vars_dict["current_lufs"]

    tonal_corridor = metering.get("tonal_corridor")
    if not isinstance(tonal_corridor, dict) and isinstance(metering.get("tonal_balance_pink"), dict):
        tonal_corridor = evaluate_tonal_corridor(
            metering.get("tonal_balance_pink"),
            genre_lower,
            is_lossy=is_lossy,
        )

    struct = metering.get("structure_analysis") or {}
    sections = struct.get("sections") if isinstance(struct, dict) else None
    timeline = sections if isinstance(sections, list) and len(sections) >= 4 else []

    features = {
        "danceability": _safe_float(spec.get("danceability"), 0.70),
        "energy": _safe_float(spec.get("energy"), 0.72),
        "loudness": current_lufs,
        "tempo": tempo,
        "speechiness": 0.02 if is_inst else 0.08,
        "acousticness": _safe_float(spec.get("acousticness"), 0.15),
        "valence": 0.50,
        "key_name": str(context_info.get("key_name") or "C Major"),
        "spectral_profile": spec,
    }
    chart_target = {
        "loudness": target_lufs,
        "bpm": int(round(tempo)),
        "energy": 0.72,
        "danceability": 0.70,
    }
    eff_score = float(final_score) if final_score is not None else 65.0
    return generate_sound_doctor(
        features=features,
        timeline=timeline,
        genre=genre_lower,
        chart_target=chart_target,
        clap_diag=None,
        top_ref=None,
        final_score=eff_score,
        studio_metering=metering,
        is_instrumental=is_inst,
        is_lossy=is_lossy,
    )


def build_deep_coach_anchor(
    metering: dict[str, Any],
    context_info: dict[str, Any],
    sound_doctor_items: list[dict[str, Any]] | None = None,
    final_score: float | None = None,
    lang: str = "ko",
) -> dict[str, Any]:
    """Build a 3-slot Sound Doctor anchor & determine fix/polish/keep_and_shine mode."""
    lang_norm = "en" if str(lang).lower().startswith("en") else "ko"
    vars_dict = _extract_anchor_vars(metering or {}, context_info or {})
    fmt = _SafeFormatDict(vars_dict)

    valid_items: list[dict[str, Any]] = []
    if isinstance(sound_doctor_items, list):
        for it in sound_doctor_items:
            if isinstance(it, dict) and str(it.get("module_id") or "").strip():
                valid_items.append(it)

    doctor_source = "client_passed"
    if not valid_items:
        doctor_source = "server_recomputed"
        valid_items = _synthesize_sound_doctor_fallback(
            metering=metering or {},
            context_info=context_info or {},
            vars_dict=vars_dict,
            final_score=final_score,
        )

    non_good = [
        it
        for it in valid_items
        if it.get("status") != "good" and it.get("module_id") != "M15_CHART_READY_STRENGTH"
    ]

    if len(non_good) == 0:
        coaching_mode = "keep_and_shine"
    elif (final_score is not None and float(final_score) >= 76.0) or all(
        it.get("status") == "tip" for it in non_good
    ):
        coaching_mode = "polish"
    else:
        coaching_mode = "fix"

    def _make_slot(
        slot_id: str,
        slot_index: int,
        slot_role: str,
        doctor_item: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        spec = _MODULE_SPECS.get(slot_id, _MODULE_SPECS["KS1_TONAL_PRESERVE"])
        hz_key = spec.get("primary_hz_key")
        primary_hz = vars_dict.get(hz_key) if hz_key else None
        fact_tmpl = spec["fact_en"] if lang_norm == "en" else spec["fact_ko"]
        canonical_fact = str(fact_tmpl).format_map(fmt)
        title = str(spec["title_en"] if lang_norm == "en" else spec["title_ko"]).format_map(fmt)
        direction = str(spec["direction_en"] if lang_norm == "en" else spec["direction_ko"]).format_map(fmt)
        fallback_rx = _build_fallback_rx(
            slot_id=slot_id,
            vars_dict=vars_dict,
            canonical_fact=canonical_fact,
            lang=lang_norm,
            doctor_item=doctor_item,
        )
        return {
            "slot_index": slot_index,
            "slot_id": slot_id,
            "slot_role": slot_role,
            "polarity": spec["polarity"],
            "primary_hz": primary_hz,
            "title": title,
            "measured_fact": canonical_fact,
            "reference_direction": direction,
            "fallback_rx": fallback_rx,
        }

    anchor_slots: list[dict[str, Any]] = []
    if coaching_mode == "keep_and_shine":
        for idx, ks_id in enumerate(_KEEP_AND_SHINE_SLOT_IDS):
            slot = _make_slot(ks_id, idx, "preserve_and_export")
            if bool(context_info.get("is_instrumental")) and ks_id == "KS2_CHORUS_AUTOMATION":
                if lang_norm == "en":
                    slot["reference_direction"] += " (Instrumental: keep lead synth & center pocket dynamic, no vocal instructions.)"
                else:
                    slot["reference_direction"] += " (인스트루멘탈 트랙: 보컬 언급 없이 리드 악기·공간감 위주로 안내하세요.)"
            anchor_slots.append(slot)
    else:
        for idx, item in enumerate(non_good[:3]):
            mod_id = str(item.get("module_id") or "")
            if mod_id not in _MODULE_SPECS:
                continue
            role = (
                "gentle_polish"
                if (coaching_mode == "polish" or item.get("status") == "tip")
                else "defect_fix"
            )
            anchor_slots.append(_make_slot(mod_id, len(anchor_slots), role, doctor_item=item))

        used_ids = {s["slot_id"] for s in anchor_slots}
        for ks_id in _KEEP_AND_SHINE_SLOT_IDS:
            if len(anchor_slots) >= 3:
                break
            if ks_id == "KS3_EXPORT_GUARD" and "M16_TRUE_PEAK_CLIP" in used_ids:
                continue
            if ks_id == "KS1_TONAL_PRESERVE" and any(
                s["polarity"] in ("CUT", "POCKET_OR_BOOST", "BOOST_AIR") for s in anchor_slots
            ):
                # Avoid telling the user to avoid all EQ cuts when slot 1 explicitly asks for one;
                # use KS2/KS3 first if available.
                continue
            anchor_slots.append(_make_slot(ks_id, len(anchor_slots), "preserve_and_export"))

        for ks_id in _KEEP_AND_SHINE_SLOT_IDS:
            if len(anchor_slots) >= 3:
                break
            if ks_id in {s["slot_id"] for s in anchor_slots}:
                continue
            if ks_id == "KS3_EXPORT_GUARD" and "M16_TRUE_PEAK_CLIP" in used_ids:
                continue
            anchor_slots.append(_make_slot(ks_id, len(anchor_slots), "preserve_and_export"))

    return {
        "coaching_mode": coaching_mode,
        "doctor_source": doctor_source,
        "final_score": round(float(final_score), 1) if final_score is not None else None,
        "vars": vars_dict,
        "anchor_slots": anchor_slots[:3],
    }


def _snap_explicit_current_metrics(
    text: str,
    current_lufs: float,
    tp_val: float,
) -> tuple[str, int]:
    """
    Snap ONLY explicit 'current loudness / current true peak' statements so target
    loudness references (e.g. '-14 LUFS normalization' or 'target -8.5 LUFS') are untouched.
    """
    if not text:
        return text, 0
    snapped = 0

    def _lufs_repl(m: re.Match[str]) -> str:
        nonlocal snapped
        prefix, num_str, suffix = m.group(1), m.group(2), m.group(3)
        quoted = _safe_float(num_str, current_lufs)
        if abs(quoted - current_lufs) > 0.4:
            snapped += 1
            return f"{prefix}{current_lufs:.1f}{suffix}"
        return m.group(0)

    def _tp_repl(m: re.Match[str]) -> str:
        nonlocal snapped
        prefix, num_str, suffix = m.group(1), m.group(2), m.group(3)
        quoted = _safe_float(num_str, tp_val)
        if abs(quoted - tp_val) > 0.2:
            snapped += 1
            return f"{prefix}{tp_val:+.2f}{suffix}"
        return m.group(0)

    lufs_patterns = (
        r"(현재\s*(?:통합|평균)?\s*음압(?:은|이|도|:)?\s*)(-?\d+(?:\.\d+)?)(\s*LUFS)",
        r"(current\s+(?:integrated\s+)?loudness\s*(?:is|of|:)?\s*)(-?\d+(?:\.\d+)?)(\s*LUFS)",
    )
    tp_patterns = (
        r"(현재\s*(?:최대|트루)?\s*피크(?:가|는|도|:)?\s*)([+-]?\d+(?:\.\d+)?)(\s*dBTP)",
        r"(current\s+true\s+peak\s*(?:is|of|:)?\s*)([+-]?\d+(?:\.\d+)?)(\s*dBTP)",
    )
    out = text
    for pat in lufs_patterns:
        out = re.sub(pat, _lufs_repl, out, flags=re.IGNORECASE)
    for pat in tp_patterns:
        out = re.sub(pat, _tp_repl, out, flags=re.IGNORECASE)
    return out, snapped


def _is_measured_fact_consistent(
    fact_text: str,
    slot: dict[str, Any],
    vars_dict: dict[str, Any],
) -> bool:
    s = str(fact_text or "").strip()
    if not s or not re.search(r"\d", s):
        return False

    current_lufs = float(vars_dict["current_lufs"])
    target_lufs = float(vars_dict["target_lufs"])
    tp_val = float(vars_dict["tp_val"])

    for m in re.finditer(r"(-?\d+(?:\.\d+)?)\s*LUFS\b", s, flags=re.IGNORECASE):
        val = _safe_float(m.group(1), current_lufs)
        if abs(val - current_lufs) > 0.4 and abs(val - target_lufs) > 0.4:
            return False

    for m in re.finditer(r"([+-]?\d+(?:\.\d+)?)\s*dBTP\b", s, flags=re.IGNORECASE):
        val = _safe_float(m.group(1), tp_val)
        if abs(val - tp_val) > 0.2 and abs(val - (-1.0)) > 0.2:
            return False

    primary_hz = slot.get("primary_hz")
    if primary_hz:
        hz_vals: list[float] = []
        for m in re.finditer(r"(\d+(?:\.\d+)?)\s*(kHz|Hz)\b", s, flags=re.IGNORECASE):
            num = _safe_float(m.group(1), 0.0)
            if m.group(2).lower() == "khz":
                num *= 1000.0
            hz_vals.append(num)
        if hz_vals:
            target_hz = float(primary_hz)
            if not any(abs(v - target_hz) / max(1.0, target_hz) <= 0.20 for v in hz_vals):
                return False

    return True


_NON_EQ_DB_CONTEXT_RE = re.compile(
    r"(?:Threshold|스레숄드|GR|감쇄량|Gain\s*Reduction|Ratio|Ceiling|실링|"
    r"Output|Input\s*Gain|Post\s*Gain|Pre-?Gain|입력\s*게인|출력\s*게인|"
    r"Drive|Soft\s*Clip(?:per)?|Clip(?:per)?|클리퍼|Make-?up|메이크업|Range|Dry/Wet|Send|샌드|"
    r"dB/oct|dBTP|dBFS|Crest|크레스트|LU)\s*[:=]?\s*$",
    re.IGNORECASE,
)

_EQ_PREFIX_CONTEXT_RE = re.compile(
    r"(?:Hz|kHz|EQ|Bell|Shelf|벨|쉘프|Cut|Boost|컷|부스트|감쇄|낮추|올리|Dip|디핑)",
    re.IGNORECASE,
)


def _clamp_unsafe_eq_knobs(
    text: str,
    max_abs_db: float = 3.5,
    clamp_to_db: float = 3.0,
) -> tuple[str, int]:
    """Clamp excessive EQ dB moves while preserving limiter gain, thresholds, slopes, and dBTP."""
    if not text:
        return text, 0
    clamped = 0

    def _repl(m: re.Match[str]) -> str:
        nonlocal clamped
        full = m.group(0)
        sign = m.group(1)
        mag = _safe_float(m.group(2), 0.0)
        unit_tail = m.group(3)
        start = m.start()
        end = m.end()

        # Skip dBTP, dBFS, dB/oct
        after = text[end : end + 6]
        if re.match(r"^(?:TP|FS|/oct)", after, flags=re.IGNORECASE):
            return full

        before = text[max(0, start - 36) : start]
        if _NON_EQ_DB_CONTEXT_RE.search(before):
            return full
        if not _EQ_PREFIX_CONTEXT_RE.search(before):
            return full

        if mag > max_abs_db:
            clamped += 1
            return f"{sign}{clamp_to_db:.1f}{unit_tail}"
        return full

    # Match signed dB values like -6.5dB, +5.0 dB
    new_text = re.sub(r"([+-])(\d+(?:\.\d+)?)(\s*dB)\b", _repl, text, flags=re.IGNORECASE)
    return new_text, clamped


def _detect_slot_contradiction(
    rx: dict[str, Any],
    slot: dict[str, Any],
    is_instrumental: bool,
) -> str | None:
    polarity = slot.get("polarity", "")
    title = str(rx.get("target_element") or "")
    knob = str(rx.get("plugin_and_knob") or "")
    why = str(rx.get("why_and_effect") or "")
    combined = f"{title} {knob}"

    if is_instrumental:
        has_future_vocal = bool(
            re.search(
                r"(보컬\s*(?:추가|을\s*얹|녹음|탑라인\s*추가)|추후\s*보컬|adding\s+vocal|future\s+vocal|if\s+vocals\s+are\s+added)",
                f"{combined} {why}",
                flags=re.IGNORECASE,
            )
        )
        if not has_future_vocal and re.search(
            r"(보컬\s*트랙|보컬의\s*치찰음|리드\s*보컬|lead\s*vocal\s*track|vocal\s*sibilance)",
            combined,
            flags=re.IGNORECASE,
        ):
            return "instrumental_vocal_hallucination"

    if polarity == "CUT":
        has_cut = bool(
            re.search(
                r"(?:-\d+(?:\.\d+)?\s*dB|낮추|깎|줄이|감쇄|억제|컷|디에서|디에싱|HPF|하이패스|"
                r"cut|reduce|attenuate|lower|dip|de-?ess|high-?pass|tame|trim)",
                combined,
                flags=re.IGNORECASE,
            )
        )
        has_boost_only = bool(
            re.search(
                r"(?:\+\d+(?:\.\d+)?\s*dB|부스트|올리|높이|키우|boost|raise|increase)",
                combined,
                flags=re.IGNORECASE,
            )
        )
        if not has_cut and has_boost_only:
            return "cut_polarity_inverted"

    elif polarity == "BOOST_AIR":
        has_air_boost = bool(
            re.search(
                r"(?:\+\d+(?:\.\d+)?|부스트|올리|높이|열어|추가|익사이터|Fresh\s*Air|"
                r"boost|raise|shelf|exciter|lift|open|shimmer|air)",
                combined,
                flags=re.IGNORECASE,
            )
        )
        has_high_cut = bool(
            re.search(
                r"(?:8|9|10|11|12|14|16)\s*kHz[^.]{0,24}-\d+(?:\.\d+)?\s*dB",
                combined,
                flags=re.IGNORECASE,
            )
        )
        if has_high_cut and not has_air_boost:
            return "air_boost_inverted"

    elif polarity == "BOOST_LOUDNESS":
        has_gain_up = bool(
            re.search(
                r"(?:\+\d+(?:\.\d+)?\s*dB|올리|높이|확보|부스트|복원|끌어올|"
                r"boost|raise|increase|push|gain\s*\+)",
                combined,
                flags=re.IGNORECASE,
            )
        )
        has_gain_down = bool(
            re.search(
                r"(?:입력|출력|리미터)?\s*(?:게인|gain).{0,16}-\d+(?:\.\d+)?\s*dB.{0,12}(?:낮추|하향|줄이|lower|reduce)",
                combined,
                flags=re.IGNORECASE,
            )
        )
        if has_gain_down and not has_gain_up:
            return "loudness_boost_inverted"

    elif polarity == "REDUCE_COMPRESSION":
        if re.search(
            r"(?:입력\s*게인|input\s*(?:drive|gain))\s*(?:을|를)?\s*\+\d+(?:\.\d+)?\s*dB",
            combined,
            flags=re.IGNORECASE,
        ):
            return "overcomp_drive_increased"

    elif polarity == "CEILING_GUARD":
        if re.search(r"(?:Ceiling|실링)\s*[=:]?\s*\+\d+(?:\.\d+)?\s*dB", combined, flags=re.IGNORECASE):
            return "positive_ceiling_error"

    elif polarity == "NO_DESTRUCTIVE_EQ":
        # Must NOT instruct static >=2dB EQ cuts/boosts at specific frequencies
        if re.search(
            r"(?:\d+\s*(?:Hz|kHz)[^.\n]{0,28}[+-][2-9](?:\.\d+)?\s*dB)|"
            r"(?:[+-][2-9](?:\.\d+)?\s*dB[^.\n]{0,20}(?:컷|깎|감쇄|부스트|cut|boost))",
            combined,
            flags=re.IGNORECASE,
        ):
            if not re.search(r"(?:금지|하지\s*마|생략|바이패스|유지|보존|avoid|bypass|preserve|untouched)", combined, flags=re.IGNORECASE):
                return "destructive_eq_on_chart_ready"

    return None


def verify_and_repair_coaching(
    coaching_obj: dict[str, Any],
    anchor: dict[str, Any],
    metering: dict[str, Any],
    context_info: dict[str, Any],
    lang: str = "ko",
    text_repair_fn: Callable[[list[dict[str, Any]], list[int], dict[str, Any]], list[dict[str, Any]] | None] | None = None,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """
    Run 3-stage verification on normalized coaching JSON:
    1. <1ms metric snap & EQ safety clamp
    2. Optional text-only 1-shot micro-patch for polarity contradictions
    3. 0ms DOCTOR_KB fallback for any unresolved slot
    """
    out = copy.deepcopy(coaching_obj)
    vars_dict = anchor["vars"]
    slots = anchor["anchor_slots"]
    coaching_mode = anchor["coaching_mode"]
    is_instrumental = bool(context_info.get("is_instrumental", False))

    current_lufs = float(vars_dict["current_lufs"])
    tp_val = float(vars_dict["tp_val"])

    snapped_metrics = 0
    snapped_facts = 0
    clamped_knobs = 0
    tag_repaired = 0
    text_patch_attempted = False
    text_patch_applied = False
    kb_fallback_slots: list[int] = []

    def _run_stage1_on_rx_list(rx_list: list[dict[str, Any]]) -> None:
        nonlocal snapped_metrics, snapped_facts, clamped_knobs
        for idx, rx in enumerate(rx_list[:3]):
            if idx >= len(slots):
                break
            slot = slots[idx]
            for narrative_key in ("why_and_effect", "audio_cue", "ear_check"):
                if rx.get(narrative_key):
                    rx[narrative_key], c = _snap_explicit_current_metrics(
                        str(rx[narrative_key]), current_lufs, tp_val
                    )
                    snapped_metrics += c

            if not _is_measured_fact_consistent(str(rx.get("measured_fact") or ""), slot, vars_dict):
                rx["measured_fact"] = slot["measured_fact"]
                snapped_facts += 1

            max_db = 2.0 if slot.get("slot_role") == "gentle_polish" else 3.5
            clamp_to = 1.8 if slot.get("slot_role") == "gentle_polish" else 3.0
            rx["plugin_and_knob"], c_knob = _clamp_unsafe_eq_knobs(
                str(rx.get("plugin_and_knob") or ""), max_abs_db=max_db, clamp_to_db=clamp_to
            )
            clamped_knobs += c_knob

            daws = rx.get("daw_plugins")
            if isinstance(daws, dict):
                for dk, dv in list(daws.items()):
                    if isinstance(dv, str) and dv:
                        daws[dk], c_d = _clamp_unsafe_eq_knobs(
                            dv, max_abs_db=max_db, clamp_to_db=clamp_to
                        )
                        clamped_knobs += c_d

    # Stage 1 on narrative fields
    out["headline"], c_h = _snap_explicit_current_metrics(str(out.get("headline") or ""), current_lufs, tp_val)
    snapped_metrics += c_h
    pd_obj = out.get("producer_directing")
    if isinstance(pd_obj, dict):
        for pk in ("observation", "studio_move"):
            if isinstance(pd_obj.get(pk), str) and pd_obj.get(pk):
                pd_obj[pk], c_p = _snap_explicit_current_metrics(pd_obj[pk], current_lufs, tp_val)
                snapped_metrics += c_p
    ea = out.get("ear_audit")
    if isinstance(ea, dict):
        for ek in ("vocal_tone_and_diction", "arrangement_and_groove", "hook_memorability"):
            if isinstance(ea.get(ek), str):
                ea[ek], c_e = _snap_explicit_current_metrics(ea[ek], current_lufs, tp_val)
                snapped_metrics += c_e
    ra = out.get("release_action")
    if isinstance(ra, dict) and isinstance(ra.get("mastering_target"), str):
        ra["mastering_target"], c_r = _snap_explicit_current_metrics(
            ra["mastering_target"], current_lufs, tp_val
        )
        snapped_metrics += c_r

    note_max_db = 2.0 if coaching_mode == "polish" else 3.5
    note_clamp_to = 1.8 if coaching_mode == "polish" else 3.0
    for note in out.get("timecode_notes") or []:
        if not isinstance(note, dict):
            continue
        for nk in ("measured_fact", "comment", "action_fix", "ear_check"):
            if isinstance(note.get(nk), str) and note.get(nk):
                note[nk], c_n = _snap_explicit_current_metrics(note[nk], current_lufs, tp_val)
                snapped_metrics += c_n
        if isinstance(note.get("action_fix"), str) and note.get("action_fix"):
            note["action_fix"], c_nk = _clamp_unsafe_eq_knobs(
                note["action_fix"], max_abs_db=note_max_db, clamp_to_db=note_clamp_to
            )
            clamped_knobs += c_nk
        if coaching_mode == "keep_and_shine":
            if note.get("tag") == "MIX_BOTTLENECK":
                note["tag"] = "ARRANGEMENT_TIP"
                tag_repaired += 1
            af_text = str(note.get("action_fix") or "")
            if af_text and re.search(
                r"(?:\d+\s*(?:Hz|kHz)[^.\n]{0,28}[+-][2-9](?:\.\d+)?\s*dB)|"
                r"(?:[+-][2-9](?:\.\d+)?\s*dB[^.\n]{0,20}(?:컷|깎|감쇄|부스트|cut|boost))",
                af_text,
                flags=re.IGNORECASE,
            ):
                if not re.search(
                    r"(?:금지|하지\s*마|생략|바이패스|유지|보존|avoid|bypass|preserve|untouched)",
                    af_text,
                    flags=re.IGNORECASE,
                ):
                    note["action_fix"], c_ks = _clamp_unsafe_eq_knobs(
                        af_text, max_abs_db=1.0, clamp_to_db=0.8
                    )
                    clamped_knobs += c_ks

    rx_list: list[dict[str, Any]] = list(out.get("daw_prescriptions") or [])
    _run_stage1_on_rx_list(rx_list)

    # Stage 2: Detect polarity/mode contradictions
    contradiction_reasons: dict[int, str] = {}
    for idx, rx in enumerate(rx_list[:3]):
        if idx >= len(slots):
            break
        reason = _detect_slot_contradiction(rx, slots[idx], is_instrumental=is_instrumental)
        if reason:
            contradiction_reasons[idx] = reason

    bad_indices = sorted(contradiction_reasons.keys())
    if bad_indices and text_repair_fn is not None:
        text_patch_attempted = True
        try:
            patched = text_repair_fn(rx_list, bad_indices, anchor)
            if isinstance(patched, list) and len(patched) >= len(rx_list):
                for idx in bad_indices:
                    if idx < len(patched) and isinstance(patched[idx], dict):
                        candidate = patched[idx]
                        # Ensure required string keys exist before accepting
                        if all(
                            isinstance(candidate.get(k), str) and candidate.get(k).strip()
                            for k in ("target_element", "measured_fact", "plugin_and_knob")
                        ):
                            merged = dict(candidate)
                            if contradiction_reasons.get(idx) != "instrumental_vocal_hallucination":
                                orig = rx_list[idx]
                                for keep_key in ("audio_cue", "ear_check"):
                                    if not str(merged.get(keep_key) or "").strip() and str(orig.get(keep_key) or "").strip():
                                        merged[keep_key] = orig[keep_key]
                            rx_list[idx] = merged
                _run_stage1_on_rx_list(rx_list)
                text_patch_applied = True
        except Exception:
            text_patch_applied = False

    # Stage 3: Deterministic DOCTOR_KB fallback for any remaining contradictions
    for idx in bad_indices:
        if idx >= len(slots) or idx >= len(rx_list):
            continue
        still_bad = _detect_slot_contradiction(rx_list[idx], slots[idx], is_instrumental=is_instrumental)
        if still_bad:
            rx_list[idx] = copy.deepcopy(slots[idx]["fallback_rx"])
            kb_fallback_slots.append(idx)

    out["daw_prescriptions"] = rx_list
    out["coaching_mode"] = coaching_mode
    out["anchored_modules"] = [s["slot_id"] for s in slots]

    meta = {
        "coaching_mode": coaching_mode,
        "doctor_source": anchor.get("doctor_source"),
        "anchored_modules": out["anchored_modules"],
        "snapped_metrics": snapped_metrics,
        "snapped_facts": snapped_facts,
        "clamped_knobs": clamped_knobs,
        "tag_repaired": tag_repaired,
        "contradictions_detected": contradiction_reasons,
        "text_patch_attempted": text_patch_attempted,
        "text_patch_applied": text_patch_applied,
        "kb_fallback_slots": kb_fallback_slots,
    }
    return out, meta


__all__ = [
    "_MODULE_SPECS",
    "build_deep_coach_anchor",
    "verify_and_repair_coaching",
]
