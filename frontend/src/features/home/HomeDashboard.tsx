import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  ChevronDown,
  ClipboardCheck,
  Disc3,
  FolderInput,
  FolderOutput,
  ImagePlus,
  MessageSquareText,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useLanguage } from '../../shared/i18n/LanguageContext';
import { useGlobalPlayer, type PlayerTrack } from '../../shared/player/GlobalPlayerContext';

type HeroAbMode = 'before' | 'after';

const HERO_DEMO_DURATION_SEC = 18;

const HOME_ARTWORK_SHOWCASE = [
  {
    id: 'auto',
    src: '/assets/studio/cover-samples/auto.webp',
    labelKo: 'AI 자동 디렉팅',
    labelEn: 'AI Auto',
  },
  {
    id: 'analog_film',
    src: '/assets/studio/cover-samples/analog_film.webp',
    labelKo: '아날로그 필름',
    labelEn: 'Analog Film',
  },
  {
    id: 'y2k_chrome',
    src: '/assets/studio/cover-samples/y2k_chrome.webp',
    labelKo: 'Y2K 크롬',
    labelEn: 'Y2K Chrome',
  },
  {
    id: 'emotional_anime',
    src: '/assets/studio/cover-samples/emotional_anime.webp',
    labelKo: '감성 애니',
    labelEn: 'Anime',
  },
  {
    id: 'minimal_typo',
    src: '/assets/studio/cover-samples/minimal_typo.webp',
    labelKo: '미니멀 타이포',
    labelEn: 'Minimal',
  },
  {
    id: 'dark_cyberpunk',
    src: '/assets/studio/cover-samples/dark_cyberpunk.webp',
    labelKo: '다크 사이버',
    labelEn: 'Dark Cyber',
  },
] as const;

const ARTWORK_FAN_ANGLES = [-9, -5.4, -1.8, 1.8, 5.4, 9] as const;
const ARTWORK_FAN_DROPS = [14, 5, 0, 0, 5, 14] as const;
const ARTWORK_WAVE_INTERVAL_MS = 2800;

const CREATIVE_TOOLS_PREVIEW = [
  {
    id: 'cover',
    target: '/creative?tab=cover',
    labelKo: 'AI 아트워크',
    labelEn: 'AI Artwork',
    descKo: '2단계 · 구도 5종',
    descEn: '2-Step · 5 Layouts',
    icon: Sparkles,
  },
  {
    id: 'photo-cover',
    target: '/creative?tab=photo-cover',
    labelKo: '커버 에디터',
    labelEn: 'Cover Editor',
    descKo: '무제한 무료 · 3000px',
    descEn: 'Unlimited · 3000px',
    icon: ImagePlus,
  },
  {
    id: 'title',
    target: '/creative?tab=title',
    labelKo: '타이틀 선정',
    labelEn: 'Title Picker',
    descKo: '2~10곡 공정 비교',
    descEn: '2–10 Track Battle',
    icon: Trophy,
  },
  {
    id: 'rhyme',
    target: '/creative?tab=rhyme',
    labelKo: '작사 · 라임',
    labelEn: 'Lyrics & Rhyme',
    descKo: '한·영 운율 · 무료',
    descEn: 'KR/EN Rhyme · Free',
    icon: MessageSquareText,
  },
] as const;

const HERO_MANAGER_POSES = [
  {
    id: 'wave',
    src: '/assets/kkiri-manager.webp',
    bubbleKo: '어떤 게 필요하세요?',
    bubbleEn: 'Need a hand?',
  },
  {
    id: 'think',
    src: '/assets/kkiri-manager-think.webp',
    bubbleKo: '타이틀곡 고민되세요?',
    bubbleEn: 'Stuck on a title track?',
  },
  {
    id: 'listen',
    src: '/assets/kkiri-manager-listen.webp',
    bubbleKo: '발매 순서 막막하세요?',
    bubbleEn: 'Planning a release?',
  },
] as const;

const HERO_MANAGER_POSE_INTERVAL_MS = 14000;

const HERO_DEMO_TRACK_IDS = {
  before: 'hero-demo:before',
  after: 'hero-demo:after',
} as const;

const HERO_DEMO_SCORES: Record<HeroAbMode, { score: number; delta?: string }> = {
  before: { score: 75 },
  after: { score: 84, delta: '+8.6' },
};

const HERO_DEMO_DIAGNOSIS = [
  {
    priority: 1,
    warnCardClass: 'border-rose-500/30 bg-rose-500/[0.08]',
    badgeClass: 'border-rose-500/35 bg-rose-500/15 text-rose-300',
    iconClass: 'text-rose-400',
    titleClassBefore: 'text-rose-300',
    rankKo: '1순위',
    rankEn: 'P1',
    titleKo: '보컬 선명도 · 저역 정리',
    titleEn: 'Vocal Clarity & Low-End',
    beforeKo: '반주 중·저역(246·445Hz)에 보컬이 묻혀 가사 전달력이 떨어져요',
    beforeEn: 'Vocals sit behind dense 246/445Hz low-mids, reducing lyric clarity',
    afterIssueKo: '반주 중·저역(246·445Hz)에 보컬 묻힘',
    afterResultKo: '보컬 전면 배치 · 저역 정리 완료',
    afterIssueEn: 'Vocal masked by 246/445Hz low-mids',
    afterResultEn: 'Forward vocal · cleaner low-end',
    shortBeforeKo: '중·저역에 보컬 묻힘 진단',
    shortBeforeEn: 'Vocals masked by low-mids',
    shortIssueKo: '보컬 묻힘',
    shortIssueEn: 'Masked vocal',
    shortResultKo: '보컬 전면 · 저역 정리',
    shortResultEn: 'Forward vocal · clean lows',
  },
  {
    priority: 2,
    warnCardClass: 'border-amber-400/30 bg-amber-500/[0.08]',
    badgeClass: 'border-amber-400/35 bg-amber-500/15 text-amber-300',
    iconClass: 'text-amber-400',
    titleClassBefore: 'text-amber-300',
    rankKo: '2순위',
    rankEn: 'P2',
    titleKo: '상업 음압 · 피크 안전',
    titleEn: 'Loudness & True Peak',
    beforeKo: '상업 기준 대비 -12.6 LUFS로 작고, 피크 여유(-0.4 dBTP)가 부족해요',
    beforeEn: 'Quieter than streaming targets (-12.6 LUFS) with tight -0.4 dBTP headroom',
    afterIssueKo: '-12.6 LUFS 음압·피크 여유 부족',
    afterResultKo: '-10.1 LUFS · 피크 안전(-1.0 dBTP)',
    afterIssueEn: '-12.6 LUFS · tight -0.4 dBTP peak',
    afterResultEn: '-10.1 LUFS · safe -1.0 dBTP',
    shortBeforeKo: '음압 부족(-12.6) · 피크 위험',
    shortBeforeEn: 'Low loudness (-12.6) · tight peak',
    shortIssueKo: '-12.6 LUFS',
    shortIssueEn: '-12.6 LUFS',
    shortResultKo: '-10.1 · -1.0 dBTP',
    shortResultEn: '-10.1 · -1.0 dBTP',
  },
] as const;

