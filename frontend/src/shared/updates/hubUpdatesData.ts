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
    id: '2026-12-22-dreamboat-intro',
    date: '2026.12.22',
    title: '드림보트 앱·서비스 모음에 KKIRI가 소개됐어요',
    highlights: [
      {
        title: 'KKIRI the plug 소개 글',
        description:
          '드림보트 운영자가 직접 시험음을 만들어 분석해 보고 쓴 소개 글입니다. 무료 AI 곡 분석과 믹싱·마스터링을 어떻게 쓰는지 정리돼 있어요.',
        linkUrl: 'https://dreamboat.kr/discover/kkiri-the-plug-ai-song-analysis-mixing-mastering',
        linkLabel: '소개 글 보러 가기',
      },
    ],
  },
  {
    id: '2026-12-21-personal-studio-beta',
    date: '2026.12.21',
    title: '커뮤니티에 [내 작업실 (Beta)]가 열렸어요!',
    reassuranceTitle: '로그인하고 나만의 작업실을 멋있게 꾸며보세요',
    reassuranceBody:
      '음원·사진은 서버에 남기지 않으면서, 내 작업실과 소장 소품은 클라우드에 영구 보관돼요.',
    highlights: [
      {
        title: '내 작업실 (Beta) 오픈',
        description:
          '커뮤니티 첫 탭에 나만의 작업실이 생겼어요. 4종 작업실 테마와 20여 종 소품, 업적 트로피, 벽면 앨범 액자로 작업실을 자유롭게 꾸미고 WASD로 끼리를 움직여 보세요.',
      },
      {
        title: '오픈 이벤트 · AI 아트워크 1회 무료 이용권',
        description:
          '작업실을 꾸미고 [공개]로 저장하면 AI 아트워크 1회 무료 이용권을 바로 드려요. 다른 아티스트 작업실 구경·하트와 스크린샷 저장도 함께 이용하세요.',
      },
      {
        title: '미저장 이탈 보호',
        description:
          '저장하지 않고 다른 탭으로 이동하거나 새로고침(F5)할 때 변경 내용이 사라지지 않도록 안내 모달이 안전하게 지켜드려요.',
      },
    ],
  },
  {
    id: '2026-12-20-cover-editor-studio-upgrade',
    date: '2026.12.20',
    title: '커버 에디터 오픈 · 스튜디오 핵심 기능 개선',
    reassuranceTitle: '유료 결제 없는 100% 무료 · Zero-Retention',
    reassuranceBody:
      '로컬 편집과 처리 직후 자동 삭제로 곡·사진이 서버에 남지 않아요.',
    highlights: [
      {
        title: '커버 에디터 오픈 (무료 무제한)',
        description:
          '크리에이티브에 [커버 에디터]와 [AI 아트워크]가 분리됐어요. 내 사진에 룩북·멀티 텍스트·손글씨 펜을 더해 3000px 커버와 9:16 스토리를 바로 저장하세요.',
      },
      {
        title: 'AI 믹스+보정 개선',
        description:
          '확장 파형 플레이어를 적용하고 24-bit WAV 저장·마스터링 전달 시 조개 안내를 명확히 정리했어요. 이미 완성된 곡은 과보정하지 않도록 보호합니다.',
      },
      {
        title: 'Deep Coach 리뉴얼',
        description:
          '바로 들어볼 수 있는 [구간 노트]를 첫 화면으로 두고, 타임코드와 본문 시간 표기를 전곡 기준으로 정확히 맞췄습니다.',
      },
    ],
  },
  {
    id: '2026-12-15-ai-mixing-open',
    badge: 'NEW FEATURE',
    date: '2026.12.15',
    title: '스튜디오에 [AI 믹스+보정] 기능이 새로 열렸어요!',
    reassuranceTitle: '이미 잘 만든 곡은 괜히 망치지 않아요',
    reassuranceBody:
      '곡을 올리면 먼저 음질을 체크해서, 이미 깔끔한 곡이나 마스터링만 하면 되는 곡은 억지로 건드리지 않고 바로 알려드려요.',
    highlights: [
      {
        title: 'AI 믹스+보정 (2트랙 무제한 무료 · 1트랙 30초 무료)',
        description:
          '보컬+비트(MR) 2트랙 믹스는 브라우저에서 조개 차감 없이 무제한 무료로 합칠 수 있어요. 파일 1개뿐인 데모나 AI 곡도 30초 무료(일 6회) 비교 후 24-bit WAV 저장(조개 2개)까지 한 번에 끝납니다.',
      },
      {
        title: '스튜디오 편의성 개선',
        description:
          '1곡 분석 → AI 믹스+보정 → 마스터링 흐름이 끊기지 않도록 곡 자동 전달과 음압 기준을 다듬었어요. 좌우 한눈에 보는 스튜디오 화면과 커뮤니티 글·댓글 수정·삭제 기능도 함께 개선했습니다.',
      },
      {
        title: '앨범 커버 · 릴리즈 작업 개선',
        description:
          '앨범 커버 제작을 3단계(곡 선택 → 스타일·장면 → 생성)로 간소화하고 장면 프롬프트 반영을 강화했어요. 릴리즈 1단계는 박스 클릭 업로드와 비양식 파일 안내, AI 메모 자동 분석을 지원합니다.',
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

export const HUB_UPDATES_EN: HubUpdateEntry[] = [
  {
    id: '2026-12-22-dreamboat-intro',
    date: '2026.12.22',
    title: 'KKIRI was featured on Dreamboat',
    highlights: [
      {
        title: 'KKIRI the plug introduction',
        description:
          'The Dreamboat operator tested KKIRI with a generated test tone and wrote an introduction to its free AI track analysis, mixing, and mastering.',
        linkUrl: 'https://dreamboat.kr/discover/kkiri-the-plug-ai-song-analysis-mixing-mastering',
        linkLabel: 'Read the introduction',
      },
    ],
  },
  {
    id: '2026-12-21-personal-studio-beta',
    date: '2026.12.21',
    title: '[My Studio (Beta)] is now live in Community!',
    reassuranceTitle: 'Sign in and design your own studio space',
    reassuranceBody:
      'Audio and photos are never stored, while your studio layout and unlocked gear stay permanently saved.',
    highlights: [
      {
        title: 'My Studio (Beta) Launch',
        description:
          'Your personal studio now sits first in Community. Customize 4 room themes, 20+ props, trophies, and wall album frames, and walk KKIRI around with WASD.',
      },
      {
        title: 'Launch Event · Free AI Artwork Voucher',
        description:
          'Publish your decorated studio to get a 1-time free AI Artwork voucher (0 Shells). Browse other studios, leave hearts, and save screenshots anytime.',
      },
      {
        title: 'Unsaved Changes Guard',
        description:
          'If you switch tabs or refresh (F5) before hitting Save, a confirmation modal protects your changes from being lost.',
      },
    ],
  },
  {
    id: '2026-12-20-cover-editor-studio-upgrade',
    date: '2026.12.20',
    title: 'Cover Editor Launch & Studio Upgrades',
    reassuranceTitle: '100% Free · Zero-Retention',
    reassuranceBody:
      'Local editing & instant deletion—your tracks and photos are never stored.',
    highlights: [
      {
        title: 'Cover Editor (Unlimited Free)',
        description:
          'Creative now separates [Cover Editor] and [AI Artwork]. Style your photos with lookbooks, multi-text layers, and handwriting pens, then save 3000px covers & 9:16 stories.',
      },
      {
        title: 'AI Mix+Polish Upgrades',
        description:
          'Added a wide waveform player, clearer Shell info for 24-bit WAV & mastering handoff, and safeguards so finished tracks are never over-processed.',
      },
      {
        title: 'Refined Deep Coach',
        description:
          'Opens straight to playable [Section Notes] with full-track timecodes aligned between buttons and coaching notes.',
      },
    ],
  },
  {
    id: '2026-12-15-ai-mixing-open',
    badge: 'NEW FEATURE',
    date: '2026.12.15',
    title: '[AI Mix+Polish] is now live in the Studio!',
    reassuranceTitle: 'We protect already-finished tracks from over-processing',
    reassuranceBody:
      '1-Track Polish checks your loudness and tonal balance first—if a mix is already clean or only needs mastering, we let you know right away instead of hurting it.',
    highlights: [
      {
        title: 'AI Mix+Polish (Unlimited 2-Track · Free 30s 1-Track)',
        description:
          'Mix vocal + beat stems in your browser with zero wait and zero Shells. Single-file demos and AI tracks can also audition 30s A/B polish (6 free/day) and export 24-bit WAV (2 Shells).',
      },
      {
        title: 'Smoother Studio & Community Workflow',
        description:
          'Refined Scan → Polish → Master audio handoff and loudness consistency in the side-by-side studio console, plus post and comment edit/delete support in Community.',
      },
      {
        title: 'Streamlined Cover Art & Release Prep',
        description:
          'Simplified Album Cover Studio into 3 steps (Track → Style & Scene → Generate) with stronger scene prompt guidance, and upgraded Release Step 1 with click-to-upload dropzones, friendly file-type guidance, and automatic AI memo parsing.',
      },
    ],
  },
  {
    id: '2026-12-13-studio-creative-revamp',
    badge: 'STUDIO & HUB UPDATE',
    date: '2026.12.13',
    title: 'Cleaner Studio Layout & More Accurate Scoring',
    highlights: [
      {
        title: 'Focused Studio & Creative Workspaces',
        description:
          'Audio tools (Track Scan, AI Mix+Polish, Mastering) live under Studio, while planning tools (Title Picker, Rhyme Checker, Cover Studio) live under Creative.',
      },
      {
        title: 'Free Daily Deep Coach Pass for Signed-In Users',
        description:
          'Every signed-in creator gets 1 free Deep Coach timestamped mix prescription every day at 00:00 KST, plus 10 Track Scans and 1 AI Mastering WAV export.',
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
