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

const FREE_BENEFIT_CHIPS = [
  {
    id: 'single',
    title: '1곡 분석',
    badge: '오늘 무료 10회',
    desc: '히트 점수 · 킬링파트 · LUFS 정밀 진단',
    path: '/studio',
  },
  {
    id: 'master',
    title: 'AI 마스터링',
    badge: 'WAV 24-bit 일 1회',
    desc: '30초 A/B 청취 후 무손실 마스터 추출',
    path: '/studio?tab=master',
  },
  {
    id: 'rhyme',
    title: '라임 체커',
    badge: '한·영 무제한',
    desc: '실시간 가사 라임 맵 · 다음절 단어 추천',
    path: '/creative?tab=rhyme',
  },
  {
    id: 'release',
    title: '릴리즈 서류 자동화',
    badge: '엑셀·폴더 무료',
    desc: '메모 한 번에 유통사 시트·납품 폴더 생성',
    path: '/release',
  },
] as const;

const RELEASE_STEPS_PREVIEW = [
  { step: '1', label: '자료 · 양식 넣기', desc: '음원·커버·메모 드롭', icon: FolderInput },
  { step: '2', label: '핵심 확인 · AI 고지', desc: '누락 항목·규격 검수', icon: ClipboardCheck },
  { step: '3', label: '문서 확인', desc: '엑셀·워드·웹복사 카드', icon: FileText },
  { step: '4', label: '납품 폴더 저장', desc: '유통 제출용 패키지 완성', icon: FolderOutput },
] as const;

