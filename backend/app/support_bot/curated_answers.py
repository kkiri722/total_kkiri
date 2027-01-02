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
    follow_ups_ko: tuple[str, ...] = ()
    follow_ups_en: tuple[str, ...] = ()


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
            "지금 손에 들고 있는 파일이 뭔지에 따라 딱 갈려요!\n\n"
            "- **1트랙 빠른 보정 (합본 1파일)**\n"
            "  이미 뽑아둔 합본 음원을 가볍게 다듬는 보정이에요. `1곡 분석` 결과를 보고 먹먹함·치찰음·밸런스만 3단계로 정리해 주고, 이미 잘 나온 곡은 **자동**으로 건너뛰어 원곡 톤을 지켜 줘요. *(30초 A/B 일 6회 무료 · WAV 저장 2조개)*\n"
            "- **2트랙 AI 믹스 (드라이 보컬 + 비트)**\n"
            "  녹음한 **드라이 보컬**과 **비트(WAV/MR)**를 따로 넣어 주시면 **5종 사운드 프리셋**(`보컬 선명 · 단단한 펀치 · 몽환 공간감 · 따뜻한 질감 · 드라이 밀착`)과 **7단계 48kHz 로컬 DSP**(싱크·소프트 게이트, 방 공명 노치·260Hz 머드 컷, 보컬 라이더·FET/Opto 2단 컴프, 한국어 비율 디에서, 톤 매칭·ADAA 14%, 덕킹 플레이트 리버브·75/105ms 슬랩백 딜레이, 6밴드 Trackspacer·120Hz SC 글루)로 **무제한 무료** 믹싱 후 바로 마스터링으로 이어 드려요.\n\n"
            "👉 **끼리 매니저 한 줄 추천:** 합본 1파일만 있으면 **1트랙 보정**, 드라이 보컬+비트가 따로 있으면 **2트랙 AI 믹스**로 바로 시작해 보세요."
        ),
        answer_en=(
            "It comes down to **which files you have right now**!\n\n"
            "- **1-Track Polish (single mixed file)**\n"
            "  Think of this as gentle polish for an **already-bounced mixdown**. It reads your `1-Track Analysis` results first, then refines mud, sibilance, and balance across 3 modes (Polish · Balanced · Rescue). If your mix is already well-balanced, it automatically skips extra processing to protect your original tone! *(30s A/B 6/day free · 24-bit WAV 2 shells)*\n"
            "- **2-Track AI Mix (dry vocal + beat)**\n"
            "  Drop in your separate **dry vocal** and **beat (WAV/MR)** and choose from **5 sound-character presets** (`보컬 선명 · 단단한 펀치 · 몽환 공간감 · 따뜻한 질감 · 드라이 밀착`). Runs a **7-stage 48kHz local DSP chain** (sync & soft gate, room notch & 260Hz mud cut, vocal rider & FET/Opto 2-stage comp, Korean ratio de-esser, tone match & ADAA 14% warmth, ducking plate reverb & 75/105ms slapback delay, 6-band Trackspacer & 120Hz SC glue) 100% locally in your browser — **unlimited free**, handing off straight to AI Mastering! *(16-bit WAV fallback over 4m30s)*\n\n"
            "💡 **Kkiri Manager tip:** Have one stereo file? Go **1-Track Polish**. Have vocal + beat stems? Go **2-Track AI Mix**!"
        ),
        links=("/studio?tab=mixing", "/studio?tab=master"),
        follow_ups_ko=("AI 마스터링은 어떻게 해요?", "보컬이 비트에 묻혀요"),
        follow_ups_en=("How does AI Mastering work?", "My vocal is buried in the beat"),
    ),
    CuratedCard(
        card_id="single_analysis",
        doc_ids=("KB-03-01",),
        trigger_re=re.compile(
            r"(1\s*곡\s*분석|곡\s*분석|종합\s*점수|점수\s*기준|다이아몬드\s*원석|재업로드)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "**1곡 분석**은 인지도 빼고 곡의 **작곡·편곡 매력**과 **사운드 완성도**를 나눠서 **RELEASE SCORE(발매 완성도)**로 보여주는 진단이에요.\n\n"
            "- **다이아몬드 원석 배지:** 곡 자체는 좋은데 믹싱만 조금 아쉬울 때 떠요. 사운드만 다듬어도 체감이 확 달라져요!\n"
            "- **수정 후 재업로드:** 처방대로 고쳐서 다시 올리면 바뀐 음향 점수와 RELEASE SCORE(발매 완성도)가 바로 반영돼요.\n"
            "- **이용량:** 파일 없이도 **3초 샘플 리포트 체험**(사운드 닥터·한/영 Deep Coach 포함) · 비로그인 1회 체험 · 로그인 **10회/일 무료**\n\n"
            "👉 **오늘 바로 할 일:** 가장 정확한 계측을 원하시면 **무손실 WAV**로 1곡부터 올려 보세요."
        ),
        answer_en=(
            "**1-Track Analysis** evaluates your track without hype or follower count — splitting **songwriting/arrangement potential** from **current studio sound quality**.\n\n"
            "- **Diamond in the Rough badge:** appears when composition is strong but the mix still has room to shine.\n"
            "- **Re-upload after tweaking:** fixing balance, low-end, or loudness updates your real score.\n"
            "- **Allowance:** **3-second instant sample report tryout** (incl. Sound Doctor & KR/EN Deep Coach) · 1 guest trial · **10/day free** signed in (MP3/WAV/M4A/FLAC, up to 6 min · 80 MB).\n\n"
            "💡 **Kkiri Manager tip:** Upload a **lossless WAV** whenever possible for the sharpest measurement!"
        ),
        links=("/studio",),
        follow_ups_ko=("1트랙 보정이랑 2트랙 믹스 차이", "점수가 낮게 나왔는데 망한 건가요?"),
        follow_ups_en=("1-Track vs 2-Track Mix", "My score is low — what now?"),
    ),
    CuratedCard(
        card_id="sound_doctor_deep_coach",
        doc_ids=("KB-03-02", "KB-03-03"),
        trigger_re=re.compile(
            r"(sound\s*doctor|사운드\s*닥터|deep\s*coach|딥\s*코치|정밀\s*코칭|처방전|keep\s*&?\s*shine)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "**Sound Doctor**와 **Deep Coach**는 분석 결과에서 '그래서 어디부터 고치지?'를 딱 짚어 드리는 콤비예요!\n\n"
            "- **Sound Doctor (자동 진단 처방):** 보컬 곡인지 반주 곡인지 알아서 구분해서 먹먹함, 보컬 묻힘, 치찰음, 클리핑, 모노 위상을 **장르별 최신 차트 기준**과 비교해 드려요.\n"
            "- **Deep Coach (전곡 정밀 청취 코칭):** 도입부부터 끝까지 직접 듣고 구간별 타임코드 노트, 프로듀서 디렉팅, 15초 숏폼 전략까지 정리해요. 완성곡엔 `Keep & Shine`으로 억지 수정을 막아 줘요.\n"
            "- **이용량:** Deep Coach 로그인 **매일 1회 무료** · 추가 **3조개** (일 최대 3회)\n\n"
            "👉 **오늘 바로 할 일:** 1순위 처방 딱 하나만 먼저 잡아 보세요. 다 고치려 들면 오히려 곡이 망가져요."
        ),
        answer_en=(
            "**Sound Doctor** and **Deep Coach** turn raw numbers into practical mix steps!\n\n"
            "- **Sound Doctor:** auto-detects vocal vs instrumental tracks and flags mud, vocal masking, sibilance, clipping, and mono phase.\n"
            "- **Deep Coach:** full-track ear coaching from intro to outro (up to 4 min) — each timeline card combines a measured badge, DAW-agnostic studio fix, and ear-check cue, plus producer directing, 3-axis audit, and 15s short-form tips (`Fix` / `Polish` / `Keep & Shine`).\n"
            "- **Allowance:** **1 free/day** signed in · extra **3 shells** (max 3/day).\n\n"
            "💡 **Kkiri Manager tip:** If Deep Coach switches to `Keep & Shine`, it’s a compliment — your mix is already close to release-ready!"
        ),
        links=("/studio",),
        follow_ups_ko=("1트랙 보정이랑 2트랙 믹스 차이", "AI 마스터링은 언제 해요?"),
        follow_ups_en=("1-Track vs 2-Track Mix", "When should I use Mastering?"),
    ),
    CuratedCard(
        card_id="ai_mastering",
        doc_ids=("KB-03-05",),
        trigger_re=re.compile(r"(ai\s*마스터링|마스터링|kkiri\s*master|lufs|dbtp|음압)", re.IGNORECASE),
        answer_ko=(
            "**AI 마스터링 (KKIRI MASTER)**은 믹스가 끝난 곡의 볼륨과 질감을 발매 직전 수준으로 마감하는 마지막 단계예요!\n\n"
            "- **질감 & 강도:** `밸런스 · 펀치 · 선명` 3가지 톤과 3단계 음압을 귀로 직접 비교하며 고를 수 있어요.\n"
            "- **안전한 발매 마감:** 피크가 깨지지 않게 안전한 출력 기준으로 **무손실 WAV**를 바로 뽑아 드려요.\n"
            "- **이용량:** 30초 A/B 비교는 **무제한 무료**! 전체 저장은 기본 **1회/일 무료** (미션으로 최대 **3회/일**) · 추가 **2조개**\n\n"
            "👉 **오늘 바로 할 일:** 먼저 30초 A/B 비교로 3가지 톤부터 들어 보세요. 내 곡에 맞는 질감이 바로 들려요."
        ),
        answer_en=(
            "**AI Mastering (KKIRI MASTER)** finishes your mix with commercial loudness, balance, and true-peak safety.\n\n"
            "- **Options:** 3 tones (`Balanced · Punch · Bright`) × 3 loudness levels.\n"
            "- **Output:** **24-bit 48kHz WAV**, Standard target **`-10.0 LUFS`** (`-10.5 LUFS` for wide dynamics), **`-1.0 dBTP`** ceiling.\n"
            "- **Allowance:** 30s A/B preview **unlimited free** · full export **1/day base** (up to **3/day** with missions) · extra **2 shells**."
        ),
        links=("/studio?tab=master",),
        follow_ups_ko=("커버는 어떻게 만들어요?", "유통 서류는 뭐 준비해요?"),
        follow_ups_en=("How do I make a cover?", "What do I need for release?"),
    ),
    CuratedCard(
        card_id="cover_editor_vs_artwork",
        doc_ids=("KB-04-01", "KB-04-02"),
        trigger_re=re.compile(
            r"(커버\s*에디터|ai\s*아트워크|ai\s*커버|앨범\s*커버|커버\s*만들|커버\s*차이|cover\s*editor|ai\s*artwork)",
            re.IGNORECASE,
        ),
        answer_ko=(
            "앨범 커버는 상황에 따라 두 가지 도구를 이어서 쓰시면 가장 깔끔하게 나와요!\n\n"
            "- **커버 에디터 (내 사진 꾸미기 · 로그인 후 무제한 무료)**\n"
            "  사진 한 장 올리면 발매 규격으로 맞춰줘요! 룩북, 프레임, LP/CD 질감, 스티커, 타이포까지 얹어 커버와 9:16 스토리로 바로 저장할 수 있어요. *(샘플 체험은 바로 가능 · 내 사진 편집/저장은 로그인 필요, 0조개)*\n"
            "- **AI 아트워크 (곡 분위기 그림 생성 · 5조개 · 일 최대 1회)**\n"
            "  `1곡 분석` 완료 곡이 1곡 이상 있으면 열려요. **2단계 워크벤치**(비주얼 쇼케이스 → 핵심 구도 5종 · 프롬프트 반영 강도 3단 올인원 설정)로 곡 분위기에 어울리는 그림을 뽑은 뒤 바로 **커버 에디터**로 넘겨 제목만 얹으면 끝이에요.\n\n"
            "👉 **오늘 바로 할 일:** 쓸 사진이 있으면 **커버 에디터**, 아직 없으면 **AI 아트워크**로 초안부터 잡아 보세요."
        ),
        answer_en=(
            "You can use both cover tools separately or back-to-back!\n\n"
            "- **Cover Editor (Unlimited free after sign-in):** upload one photo and we fit it to release spec with lookbooks, frames, textures, stickers, and typography (samples can be previewed before login; saving requires login, 0 shells).\n"
            "- **AI Artwork (5 shells · max 1/day):** requires at least one completed `1-Track Analysis`. Uses a streamlined **2-step workbench** (visual showcase → all-in-one setup with **5 core compositions** and **3 prompt-strength modes**), then hands off straight to Cover Editor.\n\n"
            "👉 **Next step:** Have a photo? Open Cover Editor. Starting from scratch? Draft with AI Artwork first."
        ),
        links=("/creative?tab=photo-cover", "/creative?tab=cover"),
        show_legal_notice=True,
        follow_ups_ko=("릴리즈 서류는 뭐 준비해요?", "타이틀곡을 못 정하겠어요"),
        follow_ups_en=("What do I need for release?", "Can't pick my title track"),
    ),
    CuratedCard(
        card_id="title_selector",
        doc_ids=("KB-04-03",),
        trigger_re=re.compile(r"(타이틀\s*선정|타이틀곡|후보곡|트랙\s*순서|title\s*picker)", re.IGNORECASE),
        answer_ko=(
            "**타이틀 선정**은 여러 후보곡 중 어떤 곡을 앞세울지 고민될 때 제일 빠르게 결론을 내는 도구예요!\n\n"
            "- **비용:** 2~5곡(싱글/EP) **`3조개`** · 6~10곡(정규) **`5조개`**\n"
            "- **결과:** 대중성·편곡 경쟁력 기준으로 1위 타이틀과 추천 트랙순서를 잡아 주고, 귀 피로를 빼 주는 **블라인드 15초 A/B 청음**과 공유용 카드까지 만들어 드려요.\n\n"
            "👉 **오늘 바로 할 일:** 후보곡들만 먼저 올려서 블라인드 15초 A/B부터 돌려 보세요. 내 귀로도 바로 답이 보여요."
        ),
        answer_en=(
            "**Title Picker** compares **2–10 tracks** to pick your strongest lead single and suggested album sequence.\n\n"
            "- **Cost:** 2–5 tracks **3 shells** · 6–10 tracks **5 shells**\n"
            "- **Extras:** blind 15s A/B listening, shareable 9:16 card, and recommended track order."
        ),
        links=("/creative?tab=title",),
        follow_ups_ko=("1곡 분석하고 뭐 해야 해요?", "앨범 발매 일정 잡아줘"),
        follow_ups_en=("What after 1-Track Analysis?", "Help me plan release dates"),
    ),
    CuratedCard(
        card_id="lyrics_rhyme",
        doc_ids=("KB-04-04",),
        trigger_re=re.compile(r"(작사|라임\s*체커|라임\s*분석|운율|rhyme|lyrics?)", re.IGNORECASE),
        answer_ko=(
            "**작사 · 라임**은 가사를 붙여넣으면 한국어·영어의 **실제 발음**을 기준으로 **16마디 모음 운율 맵**을 실시간으로 그려 주는 무료 도구예요!\n\n"
            "- 연음·비음화 같은 한국어 발음 변화와 영어 강세 발음을 함께 반영해 진짜 귀에 들리는 라임을 찾아 드려요.\n"
            "- 어미만 반복되는 뻔한 단어를 거르고 자연스러운 라임 단어를 추천해 줍니다.\n"
            "- 비로그인·로그인 모두 **무제한 무료**고, 로그인 상태로 **본인 가사**(기본 샘플 가사 제외)를 하루 1회 분석하면 **오늘의 미션(조개 +1개)** 도 완료돼요!"
        ),
        answer_en=(
            "**Lyrics & Rhyme** maps vowel rhymes across 16 bars using real Korean and English pronunciation — **unlimited and free** for everyone, plus it completes a daily mission (+1 shell) when signed in and running with **your own lyrics** (built-in samples excluded)!"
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
            "**릴리즈 · 발매**는 마스터 음원, 커버, **가사 파일이랑 유통사 양식만 올리면 서류 정리부터 납품 패키지까지 한 번에 끝나요**!\n\n"
            "- **유통사 양식:** 저작권 보호를 위해 직접 가지고 계신 유통사 양식을 올려 주시면, **원본 서식·수식을 그대로 지켜** 채워 드려요.\n"
            "- **음원 규격 맞추기:** 제출 규격에 맞게 WAV로 변환할 수 있지만, 원본에서 이미 손실된 음질은 복원되지 않아요. 가능하면 DAW에서 원본으로 다시 뽑고 **제출 전 WAV를 처음부터 끝까지 1회 직접 청음**해 주세요!\n\n"
            "👉 **오늘 바로 할 일:** 음원·커버·가사가 준비됐다면 검수 단계부터 돌려 보세요. 누락된 항목이 바로 잡혀요."
        ),
        answer_en=(
            "**Release** takes your master, cover, lyrics, and your own distributor sheet and wraps up paperwork plus the delivery package in one flow.\n\n"
            "- **Your own sheet:** upload your distributor template and we preserve its original formatting.\n"
            "- **WAV conversion check:** browser conversion fits specs but cannot restore lost audio quality — re-export from your DAW when possible and **listen through the final WAV once** before submitting.\n\n"
            "👉 **Next step:** If your audio, cover, and lyrics are ready, run the check step first to catch anything missing."
        ),
        links=("/release",),
        show_legal_notice=True,
        follow_ups_ko=("커버 에디터는 무료인가요?", "음원 서버에 저장되나요?"),
        follow_ups_en=("Is Cover Editor free?", "Are my tracks stored?"),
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
        trigger_re=re.compile(r"(게시판|커뮤니티\s*규칙|신고|블라인드|차단|라운지|3분\s*퀴즈|퀴즈|영감\s*뽑기|투표)", re.IGNORECASE),
        answer_ko=(
            "**커뮤니티 게시판**과 **퀴즈 탭**은 안전하고 가볍게 음악을 나누고 귀를 푸는 공간이에요!\n\n"
            "- **게시판 (`피드백 · AI · 협업`):** 원본 WAV 업로드 대신 YouTube/SoundCloud 같은 외부 링크만 올려요. 주민번호·휴대폰 번호는 자동 차단되고, **신고 3건**이 쌓이면 즉시 자동 블라인드 처리돼요. 글/댓글 수정 시 `(수정됨)` 배지가 자동으로 붙어요.\n"
            "- **퀴즈 (`오늘의 3분 퀴즈`):** 매일 KST 00:00에 열리는 **3분 퀴즈**에서 **2문항 이상 정답**을 맞히면 오늘의 미션 조개 +1개가 지급돼요!"
        ),
        answer_en=(
            "Our **Community Board** (`Feedback · AI · Collab`) accepts external streaming links only, blocks phone/ID patterns, and auto-blinds after **3 reports**. In the **Quiz** tab, pass the daily **3-min Quiz** (2/3 correct) to earn +1 shell!"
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
            "**안심하세요! 미발매 음원은 절대 보관하거나 AI 학습에 쓰지 않아요.**\n\n"
            "- **분석 · 마스터링 · 1트랙 보정 · Deep Coach:** 처리가 끝나자마자 **즉시 영구 삭제(Zero-Retention)** 돼요.\n"
            "- **2트랙 AI 믹스 · 커버 에디터 · 릴리즈 검수:** 파일이 서버로 올라가지 않고 내 기기에서만 처리돼요.\n"
            "- **새로고침 보호:** 서버에 장기 보관하지 않는 대신, 실수로 `F5`나 탭을 닫을 때 확인 창으로 작업물을 지켜 드려요.\n\n"
            "👉 자세한 위탁·파기 기준은 아래 개인정보처리방침 원문에서 바로 보실 수 있어요."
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
            "- **오늘의 미션 6종 (각 +1조개):** ① 출석 체크(3일 **+2** · 7일 **+4**) ② 1곡 분석(**마스터링 무료 +1**) ③ 오늘의 퀴즈 달성(3분 퀴즈 2문항+) ④ 라임 체커 ⑤ 릴리즈 검수 ⑥ 커뮤니티 글·댓글(**마스터링 무료 +1**)\n"
            "- **샘플 체험 제외:** 샘플 곡 · 샘플 사진 · 라임 샘플 가사 · 릴리즈 샘플 폴더 등 기본 샘플 체험은 오늘의 미션 달성에서 제외돼요. 본인 음원·가사·발매 자료로 실행해 주세요!\n"
            "- **조개 지갑 규칙:** 최대 **20개 보유** · 지급일 기준 **30일 순차 자동 소멸(FIFO)** · 현금 환불/양도 불가\n"
            "- **주요 사용처:** 1트랙 WAV **2** · 마스터링 추가 **2** · Deep Coach 추가 **3** · 타이틀 선정 2~5곡 **3** / 6~10곡 **5** · AI 아트워크 **5**(일 1회) · 작업실 테마 **4** · 소품 **1~2**"
        ),
        answer_en=(
            "KKIRI is **100% free** with daily passes (reset at `00:00 KST`) and **Mission Shells** (cap **20**, **30-day FIFO** expiry, non-refundable).\n\n"
            "- **6 Daily Missions (+1 shell each):** Check-in (3d **+2** / 7d **+4**), 1-Track Analysis (**+1 Mastering**), Daily Quiz, Rhyme Checker, Release check, Community (**+1 Mastering**).\n"
            "- **Samples excluded:** Built-in sample tryouts (sample track, sample photo, sample rhyme verses, release sample folder) do not count toward Today's Missions — please use your own materials.\n"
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
            "- **닉네임 / 비밀번호 변경:** 보안과 사칭 방지를 위해 변경 후 각각 **30일 쿨다운**이 적용돼요. *(Google 소셜 로그인 계정도 마이페이지에서 이메일 로그인용 비밀번호를 별도로 설정할 수 있으며, 동일하게 30일 쿨다운이 적용돼요)*\n"
            "- **로그인 잠금:** 로그인을 **5회 연속 실패하면 10분간 자동 잠금**되고, 시간이 지나면 자동으로 풀려요.\n"
            "- **기록 삭제 & 회원 탈퇴:** `3. 내 작업 기록`에서 스튜디오·릴리즈 기록을 개별/전체 지울 수 있고, `1. 내 계정` 하단 `[회원 탈퇴]` 실행 시 모든 데이터가 즉시 영구 파기돼 복구할 수 없어요."
        ),
        answer_en=(
            "Manage everything in My Page:\n\n"
            "- **Nickname / Password:** **30-day cooldown** after each change. *(Google sign-in accounts can also set a separate email-login password in My Page, with the same 30-day cooldown.)*\n"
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
        links=("/terms.html", "/privacy.html", "/mypage?tab=support"),
        show_legal_notice=True,
    ),
)


def build_card_response(card: CuratedCard, lang: str = "ko") -> tuple[str, list[str], list[DeepLink], bool]:
    answer = card.answer_en if lang == "en" else card.answer_ko
    links = [get_policy_section_link(href, lang) for href in card.links][:3]
    return answer, list(card.doc_ids), links, card.show_legal_notice


def get_card_follow_ups(card: CuratedCard, lang: str = "ko") -> list[str]:
    """Return optional next-step follow-up chip questions for workflow cards."""
    return list(card.follow_ups_en if lang == "en" else card.follow_ups_ko)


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
