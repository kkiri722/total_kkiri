import React, { useState, useEffect, useRef, Suspense, lazy } from 'react';
import { API_BASE_URL } from './utils/studioConstants';
import { lazyWithRetry } from '../../shared/utils/lazyWithRetry';
const SingleAnalyzer = lazyWithRetry(() => import('./components/SingleAnalyzer'));
const AiMixingStudio = lazy(() => import('./components/AiMixingStudio'));
const RhymeChecker = lazy(() => import('./components/RhymeChecker'));
const TitleSelector = lazy(() => import('./components/TitleSelector'));
const MasteringStudio = lazy(() => import('./components/MasteringStudio'));
const AlbumCoverStudio = lazy(() => import('./components/AlbumCoverStudio'));
const PhotoCoverEditor = lazyWithRetry(() => import('./components/PhotoCoverEditor'));
const AuthModal = lazy(() => import('./components/AuthModal'));
const WhatsNewModal = lazy(() => import('./components/WhatsNewModal'));
const ShellShopModal = lazy(() => import('./components/ShellShopModal'));
import { supabase, getFreshAccessToken } from './supabaseClient';
import { useHubEconomy } from '../../shared/economy/HubEconomyContext';
import { useLanguage } from '../../shared/i18n/LanguageContext';
import { setStoredLang } from './utils/i18n';
import { isPlayBillingPlatform, recoverUnconsumedPlayPurchases } from './utils/playBilling';
import {
  HISTORY_STORAGE_KEY,
  MAX_HISTORY_ITEMS,
  formatHistoryDateLabel,
  extractMetrics,
  findBestPreviousMatch,
} from './utils/historyGrowth';
import { mergeLocalAndCloudHistory } from '../../shared/studioHistorySync';
import {
  STANDALONE_CHANGELOG_STORAGE_KEY,
  hasUnreadStandaloneChangelog,
} from './changelogConfig';
import '../../styles/ai-legacy.css';

const MASCOT_URL = "/icon-192.png";
const KAKAO_OPENCHAT_URL = "https://open.kakao.com/me/kkiriai";
const ENABLE_AUTO_MASTER_PREWARM = false;
const MAX_PREWARM_FILE_BYTES = 15 * 1024 * 1024;

function makeMasterTrackKey(file, hl) {
  if (!(file instanceof File)) return '';
  return `${file.name}::${file.size}::${file.lastModified}::${hl ?? ''}`;
}

const FAQ_ITEMS_KO = [
  {
    id: 'q1',
    q: 'Q1. 업로드한 내 미발매 음원이 외부에 유출되거나 AI 학습에 쓰이지 않나요?',
    a: '절대 안심하세요! 업로드하신 음원은 분석·보정·마스터링 처리 직후 서버에서 즉시 영구 삭제(Zero-Retention)되며, 어떠한 경우에도 외부에 공개되거나 AI 모델 학습에 활용되지 않습니다.',
  },
  {
    id: 'q2',
    q: 'Q2. RELEASE SCORE(발매 완성도 점수)는 어떤 기준으로 계산되나요?',
    a: '아티스트 인지도나 마케팅 거품을 배제하고, 스튜디오 음향 완성도(70%: 48kHz DSP + CLAP)와 곡의 작곡·편곡 구조 참고 지표(30%: Spotify 인기도 기반)에 월간 차트 실측 기준선 보정을 결합해 산출합니다. (다중 비교 타이틀곡 선정은 55:45 비중으로 동작합니다.)',
  },
  {
    id: 'q3',
    q: 'Q3. 음악 파일을 올렸는데 분석이 안 되거나 비음악 안내가 떠요.',
    a: '쾌적한 분석을 위해 곡 길이 최대 6분 · 용량 80MB 이하의 .mp3, .wav, .m4a, .flac 파일을 지원합니다. 80MB를 초과하는 초고용량 WAV 파일은 MP3(320kbps)로 변환해 올려주시고, 악기 반주나 멜로디가 없는 통화 녹음·단순 음성 메모는 AI가 자동으로 필터링합니다. (서버가 절전 상태에서 깨어나는 첫 분석에는 10~20초가 걸릴 수 있습니다.)',
  },
  {
    id: 'q4',
    q: 'Q4. 같은 곡인데 보정/믹싱을 수정해서 다시 올리면 점수가 바뀌나요?',
    a: "네! 사운드 처방전이나 AI 사운드 보정 탭에 맞춰 보컬 밸런스, 저역대 정리, 전체 음압을 다듬은 뒤 재업로드하시면 '사운드 완성도' 점수와 RELEASE SCORE가 실제로 반영·상승하는 것을 확인하실 수 있습니다.",
  },
  {
    id: 'q5',
    q: 'Q5. 🐚 미션 조개와 일일 무료 패스는 어떻게 모으고 사용하나요?',
    a: 'KKIRI는 별도 유료 결제 없는 100% 무료 서비스로 운영됩니다. 로그인 시 매일 0시(KST)마다 1곡 분석 10회 · AI 마스터링 1회(1곡 분석 미션 완료 시 +1회 추가) · Deep Coach 1회 무료 패스와 AI 사운드 보정 30초 A/B(일 6회)가 리셋되며, AI 마스터링 30초 A/B · 라임 체커는 무제한 무료입니다. 상단 [오늘의 미션]에서 출석(3일 +2 · 7일 +4)과 스튜디오 활동으로 미션 조개를 최대 20개까지 모을 수 있고(지급분별 30일 순차 만료), 조개는 AI 보정 24-bit WAV 저장(🐚 2개) · AI 마스터링 추가 저장(🐚 2개) · Deep Coach 추가 이용(🐚 3개, 일 최대 3회)에 사용됩니다.',
  },
];

const FAQ_ITEMS_EN = [
  {
    id: 'q1',
    q: 'Q1. Could my unreleased demo leak or be used to train AI models?',
    a: 'Never. Uploaded audio is permanently deleted from our servers immediately after analysis, sound polish, or mastering (Zero-Retention) and is never shared externally or used to train AI models.',
  },
  {
    id: 'q2',
    q: 'Q2. How is the RELEASE SCORE calculated?',
    a: 'Stripping out fame or marketing bias, RELEASE SCORE combines 70% studio sound polish (48kHz DSP + LAION-CLAP) with 30% songwriting & arrangement structure reference (Spotify popularity baseline) plus monthly real-chart alignment. (Multi-track Title Picker uses 55:45 weighting on kkiriplug.com.)',
  },
  {
    id: 'q3',
    q: 'Q3. My audio file fails to analyze or triggers a Non-Music notice.',
    a: 'We support .mp3, .wav, .m4a, and .flac files up to 6 minutes and 80MB. Convert WAV files over 80MB to 320kbps MP3 before uploading. Non-musical recordings without instruments or melody (phone calls, voice memos) are automatically filtered out. (Cold-start server wakeups on the first run may take 10–20 seconds.)',
  },
  {
    id: 'q4',
    q: 'Q4. Will my score improve if I revise the mix and re-upload the same song?',
    a: 'Yes! Once you refine vocal balance, low-end mud, and master loudness following AI Sound Doctor or AI Sound Polish and re-upload, both your Mixing & Sound Quality score and RELEASE SCORE will reflect the upgrade.',
  },
  {
    id: 'q5',
    q: 'Q5. How do Daily Passes & 🐚 Mission Shells work?',
    a: "KKIRI runs 100% free with no paid billing. Every day at 00:00 KST, signed-in accounts receive 10 Single Track Scans, 1 AI Mastering export (+1 bonus via the Track Scan mission), 1 Deep Coach run, and 6 AI Sound Polish 30s A/B auditions. AI Mastering 30s A/B and Rhyme Checker are always unlimited free. Earn up to 20 Mission Shells (30-day rolling FIFO expiry) via attendance streaks (3d +2, 7d +4) and Today's Missions to unlock AI Sound Polish 24-bit WAV (2 🐚), extra AI Mastering exports (2 🐚), and extra Deep Coach runs (3 🐚, max 3/day).",
  },
];

const GUIDE_STEPS_KO = [
  {
    id: 'single',
    tab: 'single',
    title: 'STEP 1 · 1곡 정밀 분석 & 사운드 닥터 / Deep Coach',
    bullets: [
      '음원을 업로드하면 RELEASE SCORE(발매 완성도 점수)와 프로 스튜디오 음향 계측, 하이라이트·숏폼 킬링파트를 무료로 분석합니다.',
      "결과 화면의 무료 'AI 사운드 닥터'가 핵심 개선 포인트를 1줄씩 짚어주며, 실측 기반 믹싱·마스터링 정밀 파라미터 처방과 하이라이트 청음 코멘트는 'Deep Coach'에서 받아보세요. (로그인 일 1회 무료 · 추가 🐚 3개, 일 최대 3회)",
      '우측 상단 [리포트 카드 저장 (PNG)] 버튼으로 인스타 스토리용 인증 카드를 소장할 수 있습니다.',
    ],
  },
  {
    id: 'mixing',
    tab: 'mixing',
    title: 'STEP 2 · AI 사운드 보정 (원클릭 음질 정리)',
    bullets: [
      '1곡 분석 결과와 연동해 먹먹한 저중역, 보컬 묻힘, 날카로운 치찰음을 3단계 강도(원곡 보존·표준·적극)로 30초 동일 음량 A/B 비교(로그인 일 6회 무료)해 보세요.',
      '마음에 들면 24-bit 무손실 WAV로 저장(🐚 2개)하거나 곧바로 AI 마스터링 단계로 이어서 마무리할 수 있습니다.',
    ],
  },
  {
    id: 'master',
    tab: 'master',
    title: 'STEP 3 · AI 마스터링 (KKIRI MASTER)',
    bullets: [
      '밸런스·펀치·선명 3가지 질감과 3단계 음압 강도를 고르고 하이라이트 30초 Before/After A/B 비교를 먼저 들어보세요.',
      '귀로 직접 듣고 마음에 들 때만 풀버전 MP3 320k 또는 무손실 WAV 48kHz를 다운로드하세요. (로그인 시 일 1회 무료 · 1곡 분석 미션 완료 시 +1회 추가 · 추가 추출 MP3/WAV 모두 🐚 2개)',
    ],
  },
  {
    id: 'rhyme',
    tab: 'rhyme',
    title: 'STEP 4 · AI 데모 라임 코라이터',
    bullets: [
      '최대 16마디(1절 분량) 가사를 붙여넣으면 실시간 라임 맵과 자연스러운 라임 단어 추천을 무료로 받아볼 수 있습니다.',
      '타이틀 선정·앨범 커버·발매 자동화는 웹 허브(kkiriplug.com)에서 이어서 이용할 수 있습니다.',
    ],
  },
];

const GUIDE_STEPS_EN = [
  {
    id: 'single',
    tab: 'single',
    title: 'STEP 1 · Single Track Analysis, Sound Doctor & Deep Coach',
    bullets: [
      'Upload a track for free Dual-Brain Hit scoring, Pro Studio audio metering, highlight & short-form hook tracking.',
      'Get free 1-line improvement takeaways from AI Sound Doctor, or unlock Deep Coach (1 free/day · extra 3 🐚, max 3/day) for highlight ear audition, timestamp notes, and calibrated DAW knob prescriptions.',
      'Export a shareable studio card via [Save Report Card (PNG)].',
    ],
  },
  {
    id: 'mixing',
    tab: 'mixing',
    title: 'STEP 2 · AI Sound Polish (Clean & Clarify)',
    bullets: [
      'Automatically tame low-mid mud, vocal masking, and harsh sibilance across Preserve, Balanced, and Rescue intensities with loudness-matched 30s A/B (6 free/day signed-in).',
      'Export full-track 24-bit lossless WAV (2 🐚) or send straight into AI Mastering for release loudness.',
    ],
  },
  {
    id: 'master',
    tab: 'master',
    title: 'STEP 3 · KKIRI MASTER (AI Mastering)',
    bullets: [
      'Audition 30-second Before / After A/B masters across Balanced, Punch, and Bright characters with 3 loudness intensities.',
      'Export full-track 320kbps MP3 or 48kHz lossless WAV only when your ears love the result (1 free export/day +1 bonus via Track Scan mission · extra MP3/WAV 2 🐚).',
    ],
  },
  {
    id: 'rhyme',
    tab: 'rhyme',
    title: 'STEP 4 · AI Demo Rhyme Co-Writer',
    bullets: [
      'Paste up to 16 bars (1 full verse) of demo lyrics to map live rhyme flows and discover tighter rhyme words.',
      'Title Picker, Cover Art Studio, and Release tools are available on our web hub at kkiriplug.com.',
    ],
  },
];

const STUDIO_WORKSPACE_TABS = ['single', 'mixing', 'master'];
const CREATIVE_WORKSPACE_TABS = ['photo-cover', 'cover', 'title', 'rhyme'];
const STANDALONE_TABS = ['single', 'mixing', 'master', 'rhyme'];

function normalizeStandaloneTab(tab) {
  const mapped = tab === 'polish' ? 'mixing' : tab;
  return STANDALONE_TABS.includes(mapped) ? mapped : 'single';
}

/**
 * @param {{
 *   enableExitGuard?: boolean,
 *   hubEmbedded?: boolean,
 *   hubWorkspace?: 'studio' | 'creative',
 *   hubRequestedTab?: string | null,
 *   hubLocationKey?: string,
 *   onRequestHubAuth?: (() => void) | null,
 *   onNavigateHub?: ((path: string) => void) | null,
 *   pipelinePendingCount?: number,
 * }} [props]
 */
