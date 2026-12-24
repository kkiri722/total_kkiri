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
    id: '2026-12-24-news-roundup',
    date: '2026.12.24',
    title: 'KKIRI 새소식',
    autoOpen: false,
    highlights: [
      {
        title: '끼리 매니저 (Beta)가 생겼어요',
        description:
          '좌측 메뉴 하단에서 이용가이드, 패스·조개 계산, 내 계정 현황을 바로 물어볼 수 있어요. 퀵 질문과 단순 조회는 횟수 차감 없이 즉시 안내해 드려요.',
      },
      {
        title: '커뮤니티에 내 작업실이 생겼어요',
        description:
          '커뮤니티 첫 탭에 나만의 작업실이 열렸어요. 테마와 소품으로 꾸미고, 공개하면 AI 아트워크 1회 무료 이용권도 드려요.',
      },
      {
        title: '드림보트 앱·서비스 모음에 KKIRI가 소개됐어요',
        description:
          '드림보트 운영자가 직접 시험음을 만들어 분석해 보고 쓴 소개 글입니다. 무료 AI 곡 분석과 믹싱·마스터링을 어떻게 쓰는지 정리돼 있어요.',
        linkUrl: 'https://dreamboat.kr/discover/kkiri-the-plug-ai-song-analysis-mixing-mastering',
        linkLabel: '소개 글 보러 가기',
      },
      {
        title: '커버 에디터가 생겼어요',
        description:
          '크리에이티브에서 내 사진으로 3000px 앨범 커버와 9:16 스토리를 무료로 만들 수 있어요. AI 아트워크로 만든 이미지도 바로 이어서 꾸밀 수 있습니다.',
      },
    ],
  },
];

export const HUB_UPDATES_EN: HubUpdateEntry[] = [
  {
    id: '2026-12-24-news-roundup',
    date: '2026.12.24',
    title: "KKIRI What's New",
    autoOpen: false,
    highlights: [
      {
        title: 'Kkiri Manager (Beta) is here',
        description:
          'Ask about guides, pass & shell costs, or your account snapshot from the bottom of the sidebar. Quick chips and simple lookups are instant and free.',
      },
      {
        title: 'My Studio is now in Community',
        description:
          'Decorate your own studio with themes and props. Publish it to get a free AI Artwork voucher.',
      },
      {
        title: 'KKIRI was featured on Dreamboat',
        description:
          'The Dreamboat operator tested KKIRI with a generated test tone and wrote an introduction to its free AI track analysis, mixing, and mastering.',
        linkUrl: 'https://dreamboat.kr/discover/kkiri-the-plug-ai-song-analysis-mixing-mastering',
        linkLabel: 'Read the introduction',
      },
      {
        title: 'Cover Editor is here',
        description:
          'Make 3000px album covers and 9:16 stories from your photos for free, and keep editing AI artwork right away.',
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
  return Boolean(opts?.isAuthenticated && (opts?.isReturningVisitor || opts?.isExistingAccount));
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
