import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  Disc3,
  FileText,
  FolderInput,
  FolderOutput,
  Pause,
  Play,
  ShieldCheck,
  Sparkles,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useLanguage } from '../../shared/i18n/LanguageContext';
import { useGlobalPlayer, type PlayerTrack } from '../../shared/player/GlobalPlayerContext';

interface LiveChartTrack {
  rank: number;
  id: string;
  title: string;
  artist: string;
  genre: string;
  artwork: string;
  url: string;
  release_date?: string;
  preview_url?: string;
}

interface LiveChartsPayload {
  updated_at?: string;
  updated_label?: string;
  source?: string;
  kr?: LiveChartTrack[];
  global?: LiveChartTrack[];
}

type MarketKey = 'KR' | 'GLOBAL';
type HeroAbMode = 'before' | 'after';

const HERO_DEMO_DURATION_SEC = 18;

const HERO_DEMO_TRACK_IDS = {
  before: 'hero-demo:before',
  after: 'hero-demo:after',
} as const;

const HERO_DEMO_METRICS: Record<
  HeroAbMode,
  {
    score: number;
    delta?: string;
    headlineKo: string;
    headlineEn: string;
    metaKo: string;
    metaEn: string;
    subscores: Array<{
      labelKo: string;
      labelEn: string;
      score: number;
      barClass: string;
    }>;
  }
> = {
  before: {
    score: 75,
    headlineKo: '원본 합본 · 보컬 묻힘 / 피크 경계',
    headlineEn: 'Raw Sum · Buried Vocal / Borderline Peak',
    metaKo: '음압 -12.6 LUFS · 피크 -0.44 dBTP',
    metaEn: 'Loudness -12.6 LUFS · Peak -0.44 dBTP',
    subscores: [
      { labelKo: '음압 완성도', labelEn: 'Loudness', score: 72, barClass: 'bg-amber-400' },
      { labelKo: '클리핑 안전', labelEn: 'Headroom', score: 88, barClass: 'bg-amber-400' },
      { labelKo: '보컬·저역 밸런스', labelEn: 'Vocal & Bass', score: 76, barClass: 'bg-amber-400' },
    ],
  },
  after: {
    score: 84,
    delta: '+8.6',
    headlineKo: '2트랙 믹스+마스터 · 보컬 전진 / -1.02 dBTP 안전',
    headlineEn: '2-Track Mix+Master · Clear Vocal / -1.02 dBTP',
    metaKo: '음압 -10.1 LUFS · 저역 퍼짐 0.7%',
    metaEn: 'Loudness -10.1 LUFS · Sub Side 0.7%',
    subscores: [
      { labelKo: '음압 완성도', labelEn: 'Loudness', score: 95, barClass: 'bg-[#1ed760]' },
      { labelKo: '클리핑 안전', labelEn: 'Headroom', score: 100, barClass: 'bg-[#1ed760]' },
      { labelKo: '보컬·저역 밸런스', labelEn: 'Vocal & Bass', score: 94, barClass: 'bg-[#1ed760]' },
    ],
  },
};