export default function AiStudioRoot({
  enableExitGuard = false,
  hubEmbedded = false,
  hubWorkspace = 'studio',
  hubRequestedTab = null,
  hubLocationKey = '',
  onRequestHubAuth = null,
  onNavigateHub = null,
  pipelinePendingCount = 0,
} = {}) {
  const [user, setUser] = useState(null);
  const [wallet, setWallet] = useState(null);
  const [shellToast, setShellToast] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [hubSyncDialog, setHubSyncDialog] = useState(null);
  const requestStudioLogin = () => {
    if (hubEmbedded && typeof onRequestHubAuth === 'function') {
      onRequestHubAuth();
      return;
    }
    setHubSyncDialog('login');
  };
  const requestStudioLogout = () => setHubSyncDialog('logout');
  const { isHubEconomyActive, economy: hubEconomy, openMissionsModal, refreshEconomy } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const isUnifiedEconomyReady = !useUnifiedEconomy || hubEconomy !== null;
  const unifiedShells = useUnifiedEconomy ? Number(hubEconomy?.mission_shells ?? 0) : Number(wallet?.tokens ?? 0);
  const unifiedMaxShells = Number(hubEconomy?.max_shells ?? 20);
  const [shellShopOpen, setShellShopOpen] = useState(false);
  const [shellShopHint, setShellShopHint] = useState(null);
  const [studioSubTab, setStudioSubTab] = useState(() => {
    if (hubEmbedded && STUDIO_WORKSPACE_TABS.includes(hubRequestedTab)) {
      return hubRequestedTab;
    }
    try {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (STUDIO_WORKSPACE_TABS.includes(tab)) return tab;
    } catch { /* ignore */ }
    return 'single';
  });
  const [creativeSubTab, setCreativeSubTab] = useState(() => {
    if (hubEmbedded && CREATIVE_WORKSPACE_TABS.includes(hubRequestedTab)) {
      return hubRequestedTab;
    }
    try {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (CREATIVE_WORKSPACE_TABS.includes(tab)) return tab;
    } catch { /* ignore */ }
    return 'photo-cover';
  });
  const [standaloneTab, setStandaloneTab] = useState(() => {
    try {
      const tab = new URLSearchParams(window.location.search).get('tab');
      if (tab) {
        return normalizeStandaloneTab(tab);
      }
    } catch {
      // ignore invalid URLSearchParams
    }
    return 'single';
  });
  const activeStudioTab = hubEmbedded
    ? (hubWorkspace === 'creative' ? creativeSubTab : studioSubTab)
    : standaloneTab;
  const activeStudioTabRef = useRef(activeStudioTab);
  useEffect(() => {
    activeStudioTabRef.current = activeStudioTab;
  }, [activeStudioTab]);
  const [visitedTabs, setVisitedTabs] = useState(() => ({
    single: true,
    ...(hubEmbedded ? { 'photo-cover': true } : {}),
    ...(hubRequestedTab ? { [hubRequestedTab]: true } : {}),
  }));

  useEffect(() => {
    if (!hubEmbedded) return;
    if (hubWorkspace === 'studio' && STUDIO_WORKSPACE_TABS.includes(hubRequestedTab)) {
      setStudioSubTab(hubRequestedTab);
      setVisitedTabs((prev) => (prev[hubRequestedTab] ? prev : { ...prev, [hubRequestedTab]: true }));
    } else if (hubWorkspace === 'creative' && CREATIVE_WORKSPACE_TABS.includes(hubRequestedTab)) {
      setCreativeSubTab(hubRequestedTab);
      setVisitedTabs((prev) => (prev[hubRequestedTab] ? prev : { ...prev, [hubRequestedTab]: true }));
    }
  }, [hubEmbedded, hubWorkspace, hubRequestedTab, hubLocationKey]);

  useEffect(() => {
    setVisitedTabs((prev) => (prev[activeStudioTab] ? prev : { ...prev, [activeStudioTab]: true }));
  }, [activeStudioTab]);

  useEffect(() => {
    if (hubEmbedded) return undefined;
    const onTabSwitch = (ev) => {
      const nextTab = normalizeStandaloneTab(ev?.detail);
      setStandaloneTab(nextTab);
      setVisitedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
    };
    window.addEventListener('kkiri:studio-tab', onTabSwitch);
    return () => window.removeEventListener('kkiri:studio-tab', onTabSwitch);
  }, [hubEmbedded]);

  const setActiveStudioTab = (nextTab) => {
    if (!hubEmbedded) {
      const targetTab = normalizeStandaloneTab(nextTab);
      setVisitedTabs((prev) => (prev[targetTab] ? prev : { ...prev, [targetTab]: true }));
      setStandaloneTab(targetTab);
      return;
    }
    setVisitedTabs((prev) => (prev[nextTab] ? prev : { ...prev, [nextTab]: true }));
    if (CREATIVE_WORKSPACE_TABS.includes(nextTab)) {
      setCreativeSubTab(nextTab);
      if (hubWorkspace !== 'creative') {
        onNavigateHub?.(`/creative?tab=${nextTab}`);
      }
      return;
    }
    if (STUDIO_WORKSPACE_TABS.includes(nextTab)) {
      setStudioSubTab(nextTab);
      if (hubWorkspace !== 'studio') {
        onNavigateHub?.(`/studio${nextTab === 'single' ? '' : `?tab=${nextTab}`}`);
      }
    }
  };
  const [singleViewStep, setSingleViewStep] = useState('input');
  const [whatsNewOpen, setWhatsNewOpen] = useState(false);
  const [hasUnreadStandaloneNews, setHasUnreadStandaloneNews] = useState(
    () => !hubEmbedded && hasUnreadStandaloneChangelog(),
  );
  const [isReturningStandaloneUser] = useState(() => {
    if (hubEmbedded) return false;
    try {
      const hasDismissed = Boolean(localStorage.getItem(STANDALONE_CHANGELOG_STORAGE_KEY));
      const savedHist = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
      return hasDismissed || (Array.isArray(savedHist) && savedHist.length > 0);
    } catch {
      return false;
    }
  });
  const [myPageOpen, setMyPageOpen] = useState(false);
  const [myPageView, setMyPageView] = useState('home');
  const [showMyPageEngSpec, setShowMyPageEngSpec] = useState(false);
  const [openFaqId, setOpenFaqId] = useState('q1');
  const [copyNotice, setCopyNotice] = useState('');
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteAccountChecked, setDeleteAccountChecked] = useState(false);
  const [deleteAccountLoading, setDeleteAccountLoading] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState('');
  const [exitModalOpen, setExitModalOpen] = useState(false);
  const [welcomeModal, setWelcomeModal] = useState(null);
  const [pendingTrackAction, setPendingTrackAction] = useState(null);
  const [masterIncomingTrack, setMasterIncomingTrack] = useState(null);
  const [mixIncomingTrack, setMixIncomingTrack] = useState(null);
  const [latestAnalysisPayload, setLatestAnalysisPayload] = useState(null);
  const [latestAnalyzedTrack, setLatestAnalyzedTrack] = useState(null);
  const [coverIncomingTrack, setCoverIncomingTrack] = useState(null);
  const [photoCoverIncoming, setPhotoCoverIncoming] = useState(null);
  const [singleStepDone, setSingleStepDone] = useState(false);
  const [masterStepDone, setMasterStepDone] = useState(false);
  const [prewarmedMaster, setPrewarmedMaster] = useState(null);
  const prewarmTimerRef = useRef(null);
  const prewarmAbortRef = useRef(null);

  const cancelMasterPrewarm = () => {
    if (prewarmTimerRef.current) {
      clearTimeout(prewarmTimerRef.current);
      prewarmTimerRef.current = null;
    }
    if (prewarmAbortRef.current) {
      prewarmAbortRef.current.abort();
      prewarmAbortRef.current = null;
    }
    setPrewarmedMaster((prev) =>
      prev && prev.status === 'loading' ? { ...prev, status: 'idle' } : prev
    );
  };

  useEffect(() => {
    return () => {
      if (prewarmTimerRef.current) clearTimeout(prewarmTimerRef.current);
      if (prewarmAbortRef.current) prewarmAbortRef.current.abort();
    };
  }, []);

  const handleTrackAnalyzed = (trackPayload) => {
    setSingleStepDone(true);
    cancelMasterPrewarm();
    if (trackPayload?.analysisResult) {
      setLatestAnalysisPayload(trackPayload.analysisResult);
    }

    const targetFile = trackPayload?.file;
    if (!(targetFile instanceof File)) return;

    const hl = trackPayload?.highlightOffset ?? null;
    const masterPid = trackPayload?.masterPreviewId || '';
    const fileKey = makeMasterTrackKey(targetFile, hl);
    setLatestAnalyzedTrack({
      fileKey,
      file: targetFile,
      fileName: trackPayload.fileName || targetFile.name,
      highlightOffset: hl,
      masterPreviewId: masterPid,
      analysisResult: trackPayload?.analysisResult || null,
      ts: Date.now(),
    });
    const shouldPrewarm = ENABLE_AUTO_MASTER_PREWARM && (Boolean(masterPid) || targetFile.size <= MAX_PREWARM_FILE_BYTES);

    if (!ENABLE_AUTO_MASTER_PREWARM) {
      setPrewarmedMaster(null);
      return;
    }

    setPrewarmedMaster({
      fileKey,
      file: targetFile,
      fileName: trackPayload.fileName || targetFile.name,
      highlightOffset: hl,
      masterPreviewId: masterPid,
      style: 'balanced',
      intensity: 'standard',
      status: shouldPrewarm ? 'loading' : 'idle',
      previewData: null,
      ts: Date.now(),
    });

    if (!shouldPrewarm) return;

    prewarmTimerRef.current = setTimeout(async () => {
      prewarmTimerRef.current = null;
      if (activeStudioTabRef.current !== 'single') {
        setPrewarmedMaster((prev) =>
          prev?.fileKey === fileKey && prev.status === 'loading' ? { ...prev, status: 'idle' } : prev
        );
        return;
      }
      const ctrl = new AbortController();
      prewarmAbortRef.current = ctrl;

      const sendPrewarm = async (usePid) => {
        const fd = new FormData();
        fd.append('style', 'balanced');
        fd.append('intensity', 'standard');
        if (usePid && masterPid) {
          fd.append('preview_id', masterPid);
        } else {
          fd.append('file', targetFile);
          if (hl !== null && hl !== undefined && Number.isFinite(Number(hl))) {
            fd.append('highlight_offset', String(hl));
          }
        }
        return fetch(`${API_BASE_URL}/api/master-preview`, {
          method: 'POST',
          body: fd,
          signal: ctrl.signal,
        });
      };

      try {
        let res = await sendPrewarm(Boolean(masterPid));
        if (masterPid && res.status === 404 && targetFile.size <= MAX_PREWARM_FILE_BYTES) {
          res = await sendPrewarm(false);
        }
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) {
          throw new Error('prewarm_failed');
        }
        setPrewarmedMaster((prev) =>
          prev?.fileKey === fileKey
            ? { ...prev, status: 'ready', previewData: data, masterPreviewId: data.preview_id || masterPid }
            : prev
        );
      } catch (err) {
        if (err?.name === 'AbortError') {
          setPrewarmedMaster((prev) =>
            prev?.fileKey === fileKey && prev.status === 'loading' ? { ...prev, status: 'idle' } : prev
          );
          return;
        }
        setPrewarmedMaster((prev) =>
          prev?.fileKey === fileKey ? { ...prev, status: 'error' } : prev
        );
      } finally {
        if (prewarmAbortRef.current === ctrl) {
          prewarmAbortRef.current = null;
        }
      }
    }, 2000);
  };

  const handleOpenMasterWithTrack = (trackPayload) => {
    if (trackPayload?.file) {
      setMasterIncomingTrack((prev) => ({ ...trackPayload, ts: (prev?.ts || 0) + 1 }));
    }
    setActiveStudioTab('master');
  };

  const handleOpenMixingWithTrack = (trackPayload) => {
    cancelMasterPrewarm();
    if (trackPayload?.file) {
      setMixIncomingTrack((prev) => ({
        ...trackPayload,
        masterPreviewId: trackPayload.masterPreviewId || latestAnalyzedTrack?.masterPreviewId || '',
        analysisResult: trackPayload.analysisResult || latestAnalysisPayload || null,
        ts: (prev?.ts || 0) + 1,
      }));
    }
    setActiveStudioTab('mixing');
  };

  const handleOpenCoverWithTrack = (trackPayload = null) => {
    if (trackPayload) {
      setCoverIncomingTrack({ ...trackPayload, ts: Date.now() });
    } else {
      setCoverIncomingTrack({ fileName: '', ts: Date.now() });
    }
    setActiveStudioTab('cover');
  };
  const { lang, isEn, setLang: setGlobalLang } = useLanguage();
  const showBillingUi =
    !useUnifiedEconomy && import.meta.env.VITE_BILLING_ENABLED === 'true' && isPlayBillingPlatform();
  const langRef = useRef(lang);
  const syncingRef = useRef(false);
  const syncedUserIdRef = useRef(null);

  const [splashState, setSplashState] = useState(() => {
    if (hubEmbedded) return 'done';
    try {
      return sessionStorage.getItem('kkiri_boot_splash_shown') === '1' ? 'done' : 'visible';
    } catch {
      return 'visible';
    }
  });

  const [history, setHistory] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
      if (!Array.isArray(saved)) return [];
      return saved
        .filter((item) => item && item.data)
        .slice(0, MAX_HISTORY_ITEMS)
        .map((item) => ({
          ...item,
          dateLabel:
            item.dateLabel ||
            formatHistoryDateLabel(item.createdAt || (typeof item.id === 'number' ? item.id : '')) ||
            item.timestamp ||
            '',
        }));
    } catch {
      return [];
    }
  });
  const historyRef = useRef(history);
  const [historyCloudLoaded, setHistoryCloudLoaded] = useState(false);

  useEffect(() => {
    historyRef.current = history;
  }, [history]);

  useEffect(() => {
    langRef.current = lang;
  }, [lang]);

  // 앱 첫 실행 스플래시 (세션 1회) + 백엔드 슬립 미리 깨우기
  useEffect(() => {
    if (splashState !== 'visible') return;
    fetch(`${API_BASE_URL}/`).catch(() => {});
    const timer = setTimeout(() => setSplashState('fading'), 950);
    return () => clearTimeout(timer);
  }, [splashState]);

  useEffect(() => {
    if (splashState !== 'fading') return;
    const timer = setTimeout(() => {
      try {
        sessionStorage.setItem('kkiri_boot_splash_shown', '1');
      } catch { /* ignore */ }
      setSplashState('done');
    }, 330);
    return () => clearTimeout(timer);
  }, [splashState]);

  useEffect(() => {
    if (splashState !== 'done') return undefined;
    let cancelled = false;
    const loadLoadingWebp = () => {
      if (cancelled) return;
      const img = new Image();
      img.src = '/kkiri-loading.webp';
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      const idleId = window.requestIdleCallback(loadLoadingWebp, { timeout: 2500 });
      return () => {
        cancelled = true;
        window.cancelIdleCallback?.(idleId);
      };
    }
    const timer = setTimeout(loadLoadingWebp, 1200);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [splashState]);

  const persistHistoryLocal = (list, latestData = null) => {
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(list));
    } catch { /* ignore quota errors */ }
    if (latestData) {
      try {
        localStorage.setItem('anr_last_active_result', JSON.stringify(latestData));
      } catch { /* ignore */ }
    }
  };

  // 로그인 유저의 클라우드 분석 기록(analysis_history, 최대 20개) 동기화
  useEffect(() => {
    if (!supabase || !user?.id) {
      setHistoryCloudLoaded(true);
      return;
    }
    let cancelled = false;
    setHistoryCloudLoaded(false);
    supabase
      .from('analysis_history')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(MAX_HISTORY_ITEMS)
      .then(
        ({ data: rows, error }) => {
          if (cancelled) return;
          if (!error && Array.isArray(rows)) {
            const cloudItems = rows
              .filter((r) => r.report_json)
              .map((r) => ({
                id: r.id,
                cloudId: r.id,
                createdAt: r.created_at,
                dateLabel: formatHistoryDateLabel(r.created_at),
                timestamp: new Date(r.created_at).toLocaleTimeString('ko-KR', {
                  hour: '2-digit',
                  minute: '2-digit',
                }),
                data: r.report_json,
              }));
            const { merged, toUpload } = mergeLocalAndCloudHistory(
              historyRef.current,
              cloudItems,
              MAX_HISTORY_ITEMS
            );
            historyRef.current = merged;
            setHistory(merged);
            persistHistoryLocal(merged, merged[0]?.data || null);
            if (merged.length === 0) {
              try {
                localStorage.removeItem('anr_last_active_result');
              } catch { /* ignore */ }
            }
            for (const pending of toUpload) {
              const d = pending.data;
              if (!d) continue;
              supabase
                .from('analysis_history')
                .insert({
                  user_id: user.id,
                  file_name: d.file_name || 'Unknown Track',
                  detected_genre: d.detected_genre || d.genre || 'pop',
                  genre_score: d.dual_scores?.genre_score ?? d.dual_brain?.final_hit_score ?? 0,
                  global_score: d.dual_scores?.global_score ?? 0,
                  report_json: d,
                })
                .select('id')
                .maybeSingle()
                .then(({ data: inserted }) => {
                  if (cancelled || !inserted?.id) return;
                  setHistory((prev) => {
                    const next = prev.map((item) =>
                      item.id === pending.id ? { ...item, cloudId: inserted.id } : item
                    );
                    historyRef.current = next;
                    persistHistoryLocal(next);
                    return next;
                  });
                });
            }
          }
          setHistoryCloudLoaded(true);
        },
        () => {
          if (!cancelled) setHistoryCloudLoaded(true);
        }
      );
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  const handleSaveHistory = (data) => {
    if (!data) return null;
    const now = new Date();
    const nowMs = now.getTime();
    const currentList = historyRef.current;
    const latest = currentList[0];

    if (latest?.data) {
      const latestMs = latest.createdAt ? new Date(latest.createdAt).getTime() : 0;
      const sameName = latest.data.file_name === data.file_name;
      const sameOverall = extractMetrics(latest.data).overall === extractMetrics(data).overall;
      if (sameName && sameOverall && latestMs > 0 && nowMs - latestMs < 10000) {
        return latest.id;
      }
    }

    const localId = `local_${nowMs}_${Math.random().toString(36).slice(2, 7)}`;
    const newEntry = {
      id: localId,
      cloudId: null,
      createdAt: now.toISOString(),
      dateLabel: formatHistoryDateLabel(now),
      timestamp: now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      data,
    };

    const updated = [newEntry, ...currentList].slice(0, MAX_HISTORY_ITEMS);
    historyRef.current = updated;
    setHistory(updated);
    persistHistoryLocal(updated, data);

    if (supabase && user?.id) {
      supabase
        .from('analysis_history')
        .insert({
          user_id: user.id,
          file_name: data.file_name || 'Unknown Track',
          detected_genre: data.detected_genre || data.genre || 'pop',
          genre_score: data.dual_scores?.genre_score ?? data.dual_brain?.final_hit_score ?? 0,
          global_score: data.dual_scores?.global_score ?? 0,
          report_json: data,
        })
        .select('id')
        .maybeSingle()
        .then(({ data: inserted }) => {
          if (inserted?.id) {
            setHistory((prev) => {
              const next = prev.map((item) =>
                item.id === localId ? { ...item, cloudId: inserted.id } : item
              );
              historyRef.current = next;
              persistHistoryLocal(next);
              return next;
            });
          }
        });
    }

    return localId;
  };

  const handleUpdateHistory = (entryId, nextData) => {
    if (!nextData) return;
    const currentList = historyRef.current;
    let targetEntry = null;
    const updated = currentList.map((item, idx) => {
      const matched =
        (entryId !== null && entryId !== undefined && String(item.id) === String(entryId)) ||
        ((entryId === null || entryId === undefined) && idx === 0 && item.data?.file_name === nextData.file_name);
      if (matched) {
        targetEntry = item;
        return { ...item, data: nextData };
      }
      return item;
    });
    if (!targetEntry) return;
    historyRef.current = updated;
    setHistory(updated);
    persistHistoryLocal(updated, nextData);

    if (supabase && user?.id) {
      const dbId =
        targetEntry.cloudId ?? (!String(targetEntry.id || '').startsWith('local_') ? targetEntry.id : null);
      if (dbId !== null && dbId !== undefined) {
        supabase
          .from('analysis_history')
          .update({ report_json: nextData })
          .eq('id', dbId)
          .eq('user_id', user.id)
          .then(() => {});
      }
    }
  };

  const handleDeleteHistoryItem = (entryId) => {
    const currentList = historyRef.current;
    const target = currentList.find((item) => String(item.id) === String(entryId));
    const updated = currentList.filter((item) => String(item.id) !== String(entryId));
    historyRef.current = updated;
    setHistory(updated);
    persistHistoryLocal(updated);

    try {
      const last = JSON.parse(localStorage.getItem('anr_last_active_result') || 'null');
      if (target?.data?.file_name && last?.file_name === target.data.file_name) {
        if (updated[0]?.data) {
          localStorage.setItem('anr_last_active_result', JSON.stringify(updated[0].data));
        } else {
          localStorage.removeItem('anr_last_active_result');
        }
      }
    } catch { /* ignore */ }

    if (supabase && user?.id && target) {
      const dbId =
        target.cloudId ?? (!String(target.id || '').startsWith('local_') ? target.id : null);
      if (dbId !== null && dbId !== undefined) {
        supabase
          .from('analysis_history')
          .delete()
          .eq('id', dbId)
          .eq('user_id', user.id)
          .then(() => {});
      }
    }
  };

  const handleClearAllHistory = () => {
    historyRef.current = [];
    setHistory([]);
    setConfirmClearAll(false);
    try {
      localStorage.removeItem(HISTORY_STORAGE_KEY);
      localStorage.removeItem('anr_last_active_result');
    } catch { /* ignore */ }
    if (supabase && user?.id) {
      supabase
        .from('analysis_history')
        .delete()
        .eq('user_id', user.id)
        .then(() => {});
    }
  };

  const handleChangeLang = (nextLang) => {
    const normalized = nextLang === 'en' ? 'en' : 'ko';
    setGlobalLang(normalized);
    setStoredLang(normalized);
  };

  const openMyPage = () => {
    setConfirmClearAll(false);
    setDeleteAccountOpen(false);
    setDeleteAccountChecked(false);
    setDeleteAccountError('');
    setMyPageView('home');
    setMyPageOpen(true);
  };

  const openMyPageTracks = () => {
    setConfirmClearAll(false);
    setDeleteAccountOpen(false);
    setDeleteAccountChecked(false);
    setDeleteAccountError('');
    setMyPageView('tracks');
    setMyPageOpen(true);
  };

  const closeMyPage = () => {
    setConfirmClearAll(false);
    setDeleteAccountOpen(false);
    setDeleteAccountChecked(false);
    setDeleteAccountError('');
    setMyPageOpen(false);
    setMyPageView('home');
  };

  const openShellShop = (hint = null) => {
    setShellShopHint(hint);
    setShellShopOpen(true);
  };

  const closeShellShop = () => {
    setShellShopOpen(false);
    setShellShopHint(null);
  };

  // 모바일 뒤로가기 통합 가드 (1개의 히스토리 가드 엔트리로 계층 복귀 및 종료 팝업 제어)
  const navStateRef = useRef({
    shellShopOpen,
    myPageOpen,
    myPageView,
    authModalOpen,
    whatsNewOpen,
    welcomeModalOpen: Boolean(welcomeModal),
    exitModalOpen,
    activeStudioTab,
    singleViewStep,
  });
  const guardArmedRef = useRef(false);
  const allowExitRef = useRef(false);

  useEffect(() => {
    navStateRef.current = {
      shellShopOpen,
      myPageOpen,
      myPageView,
      authModalOpen,
      whatsNewOpen,
      welcomeModalOpen: Boolean(welcomeModal),
      exitModalOpen,
      activeStudioTab,
      singleViewStep,
    };
  }, [shellShopOpen, myPageOpen, myPageView, authModalOpen, whatsNewOpen, welcomeModal, exitModalOpen, activeStudioTab, singleViewStep]);

  const armHistoryGuard = () => {
    if (guardArmedRef.current || allowExitRef.current) return;
    try {
      window.history.pushState({ kkiriGuard: 'root' }, '');
      guardArmedRef.current = true;
    } catch { /* ignore */ }
  };

  useEffect(() => {
    if (!enableExitGuard) return undefined;
    armHistoryGuard();

    const handlePointerGesture = () => {
      if (!guardArmedRef.current && !navStateRef.current.exitModalOpen && !allowExitRef.current) {
        armHistoryGuard();
      }
    };

    const handlePopState = () => {
      if (allowExitRef.current) return;
      guardArmedRef.current = false;
      const s = navStateRef.current;

      if (s.exitModalOpen) {
        allowExitRef.current = true;
        setExitModalOpen(false);
        return;
      }
      if (s.shellShopOpen) {
        setShellShopOpen(false);
        setShellShopHint(null);
        armHistoryGuard();
        return;
      }
      if (s.welcomeModalOpen) {
        setWelcomeModal(null);
        armHistoryGuard();
        return;
      }
      if (s.myPageOpen && s.myPageView !== 'home') {
        setConfirmClearAll(false);
        setMyPageView('home');
        armHistoryGuard();
        return;
      }
      if (s.myPageOpen || s.authModalOpen || s.whatsNewOpen) {
        setConfirmClearAll(false);
        setMyPageOpen(false);
        setMyPageView('home');
        setAuthModalOpen(false);
        setWhatsNewOpen(false);
        armHistoryGuard();
        return;
      }
      if (s.activeStudioTab === 'single' && s.singleViewStep === 'result') {
        setSingleViewStep('input');
        armHistoryGuard();
        return;
      }
      if (s.activeStudioTab !== 'single') {
        setActiveStudioTab('single');
        armHistoryGuard();
        return;
      }

      setExitModalOpen(true);
    };

    window.addEventListener('pointerdown', handlePointerGesture, { passive: true });
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('pointerdown', handlePointerGesture);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [enableExitGuard]);

  const handleStayInStudio = () => {
    setExitModalOpen(false);
    armHistoryGuard();
  };

  const handleConfirmExitApp = () => {
    allowExitRef.current = true;
    setExitModalOpen(false);
    try {
      window.close();
    } catch { /* ignore */ }
    window.history.back();
    setTimeout(() => {
      allowExitRef.current = false;
    }, 600);
  };

  // 유저 로그인 시 지갑 조회 및 1일 1회 '🐚 조개' 토큰(+1개) 자동 지급
  const syncUserProfileAndAttendance = async (currentUser) => {
    if (!supabase || !currentUser || syncingRef.current) return;
    if (syncedUserIdRef.current === currentUser.id) return;
    syncingRef.current = true;
    syncedUserIdRef.current = currentUser.id;

    try {
      // 서버 측 보안 RPC (sync_studio_wallet)로 지갑·웰컴 상태 동기화
      const fallbackName =
        currentUser.user_metadata?.full_name ||
        currentUser.email?.split('@')[0] ||
        'Producer';

      const recoverPendingPurchases = async () => {
        try {
          const accessToken = await getFreshAccessToken();
          if (!accessToken) return;
          const rec = await recoverUnconsumedPlayPurchases({
            apiBaseUrl: API_BASE_URL,
            accessToken,
            getAccessToken: getFreshAccessToken,
          });
          if (rec.recoveredCount > 0 && rec.latestTokens !== null) {
            setWallet((prev) => ({
              ...(prev || { user_id: currentUser.id, display_name: fallbackName }),
              tokens: rec.latestTokens,
            }));
            setShellToast(
              langRef.current === 'en'
                ? `🐚 Restored +${rec.totalShellsAdded} Shells from pending Play purchase! (Balance: ${rec.latestTokens})`
                : `🐚 미지급 결제 복구 완료! 조개 +${rec.totalShellsAdded}개가 지급됐어요. (보유 ${rec.latestTokens}개)`
            );
            setTimeout(() => setShellToast(''), 5000);
          }
        } catch { /* silent Play recovery */ }
      };

      const { data: rpcRes, error: rpcErr } = await supabase.rpc('sync_studio_wallet', {
        p_email: String(currentUser.email || ''),
        p_display_name: String(fallbackName),
        p_provider: String(currentUser.app_metadata?.provider || 'email'),
      });

      if (!rpcErr && rpcRes) {
        const nextTokens = Number(rpcRes.tokens ?? 0);
        setWallet({ user_id: currentUser.id, display_name: fallbackName, tokens: nextTokens });
        if (rpcRes.welcome_bonus) {
          let alreadyWelcomed = false;
          const welcomeKey = `kkiri_welcomed_${currentUser.id}`;
          try {
            alreadyWelcomed = localStorage.getItem(welcomeKey) === '1';
            if (!alreadyWelcomed) localStorage.setItem(welcomeKey, '1');
          } catch { /* ignore storage errors */ }
          if (!alreadyWelcomed) {
            setWelcomeModal({ displayName: fallbackName, tokens: nextTokens });
          }
        }
        if (!useUnifiedEconomy) {
          await recoverPendingPurchases();
        }
        return;
      }

      if (rpcErr) {
        console.warn('sync_studio_wallet RPC 조회 전환:', rpcErr.message || rpcErr);
      }

      // RLS 정책상 클라이언트 직접 쓰기는 금지되어 있으므로 읽기 전용 조회만 수행
      const { data: walletData } = await supabase
        .from('user_wallets')
        .select('user_id, display_name, tokens')
        .eq('user_id', currentUser.id)
        .maybeSingle();

      if (walletData) {
        setWallet(walletData);
      }
      if (!useUnifiedEconomy) {
        await recoverPendingPurchases();
      }
    } catch (err) {
      syncedUserIdRef.current = null;
      console.warn('프로필/조개 토큰 동기화 예외:', err);
    } finally {
      syncingRef.current = false;
    }
  };

  useEffect(() => {
    if (!supabase) return;

    supabase.auth.getSession().then(({ data: { session } }) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) {
        syncUserProfileAndAttendance(currentUser);
      }
    });

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, session) => {
      const currentUser = session?.user ?? null;
      setUser(currentUser);
      if (currentUser) {
        syncUserProfileAndAttendance(currentUser);
      } else {
        syncedUserIdRef.current = null;
        setWallet(null);
        setWelcomeModal(null);
        setShellToast('');
      }
    });

    return () => {
      authListener?.subscription?.unsubscribe();
    };
  }, []);

  const handleLogout = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    syncedUserIdRef.current = null;
    setUser(null);
    setWallet(null);
    setWelcomeModal(null);
    setShellToast('');
    setDeleteAccountOpen(false);
    setDeleteAccountChecked(false);
    setDeleteAccountError('');
  };

  const handleDeleteAccount = async () => {
    if (!supabase || !user || !deleteAccountChecked || deleteAccountLoading) return;
    setDeleteAccountLoading(true);
    setDeleteAccountError('');
    try {
      const token = await getFreshAccessToken();
      if (!token) {
        setDeleteAccountError(
          isEn
            ? 'Your login session has expired. Please sign in again and retry.'
            : '로그인 세션이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.'
        );
        return;
      }

      const res = await fetch(`${API_BASE_URL}/api/auth/delete-account`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ lang }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setDeleteAccountError(
          data?.detail ||
            (isEn
              ? 'Failed to delete account. Please try again shortly.'
              : '회원 탈퇴 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.')
        );
        return;
      }

      try {
        localStorage.removeItem(HISTORY_STORAGE_KEY);
        localStorage.removeItem('anr_last_active_result');
        localStorage.removeItem(`kkiri_welcome_seen_${user.id}`);
      } catch { /* ignore */ }
      historyRef.current = [];
      setHistory([]);
      await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
      syncedUserIdRef.current = null;
      setUser(null);
      setWallet(null);
      setWelcomeModal(null);
      closeMyPage();
      setShellToast(
        isEn
          ? 'Your account and data have been permanently deleted.'
          : '회원 탈퇴 및 계정 데이터 삭제가 완료되었습니다.'
      );
      setTimeout(() => setShellToast(''), 5000);
    } catch {
      setDeleteAccountError(
        isEn
          ? 'Network error while deleting account. Please check your connection.'
          : '네트워크 오류로 탈퇴 요청에 실패했습니다. 잠시 후 다시 시도해 주세요.'
      );
    } finally {
      setDeleteAccountLoading(false);
    }
  };

  const userDisplayName =
    wallet?.display_name ||
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'Producer';

  const handleOpenKakaoSupport = async () => {
    let recentTrackLine = langRef.current === 'en' ? 'None' : '없음';
    try {
      const saved = JSON.parse(localStorage.getItem('anr_last_active_result') || 'null');
      if (saved) {
        const trackName = saved.file_name || 'Unknown';
        const scoreVal = saved.dual_scores?.genre_score ?? saved.dual_brain?.final_hit_score ?? '-';
        const genreVal = (saved.detected_genre || saved.genre || '-').toUpperCase();
        recentTrackLine = `${trackName} (${scoreVal}${langRef.current === 'en' ? ' pts' : '점'} / ${genreVal})`;
      }
    } catch { /* ignore */ }

    const formattedShells = useUnifiedEconomy
      ? `${unifiedShells}/${unifiedMaxShells}${hubEconomy?.is_admin ? ' (ADMIN)' : ''}`
      : isEn
        ? `${unifiedShells}`
        : `${unifiedShells}개`;

    const diagText = (langRef.current === 'en'
      ? [
          '[KKIRI AI Studio 1:1 Support Diagnostics]',
          `• Producer: ${user ? userDisplayName : 'Guest (Not Signed In)'}`,
          `• Shell Balance: ${user ? formattedShells : 'Guest'}`,
          `• Last Analyzed Track: ${recentTrackLine}`,
          `• Device: ${navigator.userAgent}`,
        ]
      : [
          '[KKIRI AI 스튜디오 1:1 문의 진단 정보]',
          `• 닉네임: ${user ? userDisplayName : '비로그인 게스트'}`,
          `• 보유 조개: ${user ? formattedShells : '비로그인'}`,
          `• 최근 분석 곡: ${recentTrackLine}`,
          `• 접속 기기: ${navigator.userAgent}`,
        ]
    ).join('\n');

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(diagText);
      }
    } catch { /* ignore clipboard errors */ }

    setCopyNotice(
      langRef.current === 'en'
        ? 'Diagnostic info copied! Paste it into the KakaoTalk support chat window.'
        : '문의용 진단 정보가 복사되었습니다! 열린 카카오톡 창에 붙여넣기 해주세요.'
    );
    setTimeout(() => setCopyNotice(''), 5000);
    window.open(KAKAO_OPENCHAT_URL, '_blank', 'noopener,noreferrer');
  };

  const handleConsumeShells = async (cost = 3) => {
    if (!supabase || !user) return false;
    const { data: rpcRes, error: rpcErr } = await supabase.rpc('consume_shells', { p_cost: cost });
    if (!rpcErr && rpcRes && rpcRes.ok) {
      setWallet((prev) => ({ ...(prev || {}), tokens: Number(rpcRes.tokens ?? 0) }));
      return true;
    }
    return false;
  };

  const handleSyncShellTokens = (nextTokens) => {
    if (nextTokens === null || nextTokens === undefined) return;
    setWallet((prev) => ({ ...(prev || {}), tokens: Number(nextTokens) }));
  };

  const handleAnalysisShellReward = (reward) => {
    if (useUnifiedEconomy || !reward) return;
    const nextTokens = Number(reward.tokens ?? 0);
    if (reward.tokens !== undefined && reward.tokens !== null) {
      setWallet((prev) => ({ ...(prev || {}), tokens: nextTokens }));
    }
    if (reward.awarded) {
      const added = Number(reward.shells_added || 1);
      const isLaunchBonus = Boolean(reward.launch_bonus_awarded) || added > 1;
      setShellToast(
        isLaunchBonus
          ? (langRef.current === 'en'
              ? `Launch Bonus! +${added} 🐚 Shells gifted for your first track analysis! (Balance: ${nextTokens})`
              : `정식 런칭 선물! 첫 곡 분석 보너스 🐚 조개 +${added}개가 적립됐어요! (보유 ${nextTokens}개)`)
          : (langRef.current === 'en'
              ? `🐚 Daily track analyzed! KKIRI gifted you +1 Shell! (Balance: ${nextTokens})`
              : `🐚 오늘의 첫 곡 분석 완료! 끼리가 조개 +1개를 선물해줬어요! (보유 ${nextTokens}개)`)
      );
      setTimeout(() => setShellToast(''), 6000);
    }
  };

  const faqItems = isEn ? FAQ_ITEMS_EN : FAQ_ITEMS_KO;
  const guideSteps = isEn ? GUIDE_STEPS_EN : GUIDE_STEPS_KO;

  return (
    <div className={`kkiri-ai-scope${hubEmbedded ? ' kkiri-hub-embedded' : ''}`}>
    <div className="studio-wrapper">
      {!hubEmbedded && splashState !== 'done' && (
        <div
          className={`kkiri-boot-splash ${splashState === 'fading' ? 'fade-out' : ''}`}
          role="status"
          aria-live="polite"
        >
          <div className="kkiri-splash-avatar-wrap">
            <img src={MASCOT_URL} alt="KKIRI" />
          </div>
          <span className="kkiri-splash-badge">KKIRI AI SOUND PRODUCER</span>
          <div className="kkiri-splash-title">KKIRI AI</div>
          <div className="kkiri-splash-sub">
            {isEn
              ? 'KKIRI is warming up the AI audio studio...'
              : 'KKIRI가 스튜디오 사운드 장비를 예열하고 있어요...'}
          </div>
          <div className="kkiri-splash-eq-row" aria-hidden="true">
            <span className="eq-bar" />
            <span className="eq-bar" />
            <span className="eq-bar" />
            <span className="eq-bar" />
            <span className="eq-bar" />
          </div>
        </div>
      )}

      {!hubEmbedded && (
        <header className="studio-header">
        <div className="brand-box">
          <div className="kkiri-holo-avatar">
            <img src={MASCOT_URL} alt="KKIRI" />
          </div>
          <div>
            <div className="brand-title">
              KKIRI AI
            </div>
            <div className="brand-subtitle">
              Sound Producer
            </div>
          </div>
        </div>

        <div className="header-right-group" style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <div className="lang-toggle-pill" role="group" aria-label={isEn ? 'Language switcher' : '언어 전환'}>
            <button
              type="button"
              className={`lang-toggle-seg ${lang === 'ko' ? 'active' : ''}`}
              onClick={() => handleChangeLang('ko')}
            >
              KR
            </button>
            <span className="lang-toggle-divider" aria-hidden="true" />
            <button
              type="button"
              className={`lang-toggle-seg ${lang === 'en' ? 'active' : ''}`}
              onClick={() => handleChangeLang('en')}
            >
              EN
            </button>
          </div>
          <button
            type="button"
            className={`header-mypage-icon-btn header-news-btn ${hasUnreadStandaloneNews ? 'has-unread' : ''}`}
            onClick={() => setWhatsNewOpen(true)}
            aria-label={isEn ? "What's New · Studio Updates" : '새소식 · 업데이트 안내'}
            title={isEn ? "What's New · v2.0" : '새소식 · v2.0 업데이트'}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
              <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
            </svg>
            {hasUnreadStandaloneNews && <span className="header-news-dot" aria-hidden="true" />}
          </button>
          {user ? (
            <>
              <button
                type="button"
                className="header-shell-pill"
                onClick={() => (useUnifiedEconomy ? openMissionsModal() : openShellShop())}
                title={
                  useUnifiedEconomy
                    ? isEn
                      ? 'Daily Missions · Free Shell Wallet'
                      : '오늘의 미션 · 무료 조개 지갑'
                    : showBillingUi
                      ? isEn
                        ? 'Top up Shells'
                        : '조개 충전하기'
                      : isEn
                        ? 'My Shell Wallet'
                        : '내 조개 지갑 안내'
                }
              >
                <span className="header-shell-count">
                  {useUnifiedEconomy
                    ? (isUnifiedEconomyReady ? `🐚 ${unifiedShells}/${unifiedMaxShells}` : `🐚 --/${unifiedMaxShells}`)
                    : `🐚 ${unifiedShells}`}
                </span>
                {useUnifiedEconomy && hubEconomy?.is_admin && (
                  <span className="header-shell-charge" style={{ marginLeft: '4px' }}>ADMIN</span>
                )}
                {!useUnifiedEconomy && showBillingUi && (
                  <span className="header-shell-charge">{isEn ? '+ Top Up' : '+ 충전'}</span>
                )}
              </button>
              <button
                type="button"
                className="header-mypage-icon-btn"
                onClick={openMyPage}
                aria-label={isEn ? 'My Page · Support' : '마이페이지 · 고객지원'}
                title={isEn ? 'Studio Pass · Support' : '마이페이지 · 고객지원'}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </button>
              <button type="button" className="header-logout-btn" onClick={requestStudioLogout}>
                {isEn ? 'Sign Out' : '로그아웃'}
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="header-auth-btn"
                onClick={requestStudioLogin}
              >
                {isEn ? 'Sign In / Join' : '로그인 / 가입'}
              </button>
              <button
                type="button"
                className="header-mypage-icon-btn"
                onClick={openMyPage}
                aria-label={isEn ? 'My Page · Support' : '마이페이지 · 고객지원'}
                title={isEn ? "Support · What's New" : '마이페이지 · 고객지원'}
              >
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                  <circle cx="12" cy="7" r="4" />
                </svg>
              </button>
            </>
          )}
        </div>
      </header>
      )}

      {/* 오늘의 🐚 조개 출석 보상 알림 배너 (로그인 유저에게만 1일 1회 노출) */}
      {shellToast && (
        <div
          style={{
            marginBottom: '10px',
            padding: '9px 14px',
            borderRadius: '10px',
            background: 'rgba(56, 189, 248, 0.14)',
            border: '1px solid rgba(56, 189, 248, 0.45)',
            color: '#e0f2fe',
            fontSize: '12px',
            fontWeight: 800,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <span>{shellToast}</span>
          <button
            type="button"
            onClick={() => setShellToast('')}
            style={{ background: 'none', border: 'none', color: '#7dd3fc', cursor: 'pointer', fontSize: '12px', fontWeight: 800 }}
          >
            ✕
          </button>
        </div>
      )}

      {/* 허브 임베드 시 워크스페이스별 3탭 (스튜디오 vs 크리에이티브) / 단독 앱은 4탭 (1곡 분석 · 보정 · AI 마스터링 · 라임 체커) */}
      {hubEmbedded ? (
        <nav
          className="studio-folder-tabs"
          role="tablist"
          aria-label={
            hubWorkspace === 'creative'
              ? isEn ? 'Creative Tools' : '크리에이티브 기능'
              : isEn ? 'Studio Tools' : '스튜디오 기능'
          }
        >
          {(hubWorkspace === 'creative'
            ? [
                {
                  id: 'photo-cover',
                  label: isEn ? 'Cover Editor' : '커버 에디터',
                  icon: (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <rect x="3" y="3" width="18" height="18" rx="3" />
                      <circle cx="8.5" cy="8.5" r="1.5" />
                      <path d="m21 15-5-5L5 21" />
                    </svg>
                  ),
                },
                {
                  id: 'cover',
                  label: isEn ? 'AI Artwork' : 'AI 아트워크',
                  icon: (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <circle cx="12" cy="12" r="9" />
                      <circle cx="12" cy="12" r="2.5" />
                      <path d="M12 7a5 5 0 0 1 5 5" />
                    </svg>
                  ),
                },
                {
                  id: 'title',
                  label: isEn ? 'Title Picker' : '타이틀 선정',
                  icon: (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                      <path d="M4 22h16" />
                      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                      <path d="M14 14.66V17c0 .55.47.98-.97 1.21C16.15 18.75 17 20.24 17 22" />
                      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                    </svg>
                  ),
                },
                {
                  id: 'rhyme',
                  label: isEn ? 'Lyrics & Rhyme' : '작사 · 라임',
                  icon: (
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M4 7h12" />
                      <path d="M4 12h16" />
                      <path d="M4 17h9" />
                      <circle cx="18.5" cy="17" r="2.5" />
                    </svg>
                  ),
                },
              ]
            : (() => {
                const isSingleDone = singleStepDone || singleViewStep === 'result';
                return [
                  {
                    id: 'single',
                    label: isEn ? 'Track Scan' : '곡 분석',
                    icon: (
                      <span style={{ fontSize: '11px', fontWeight: 800, lineHeight: 1 }}>
                        {isSingleDone && activeStudioTab !== 'single' ? '✓' : '1'}
                      </span>
                    ),
                  },
                  {
                    id: 'mixing',
                    label: isEn ? 'Mix & Polish' : '믹스 · 보정',
                    icon: (
                      <span style={{ fontSize: '11px', fontWeight: 800, lineHeight: 1 }}>2</span>
                    ),
                  },
                  {
                    id: 'master',
                    label: isEn ? 'AI Mastering' : 'AI 마스터링',
                    icon: (
                      <span style={{ fontSize: '11px', fontWeight: 800, lineHeight: 1 }}>
                        {masterStepDone && activeStudioTab !== 'master' ? '✓' : '3'}
                      </span>
                    ),
                  },
                ];
              })()
          ).map((item) => {
            const active = activeStudioTab === item.id;
            const handleTabClick = () => {
              if (hubWorkspace === 'studio') {
                if (item.id === 'mixing' && activeStudioTab === 'single' && latestAnalyzedTrack?.file) {
                  handleOpenMixingWithTrack(latestAnalyzedTrack);
                  return;
                }
              }
              setActiveStudioTab(item.id);
            };
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={handleTabClick}
                className={`studio-folder-tab${active ? ' is-active' : ''}`}
              >
                <span className="studio-folder-tab-icon">{item.icon}</span>
                <span>{item.label}</span>
                {item.badge && (
                  <span className="studio-folder-tab-soon">{item.badge}</span>
                )}
              </button>
            );
          })}
        </nav>
      ) : (
      <div className="desktop-top-tabs">
        <button
          type="button"
          onClick={() => setActiveStudioTab('single')}
          style={{
            padding: '10px 6px',
            borderRadius: '9px',
            border: activeStudioTab === 'single' ? '1px solid rgba(30, 215, 96, 0.5)' : '1px solid transparent',
            background: activeStudioTab === 'single' ? 'rgba(30, 215, 96, 0.15)' : 'transparent',
            color: activeStudioTab === 'single' ? '#1ed760' : '#a1a1aa',
            fontSize: '12.5px',
            fontWeight: 850,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          {isEn ? 'Track Scan' : '곡 분석'}
        </button>
        <button
          type="button"
          onClick={() => setActiveStudioTab('mixing')}
          style={{
            padding: '10px 6px',
            borderRadius: '9px',
            border: activeStudioTab === 'mixing' ? '1px solid rgba(56, 189, 248, 0.55)' : '1px solid transparent',
            background: activeStudioTab === 'mixing' ? 'rgba(56, 189, 248, 0.16)' : 'transparent',
            color: activeStudioTab === 'mixing' ? '#38bdf8' : '#a1a1aa',
            fontSize: '12.5px',
            fontWeight: 850,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          {isEn ? 'AI Sound Polish' : 'AI 사운드 보정'}
        </button>
        <button
          type="button"
          onClick={() => setActiveStudioTab('master')}
          style={{
            padding: '10px 6px',
            borderRadius: '9px',
            border: activeStudioTab === 'master' ? '1px solid rgba(52, 211, 153, 0.55)' : '1px solid transparent',
            background: activeStudioTab === 'master' ? 'rgba(16, 185, 129, 0.16)' : 'transparent',
            color: activeStudioTab === 'master' ? '#34d399' : '#a1a1aa',
            fontSize: '12.5px',
            fontWeight: 850,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          {isEn ? 'AI Master' : 'AI 마스터링'}
        </button>
        <button
          type="button"
          onClick={() => setActiveStudioTab('rhyme')}
          style={{
            padding: '10px 6px',
            borderRadius: '9px',
            border: activeStudioTab === 'rhyme' ? '1px solid rgba(139, 92, 246, 0.55)' : '1px solid transparent',
            background: activeStudioTab === 'rhyme' ? 'rgba(139, 92, 246, 0.18)' : 'transparent',
            color: activeStudioTab === 'rhyme' ? '#c084fc' : '#a1a1aa',
            fontSize: '12.5px',
            fontWeight: 850,
            cursor: 'pointer',
            transition: 'all 0.15s ease',
          }}
        >
          {isEn ? 'Lyrics & Rhyme' : '작사 · 라임'}
        </button>
      </div>
      )}

      <div className={hubEmbedded ? 'studio-folder-frame' : undefined}>
      <div className={hubEmbedded ? 'studio-folder-inner' : undefined}>
      {/* 단독 앱 3단계 핵심 워크플로우 스트립 (허브 스튜디오는 상단 번호 통합 폴더 탭 사용) */}
      {!hubEmbedded && ['single', 'mixing', 'master'].includes(activeStudioTab) && (() => {
        const isSingleDone = singleStepDone || singleViewStep === 'result';
        return (
          <div
            className="studio-release-flow"
            role="navigation"
            aria-label={isEn ? 'Studio workflow steps' : '음원 작업 3단계 흐름'}
          >
            <button
              type="button"
              className={`release-flow-step ${activeStudioTab === 'single' ? 'active single' : isSingleDone ? 'done' : ''}`}
              onClick={() => setActiveStudioTab('single')}
            >
              <span className="release-flow-num">{isSingleDone && activeStudioTab !== 'single' ? '✓' : '1'}</span>
              <span>{isEn ? 'Analyze' : '1곡 분석'}</span>
            </button>
            <span className="release-flow-sep" aria-hidden="true">›</span>
            <button
              type="button"
              className={`release-flow-step ${activeStudioTab === 'mixing' ? 'active mixing' : ''}`}
              onClick={() => {
                if (activeStudioTab === 'single' && latestAnalyzedTrack?.file) {
                  handleOpenMixingWithTrack(latestAnalyzedTrack);
                } else {
                  setActiveStudioTab('mixing');
                }
              }}
            >
              <span className="release-flow-num">2</span>
              <span>
                {hubEmbedded
                  ? (isEn ? 'AI Mix+Polish' : 'AI 믹스+보정')
                  : (isEn ? 'Sound Polish' : '사운드 보정')}
              </span>
            </button>
            <span className="release-flow-sep" aria-hidden="true">›</span>
            <button
              type="button"
              className={`release-flow-step ${activeStudioTab === 'master' ? 'active master' : masterStepDone ? 'done' : ''}`}
              onClick={() => setActiveStudioTab('master')}
            >
              <span className="release-flow-num">{masterStepDone && activeStudioTab !== 'master' ? '✓' : '3'}</span>
              <span>{isEn ? 'AI Master' : 'AI 마스터링'}</span>
            </button>
          </div>
        );
      })()}

      {(() => {
        const activeShellTokens = unifiedShells;
        const activeOpenShop = useUnifiedEconomy ? openMissionsModal : openShellShop;
        const activeSyncTokens = useUnifiedEconomy
          ? () => {
              void refreshEconomy();
            }
          : handleSyncShellTokens;

        return (
          <>
      <div style={{ display: activeStudioTab === 'single' ? 'block' : 'none' }}>
        <Suspense
          fallback={
            <div className="glass-panel" style={{ padding: '28px', textAlign: 'center', color: '#a1a1aa', fontSize: '13px' }}>
              {isEn ? 'Loading Track Scan Studio...' : '1곡 정밀 분석 스튜디오 불러오는 중...'}
            </div>
          }
        >
          <SingleAnalyzer
            user={user}
            hubEmbedded={hubEmbedded}
            paywallActive={false}
            freeCredits={999}
            lang={lang}
            history={history}
            shellTokens={activeShellTokens}
            onOpenAuth={requestStudioLogin}
            onSyncShellTokens={activeSyncTokens}
            onAnalysisShellReward={handleAnalysisShellReward}
            onOpenShop={activeOpenShop}
            onSaveHistory={handleSaveHistory}
            onUpdateHistory={handleUpdateHistory}
            onOpenMyPageTracks={openMyPageTracks}
            onOpenMixingWithTrack={handleOpenMixingWithTrack}
            showAiMixingBeta={true}
            onOpenMasterWithTrack={handleOpenMasterWithTrack}
            onTrackAnalyzed={handleTrackAnalyzed}
            onCancelPrewarm={cancelMasterPrewarm}
            pendingTrackAction={pendingTrackAction}
            onConsumePendingTrackAction={() => setPendingTrackAction(null)}
            viewStep={singleViewStep}
            setViewStep={setSingleViewStep}
          />
        </Suspense>
      </div>

      <div style={{ display: activeStudioTab === 'mixing' ? 'block' : 'none' }}>
        {visitedTabs.mixing && (
          <Suspense
            fallback={
              <div className="glass-panel" style={{ padding: '28px', textAlign: 'center', color: '#a1a1aa', fontSize: '13px' }}>
                {!hubEmbedded
                  ? (isEn ? 'Loading AI Sound Polish Studio...' : 'AI 사운드 보정 스튜디오 불러오는 중...')
                  : 'AI 믹스+보정 스튜디오 불러오는 중...'}
              </div>
            }
          >
            <AiMixingStudio
              user={user}
              hubEmbedded={hubEmbedded}
              polishOnly={!hubEmbedded}
              shellTokens={unifiedShells}
              lang={lang}
              isActive={activeStudioTab === 'mixing'}
              incomingTrack={mixIncomingTrack}
              latestAnalyzedTrack={latestAnalyzedTrack}
              onConsumeIncomingTrack={() => setMixIncomingTrack(null)}
              onOpenMasterWithTrack={handleOpenMasterWithTrack}
              onGoSingle={() => setActiveStudioTab('single')}
              onOpenAuth={requestStudioLogin}
            />
          </Suspense>
        )}
      </div>

      <div style={{ display: activeStudioTab === 'master' ? 'block' : 'none' }}>
        {visitedTabs.master && (
          <Suspense fallback={<div className="glass-panel" style={{ padding: '28px', textAlign: 'center', color: '#a1a1aa', fontSize: '13px' }}>{isEn ? 'Loading AI Mastering Studio...' : 'AI 마스터링 스튜디오 불러오는 중...'}</div>}>
            <MasteringStudio
              user={user}
              hubEmbedded={hubEmbedded}
              shellTokens={activeShellTokens}
              lang={lang}
              incomingTrack={masterIncomingTrack}
              latestAnalyzedTrack={latestAnalyzedTrack}
              prewarmedMaster={prewarmedMaster}
              onConsumeIncomingTrack={() => setMasterIncomingTrack(null)}
              onCancelPrewarm={cancelMasterPrewarm}
              onMasterReady={() => setMasterStepDone(true)}
              onOpenCoverWithTrack={hubEmbedded ? handleOpenCoverWithTrack : null}
              onOpenAuth={requestStudioLogin}
              onSyncShellTokens={activeSyncTokens}
              onOpenShop={activeOpenShop}
            />
          </Suspense>
        )}
      </div>

      <div style={{ display: activeStudioTab === 'rhyme' ? 'block' : 'none' }}>
        {visitedTabs.rhyme && (
          <Suspense fallback={<div className="glass-panel" style={{ padding: '28px', textAlign: 'center', color: '#a1a1aa', fontSize: '13px' }}>{isEn ? 'Loading Rhyme Studio...' : '라임 스튜디오 불러오는 중...'}</div>}>
            <RhymeChecker lang={lang} hubEmbedded={hubEmbedded} />
          </Suspense>
        )}
      </div>

      {hubEmbedded && (
        <div style={{ display: activeStudioTab === 'title' ? 'block' : 'none' }}>
          {visitedTabs.title && (
            <Suspense fallback={<div className="glass-panel" style={{ padding: '28px', textAlign: 'center', color: '#a1a1aa', fontSize: '13px' }}>{isEn ? 'Loading Title Picker...' : '타이틀 선정 스튜디오 불러오는 중...'}</div>}>
              <TitleSelector
                lang={lang}
                hubEmbedded={hubEmbedded}
                user={user}
                shellTokens={activeShellTokens}
                onOpenAuth={requestStudioLogin}
                onConsumeShells={handleConsumeShells}
                onSyncShellTokens={activeSyncTokens}
                onOpenShop={activeOpenShop}
                onOpenCoverWithTrack={handleOpenCoverWithTrack}
                onOpenMixingWithTrack={handleOpenMixingWithTrack}
                onOpenMasterWithTrack={handleOpenMasterWithTrack}
                onOpenRhyme={() => setActiveStudioTab('rhyme')}
              />
            </Suspense>
          )}
        </div>
      )}

      {hubEmbedded && (
        <div style={{ display: activeStudioTab === 'photo-cover' ? 'block' : 'none' }}>
          {visitedTabs['photo-cover'] && (
            <Suspense fallback={<div className="glass-panel" style={{ padding: '28px', textAlign: 'center', color: '#a1a1aa', fontSize: '13px' }}>{isEn ? 'Loading Cover Editor...' : '커버 에디터 불러오는 중...'}</div>}>
              <PhotoCoverEditor
                lang={lang}
                user={user}
                onOpenAuth={requestStudioLogin}
                incomingPhoto={photoCoverIncoming}
                onConsumeIncomingPhoto={() => setPhotoCoverIncoming(null)}
                onSwitchToAiCover={() => setActiveStudioTab('cover')}
              />
            </Suspense>
          )}
        </div>
      )}

      {hubEmbedded && (
        <div style={{ display: activeStudioTab === 'cover' ? 'block' : 'none' }}>
          {visitedTabs.cover && (
            <Suspense fallback={<div className="glass-panel" style={{ padding: '28px', textAlign: 'center', color: '#a1a1aa', fontSize: '13px' }}>{isEn ? 'Loading AI Artwork...' : 'AI 아트워크 불러오는 중...'}</div>}>
              <AlbumCoverStudio
                user={user}
                hubEmbedded={hubEmbedded}
                shellTokens={activeShellTokens}
                lang={lang}
                isActive={activeStudioTab === 'cover'}
                analysisHistory={history}
                historyLoading={Boolean(user?.id && !historyCloudLoaded)}
                onGoSingle={() => setActiveStudioTab('single')}
                incomingTrack={coverIncomingTrack}
                onConsumeIncomingTrack={() => setCoverIncomingTrack(null)}
                onOpenAuth={requestStudioLogin}
                onConsumeShells={handleConsumeShells}
                onSyncShellTokens={activeSyncTokens}
                onOpenShop={activeOpenShop}
                onSwitchToPhotoCover={() => setActiveStudioTab('photo-cover')}
                onSendToPhotoCover={(payload) => {
                  setPhotoCoverIncoming(payload);
                  setActiveStudioTab('photo-cover');
                }}
              />
            </Suspense>
          )}
        </div>
      )}
          </>
        );
      })()}
      {hubEmbedded && typeof onNavigateHub === 'function' && ((activeStudioTab === 'single' && singleViewStep === 'result') || pipelinePendingCount > 0) && (
        <div className="studio-hub-bridge" style={{ marginTop: '14px', marginBottom: 0 }}>
          <div className="studio-hub-bridge-meta">
            <span className="studio-hub-bridge-badge">다음 단계</span>
            <span className="studio-hub-bridge-text">
              {pipelinePendingCount > 0
                ? '방금 완성한 결과물을 릴리즈·커뮤니티로 바로 보낼 수 있어요.'
                : 'Deep Coach·마스터링까지 마쳤다면 릴리즈 서류 자동화로 이어갈 수 있어요.'}
            </span>
          </div>
          <div className="studio-hub-bridge-actions">
            <button
              type="button"
              onClick={() => onNavigateHub('/release')}
              className="studio-hub-bridge-btn"
            >
              <span>릴리즈 · 발매</span>
              {pipelinePendingCount > 0 && (
                <span className="studio-hub-bridge-count">{pipelinePendingCount}</span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onNavigateHub('/community?tab=board')}
              className="studio-hub-bridge-btn"
            >
              커뮤니티 피드백
            </button>
          </div>
        </div>
      )}
      </div>
      </div>

      {!hubEmbedded && hubSyncDialog && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1200,
            background: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
          onClick={() => setHubSyncDialog(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: '420px',
              borderRadius: '16px',
              background: '#111114',
              border: '1px solid rgba(255,255,255,0.12)',
              padding: '22px',
              boxShadow: '0 20px 50px rgba(0,0,0,0.65)',
              color: '#f4f4f5',
            }}
          >
            <div style={{ fontSize: '15.5px', fontWeight: 800, marginBottom: '8px' }}>
              {hubSyncDialog === 'login'
                ? 'KKIRI the plug 통합 웹에서도 함께 로그인할까요?'
                : 'KKIRI the plug 통합 웹에서도 함께 로그아웃할까요?'}
            </div>
            <p style={{ fontSize: '12.5px', lineHeight: 1.65, color: '#a1a1aa', margin: '0 0 18px' }}>
              {hubSyncDialog === 'login'
                ? 'KKIRI AI 스튜디오에 로그인하면 KKIRI the plug 통합 웹(홈 · 릴리즈 · 커뮤니티 · 마이페이지)에도 같은 계정으로 자동 연동되어 조개 잔액과 분석 기록을 함께 사용할 수 있습니다.'
                : 'KKIRI AI 스튜디오와 KKIRI the plug(홈 · 릴리즈 · 커뮤니티 · 마이페이지)는 동일한 KKIRI 통합 계정을 공유하고 있습니다. 로그아웃하면 통합 웹 전체에서 로그아웃됩니다.'}
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setHubSyncDialog(null)}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: '1px solid rgba(255,255,255,0.12)',
                  background: '#18181b',
                  color: '#d4d4d8',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = hubSyncDialog;
                  setHubSyncDialog(null);
                  if (action === 'login') {
                    setAuthModalOpen(true);
                  } else {
                    void handleLogout();
                  }
                }}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  border: 'none',
                  background: hubSyncDialog === 'login' ? '#1ed760' : '#ef4444',
                  color: hubSyncDialog === 'login' ? '#09090b' : '#ffffff',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {hubSyncDialog === 'login' ? '통합 웹과 함께 로그인' : '통합 웹 전체 로그아웃'}
              </button>
            </div>
          </div>
        </div>
      )}

      <Suspense fallback={null}>
        {!hubEmbedded && authModalOpen && (
          <AuthModal
            isOpen={authModalOpen}
            apiBaseUrl={API_BASE_URL}
            lang={lang}
            onClose={() => setAuthModalOpen(false)}
            onAuthSuccess={(loggedInUser) => {
              setUser(loggedInUser);
              syncUserProfileAndAttendance(loggedInUser);
            }}
          />
        )}

        {!hubEmbedded && (
          <WhatsNewModal
            forceOpen={whatsNewOpen}
            onCloseForce={() => setWhatsNewOpen(false)}
            suspendAutoOpen={hubEmbedded || splashState !== 'done' || !user || !isReturningStandaloneUser}
            lang={lang}
            onSeen={() => setHasUnreadStandaloneNews(false)}
            onTryPolish={() => setActiveStudioTab('mixing')}
          />
        )}

        {shellShopOpen && (
          <ShellShopModal
            isOpen={shellShopOpen}
            onClose={closeShellShop}
            user={user}
            shellTokens={unifiedShells}
            lang={lang}
            apiBaseUrl={API_BASE_URL}
            contextHint={shellShopHint}
            onOpenAuth={() => {
              closeShellShop();
              requestStudioLogin();
            }}
            onSyncShellTokens={handleSyncShellTokens}
          />
        )}
      </Suspense>

      {myPageOpen && (
        <div className="mypage-modal-backdrop" onClick={closeMyPage}>
          <div
            className="mypage-modal-sheet"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mypage-sheet-handle" />
            <div className="mypage-sheet-head">
              <div>
                <div style={{ fontSize: '15.5px', fontWeight: 900, color: '#ffffff' }}>
                  {myPageView === 'tracks'
                    ? (isEn ? 'Saved Track Archive' : '내 분석 곡 관리 (20곡 아카이브)')
                    : myPageView === 'faq'
                      ? (isEn ? 'Frequently Asked Questions' : '자주 묻는 질문 (FAQ)')
                      : myPageView === 'guide'
                        ? (isEn ? 'KKIRI AI Studio Guide' : 'KKIRI AI 4대 스튜디오 이용 가이드')
                        : user
                          ? (isEn ? 'Studio Pass · Support' : '마이페이지 · 고객지원')
                          : (isEn ? "Support · What's New" : '고객지원 · 새소식')}
                </div>
                <div style={{ fontSize: '11px', color: '#a1a1aa', marginTop: '2px' }}>
                  KKIRI AI Sound Producer · Help Center
                </div>
              </div>
              <button
                type="button"
                className="mypage-close-btn"
                onClick={closeMyPage}
                aria-label={isEn ? 'Close' : '닫기'}
              >
                ✕
              </button>
            </div>

            {myPageView === 'home' && (
              <>
                {/* 1) 내 프로필 & 보유 조개 지갑 */}
                <div className="mypage-pass-card">
                  <div style={{ fontSize: '11px', fontWeight: 800, color: '#1ed760', marginBottom: '6px' }}>
                    KKIRI AI Sound Producer
                  </div>
                  {user ? (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <div>
                          <div style={{ fontSize: '14.5px', fontWeight: 900, color: '#ffffff' }}>
                            {isEn ? userDisplayName : `${userDisplayName} 님`}
                          </div>
                          <div style={{ fontSize: '11.5px', color: '#d4d4d8', marginTop: '3px' }}>
                            {useUnifiedEconomy
                              ? (isEn
                                  ? 'Free passes reset at 00:00 KST · Earn up to 20 Shells via Missions'
                                  : '매일 0시(KST) 무료 패스 리셋 · 출석·미션으로 조개 최대 20개 적립')
                              : (isEn
                                  ? 'Analyze 1 track daily and KKIRI gifts you +1 🐚 Shell'
                                  : '매일 1곡 분석을 완료하면 끼리가 🐚 조개 +1개를 선물해줘요')}
                          </div>
                        </div>
                        {useUnifiedEconomy ? (
                          <button
                            type="button"
                            onClick={() => {
                              closeMyPage();
                              openMissionsModal();
                            }}
                            style={{
                              padding: '6px 12px',
                              borderRadius: '999px',
                              background: 'rgba(0, 0, 0, 0.36)',
                              border: '1px solid rgba(30, 215, 96, 0.45)',
                              color: '#1ed760',
                              fontSize: '13px',
                              fontWeight: 900,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            <span>
                              {isUnifiedEconomyReady
                                ? `🐚 ${unifiedShells}/${unifiedMaxShells}`
                                : `🐚 --/${unifiedMaxShells}`}
                            </span>
                            {hubEconomy?.is_admin && (
                              <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '999px', background: 'rgba(30, 215, 96, 0.2)', color: '#86efac' }}>
                                ADMIN
                              </span>
                            )}
                          </button>
                        ) : (
                          <div
                            style={{
                              padding: '6px 12px',
                              borderRadius: '999px',
                              background: 'rgba(0, 0, 0, 0.36)',
                              border: '1px solid rgba(30, 215, 96, 0.45)',
                              color: '#1ed760',
                              fontSize: '13px',
                              fontWeight: 900,
                            }}
                          >
                            {isEn ? `🐚 ${unifiedShells}` : `🐚 ${unifiedShells}개`}
                          </div>
                        )}
                      </div>
                      {useUnifiedEconomy && (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            flexWrap: 'wrap',
                            paddingTop: '8px',
                            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
                            fontSize: '11px',
                            color: '#d4d4d8',
                          }}
                        >
                          <span>
                            {hubEconomy?.is_admin
                              ? (isEn ? 'ADMIN Unlimited Daily Pass' : 'ADMIN 일일 패스 무제한')
                              : (isEn
                                  ? `Today · Scan ${hubEconomy?.daily_pass?.single_remaining ?? 10}/${hubEconomy?.daily_pass?.single_limit ?? 10} · Master ${hubEconomy?.daily_pass?.master_free_remaining ?? 1} · Coach ${hubEconomy?.daily_pass?.deep_coach_free_remaining ?? 1}`
                                  : `오늘 무료 패스 · 분석 ${hubEconomy?.daily_pass?.single_remaining ?? 10}/${hubEconomy?.daily_pass?.single_limit ?? 10} · 마스터 ${hubEconomy?.daily_pass?.master_free_remaining ?? 1} · 코치 ${hubEconomy?.daily_pass?.deep_coach_free_remaining ?? 1}`)}
                          </span>
                          <button
                            type="button"
                            className="mypage-guide-jump-btn"
                            onClick={() => {
                              closeMyPage();
                              openMissionsModal();
                            }}
                          >
                            {isEn ? "Today's Missions →" : '오늘의 미션 →'}
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <div style={{ fontSize: '12.5px', color: '#e4e4e7', fontWeight: 700 }}>
                        {useUnifiedEconomy
                          ? (isEn
                              ? 'Sign in for 10 daily scans, 1 AI Mastering & 1 Deep Coach free every day'
                              : '로그인하면 매일 1곡 분석 10회 · AI 마스터링 1회 · Deep Coach 1회 무료')
                          : (isEn
                              ? 'Sign in for 4 Welcome Shells + 6 on 1st analysis (10 total)'
                              : '로그인하면 웰컴 🐚 4개 + 첫 곡 분석 +6개 (총 10개)')}
                      </div>
                      <button
                        type="button"
                        className="header-auth-btn"
                        onClick={() => {
                          closeMyPage();
                          requestStudioLogin();
                        }}
                      >
                        {isEn ? 'Sign In / Join' : '로그인 / 가입하기'}
                      </button>
                    </div>
                  )}
                </div>

                {/* 1-2) 내 분석 곡 관리 바로가기 */}
                <button
                  type="button"
                  className="mypage-tracks-entry-card"
                  onClick={() => {
                    setConfirmClearAll(false);
                    setMyPageView('tracks');
                  }}
                >
                  <div>
                    <div style={{ fontSize: '13px', fontWeight: 900, color: '#ffffff' }}>
                      {isEn ? 'Saved Track Archive & Growth' : '내 분석 곡 관리 · 성장 트래킹'}
                    </div>
                    <div style={{ fontSize: '11px', color: '#a1a1aa', marginTop: '3px' }}>
                      {isEn
                        ? 'Open past reports, compare mix revisions, or delete tracks.'
                        : '저장된 리포트 열기 · 수정본 점수 비교 · 불필요한 곡 개별 삭제'}
                    </div>
                  </div>
                  <span className="mypage-tracks-count-pill">
                    {history.length} / {MAX_HISTORY_ITEMS} →
                  </span>
                </button>

                {/* 2) 새소식 다시보기 미니 배너 */}
                <div className="mypage-news-banner">
                  <span style={{ fontSize: '12px', fontWeight: 700, color: '#e4e4e7' }}>
                    {isEn ? '[Update] v2.0 4-Tab Studio & AI Sound Polish' : '[업데이트] v2.0 4탭 개편 & AI 사운드 보정 소식'}
                  </span>
                  <button
                    type="button"
                    className="mypage-news-open-btn"
                    onClick={() => {
                      closeMyPage();
                      setWhatsNewOpen(true);
                    }}
                  >
                    {isEn ? 'Open' : '열기'}
                  </button>
                </div>

                {/* 3-2) KKIRI 고객센터 ([자주 묻는 질문] · [이용 가이드] · 1:1 오픈카카오톡) */}
                <div className="mypage-cs-box">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <div className="kkiri-holo-avatar sm">
                      <img src="/icon-192.png" alt="KKIRI" />
                      <span className="kkiri-live-dot" />
                    </div>
                    <div>
                      <div style={{ fontSize: '13px', fontWeight: 900, color: '#ffffff' }}>
                        {isEn ? 'KKIRI Studio Support' : 'KKIRI 고객센터'}
                      </div>
                      <div style={{ fontSize: '11px', color: '#a1a1aa' }}>
                        {isEn
                          ? 'Browse FAQs & Studio Guides or reach 1:1 live support.'
                          : '자주 묻는 질문과 4대 스튜디오 이용 가이드를 바로 확인하세요.'}
                      </div>
                    </div>
                  </div>

                  <div className="mypage-hub-grid">
                    <button
                      type="button"
                      className="mypage-hub-card"
                      onClick={() => setMyPageView('faq')}
                    >
                      <div className="mypage-hub-title">
                        <span>{isEn ? 'FAQ' : '자주 묻는 질문'}</span>
                        <span className="mypage-hub-arrow">→</span>
                      </div>
                      <div className="mypage-hub-sub">
                        {isEn
                          ? 'Demo privacy · Scoring criteria · Upload fixes · 🐚 Shells'
                          : '미발매 보안 · 점수 산정 기준 · 업로드 오류 · 🐚 조개 안내'}
                      </div>
                    </button>

                    <button
                      type="button"
                      className="mypage-hub-card"
                      onClick={() => setMyPageView('guide')}
                    >
                      <div className="mypage-hub-title">
                        <span>{isEn ? 'Studio Guide' : '이용 가이드'}</span>
                        <span className="mypage-hub-arrow">→</span>
                      </div>
                      <div className="mypage-hub-sub">
                        {isEn
                          ? 'Master all 4 KKIRI AI Studios in 1 minute'
                          : '1분 만에 마스터하는 4대 스튜디오 단계별 가이드'}
                      </div>
                    </button>
                  </div>

                  <div style={{ fontSize: '11px', color: '#a1a1aa', lineHeight: 1.5, padding: '2px 2px 0' }}>
                    {isEn
                      ? '• For bug reports or 1:1 inquiries, clicking below copies your account & recent track diagnostics and opens KakaoTalk.'
                      : '• 버그 제보·기타 문의 시 아래 버튼을 누르면 닉네임·조개·최근 곡·기기 정보가 자동 복사되어 1:1 오픈카카오톡으로 연결됩니다.'}
                  </div>

                  {copyNotice && (
                    <div
                      style={{
                        padding: '8px 10px',
                        borderRadius: '9px',
                        background: 'rgba(30, 215, 96, 0.14)',
                        border: '1px solid rgba(30, 215, 96, 0.45)',
                        color: '#a7f3d0',
                        fontSize: '11.5px',
                        fontWeight: 700,
                      }}
                    >
                      {copyNotice}
                    </div>
                  )}

                  <button
                    type="button"
                    className="mypage-kakao-btn"
                    onClick={handleOpenKakaoSupport}
                  >
                    {isEn ? 'Open 1:1 KakaoTalk Support' : '1:1 오픈카카오톡 문의하기'}
                  </button>
                </div>

                {/* 4) 통합 엔지니어링 스펙 & 법적 고지 (각 탭 바닥에서 마이페이지로 깔끔하게 통합) */}
                <div style={{ marginTop: '4px' }}>
                  <button
                    type="button"
                    className="eng-spec-toggle-btn"
                    onClick={() => setShowMyPageEngSpec((prev) => !prev)}
                  >
                    {showMyPageEngSpec
                      ? (isEn ? 'Hide Studio Engineering Specs ▴' : '스튜디오 엔지니어링 상세 스펙 접기 ▴')
                      : (isEn ? 'View Studio Engineering Specs ▾' : '스튜디오 엔지니어링 상세 스펙 보기 ▾')}
                  </button>
                  {showMyPageEngSpec && (
                    <div className="eng-spec-content">
                      {isEn ? (
                        <>
                          <p>• <strong>Dual-Brain Scoring:</strong> Large-scale chart structure modeling combined with studio-grade acoustic metering &amp; neural audio evaluation</p>
                          <p>• <strong>AI Sound Polish DSP:</strong> Parallel Dynamic EQ · Mid/Side vocal pocket · high-speed de-esser · -1.0 dBTP true-peak safe limiter</p>
                          <p>• <strong>KKIRI MASTER DSP:</strong> Multi-stage adaptive mastering engine (low-end mono tightening, dynamic EQ, multi-band glue, and true-peak safe limiting)</p>
                          <p>• <strong>Zero-Retention Security:</strong> Uploaded tracks and rendered masters are permanently deleted immediately after processing</p>
                        </>
                      ) : (
                        <>
                          <p>• <strong>듀얼 브레인 채점:</strong> 대규모 차트 데이터 기반 흥행 구조 분석 + 스튜디오 표준 음향 계측 및 오디오 AI 결합</p>
                          <p>• <strong>AI 사운드 보정 DSP:</strong> Parallel Dynamic EQ · Mid/Side 보컬 포켓 · 고속 디에서 · -1.0 dBTP 트루피크 안전 리미터</p>
                          <p>• <strong>KKIRI MASTER DSP:</strong> 멀티스테이지 적응형 마스터링 엔진 (저역 모노 정돈 · 다이내믹 EQ · 멀티밴드 컴프레션 · 트루피크 세이프 리미터)</p>
                          <p>• <strong>Zero-Retention 보안:</strong> 업로드 음원과 렌더링 파일은 처리 직후 서버에서 영구 삭제됩니다</p>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {user && deleteAccountOpen && (
                  <div className="mypage-delete-confirm-box" role="region" aria-label={isEn ? 'Delete account confirmation' : '회원 탈퇴 확인'}>
                    <div className="mypage-delete-confirm-title">
                      {isEn ? 'Delete your account permanently?' : '정말 회원 탈퇴하시겠어요?'}
                    </div>
                    <div className="mypage-delete-confirm-desc">
                      {isEn
                        ? useUnifiedEconomy
                          ? `Your profile, daily missions, saved reports (${history.length}), and remaining ${unifiedShells} mission Shells will be permanently deleted right away.`
                          : `Your profile, check-ins, saved reports (${history.length}), and remaining ${unifiedShells} Shells will be permanently deleted right away. Paid purchase records are kept anonymized for 5 years per law.`
                        : useUnifiedEconomy
                          ? `프로필·출석 기록·저장된 분석 곡(${history.length}곡)과 잔여 미션 조개(${unifiedShells}개)가 즉시 영구 삭제되며 복구할 수 없습니다.`
                          : `프로필·출석 기록·저장된 분석 곡(${history.length}곡)과 잔여 조개(${unifiedShells}개)가 즉시 영구 삭제되며 복구할 수 없습니다. 유료 결제 기록만 전자상거래법에 따라 익명화 분리 후 5년 보관됩니다.`}
                    </div>
                    <label className="mypage-delete-check-label">
                      <input
                        type="checkbox"
                        checked={deleteAccountChecked}
                        disabled={deleteAccountLoading}
                        onChange={(e) => setDeleteAccountChecked(e.target.checked)}
                      />
                      <span>
                        {isEn
                          ? 'I understand that remaining Shells and account data cannot be recovered.'
                          : '잔여 조개 소멸 및 계정 데이터 영구 삭제(복구 불가)에 동의합니다.'}
                      </span>
                    </label>
                    {deleteAccountError && (
                      <div className="mypage-delete-err">{deleteAccountError}</div>
                    )}
                    <div className="mypage-delete-actions">
                      <button
                        type="button"
                        className="mypage-track-btn"
                        disabled={deleteAccountLoading}
                        onClick={() => {
                          setDeleteAccountOpen(false);
                          setDeleteAccountChecked(false);
                          setDeleteAccountError('');
                        }}
                      >
                        {isEn ? 'Cancel' : '취소'}
                      </button>
                      <button
                        type="button"
                        className="mypage-delete-submit-btn"
                        disabled={!deleteAccountChecked || deleteAccountLoading}
                        onClick={handleDeleteAccount}
                      >
                        {deleteAccountLoading
                          ? (isEn ? 'Deleting...' : '삭제 중...')
                          : (isEn ? 'Delete Permanently' : '영구 탈퇴하기')}
                      </button>
                    </div>
                  </div>
                )}

                <div style={{ paddingTop: '8px', borderTop: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'center', gap: '12px', flexWrap: 'wrap', fontSize: '11px', color: '#71717a' }}>
                  <a href="/privacy.html" target="_blank" rel="noreferrer" style={{ color: '#71717a', textDecoration: 'none' }}>{isEn ? 'Privacy Policy' : '개인정보처리방침'}</a>
                  <span>·</span>
                  <a href="/terms.html" target="_blank" rel="noreferrer" style={{ color: '#71717a', textDecoration: 'none' }}>
                    {useUnifiedEconomy ? (isEn ? 'Terms of Service' : '이용약관') : (isEn ? 'Terms & Refunds' : '이용약관·환불규정')}
                  </a>
                  <span>·</span>
                  <a href="/delete-account.html" target="_blank" rel="noreferrer" style={{ color: '#71717a', textDecoration: 'none' }}>{isEn ? 'Account & Data Deletion' : '계정 및 데이터 삭제 안내'}</a>
                  {user && (
                    <>
                      <span>·</span>
                      <button
                        type="button"
                        className="mypage-delete-account-link"
                        onClick={() => {
                          setDeleteAccountError('');
                          setDeleteAccountChecked(false);
                          setDeleteAccountOpen((prev) => !prev);
                        }}
                      >
                        {isEn ? 'Delete Account' : '회원 탈퇴'}
                      </button>
                    </>
                  )}
                </div>
              </>
            )}

            {myPageView === 'faq' && (
              <div className="mypage-cs-box">
                <div className="mypage-subview-head">
                  <button
                    type="button"
                    className="mypage-back-btn"
                    onClick={() => setMyPageView('home')}
                  >
                    {isEn ? '⬅ Back' : '⬅ 뒤로가기'}
                  </button>
                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#1ed760' }}>
                    {isEn ? '5 Core Questions & Answers' : '핵심 Q&A 5선'}
                  </span>
                </div>

                <div className="mypage-faq-list">
                  {faqItems.map((item) => {
                    const isOpen = openFaqId === item.id;
                    return (
                      <div
                        key={item.id}
                        className={`mypage-faq-card ${isOpen ? 'open' : ''}`}
                      >
                        <button
                          type="button"
                          className="mypage-faq-q"
                          onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                          aria-expanded={isOpen}
                        >
                          <span>{item.q}</span>
                          <span style={{ color: isOpen ? '#1ed760' : '#a1a1aa', flexShrink: 0 }}>
                            {isOpen ? '▴' : '▾'}
                          </span>
                        </button>
                        {isOpen && (
                          <div className="mypage-faq-a">
                            <strong style={{ color: '#1ed760', marginRight: '5px' }}>A.</strong>
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div style={{ fontSize: '11px', color: '#a1a1aa', lineHeight: 1.5, marginTop: '2px' }}>
                  {isEn
                    ? 'Need help with a bug or score review? Clicking below auto-copies diagnostic info and opens KakaoTalk.'
                    : '해결되지 않은 버그 제보·기타 문의는 아래 [1:1 오픈카카오톡 문의하기]를 눌러주세요. 진단 정보가 자동 복사됩니다.'}
                </div>

                {copyNotice && (
                  <div
                    style={{
                      padding: '8px 10px',
                      borderRadius: '9px',
                      background: 'rgba(30, 215, 96, 0.14)',
                      border: '1px solid rgba(30, 215, 96, 0.45)',
                      color: '#a7f3d0',
                      fontSize: '11.5px',
                      fontWeight: 700,
                    }}
                  >
                    {copyNotice}
                  </div>
                )}

                <button
                  type="button"
                  className="mypage-kakao-btn"
                  onClick={handleOpenKakaoSupport}
                >
                  {isEn ? 'Open 1:1 KakaoTalk Support' : '1:1 오픈카카오톡 문의하기'}
                </button>
              </div>
            )}

            {myPageView === 'guide' && (
              <div className="mypage-cs-box">
                <div className="mypage-subview-head">
                  <button
                    type="button"
                    className="mypage-back-btn"
                    onClick={() => setMyPageView('home')}
                  >
                    {isEn ? '⬅ Back' : '⬅ 뒤로가기'}
                  </button>
                  <span style={{ fontSize: '12px', fontWeight: 800, color: '#38bdf8' }}>
                    {isEn ? '4-Studio Walkthrough' : '1분 완성 4대 스튜디오'}
                  </span>
                </div>

                <div className="mypage-guide-list">
                  {guideSteps.map((step) => (
                    <div key={step.id} className="mypage-guide-card">
                      <div className="mypage-guide-head">
                        <div style={{ fontSize: '12.5px', fontWeight: 900, color: '#ffffff' }}>
                          {step.title}
                        </div>
                        <button
                          type="button"
                          className="mypage-guide-jump-btn"
                          onClick={() => {
                            setActiveStudioTab(step.tab);
                            closeMyPage();
                          }}
                        >
                          {isEn ? 'Open →' : '이동 →'}
                        </button>
                      </div>
                      <ul className="mypage-guide-bullets">
                        {step.bullets.map((line, bIdx) => (
                          <li key={bIdx}>{line}</li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {myPageView === 'tracks' && (
              <div className="mypage-cs-box">
                <div className="mypage-subview-head">
                  <button
                    type="button"
                    className="mypage-back-btn"
                    onClick={() => {
                      setConfirmClearAll(false);
                      setMyPageView('home');
                    }}
                  >
                    {isEn ? '⬅ Back' : '⬅ 뒤로가기'}
                  </button>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '12px', fontWeight: 800, color: '#7dd3fc' }}>
                      {history.length} / {MAX_HISTORY_ITEMS}
                    </span>
                    {history.length > 0 && (
                      <button
                        type="button"
                        className="mypage-track-del-btn"
                        style={{ marginLeft: 0 }}
                        onClick={() => setConfirmClearAll((prev) => !prev)}
                      >
                        {isEn ? 'Clear All' : '전체 비우기'}
                      </button>
                    )}
                  </div>
                </div>

                {confirmClearAll && history.length > 0 && (
                  <div className="mypage-clear-confirm-row">
                    <span>
                      {isEn
                        ? `Delete all ${history.length} saved tracks?`
                        : `저장된 ${history.length}곡을 모두 삭제할까요? (복구 불가)`}
                    </span>
                    <div style={{ display: 'flex', gap: '6px', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="mypage-track-btn"
                        onClick={() => setConfirmClearAll(false)}
                      >
                        {isEn ? 'Cancel' : '취소'}
                      </button>
                      <button
                        type="button"
                        className="mypage-track-del-btn"
                        style={{ marginLeft: 0, background: 'rgba(239, 68, 68, 0.25)', color: '#ffffff' }}
                        onClick={handleClearAllHistory}
                      >
                        {isEn ? 'Delete All' : '전체 삭제'}
                      </button>
                    </div>
                  </div>
                )}

                {history.length === 0 ? (
                  <div className="mypage-empty-tracks">
                    {isEn
                      ? 'No saved track analyses yet.\nUpload a demo track in Tab 1 to start tracking your score growth!'
                      : '아직 저장된 분석 곡이 없습니다.\n1번 탭에서 데모 곡을 올리면 버전별 점수 성장 기록이 여기에 차곡차곡 쌓여요!'}
                  </div>
                ) : (
                  <div className="mypage-track-list">
                    {history.map((item) => {
                      const m = extractMetrics(item.data);
                      const badgeColor =
                        item.data.prediction_tier === 2 ? '#1ed760' : item.data.prediction_tier === 1 ? '#a78bfa' : '#a1a1aa';
                      const prevMatch = findBestPreviousMatch(item.data, history, item.id);
                      const delta = prevMatch?.entry
                        ? Math.round((m.overall - extractMetrics(prevMatch.entry.data).overall) * 10) / 10
                        : null;

                      return (
                        <div key={item.id} className="mypage-track-item">
                          <div className="mypage-track-top">
                            <div style={{ minWidth: 0 }}>
                              <div
                                style={{
                                  fontSize: '13px',
                                  fontWeight: 850,
                                  color: '#ffffff',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {item.data.file_name}
                              </div>
                              <div className="mypage-track-meta">
                                {(item.data.detected_genre || item.data.genre || 'POP').toUpperCase()} · {Math.round(m.tempo || 0)} BPM · {item.dateLabel || item.timestamp}
                              </div>
                            </div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexShrink: 0 }}>
                              {delta !== null && delta !== 0 && (
                                <span
                                  style={{
                                    fontSize: '10.5px',
                                    fontWeight: 900,
                                    color: delta > 0 ? '#1ed760' : '#fbbf24',
                                    background: delta > 0 ? 'rgba(30, 215, 96, 0.14)' : 'rgba(251, 191, 36, 0.14)',
                                    padding: '2px 7px',
                                    borderRadius: '999px',
                                  }}
                                >
                                  {delta > 0 ? `▲+${delta}` : `▼${delta}`}
                                </span>
                              )}
                              <span
                                style={{
                                  color: badgeColor,
                                  border: `1px solid ${badgeColor}55`,
                                  background: `${badgeColor}15`,
                                  padding: '3px 9px',
                                  borderRadius: '999px',
                                  fontSize: '11.5px',
                                  fontWeight: 850,
                                }}
                              >
                                {isEn ? `${m.overall} pts` : `${m.overall}점`}
                              </span>
                            </div>
                          </div>

                          <div className="mypage-track-actions">
                            <button
                              type="button"
                              className="mypage-track-btn primary"
                              onClick={() => {
                                setActiveStudioTab('single');
                                setPendingTrackAction({ type: 'open_report', entry: item });
                                closeMyPage();
                              }}
                            >
                              {isEn ? 'Open Report' : '리포트 열기'}
                            </button>
                            <button
                              type="button"
                              className="mypage-track-btn compare"
                              onClick={() => {
                                setActiveStudioTab('single');
                                setPendingTrackAction({ type: 'pin_compare', entry: item });
                                closeMyPage();
                              }}
                            >
                              {isEn ? 'Compare New Mix' : '수정본 비교'}
                            </button>
                            <button
                              type="button"
                              className="mypage-track-del-btn"
                              onClick={() => handleDeleteHistoryItem(item.id)}
                            >
                              {isEn ? 'Delete ✕' : '삭제 ✕'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {welcomeModal && (
        <div className="kkiri-exit-backdrop" onClick={() => setWelcomeModal(null)}>
          <div
            className="kkiri-exit-card kkiri-welcome-modal"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
          >
            <div className="kkiri-exit-avatar-wrap">
              <img src="/kkiri-mascot.webp" alt="KKIRI" className="kkiri-mascot-hero" />
            </div>
            <div className="kkiri-welcome-eyebrow">WELCOME TO KKIRI STUDIO</div>
            <div className="kkiri-exit-title">
              {isEn
                ? `Welcome, ${welcomeModal.displayName}!`
                : `반가워요, ${welcomeModal.displayName}님!`}
            </div>
            <p className="kkiri-exit-body">
              {isEn
                ? "Your studio is ready — let's polish your next hit together."
                : '당신의 다음 발매곡을 함께 다듬을 스튜디오가 준비됐어요.'}
            </p>
            <div className="kkiri-welcome-gifts">
              {useUnifiedEconomy ? (
                <>
                  <div className="kkiri-welcome-gift-row">
                    <span className="kkiri-welcome-gift-label">
                      {isEn ? 'Daily Free Pass' : '매일 무료 패스'}
                    </span>
                    <strong className="kkiri-welcome-gift-val">
                      {isEn
                        ? '10 Scans · 1 Master · 1 Coach'
                        : '1곡 분석 10회 · 마스터링 1회 · 코치 1회'}
                    </strong>
                  </div>
                  <div className="kkiri-welcome-gift-row">
                    <span className="kkiri-welcome-gift-label">
                      {isEn ? '🐚 Today’s Missions' : '🐚 오늘의 미션 조개'}
                    </span>
                    <strong className="kkiri-welcome-gift-val accent">
                      {isEn
                        ? 'Earn up to 20 🐚 via attendance & missions'
                        : '출석·미션으로 최대 20개 무료 적립'}
                    </strong>
                  </div>
                </>
              ) : (
                <>
                  <div className="kkiri-welcome-gift-row">
                    <span className="kkiri-welcome-gift-label">
                      {isEn ? 'Welcome Gift' : '가입 환영 선물'}
                    </span>
                    <strong className="kkiri-welcome-gift-val">
                      {isEn ? `🐚 ${welcomeModal.tokens} Shells credited` : `🐚 조개 ${welcomeModal.tokens}개 지급 완료`}
                    </strong>
                  </div>
                  <div className="kkiri-welcome-gift-row">
                    <span className="kkiri-welcome-gift-label">
                      {isEn ? '1st Track Bonus' : '첫 1곡 분석 선물'}
                    </span>
                    <strong className="kkiri-welcome-gift-val accent">
                      {isEn ? '+6 🐚 more (10 total)' : '첫 곡 분석 시 🐚 +6개 (총 10개)'}
                    </strong>
                  </div>
                </>
              )}
            </div>
            <button
              type="button"
              className="kkiri-welcome-cta"
              onClick={() => {
                setWelcomeModal(null);
                setActiveStudioTab('single');
                setSingleViewStep('input');
              }}
            >
              {isEn ? 'Analyze My First Track →' : '내 첫 곡 분석하러 가기 →'}
            </button>
          </div>
        </div>
      )}

      {exitModalOpen && (
        <div className="kkiri-exit-backdrop" onClick={handleStayInStudio}>
          <div className="kkiri-exit-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="kkiri-exit-avatar-wrap">
              <img src="/kkiri-mascot.webp" alt="KKIRI" className="kkiri-mascot-hero" />
            </div>
            <div className="kkiri-exit-title">
              {isEn
                ? 'Wrapping up your studio session already?'
                : '프로듀서님, 벌써 스튜디오 퇴근하시나요?'}
            </div>
            <p className="kkiri-exit-body">
              {isEn
                ? "KKIRI's ears are always open in the studio! Come back anytime with a new demo or revised mix to track your growth 🐚"
                : 'KKIRI는 언제든 귀 열어두고 스튜디오에서 기다릴게요! 새 데모나 믹스 수정본이 생기면 언제든 다시 들려주세요 🐚'}
            </p>
            <div className="kkiri-exit-actions">
              <button
                type="button"
                className="kkiri-exit-stay-btn"
                onClick={handleStayInStudio}
              >
                {isEn ? 'Stay in Studio' : '조금 더 작업할래요'}
              </button>
              <button
                type="button"
                className="kkiri-exit-leave-btn"
                onClick={handleConfirmExitApp}
              >
                {isEn ? 'Leave Studio' : '네, 퇴근할게요'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 모바일 전용 하단 고정 4탭 네비게이션 바 (768px 이하: 1곡 분석 · 보정 · 마스터링 · 라임) */}
      {!hubEmbedded && (
      <nav className="mobile-bottom-nav" aria-label={isEn ? 'Studio bottom navigation' : '스튜디오 하단 탭 메뉴'}>
        <button
          type="button"
          className={`mobile-nav-item ${activeStudioTab === 'single' ? 'active-single' : ''}`}
          onClick={() => setActiveStudioTab('single')}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M3 12h2l2-5 3 10 3-14 3 12 2-3h3" />
          </svg>
          <span>{isEn ? 'Track' : '1곡 분석'}</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeStudioTab === 'mixing' ? 'active-mixing' : ''}`}
          onClick={() => setActiveStudioTab('mixing')}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z" />
            <path d="M20 3v4" />
            <path d="M22 5h-4" />
          </svg>
          <span>{isEn ? 'Sound Polish' : '사운드 보정'}</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeStudioTab === 'master' ? 'active-master' : ''}`}
          onClick={() => setActiveStudioTab('master')}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <line x1="4" y1="21" x2="4" y2="14" />
            <line x1="4" y1="10" x2="4" y2="3" />
            <line x1="12" y1="21" x2="12" y2="12" />
            <line x1="12" y1="8" x2="12" y2="3" />
            <line x1="20" y1="21" x2="20" y2="16" />
            <line x1="20" y1="12" x2="20" y2="3" />
            <line x1="2" y1="14" x2="6" y2="14" />
            <line x1="10" y1="8" x2="14" y2="8" />
            <line x1="18" y1="16" x2="22" y2="16" />
          </svg>
          <span>{isEn ? 'Master' : '마스터링'}</span>
        </button>

        <button
          type="button"
          className={`mobile-nav-item ${activeStudioTab === 'rhyme' ? 'active-rhyme' : ''}`}
          onClick={() => setActiveStudioTab('rhyme')}
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 7h12" />
            <path d="M4 12h16" />
            <path d="M4 17h9" />
            <circle cx="18.5" cy="17" r="2.5" />
          </svg>
          <span>{isEn ? 'Rhyme' : '라임'}</span>
        </button>
      </nav>
      )}
    </div>
    </div>
  );
}
