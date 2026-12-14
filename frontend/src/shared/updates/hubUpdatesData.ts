export interface HubUpdateHighlight {
  title: string;
  description: string;
}

export interface HubUpdateEntry {
  id: string;
  badge: string;
  date: string;
  title: string;
  reassuranceTitle?: string;
  reassuranceBody?: string;
  highlights: HubUpdateHighlight[];
  factNoteTitle?: string;
  factNoteBody?: string;
  closingNote?: string;
}

interface StoredHubUpdateState {
  seenId?: string;
  snoozedId?: string;
  snoozeUntil?: number;
}

const STORAGE_KEY = 'kkiri_hub_whats_new_v1';
const VISIT_STORAGE_KEY = 'kkiri_hub_visited_v1';
const VISIT_SESSION_KEY = 'kkiri_hub_visit_session_v1';
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export const HUB_UPDATES: HubUpdateEntry[] = [
  {
    id: '2026-12-15-ai-mixing-open',
    badge: 'NEW FEATURE',
    date: '2026.12.15',
    title: '스튜디오에 [AI 믹스+보정]이 정식 오픈했어요!',
    reassuranceTitle: '이미 완성된 음원도 헛걸음하지 않게 먼저 진단해 드려요',
    reassuranceBody:
      '1트랙 보정에 음원을 올리면 먼저 음압과 밸런스를 체크해, 이미 완성된 음원이나 마스터링만 필요한 깔끔한 곡은 과하게 건드리지 않고 바로 안내해 드립니다.',
    highlights: [
      {
        title: '2트랙 AI 믹스 (보컬 + 비트 · 평생 무제한 무료!)',
        description:
          '보컬(아카펠라)과 비트(MR)를 따로 올리면 서버 전송 없이 내 브라우저에서 대기 0초 · 조개 차감 없이 무제한 무료로 믹싱하고 마스터링까지 연결할 수 있어요.',
      },
      {
        title: '1트랙 빠른 보정 (30초 무료 비교 · 풀버전 조개 2개)',
        description:
          '합본 데모나 AI 생성곡 1개만 있어도 1곡 분석 처방과 자동 연동해 먹먹함·보컬·치찰음을 정리하고, 24-bit WAV 저장 또는 AI 마스터링으로 이어갑니다.',
      },
      {
        title: '스튜디오 2컬럼 콘솔 & 실시간 파형 모니터 개편',
        description:
          '믹싱·마스터링 화면을 한눈에 보는 좌우 콘솔과 파형 모니터로 새단장했고, 1곡 분석 후 탭만 이동해도 방금 분석한 곡이 자동으로 연동됩니다.',
      },
    ],
  },
  {
    id: '2026-12-13-studio-creative-revamp',
    badge: 'STUDIO & HUB UPDATE',
    date: '2026.12.13',
    title: 'KKIRI 스튜디오가 더 깔끔하고 정확해졌어요',
    reassuranceTitle: '혹시 점수가 이전보다 조금 낮게 나와도 걱정하지 마세요!',
    reassuranceBody:
      '곡이 나빠진 게 아니라, KKIRI 스튜디오가 사운드의 디테일과 밸런스를 이전보다 훨씬 정확하게 들여다보게 되었다는 뜻입니다. 점수보다 핵심 개선 포인트와 Deep Coach 처방에 집중해 보시면 실제 믹스 완성도가 확 달라집니다.',
    highlights: [
      {
        title: '메뉴가 더 보기 쉽게 나뉘었어요 (스튜디오 · 크리에이티브)',
        description:
          '사운드 작업(1곡 분석 · AI 믹싱(준비중) · AI 마스터링)은 스튜디오, 곡 기획(타이틀 선정 · 라임 체커 · 앨범 커버)은 크리에이티브로 정리했습니다. 곧 열릴 AI 믹싱도 미리 확인해 보세요.',
      },
      {
        title: '1곡 분석이 더 정확하고 솔직해졌어요',
        description:
          '장르별 사운드 기준을 정교하게 다듬어 핵심 개선 포인트와 Deep Coach 처방이 더 실전에 맞게 바뀌었습니다. 분석 진행 화면도 실제 흐름에 맞춰 자연스럽게 안내됩니다.',
      },
      {
        title: '타이틀 선정이 한눈에 들어오게 바뀌었어요',
        description:
          '복잡하던 여러 점수를 하나의 타이틀 점수로 단순화하고, 함께 올린 다른 곡들과 비교한 이 곡만의 강점과 추천 트랙순서를 바로 볼 수 있습니다.',
      },
      {
        title: '로그인만 해도 매일 Deep Coach 1회 무료',
        description:
          '보유한 조개와 상관없이 로그인하신 모든 분께 매일 1회 Deep Coach 정밀 청음 처방을 무료로 제공합니다.',
      },
    ],
    factNoteTitle: '참고: MP3 파일과 무손실 파일(WAV · FLAC)의 차이',
    factNoteBody:
      'MP3 파일은 음원을 압축하는 과정에서 초고음역대와 미세한 피크 정보가 손실되기 때문에, 같은 곡이라도 무손실 파일(WAV · FLAC)을 올렸을 때와 점수·수치에 자연스러운 차이가 발생할 수 있습니다. 가장 정확한 스튜디오 진단을 원하신다면 작업본 WAV 또는 FLAC 파일 업로드를 권장드립니다.',
  },
];

export function getLatestHubUpdate(): HubUpdateEntry | null {
  return HUB_UPDATES[0] ?? null;
}

function readStoredState(): StoredHubUpdateState | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredHubUpdateState | null;
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

export function detectReturningVisitor(): boolean {
  try {
    if (typeof window === 'undefined') return false;
    const cached = window.sessionStorage?.getItem(VISIT_SESSION_KEY);
    if (cached === 'returning') return true;
    if (cached === 'first') return false;

    const hasVisitedBefore = Boolean(window.localStorage?.getItem(VISIT_STORAGE_KEY));
    window.localStorage?.setItem(VISIT_STORAGE_KEY, '1');
    window.sessionStorage?.setItem(VISIT_SESSION_KEY, hasVisitedBefore ? 'returning' : 'first');
    return hasVisitedBefore;
  } catch {
    return false;
  }
}

export function hasUnreadHubUpdate(): boolean {
  const latest = getLatestHubUpdate();
  if (!latest) return false;

  const saved = readStoredState();
  if (!saved) return true;

  if (saved.seenId === latest.id) return false;

  if (
    saved.snoozedId === latest.id &&
    typeof saved.snoozeUntil === 'number' &&
    Date.now() < saved.snoozeUntil
  ) {
    return false;
  }

  return true;
}

export function shouldAutoOpenHubUpdates(opts?: {
  isAuthenticated?: boolean;
  isReturningVisitor?: boolean;
}): boolean {
  if (!hasUnreadHubUpdate()) return false;
  return Boolean(opts?.isAuthenticated || opts?.isReturningVisitor);
}

export function markHubUpdateSeen(id: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const next: StoredHubUpdateState = { seenId: id };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors in private mode or restricted environments
  }
}

export function snoozeHubUpdateForWeek(id: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const next: StoredHubUpdateState = {
      snoozedId: id,
      snoozeUntil: Date.now() + SEVEN_DAYS_MS,
    };
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors in private mode or restricted environments
  }
}