function formatShortSec(sec: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(sec) ? sec : 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

const SAMPLE_WAVEFORM_BARS = [
  24, 34, 28, 42, 30, 48, 36, 52, 32, 44,
  78, 92, 98, 88, 95, 84, 72,
  26, 20, 16, 18, 22, 18, 24, 38, 30, 46, 54, 42, 36, 28, 22,
];

const RELEASE_STEPS_PREVIEW = [
  {
    step: '1',
    labelKo: '자료 · 양식 넣기',
    labelEn: 'Drop Assets',
    descKo: '음원·커버·메모 드롭',
    descEn: 'Audio, cover & credits',
    icon: FolderInput,
  },
  {
    step: '2',
    labelKo: '핵심 확인 · AI 고지',
    labelEn: 'Check & AI Tag',
    descKo: '누락 항목·규격 검수',
    descEn: 'Fix gaps & format rules',
    icon: ClipboardCheck,
  },
  {
    step: '3',
    labelKo: '문서 확인',
    labelEn: 'Review Docs',
    descKo: '엑셀·워드·웹복사 카드',
    descEn: 'Sheets, DOCX & portal copy',
    icon: FileText,
  },
  {
    step: '4',
    labelKo: '납품 폴더 저장',
    labelEn: 'Export Folder',
    descKo: '유통 제출용 패키지 완성',
    descEn: 'Ready-to-submit package',
    icon: FolderOutput,
  },
] as const;

export function HomeDashboard() {
  const navigate = useNavigate();
  const { lang, isEn } = useLanguage();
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
  const [liveMarket, setLiveMarket] = useState<MarketKey>(() => (lang === 'en' ? 'GLOBAL' : 'KR'));
  const [marketManuallyPicked, setMarketManuallyPicked] = useState(false);
  const [liveCharts, setLiveCharts] = useState<LiveChartsPayload | null>(null);
  const [liveLoading, setLiveLoading] = useState(true);

  useEffect(() => {
    if (!marketManuallyPicked) {
      setLiveMarket(isEn ? 'GLOBAL' : 'KR');
    }
  }, [isEn, marketManuallyPicked]);

  useEffect(() => {
    let active = true;
    void fetch('/data/live-charts.json')
      .then((r) => (r.ok ? (r.json() as Promise<LiveChartsPayload>) : null))
      .then((data) => {
        if (active && data) setLiveCharts(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLiveLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const liveTracks = useMemo(() => {
    if (!liveCharts) return [];
    return liveMarket === 'KR' ? (liveCharts.kr ?? []) : (liveCharts.global ?? []);
  }, [liveCharts, liveMarket]);

  const topTenTracks = useMemo(() => liveTracks.slice(0, 10), [liveTracks]);

  const toPlayerTrack = (t: LiveChartTrack): PlayerTrack => ({
    id: `chart:${liveMarket}:${t.id}`,
    title: t.title,
    artist: t.artist,
    artwork: t.artwork,
    src: t.preview_url ?? '',
    source: 'chart',
  });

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
  const activeHeroMetrics = HERO_DEMO_METRICS[heroAbMode];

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

  const handleTogglePreview = (track: LiveChartTrack) => {
    if (!track.preview_url?.trim()) {
      toast.info(
        isEn ? '30s preview is not available for this track.' : '이 곡은 미리듣기를 지원하지 않습니다.',
      );
      return;
    }
    const queue = topTenTracks.filter((t) => Boolean(t.preview_url?.trim())).map(toPlayerTrack);
    playTrack(toPlayerTrack(track), queue);
  };

  return (
    <div className="kkiri-home-wrap @container/home mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-4 px-3 pb-8 pt-3 sm:gap-5 sm:px-5 sm:pt-4">
      {/* 1. Hero Section: Clear Studio & Release Identity + Dr. KKIRI + Sample Card */}
      <section className="kkiri-home-hero @container/hero relative overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#101c15] via-[#101014] to-[#121218] p-4 shadow-[0_16px_48px_rgba(0,0,0,0.45)] sm:p-6 @[1040px]/home:p-7">
        <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#1ed760]/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-10 h-64 w-64 rounded-full bg-[#8b5cf6]/10 blur-3xl" />

        <div className="kkiri-home-hero-grid relative grid grid-cols-1 items-center gap-4 @[980px]/hero:grid-cols-12 @[980px]/hero:gap-6">
          {/* Left 7 Cols: Pitch Copy + Unclipped Dr. KKIRI */}
          <div className="flex flex-col gap-4 @[560px]/hero:flex-row @[560px]/hero:items-center @[560px]/hero:gap-5 @[980px]/hero:col-span-7 @[980px]/hero:gap-5">
            <div className="min-w-0 flex-1 space-y-3.5 sm:space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-2 sm:space-y-2.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-2.5 py-0.5 text-[10.5px] font-bold tracking-wide text-[#4ade80] sm:text-[11px]">
                    <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" aria-hidden="true" />
                    <span>
                      {isEn
                        ? '48kHz SCAN · 74K CHART BENCHMARK'
                        : '48kHz 진단 · 7.4만 곡 차트 기준'}
                    </span>
                  </div>
                  <h1 className="break-keep text-[clamp(20px,1.9vw,32px)] font-extrabold leading-[1.24] tracking-[-0.025em] text-zinc-50 @[1220px]/hero:text-[34px]">
                    {isEn ? (
                      <>
                        Pre-release demo check,
                        <br />
                        <span className="text-[#1ed760]">48kHz scan &amp; DAW fixes</span>
                      </>
                    ) : (
                      <>
                        발매 전 내 곡,
                        <br />
                        정밀 <span className="text-[#1ed760]">진단·DAW 처방</span>까지
                      </>
                    )}
                  </h1>
                  <p className="max-w-lg break-keep text-[13px] leading-relaxed text-zinc-300 @[640px]/hero:text-[14.5px]">
                    {isEn ? (
                      <>
                        Studio metering to{' '}
                        <strong className="font-semibold text-white">5-DAW fixes &amp; LUFS-matched A/B</strong>.
                        <br className="hidden @[640px]/hero:inline" />{' '}
                        <strong className="font-semibold text-white">100% free, no billing</strong> · Track score gains on re-upload.
                      </>
                    ) : (
                      <>
                        음향 실측부터{' '}
                        <strong className="font-semibold text-white">5대 DAW 처방 · 동일 음량 A/B 검증</strong>까지.
                        <br className="hidden @[640px]/hero:inline" />{' '}
                        <strong className="font-semibold text-white">결제 없는 100% 무료</strong> · 수정 후 재업로드 점수 비교 지원.
                      </>
                    )}
                  </p>
                </div>

                {/* Compact Mobile Mascot beside Headline (keeps A/B card above the fold) */}
                <div className="relative shrink-0 select-none @[560px]/hero:hidden">
                  <div className="pointer-events-none absolute inset-1 rounded-full bg-gradient-to-tr from-[#1ed760]/25 to-[#8b5cf6]/25 blur-xl" />
                  <div className="pointer-events-none absolute -bottom-1 left-1/2 h-2.5 w-3/4 -translate-x-1/2 rounded-full bg-black/55 blur-sm" />
                  <img
                    src="/assets/kkiri-doctor.webp"
                    alt={isEn ? 'Dr. KKIRI Audio Diagnostic Mascot' : '사운드 정밀 검진 끼리'}
                    width={112}
                    height={112}
                    decoding="async"
                    fetchPriority="high"
                    className="relative h-[84px] w-[84px] min-[400px]:h-[98px] min-[400px]:w-[98px] min-[480px]:h-[112px] min-[480px]:w-[112px] object-contain drop-shadow-[0_10px_20px_rgba(30,215,96,0.24)]"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/studio')}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl bg-[#1ed760] px-5 py-3 text-[13.5px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.28)] transition hover:brightness-105"
                >
                  <span>{isEn ? 'Analyze Free' : '무료로 분석하기'}</span>
                  <ArrowRight className="h-4 w-4 shrink-0" strokeWidth={2.4} />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/studio?tab=mixing')}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-xl border border-[#1ed760]/35 bg-[#1ed760]/10 px-4 py-3 text-[13px] font-semibold text-zinc-100 transition hover:border-[#1ed760]/60 hover:bg-[#1ed760]/15"
                >
                  <span>{isEn ? 'AI Mix+Polish' : 'AI 믹스+보정'}</span>
                  <span className="whitespace-nowrap rounded-md bg-[#1ed760]/20 px-1.5 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                    {isEn ? 'Free' : '무료'}
                  </span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-[12px] text-zinc-400">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#1ed760]" strokeWidth={2} />
                <span className="break-keep">
                  {isEn ? (
                    <>
                      <strong className="font-semibold text-zinc-200">Zero-Retention</strong> · Deleted right after processing — never stored
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold text-zinc-200">Zero-Retention</strong> · 분석 후
                      즉시 영구 삭제 — 곡이 서버에 남지 않아요
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* Dr. KKIRI Mascot (Transparent, Unclipped — Desktop & Tablet) */}
            <div className="relative mx-auto hidden shrink-0 select-none @[560px]/hero:mx-0 @[560px]/hero:block">
              <div className="pointer-events-none absolute inset-3 rounded-full bg-gradient-to-tr from-[#1ed760]/25 via-[#1ed760]/10 to-[#8b5cf6]/25 blur-2xl" />
              <div className="pointer-events-none absolute -bottom-1.5 left-1/2 h-4 w-[72%] -translate-x-1/2 rounded-full bg-black/60 blur-md" />
              <img
                src="/assets/kkiri-doctor.webp"
                alt={isEn ? 'Dr. KKIRI Audio Diagnostic Mascot' : '사운드 정밀 검진 끼리'}
                width={276}
                height={276}
                decoding="async"
                fetchPriority="high"
                className="kkiri-home-mascot relative h-[176px] w-[176px] object-contain drop-shadow-[0_14px_28px_rgba(30,215,96,0.24)] @[640px]/hero:h-[200px] @[640px]/hero:w-[200px] @[1140px]/hero:h-[248px] @[1140px]/hero:w-[248px] @[1320px]/hero:h-[276px] @[1320px]/hero:w-[276px]"
              />
            </div>
          </div>

          {/* Right 5 Cols: Real Live Before / After Demo Showcase */}
          <div className="@[980px]/hero:col-span-5">
            <div className="kkiri-home-ab-card rounded-2xl border border-white/[0.11] bg-[#121216]/95 p-3.5 shadow-2xl sm:p-5">
              {/* Demo Track Header + Play Button */}
              <div className="flex items-center justify-between gap-2.5">
                <div className="flex min-w-0 items-center gap-2.5">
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
                    className={`flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-full transition hover:brightness-105 ${
                      heroAbMode === 'after'
                        ? 'bg-[#1ed760] text-[#09090b] shadow-[0_0_16px_rgba(30,215,96,0.35)]'
                        : 'bg-amber-400 text-[#09090b] shadow-[0_0_16px_rgba(251,191,36,0.3)]'
                    }`}
                  >
                    {isHeroDemoPlaying ? (
                      <Pause className="h-4 w-4 fill-current" />
                    ) : (
                      <Play className="ml-0.5 h-4 w-4 fill-current" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <div className="truncate font-mono-code text-[13px] font-bold text-zinc-100">
                      In Peace (ft. Snowflake)
                    </div>
                    <div className="truncate text-[11px] text-zinc-400">
                      {isEn
                        ? 'Real 2-Track AI Mix + Master A/B · 0:18'
                        : '2트랙 AI 믹스 + 마스터링 실제 비교 · 0:18'}
                    </div>
                  </div>
                </div>
                <span className="hidden shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-[#1ed760]/35 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80] min-[430px]:inline-flex">
                  {isHeroDemoPlaying && (
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1ed760]" />
                  )}
                  <span>{isEn ? 'Real A/B Demo' : '실제 A/B 청음'}</span>
                </span>
              </div>

              {/* Seamless Before / After Toggle */}
              <div
                className="mt-3 grid grid-cols-2 gap-1 rounded-xl border border-white/[0.08] bg-[#0b0b0f] p-1"
                role="tablist"
                aria-label={isEn ? 'Before and After A/B switcher' : '보정 전후 비교 전환'}
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={heroAbMode === 'before'}
                  onClick={() => handleHeroSwitchMode('before')}
                  className={`cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11.5px] font-bold transition ${
                    heroAbMode === 'before'
                      ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/50'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {isEn ? 'Before (Raw Sum)' : 'Before · 원음 합본'}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={heroAbMode === 'after'}
                  onClick={() => handleHeroSwitchMode('after')}
                  className={`cursor-pointer whitespace-nowrap rounded-lg px-2.5 py-1.5 text-[11.5px] font-bold transition ${
                    heroAbMode === 'after'
                      ? 'bg-[#1ed760]/20 text-[#4ade80] ring-1 ring-[#1ed760]/55'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {isEn ? 'After (Mix + Master)' : 'After · 믹스+마스터'}
                </button>
              </div>

              {/* Measured Score Banner */}
              <div
                className={`mt-3 flex items-center gap-3.5 rounded-xl border px-4 py-2.5 transition-colors duration-300 ${
                  heroAbMode === 'after'
                    ? 'border-[#1ed760]/25 bg-[#1ed760]/[0.08]'
                    : 'border-amber-400/25 bg-amber-500/[0.08]'
                }`}
              >
                <div className="flex shrink-0 items-baseline gap-0.5">
                  <span
                    className={`font-mono-code text-[32px] font-extrabold leading-none ${
                      heroAbMode === 'after' ? 'text-[#1ed760]' : 'text-amber-300'
                    }`}
                  >
                    {activeHeroMetrics.score}
                  </span>
                  <span
                    className={`text-[12.5px] font-bold ${
                      heroAbMode === 'after' ? 'text-[#4ade80]' : 'text-amber-200'
                    }`}
                  >
                    {isEn ? 'pts' : '점'}
                  </span>
                  {activeHeroMetrics.delta && (
                    <span className="ml-1.5 rounded bg-[#1ed760]/20 px-1.5 py-0.5 font-mono-code text-[10.5px] font-bold text-[#4ade80]">
                      {activeHeroMetrics.delta}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-bold text-zinc-100">
                    {isEn ? activeHeroMetrics.headlineEn : activeHeroMetrics.headlineKo}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {isEn ? activeHeroMetrics.metaEn : activeHeroMetrics.metaKo}
                  </div>
                </div>
              </div>

              {/* Interactive Highlight Waveform */}
              <div className="mt-3.5">
                <div
                  className="flex h-9 items-center justify-between gap-[3px] px-0.5"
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
                <div className="mt-1 flex items-center justify-between text-[10.5px] text-zinc-500">
                  <span className="font-mono-code">
                    {isHeroDemoInPlayer ? formatShortSec(heroElapsedSec) : '0:00'}
                  </span>
                  <span
                    className={`whitespace-nowrap font-semibold ${
                      heroAbMode === 'after' ? 'text-[#4ade80]' : 'text-amber-300'
                    }`}
                  >
                    {isHeroDemoPlaying
                      ? isEn
                        ? 'Switch Before / After live while playing'
                        : '재생 중 Before / After 눌러 바로 비교'
                      : isEn
                        ? 'Press ▶ to compare raw vs KKIRI live'
                        : '▶ 눌러 보정 전·후 차이를 바로 들어보세요'}
                  </span>
                  <span className="font-mono-code">{formatShortSec(heroClipDur)}</span>
                </div>
              </div>

              {/* 3 Measured Sub-Scores */}
              <div className="mt-3 space-y-2 text-[11.5px]">
                {activeHeroMetrics.subscores.map((metric) => (
                  <div
                    key={metric.labelKo}
                    className={`grid items-center gap-2.5 ${
                      isEn ? 'grid-cols-[88px_1fr_26px]' : 'grid-cols-[96px_1fr_26px]'
                    }`}
                  >
                    <span className="whitespace-nowrap text-zinc-400">
                      {isEn ? metric.labelEn : metric.labelKo}
                    </span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${metric.barClass}`}
                        style={{ width: `${metric.score}%` }}
                      />
                    </div>
                    <span className="font-mono-code text-right font-semibold text-zinc-200">
                      {metric.score}
                    </span>
                  </div>
                ))}
              </div>

              {/* Real Output Honesty + CC-BY 3.0 Attribution */}
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-white/[0.08] bg-[#18181b]/90 px-3 py-2.5">
                <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
                <div className="min-w-0 text-[10.5px] leading-relaxed text-zinc-400">
                  <div className="font-semibold text-zinc-200">
                    {isEn
                      ? '100% real KKIRI web output · Zero manual tweaks'
                      : '인공 조작 0% · 실제 KKIRI 웹 2트랙 믹스+마스터 출력'}
                  </div>
                  <div className="mt-0.5 truncate">
                    {isEn ? 'Sample: ' : '음원 출처: '}
                    <a
                      href="https://ccmixter.org/files/AlexBeroza/33675"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-zinc-300 underline decoration-white/25 underline-offset-2 hover:text-white"
                    >
                      Alex Beroza ft. Snowflake – In Peace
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
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Clean 2-Column Finish: Release 4-Step Preview (Left) + Live Chart TOP 10 (Right) */}
      <section className="grid grid-cols-1 gap-4 @[980px]/home:grid-cols-12">
        {/* Left 5 Cols: Release 4-Step Preview */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5 @[980px]/home:col-span-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <Disc3 className="h-4 w-4 shrink-0 text-[#1ed760]" />
                  <h2 className="text-[14px] font-bold text-zinc-100">
                    {isEn ? 'Release · Auto-Sheet Builder' : '릴리즈 · 서류 자동 작성 도구'}
                  </h2>
                </div>
                <p className="mt-1 text-[11.5px] text-zinc-400">
                  {isEn
                    ? 'Not a distributor — compiles distributor-ready XLSX, DOCX & folders locally in your browser.'
                    : '유통 대행이 아니라, 직접 제출할 엑셀·워드 서류와 납품 폴더를 로컬에서 자동 작성·검수합니다.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/release')}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-bold text-[#09090b] transition hover:brightness-105"
              >
                <span>{isEn ? 'Open Release' : '릴리즈 시작'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              {RELEASE_STEPS_PREVIEW.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => navigate('/release')}
                    className="flex cursor-pointer flex-col rounded-xl border border-white/[0.07] bg-[#16161B] p-2.5 text-left transition hover:border-[#1ed760]/40"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono-code flex h-5 w-5 items-center justify-center rounded bg-[#1ed760]/15 text-[11px] font-bold text-[#4ade80]">
                        {item.step}
                      </span>
                      <Icon className="h-3.5 w-3.5 text-zinc-400" />
                    </div>
                    <div className="mt-1.5 text-[12px] font-bold text-zinc-100">
                      {isEn ? item.labelEn : item.labelKo}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">
                      {isEn ? item.descEn : item.descKo}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-[#16161B]/80 px-3 py-2 text-[11px] text-zinc-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
            <span>
              {isEn
                ? 'WAV 24-bit audio & 3000×3000 cover spec checks run locally right in your browser.'
                : 'WAV 24-bit 음원·3000×3000 커버 규격 검수까지 브라우저 로컬에서 바로 처리됩니다.'}
            </span>
          </div>
        </div>

        {/* Right 7 Cols: Live Chart TOP 10 */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#111114] @[980px]/home:col-span-7">
          <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-gradient-to-r from-[#1ed760]/[0.09] via-[#121218] to-[#8b5cf6]/[0.11] px-4 py-3 sm:px-5">
            <div>
              <h2 className="text-[14.5px] font-bold tracking-tight text-zinc-100">
                {isEn ? 'Live Music Charts TOP 10' : '실시간 음원 차트 TOP 10'}
              </h2>
              <p className="mt-0.5 text-[11.5px] text-zinc-400">
                {isEn
                  ? '30s reference previews · Click any track to play below'
                  : '레퍼런스 확인용 30초 미리듣기 · 클릭 시 하단 플레이어로 재생됩니다'}
              </p>
            </div>

            <div className="inline-flex shrink-0 rounded-lg border border-white/[0.1] bg-[#09090b]/85 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => {
                  setMarketManuallyPicked(true);
                  setLiveMarket('KR');
                }}
                className={`cursor-pointer whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                  liveMarket === 'KR'
                    ? 'bg-[#1ed760] text-[#09090b]'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                KR TOP 10
              </button>
              <button
                type="button"
                onClick={() => {
                  setMarketManuallyPicked(true);
                  setLiveMarket('GLOBAL');
                }}
                className={`cursor-pointer whitespace-nowrap rounded-md px-2.5 py-1 font-semibold transition ${
                  liveMarket === 'GLOBAL'
                    ? 'bg-[#1ed760] text-[#09090b]'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                GLOBAL TOP 10
              </button>
            </div>
          </div>

          <div className="flex-1 p-3.5 sm:p-4">
            {liveLoading ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="h-12 animate-pulse rounded-lg border border-white/[0.05] bg-[#18181b]"
                  />
                ))}
              </div>
            ) : topTenTracks.length > 0 ? (
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {topTenTracks.map((track) => {
                  const rankLabel = String(track.rank).padStart(2, '0');
                  const trackId = toPlayerTrack(track).id;
                  const isActive = current?.id === trackId;
                  const isTrackPlaying = isActive && isPlaying;
                  return (
                    <button
                      key={`${liveMarket}-${track.id}-${track.rank}`}
                      type="button"
                      onClick={() => handleTogglePreview(track)}
                      className={`group relative flex w-full cursor-pointer items-center justify-between gap-2.5 overflow-hidden rounded-lg border px-3 py-1.5 text-left transition ${
                        isActive
                          ? 'border-[#1ed760]/55 bg-[#1ed760]/[0.08]'
                          : 'border-white/[0.06] bg-[#18181b]/90 hover:border-[#1ed760]/35 hover:bg-[#1d1d22]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className={`font-mono-code w-5 shrink-0 text-center text-[12px] font-bold ${
                            isActive || track.rank <= 3 ? 'text-[#4ade80]' : 'text-zinc-500'
                          }`}
                        >
                          {rankLabel}
                        </span>
                        <div className="relative h-9 w-9 shrink-0 overflow-hidden rounded-md border border-white/[0.08] bg-[#09090b]">
                          {track.artwork ? (
                            <img
                              src={track.artwork}
                              alt={track.title}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : null}
                          <div
                            className={`absolute inset-0 flex items-center justify-center bg-black/50 transition ${
                              isTrackPlaying ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            {isTrackPlaying ? (
                              <Pause className="h-3.5 w-3.5 fill-white text-white" />
                            ) : (
                              <Play className="h-3.5 w-3.5 fill-white text-white" />
                            )}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div
                            className={`truncate text-[12.5px] font-semibold ${
                              isActive ? 'text-[#1ed760]' : 'text-zinc-100 group-hover:text-[#1ed760]'
                            }`}
                          >
                            {track.title}
                          </div>
                          <div className="truncate text-[11px] text-zinc-400">{track.artist}</div>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5">
                        {isTrackPlaying ? (
                          <Volume2 className="h-3.5 w-3.5 animate-pulse text-[#1ed760]" />
                        ) : (
                          <Play className="h-3.5 w-3.5 text-zinc-500 transition group-hover:text-[#1ed760]" />
                        )}
                      </div>

                      {isActive && (
                        <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-white/10">
                          <div
                            className="h-full bg-[#1ed760] transition-[width] duration-150"
                            style={{ width: `${progress}%` }}
                          />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed border-white/[0.1] bg-[#18181b]/60 p-6 text-center text-[12.5px] text-zinc-400">
                {isEn ? 'Failed to load live chart data.' : '실시간 차트 데이터를 불러오지 못했습니다.'}
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