export function HomeDashboard() {
  const navigate = useNavigate();
  const { current, isPlaying, progress, playTrack } = useGlobalPlayer();
  const [liveMarket, setLiveMarket] = useState<MarketKey>('KR');
  const [liveCharts, setLiveCharts] = useState<LiveChartsPayload | null>(null);
  const [liveLoading, setLiveLoading] = useState(true);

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
      toast.info('이 곡은 미리듣기를 지원하지 않습니다.');
      return;
    }
    const queue = topTenTracks.filter((t) => Boolean(t.preview_url?.trim())).map(toPlayerTrack);
    playTrack(toPlayerTrack(track), queue);
  };

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-5 px-3 pb-8 pt-4 sm:px-5">
      {/* 1. Hero Section: Clear Studio & Release Identity + Dr. KKIRI + Sample Card */}
      <section className="relative overflow-hidden rounded-2xl border border-white/[0.09] bg-gradient-to-br from-[#101c15] via-[#101014] to-[#121218] p-5 shadow-[0_16px_48px_rgba(0,0,0,0.45)] sm:p-7 lg:p-8">
        <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-[#1ed760]/12 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-24 right-10 h-64 w-64 rounded-full bg-[#8b5cf6]/10 blur-3xl" />

        <div className="relative grid grid-cols-1 items-center gap-7 lg:grid-cols-12 lg:gap-8">
          {/* Left 7 Cols: Pitch Copy + Unclipped Dr. KKIRI */}
          <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between lg:col-span-7">
            <div className="min-w-0 flex-1 space-y-5">
              <div className="inline-flex items-center gap-2 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-3 py-1 text-[11.5px] font-semibold text-[#4ade80]">
                <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" />
                <span>AI 사운드 스튜디오 · 릴리즈 통합 허브</span>
              </div>

              <div className="space-y-3">
                <h1 className="text-[28px] font-extrabold leading-[1.2] tracking-tight text-zinc-50 sm:text-[36px] xl:text-[40px]">
                  미발매 데모, 차트 기준으로
                  <br />
                  정밀 <span className="text-[#1ed760]">분석·처방해 드립니다</span>
                </h1>
                <p className="max-w-lg text-[13.5px] leading-relaxed text-zinc-300 sm:text-[14.5px]">
                  <strong className="font-semibold text-white">오늘 무료 10곡 분석</strong> ·
                  업로드하면 분석 끝나자마자 삭제.
                  <br className="hidden sm:inline" /> 감으로 고민하던 데모, 음향 수치와 믹싱 처방으로
                  확인하세요.
                </p>

                <div className="grid max-w-md grid-cols-1 gap-1.5 pt-1 text-[12px] text-zinc-200 sm:grid-cols-2">
                  {[
                    '음압(LUFS)·밸런스 측정',
                    '보컬 선명도·먹먹함 진단',
                    '15초 킬링파트 탐색',
                    '초 단위 EQ·컴프 처방',
                  ].map((item) => (
                    <div
                      key={item}
                      className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-white/[0.03] px-2.5 py-1.5"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" strokeWidth={2.2} />
                      <span className="truncate font-medium">{item}</span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => navigate('/studio')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1ed760] px-5 py-3 text-[13.5px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.28)] transition hover:brightness-105"
                >
                  <span>무료로 분석하기</span>
                  <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/creative?tab=rhyme')}
                  className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-white/[0.14] bg-[#18181b]/90 px-4 py-3 text-[13px] font-semibold text-zinc-200 transition hover:border-white/[0.26] hover:text-white"
                >
                  <span>가사만 먼저 체크</span>
                </button>
              </div>

              <div className="flex items-center gap-2 text-[12px] text-zinc-400">
                <ShieldCheck className="h-4 w-4 shrink-0 text-[#1ed760]" strokeWidth={2} />
                <span>
                  <strong className="font-semibold text-zinc-200">Zero-Retention</strong> · 분석 후
                  즉시 영구 삭제 — 곡이 서버에 남지 않아요
                </span>
              </div>
            </div>

            {/* Dr. KKIRI Mascot (Transparent, Unclipped) */}
            <div className="relative mx-auto shrink-0 select-none sm:mx-0">
              <div className="pointer-events-none absolute inset-2 rounded-full bg-gradient-to-tr from-[#1ed760]/25 to-[#8b5cf6]/25 blur-2xl" />
              <img
                src="/assets/kkiri-doctor.webp"
                alt="사운드 정밀 검진 끼리"
                className="relative h-[180px] w-[180px] object-contain drop-shadow-[0_14px_28px_rgba(30,215,96,0.24)] sm:h-[228px] sm:w-[228px] lg:h-[252px] lg:w-[252px] xl:h-[280px] xl:w-[280px]"
              />
            </div>
          </div>

          {/* Right 5 Cols: Realistic Analysis & Prescription Sample Card */}
          <div className="lg:col-span-5">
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
                    <div className="text-[11px] text-zinc-400">곡을 올리면 이런 리포트가 나와요 · 2:47</div>
                  </div>
                </div>
                <span className="shrink-0 rounded-md border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                  1곡 진단 예시
                </span>
              </div>

              {/* Score Summary Banner */}
              <div className="mt-3.5 flex items-center gap-3.5 rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.08] px-4 py-3">
                <div className="flex shrink-0 items-baseline gap-0.5">
                  <span className="font-mono-code text-[34px] font-extrabold leading-none text-[#1ed760]">
                    82
                  </span>
                  <span className="text-[13px] font-bold text-[#4ade80]">점</span>
                </div>
                <div className="min-w-0">
                  <div className="text-[13px] font-bold text-zinc-100">
                    사운드 완성도 우수 · 믹싱 처방 1건
                  </div>
                  <div className="mt-0.5 text-[11px] text-zinc-400">
                    음압 -8.4 LUFS · <span className="text-[#4ade80]">차트 기준 정밀 진단</span>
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
                  <span className="font-semibold text-[#4ade80]">킬링파트 0:47 — 훅 진입</span>
                  <span className="font-mono-code">2:47</span>
                </div>
              </div>

              {/* 3 Sub-Scores */}
              <div className="mt-3.5 space-y-2 text-[11.5px]">
                {[
                  { label: '곡 완성도', score: 88, barClass: 'bg-[#1ed760]' },
                  { label: '보컬 선명도', score: 79, barClass: 'bg-[#1ed760]' },
                  { label: '믹스 밸런스', score: 74, barClass: 'bg-amber-400' },
                ].map((metric) => (
                  <div key={metric.label} className="grid grid-cols-[68px_1fr_24px] items-center gap-2.5">
                    <span className="text-zinc-400">{metric.label}</span>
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
                    DEEP COACH 처방
                  </div>
                  <p className="mt-0.5">
                    250Hz 중저역 먹먹함을{' '}
                    <span className="font-semibold text-[#4ade80]">-1.5dB 정리하면</span> 보컬
                    선명도와 후렴 펀치감이 확 살아납니다.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Free Benefits Strip ("오늘 무료로 할 수 있는 것") */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-bold text-zinc-100">오늘 무료로 할 수 있는 것</h2>
            <span className="rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
              FREE PASS
            </span>
          </div>
          <span className="text-[12px] text-zinc-400">
            미션만 해도 매일 무료 · 별도 유료 결제 없음
          </span>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {FREE_BENEFIT_CHIPS.map((chip) => (
            <button
              key={chip.id}
              type="button"
              onClick={() => navigate(chip.path)}
              className="group flex cursor-pointer flex-col justify-between rounded-xl border border-white/[0.08] bg-[#16161B] p-3.5 text-left transition hover:border-[#1ed760]/50 hover:bg-[#191b22]"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-bold text-zinc-100 group-hover:text-[#4ade80]">
                  {chip.title}
                </span>
                <span className="rounded-md border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
                  {chip.badge}
                </span>
              </div>
              <p className="mt-1.5 text-[11.5px] text-zinc-400">{chip.desc}</p>
            </button>
          ))}
        </div>
      </section>

      {/* 3. Clean 2-Column Finish: Release 4-Step Preview (Left) + Live Chart TOP 10 (Right) */}
      <section className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left 5 Cols: Release 4-Step Preview */}
        <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5 lg:col-span-5">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
              <div>
                <div className="flex items-center gap-2">
                  <Disc3 className="h-4 w-4 text-[#1ed760]" />
                  <h2 className="text-[14.5px] font-bold text-zinc-100">
                    릴리즈 · 서류 자동 작성 도구 (4단계)
                  </h2>
                </div>
                <p className="mt-1 text-[12px] text-zinc-400">
                  유통 대행이 아니라, 직접 제출할 엑셀·워드 서류와 납품 폴더를 로컬에서 자동 작성·검수합니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/release')}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-bold text-[#09090b] transition hover:brightness-105"
              >
                <span>릴리즈 시작</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <div className="mt-3.5 grid grid-cols-2 gap-2.5">
              {RELEASE_STEPS_PREVIEW.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.step}
                    type="button"
                    onClick={() => navigate('/release')}
                    className="flex cursor-pointer flex-col rounded-xl border border-white/[0.07] bg-[#16161B] p-3 text-left transition hover:border-[#1ed760]/40"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono-code flex h-5 w-5 items-center justify-center rounded bg-[#1ed760]/15 text-[11px] font-bold text-[#4ade80]">
                        {item.step}
                      </span>
                      <Icon className="h-3.5 w-3.5 text-zinc-400" />
                    </div>
                    <div className="mt-2 text-[12.5px] font-bold text-zinc-100">{item.label}</div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">{item.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="mt-3.5 flex items-center gap-2 rounded-lg border border-white/[0.06] bg-[#16161B]/80 px-3 py-2 text-[11.5px] text-zinc-400">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
            <span>
              WAV 24-bit 음원·3000×3000 커버 규격 검수까지 브라우저 로컬에서 바로 처리됩니다.
            </span>
          </div>
        </div>

        {/* Right 7 Cols: Live Chart TOP 10 */}
        <div className="flex flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#111114] lg:col-span-7">
          <div className="relative flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] bg-gradient-to-r from-[#1ed760]/[0.09] via-[#121218] to-[#8b5cf6]/[0.11] px-4 py-3 sm:px-5">
            <div>
              <h2 className="text-[14.5px] font-bold tracking-tight text-zinc-100">
                실시간 음원 차트 TOP 10
              </h2>
              <p className="mt-0.5 text-[11.5px] text-zinc-400">
                레퍼런스 확인용 30초 미리듣기 · 클릭 시 하단 플레이어로 재생됩니다
              </p>
            </div>

            <div className="inline-flex shrink-0 rounded-lg border border-white/[0.1] bg-[#09090b]/85 p-0.5 text-[11px]">
              <button
                type="button"
                onClick={() => setLiveMarket('KR')}
                className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
                  liveMarket === 'KR'
                    ? 'bg-[#1ed760] text-[#09090b]'
                    : 'text-zinc-400 hover:text-zinc-100'
                }`}
              >
                KR TOP 10
              </button>
              <button
                type="button"
                onClick={() => setLiveMarket('GLOBAL')}
                className={`cursor-pointer rounded-md px-2.5 py-1 font-semibold transition ${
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
                실시간 차트 데이터를 불러오지 못했습니다.
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
