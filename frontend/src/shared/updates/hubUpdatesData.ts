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
    id: '2026-12-29-kkiri-manager-launch',
    badge: '정식 출시 · 주요 업데이트',
    date: '2026.12.29',
    title: '끼리 매니저 정식 출시 & 타이틀 선정 개편',
    autoOpen: false,
    reassuranceTitle: '끼리 매니저가 정식 출시됐어요!',
    reassuranceBody:
      'KKIRI의 다양한 기능을 더 쉽고 알차게 쓰실 수 있도록 전담 A&R·이용 도우미가 합류했어요. 홈 화면 마스코트나 좌측 하단 [끼리 매니저]를 눌러 발매 순서·타이틀/믹스 방향·내 남은 패스/조개까지 바로 물어보세요.',
    highlights: [
      {
        title: '끼리 매니저 정식 출시 — 홈·사이드바에서 바로 묻는 KKIRI 가이드',
        description:
          '홈 화면 마스코트를 누르거나 좌측 하단 메뉴에서 바로 열 수 있고, 데스크톱 대화창도 중앙 모달로 깔끔하게 개선됐어요. 발매 D-Day 순서, 타이틀·믹스 선택 코칭, 실시간 패스·조개 조회까지 자연스럽게 이어서 안내해 드려요. (기본 가이드·단순 조회는 횟수 미차감 · AI 맞춤 질문 일 10회 무료)',
      },
      {
        title: '타이틀 선정 전면 개편 — 데모 공정 비교 & AI A&R 브리핑',
        description:
          '발매 목적별 3모드(균형 추천 · 숏폼/바이럴 · 사운드 완성도), 데모 원석 공정 비교와 최신 차트 실측 기준, 랜덤 블라인드 15초 A/B & 내 귀 투표, 트랙순서 직접 조정, AI A&R 브리핑까지 한 번에 지원해요.',
      },
      {
        title: "커뮤니티 '내 작업실' & 무료 커버 에디터",
        description:
          '나만의 작업실을 테마·소품으로 꾸미고 공개하면 AI 아트워크 1회 무료 이용권을 드려요. 커버 에디터에서는 사진 한 장으로 3000px 앨범 커버와 9:16 스토리를 무료로 만들 수 있어요.',
      },
      {
        title: '드림보트 앱·서비스 모음에 KKIRI가 소개됐어요',
        description:
          '드림보트 운영자가 직접 시험음을 만들어 분석해 보고 쓴 소개 글입니다. 무료 AI 곡 분석과 믹싱·마스터링을 어떻게 쓰는지 정리돼 있어요.',
        linkUrl: 'https://dreamboat.kr/discover/kkiri-the-plug-ai-song-analysis-mixing-mastering',
        linkLabel: '소개 글 보러 가기',
      },
    ],
  },
];

export const HUB_UPDATES_EN: HubUpdateEntry[] = [
  {
    id: '2026-12-29-kkiri-manager-launch',
    badge: 'Official Launch · Major Update',
    date: '2026.12.29',
    title: 'Kkiri Manager Official Launch & Title Picker Overhaul',
    autoOpen: false,
    reassuranceTitle: 'Kkiri Manager is now officially live!',
    reassuranceBody:
      'Get more out of every KKIRI tool with your built-in A&R and site guide. Tap the Home mascot or [Kkiri Manager] in the sidebar for release order, title & mix direction, and live pass/shell checks.',
    highlights: [
      {
        title: 'Kkiri Manager Official Launch — Built-in KKIRI Guide',
        description:
          'Open it directly from the Home mascot or the sidebar with a clean centered desktop modal. Get D-Day release sequencing, title & mix coaching, and live pass/shell snapshots in one flow. (Basic guides & simple lookups are free · 10 personalized AI chats/day)',
      },
      {
        title: 'Title Picker Overhaul — Fair Demo Comparison & AI A&R Briefing',
        description:
          'Switch between 3 release modes (Balanced · Viral · Sound), compare demos fairly against the latest chart benchmarks, run random blind 15s A/B ear votes, reorder your tracklist, and read an AI A&R briefing.',
      },
      {
        title: "Community 'My Studio' & Free Cover Editor",
        description:
          'Decorate your studio with themes and props and publish it to earn a free AI Artwork voucher. Turn any photo into a 3000px album cover and 9:16 story for free.',
      },
      {
        title: 'KKIRI was featured on Dreamboat',
        description:
          'The Dreamboat operator tested KKIRI with a generated test tone and wrote an introduction to its free AI track analysis, mixing, and mastering.',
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
