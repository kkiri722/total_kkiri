import { Suspense, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Command } from 'cmdk';
import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Coffee,
  Disc3,
  ExternalLink,
  Gift,
  Globe,
  Home,
  LogIn,
  LogOut,
  MessageSquare,
  Search,
  Sliders,
  Sparkles,
  User,
  X,
} from 'lucide-react';
import { HomeDashboard } from '../../features/home/HomeDashboard';
import { SupportBotDrawer } from '../../features/support_bot/SupportBotDrawer';
import { KKIRI_BOT_HELPER_FACE_IMG } from '../../features/support_bot/supportBotQuickData';
import { useAuth } from '../auth/AuthContext';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { KkiriShellIcon } from '../components/KkiriShellIcon';
import { useHubEconomy } from '../economy/HubEconomyContext';
import { useWorkGuard } from '../guard/WorkGuardContext';
import { useLanguage } from '../i18n/LanguageContext';
import { useStudioPipeline } from '../pipeline/StudioPipelineContext';
import { GlobalPlayerBar } from '../player/GlobalPlayerBar';
import { useGlobalPlayer } from '../player/GlobalPlayerContext';
import { trackEvent, trackPageView } from '../analytics/ga4';
import { WhatsNewHubModal } from '../updates/WhatsNewHubModal';
import {
  detectReturningVisitor,
  hasUnreadHubUpdate,
  shouldAutoOpenHubUpdates,
} from '../updates/hubUpdatesData';
import { lazyWithRetry } from '../utils/lazyWithRetry';

const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/kkiri722';

const loadAiStudioRoot = () => import('../../features/studio/AiStudioRoot');
const loadSingleAnalyzer = () => import('../../features/studio/components/SingleAnalyzer');
const loadReleaseWorkspaceRoot = () => import('../../features/release/ReleaseWorkspaceRoot');
const loadCommunityView = () =>
  import('../../features/community/CommunityView').then((m) => ({
    default: m.CommunityView,
  }));
const loadMyPageView = () =>
  import('../../features/mypage/MyPageView').then((m) => ({
    default: m.MyPageView,
  }));

const AiStudioRoot = lazyWithRetry(loadAiStudioRoot);
const ReleaseWorkspaceRoot = lazyWithRetry(loadReleaseWorkspaceRoot);
const CommunityView = lazyWithRetry(loadCommunityView);
const MyPageView = lazyWithRetry(loadMyPageView);

const prefetchedTabs = new Set<string>();
function prefetchTab(tabId: NavItem['id']): void {
  if (prefetchedTabs.has(tabId)) return;
  prefetchedTabs.add(tabId);
  if (tabId === 'studio') {
    void loadAiStudioRoot().catch(() => {});
    void loadSingleAnalyzer().catch(() => {});
  } else if (tabId === 'creative') {
    void loadAiStudioRoot().catch(() => {});
  } else if (tabId === 'release') {
    void loadReleaseWorkspaceRoot().catch(() => {});
  } else if (tabId === 'community') {
    void loadCommunityView().catch(() => {});
  } else if (tabId === 'mypage') {
    void loadMyPageView().catch(() => {});
  }
}

interface NavItem {
  id: 'home' | 'studio' | 'creative' | 'release' | 'community' | 'mypage';
  path: string;
  labelKo: string;
  labelEn: string;
  shortKo: string;
  shortEn: string;
  subtitleKo: string;
  subtitleEn: string;
  icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'home',
    path: '/',
    labelKo: '홈',
    labelEn: 'Home',
    shortKo: '홈',
    shortEn: 'Home',
    subtitleKo: '차트 브리핑 · 파이프라인 요약',
    subtitleEn: 'Live Charts · Quick Studio',
    icon: Home,
  },
  {
    id: 'studio',
    path: '/studio',
    labelKo: '스튜디오',
    labelEn: 'Studio',
    shortKo: '스튜디오',
    shortEn: 'Studio',
    subtitleKo: '1곡 분석 · AI 믹스+보정 · AI 마스터링',
    subtitleEn: 'Track Scan · AI Mix+Polish · Mastering',
    icon: Sliders,
  },
  {
    id: 'creative',
    path: '/creative',
    labelKo: '크리에이티브',
    labelEn: 'Creative',
    shortKo: '크리에이티브',
    shortEn: 'Creative',
    subtitleKo: '커버 에디터 · AI 아트워크 · 타이틀 선정 · 작사 · 라임',
    subtitleEn: 'Cover Editor · AI Artwork · Title Picker · Lyrics',
    icon: Sparkles,
  },
  {
    id: 'release',
    path: '/release',
    labelKo: '릴리즈 · 발매',
    labelEn: 'Release',
    shortKo: '릴리즈',
    shortEn: 'Release',
    subtitleKo: '유통 시트 · QA · DDEX · 포털 카드',
    subtitleEn: 'Meta Sheets · QA · DDEX · Portal Cards',
    icon: Disc3,
  },
  {
    id: 'community',
    path: '/community',
    labelKo: '커뮤니티',
    labelEn: 'Community',
    shortKo: '커뮤니티',
    shortEn: 'Feed',
    subtitleKo: '내 작업실 · 게시판 · 퀴즈',
    subtitleEn: 'My Studio · Board · Quiz',
    icon: MessageSquare,
  },
  {
    id: 'mypage',
    path: '/mypage',
    labelKo: '마이 · 고객지원',
    labelEn: 'My · Support',
    shortKo: '마이',
    shortEn: 'My',
    subtitleKo: '일일 패스 · 출석 조개 · 고객지원',
    subtitleEn: 'Daily Pass · Shells · Support',
    icon: User,
  },
];

