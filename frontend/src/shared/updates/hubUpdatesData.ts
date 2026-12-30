import type { AppLang } from '../i18n/LanguageContext';

export interface HubUpdateHighlight {
  title: string;
  description: string;
  linkUrl?: string;
  linkLabel?: string;
}

export interface HubUpdateEntry {
  id: string;
  badge?: string;
  date: string;
  title: string;
  autoOpen?: boolean;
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
    id: '2026-12-30-ui-ux-overhaul',
    badge: '주요 업데이트',
    date: '2026.12.30',
    title: 'KKIRI UI/UX가 전면 개편되었습니다',
    autoOpen: true,
    highlights: [
      {
        title: 'KKIRI 전 화면 UI/UX 전면 개편',
        description:
          '스튜디오·크리에이티브·릴리즈·커뮤니티를 하나의 다크 워크스페이스로 새단장했습니다. 곡 분석·Deep Coach·리포트 카드까지 한눈에 보기 쉽게 정리했어요.',
      },
      {
        title: '끼리 매니저(맞춤형 챗봇) 정식 출시!',
        description:
          '홈 마스코트나 좌측 하단 메뉴에서 바로 물어보세요. 발매 순서, 기능 추천, 내 남은 패스·조개 현황까지 상황에 맞춰 안내해 드립니다.',
      },
      {
        title: '드림보트 앱·서비스 모음에 KKIRI가 소개됐어요',
        description:
          '드림보트 운영자가 직접 테스트해 보고 작성한 무료 AI 곡 분석·믹싱·마스터링 소개 글입니다.',
        linkUrl: 'https://dreamboat.kr/discover/kkiri-the-plug-ai-song-analysis-mixing-mastering',
        linkLabel: '소개 글 보러 가기',
      },
    ],
  },
];

export const HUB_UPDATES_EN: HubUpdateEntry[] = [
  {
    id: '2026-12-30-ui-ux-overhaul',
    badge: 'Major Update',
    date: '2026.12.30',
    title: 'KKIRI UI/UX Has Been Completely Redesigned',
    autoOpen: true,
    highlights: [
      {
        title: 'Full KKIRI UI/UX Workspace Redesign',
        description:
          'Studio, Creative, Release, and Community are now unified in a clean dark workspace with streamlined Track Scan, Deep Coach, and report card views.',
      },
      {
        title: 'Kkiri Manager (AI Guide Chatbot) Officially Launched!',
        description:
          'Open it from the Home mascot or sidebar for release order, tool recommendations, and live pass & shell checks.',
      },
      {
        title: 'KKIRI was featured on Dreamboat',
        description:
          'A hands-on introduction to KKIRI’s free AI track analysis, mixing, and mastering written by the Dreamboat operator.',
        linkUrl: 'https://dreamboat.kr/discover/kkiri-the-plug-ai-song-analysis-mixing-mastering',
        linkLabel: 'Read the introduction',
      },
    ],
  },
];

export function getHubUpdates(lang: AppLang = 'ko'): HubUpdateEntry[] {
  return lang === 'en' ? HUB_UPDATES_EN : HUB_UPDATES;
}

export function getLatestHubUpdate(lang: AppLang = 'ko'): HubUpdateEntry | null {
  return getHubUpdates(lang)[0] ?? null;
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
  isExistingAccount?: boolean;
}): boolean {
  const latest = getLatestHubUpdate();
  if (!latest || latest.autoOpen === false) return false;
  if (!hasUnreadHubUpdate()) return false;
  // Auto-open ONLY for logged-in existing accounts (never non-logged-in or brand-new signups)
  return Boolean(opts?.isAuthenticated && opts?.isExistingAccount);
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
