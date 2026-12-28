"""Warm, musician-friendly curated answers for '끼리 매니저 (Kkiri Manager)'.

Provides zero-LLM, high-craft explanations for the 14 most common topics so users
receive thoughtful "what it does & when to use it" guidance instead of dry spec tables.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.support_bot.kb_loader import KBSection, get_policy_section_link
from app.support_bot.state import DeepLink


@dataclass(frozen=True)
class CuratedCard:
    card_id: str
    doc_ids: tuple[str, ...]
    trigger_re: re.Pattern[str]
    answer_ko: str
    answer_en: str
    links: tuple[str, ...]
    show_legal_notice: bool = False


CURATED_CARDS: tuple[CuratedCard, ...] = (
    CuratedCard(
        card_id="mix_1track_vs_2track",
        doc_ids=("KB-03-04",),
        trigger_re=re.compile(
            r"(1\s*트랙|2\s*트랙|1\s*트랙\s*빠른\s*보정|2\s*트랙\s*ai\s*믹스|"
            r"보컬.*비트.*믹스|1-?track|2-?track)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "두 기능은 **지금 손에 들고 있는 파일이 무엇인지**에 따라 딱 갈려요!\n\n"
            "- **1트랙 빠른 보정 (합본 1파일 다듬기)**\n"
            "  이미 믹싱을 끝냈거나 한 파일로 뽑아둔 **합본 음원(1파일)**을 깔끔하게 '보정'하는 기능이에요. 먼저 `1곡 분석`으로 먹먹함·치찰음·밸런스를 진단한 뒤, 그 결과에 맞춰 3단계(원곡 보존 · 표준 · 적극 보정)로 다듬어 드려요. 이미 밸런스가 잘 잡힌 완성곡은 억지로 건드리지 않고 자동으로 넘겨서 원곡 톤을 지켜 줍니다! *(30초 A/B 비교 일 6회 무료 · 24-bit WAV 저장 2조개)*\n"
            "- **2트랙 AI 믹스 (드라이 보컬 + 비트 직접 믹싱)**\n"
            "  녹음한 **드라이 보컬**과 **비트(WAV/MR)**를 따로 넣어주시면 진짜 믹싱을 해드리는 기능이에요! 곡 분석 없이 바로 올릴 수 있고, 박자 싱크 추천 → 보컬 노이즈·컴프·치찰음·리버브 정리 → 보컬이 나올 때 비트 중역대를 살짝 비워 주는 덕킹까지 한 번에 처리해요. 브라우저 로컬에서 바로 돌아가서 **무제한 무료**고, 끝나면 AI 마스터링으로 바로 이어집니다! *(4분 30초 초과 곡은 16-bit WAV로 안전하게 저장)*\n\n"
            "💡 **끼리 매니저 한 줄 추천:** 합본 1파일만 있으면 **1트랙 보정**, 드라이 보컬+비트가 따로 있으면 **2트랙 AI 믹스**로 시작해 보세요!"
        ),
        answer_en=(
            "It comes down to **which files you have right now**!\n\n"
            "- **1-Track Polish (single mixed file)**\n"
            "  Think of this as gentle polish for an **already-bounced mixdown**. It reads your `1-Track Analysis` results first, then refines mud, sibilance, and balance across 3 modes (Polish · Balanced · Rescue). If your mix is already well-balanced, it automatically skips extra processing to protect your original tone! *(30s A/B 6/day free · 24-bit WAV 2 shells)*\n"
            "- **2-Track AI Mix (dry vocal + beat)**\n"
            "  Drop in your separate **dry vocal** and **beat (WAV/MR)** and we mix them together! No prior analysis needed — it handles timing sync suggestions, vocal cleanup (noise, compression, de-essing, reverb/slapback), and dynamic ducking that carves space in the beat when vocals enter. Runs 100% locally in your browser so it’s **unlimited free**, and hands off straight to AI Mastering! *(16-bit WAV fallback over 4m30s)*\n\n"
            "💡 **Kkiri Manager tip:** Have one stereo file? Go **1-Track Polish**. Have vocal + beat stems? Go **2-Track AI Mix**!"
        ),
        links=("/studio?tab=mixing", "/studio?tab=master"),
    ),
    CuratedCard(
        card_id="single_analysis",
        doc_ids=("KB-03-01",),
        trigger_re=re.compile(
            r"(1\s*곡\s*분석|곡\s*분석|종합\s*점수|점수\s*기준|다이아몬드\s*원석|재업로드)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "**1곡 분석**은 인지도나 마케팅 거품을 빼고, **곡의 작곡·편곡 매력**과 **현재 사운드 완성도**를 나눠서 진단해 드리는 기능이에요.\n\n"
            "- **듀얼 분석:** 곡 자체의 구성·에너지 경쟁력과, 음압·밸런스·보컬 선명도 같은 믹싱 상태를 함께 확인해요.\n"
            "- **다이아몬드 원석 배지:** 작곡·편곡 잠재력은 좋은데 믹싱만 조금 아쉬운 곡에 떠요. 사운드만 다듬어도 크게 좋아질 수 있다는 신호예요!\n"
            "- **믹스 수정 후 재업로드:** 처방대로 보정하고 다시 올리시면 음향 점수와 종합 점수가 실제로 반영돼요. *(로딩 바가 95%에서 잠깐 멈춘 것처럼 보여도 마지막 채점을 정리하는 중이니 안심하세요!)*\n"
            "- **이용량:** 비로그인 1회 체험 · 로그인 **10회/일 무료** (MP3/WAV/M4A/FLAC, 최대 6분 · 80MB)\n\n"
            "💡 **끼리 매니저 한 줄 추천:** 가장 정확한 계측을 원하시면 **무손실 WAV** 파일로 올려 보시는 걸 추천해요!"
        ),
        answer_en=(
            "**1-Track Analysis** evaluates your track without hype or follower count — splitting **songwriting/arrangement potential** from **current studio sound quality**.\n\n"
            "- **Diamond in the Rough badge:** appears when composition is strong but the mix still has room to shine.\n"
            "- **Re-upload after tweaking:** fixing balance, low-end, or loudness updates your real score.\n"
            "- **Allowance:** 1 guest trial · **10/day free** signed in (MP3/WAV/M4A/FLAC, up to 6 min · 80 MB).\n\n"
            "💡 **Kkiri Manager tip:** Upload a **lossless WAV** whenever possible for the sharpest measurement!"
        ),
        links=("/studio",),
    ),
    CuratedCard(
        card_id="sound_doctor_deep_coach",
        doc_ids=("KB-03-02", "KB-03-03"),
        trigger_re=re.compile(
            r"(sound\s*doctor|사운드\s*닥터|deep\s*coach|딥\s*코치|정밀\s*코칭|처방전|keep\s*&?\s*shine)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "**Sound Doctor**와 **Deep Coach**는 분석 결과에서 '그래서 뭘 고쳐야 하지?'를 딱 짚어 드리는 콤비예요!\n\n"
            "- **Sound Doctor (자동 진단 처방):** 곡이 보컬 곡인지 반주 곡인지 자동으로 구분해서 먹먹함, 보컬 묻힘, 치찰음, 클리핑, 모노 위상까지 대표 히트곡 기준으로 비교해 드려요.\n"
            "- **Deep Coach (전곡 정밀 청취 코칭):** 도입부부터 아웃트로까지 곡 전체(최대 4분)를 직접 청취해 **구간별 타임코드 노트(실측 배지 · 즉시 처방 · 귀로 확인 기준 통합)**, **프로듀서 청음 디렉팅**, **3축 정밀 청음(보컬·편곡·훅)**, **출고·15초 숏폼 전략**까지 한눈에 안내해요.\n"
            "  - 곡 상태에 따라 `Fix`(결함 교정) · `Polish`(미세 튜닝) · `Keep & Shine`(완성곡은 억지 EQ 컷 금지 · 출고 가이드) 3모드로 알아서 바뀝니다!\n"
            "- **이용량:** Deep Coach는 로그인 시 **매일 1회 무료** · 추가 **3조개** (일 최대 3회)\n\n"
            "💡 **끼리 매니저 한 줄 추천:** 완성곡에 'EQ를 깎지 말라'고 뜨면 고장이 아니라 **잘 만들었다는 신호**예요!"
        ),
        answer_en=(
            "**Sound Doctor** and **Deep Coach** turn raw numbers into practical mix steps!\n\n"
            "- **Sound Doctor:** auto-detects vocal vs instrumental tracks and flags mud, vocal masking, sibilance, clipping, and mono phase.\n"
            "- **Deep Coach:** full-track ear coaching from intro to outro (up to 4 min) — each timeline card combines a measured badge, DAW-agnostic studio fix, and ear-check cue, plus producer directing, 3-axis audit, and 15s short-form tips (`Fix` / `Polish` / `Keep & Shine`).\n"
            "- **Allowance:** **1 free/day** signed in · extra **3 shells** (max 3/day).\n\n"
            "💡 **Kkiri Manager tip:** If Deep Coach switches to `Keep & Shine`, it’s a compliment — your mix is already close to release-ready!"
        ),
        links=("/studio",),
    ),
    CuratedCard(
        card_id="ai_mastering",
        doc_ids=("KB-03-05",),
        trigger_re=re.compile(r"(ai\s*마스터링|마스터링|kkiri\s*master|lufs|dbtp|음압)", re.IGNORECASE),
        answer_ko=(
            "**AI 마스터링 (KKIRI MASTER)**은 믹스가 끝난 곡의 최종 음압과 질감, 피크 안전성까지 발매 직전 수준으로 마감해 드리는 단계예요.\n\n"
            "- **질감 & 강도 선택:** `밸런스 · 펀치 · 선명` 3가지 톤과 3단계 음압 강도를 직접 들어 보며 고를 수 있어요.\n"
            "- **안전한 출력 규격:** Standard 기준 **`-10.0 LUFS`** (다이나믹이 넓은 곡은 `-10.5 LUFS`), 안전 실링 **`-1.0 dBTP`** 로 **24-bit 48kHz 무손실 WAV**를 바로 뽑아 드려요.\n"
            "- **이용량:** 30초 Before/After **A/B 비교는 무제한 무료!** 전체 WAV 저장은 기본 **1회/일 무료** (미션 보너스로 최대 **3회/일 무료**) · 소진 후 추가 **2조개**\n\n"
            "💡 **끼리 매니저 한 줄 추천:** 1곡 분석 미션과 커뮤니티 글·댓글 미션만 챙기면 하루에 마스터링 **무료 3번**까지 쓸 수 있어요!"
        ),
        answer_en=(
            "**AI Mastering (KKIRI MASTER)** finishes your mix with commercial loudness, balance, and true-peak safety.\n\n"
            "- **Options:** 3 tones (`Balanced · Punch · Bright`) × 3 loudness levels.\n"
            "- **Output:** **24-bit 48kHz WAV**, Standard target **`-10.0 LUFS`** (`-10.5 LUFS` for wide dynamics), **`-1.0 dBTP`** ceiling.\n"
            "- **Allowance:** 30s A/B preview **unlimited free** · full export **1/day base** (up to **3/day** with missions) · extra **2 shells**."
        ),
        links=("/studio?tab=master",),
    ),
    CuratedCard(
        card_id="cover_editor_vs_artwork",
        doc_ids=("KB-04-01", "KB-04-02"),
        trigger_re=re.compile(
            r"(커버\s*에디터|ai\s*아트워크|ai\s*커버|앨범\s*커버|커버\s*만들|커버\s*차이|cover\s*editor|ai\s*artwork)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "앨범 커버는 상황에 따라 두 가지 도구를 이어서 쓰시면 가장 예쁘게 나와요!\n\n"
            "- **커버 에디터 (내 사진 꾸미기 · 로그인 무제한 무료)**\n"
            "  브라우저 로컬에서 100% 처리되어 서버에 사진이 안 올라가요. 룩북 6종, 색보정, 프레임 6종, LP/CD 질감, 글로우, 손글씨 펜, 스티커, 다중 텍스트를 올려 **`3000×3000`** 커버와 **`9:16` 스토리**로 바로 저장할 수 있어요.\n"
            "- **AI 아트워크 (곡 분위기 맞춤 그림 생성 · 5조개 · 일 최대 1회)**\n"
            "  `1곡 분석` 완료 기록이 1곡 이상 있으면 열려요! 곡 분위기에 어울리는 색감과 자동 디렉팅(5종 화풍 직접 선택 가능)으로 1장을 생성한 뒤, **`커버 에디터에서 꾸미기 →`** 버튼으로 다운로드 없이 바로 타이포·프레임을 얹을 수 있어요.\n\n"
            "💡 **끼리 매니저 한 줄 추천:** AI 아트워크로 그림을 뽑은 뒤 커버 에디터로 넘겨서 **곡 제목과 아티스트명**을 깔끔하게 얹어 보세요!"
        ),
        answer_en=(
            "You can use both cover tools separately or back-to-back!\n\n"
            "- **Cover Editor (Unlimited free · signed in):** 100% local browser editing with lookbooks, frames, textures, stickers, pen tools, and typography for **`3000×3000`** covers and **`9:16`** stories.\n"
            "- **AI Artwork (5 shells · max 1/day):** requires at least one completed `1-Track Analysis`. Generates bespoke art from your track mood, then opens directly in the Cover Editor.\n\n"
            "💡 **Kkiri Manager tip:** Generate art in AI Artwork, then jump straight to Cover Editor to add clean title typography!"
        ),
        links=("/creative?tab=photo-cover", "/creative?tab=cover"),
    ),
    CuratedCard(
        card_id="title_selector",
        doc_ids=("KB-04-03",),
        trigger_re=re.compile(r"(타이틀\s*선정|타이틀곡|후보곡|트랙\s*순서|title\s*picker)", re.IGNORECASE),
        answer_ko=(
            "**타이틀 선정**은 EP·정규 발매 전에 여러 후보곡 중 어떤 곡을 타이틀로 내세울지 고민될 때 딱 맞는 기능이에요!\n\n"
            "- **비교 규모 & 조개 비용:** 2~5곡(싱글/EP) **`3조개`** · 6~10곡(정규) **`5조개`**\n"
            "- **제공 결과:** 대중성·편곡 경쟁력 중심으로 1위 타이틀을 뽑고, **블라인드 15초 A/B 청음**, 공유용 **9:16 결과 카드**, 에너지 흐름이 담긴 **추천 트랙순서**까지 정리해 드려요.\n\n"
            "💡 **끼리 매니저 한 줄 추천:** 내 귀가 익숙해져서 객관성이 떨어질 때, 블라인드 15초 청음을 꼭 해보세요!"
        ),
        answer_en=(
            "**Title Picker** compares **2–10 tracks** to pick your strongest lead single and suggested album sequence.\n\n"
            "- **Cost:** 2–5 tracks **3 shells** · 6–10 tracks **5 shells**\n"
            "- **Extras:** blind 15s A/B listening, shareable 9:16 card, and recommended track order."
        ),
        links=("/creative?tab=title",),
    ),
    CuratedCard(
        card_id="lyrics_rhyme",
        doc_ids=("KB-04-04",),
        trigger_re=re.compile(r"(작사|라임\s*체커|라임\s*분석|운율|rhyme|lyrics?)", re.IGNORECASE),
        answer_ko=(
            "**작사 · 라임**은 가사를 붙여넣으면 한국어·영어의 **실제 발음**을 기준으로 **16마디 모음 운율 맵**을 실시간으로 그려 주는 무료 도구예요!\n\n"
            "- 연음·비음화 같은 한국어 발음 변화와 영어 강세 발음을 함께 반영해 진짜 귀에 들리는 라임을 찾아 드려요.\n"
            "- 어미만 반복되는 뻔한 단어를 거르고 자연스러운 라임 단어를 추천해 줍니다.\n"
            "- 비로그인·로그인 모두 **무제한 무료**고, 로그인 상태로 하루 1회 실행하면 **오늘의 미션(조개 +1개)** 도 완료돼요!"
        ),
        answer_en=(
            "**Lyrics & Rhyme** maps vowel rhymes across 16 bars using real Korean and English pronunciation — **unlimited and free** for everyone, plus it completes a daily mission (+1 shell) when signed in!"
        ),
        links=("/creative?tab=rhyme",),
    ),
    CuratedCard(
        card_id="release_and_wav_fix",
        doc_ids=("KB-04-05", "KB-04-06"),
        trigger_re=re.compile(
            r"(릴리즈|발매|유통|ddex|xlsx|docx|실물\s*양식|유통사\s*양식|44\.1\s*khz|wav\s*변환|리샘플링)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "**릴리즈 · 발매**는 마스터 음원·커버·가사·메모를 한 번에 넣어 **검수 → 유통 서류 작성 → DDEX ERN 4.3 ZIP · 납품 폴더**까지 4단계로 끝내는 로컬 작업실이에요.\n\n"
            "- **서식 업로드 방식:** 저작권·보안 보호를 위해 특정 유통사 실물 양식은 내장하지 않아요. 직접 보유한 유통사 `.xlsx`/`.docx` 양식을 올리시면 **원본 서식·수식·병합 셀을 그대로 보존**해 채워 드려요. *(서식 1개 최대 10MB · 일괄 출력 최대 12서식)*\n"
            "- **로컬 WAV 변환 (`16/24-bit` · `44.1/48kHz`):** 제출 규격을 맞추는 용도이며 원본 음질을 복원하진 않아요. **`44.1kHz` 미만** 파일은 이미 손실된 고음역대를 복원할 수 없으니 DAW 원본 재추출 및 **변환 후 1회 청음**을 꼭 권장해요!\n\n"
            "💡 **끼리 매니저 한 줄 추천:** 서류를 내기 전에 꼭 변환된 음원을 처음부터 끝까지 한 번 들어 보고 제출해 주세요!"
        ),
        answer_en=(
            "**Release** turns your masters, cover, lyrics, and memo into checked distributor sheets, **DDEX ERN 4.3 ZIP**, and delivery folders in 4 local steps.\n\n"
            "- **Bring your own sheet:** for copyright/security reasons we don’t ship third-party distributor presets. Upload your own `.xlsx`/`.docx` (max 10 MB each · up to 12 batch) and we preserve original formatting.\n"
            "- **Local WAV fixer:** choose `16/24-bit` and `44.1/48kHz`. Note that browser conversion fits specs but doesn’t restore lost audio quality — especially below `44.1kHz`."
        ),
        links=("/release",),
    ),
    CuratedCard(
        card_id="studio_room",
        doc_ids=("KB-05-01",),
        trigger_re=re.compile(r"(내\s*작업실|작업실\s*테마|작업실\s*소품|트로피|공개\s*갤러리|오픈\s*이벤트|간판\s*링크)", re.IGNORECASE),
        answer_ko=(
            "**내 작업실**은 나만의 뮤지션 공간을 꾸미고 영구 저장해서 다른 분들과 구경·하트를 주고받는 공간이에요! 음원·사진 원본은 저장되지 않고 배치 정보만 안전하게 저장돼요.\n\n"
            "- **`방·무드`:** 작업실 테마 **7종**(기본 무료 3종 · 유료 4종 각 **4조개**), 무드 조명 **4종**, 우드 간판 이름(최대 24자) & 유튜브/사운드클라우드 간판 링크\n"
            "- **`소품`:** 총 **32종**(무료 16종 · 유료 16종: 소형 **1조개** / 중·대형 **2조개**), 방 안 최대 **24개** 배치 · 벽면 액자 최대 **3개** · `Q/E` 1° 회전 · 올려놓기 지원\n"
            "- **`트로피`:** 활동 누적·연속 출석으로 얻는 **무료 영구 보상 4종**\n"
            "- **미리 체험 & 오픈 이벤트:** 안 산 소품도 먼저 놓아보고 저장할 때 한꺼번에 결제할 수 있어요. 작업실을 **처음 공개**로 저장하면 **AI 아트워크 1회 무료 이용권**도 받을 수 있어요! *(운영 사정에 따라 종료 가능)*"
        ),
        answer_en=(
            "**My Studio** lets you decorate and share your personal music room with **3 tabs: Room/Mood · Props · Trophies**.\n\n"
            "- **7 room themes** (3 free · 4 paid at **4 shells** each), **32 props** (16 free · 16 shop at **1–2 shells**), **4 free trophies**.\n"
            "- Up to **24 placed items**, **3 wall frames**, YouTube/SoundCloud signboard links, and a one-time **free AI Artwork voucher** on your first public save!"
        ),
        links=("/community",),
    ),
    CuratedCard(
        card_id="community_board_lounge",
        doc_ids=("KB-05-02", "KB-05-03"),
        trigger_re=re.compile(r"(게시판|커뮤니티\s*규칙|신고|블라인드|차단|라운지|3분\s*퀴즈|6초\s*퀴즈|차트\s*퀴즈|실시간\s*차트|퀴즈|영감\s*뽑기|투표)", re.IGNORECASE),
        answer_ko=(
            "**커뮤니티 게시판**과 **퀴즈 탭**은 안전하고 가볍게 음악을 나누고 귀를 푸는 공간이에요!\n\n"
            "- **게시판 (`피드백 · AI · 협업`):** 원본 WAV 업로드 대신 YouTube/SoundCloud 같은 외부 링크만 올려요. 주민번호·휴대폰 번호는 자동 차단되고, **신고 3건**이 쌓이면 즉시 자동 블라인드 처리돼요. 글/댓글 수정 시 `(수정됨)` 배지가 자동으로 붙어요.\n"
            "- **퀴즈 (`3분 퀴즈 · 실시간 차트 6초 퀴즈`):** 매일 KST 00:00에 열리는 **3분 퀴즈**(**2문항 이상 정답**) 또는 **실시간 차트 6초 퀴즈**(**3곡 이상 정답**) 중 하나만 달성해도 오늘의 미션 조개 +1개가 지급돼요!"
        ),
        answer_en=(
            "Our **Community Board** (`Feedback · AI · Collab`) accepts external streaming links only, blocks phone/ID patterns, and auto-blinds after **3 reports**. In the **Quiz** tab, pass either the daily **3-min Quiz** (2/3 correct) or **Live Chart 6s Quiz** (3+ correct) to earn +1 shell!"
        ),
        links=("/community?tab=board", "/community?tab=quiz"),
    ),
    CuratedCard(
        card_id="privacy_zero_retention",
        doc_ids=("KB-01-03", "KB-01-04", "KB-01-05"),
        trigger_re=re.compile(
            r"(음원.*저장|서버.*저장|유출|ai\s*학습|학습.*쓰|zero-?retention|zero-?upload|새로고침|f5)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "**안심하세요! 소중한 미발매 음원은 절대 보관하거나 AI 학습에 쓰지 않아요.**\n\n"
            "- **분석 · 마스터링 · 1트랙 보정 · Deep Coach:** 처리가 끝나자마자 서버 임시 저장소에서 **즉시 영구 삭제(Zero-Retention)** 돼요.\n"
            "- **2트랙 AI 믹스 · 커버 에디터 · 릴리즈 검수:** **100% 브라우저 로컬(Zero-Upload)** 에서 돌아가서 파일이 서버에 올라가지조차 않아요.\n"
            "- **새로고침 보호:** 서버에 장기 보관을 안 하다 보니 작업 중 실수로 `F5`나 탭 닫기를 누르면 전용 확인 창으로 작업물을 지켜 드려요!\n\n"
            "💡 **끼리 매니저 한 줄 추천:** 외부 위탁 처리 내역과 자세한 보관·파기 기준은 아래 개인정보처리방침 원문에서 한눈에 보실 수 있어요."
        ),
        answer_en=(
            "**Your unreleased music is never kept or used for AI training.**\n\n"
            "- **Analysis, Mastering, 1-Track Polish & Deep Coach:** deleted immediately after processing (Zero-Retention).\n"
            "- **2-Track Mix, Cover Editor & Release QA:** processed 100% locally in your browser (Zero-Upload).\n"
            "- **Refresh Guard:** confirmation dialogs protect active sessions from accidental reloads."
        ),
        links=("/privacy.html",),
        show_legal_notice=True,
    ),
    CuratedCard(
        card_id="economy_passes_missions",
        doc_ids=("KB-02-01", "KB-02-02", "KB-02-03", "KB-02-04", "KB-02-05"),
        trigger_re=re.compile(
            r"(조개\s*어떻게|조개\s*모으|미션\s*6종|오늘의\s*미션|조개\s*사용처|조개\s*가격|일일\s*패스|무료\s*패스|fifo|30일\s*소멸|20개)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "KKIRI는 **유료 결제 없이 100% 무료**로 운영돼요! 매일 `00:00(KST)` 리셋되는 무료 패스와 미션 조개로 모든 기능을 즐길 수 있어요.\n\n"
            "- **오늘의 미션 6종 (각 +1조개):** ① 출석 체크(3일 **+2** · 7일 **+4**) ② 1곡 분석(**마스터링 무료 +1**) ③ 라임 체커 ④ 커뮤니티 글·댓글(**마스터링 무료 +1**) ⑤ 릴리즈 검수 ⑥ 오늘의 퀴즈 달성(3분 퀴즈 2문항+ · 차트 6초 퀴즈 3곡+)\n"
            "- **조개 지갑 규칙:** 최대 **20개 보유** · 지급일 기준 **30일 순차 자동 소멸(FIFO)** · 현금 환불/양도 불가\n"
            "- **주요 사용처:** 1트랙 WAV **2** · 마스터링 추가 **2** · Deep Coach 추가 **3** · 타이틀 선정 2~5곡 **3** / 6~10곡 **5** · AI 아트워크 **5**(일 1회) · 작업실 테마 **4** · 소품 **1~2**"
        ),
        answer_en=(
            "KKIRI is **100% free** with daily passes (reset at `00:00 KST`) and **Mission Shells** (cap **20**, **30-day FIFO** expiry, non-refundable).\n\n"
            "- **6 Daily Missions (+1 shell each):** Check-in (3d **+2** / 7d **+4**), 1-Track Analysis (**+1 Mastering**), Rhyme Checker, Community (**+1 Mastering**), Release check, Daily Quiz.\n"
            "- **Costs:** 1-Track WAV **2** · Extra Mastering **2** · Extra Deep Coach **3** · Title Picker **3/5** · AI Artwork **5** (1/day) · Studio theme **4** / props **1–2**."
        ),
        links=("/mypage", "/terms.html"),
        show_legal_notice=True,
    ),
    CuratedCard(
        card_id="my_work_records",
        doc_ids=("KB-05-05",),
        trigger_re=re.compile(
            r"^(?!.*(삭제|지우|지워|탈퇴)).*"
            r"((내가\s*)?분석한\s*(곡|노래|트랙|파일|음악)|분석\s*(기록|내역|목록|히스토리)|"
            r"내\s*작업\s*기록|작업\s*기록\s*(어디|보여|확인|뭐)|"
            r"what\s+songs?\s+(did\s+i|have\s+i)\s+analy[sz]e|my\s+(analysis\s+history|work\s+records?))",
            re.IGNORECASE,
        ),
        answer_ko=(
            "개인별 분석 곡 목록은 보안상 제가 직접 읽어오지 않고, **`마이페이지 → 3. 내 작업 기록`**에서 바로 확인하실 수 있어요!\n\n"
            "- **스튜디오 분석 기록:** 지금까지 분석한 곡명·장르·종합 점수·날짜를 한눈에 확인하고 다시 열어볼 수 있어요.\n"
            "- **릴리즈 보관함 & 최근 서식:** 저장해 둔 발매 프로젝트와 유통 서식 기록도 같은 탭에서 관리할 수 있어요.\n\n"
            "👇 아래 버튼을 누르시면 **`3. 내 작업 기록`**으로 바로 이동해 드릴게요!"
        ),
        answer_en=(
            "For privacy, I don't read your individual song list directly — you can view every analyzed track right inside **`My Page → 3. My Records`**!\n\n"
            "- **Studio Analysis History:** browse your analyzed track titles, genres, scores, and dates.\n"
            "- **Release Vault & Templates:** manage saved release projects and recent distributor sheets in the same tab.\n\n"
            "👇 Tap the button below to jump straight to **`3. My Records`**!"
        ),
        links=("/mypage?tab=records",),
        show_legal_notice=False,
    ),
    CuratedCard(
        card_id="account_cooldown_delete",
        doc_ids=("KB-05-04", "KB-05-05"),
        trigger_re=re.compile(r"(닉네임\s*변경|비밀번호\s*변경|쿨다운|회원\s*탈퇴|계정\s*삭제|기록\s*삭제|로그인\s*잠금)", re.IGNORECASE),
        answer_ko=(
            "계정 관리와 데이터 삭제는 마이페이지에서 언제든 직접 처리하실 수 있어요!\n\n"
            "- **닉네임 / 비밀번호 변경:** 보안과 사칭 방지를 위해 변경 후 각각 **30일 쿨다운**이 적용돼요. *(Google 로그인 계정은 Google 설정에서 비밀번호를 바꿔요)*\n"
            "- **로그인 잠금:** 로그인을 **5회 연속 실패하면 10분간 자동 잠금**되고, 시간이 지나면 자동으로 풀려요.\n"
            "- **기록 삭제 & 회원 탈퇴:** `3. 내 작업 기록`에서 스튜디오·릴리즈 기록을 개별/전체 지울 수 있고, `1. 내 계정` 하단 `[회원 탈퇴]` 실행 시 모든 데이터가 즉시 영구 파기돼 복구할 수 없어요."
        ),
        answer_en=(
            "Manage everything in My Page:\n\n"
            "- **Nickname / Password:** **30-day cooldown** after each change.\n"
            "- **Login lockout:** **5 failed attempts** trigger a **10-minute** automatic lockout.\n"
            "- **Deletion:** remove records in `3. My Records`, or permanently delete your account under `1. My Account` (cannot be undone)."
        ),
        links=("/mypage", "/delete-account.html"),
        show_legal_notice=True,
    ),
    CuratedCard(
        card_id="legal_and_support",
        doc_ids=("KB-06-01", "KB-06-02", "KB-06-03"),
        trigger_re=re.compile(r"(이용약관|운영정책|개인정보처리방침|고객센터|오픈카톡|카카오톡|문의처|버그\s*제보|436dus)", re.IGNORECASE),
        answer_ko=(
            "공식 정책 원문과 1:1 문의 창구를 바로 안내해 드릴게요!\n\n"
            "- **1:1 실시간 고객센터 (가장 빠름):** 마이페이지 **`2. 고객지원 · 가이드`** 상단의 **`1:1 오픈카톡 문의`** 버튼을 누르시면 계정·조개·최근 곡·기기 진단 정보가 자동 복사돼서 훨씬 빠르게 확인해 드릴 수 있어요.\n"
            "- **공식 이메일:** `436dus@gmail.com` (운영자 고대윤)\n"
            "- **정책 원문:** 아래 버튼에서 이용약관·개인정보처리방침·계정 삭제 안내 원문을 바로 여실 수 있어요."
        ),
        answer_en=(
            "Here are our official policies and support channels:\n\n"
            "- **1:1 KakaoTalk (fastest):** click **1:1 오픈카톡 문의** in My Page to auto-copy diagnostic info.\n"
            "- **Email:** `436dus@gmail.com` (Operator: Dae-Yoon Ko).\n"
            "- Open the full legal docs using the buttons below."
        ),
        links=("/terms.html", "/privacy.html", "/mypage"),
        show_legal_notice=True,
    ),
)


def build_card_response(card: CuratedCard, lang: str = "ko") -> tuple[str, list[str], list[DeepLink], bool]:
    answer = card.answer_en if lang == "en" else card.answer_ko
    links = [get_policy_section_link(href, lang) for href in card.links][:3]
    return answer, list(card.doc_ids), links, card.show_legal_notice


def count_direct_curated_hits(query: str) -> int:
    q = (query or "").strip()
    if not q:
        return 0
    return sum(1 for card in CURATED_CARDS if card.trigger_re.search(q))


def match_curated_card(
    query: str,
    retrieved_chunks: list[tuple[KBSection, float]],
) -> CuratedCard | None:
    """Return a curated card when the query cleanly matches a single topic."""
    q = (query or "").strip()
    if not q:
        return None

    direct_hits = [card for card in CURATED_CARDS if card.trigger_re.search(q)]
    if len(direct_hits) == 1:
        return direct_hits[0]
    if len(direct_hits) > 1:
        # Multiple distinct topics mentioned -> let LLM synthesize cleanly
        return None

    if not retrieved_chunks:
        return None
    top_doc_id, top_score = retrieved_chunks[0][0].doc_id, retrieved_chunks[0][1]
    if top_score < 0.62:
        return None
    for card in CURATED_CARDS:
        if top_doc_id in card.doc_ids:
            return card
    return None
