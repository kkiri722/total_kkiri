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
    id: 'release-plan',
    labelKo: '앨범 발매 뭐부터 할까요?',
    labelEn: 'Where to start releasing?',
    questionKo: '앨범 발매 준비하려는데 뭐부터 할까요?',
    questionEn: 'I want to release an album — what should I do first?',
    requiresAuthForLive: true,
    answerKo:
      '앨범 준비는 **순서만 잘 잡으면** 절반은 끝나요!\n\n- **1단계 · 타이틀 확정:** 후보곡이 여러 개면 **타이틀 선정**으로 중심 곡부터 박아 두세요.\n- **2단계 · 사운드 & 커버:** **스튜디오**에서 믹스·마스터를 마감하고, 사진 한 장 올려 **커버 에디터**로 발매 규격에 맞추면 돼요.\n- **3단계 · 유통 서류:** **릴리즈**에 가사 파일이랑 유통사 양식만 올리면 납품 준비 끝! *(제출 전 WAV 1회 청음 필수)*\n\n👉 **오늘은 타이틀곡부터 정하세요.** 그게 제일 오래 걸려요. 로그인하시면 **남은 패스·조개랑 일정까지** 같이 잡아 드릴게요!',
    answerEn:
      'Get the **order right** and releasing gets way easier!\n\n- **1. Lock the title track** in Title Picker if you have multiple demos.\n- **2. Finish audio & cover** in Studio and Cover Editor (one photo fits release spec).\n- **3. Wrap paperwork** in Release with your lyrics & distributor sheet *(listen through the final WAV once before submitting)*.\n\n👉 **Start by locking your title track today** — it takes the longest. Sign in and I will tailor the plan to your live passes & shells!',
    deepLinksKo: [
      { label: '타이틀 선정 열기', href: '/creative?tab=title' },
      { label: '스튜디오 열기', href: '/studio' },
      { label: '릴리즈 · 발매 열기', href: '/release' },
    ],
    deepLinksEn: [
      { label: 'Open Title Picker', href: '/creative?tab=title' },
      { label: 'Open Studio', href: '/studio' },
      { label: 'Open Release', href: '/release' },
    ],
  },
  {
    id: 'title-help',
    labelKo: '타이틀곡을 못 정하겠어요',
    labelEn: "Can't pick my title track",
    questionKo: '타이틀곡을 정해야 하는데 못 정하겠어요',
    questionEn: "I need to pick a title track and can't decide",
    requiresAuthForLive: true,
    answerKo:
      '내 곡을 계속 듣다 보면 귀가 익숙해져서 **타이틀 고르기가 제일 어려워요!**\n\n- **타이틀 선정:** 후보곡 2~10곡을 올리면 대중성·편곡 경쟁력 기준으로 1위 후보와 추천 트랙순서를 뽑아 드려요. *(2~5곡 3조개 · 6~10곡 5조개)*\n- **블라인드 15초 A/B 청음:** 곡 제목을 가리고 훅만 번갈아 들으면 감으로 바로 갈려요.\n\n👉 **지금 후보곡들만 먼저 올려서 블라인드 15초 A/B부터 돌려 보세요.** 로그인하시면 마감일에 맞춰 순서까지 잡아 드릴게요!',
    answerEn:
      "After hearing your own demos on repeat, picking a title track is the hardest call!\n\n- **Title Picker:** compare 2–10 tracks for your lead single and suggested sequence *(2–5 tracks 3 shells · 6–10 tracks 5 shells)*.\n- **Blind 15s A/B:** hide the titles and compare hooks side-by-side.\n\n👉 **Upload your candidates and run the blind 15s A/B first.** Sign in if you want a deadline plan!",
    deepLinksKo: [{ label: '타이틀 선정 열기', href: '/creative?tab=title' }],
    deepLinksEn: [{ label: 'Open Title Picker', href: '/creative?tab=title' }],
  },
  {
    id: 'mix-diff',
    labelKo: '1트랙 vs 2트랙 믹스 차이',
    labelEn: '1-Track vs 2-Track Mix',
    questionKo: '1트랙 빠른 보정과 2트랙 AI 믹스 차이가 뭐야?',
    questionEn: 'What is the difference between 1-Track Polish and 2-Track AI Mix?',
    answerKo:
      '지금 손에 들고 있는 파일이 뭔지에 따라 딱 갈려요!\n\n- **1트랙 빠른 보정 (합본 1파일)**\n  이미 뽑아둔 합본 음원을 가볍게 다듬는 보정이에요. `1곡 분석` 결과를 보고 먹먹함·치찰음·밸런스만 정리해 주고, 이미 잘 나온 곡은 **자동**으로 건너뛰어 원곡 톤을 지켜 줘요. *(30초 A/B 일 6회 무료 · WAV 저장 2조개)*\n- **2트랙 AI 믹스 (드라이 보컬 + 비트)**\n  녹음한 **드라이 보컬**과 **비트(WAV/MR)**를 따로 넣어 주시면 진짜 믹싱을 해드려요! 싱크 추천, 보컬 노이즈·컴프·리버브 정리, 비트 중역대 덕킹까지 **무제한 무료**로 끝나고 바로 마스터링으로 이어져요.\n\n👉 **합본 1파일만 있으면 1트랙 보정, 보컬+비트가 따로 있으면 2트랙 AI 믹스**로 바로 시작해 보세요.',
    answerEn:
      'It comes down to **which files you have right now**!\n\n- **1-Track Polish (single mixed file):** gentle polish guided by your `1-Track Analysis` — already balanced tracks are skipped automatically. *(30s A/B 6/day free · WAV 2 shells)*\n- **2-Track AI Mix (dry vocal + beat):** drop in separate dry vocal and beat WAV/MR for sync tips, vocal cleanup, reverb, and beat ducking — **unlimited free** and hands off straight to mastering!\n\n👉 **One bounced file? 1-Track Polish. Vocal + beat stems? 2-Track AI Mix.**',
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
    id: 'my-pass',
    labelKo: '오늘 남은 패스·조개',
    labelEn: 'My passes & shells',
    questionKo: '오늘 남은 무료 패스랑 조개 알려줘',
    questionEn: 'Check my remaining passes & shells',
    requiresAuthForLive: true,
    answerKo:
      'KKIRI는 유료 결제 없이 매일 **자정(KST 00:00)**에 리셋되는 무료 패스로 쓰실 수 있어요!\n\n- **1곡 분석:** 비로그인 1회 체험 / 로그인 **10회/일 무료**\n- **AI 마스터링:** 기본 **1회/일** (미션 보너스로 최대 **3회/일 무료**) · 추가 2조개\n- **Deep Coach:** 로그인 **1회/일 무료** · 추가 3조개 (일 최대 3회)\n- **1트랙 보정 A/B:** **6회/일 무료** · WAV 저장 2조개\n- **무제한 무료:** 2트랙 AI 믹스 · 커버 에디터(로그인) · 작사·라임 · 마스터링 A/B\n\n👉 로그인하시면 **지금 남은 패스·조개 잔액과 오늘 미션**을 바로 확인해 드릴게요!',
    answerEn:
      'KKIRI is 100% free with daily passes reset at **00:00 KST**!\n\n- **1-Track Analysis:** 1 guest trial / **10/day** signed in\n- **AI Mastering:** **1/day** base (up to **3/day** with missions) · extra 2 shells\n- **Deep Coach:** **1/day free** signed in · extra 3 shells (max 3/day)\n- **1-Track A/B:** **6/day free** · WAV 2 shells\n- **Unlimited Free:** 2-Track AI Mix · Cover Editor (signed in) · Lyrics & Rhyme · Mastering A/B\n\n👉 Sign in so I can check your live balance and remaining missions!',
    deepLinksKo: [{ label: '마이 · 고객지원 이동', href: '/mypage' }],
    deepLinksEn: [{ label: 'Go to My · Support', href: '/mypage' }],
  },
  {
    id: 'privacy-legal',
    labelKo: '음원 보안 · 약관 안내',
    labelEn: 'Audio privacy & legal',
    questionKo: '음원 보안이랑 이용약관, 개인정보처리방침 알려줘',
    questionEn: 'Tell me about audio privacy, Terms, and Privacy Policy',
    answerKo:
      '**안심하세요! 미발매 음원은 절대 보관하거나 AI 학습에 쓰지 않아요.**\n\n- **분석 · 마스터링 · 1트랙 보정 · Deep Coach:** 처리가 끝나자마자 **즉시 영구 삭제(Zero-Retention)** 돼요.\n- **2트랙 AI 믹스 · 커버 에디터 · 릴리즈 검수:** 파일이 서버로 올라가지 않고 내 기기에서만 처리돼요.\n- **공식 문의처:** 운영자 고대윤 · `436dus@gmail.com` · 1:1 오픈카카오톡\n\n👉 아래 버튼에서 개인정보처리방침·이용약관·계정 삭제 안내 원문을 바로 열어 보실 수 있어요.',
    answerEn:
      '**Your unreleased music is never kept or used for AI training.**\n\n- **Analysis, Mastering, 1-Track Polish & Deep Coach:** deleted immediately after processing (Zero-Retention).\n- **2-Track Mix, Cover Editor & Release QA:** stay on your device.\n- **Contact:** Dae-Yoon Ko · `436dus@gmail.com` · KakaoTalk 1:1\n\n👉 Open the full Privacy Policy, Terms, and Account Deletion Guide below.',
    deepLinksKo: [
      { label: '개인정보처리방침 원문 보기', href: '/privacy.html', external: true },
      { label: '이용약관 원문 보기', href: '/terms.html', external: true },
      { label: '계정 삭제 안내 원문 보기', href: '/delete-account.html', external: true },
    ],
    deepLinksEn: [
      { label: 'Privacy Policy', href: '/privacy.html', external: true },
      { label: 'Terms of Service', href: '/terms.html', external: true },
      { label: 'Account Deletion Guide', href: '/delete-account.html', external: true },
    ],
    showLegalNotice: true,
  },
];

