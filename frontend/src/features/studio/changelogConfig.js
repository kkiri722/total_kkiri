/**
 * =====================================================================
 * ✨ KKIRI AI 정식 출시 & 앱 소개/새소식 설정 파일
 * =====================================================================
 * - 제목, 버전, 항목, 정보란 문구를 수정하고 저장하면 내용이 바뀐 것을 자동 감지해
 *   기존 "오늘 그만보기" 기록과 무관하게 사용자에게 새 안내 팝업이 뜹니다.
 */
export const CHANGELOG_CONFIG = {
  enabled: true, // false 로 바꾸면 팝업을 아예 끕니다
  badge: 'STUDIO APP · v1.6',
  title: 'KKIRI AI 스튜디오 앱 안내',
  subtitle:
    '데모 음원 진단부터 DAW 믹싱 처방, AI 사운드 보정, AI 마스터링, 라임 체크까지 한곳에서 끝내는 모바일 사운드 스튜디오입니다.',
  items: [
    {
      step: '01',
      tag: '1곡 분석 & Deep Coach',
      color: '#1ed760',
      title: '내 곡 정밀 진단 & 1:1 DAW 믹싱 처방',
      desc: '음원을 올리면 음압·피크·보컬 선명도·15초 훅 구간을 무료로 계측하고, Deep Coach(🐚 3개)가 초(0:00) 단위 믹싱 세팅까지 짚어줍니다.',
      details: [
        '1곡 기본 분석 · 스튜디오 음향 계측 · AI 사운드 닥터 1줄 요약은 무료 이용',
        'Deep Coach(🐚 3개): 실제 구간 청음 후 Logic·Ableton·FL·Cubase·무료 플러그인 맞춤 처방',
        '분석 결과는 공유용 PNG 리포트 카드로 즉시 저장 가능',
      ],
    },
    {
      step: '02',
      tag: 'AI 사운드 보정 · 30초 무료 비교',
      color: '#38bdf8',
      title: '먹먹함·보컬 묻힘·치찰음 원클릭 사운드 보정',
      desc: '1곡 분석 결과와 연동해 30초 동일 음량 A/B 비교를 무료로 들어보고, 원할 때만 풀버전 24-bit WAV(🐚 2개)로 저장하거나 마스터링으로 넘길 수 있습니다.',
      details: [
        '원곡 보존 · 표준 보정 · 적극 보정 3단계 강도별 30초 Before/After A/B 비교 무료',
        '고음압 완성곡 · 믹싱 깔끔 본은 불필요한 왜곡을 막기 위해 사전 진단으로 자동 보호',
        '보정한 음원은 풀트랙 24-bit WAV 저장(🐚 2개) 및 AI 마스터링 직결 지원',
      ],
    },
    {
      step: '03',
      tag: 'AI 마스터링 & 라임 체커',
      color: '#c084fc',
      title: '원클릭 AI 마스터링 + 한·영 라임 체커',
      desc: '밸런스·펀치·선명 3가지 톤으로 30초 미리듣기를 무제한 비교해 MP3(🐚 3개)·WAV(🐚 5개)로 저장하고, 가사 16마디 라임 분석도 무료로 이용할 수 있습니다.',
      details: [
        'AI 마스터링: 30초 하이라이트 Before/After A/B 무료 비교 · -1.0 dBTP 클리핑 안전 리미터 적용',
        'MP3 320k (🐚 3개) · 무손실 WAV 48kHz (🐚 5개) 포맷 선택 저장',
        '한·영 라임 체커(무료): 최대 16마디 운율 하이라이트 및 ? 빈칸 단어 추천',
      ],
    },
  ],
  info: {
    heading: '스튜디오 기본 정보',
    rows: [
      {
        label: '🎁 런칭 무료 혜택',
        text: '가입 웰컴 조개 4개 + 첫 1곡 분석 시 6개 = 총 조개 10개 무료 (이후 매일 1곡 분석 시 +1개)',
      },
      {
        label: '🌐 웹 허브 연동',
        text: '보컬+비트 2트랙 AI 믹스, 타이틀곡 선정, AI 앨범 커버, 릴리즈 발매 자동화는 웹 허브(kkiriplug.com)에서 무료·통합 지원됩니다.',
      },
      {
        label: '🔒 미발매 음원 보안',
        text: '업로드한 오디오는 분석·보정·마스터링 직후 서버에서 즉시 영구 삭제(Zero-Retention)되며 외부 공개·학습에 쓰이지 않습니다.',
      },
      {
        label: '📁 지원 포맷 & 문의',
        text: '25MB 이하 MP3·WAV·M4A·FLAC 지원 · 이용 가이드·FAQ·1:1 문의는 우측 상단 [마이페이지]에서 확인',
      },
    ],
  },
};

