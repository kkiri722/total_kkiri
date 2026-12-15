/**
 * =====================================================================
 * ✨ KKIRI AI 정식 출시 & 앱 소개/새소식 설정 파일
 * =====================================================================
 * - 제목, 버전, 항목, 정보란 문구를 수정하고 저장하면 내용이 바뀐 것을 자동 감지해
 *   기존 "오늘 그만보기" 기록과 무관하게 사용자에게 새 안내 팝업이 뜹니다.
 */
export const STANDALONE_CHANGELOG_STORAGE_KEY = 'kkiri_changelog_dismissed';

export const CHANGELOG_CONFIG = {
  enabled: true, // false 로 바꾸면 팝업을 아예 끕니다
  badge: 'MAJOR UPDATE · v2.0',
  title: '더 가볍고 강해졌어요! 4탭 개편 & AI 사운드 보정 오픈',
  subtitle:
    '모바일에서 꼭 쓰는 4가지 핵심 스튜디오만 남기고, 먹먹한 데모를 원클릭으로 살려주는 AI 사운드 보정 탭을 새로 열었습니다.',
  items: [
    {
      step: 'NEW',
      tag: 'AI 사운드 보정',
      color: '#38bdf8',
      title: '먹먹함·보컬 묻힘·치찰음, 이제 터치 한 번으로 바로 보정!',
      desc: '1곡 분석 직후 "처방대로 보정"만 누르면 진단값 그대로 30초 동일 음량 A/B 비교(무료)를 바로 들어볼 수 있어요.',
      details: [
        '원곡 보존 · 표준 보정 · 적극 보정 3단계 강도로 30초 Before/After A/B 비교 (로그인 일 6회 무료)',
        '이미 완성된 고음압 음원은 불필요한 왜곡을 막도록 사전 진단으로 자동 보호',
        '24-bit 무손실 WAV 저장(🐚 2개)부터 AI 마스터링 직결까지 한 흐름으로 완성',
      ],
    },
    {
      step: 'NEW',
      tag: '4탭 집중 개편',
      color: '#1ed760',
      title: '1곡 분석 › 사운드 보정 › 마스터링 › 라임, 핵심만 깔끔하게!',
      desc: '모바일 앱은 음원 진단·보정·마스터링·가사 작업에 집중할 수 있도록 4탭 구조로 슬림하게 개편했습니다.',
      details: [
        '하단 4탭 네비게이션 및 상단 3단계 흐름 바로 사운드 작업 동선을 직관적으로 연결',
        '기존 1곡 분석(일 10회 무료) · AI 마스터링(일 1회 무료) · Deep Coach(일 1회 무료) · 라임 체커(무제한 무료) 유지',
      ],
    },
    {
      step: 'HUB',
      tag: '웹 허브 · kkiriplug.com',
      color: '#c084fc',
      title: '타이틀 선정·앨범 커버·2트랙 AI 믹스는 웹 허브에서!',
      desc: '기존 타이틀 선정·앨범 커버와 보컬+비트 2트랙 AI 믹스(무료), 유통 서류 자동화는 웹 허브(kkiriplug.com)에서 같은 계정으로 이어서 쓸 수 있어요.',
      details: [
        '같은 로그인 계정으로 보유 조개·분석 히스토리 그대로 공유',
        '보컬+비트 분리 2트랙 AI 믹스 · 릴리즈 자동화까지 웹 허브에서 무료 지원',
      ],
    },
  ],
  info: {
    heading: '스튜디오 기본 정보',
    rows: [
      {
        label: '🐚 100% 무료 운영 · 미션 조개',
        text: '별도 유료 결제 없이 매일 1곡 분석 10회 · AI 마스터링 1회 · Deep Coach 1회 무료(0시 리셋), 출석·미션으로 조개 최대 20개 적립',
      },
      {
        label: '미발매 음원 보안',
        text: '업로드한 오디오는 분석·보정·마스터링 직후 서버에서 즉시 영구 삭제(Zero-Retention)되며 외부 공개·학습에 쓰이지 않습니다.',
      },
      {
        label: '지원 포맷 & 문의',
        text: '80MB 이하 MP3·WAV·M4A·FLAC 지원 · 이용 가이드·FAQ·1:1 문의는 우측 상단 [마이페이지]에서 확인',
      },
    ],
  },
};

