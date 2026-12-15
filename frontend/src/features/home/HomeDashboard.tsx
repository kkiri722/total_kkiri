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
  Sliders,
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

const SAMPLE_WAVEFORM_BARS = [
  24, 34, 28, 42, 30, 48, 36, 52, 32, 44,
  78, 92, 98, 88, 95, 84, 72,
  26, 20, 16, 18, 22, 18, 24, 38, 30, 46, 54, 42, 36, 28, 22,
];

const STUDIO_QUICK_TOOLS = [
  {
    id: 'single',
    titleKo: '1곡 분석',
    titleEn: 'Track Scan',
    badgeKo: '매일 10회 무료',
    badgeEn: '10 Free/Day',
    descKo: '히트 점수 · 킬링파트 · LUFS 정밀 진단',
    descEn: 'Hit Score · Hook Finder · LUFS Metering',
    path: '/studio',
    featured: false,
  },
  {
    id: 'mixing',
    titleKo: 'AI 믹스+보정',
    titleEn: 'AI Mix+Polish',
    badgeKo: 'NEW · 2트랙 무료',
    badgeEn: 'NEW · 2-Track',
    descKo: '보컬+비트 무제한 무료 · 1트랙 빠른 보정',
    descEn: 'Unlimited Vocal+Beat · 1-Track Polish',
    path: '/studio?tab=mixing',
    featured: true,
  },
  {
    id: 'master',
    titleKo: 'AI 마스터링',
    titleEn: 'AI Mastering',
    badgeKo: 'WAV 일 1회 무료',
    badgeEn: '1 WAV/Day',
    descKo: '30초 A/B 청취 후 무손실 마스터 추출',
    descEn: '30s A/B Audition & Lossless WAV Export',
    path: '/studio?tab=master',
    featured: false,
  },
  {
    id: 'rhyme',
    titleKo: '라임 체커',
    titleEn: 'Rhyme Checker',
    badgeKo: '무제한 무료',
    badgeEn: 'Free',
    descKo: '실시간 가사 라임 맵 · 다음절 단어 추천',
    descEn: 'Live Lyric Rhyme Map & Multi-Syllable Ideas',
    path: '/creative?tab=rhyme',
    featured: false,
  },
] as const;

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
  const { current, isPlaying, progress, playTrack } = useGlobalPlayer();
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
    <div className="@container/home mx-auto flex w-full max-w-[1360px] flex-1 flex-col gap-5 px-3 pb-8 pt-4 sm:px-5">
      {/* 1. Hero Section: Clear Studio & Release Identity + Dr. KKIRI + Sample Card */}
      <section className="@container/hero relative overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#101c15] via-[#101014] to-[#121218] p-5 shadow-[0_16px_48px_rgba(0,0,0,0.45)] sm:p-7 @[1040px]/home:p-8">
        <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#1ed760]/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-10 h-64 w-64 rounded-full bg-[#8b5cf6]/10 blur-3xl" />

        <div className="relative grid grid-cols-1 items-center gap-6 @[980px]/hero:grid-cols-12 @[980px]/hero:gap-7">
          {/* Left 7 Cols: Pitch Copy + Unclipped Dr. KKIRI */}
          <div className="flex flex-col gap-5 @[560px]/hero:flex-row @[560px]/hero:items-center @[560px]/hero:justify-between @[980px]/hero:col-span-7">
            <div className="min-w-0 flex-1 space-y-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-3 py-1 text-[11.5px] font-semibold text-[#4ade80]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" />
                <span>
                  {isEn ? 'AI Sound Studio · Release Hub' : 'AI 사운드 스튜디오 · 릴리즈 통합 허브'}
                </span>
              </div>

              <div className="space-y-3">
                <h1 className="break-keep text-[clamp(21px,1.9vw,32px)] font-extrabold leading-[1.24] tracking-[-0.025em] text-zinc-50 @[1220px]/hero:text-[34px]">
                  {isEn ? (
                    <>
                      Chart-calibrated audio
                      <br />
                      <span className="text-[#1ed760]">analysis &amp; mix fixes</span>
                    </>
                  ) : (
                    <>
                      데모부터 완성곡까지, 차트 기준으로
                      <br />
                      정밀 <span className="text-[#1ed760]">분석·처방해 드립니다</span>
                    </>
                  )}
                </h1>
                <p className="max-w-lg break-keep text-[13.5px] leading-relaxed text-zinc-300 @[640px]/hero:text-[14.5px]">
                  {isEn ? (
                    <>
                      <strong className="font-semibold text-white">100% free with no paid billing</strong>{' '}
                      · Daily passes auto-refill.
                      <br className="hidden @[640px]/hero:inline" /> Check your demo with studio metering &amp; mix prescriptions.
                    </>
                  ) : (
                    <>
                      <strong className="font-semibold text-white">유료 결제 없는 100% 무료</strong> ·
                      매일 이용권 자동 충전.
                      <br className="hidden @[640px]/hero:inline" /> 감으로 고민하던 데모, 음향 수치와 믹싱 처방으로
                      확인하세요.
                    </>
                  )}
                </p>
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
                    {isEn ? '2-Track Free' : '2트랙 무료'}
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

            {/* Dr. KKIRI Mascot (Transparent, Unclipped) */}
            <div className="relative mx-auto shrink-0 select-none @[560px]/hero:mx-0">
              <div className="pointer-events-none absolute inset-2 rounded-full bg-gradient-to-tr from-[#1ed760]/25 to-[#8b5cf6]/25 blur-2xl" />
              <img
                src="/assets/kkiri-doctor.webp"
                alt={isEn ? 'Dr. KKIRI Audio Diagnostic Mascot' : '사운드 정밀 검진 끼리'}
                width={248}
                height={248}
                decoding="async"
                fetchPriority="high"
                className="relative h-[156px] w-[156px] object-contain drop-shadow-[0_14px_28px_rgba(30,215,96,0.24)] @[640px]/hero:h-[180px] @[640px]/hero:w-[180px] @[1140px]/hero:h-[216px] @[1140px]/hero:w-[216px] @[1320px]/hero:h-[248px] @[1320px]/hero:w-[248px]"
              />
            </div>
          </div>

          {/* Right 5 Cols: Realistic Analysis & Prescription Sample Card */}
          <div className="@[980px]/hero:col-span-5">
            <div className="rounded-2xl border border-white/[0.11] bg-[#121216]/95 p-4 shadow-2xl sm:p-5">
              {/* Sample Track Header */}
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#1ed760]/30 bg-[#1ed760]/12 text-[#4ade80]">
                    <Sliders className="h-4 w-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="truncate font-mono-code text-[13px] font-bold text-zinc-100">
                      FINAL_v12.wav
                    </div>
                    <div className="truncate text-[11px] text-zinc-400">
                      {isEn ? 'Sample track report preview · 2:47' : '곡을 올리면 이런 리포트가 나와요 · 2:47'}
                    </div>
                  </div>
                </div>
                <span className="shrink-0 whitespace-nowrap rounded-md border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                  {isEn ? 'Sample Report' : '1곡 진단 예시'}
                </span>
              </div>

              {/* Score Summary Banner */}
              <div className="mt-3.5 flex items-center gap-3.5 rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.08] px-4 py-3">
                <div className="flex shrink-0 items-baseline gap-0.5">
                  <span className="font-mono-code text-[34px] font-extrabold leading-none text-[#1ed760]">
                    82
                  </span>
                  <span className="text-[13px] font-bold text-[#4ade80]">
                    {isEn ? 'pts' : '점'}
                  </span>
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[13px] font-bold text-zinc-100">
                    {isEn ? 'Strong Sound Polish · 1 Mix Fix' : '사운드 완성도 우수 · 믹싱 처방 1건'}
                  </div>
                  <div className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {isEn ? (
                      <>
                        Loudness -8.4 LUFS · <span className="text-[#4ade80]">Chart-Calibrated</span>
                      </>
                    ) : (
                      <>
                        음압 -8.4 LUFS · <span className="text-[#4ade80]">차트 기준 정밀 진단</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Highlight Waveform Preview */}
              <div className="mt-4">
                <div className="flex h-10 items-center justify-between gap-[3px] px-1">
                  {SAMPLE_WAVEFORM_BARS.map((heightPct, idx) => {
                    const isHook = idx >= 10 && idx <= 16;
                    return (
                      <span
                        key={idx}
                        className={`flex-1 rounded-full ${
                          isHook
                            ? 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.45)]'
                            : 'bg-zinc-700/75'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    );
                  })}
                </div>
                <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-zinc-500">
                  <span className="font-mono-code">0:00</span>
                  <span className="whitespace-nowrap font-semibold text-[#4ade80]">
                    {isEn ? 'Hook 0:47 — Chorus Entry' : '킬링파트 0:47 — 훅 진입'}
                  </span>
                  <span className="font-mono-code">2:47</span>
                </div>
              </div>

              {/* 3 Sub-Scores */}
              <div className="mt-3.5 space-y-2 text-[11.5px]">
                {[
                  { labelKo: '곡 완성도', labelEn: 'Song Score', score: 88, barClass: 'bg-[#1ed760]' },
                  { labelKo: '보컬 선명도', labelEn: 'Vocal Clarity', score: 79, barClass: 'bg-[#1ed760]' },
                  { labelKo: '믹스 밸런스', labelEn: 'Mix Balance', score: 74, barClass: 'bg-amber-400' },
                ].map((metric) => (
                  <div
                    key={metric.labelKo}
                    className={`grid items-center gap-2.5 ${
                      isEn ? 'grid-cols-[88px_1fr_24px]' : 'grid-cols-[68px_1fr_24px]'
                    }`}
                  >
                    <span className="whitespace-nowrap text-zinc-400">
                      {isEn ? metric.labelEn : metric.labelKo}
                    </span>
                    <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                      <div
                        className={`h-full rounded-full ${metric.barClass}`}
                        style={{ width: `${metric.score}%` }}
                      />
                    </div>
                    <span className="font-mono-code text-right font-semibold text-zinc-200">
                      {metric.score}
                    </span>
                  </div>
                ))}
              </div>

              {/* Deep Coach One-Liner */}
              <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-white/[0.08] bg-[#18181b]/90 p-3">
                <div className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-500/20 text-violet-300">
                  <Sparkles className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0 text-[11.5px] leading-relaxed text-zinc-300">
                  <div className="font-mono-code text-[10px] font-bold text-violet-300">
                    {isEn ? 'DEEP COACH FIX' : 'DEEP COACH 처방'}
                  </div>
                  <p className="mt-0.5">
                    {isEn ? (
                      <>
                        Cut 250Hz low-mid mud by{' '}
                        <span className="font-semibold text-[#4ade80]">-1.5dB</span> to bring out
                        vocal clarity and chorus punch.
                      </>
                    ) : (
                      <>
                        250Hz 중저역 먹먹함을{' '}
                        <span className="font-semibold text-[#4ade80]">-1.5dB 정리하면</span> 보컬
                        선명도와 후렴 펀치감이 확 살아납니다.
                      </>
                    )}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Slim 4-Card Studio Quick Row */}
      <section className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 @[1020px]/home:grid-cols-4">
        {STUDIO_QUICK_TOOLS.map((tool) => (
          <button
            key={tool.id}
            type="button"
            onClick={() => navigate(tool.path)}
            className={`group flex cursor-pointer flex-col justify-between rounded-xl border px-4 py-3 text-left transition ${
              tool.featured
                ? 'border-[#1ed760]/40 bg-gradient-to-br from-[#1ed760]/[0.08] to-[#111114] hover:border-[#1ed760]/65 hover:from-[#1ed760]/[0.12]'
                : 'border-white/[0.08] bg-[#111114] hover:border-[#1ed760]/50 hover:bg-[#17171d]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="truncate whitespace-nowrap text-[13.5px] font-bold text-zinc-100 group-hover:text-[#4ade80]">
                {isEn ? tool.titleEn : tool.titleKo}
              </span>
              <div className="flex shrink-0 items-center gap-1.5">
                <span className="whitespace-nowrap rounded-md border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
                  {isEn ? tool.badgeEn : tool.badgeKo}
                </span>
                <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:text-[#4ade80]" />
              </div>
            </div>
            <p className="mt-1 truncate text-[11.5px] text-zinc-400">
              {isEn ? tool.descEn : tool.descKo}
            </p>
          </button>
        ))}
      </section>

      {/* 3. Clean 2-Column Finish: Release 4-Step Preview (Left) + Live Chart TOP 10 (Right) */}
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