function formatShortSec(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const SAMPLE_WAVEFORM_BARS = [
  24, 34, 28, 42, 30, 48, 36, 52, 32, 44,
  78, 92, 98, 88, 95, 84, 72,
  26, 20, 16, 18, 22, 18, 24, 38, 30, 46, 54, 42, 36, 28, 22,
];

const RELEASE_INPUT_CHIPS = [
  { labelKo: '음원.wav', labelEn: 'Audio.wav' },
  { labelKo: '커버.jpg', labelEn: 'Cover.jpg' },
  { labelKo: '가사.txt', labelEn: 'Lyrics.txt' },
  { labelKo: '양식.xlsx', labelEn: 'Sheet.xlsx' },
] as const;

const RELEASE_OUTPUT_CHIPS = [
  { labelKo: '서식 보존 XLSX', labelEn: 'Styled XLSX' },
  { labelKo: 'DOCX', labelEn: 'DOCX' },
  { labelKo: 'DDEX ZIP', labelEn: 'DDEX ZIP' },
  { labelKo: '납품 폴더', labelEn: 'Delivery Folder' },
] as const;

const RELEASE_FLOW_INTERVAL_MS = 2400;

interface HomeDashboardProps {
  onOpenSupportBot?: (opts?: string | { question?: string; chipId?: string }) => void;
}

export function HomeDashboard({ onOpenSupportBot }: HomeDashboardProps) {
  const navigate = useNavigate();
  const { isEn } = useLanguage();
  const {
    current,
    isPlaying,
    currentTime,
    duration,
    progress,
    playTrack,
    loadTrack,
    seekToTime,
  } = useGlobalPlayer();
  const [heroAbMode, setHeroAbMode] = useState<HeroAbMode>('after');
  const [mascotPoseIdx, setMascotPoseIdx] = useState(0);
  const [mascotHovered, setMascotHovered] = useState(false);
  const [hoveredArtworkIdx, setHoveredArtworkIdx] = useState<number | null>(null);
  const [artworkWaveIdx, setArtworkWaveIdx] = useState(0);
  const [releaseFlowStage, setReleaseFlowStage] = useState(0);
  const [releaseHovered, setReleaseHovered] = useState(false);

  useEffect(() => {
    HERO_MANAGER_POSES.slice(1).forEach((pose) => {
      const img = new Image();
      img.src = pose.src;
    });
  }, []);

  useEffect(() => {
    if (mascotHovered) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setMascotPoseIdx((prev) => (prev + 1) % HERO_MANAGER_POSES.length);
    }, HERO_MANAGER_POSE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [mascotHovered]);

  useEffect(() => {
    if (hoveredArtworkIdx !== null) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setArtworkWaveIdx((prev) => (prev + 1) % HOME_ARTWORK_SHOWCASE.length);
    }, ARTWORK_WAVE_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [hoveredArtworkIdx]);

  useEffect(() => {
    if (releaseHovered) return;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      setReleaseFlowStage((prev) => (prev + 1) % 3);
    }, RELEASE_FLOW_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [releaseHovered]);

  const activeManagerPose = HERO_MANAGER_POSES[mascotPoseIdx] ?? HERO_MANAGER_POSES[0];
  const activeArtworkIdx =
    hoveredArtworkIdx !== null ? hoveredArtworkIdx : artworkWaveIdx % HOME_ARTWORK_SHOWCASE.length;
  const activeArtwork = HOME_ARTWORK_SHOWCASE[activeArtworkIdx] ?? HOME_ARTWORK_SHOWCASE[0];

  const heroDemoTracks = useMemo<Record<HeroAbMode, PlayerTrack>>(
    () => ({
      before: {
        id: HERO_DEMO_TRACK_IDS.before,
        title: isEn ? 'Before (Raw Sum) · In Peace' : 'Before (원음 합본) · In Peace',
        artist: 'Alex Beroza ft. Snowflake (CC BY 3.0)',
        src: '/audio/demo-inpeace-before.mp3',
        source: 'studio',
      },
      after: {
        id: HERO_DEMO_TRACK_IDS.after,
        title: isEn ? 'After (2-Track Mix+Master) · In Peace' : 'After (2트랙 믹스+마스터) · In Peace',
        artist: 'Alex Beroza ft. Snowflake (CC BY 3.0)',
        src: '/audio/demo-inpeace-after.mp3',
        source: 'studio',
      },
    }),
    [isEn],
  );

  useEffect(() => {
    if (current?.id === HERO_DEMO_TRACK_IDS.before) {
      setHeroAbMode('before');
    } else if (current?.id === HERO_DEMO_TRACK_IDS.after) {
      setHeroAbMode('after');
    }
  }, [current?.id]);

  const isHeroDemoInPlayer =
    current?.id === HERO_DEMO_TRACK_IDS.before || current?.id === HERO_DEMO_TRACK_IDS.after;
  const isHeroDemoPlaying = Boolean(isHeroDemoInPlayer && isPlaying);
  const heroClipDur = isHeroDemoInPlayer && duration > 0 ? duration : HERO_DEMO_DURATION_SEC;
  const heroElapsedSec = isHeroDemoInPlayer ? Math.min(heroClipDur, currentTime) : 0;
  const heroProgressPct = isHeroDemoInPlayer ? progress : 0;
  const activeHeroScores = HERO_DEMO_SCORES[heroAbMode];

  const handleHeroTogglePlay = () => {
    playTrack(heroDemoTracks[heroAbMode]);
  };

  const handleHeroSwitchMode = (nextMode: HeroAbMode) => {
    if (nextMode === heroAbMode) return;
    setHeroAbMode(nextMode);
    if (!isHeroDemoInPlayer) return;
    const nextTrack = heroDemoTracks[nextMode];
    const savedSec = currentTime;
    if (isPlaying) {
      playTrack(nextTrack, undefined, { startAt: savedSec, forcePlay: true });
    } else {
      loadTrack(nextTrack);
      if (savedSec > 0) seekToTime(savedSec);
    }
  };

  const handleHeroWaveformSeek = (idx: number) => {
    const ratio = (idx + 0.5) / SAMPLE_WAVEFORM_BARS.length;
    const targetSec = Math.max(0, Math.min(heroClipDur, ratio * heroClipDur));
    if (isHeroDemoInPlayer) {
      seekToTime(targetSec);
      if (!isPlaying) {
        playTrack(heroDemoTracks[heroAbMode], undefined, { startAt: targetSec, forcePlay: true });
      }
    } else {
      playTrack(heroDemoTracks[heroAbMode], undefined, { startAt: targetSec, forcePlay: true });
    }
  };

  return (
    <div className="kkiri-home-wrap @container/home mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-4 px-3 pb-8 pt-3 sm:gap-5 sm:px-5 sm:pt-4">
      {/* 1. Hero Section: Clear Studio & Release Identity + Dr. KKIRI + Sample Card */}
      <section className="kkiri-home-hero @container/hero relative overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#101c15] via-[#101014] to-[#121218] p-3 shadow-[0_16px_48px_rgba(0,0,0,0.45)] sm:p-6 @[1040px]/home:p-7">
        <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#1ed760]/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-10 h-64 w-64 rounded-full bg-[#8b5cf6]/10 blur-3xl" />

        <div className="kkiri-home-hero-grid relative grid grid-cols-1 items-center gap-3 @[980px]/hero:grid-cols-12 @[980px]/hero:gap-6">
          {/* Left 7 Cols: Pitch Copy + Clickable 3D Kkiri Manager */}
          <div className="flex flex-col gap-4 @[560px]/hero:flex-row @[560px]/hero:items-center @[560px]/hero:gap-5 @[980px]/hero:col-span-7 @[980px]/hero:gap-5">
            <div className="min-w-0 flex-1 space-y-2.5 sm:space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2 sm:space-y-2.5">
                  <div className="inline-flex items-center rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide text-[#4ade80] sm:text-[11px]">
                    <span>
                      {isEn
                        ? 'ALL-IN-ONE ARTIST RELEASE WORKSPACE'
                        : '아티스트를 위한 발매 워크스페이스'}
                    </span>
                  </div>
                  <h1 className="break-keep text-[clamp(20px,1.9vw,32px)] font-extrabold leading-[1.24] tracking-[-0.025em] text-zinc-50 @[1220px]/hero:text-[34px]">
                    {isEn ? (
                      <>
                        Before you release,
                        <br />
                        from <span className="text-[#1ed760]">precision scan</span> to launch
                      </>
                    ) : (
                      <>
                        발매 전 내 곡,
                        <br />
                        <span className="text-[#1ed760]">정밀 진단</span>부터 발매까지
                      </>
                    )}
                  </h1>
                  <p className="max-w-lg break-keep text-[13px] leading-relaxed text-zinc-300 @[640px]/hero:text-[14.5px]">
                    {isEn ? (
                      <>
                        Sound analysis, album covers, and release docs in one place.{' '}
                        <strong className="font-semibold text-white">100% free</strong>.
                      </>
                    ) : (
                      <>
                        사운드 분석·앨범 커버·유통 문서까지 한 번에.{' '}
                        <strong className="font-semibold text-white">100% 무료</strong>.
                      </>
                    )}
                  </p>
                </div>

                {/* Compact Clickable Mobile Mascot */}
                <button
                  type="button"
                  onClick={() => onOpenSupportBot?.()}
                  aria-label={isEn ? 'Ask Kkiri Manager' : '끼리 매니저에게 물어보기'}
                  className="group relative shrink-0 cursor-pointer select-none border-0 bg-transparent p-0 @[560px]/hero:hidden"
                >
                  <div className="pointer-events-none absolute inset-1 rounded-full bg-gradient-to-tr from-[#1ed760]/25 to-[#8b5cf6]/25 blur-xl" />
                  <div className="pointer-events-none absolute -bottom-1 left-1/2 h-2.5 w-3/4 -translate-x-1/2 rounded-full bg-black/55 blur-sm" />
                  <div className="kkiri-manager-idle relative h-[84px] w-[84px] min-[400px]:h-[98px] min-[400px]:w-[98px] min-[480px]:h-[112px] min-[480px]:w-[112px]">
                    {HERO_MANAGER_POSES.map((pose, idx) => (
                      <img
                        key={pose.id}
                        src={pose.src}
                        alt={isEn ? 'KKIRI Studio Manager Mascot' : '끼리 매니저 마스코트'}
                        width={112}
                        height={112}
                        decoding="async"
                        fetchPriority={idx === 0 ? 'high' : undefined}
                        aria-hidden={idx !== mascotPoseIdx}
                        className={`h-full w-full object-contain drop-shadow-[0_10px_20px_rgba(30,215,96,0.24)] transition-opacity duration-700 ease-in-out ${
                          idx === 0 ? 'relative' : 'pointer-events-none absolute inset-0'
                        } ${idx === mascotPoseIdx ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                      />
                    ))}
                  </div>
                </button>
              </div>

              <div className="flex flex-col items-start gap-1.5 sm:gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/studio')}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl bg-[#1ed760] px-4 py-2.5 text-[13px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.28)] transition hover:brightness-105 sm:px-5 sm:py-3 sm:text-[13.5px]"
                >
                  <span>{isEn ? 'Analyze My Track Free' : '내 곡 무료로 분석하기'}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.4} />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/studio?tab=mixing')}
                  className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-[12px] font-medium text-zinc-400 transition hover:text-zinc-100 sm:text-[12.5px]"
                >
                  <span>
                    {isEn
                      ? 'Continue to AI Mix & Mastering after scan →'
                      : '분석 후 믹스·마스터링까지 이어져요 →'}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-[11px] text-zinc-400 sm:text-[12px]">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#1ed760]" strokeWidth={2} />
                <span className="break-keep">
                  {isEn ? (
                    <>
                      <strong className="font-semibold text-zinc-200">Zero-Retention</strong> · 1-track scan without signup · Deleted immediately
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold text-zinc-200">Zero-Retention</strong> · 가입 없이 1곡 분석 · 분석 후 즉시 삭제
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* Clickable 3D Kkiri Manager with Crisp 1-Line Speech Bubble & Bottom CTA Pill (Desktop & Tablet) */}
            <button
              type="button"
              onClick={() => onOpenSupportBot?.()}
              onMouseEnter={() => setMascotHovered(true)}
              onMouseLeave={() => setMascotHovered(false)}
              aria-label={isEn ? 'Ask Kkiri Manager' : '끼리 매니저에게 물어보기'}
              className="group relative mx-auto hidden shrink-0 cursor-pointer select-none flex-col items-center border-0 bg-transparent px-0 pb-0 pt-11 text-center @[560px]/hero:mx-0 @[560px]/hero:inline-flex"
            >
              <span className="absolute left-1/2 top-0 z-10 -translate-x-1/2">
                <span className="kkiri-bubble-float relative inline-flex items-center whitespace-nowrap rounded-2xl border border-white/90 bg-[#f5f7fa] px-4 py-2 text-[13px] font-extrabold leading-none tracking-[-0.015em] text-[#0b0d12] shadow-[0_10px_28px_rgba(0,0,0,0.58),0_0_20px_rgba(30,215,96,0.24)] transition-all duration-200 group-hover:scale-[1.03] group-hover:border-[#1ed760] group-hover:shadow-[0_12px_32px_rgba(0,0,0,0.65),0_0_24px_rgba(30,215,96,0.38)]">
                  <span>
                    {isEn ? activeManagerPose.bubbleEn : activeManagerPose.bubbleKo}
                  </span>
                  <span
                    className="absolute -bottom-[5px] left-1/2 h-2.5 w-2.5 -translate-x-1/2 rotate-45 border-b border-r border-white/90 bg-[#f5f7fa] transition-colors duration-200 group-hover:border-[#1ed760]"
                    aria-hidden="true"
                  />
                </span>
              </span>

              <div className="relative">
                <div className="pointer-events-none absolute inset-x-3 bottom-3 top-2 rounded-full bg-gradient-to-tr from-[#1ed760]/25 via-[#1ed760]/10 to-[#8b5cf6]/25 blur-2xl transition-opacity duration-200 group-hover:opacity-100" />
                <div className="kkiri-shadow-breathe pointer-events-none absolute bottom-0 left-1/2 h-4 w-[72%] -translate-x-1/2 rounded-full bg-black/60 blur-md" />
                <div className="relative transition-transform duration-200 group-hover:-translate-y-1 group-hover:scale-[1.04] active:scale-[0.98]">
                  <div className="kkiri-home-mascot kkiri-manager-idle relative h-[168px] w-[168px] @[640px]/hero:h-[192px] @[640px]/hero:w-[192px] @[1140px]/hero:h-[234px] @[1140px]/hero:w-[234px] @[1320px]/hero:h-[256px] @[1320px]/hero:w-[256px]">
                    {HERO_MANAGER_POSES.map((pose, idx) => (
                      <img
                        key={pose.id}
                        src={pose.src}
                        alt={isEn ? 'KKIRI Studio Manager Mascot' : '끼리 매니저 마스코트'}
                        width={260}
                        height={260}
                        decoding="async"
                        fetchPriority={idx === 0 ? 'high' : undefined}
                        aria-hidden={idx !== mascotPoseIdx}
                        className={`h-full w-full object-contain drop-shadow-[0_14px_28px_rgba(30,215,96,0.24)] transition-opacity duration-700 ease-in-out ${
                          idx === 0 ? 'relative' : 'pointer-events-none absolute inset-0'
                        } ${idx === mascotPoseIdx ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                      />
                    ))}
                  </div>
                </div>
              </div>

              <span className="relative z-10 mt-2.5 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-[#1ed760]/65 bg-[#0d2818]/95 px-3.5 py-1.5 text-[12px] font-extrabold leading-none tracking-[-0.01em] text-[#4ade80] shadow-[0_6px_18px_rgba(0,0,0,0.5),0_0_16px_rgba(30,215,96,0.22)] transition-all duration-200 group-hover:border-[#1ed760] group-hover:bg-[#1ed760] group-hover:text-[#04150a]">
                <span
                  className="h-1.5 w-1.5 rounded-full bg-[#1ed760] shadow-[0_0_8px_#1ed760] transition-colors duration-200 group-hover:bg-[#04150a]"
                  aria-hidden="true"
                />
                <span>{isEn ? 'Tap me to ask' : '저를 눌러 물어보세요'}</span>
                <span
                  className="inline-block transition-transform duration-200 group-hover:translate-x-0.5"
                  aria-hidden="true"
                >
                  →
                </span>
              </span>
            </button>
          </div>

          {/* Right 5 Cols: Real Live Before / After Demo Showcase */}
          <div className="@[980px]/hero:col-span-5">
            <div className="kkiri-home-ab-card flex flex-col gap-2 rounded-2xl border border-white/[0.11] bg-[#121216]/95 p-2.5 shadow-2xl sm:gap-3.5 sm:p-5">
              {/* 1. Card Header: Sample Diagnosis Report + Score Pill */}
              <div className="flex items-center justify-between gap-2 sm:items-start sm:gap-2.5">
                <div className="min-w-0">
                  <div className="hidden text-[11px] font-semibold text-zinc-400 sm:block">
                    {isEn ? 'Sample Diagnosis Report' : '진단 리포트 예시'}
                  </div>
                  <div className="truncate font-mono-code text-[13px] font-bold text-zinc-100 sm:mt-0.5 sm:text-[13.5px]">
                    In Peace (ft. Snowflake)
                  </div>
                </div>
                {heroAbMode === 'after' ? (
                  <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-[#1ed760]/40 bg-[#1ed760]/12 px-2.5 py-1 font-mono-code tabular-nums">
                    <span className="text-[11px] font-semibold text-zinc-400">75</span>
                    <span className="text-[11px] font-bold text-[#4ade80]" aria-hidden="true">
                      →
                    </span>
                    <span className="text-[14px] font-extrabold leading-none text-[#1ed760] sm:text-[15px]">
                      {isEn ? `${activeHeroScores.score}` : `${activeHeroScores.score}점`}
                    </span>
                    <span className="rounded bg-[#1ed760]/25 px-1.5 py-0.5 text-[10px] font-extrabold leading-none text-[#4ade80]">
                      {activeHeroScores.delta}
                    </span>
                  </span>
                ) : (
                  <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-amber-400/40 bg-amber-500/12 px-2.5 py-1 font-mono-code tabular-nums">
                    <span className="text-[14px] font-extrabold leading-none text-amber-300 sm:text-[15px]">
                      {isEn ? `${activeHeroScores.score} pts` : `${activeHeroScores.score}점`}
                    </span>
                    <span className="text-[10.5px] font-semibold text-amber-200/80">
                      {isEn ? 'Before' : '보정 전'}
                    </span>
                  </span>
                )}
              </div>

              {/* 2. Body: 2 Real-Measured Priority Diagnostic Cards (Option A badges + clear After state) */}
              <div className="flex flex-col gap-1.5 sm:gap-2">
                {HERO_DEMO_DIAGNOSIS.map((item) => {
                  const Icon = item.priority === 1 ? AlertCircle : AlertTriangle;
                  const isAfter = heroAbMode === 'after';
                  return (
                    <div
                      key={item.priority}
                      className={`rounded-xl border transition-colors duration-200 ${
                        isAfter ? 'border-[#1ed760]/22 bg-[#1ed760]/[0.04]' : item.warnCardClass
                      }`}
                    >
                      {/* Desktop & Tablet (2-line detail) */}
                      <div className="hidden px-3 py-2.5 sm:block">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[10.5px] font-bold leading-none ${item.badgeClass}`}
                            >
                              {isEn ? item.rankEn : item.rankKo}
                            </span>
                            <span
                              className={`truncate text-[11.5px] font-bold ${
                                isAfter ? 'text-zinc-200' : item.titleClassBefore
                              }`}
                            >
                              {isEn ? item.titleEn : item.titleKo}
                            </span>
                          </div>
                          {isAfter ? (
                            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[#1ed760]/30 bg-[#1ed760]/15 px-2 py-0.5 text-[10.5px] font-bold leading-none text-[#4ade80]">
                              <Check className="h-3 w-3" strokeWidth={2.8} aria-hidden="true" />
                              <span>{isEn ? 'Fixed' : '개선 완료'}</span>
                            </span>
                          ) : (
                            <span
                              className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-[10.5px] font-bold leading-none ${item.badgeClass}`}
                            >
                              <Icon className="h-3 w-3" strokeWidth={2.2} aria-hidden="true" />
                              <span>{isEn ? 'Issue' : '진단됨'}</span>
                            </span>
                          )}
                        </div>
                        <p className="mt-1.5 break-keep text-[12.5px] leading-snug tabular-nums">
                          {isAfter ? (
                            <>
                              <span className="text-zinc-500 line-through decoration-zinc-600/80">
                                {isEn ? item.afterIssueEn : item.afterIssueKo}
                              </span>
                              <span className="mx-1.5 font-bold text-[#1ed760]" aria-hidden="true">
                                →
                              </span>
                              <span className="font-bold text-[#dcfce7]">
                                {isEn ? item.afterResultEn : item.afterResultKo}
                              </span>
                            </>
                          ) : (
                            <span className="text-zinc-200">
                              {isEn ? item.beforeEn : item.beforeKo}
                            </span>
                          )}
                        </p>
                      </div>

                      {/* Mobile (compact 1-line row) */}
                      <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 text-[11.5px] tabular-nums sm:hidden">
                        <div className="flex min-w-0 items-center gap-1.5">
                          <span
                            className={`inline-flex shrink-0 items-center rounded-full border px-1.5 py-0.5 text-[10px] font-bold leading-none ${item.badgeClass}`}
                          >
                            {isEn ? item.rankEn : item.rankKo}
                          </span>
                          {isAfter ? (
                            <>
                              <span className="shrink-0 text-zinc-500 line-through decoration-zinc-600/80">
                                {isEn ? item.shortIssueEn : item.shortIssueKo}
                              </span>
                              <span className="shrink-0 font-bold text-[#1ed760]" aria-hidden="true">
                                →
                              </span>
                              <span className="truncate font-bold text-[#dcfce7]">
                                {isEn ? item.shortResultEn : item.shortResultKo}
                              </span>
                            </>
                          ) : (
                            <span className="truncate text-zinc-200">
                              {isEn ? item.shortBeforeEn : item.shortBeforeKo}
                            </span>
                          )}
                        </div>
                        {isAfter ? (
                          <Check
                            className="h-3.5 w-3.5 shrink-0 text-[#1ed760]"
                            strokeWidth={2.8}
                            aria-hidden="true"
                          />
                        ) : (
                          <Icon
                            className={`h-3.5 w-3.5 shrink-0 ${item.iconClass}`}
                            strokeWidth={2.2}
                            aria-hidden="true"
                          />
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* 3. Slim 1-Bar A/B Listening Bar */}
              <div className="rounded-xl border border-white/[0.08] bg-[#0d0d11]/90 px-2.5 py-2 sm:px-3 sm:py-2.5">
                <div className="hidden items-center justify-between gap-2 sm:flex">
                  <span className="text-[11px] font-medium text-zinc-400">
                    {isEn ? 'Hear Before & After live' : '보정 전·후, 직접 들어보세요'}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap font-mono-code text-[11px] font-semibold ${
                      heroAbMode === 'after' ? 'text-[#4ade80]' : 'text-amber-300'
                    }`}
                  >
                    {isHeroDemoPlaying && (
                      <span
                        className={`h-1.5 w-1.5 animate-pulse rounded-full ${
                          heroAbMode === 'after' ? 'bg-[#1ed760]' : 'bg-amber-400'
                        }`}
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {heroAbMode === 'after'
                        ? isEn
                          ? 'After · Mix+Master'
                          : 'After · 믹스+마스터'
                        : isEn
                          ? 'Before · Raw Sum'
                          : 'Before · 원음 합본'}
                    </span>
                  </span>
                </div>

                <div className="flex items-center gap-2 sm:mt-2 sm:gap-2.5">
                  <button
                    type="button"
                    onClick={handleHeroTogglePlay}
                    aria-label={
                      isHeroDemoPlaying
                        ? isEn
                          ? 'Pause demo track'
                          : '체험 데모 일시정지'
                        : isEn
                          ? 'Play real Before / After demo'
                          : '실제 Before / After 체험 재생'
                    }
                    className={`flex h-7 w-7 shrink-0 cursor-pointer items-center justify-center rounded-full transition hover:brightness-105 sm:h-8 sm:w-8 ${
                      heroAbMode === 'after'
                        ? 'bg-[#1ed760] text-[#09090b] shadow-[0_0_16px_rgba(30,215,96,0.35)]'
                        : 'bg-amber-400 text-[#09090b] shadow-[0_0_16px_rgba(251,191,36,0.3)]'
                    }`}
                  >
                    {isHeroDemoPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" />
                    ) : (
                      <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                    )}
                  </button>

                  <div
                    className="flex h-6 flex-1 items-center justify-between gap-[2px] sm:h-7"
                    role="group"
                    aria-label={isEn ? 'Interactive demo waveform' : '체험 음원 파형 탐색'}
                  >
                    {SAMPLE_WAVEFORM_BARS.map((heightPct, idx) => {
                      const barPct = ((idx + 0.5) / SAMPLE_WAVEFORM_BARS.length) * 100;
                      const isPassed = isHeroDemoInPlayer && barPct <= heroProgressPct;
                      const isActiveHook = !isHeroDemoInPlayer && idx >= 10 && idx <= 16;
                      const barColor =
                        isPassed || isActiveHook
                          ? heroAbMode === 'after'
                            ? 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.45)]'
                            : 'bg-amber-400 shadow-[0_0_8px_rgba(251,191,36,0.4)]'
                          : 'bg-zinc-700/75 hover:bg-zinc-500';
                      return (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleHeroWaveformSeek(idx)}
                          aria-label={`${formatShortSec(((idx + 0.5) / SAMPLE_WAVEFORM_BARS.length) * heroClipDur)}`}
                          className="flex h-full flex-1 cursor-pointer items-center bg-transparent p-0"
                        >
                          <span
                            className={`block w-full rounded-full transition-colors duration-150 ${barColor}`}
                            style={{ height: `${heightPct}%` }}
                          />
                        </button>
                      );
                    })}
                  </div>

                  <span className="shrink-0 font-mono-code text-[11px] tabular-nums text-zinc-400">
                    {isHeroDemoInPlayer
                      ? formatShortSec(heroElapsedSec)
                      : formatShortSec(heroClipDur)}
                  </span>

                  <div
                    className="inline-flex shrink-0 items-center rounded-full border border-white/[0.08] bg-[#16161c] p-0.5"
                    role="tablist"
                    aria-label={isEn ? 'Before and After A/B switcher' : '보정 전후 비교 전환'}
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={heroAbMode === 'before'}
                      onClick={() => handleHeroSwitchMode('before')}
                      className={`cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        heroAbMode === 'before'
                          ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/50'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      Before
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={heroAbMode === 'after'}
                      onClick={() => handleHeroSwitchMode('after')}
                      className={`cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1 text-[11px] font-bold transition ${
                        heroAbMode === 'after'
                          ? 'bg-[#1ed760]/20 text-[#4ade80] ring-1 ring-[#1ed760]/55'
                          : 'text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      After
                    </button>
                  </div>
                </div>
              </div>

              {/* 4. Real Output Honesty + Compact CC-BY 3.0 Attribution */}
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t border-white/[0.07] pt-1.5 text-[9.5px] text-zinc-400 sm:pt-2.5 sm:text-[10.5px]">
                <span className="inline-flex items-center gap-1 font-medium text-zinc-300">
                  <Sparkles className="h-3 w-3 shrink-0 text-[#1ed760]" />
                  <span>
                    {isEn ? 'Real KKIRI output' : '실제 KKIRI 웹 출력 · 무보정'}
                  </span>
                </span>
                <span className="truncate">
                  <a
                    href="https://ccmixter.org/files/AlexBeroza/33675"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-zinc-300 underline decoration-white/25 underline-offset-2 hover:text-white"
                  >
                    Alex Beroza – In Peace
                  </a>{' '}
                  (
                  <a
                    href="https://creativecommons.org/licenses/by/3.0/"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#4ade80] underline decoration-[#1ed760]/40 underline-offset-2 hover:text-white"
                  >
                    CC BY 3.0
                  </a>
                  )
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Clean 2-Column Finish: Release 4-Step Preview (Left) + Creative Fanned AI Artwork Showcase (Right) */}
      <section className="grid grid-cols-1 gap-4 @[980px]/home:grid-cols-12">
        {/* Left 5 Cols: Release Single-Entry Visual Flow */}
        <button
          type="button"
          onClick={() => navigate('/release')}
          onMouseEnter={() => setReleaseHovered(true)}
          onMouseLeave={() => setReleaseHovered(false)}
          onFocus={() => setReleaseHovered(true)}
          onBlur={() => setReleaseHovered(false)}
          className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#111114] p-0 text-left transition hover:border-[#1ed760]/45 @[980px]/home:col-span-5"
        >
          <div className="flex w-full items-center gap-2 border-b border-white/[0.08] px-4 py-3 sm:px-5">
            <Disc3 className="h-4 w-4 shrink-0 text-[#1ed760]" />
            <h2 className="text-[14.5px] font-bold tracking-tight text-zinc-100">
              {isEn ? 'Release · Auto-Sheet Builder' : '릴리즈 · 서류 자동 작성 도구'}
            </h2>
          </div>

          <div className="flex w-full flex-1 flex-col justify-between gap-2 p-3.5 sm:p-4">
            <div className="flex flex-1 flex-col justify-center gap-1.5">
              {/* Stage 1: Input */}
              <div
                className={`rounded-xl border px-3 py-2.5 transition-all duration-300 ${
                  releaseFlowStage === 0 && !releaseHovered
                    ? 'border-[#1ed760]/55 bg-[#1ed760]/[0.07] shadow-[0_0_18px_rgba(30,215,96,0.12)]'
                    : 'border-white/[0.08] bg-[#16161B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-100">
                    <FolderInput className="h-3.5 w-3.5 text-[#4ade80]" />
                    <span>{isEn ? 'Drop Your Assets' : '내 자료 투입'}</span>
                  </span>
                  <span className="font-mono-code text-[9.5px] font-bold tracking-wider text-zinc-500">
                    INPUT
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {RELEASE_INPUT_CHIPS.map((chip) => (
                    <span
                      key={chip.labelKo}
                      className="rounded-md border border-white/[0.09] bg-[#0e0f13] px-2 py-0.5 text-[10.5px] font-medium text-zinc-300"
                    >
                      {isEn ? chip.labelEn : chip.labelKo}
                    </span>
                  ))}
                </div>
              </div>

              {/* Connector 1 -> 2 */}
              <div className="flex justify-center">
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-colors duration-300 ${
                    releaseFlowStage === 1 && !releaseHovered ? 'text-[#1ed760]' : 'text-zinc-600'
                  }`}
                  strokeWidth={2.5}
                />
              </div>

              {/* Stage 2: Local Auto Processing */}
              <div
                className={`rounded-xl border px-3 py-2.5 transition-all duration-300 ${
                  releaseFlowStage === 1 && !releaseHovered
                    ? 'border-[#1ed760]/55 bg-[#1ed760]/[0.07] shadow-[0_0_18px_rgba(30,215,96,0.12)]'
                    : 'border-white/[0.08] bg-[#16161B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-100">
                    <ClipboardCheck className="h-3.5 w-3.5 text-[#4ade80]" />
                    <span>{isEn ? 'Local Check & Sheet Mapping' : '로컬 자동 검수 · 서식 매핑'}</span>
                  </span>
                  <span className="font-mono-code text-[9.5px] font-bold tracking-wider text-zinc-500">
                    AUTO
                  </span>
                </div>
                <div className="mt-1 text-[10.5px] text-zinc-400">
                  {isEn
                    ? 'Spec check · missing fields · AI tag · original styles preserved'
                    : '규격·누락·AI 고지 자동 체크 · 원본 서식 100% 보존'}
                </div>
              </div>

              {/* Connector 2 -> 3 */}
              <div className="flex justify-center">
                <ChevronDown
                  className={`h-3.5 w-3.5 transition-colors duration-300 ${
                    releaseFlowStage === 2 && !releaseHovered ? 'text-[#1ed760]' : 'text-zinc-600'
                  }`}
                  strokeWidth={2.5}
                />
              </div>

              {/* Stage 3: Output */}
              <div
                className={`rounded-xl border px-3 py-2.5 transition-all duration-300 ${
                  releaseFlowStage === 2 && !releaseHovered
                    ? 'border-[#1ed760]/55 bg-[#1ed760]/[0.07] shadow-[0_0_18px_rgba(30,215,96,0.12)]'
                    : 'border-white/[0.08] bg-[#16161B]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-zinc-100">
                    <FolderOutput className="h-3.5 w-3.5 text-[#4ade80]" />
                    <span>{isEn ? 'Ready Delivery Package' : '완성 납품 패키지'}</span>
                  </span>
                  <span className="font-mono-code text-[9.5px] font-bold tracking-wider text-zinc-500">
                    OUTPUT
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {RELEASE_OUTPUT_CHIPS.map((chip) => (
                    <span
                      key={chip.labelKo}
                      className="rounded-md border border-[#1ed760]/25 bg-[#1ed760]/[0.08] px-2 py-0.5 text-[10.5px] font-semibold text-[#86efac]"
                    >
                      {isEn ? chip.labelEn : chip.labelKo}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-white/[0.06] pt-2 text-[11px]">
              <span className="text-zinc-400">
                {isEn ? '1-click sample folder ready' : '샘플 폴더 1클릭 체험 가능'}
              </span>
              <span className="inline-flex items-center gap-1 font-semibold text-[#4ade80] transition group-hover:text-white">
                <span>{isEn ? 'Drop files & start' : '자료 넣고 바로 시작하기'}</span>
                <ArrowRight className="h-3 w-3 transition-transform duration-200 group-hover:translate-x-0.5" />
              </span>
            </div>
          </div>
        </button>

        {/* Right 7 Cols: Creative 4-Tool Showcase with Fanned 6-Card AI Artwork Deck */}
        <div className="flex flex-col justify-between overflow-hidden rounded-xl border border-white/[0.08] bg-[#111114] @[980px]/home:col-span-7">
          <div className="relative flex items-center gap-2 border-b border-white/[0.08] bg-gradient-to-r from-[#1ed760]/[0.09] via-[#121218] to-[#8b5cf6]/[0.11] px-4 py-3 sm:px-5">
            <Sparkles className="h-4 w-4 shrink-0 text-[#1ed760]" />
            <h2 className="text-[14.5px] font-bold tracking-tight text-zinc-100">
              {isEn ? 'Creative · Release Planning Studio' : '크리에이티브 · 발매 기획 스튜디오'}
            </h2>
          </div>

          <div className="flex flex-1 flex-col justify-between gap-2.5 p-3 sm:p-3.5">
            {/* Fanned 6-Card AI Artwork Showcase (Owned Samples) */}
            <div className="relative overflow-hidden rounded-xl border border-white/[0.07] bg-gradient-to-b from-[#16161d] via-[#121217] to-[#0f1014] px-2 pb-2 pt-3.5 sm:px-4 sm:pb-2.5 sm:pt-4">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-10 top-0 h-20 rounded-full bg-[#1ed760]/[0.08] blur-2xl"
              />
              <div className="relative mx-auto flex items-end justify-center pb-2.5 pt-1 sm:pb-3">
                {HOME_ARTWORK_SHOWCASE.map((item, idx) => {
                  const isHovered = hoveredArtworkIdx === idx;
                  const isWaveActive =
                    hoveredArtworkIdx === null && artworkWaveIdx % HOME_ARTWORK_SHOWCASE.length === idx;
                  const baseRotate = ARTWORK_FAN_ANGLES[idx] ?? 0;
                  const baseY = ARTWORK_FAN_DROPS[idx] ?? 0;
                  const spreadX =
                    hoveredArtworkIdx !== null && !isHovered
                      ? idx < hoveredArtworkIdx
                        ? -8
                        : 8
                      : 0;
                  const rotateDeg = isHovered ? 0 : isWaveActive ? baseRotate * 0.35 : baseRotate;
                  const translateY = isHovered ? -14 : isWaveActive ? baseY - 9 : baseY;
                  const scale = isHovered ? 1.08 : isWaveActive ? 1.03 : 1;
                  const zIndex = isHovered ? 40 : isWaveActive ? 25 : 10 + idx;

                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigate('/creative?tab=cover')}
                      onMouseEnter={() => setHoveredArtworkIdx(idx)}
                      onMouseLeave={() => setHoveredArtworkIdx(null)}
                      onFocus={() => setHoveredArtworkIdx(idx)}
                      onBlur={() => setHoveredArtworkIdx(null)}
                      aria-label={isEn ? `Try ${item.labelEn} artwork` : `${item.labelKo} AI 아트워크 만들기`}
                      className={`group relative aspect-square w-[21%] min-w-[60px] max-w-[110px] shrink-0 cursor-pointer overflow-hidden rounded-xl border bg-[#0b0b0f] p-0 will-change-transform transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                        idx > 0 ? '-ml-[5.5%]' : ''
                      } ${
                        isHovered
                          ? 'border-[#1ed760] shadow-[0_14px_30px_rgba(0,0,0,0.72),0_0_0_1px_rgba(30,215,96,0.5)]'
                          : isWaveActive
                            ? 'border-[#1ed760]/70 shadow-[0_12px_26px_rgba(0,0,0,0.62),0_0_0_1px_rgba(30,215,96,0.3)]'
                            : 'border-white/[0.15] shadow-[0_10px_22px_rgba(0,0,0,0.5)]'
                      }`}
                      style={{
                        transform: `translate3d(${spreadX}px, ${translateY}px, 0) rotate(${rotateDeg}deg) scale(${scale})`,
                        zIndex,
                      }}
                    >
                      <img
                        src={item.src}
                        alt={isEn ? item.labelEn : item.labelKo}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>

              <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-2">
                <div className="flex items-center gap-2 text-[11px]">
                  <span className="inline-flex items-center gap-1 rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" aria-hidden="true" />
                    {isEn ? activeArtwork.labelEn : activeArtwork.labelKo}
                  </span>
                  <span className="text-zinc-400">
                    {isEn ? 'Sample AI Artwork Styles · 3000×3000' : 'AI 아트워크 화풍 샘플 · 3000×3000'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/creative?tab=cover')}
                  className="inline-flex cursor-pointer items-center gap-1 text-[11px] font-semibold text-[#4ade80] transition hover:text-white"
                >
                  <span>{isEn ? 'Create yours' : '직접 만들어보기'}</span>
                  <ArrowRight className="h-3 w-3" />
                </button>
              </div>
            </div>

            {/* 4-Tool Creative Quick Strip */}
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {CREATIVE_TOOLS_PREVIEW.map((tool) => {
                const Icon = tool.icon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => navigate(tool.target)}
                    className="flex cursor-pointer flex-col rounded-xl border border-white/[0.07] bg-[#16161B] p-2.5 text-left transition hover:border-[#1ed760]/40 hover:bg-[#1a1a21]"
                  >
                    <Icon className="h-3.5 w-3.5 text-[#4ade80]" />
                    <div className="mt-1.5 truncate text-[12px] font-bold text-zinc-100">
                      {isEn ? tool.labelEn : tool.labelKo}
                    </div>
                    <div className="mt-0.5 truncate text-[10.5px] text-zinc-400">
                      {isEn ? tool.descEn : tool.descKo}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
