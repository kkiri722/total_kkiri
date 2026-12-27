export const KKIRI_BOT_HELPER_IMG = '/assets/studio/kkiri/kkiri-helper.webp';
export const KKIRI_BOT_HELPER_FACE_IMG = '/assets/studio/kkiri/kkiri-helper-face.webp';
export const KKIRI_BOT_OOS_IMG = '/assets/studio/kkiri/kkiri-out-of-scope.webp';
export const KKIRI_BOT_OOS_FACE_IMG = '/assets/studio/kkiri/kkiri-out-of-scope-face.webp';
export const KAKAO_OPENCHAT_URL = 'https://open.kakao.com/me/kkiriai';
export const CS_EMAIL = '436dus@gmail.com';

export interface SupportDeepLink {
  label: string;
  href: string;
  external?: boolean;
}

export interface SupportQuickChip {
  id: string;
  labelKo: string;
  labelEn: string;
  questionKo: string;
  questionEn: string;
  requiresAuthForLive?: boolean;
  answerKo: string;
  answerEn: string;
  deepLinksKo: SupportDeepLink[];
  deepLinksEn: SupportDeepLink[];
  showLegalNotice?: boolean;
}

export const SUPPORT_QUICK_CHIPS: SupportQuickChip[] = [
  {
    id: 'my-pass',
    labelKo: '오늘 남은 패스·조개',
    labelEn: 'My passes & shells',
    questionKo: '오늘 남은 무료 패스랑 조개 알려줘',
    questionEn: 'Check my remaining passes & shells',
    requiresAuthForLive: true,
    answerKo:
      'KKIRI는 유료 결제 없이 매일 **KST 00:00**에 리셋되는 무료 패스로 편하게 쓰실 수 있어요!\n\n- **1곡 분석:** 비로그인 1회 체험 / 로그인 **10회/일 무료**\n- **AI 마스터링:** 기본 **1회/일** (미션 보너스 합산 최대 **3회/일 무료**) · 추가 2조개\n- **Deep Coach:** 로그인 **1회/일 무료** · 추가 3조개 (일 최대 3회)\n- **1트랙 보정 30초 A/B:** **6회/일 무료** · 24-bit WAV 저장 2조개\n- **무제한 무료:** 2트랙 AI 믹스 · 커버 에디터(로그인) · 작사·라임 · 마스터링 A/B\n\n💡 **끼리 매니저 추천:** 로그인하시면 지금 남아 있는 **실시간 패스·조개 잔액과 오늘 남은 미션**까지 한 번에 확인해 드릴게요!',
    answerEn:
      'KKIRI is 100% free with daily passes reset at **00:00 KST**!\n\n- **1-Track Analysis:** 1 guest trial / **10/day** signed in\n- **AI Mastering:** **1/day** base (up to **3/day** with mission bonuses) · extra 2 shells\n- **Deep Coach:** **1/day free** signed in · extra 3 shells (max 3/day)\n- **1-Track A/B Preview:** **6/day free** · 24-bit WAV 2 shells\n- **Unlimited Free:** 2-Track AI Mix · Cover Editor (signed in) · Lyrics & Rhyme · Mastering A/B\n\n💡 **Kkiri Manager tip:** Sign in so I can check your live balance and remaining missions!',
    deepLinksKo: [{ label: '마이 · 고객지원 이동', href: '/mypage' }],
    deepLinksEn: [{ label: 'Go to My · Support', href: '/mypage' }],
  },
  {
    id: 'privacy-audio',
    labelKo: '음원은 서버에 저장되나요?',
    labelEn: 'Are tracks stored?',
    questionKo: '음원 올리면 서버에 저장되거나 AI 학습에 쓰이나요?',
    questionEn: 'Are uploaded audio files stored or used for AI training?',
    answerKo:
      '**안심하세요! 소중한 미발매 음원은 절대 보관하거나 AI 학습에 쓰지 않아요.**\n\n- **1곡 분석 · AI 마스터링 · 1트랙 보정 · Deep Coach:** 처리가 끝나자마자 서버 임시 저장소에서 **즉시 영구 삭제(Zero-Retention)** 돼요.\n- **2트랙 AI 믹스 · 커버 에디터 · 릴리즈 검수:** **100% 브라우저 로컬(Zero-Upload)** 에서 돌아가서 파일이 서버에 올라가지조차 않아요.\n- **새로고침 보호:** 서버에 장기 보관하지 않기 때문에 작업 중 실수로 `F5`나 탭 닫기를 누르면 확인 창으로 작업물 유실을 막아 드려요.\n\n💡 **끼리 매니저 추천:** 외부 위탁 처리 내역과 자세한 기준은 아래 개인정보처리방침 원문에서 한눈에 보실 수 있어요!',
    answerEn:
      '**No — your unreleased music is never stored or used for AI training.**\n\n- **1-Track Analysis, Mastering, 1-Track Polish & Deep Coach:** deleted immediately after processing (Zero-Retention).\n- **2-Track AI Mix, Cover Editor & Release QA:** processed 100% locally in your browser (Zero-Upload).\n- **Refresh Guard:** confirmation prompts protect active work from accidental reloads.',
    deepLinksKo: [
      { label: '개인정보처리방침 원문 보기', href: '/privacy.html', external: true },
    ],
    deepLinksEn: [
      { label: 'Privacy Policy', href: '/privacy.html', external: true },
    ],
    showLegalNotice: true,
  },
  {
    id: 'missions-shells',
    labelKo: '미션 6종과 조개 사용처',
    labelEn: 'Missions & shells',
    questionKo: '오늘의 미션 6종과 조개 사용처 알려줘',
    questionEn: 'What are the 6 daily missions and shell costs?',
    answerKo:
      '매일 가볍게 활동만 해도 조개를 차곡차곡 모으실 수 있어요! *(보유 상한 **20개** · 지급일 기준 **30일 순차 자동 소멸**)*\n\n- **오늘의 미션 6종 (각 +1조개):**\n  1. 출석 체크 (3일 연속 **+2** · 7일 연속 **+4**)\n  2. 1곡 기본 분석 (**마스터링 무료 +1회**)\n  3. 라임 체커 1회\n  4. 커뮤니티 글·댓글 (**마스터링 무료 +1회**)\n  5. 릴리즈·발매 검수 1회\n  6. 오늘의 퀴즈 달성 (3분 퀴즈 2문항+ 또는 실시간 차트 6초 퀴즈 3곡+)\n- **주요 사용처:** 1트랙 WAV / 마스터링 추가 **2조개** · Deep Coach 추가 **3조개** · 타이틀 선정 2~5곡 **3조개** / 6~10곡 **5조개** · AI 아트워크 **5조개**(일 1회) · 작업실 테마 **4조개** / 소품 **1~2조개**\n\n💡 **끼리 매니저 추천:** 1곡 분석이랑 커뮤니티 댓글만 남겨도 **마스터링을 하루 3번 무료**로 쓰실 수 있어요!',
    answerEn:
      'Earn shells easily through daily activity! *(Cap **20** · **30-day FIFO** expiry)*\n\n- **6 Daily Missions (+1 shell each):** Check-in (3d **+2** · 7d **+4**), 1-Track Analysis (**+1 free Mastering**), Rhyme Checker, Community (**+1 free Mastering**), Release check, Today\'s Quiz (3-min Quiz 2/3 or Live Chart 6s Quiz 3+).\n- **Shell Costs:** 1-Track WAV / Extra Mastering **2** · Extra Deep Coach **3** · Title Picker **3/5** · AI Artwork **5** (max 1/day) · Studio theme **4** / props **1–2**.\n\n💡 **Kkiri Manager tip:** Completing Analysis + Community unlocks **3 free Masterings/day**!',
    deepLinksKo: [
      { label: '스튜디오 열기', href: '/studio' },
      { label: '내 작업실 열기', href: '/community' },
    ],
    deepLinksEn: [
      { label: 'Open Studio', href: '/studio' },
      { label: 'Open My Studio', href: '/community' },
    ],
    showLegalNotice: true,
  },
  {
    id: 'mix-diff',
    labelKo: '1트랙 vs 2트랙 믹스 차이',
    labelEn: '1-Track vs 2-Track Mix',
    questionKo: '1트랙 빠른 보정과 2트랙 AI 믹스 차이가 뭐야?',
    questionEn: 'What is the difference between 1-Track Polish and 2-Track AI Mix?',
    answerKo:
      '두 기능은 **지금 손에 들고 있는 파일이 무엇인지**에 따라 딱 갈려요!\n\n- **1트랙 빠른 보정 (합본 1파일 다듬기)**\n  이미 믹싱을 끝냈거나 한 파일로 뽑아둔 **합본 음원(1파일)**을 깔끔하게 **보정**하는 기능이에요. 먼저 `1곡 분석`으로 먹먹함·치찰음·밸런스를 진단한 뒤, 그 결과에 맞춰 3단계(원곡 보존 · 표준 · 적극 보정)로 다듬어 드려요. 이미 밸런스가 잘 잡힌 완성곡은 억지로 건드리지 않고 자동으로 넘겨서 원곡 톤을 지켜 줍니다! *(30초 A/B 비교 일 6회 무료 · 24-bit WAV 저장 2조개)*\n- **2트랙 AI 믹스 (드라이 보컬 + 비트 직접 믹싱)**\n  녹음한 **드라이 보컬**과 **비트(WAV/MR)**를 따로 넣어주시면 진짜 믹싱을 해드리는 기능이에요! 곡 분석 없이 바로 올릴 수 있고, 박자 싱크 추천 → 보컬 노이즈·컴프·치찰음·리버브 정리 → 보컬이 나올 때 비트 중역대를 살짝 비워 주는 덕킹까지 한 번에 처리해요. 브라우저 로컬에서 바로 돌아가서 **무제한 무료**고, 끝나면 AI 마스터링으로 바로 이어집니다! *(4분 30초 초과 곡은 16-bit WAV로 안전하게 저장)*\n\n💡 **끼리 매니저 한 줄 추천:** 합본 1파일만 있으면 **1트랙 보정**, 드라이 보컬+비트가 따로 있으면 **2트랙 AI 믹스**로 시작해 보세요!',
    answerEn:
      'It comes down to **which files you have right now**!\n\n- **1-Track Polish (single mixed file)**\n  Gentle polish for an **already-bounced mixdown**. It reads your `1-Track Analysis` results first, then refines mud, sibilance, and balance across 3 modes (Polish · Balanced · Rescue). If your mix is already well-balanced, it automatically skips extra processing to protect your original tone! *(30s A/B 6/day free · 24-bit WAV 2 shells)*\n- **2-Track AI Mix (dry vocal + beat)**\n  Drop in your separate **dry vocal** and **beat (WAV/MR)** and we mix them together! No prior analysis needed — timing sync suggestions, vocal cleanup (noise, compression, de-essing, reverb/slapback), and dynamic ducking that carves space in the beat when vocals enter. Runs 100% locally so it’s **unlimited free**, and hands off straight to AI Mastering! *(16-bit WAV fallback over 4m30s)*\n\n💡 **Kkiri Manager tip:** One stereo file? Go **1-Track Polish**. Vocal + beat stems? Go **2-Track AI Mix**!',
    deepLinksKo: [
      { label: 'AI 믹스+보정 열기', href: '/studio?tab=mixing' },
      { label: 'AI 마스터링 열기', href: '/studio?tab=master' },
    ],
    deepLinksEn: [
      { label: 'Open AI Mix+Polish', href: '/studio?tab=mixing' },
      { label: 'Open AI Mastering', href: '/studio?tab=master' },
    ],
  },
  {
    id: 'legal-links',
    labelKo: '이용약관 · 개인정보처리방침',
    labelEn: 'Terms & Privacy Policy',
    questionKo: '이용약관, 개인정보처리방침, 계정 삭제 안내 보여줘',
    questionEn: 'Show Terms of Service, Privacy Policy, and account deletion guide',
    answerKo:
      'KKIRI the plug 공식 정책 문서들을 바로 열어보실 수 있게 모아뒀어요!\n\n- **이용약관 · 운영정책:** 100% 무료 비영리 운영, 일일 패스·미션 조개(20개 · 30일 순차 소멸), 생성형 AI 고지, 커뮤니티 수칙\n- **개인정보처리방침:** 최소 수집, Zero-Retention 즉시 삭제, 외부 API 위탁 안내\n- **계정 및 데이터 삭제 안내:** 마이페이지 즉시 탈퇴 및 복구 불가 고지\n- **문의처:** 운영자 고대윤 · `436dus@gmail.com` · 1:1 오픈카카오톡',
    answerEn:
      'Here are our official **KKIRI the plug** policy documents:\n\n- **Terms of Service:** 100% free non-profit policy, daily passes & shells, AI transparency, community rules\n- **Privacy Policy:** minimal data collection, Zero-Retention audio deletion, external processors\n- **Account Deletion Guide:** instant permanent removal via My Page\n- **Contact:** Dae-Yoon Ko · `436dus@gmail.com` · KakaoTalk 1:1',
    deepLinksKo: [
      { label: '이용약관 원문 보기', href: '/terms.html', external: true },
      { label: '개인정보처리방침 원문 보기', href: '/privacy.html', external: true },
      { label: '계정 삭제 안내 원문 보기', href: '/delete-account.html', external: true },
    ],
    deepLinksEn: [
      { label: 'Terms of Service', href: '/terms.html', external: true },
      { label: 'Privacy Policy', href: '/privacy.html', external: true },
      { label: 'Account Deletion Guide', href: '/delete-account.html', external: true },
    ],
    showLegalNotice: true,
  },
];