export const CHANGELOG_CONFIG_EN = {
  enabled: true,
  badge: 'STUDIO APP · v1.6',
  title: 'Welcome to KKIRI AI Studio App',
  subtitle:
    'Your mobile sound studio — from track diagnostics & DAW mixing coach to AI sound polish, AI mastering & bilingual rhymes.',
  items: [
    {
      step: '01',
      tag: 'Track Analysis & Deep Coach',
      color: '#1ed760',
      title: 'Studio Diagnostics & 1:1 DAW Mixing Coach',
      desc: 'Measure LUFS, True Peak, vocal clarity, and 15s viral hooks for free, then unlock Deep Coach (3 🐚) for timestamped DAW knob prescriptions.',
      details: [
        'Single Track Scoring, Studio Pro Metering & 1-line AI Sound Doctor takeaways are always free',
        'Deep Coach (3 🐚): Audio audition & knob-level fixes tailored to Logic, Ableton, FL, Cubase & free plugins',
        'Export shareable PNG Report Cards directly from your analysis view',
      ],
    },
    {
      step: '02',
      tag: 'AI Sound Polish · Free 30s A/B',
      color: '#38bdf8',
      title: 'One-Click Mud, Vocal Pocket & Sibilance Polish',
      desc: 'Linked directly with your track diagnosis, compare 30s loudness-matched A/B previews for free and export full 24-bit WAV (2 🐚) or send straight to mastering.',
      details: [
        'Unlimited free 30-second Before/After A/B across Preserve, Balanced & Rescue modes',
        'Pre-check safely guards already-mastered or cleanly balanced tracks from over-processing',
        'Full-track 24-bit lossless WAV export (2 🐚) and direct handoff to AI Mastering',
      ],
    },
    {
      step: '03',
      tag: 'AI Mastering & Rhyme Checker',
      color: '#c084fc',
      title: 'One-Click AI Mastering & Bilingual Rhyme Map',
      desc: 'Compare 30s Balanced, Punch, and Bright masters for free before exporting MP3 (3 🐚) or WAV (5 🐚), and map 16-bar lyrics for free.',
      details: [
        'Unlimited free 30-second highlight Before/After A/B auditioning with -1.0 dBTP limiter safety',
        'Choose full-track 320kbps MP3 (3 🐚) or lossless 48kHz WAV (5 🐚) export',
        'Rhyme Checker (Free): Bilingual 16-bar rhyme mapping & "?" blank word suggestions',
      ],
    },
  ],
  info: {
    heading: 'Studio Information',
    rows: [
      {
        label: '🎁 Launch Bonus',
        text: '4 Welcome Shells + 6 bonus Shells on your 1st track analysis = 10 Shells total (+1 daily thereafter)',
      },
      {
        label: '🌐 Web Hub Features',
        text: '2-Track Vocal+Beat AI Mix, Title Picker, Cover Art Studio & Release automation are available on kkiriplug.com.',
      },
      {
        label: '🔒 Audio Security',
        text: 'Uploaded demos are permanently deleted from servers immediately after processing (Zero-Retention) and never used for AI training.',
      },
      {
        label: '📁 Formats & Support',
        text: 'Supports MP3, WAV, M4A, FLAC up to 25MB · Full Studio Guide, FAQ & 1:1 Support available in top-right [My Page]',
      },
    ],
  },
};