const MOBILE_NAV_ITEMS = NAV_ITEMS.filter((item) => item.id !== 'mypage');

function resolveActiveTab(pathname: string): NavItem['id'] {
  if (pathname.startsWith('/studio')) return 'studio';
  if (pathname.startsWith('/creative')) return 'creative';
  if (pathname.startsWith('/release')) return 'release';
  if (pathname.startsWith('/community')) return 'community';
  if (pathname.startsWith('/mypage')) return 'mypage';
  return 'home';
}

function StudioFallback({ label, isEn = false }: { label: string; isEn?: boolean }) {
  return (
    <div className="flex min-h-[60vh] items-center justify-center text-sm text-zinc-400">
      <div className="flex items-center gap-3 rounded-lg border border-white/10 bg-[#111114] px-4 py-3">
        <span className="h-2 w-2 animate-pulse rounded-full bg-[#1ed760]" />
        <span>
          {isEn ? `Loading ${label}...` : `${label} 모듈을 불러오는 중입니다...`}
        </span>
      </div>
    </div>
  );
}

export function HubShell() {
  const location = useLocation();
  const navigate = useNavigate();
  const { lang, isEn, setLang, toggleLang, showEnBanner, dismissEnBanner } = useLanguage();
  const activeTab = resolveActiveTab(location.pathname);
  const currentMeta = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];
  const currentLabel = isEn ? currentMeta.labelEn : currentMeta.labelKo;
  const { pendingCount } = useStudioPipeline();
  const { user, openAuthModal, requestSignOut } = useAuth();
  const { economy, openMissionsModal } = useHubEconomy();
  const { confirmNavigation } = useWorkGuard();
  const { current: activePlayerTrack } = useGlobalPlayer();

  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [supportBotOpen, setSupportBotOpen] = useState(false);
  const [supportBotInitialQ, setSupportBotInitialQ] = useState<string | null>(null);
  const [supportBotInitialChipId, setSupportBotInitialChipId] = useState<string | null>(null);
  const [hasUnreadNews, setHasUnreadNews] = useState(() => hasUnreadHubUpdate());
  const [isReturningVisitor] = useState(() => detectReturningVisitor());
  const autoOpenedNewsRef = useRef(false);
  const [mountedHeavy, setMountedHeavy] = useState<{ studio: boolean; release: boolean }>({
    studio: activeTab === 'studio' || activeTab === 'creative',
    release: activeTab === 'release',
  });

  useEffect(() => {
    if (autoOpenedNewsRef.current) return;
    const createdMs = user?.created_at ? Date.parse(user.created_at) : NaN;
    const isExistingAccount =
      Number.isFinite(createdMs) && Date.now() - createdMs > 10 * 60 * 1000;
    if (
      !shouldAutoOpenHubUpdates({
        isAuthenticated: Boolean(user),
        isReturningVisitor,
        isExistingAccount,
      })
    ) {
      return;
    }
    autoOpenedNewsRef.current = true;
    const timer = window.setTimeout(() => {
      setWhatsNewOpen(true);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [user, isReturningVisitor]);

  useEffect(() => {
    const conn = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (conn?.saveData || conn?.effectiveType === '2g') return undefined;

    const warmUp = () => {
      prefetchTab('studio');
      prefetchTab('release');
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(warmUp, { timeout: 2000 });
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(warmUp, 1500);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if ((activeTab === 'studio' || activeTab === 'creative') && !mountedHeavy.studio) {
      setMountedHeavy((prev) => ({ ...prev, studio: true }));
    } else if (activeTab === 'release' && !mountedHeavy.release) {
      setMountedHeavy((prev) => ({ ...prev, release: true }));
    }
  }, [activeTab, mountedHeavy.studio, mountedHeavy.release]);

  useEffect(() => {
    if (!location.pathname.startsWith('/studio')) return;
    const requested = new URLSearchParams(location.search).get('tab');
    if (requested === 'title' || requested === 'rhyme' || requested === 'cover' || requested === 'photo-cover') {
      navigate(`/creative?tab=${requested}`, { replace: true });
    }
  }, [location.pathname, location.search, navigate]);

  useEffect(() => {
    trackPageView(`${location.pathname}${location.search}`, `KKIRI · ${currentLabel}`);
    trackEvent('tab_view', { tab: activeTab, lang });
  }, [location.pathname, location.search, activeTab, currentLabel, lang]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCmdOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const go = (path: string) => {
    const curFull = `${location.pathname}${location.search}`;
    const isSameRoomDefault =
      path === '/community' &&
      location.pathname === '/community' &&
      (location.search === '' || location.search === '?tab=room');
    if (path === curFull || isSameRoomDefault) {
      setCmdOpen(false);
      return;
    }
    confirmNavigation(() => {
      navigate(path);
      setCmdOpen(false);
    });
  };

  const openSupportBot = (prefillOrOpts?: string | { question?: string; chipId?: string }) => {
    if (typeof prefillOrOpts === 'string') {
      setSupportBotInitialChipId(null);
      setSupportBotInitialQ(prefillOrOpts.trim() || null);
    } else if (prefillOrOpts && typeof prefillOrOpts === 'object') {
      setSupportBotInitialChipId(prefillOrOpts.chipId?.trim() || null);
      setSupportBotInitialQ(prefillOrOpts.question?.trim() || null);
    } else {
      setSupportBotInitialChipId(null);
      setSupportBotInitialQ(null);
    }
    setCmdOpen(false);
    setSupportBotOpen(true);
  };

  return (
    <div data-hub-rev="20261222-v2" className="flex min-h-screen w-full bg-[#09090b] text-zinc-100">
      {/* Desktop Left Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-white/[0.08] bg-[#111114] transition-[width] duration-150 md:sticky md:top-0 md:flex md:h-screen ${
          sidebarCollapsed ? 'w-[68px]' : 'w-[224px]'
        }`}
      >
        <div
          className={`border-b border-white/[0.08] ${
            sidebarCollapsed
              ? 'flex flex-col items-center justify-center gap-1.5 px-2 py-2.5'
              : 'flex h-[52px] items-center justify-between px-3.5'
          }`}
        >
          <button
            type="button"
            onClick={() => go('/')}
            className={`flex items-center text-left focus:outline-none ${
              sidebarCollapsed ? 'justify-center' : 'min-w-0 gap-2.5'
            }`}
          >
            <img
              src="/icon-192.png"
              alt="KKIRI"
              className={`aspect-square shrink-0 rounded-full border border-[#1ed760]/40 object-cover ${
                sidebarCollapsed ? 'h-8 w-8' : 'h-7 w-7'
              }`}
            />
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <div className="flex items-baseline gap-1.5 truncate text-[13.5px] font-bold tracking-tight text-zinc-100">
                  <span>KKIRI</span>
                  <span className="font-plug-script pr-1 text-[19px] font-bold leading-none tracking-normal text-[#1ed760]">
                    the plug
                  </span>
                </div>
              </div>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSidebarCollapsed((c) => !c)}
            aria-label={
              sidebarCollapsed
                ? isEn ? 'Expand sidebar' : '사이드바 펼치기'
                : isEn ? 'Collapse sidebar' : '사이드바 접기'
            }
            className="shrink-0 rounded-md p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
          >
            {sidebarCollapsed ? (
              <ChevronRight className="h-4 w-4" strokeWidth={1.6} />
            ) : (
              <ChevronLeft className="h-4 w-4" strokeWidth={1.6} />
            )}
          </button>
        </div>

        <nav className="flex-1 space-y-1 p-2.5" aria-label={isEn ? 'Primary Navigation' : '주 메뉴'}>
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const itemLabel = isEn ? item.labelEn : item.labelKo;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => go(item.path)}
                onMouseEnter={() => prefetchTab(item.id)}
                onFocus={() => prefetchTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                title={sidebarCollapsed ? itemLabel : undefined}
                className={`group flex w-full items-center rounded-lg border text-left text-[13px] transition ${
                  sidebarCollapsed ? 'justify-center px-2 py-2' : 'gap-2.5 px-2.5 py-2'
                } ${
                  isActive
                    ? 'border-[#1ed760]/30 bg-[#1ed760]/[0.10] font-semibold text-zinc-50'
                    : 'border-transparent font-medium text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                }`}
              >
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-[#1ed760]' : 'text-zinc-500 group-hover:text-zinc-300'
                  }`}
                  strokeWidth={1.7}
                />
                {!sidebarCollapsed && <span className="truncate">{itemLabel}</span>}
                {!sidebarCollapsed && item.id === 'release' && pendingCount > 0 ? (
                  <span className="font-mono-code ml-auto rounded-full bg-[#1ed760] px-1.5 py-0.5 text-[10px] font-bold text-[#09090b]">
                    {pendingCount}
                  </span>
                ) : (
                  !sidebarCollapsed &&
                  isActive && (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[#1ed760]" />
                  )
                )}
              </button>
            );
          })}
        </nav>

        {/* Bottom-left Guide Bot + Buy Me a Coffee + Permanent Legal Links (Web Hub only) */}
        <div className="space-y-2 border-t border-white/[0.08] p-2.5">
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => openSupportBot()}
              title={isEn ? 'Kkiri Manager' : '끼리 매니저'}
              aria-label={isEn ? 'Open Kkiri Manager' : '끼리 매니저 열기'}
              className="flex w-full cursor-pointer items-center justify-center rounded-lg border border-[#1ed760]/25 bg-[#1ed760]/[0.08] p-1 transition hover:border-[#1ed760]/55 hover:bg-[#1ed760]/[0.15]"
            >
              <img
                src={KKIRI_BOT_HELPER_FACE_IMG}
                alt="Kkiri Manager"
                className="h-7 w-7 rounded-full object-cover"
              />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openSupportBot()}
              className="group flex w-full cursor-pointer items-center gap-2 rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.07] px-2.5 py-1.5 text-left transition hover:border-[#1ed760]/55 hover:bg-[#1ed760]/[0.12]"
            >
              <img
                src={KKIRI_BOT_HELPER_FACE_IMG}
                alt="Kkiri Manager"
                className="h-7 w-7 shrink-0 rounded-full border border-[#1ed760]/40 bg-[#141519] object-cover"
              />
              <span className="truncate text-[12px] font-semibold text-zinc-100 group-hover:text-white">
                {isEn ? 'Kkiri Manager' : '끼리 매니저'}
              </span>
              <span className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]" aria-hidden="true" />
            </button>
          )}

          {sidebarCollapsed ? (
            <a
              href={BUY_ME_A_COFFEE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackEvent('bmc_click', { location: 'sidebar_collapsed' })}
              title={isEn ? 'Buy me a coffee · Keep KKIRI free' : '개발자 커피 후원 · 100% 무료 운영 응원하기'}
              aria-label={isEn ? 'Buy me a coffee' : '개발자 커피 후원'}
              className="flex w-full items-center justify-center rounded-lg border border-amber-400/25 bg-amber-400/10 p-2 text-amber-300 transition hover:border-amber-400/55 hover:bg-amber-400/15"
            >
              <Coffee className="h-4 w-4 shrink-0" strokeWidth={1.9} />
            </a>
          ) : (
            <a
              href={BUY_ME_A_COFFEE_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => trackEvent('bmc_click', { location: 'sidebar' })}
              className="group flex items-center gap-2.5 rounded-xl border border-amber-400/25 bg-gradient-to-br from-amber-400/[0.09] via-[#15151a] to-[#111114] px-3 py-2.5 transition hover:border-amber-400/55 hover:from-amber-400/[0.15]"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-400/15 text-amber-300 transition group-hover:scale-105">
                <Coffee className="h-4 w-4" strokeWidth={2} />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate text-[12px] font-bold text-amber-200">
                    {isEn ? 'Buy me a coffee' : '개발자 커피 후원'}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0 text-amber-300/70 transition group-hover:text-amber-200" />
                </div>
                <div className="truncate text-[10.5px] text-zinc-400">
                  {isEn ? 'Keep KKIRI 100% free' : '100% 무료 운영 응원하기'}
                </div>
              </div>
            </a>
          )}

          {!sidebarCollapsed && (
            <div className="flex items-center justify-center gap-1.5 pt-0.5 text-[10px] text-zinc-500">
              <a href="/terms.html" target="_blank" rel="noreferrer" className="hover:text-zinc-300">
                {isEn ? 'Terms' : '약관'}
              </a>
              <span aria-hidden="true">·</span>
              <a href="/privacy.html" target="_blank" rel="noreferrer" className="hover:text-zinc-300">
                {isEn ? 'Privacy' : '개인정보'}
              </a>
              <span aria-hidden="true">·</span>
              <a href="/delete-account.html" target="_blank" rel="noreferrer" className="hover:text-zinc-300">
                {isEn ? 'Delete' : '삭제안내'}
              </a>
            </div>
          )}
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Quiet Chrome Top Bar */}
        <header className="sticky top-0 z-30 flex h-[52px] shrink-0 items-center justify-between gap-1.5 border-b border-white/[0.08] bg-[#09090b]/90 px-2.5 backdrop-blur-md sm:gap-2 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={() => go('/')}
              className="flex shrink-0 items-center gap-1.5 whitespace-nowrap text-left focus:outline-none md:hidden"
            >
              <img
                src="/icon-192.png"
                alt="KKIRI"
                className="h-[22px] w-[22px] shrink-0 rounded-full border border-[#1ed760]/40 object-cover sm:h-6 sm:w-6"
              />
              <span className="flex items-baseline gap-1 whitespace-nowrap text-[12.5px] font-bold tracking-tight text-zinc-100 sm:text-[13px]">
                <span>KKIRI</span>
                <span className="font-plug-script whitespace-nowrap pr-1.5 text-[16px] font-bold leading-none tracking-normal text-[#1ed760] sm:text-[17px]">
                  the plug
                </span>
              </span>
            </button>
            <div className="hidden items-center gap-2.5 md:flex">
              <h1 className="whitespace-nowrap text-[13.5px] font-semibold text-zinc-100">{currentLabel}</h1>
              {activeTab === 'studio' && (
                <a
                  href="https://kkiri-ai.netlify.app/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-white/[0.1] bg-[#111114] px-2.5 py-0.5 text-[11.5px] font-medium text-zinc-400 transition hover:border-[#1ed760]/45 hover:text-[#1ed760]"
                >
                  <span>
                    {isEn ? 'Also available as Standalone App' : '스튜디오는 단독 앱으로도 사용 가능합니다'}
                  </span>
                  <ExternalLink className="h-3 w-3 shrink-0" strokeWidth={1.8} />
                </a>
              )}
            </div>
          </div>

          <div className="flex min-w-0 shrink-0 items-center gap-1 sm:gap-2">
            {/* Language Switcher: Desktop segmented KR | EN + Mobile 1-tap toggle */}
            <div
              role="group"
              aria-label={isEn ? 'Language switcher' : '언어 전환'}
              className="hidden shrink-0 items-center rounded-lg border border-white/[0.12] bg-[#111114] p-0.5 sm:inline-flex"
            >
              <Globe className="ml-1.5 mr-1 h-3.5 w-3.5 shrink-0 text-zinc-400" strokeWidth={1.8} />
              <button
                type="button"
                onClick={() => setLang('ko')}
                aria-pressed={lang === 'ko'}
                className={`cursor-pointer whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-bold transition ${
                  lang === 'ko'
                    ? 'bg-[#1ed760] text-[#09090b]'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                KR
              </button>
              <button
                type="button"
                onClick={() => setLang('en')}
                aria-pressed={lang === 'en'}
                className={`cursor-pointer whitespace-nowrap rounded-md px-2 py-1 text-[11px] font-bold transition ${
                  lang === 'en'
                    ? 'bg-[#1ed760] text-[#09090b]'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                EN
              </button>
            </div>
            <button
              type="button"
              onClick={toggleLang}
              aria-label={isEn ? 'Switch to Korean' : 'Switch to English'}
              title={isEn ? '한국어로 전환' : 'Switch to English'}
              className="inline-flex shrink-0 cursor-pointer items-center justify-center whitespace-nowrap rounded-lg border border-white/[0.12] bg-[#111114] px-2 py-1.5 text-[11px] font-bold text-zinc-200 transition hover:border-[#1ed760]/45 hover:text-[#1ed760] sm:hidden"
            >
              <span>{isEn ? 'KR' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={() => setWhatsNewOpen(true)}
              title={isEn ? "KKIRI What's New & Updates" : 'KKIRI 새소식 및 업데이트 안내'}
              aria-label={isEn ? "What's New" : '새소식'}
              className={`relative flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border bg-[#111114] px-2 py-1.5 text-[12px] font-medium transition sm:px-2.5 ${
                hasUnreadNews
                  ? 'border-[#1ed760]/45 text-zinc-100 hover:border-[#1ed760]/70 hover:text-white'
                  : 'border-white/[0.08] text-zinc-200 hover:border-[#1ed760]/40 hover:text-white'
              }`}
            >
              <Bell className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" strokeWidth={1.8} />
              <span className="hidden sm:inline">{isEn ? 'News' : '새소식'}</span>
              {hasUnreadNews && (
                <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={openMissionsModal}
              title={isEn ? "Today's Missions & Daily Pass" : '오늘의 미션 & 일일 패스'}
              aria-label={isEn ? "Today's Missions" : '오늘의 미션'}
              className="relative hidden shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#111114] px-2.5 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:border-[#1ed760]/40 hover:text-white sm:flex"
            >
              <Gift className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" strokeWidth={1.8} />
              <span>{isEn ? 'Missions' : '오늘의 미션'}</span>
              {user && (economy?.remaining_missions_count ?? 0) > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" />
              )}
            </button>

            <button
              type="button"
              onClick={openMissionsModal}
              title={
                isEn
                  ? 'Mission Shells & Daily Missions (max 20 · expires 30 days after earn)'
                  : '미션 조개 · 오늘의 미션 (최대 20개 · 30일 순차 소멸)'
              }
              aria-label={isEn ? 'Mission Shells & Missions' : '미션 조개 및 오늘의 미션'}
              className="relative flex shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#111114] px-2 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:border-[#1ed760]/40 sm:px-2.5"
            >
              <KkiriShellIcon className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" strokeWidth={1.8} />
              {user && (
                <span className="font-mono-code text-[12px] font-semibold">
                  {economy ? (
                    `${economy.mission_shells}/${economy.max_shells ?? 20}`
                  ) : (
                    <span className="animate-pulse text-zinc-500">--/20</span>
                  )}
                </span>
              )}
              {user && (economy?.remaining_missions_count ?? 0) > 0 && (
                <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760] sm:hidden" aria-hidden="true" />
              )}
            </button>

            {user ? (
              <>
                <button
                  type="button"
                  onClick={() => go('/mypage')}
                  title={isEn ? 'My · Support' : '마이 · 고객지원'}
                  aria-label={isEn ? 'My · Support' : '마이 · 고객지원'}
                  className={`relative flex shrink-0 items-center justify-center rounded-lg border p-1.5 transition md:hidden ${
                    activeTab === 'mypage'
                      ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#1ed760]'
                      : 'border-white/[0.08] bg-[#111114] text-zinc-200 hover:border-[#1ed760]/40 hover:text-white'
                  }`}
                >
                  <User className="h-4 w-4" strokeWidth={1.8} />
                  <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[#1ed760]" />
                </button>

                <div className="hidden items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#111114] py-1 pl-2.5 pr-1.5 text-[12px] md:flex">
                  {economy?.is_admin && (
                    <span
                      title={isEn ? 'Admin Account (Unlimited)' : '관리자 계정 (전체 기능 무제한 · 조개 미차감)'}
                      className="rounded border border-[#1ed760]/45 bg-[#1ed760]/15 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-[#4ade80]"
                    >
                      ADMIN
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => go('/mypage')}
                    className="max-w-[130px] truncate text-zinc-200 hover:text-white"
                    title={user.email || (isEn ? 'My Account' : '내 계정')}
                  >
                    {String(
                      user.user_metadata?.display_name ||
                        user.user_metadata?.full_name ||
                        user.email?.split('@')[0] ||
                        (isEn ? 'Account' : '내 계정'),
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={requestSignOut}
                    title={isEn ? 'Sign Out' : '로그아웃'}
                    aria-label={isEn ? 'Sign Out' : '로그아웃'}
                    className="rounded p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
                  >
                    <LogOut className="h-3.5 w-3.5" strokeWidth={1.7} />
                  </button>
                </div>
              </>
            ) : (
              <div className="flex shrink-0 items-center gap-1 sm:gap-1.5">
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#1ed760] px-2 py-1.5 text-[11.5px] font-semibold text-[#09090b] transition hover:brightness-105 sm:gap-1.5 sm:px-3 sm:text-[12px]"
                >
                  <LogIn className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
                  <span>{isEn ? 'Sign In' : '로그인'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => go('/mypage')}
                  title={isEn ? 'My · Support' : '마이 · 고객지원'}
                  aria-label={isEn ? 'My · Support' : '마이 · 고객지원'}
                  className={`flex shrink-0 items-center justify-center rounded-lg border p-1.5 transition md:hidden ${
                    activeTab === 'mypage'
                      ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#1ed760]'
                      : 'border-white/[0.08] bg-[#111114] text-zinc-200 hover:border-[#1ed760]/40 hover:text-white'
                  }`}
                >
                  <User className="h-4 w-4" strokeWidth={1.8} />
                </button>
              </div>
            )}
          </div>
        </header>

        {/* Non-Korean browser suggestion ribbon (only shown when browser is non-KO & user hasn't picked a language yet) */}
        {showEnBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#1ed760]/25 bg-[#101c15] px-3 py-2 text-[12px] text-zinc-200 sm:px-6 lg:px-8">
            <div className="flex items-center gap-2">
              <Globe className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" strokeWidth={1.9} />
              <span>English version is available for KKIRI Studio &amp; Hub.</span>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={() => setLang('en')}
                className="cursor-pointer whitespace-nowrap rounded-md bg-[#1ed760] px-2.5 py-1 text-[11.5px] font-bold text-[#09090b] transition hover:brightness-105"
              >
                Switch to English
              </button>
              <button
                type="button"
                onClick={dismissEnBanner}
                aria-label="Dismiss English banner"
                className="rounded p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Viewport Area */}
        <main
          className={`min-h-0 flex-1 ${
            activePlayerTrack
              ? activeTab === 'release'
                ? 'pb-[136px] md:pb-0'
                : 'pb-[136px] md:pb-16'
              : activeTab === 'release'
                ? 'pb-[72px] md:pb-0'
                : 'pb-[72px] md:pb-0'
          }`}
        >
          {activeTab === 'home' && (
            <ErrorBoundary sectionName={isEn ? 'Home' : '홈'} onGoHome={() => go('/')}>
              <HomeDashboard onOpenSupportBot={openSupportBot} />
            </ErrorBoundary>
          )}
          {activeTab === 'community' && (
            <ErrorBoundary sectionName={isEn ? 'Community' : '커뮤니티'} onGoHome={() => go('/')}>
              <Suspense fallback={<StudioFallback label={isEn ? 'Community' : '커뮤니티'} isEn={isEn} />}>
                <CommunityView />
              </Suspense>
            </ErrorBoundary>
          )}
          {activeTab === 'mypage' && (
            <ErrorBoundary sectionName={isEn ? 'My Page' : '마이페이지'} onGoHome={() => go('/')}>
              <Suspense fallback={<StudioFallback label={isEn ? 'My Page' : '마이페이지'} isEn={isEn} />}>
                <MyPageView onOpenSupportBot={openSupportBot} />
              </Suspense>
            </ErrorBoundary>
          )}

          {/* Non-destructive Mounts for Studio/Creative and Release */}
          {mountedHeavy.studio && (
            <div className={activeTab === 'studio' || activeTab === 'creative' ? 'block' : 'hidden'}>
              <ErrorBoundary
                sectionName={
                  activeTab === 'creative'
                    ? isEn ? 'Creative' : '크리에이티브'
                    : isEn ? 'Studio' : '스튜디오'
                }
                onGoHome={() => go('/')}
              >
                <Suspense
                  fallback={
                    <StudioFallback
                      label={
                        activeTab === 'creative'
                          ? isEn ? 'Creative' : '크리에이티브'
                          : isEn ? 'Studio' : '스튜디오'
                      }
                      isEn={isEn}
                    />
                  }
                >
                  <AiStudioRoot
                    enableExitGuard={false}
                    hubEmbedded={true}
                    hubWorkspace={activeTab === 'creative' ? 'creative' : 'studio'}
                    hubRequestedTab={new URLSearchParams(location.search).get('tab')}
                    hubLocationKey={`${location.pathname}${location.search}`}
                    onRequestHubAuth={openAuthModal}
                    onNavigateHub={go}
                    pipelinePendingCount={pendingCount}
                  />
                </Suspense>
              </ErrorBoundary>
            </div>
          )}

          {mountedHeavy.release && (
            <div className={activeTab === 'release' ? 'block h-full' : 'hidden'}>
              <ErrorBoundary sectionName={isEn ? 'Release' : '릴리즈 · 발매'} onGoHome={() => go('/')}>
                <Suspense fallback={<StudioFallback label={isEn ? 'Release' : '릴리즈 · 발매'} isEn={isEn} />}>
                  <ReleaseWorkspaceRoot />
                </Suspense>
              </ErrorBoundary>
            </div>
          )}
        </main>
      </div>

      {/* Persistent Global Player Bar */}
      <GlobalPlayerBar sidebarCollapsed={sidebarCollapsed} />

      {/* Mobile Bottom Navigation (5 core tabs; My/Support moved to top-right profile icon) */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-white/[0.08] bg-[#111114]/95 backdrop-blur-md md:hidden"
        aria-label={isEn ? 'Mobile navigation' : '모바일 하단 메뉴'}
      >
        {MOBILE_NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => go(item.path)}
              onTouchStart={() => prefetchTab(item.id)}
              className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2 text-[10px] font-medium tracking-tight whitespace-nowrap transition ${
                isActive ? 'text-[#1ed760]' : 'text-zinc-400'
              }`}
            >
              <div className="relative">
                <Icon className="h-4 w-4" strokeWidth={1.7} />
                {item.id === 'release' && pendingCount > 0 && (
                  <span className="absolute -right-1.5 -top-1 h-2 w-2 rounded-full bg-[#1ed760]" />
                )}
              </div>
              <span className="max-w-full truncate">{isEn ? item.shortEn : item.shortKo}</span>
            </button>
          );
        })}
      </nav>

      {/* Cmd + K Command Palette */}
      {cmdOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 px-4 pt-[14vh] backdrop-blur-xs"
          onClick={() => setCmdOpen(false)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-xl border border-white/[0.12] bg-[#111114] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <Command label={isEn ? 'KKIRI Command Palette' : 'KKIRI 통합 커맨드 팔레트'}>
              <div className="flex items-center gap-2 border-b border-white/[0.08] px-3.5 py-2.5">
                <Search className="h-4 w-4 text-zinc-500" strokeWidth={1.7} />
                <Command.Input
                  autoFocus
                  placeholder={
                    isEn
                      ? 'Search workspaces (e.g., Studio, Release, Community)'
                      : '이동할 메뉴나 기능을 검색하세요 (예: 스튜디오, 릴리즈, 커뮤니티)'
                  }
                  className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                />
              </div>
              <Command.List className="max-h-[300px] overflow-y-auto p-2">
                <Command.Empty className="py-6 text-center text-[12.5px] text-zinc-500">
                  {isEn ? 'No matching workspace found.' : '일치하는 메뉴가 없습니다.'}
                </Command.Empty>
                <Command.Group heading={isEn ? 'Go to Workspace' : '워크스페이스 이동'}>
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const itemLabel = isEn ? item.labelEn : item.labelKo;
                    const itemSubtitle = isEn ? item.subtitleEn : item.subtitleKo;
                    return (
                      <Command.Item
                        key={item.id}
                        value={`${item.labelKo} ${item.labelEn} ${item.subtitleKo} ${item.subtitleEn}`}
                        onSelect={() => go(item.path)}
                        className="flex items-center justify-between px-3 py-2 text-[13px] text-zinc-200"
                      >
                        <div className="flex items-center gap-2.5">
                          <Icon className="h-4 w-4 text-zinc-400" strokeWidth={1.7} />
                          <span>{itemLabel}</span>
                        </div>
                        <span className="text-[11px] text-zinc-500">{itemSubtitle}</span>
                      </Command.Item>
                    );
                  })}
                  <Command.Item
                    value="끼리 매니저 챗봇 도우미 가이드 봇 Kkiri Manager Help Support FAQ"
                    onSelect={() => openSupportBot()}
                    className="flex items-center justify-between px-3 py-2 text-[13px] text-zinc-200"
                  >
                    <div className="flex items-center gap-2.5">
                      <img
                        src={KKIRI_BOT_HELPER_FACE_IMG}
                        alt="Kkiri Manager"
                        className="h-5 w-5 rounded-full object-cover"
                      />
                      <span>{isEn ? 'Open Kkiri Manager' : '끼리 매니저 열기'}</span>
                    </div>
                    <span className="text-[11px] text-zinc-500">
                      {isEn ? 'Guides · Passes · Policies' : '가이드 · 패스 · 정책 질문'}
                    </span>
                  </Command.Item>
                </Command.Group>
              </Command.List>
            </Command>
          </div>
        </div>
      )}
      <WhatsNewHubModal
        isOpen={whatsNewOpen}
        onClose={() => {
          setWhatsNewOpen(false);
          setHasUnreadNews(hasUnreadHubUpdate());
        }}
      />
      <SupportBotDrawer
        open={supportBotOpen}
        onClose={() => setSupportBotOpen(false)}
        initialQuestion={supportBotInitialQ}
        onConsumeInitialQuestion={() => setSupportBotInitialQ(null)}
        initialChipId={supportBotInitialChipId}
        onConsumeInitialChip={() => setSupportBotInitialChipId(null)}
        onNavigate={go}
      />
    </div>
  );
}