export const HOME_CONCIERGE_CHIPS: SupportQuickChip[] = [
  {
    id: 'first-visit',
    labelKo: '데모 1곡 진단부터',
    labelEn: 'Check 1 demo first',
    questionKo: '처음 왔는데 내 곡 1곡 분석부터 해보면 될까요?',
    questionEn: 'I am new here — should I start with 1-Track Analysis?',
    requiresAuthForLive: false,
    answerKo:
      '네, 처음 오셨다면 **1곡 분석**부터 돌려 보시는 게 제일 빨라요!\n\n- **비로그인 1회 무료 체험** (로그인하면 **매일 10회 무료**)\n- **RELEASE SCORE(발매 완성도)** 와 **Sound Doctor** 1순위 처방으로 어디가 약한지 바로 짚어 드려요.\n- 올린 음원은 분석이 끝나자마자 **즉시 영구 삭제(Zero-Retention)** 되니 미발매 곡도 안심하세요.\n\n👉 아래 버튼을 눌러 완성본이나 데모 1곡을 바로 올려 보세요.',
    answerEn:
      'Yes! Starting with **1-Track Analysis** is the fastest way to see what needs work.\n\n- **1 free guest trial** (**10/day free** signed in)\n- Shows your **RELEASE SCORE** and #1 **Sound Doctor** fix right away.\n- Your audio is **deleted immediately (Zero-Retention)** after processing.\n\n👉 Tap below to drop in a demo track.',
    deepLinksKo: [
      { label: '스튜디오 1곡 분석 열기', href: '/studio' },
      { label: 'AI 믹스+보정 열기', href: '/studio?tab=mixing' },
    ],
    deepLinksEn: [
      { label: 'Open 1-Track Analysis', href: '/studio' },
      { label: 'Open AI Mix+Polish', href: '/studio?tab=mixing' },
    ],
  },
  {
    ...SUPPORT_QUICK_CHIPS[2], // mix-diff
    id: 'home-mix-diff',
    labelKo: '보컬+비트 섞고 싶어요',
    labelEn: 'Mix vocal + beat',
  },
  {
    ...SUPPORT_QUICK_CHIPS[0], // release-plan
    id: 'home-release-plan',
    labelKo: '앨범 발매 뭐부터 해요?',
    labelEn: 'Album release order',
  },
  {
    ...SUPPORT_QUICK_CHIPS[1], // title-help
    id: 'home-title-help',
    labelKo: '타이틀곡 못 정했어요',
    labelEn: "Can't pick title track",
  },
];

export function findQuickOrConciergeChip(chipId: string): SupportQuickChip | undefined {
  const target = (chipId || '').trim();
  if (!target) return undefined;
  return (
    HOME_CONCIERGE_CHIPS.find((c) => c.id === target) ||
    SUPPORT_QUICK_CHIPS.find((c) => c.id === target)
  );
}