export const CHANGELOG_CONFIG_EN = {
  enabled: true,
  badge: 'MAJOR UPDATE · v2.0',
  title: 'Lighter & Stronger: 4-Tab Studio + AI Sound Polish!',
  subtitle:
    'We streamlined the mobile studio around the 4 core tools you use most and launched the new one-click AI Sound Polish tab.',
  items: [
    {
      step: 'NEW',
      tag: 'AI Sound Polish',
      color: '#38bdf8',
      title: 'Tame Mud, Vocal Masking & Sibilance in One Tap!',
      desc: 'Right after analyzing a track, tap "Sound Polish" to audition a free 30s loudness-matched A/B fix calibrated to your diagnosis.',
      details: [
        '30s loudness-matched Before/After A/B across Preserve, Balanced, and Rescue intensities (6 free/day signed-in)',
        'Pre-check automatically protects already-mastered tracks from over-processing',
        'Export 24-bit lossless WAV (2 🐚) or send straight into AI Mastering',
      ],
    },
    {
      step: 'NEW',
      tag: '4-Tab Studio Streamline',
      color: '#1ed760',
      title: 'Track Scan › Sound Polish › Mastering › Rhyme, Clean & Focused!',
      desc: 'The standalone app is now focused exclusively on audio diagnostics, sound polish, mastering, and lyrics.',
      details: [
        'Cleaner 4-tab bottom bar and 3-step studio flow for faster mobile sessions',
        'Single Track Scan (10/day), AI Mastering (1/day), Deep Coach (1/day), and Rhyme Checker (unlimited free) stay ready',
      ],
    },
    {
      step: 'HUB',
      tag: 'Web Hub · kkiriplug.com',
      color: '#c084fc',
      title: 'Title Picker, Cover Studio & 2-Track Mix on Web Hub!',
      desc: 'Continue with Title Picker, Album Cover Studio, free 2-Track Vocal+Beat AI Mix, and Release automation on kkiriplug.com with the same account.',
      details: [
        'Your Shells and track archive sync seamlessly across the app and web hub',
        'Browser-local 2-Track AI Mix & distributor release tools run free on kkiriplug.com',
      ],
    },
  ],
  info: {
    heading: 'Studio Information',
    rows: [
      {
        label: '🐚 100% Free · Daily Pass & Shells',
        text: 'No paid billing — 10 track scans, 1 AI Mastering & 1 Deep Coach free daily (00:00 KST reset), plus up to 20 Shells via Today’s Missions',
      },
      {
        label: 'Audio Security',
        text: 'Uploaded demos are permanently deleted from servers immediately after processing (Zero-Retention) and never used for AI training.',
      },
      {
        label: 'Formats & Support',
        text: 'Supports MP3, WAV, M4A, FLAC up to 80MB · Full Studio Guide, FAQ & 1:1 Support available in top-right [My Page]',
      },
    ],
  },
};

export function computeStandaloneChangelogHash(cfg = CHANGELOG_CONFIG) {
  const str = JSON.stringify({
    badge: cfg.badge,
    title: cfg.title,
    subtitle: cfg.subtitle,
    items: cfg.items,
    info: cfg.info,
  });
  let h = 5381;
  for (let i = 0; i < str.length; i += 1) {
    h = ((h << 5) + h) ^ str.charCodeAt(i);
  }
  return (h >>> 0).toString(36);
}

export function hasUnreadStandaloneChangelog() {
  if (!CHANGELOG_CONFIG.enabled || typeof window === 'undefined') return false;
  try {
    const saved = JSON.parse(
      window.localStorage?.getItem(STANDALONE_CHANGELOG_STORAGE_KEY) || 'null',
    );
    return !saved || saved.hash !== computeStandaloneChangelogHash(CHANGELOG_CONFIG);
  } catch {
    return true;
  }
}
