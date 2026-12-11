import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Disc3,
  FolderArchive,
  History,
  Megaphone,
  Pause,
  Play,
  Sliders,
  Volume2,
} from 'lucide-react';
import { toast } from 'sonner';
import { useGlobalPlayer, type PlayerTrack } from '../../shared/player/GlobalPlayerContext';
import { listVaultItems, type VaultReleaseRecord } from '../release/utils/releaseVaultDb';
import { extractMetrics, HISTORY_STORAGE_KEY } from '../studio/utils/historyGrowth';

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

interface LocalHistoryEntry {
  id: string;
  dateLabel?: string;
  timestamp?: string;
  data?: {
    file_name?: string;
    detected_genre?: string;
    genre?: string;
  };
}

const HUB_UPDATES: Array<{
  date: string;
  tag: 'LAUNCH' | 'STUDIO' | 'RELEASE' | 'MISSION';
  title: string;
  summary: string;
}> = [
  {
    date: 'OPEN',
    tag: 'LAUNCH',
    title: 'KKIRI the plug 통합 웹 정식 오픈',
    summary: '차트 분석·AI 스튜디오·릴리즈 자동화·커뮤니티를 무료로 통합 제공',
  },
  {
    date: 'STUDIO',
    tag: 'STUDIO',
    title: 'AI 사운드 분석 · 마스터링 · 앨범 커버',
    summary: '1곡 정밀 분석, A/B 마스터링, 라임·타이틀·커버 원스톱 제작',
  },
  {
    date: 'RELEASE',
    tag: 'RELEASE',
    title: '로컬 음원 검수 · 유통 시트 자동화',
    summary: 'Zero-Upload 폴더 검수 및 유통사 엑셀·DDEX 패키지 원클릭 생성',
  },
  {
    date: 'MISSION',
    tag: 'MISSION',
    title: '일일 무료 패스 · 미션 조개 (최대 20개)',
    summary: '매일 기본 분석 10회·마스터링 1회 무료 + 미션 적립(30일 순차 만료)',
  },
];

function readLocalHistory(): LocalHistoryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && item.data).slice(0, 20);
  } catch {
    return [];
  }
}

function getKstTodayLabel(): { key: string; display: string } {
  const kst = new Date(Date.now() + 9 * 3600 * 1000);
  const iso = kst.toISOString().slice(0, 10);
  return {
    key: iso,
    display: iso.replace(/-/g, '.'),
  };
}

export function HomeDashboard() {
  const navigate = useNavigate();
  const { current, isPlaying, progress, playTrack } = useGlobalPlayer();
  const [liveMarket, setLiveMarket] = useState<MarketKey>('KR');
  const [liveCharts, setLiveCharts] = useState<LiveChartsPayload | null>(null);
  const [liveLoading, setLiveLoading] = useState(true);
  const [vaultItems, setVaultItems] = useState<VaultReleaseRecord[]>([]);

  const localHistory = useMemo(() => readLocalHistory(), []);
  const kstToday = useMemo(() => getKstTodayLabel(), []);

  useEffect(() => {
    let active = true;

    const loadAll = async () => {
      try {
        const [liveRes, vaultRes] = await Promise.allSettled([
          fetch('/data/live-charts.json').then((r) =>
            r.ok ? (r.json() as Promise<LiveChartsPayload>) : null,
          ),
          listVaultItems(),
        ]);

        if (!active) return;

        if (liveRes.status === 'fulfilled' && liveRes.value) {
          setLiveCharts(liveRes.value);
        }
        if (vaultRes.status === 'fulfilled' && Array.isArray(vaultRes.value)) {
          setVaultItems(vaultRes.value.slice(0, 6));
        }
      } finally {
        if (active) {
          setLiveLoading(false);
        }
      }
    };

    void loadAll();
    return () => {
      active = false;
    };
  }, []);

  const liveTracks = useMemo(() => {
    if (!liveCharts) return [];
    return liveMarket === 'KR' ? (liveCharts.kr ?? []) : (liveCharts.global ?? []);
  }, [liveCharts, liveMarket]);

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
    const queue = liveTracks.filter((t) => Boolean(t.preview_url?.trim())).map(toPlayerTrack);
    playTrack(toPlayerTrack(track), queue);
  };

  const topFourTracks = liveTracks.slice(0, 4);
  const restTracks = liveTracks.slice(4, 30);

  return (
    <div className="mx-auto flex min-h-[calc(100vh-116px)] w-full max-w-[1600px] flex-1 flex-col gap-3.5 px-3 pb-4 pt-4 sm:px-5 lg:h-[calc(100vh-116px)] lg:overflow-hidden">
      {/* 1. Ultra-Slim Workspace Action Bar */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#111114]/90 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#1ed760] opacity-60" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-[#1ed760]" />
          </span>
          <span className="text-[13px] font-semibold tracking-tight text-zinc-100">
            KKIRI the plug
          </span>
          <span className="hidden h-3.5 w-px bg-white/[0.1] sm:inline-block" />
          <span className="font-mono-code hidden text-[11.5px] text-zinc-400 sm:inline">
            {kstToday.display} KST
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/studio')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-semibold text-[#09090b] transition hover:brightness-105"
          >
            <Sliders className="h-3.5 w-3.5" strokeWidth={2} />
            <span>+ 곡 분석</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/release')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#18181b] px-3 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:bg-[#27272a]"
          >
            <Disc3 className="h-3.5 w-3.5 text-zinc-300" strokeWidth={1.8} />
            <span>릴리즈 준비</span>
          </button>
        </div>
      </section>

      {/* 2. Main Upper Grid: Left (Symmetric 4+26 Live Top 30) / Right (My Workspace) */}
      <section className="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left 8 cols: Trendy Live Chart */}
        <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/[0.08] bg-[#111114] lg:col-span-8">
          {/* Clean Gradient Header (88px tall, unclipped animated KKIRI mascot) */}
          <div className="relative flex h-[88px] shrink-0 items-center overflow-hidden border-b border-white/[0.08] bg-gradient-to-r from-[#1ed760]/[0.11] via-[#121218] to-[#8b5cf6]/[0.14] px-5">
            <div className="pointer-events-none absolute -right-6 -top-8 h-40 w-40 rounded-full bg-[#1ed760]/18 blur-3xl" />
            <div className="pointer-events-none absolute right-24 -bottom-10 h-32 w-32 rounded-full bg-[#8b5cf6]/20 blur-3xl" />

            <div className="relative flex w-full flex-wrap items-center justify-between gap-3 sm:pr-24">
              <h2 className="text-[18px] font-bold tracking-tight text-zinc-50 sm:text-[19px]">
                실시간 음원 차트 TOP 30
              </h2>

              <div className="inline-flex rounded-lg border border-white/[0.1] bg-[#09090b]/85 p-0.5 text-[11.5px] backdrop-blur-xs">
                <button
                  type="button"
                  onClick={() => setLiveMarket('KR')}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    liveMarket === 'KR'
                      ? 'bg-[#1ed760] text-[#09090b]'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  KR TOP 30
                </button>
                <button
                  type="button"
                  onClick={() => setLiveMarket('GLOBAL')}
                  className={`rounded-md px-2.5 py-1 font-semibold transition ${
                    liveMarket === 'GLOBAL'
                      ? 'bg-[#1ed760] text-[#09090b]'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  GLOBAL TOP 30
                </button>
              </div>
            </div>

            {/* Unclipped Animated KKIRI Mascot */}
            <div className="pointer-events-none absolute right-4 top-1/2 hidden h-[78px] w-[78px] -translate-y-1/2 select-none sm:block">
              <div className="absolute inset-1 rounded-full bg-gradient-to-tr from-[#1ed760]/30 to-[#8b5cf6]/30 blur-lg" />
              <img
                src="/assets/kkiri-chart-live.webp"
                alt="KKIRI 실시간 차트 마스코트"
                className="relative h-full w-full object-contain drop-shadow-[0_6px_14px_rgba(30,215,96,0.28)]"
              />
            </div>
          </div>

          {/* Chart Body: Symmetric 4 Cover Cards + 26 Compact Scrollable Rows */}
          <div className="flex max-h-[460px] min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4 lg:max-h-none">
            {liveLoading ? (
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                {Array.from({ length: 4 }).map((_, idx) => (
                  <div
                    key={idx}
                    className="aspect-square animate-pulse rounded-xl border border-white/[0.05] bg-[#18181b]"
                  />
                ))}
              </div>
            ) : topFourTracks.length > 0 ? (
              <>
                {/* Top 4: 4-Column Square Album Cover Cards */}
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {topFourTracks.map((track) => {
                    const trackId = toPlayerTrack(track).id;
                    const isActive = current?.id === trackId;
                    const isTrackPlaying = isActive && isPlaying;
                    const isFirst = track.rank === 1;
                    return (
                      <button
                        key={`${liveMarket}-top-${track.id}-${track.rank}`}
                        type="button"
                        onClick={() => handleTogglePreview(track)}
                        className={`group relative flex flex-col overflow-hidden rounded-xl border p-2 text-left transition ${
                          isActive
                            ? 'border-[#1ed760]/60 bg-[#1ed760]/[0.09]'
                            : isFirst
                              ? 'border-[#1ed760]/30 bg-gradient-to-b from-[#1ed760]/[0.07] to-[#18181b] hover:border-[#1ed760]/55'
                              : 'border-white/[0.07] bg-[#18181b]/95 hover:-translate-y-0.5 hover:border-[#1ed760]/40'
                        }`}
                      >
                        <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-white/[0.08] bg-[#09090b]">
                          {track.artwork ? (
                            <img
                              src={track.artwork}
                              alt={track.title}
                              loading="lazy"
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                            />
                          ) : null}

                          <span
                            className={`font-mono-code absolute left-1.5 top-1.5 rounded px-1.5 py-0.5 text-[10px] font-bold shadow ${
                              isFirst
                                ? 'bg-[#1ed760] text-[#09090b]'
                                : 'border border-white/15 bg-black/75 text-zinc-100 backdrop-blur-xs'
                            }`}
                          >
                            #{track.rank}
                          </span>

                          <div
                            className={`absolute inset-0 flex items-center justify-center bg-black/45 transition ${
                              isTrackPlaying
                                ? 'opacity-100'
                                : 'opacity-0 group-hover:opacity-100'
                            }`}
                          >
                            <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#1ed760] text-[#09090b] shadow-lg">
                              {isTrackPlaying ? (
                                <Pause className="h-4 w-4 fill-current" />
                              ) : (
                                <Play className="ml-0.5 h-4 w-4 fill-current" />
                              )}
                            </span>
                          </div>
                        </div>

                        <div className="mt-2 min-w-0 space-y-0.5">
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className={`truncate text-[12.5px] font-bold ${
                                isActive
                                  ? 'text-[#1ed760]'
                                  : 'text-zinc-100 group-hover:text-[#1ed760]'
                              }`}
                            >
                              {track.title}
                            </span>
                            {isTrackPlaying && (
                              <Volume2 className="h-3.5 w-3.5 shrink-0 animate-pulse text-[#1ed760]" />
                            )}
                          </div>
                          <div className="truncate text-[11px] text-zinc-400">{track.artist}</div>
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

                {/* Ranks 5 ~ 30: Symmetric 2-Column Scrollable Grid */}
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {restTracks.map((track) => {
                    const rankLabel = String(track.rank).padStart(2, '0');
                    const trackId = toPlayerTrack(track).id;
                    const isActive = current?.id === trackId;
                    const isTrackPlaying = isActive && isPlaying;
                    return (
                      <button
                        key={`${liveMarket}-${track.id}-${track.rank}`}
                        type="button"
                        onClick={() => handleTogglePreview(track)}
                        className={`group relative flex w-full items-center justify-between gap-2.5 overflow-hidden rounded-lg border px-3 py-1.5 text-left transition ${
                          isActive
                            ? 'border-[#1ed760]/55 bg-[#1ed760]/[0.08]'
                            : 'border-white/[0.06] bg-[#18181b]/90 hover:-translate-y-0.5 hover:border-[#1ed760]/35 hover:bg-[#1d1d22]'
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <span
                            className={`font-mono-code w-5 shrink-0 text-center text-[12px] font-bold ${
                              isActive ? 'text-[#4ade80]' : 'text-zinc-500'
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
                                className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                              />
                            ) : null}
                            <div
                              className={`absolute inset-0 flex items-center justify-center bg-black/50 transition ${
                                isTrackPlaying
                                  ? 'opacity-100'
                                  : 'opacity-0 group-hover:opacity-100'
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
                                isActive
                                  ? 'text-[#1ed760]'
                                  : 'text-zinc-100 group-hover:text-[#1ed760]'
                              }`}
                            >
                              {track.title}
                            </div>
                            <div className="truncate text-[11px] text-zinc-400">
                              {track.artist}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1.5">
                          <span className="hidden rounded border border-white/[0.07] bg-[#111114] px-1.5 py-0.5 text-[10px] text-zinc-400 md:inline">
                            {track.genre}
                          </span>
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
              </>
            ) : (
              <div className="rounded-lg border border-dashed border-white/[0.1] bg-[#18181b]/60 p-6 text-center text-[12.5px] text-zinc-400">
                실시간 차트 데이터를 불러오지 못했습니다.
              </div>
            )}
          </div>
        </div>

        {/* Right 4 cols: Split Workspace + Compact Updates Cards */}
        <div className="flex min-h-0 flex-col gap-3.5 lg:col-span-4">
          {/* Card 1: Recent Studio Analysis + Recent Release + Zero-Retention */}
          <div className="flex shrink-0 flex-col gap-3 rounded-xl border border-white/[0.08] bg-[#111114] p-4 sm:p-5">
            {/* A. Recent Studio Analysis */}
            <div className="shrink-0 space-y-2">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <div className="flex items-center gap-2">
                  <History className="h-4 w-4 text-[#1ed760]" strokeWidth={1.75} />
                  <h3 className="text-[13.5px] font-semibold text-zinc-100">최근 스튜디오 분석</h3>
                </div>
                <span className="font-mono-code text-[10.5px] text-zinc-500">
                  LOCAL {localHistory.length}건
                </span>
              </div>

              {localHistory.length > 0 ? (
                <ul className="max-h-[156px] divide-y divide-white/[0.06] overflow-y-auto rounded-lg border border-white/[0.06] bg-[#18181b]">
                  {localHistory.map((item) => {
                    const metrics = extractMetrics(item.data || {});
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => navigate('/studio')}
                          className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12px] transition hover:bg-white/[0.03]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-zinc-100">
                              {item.data?.file_name || 'Untitled Track'}
                            </div>
                            <div className="text-[10.5px] text-zinc-500">
                              {item.dateLabel || item.timestamp || '최근 분석'} ·{' '}
                              {metrics.integratedLufs !== null
                                ? `${metrics.integratedLufs} LUFS`
                                : `${metrics.loudness} dB`}
                            </div>
                          </div>
                          <span className="font-mono-code shrink-0 rounded border border-[#1ed760]/25 bg-[#111114] px-2 py-0.5 text-[11px] font-semibold text-[#1ed760]">
                            {metrics.overall}점
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/studio')}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-dashed border-white/[0.1] bg-[#18181b]/50 px-3.5 py-2.5 text-left transition hover:border-[#1ed760]/40"
                >
                  <div className="min-w-0">
                    <div className="text-[12px] font-medium text-zinc-200">
                      첫 곡을 분석해 점수를 받아보세요
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-500">
                      LUFS · 히트 점수 · 마스터링 기록이 여기에 쌓입니다
                    </div>
                  </div>
                  <ArrowRight className="h-4 w-4 shrink-0 text-[#1ed760]" />
                </button>
              )}
            </div>

            {/* B. Recent Release Projects */}
            <div className="shrink-0 space-y-2">
              <div className="flex items-center justify-between border-b border-white/[0.08] pb-2">
                <div className="flex items-center gap-2">
                  <FolderArchive className="h-4 w-4 text-zinc-300" strokeWidth={1.75} />
                  <h3 className="text-[13.5px] font-semibold text-zinc-100">최근 릴리즈 작업</h3>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/release')}
                  className="text-[11px] text-zinc-400 transition hover:text-[#1ed760]"
                >
                  열기 →
                </button>
              </div>

              {vaultItems.length > 0 ? (
                <ul className="max-h-[116px] divide-y divide-white/[0.06] overflow-y-auto rounded-lg border border-white/[0.06] bg-[#18181b]">
                  {vaultItems.map((rec) => (
                    <li key={rec.id}>
                      <button
                        type="button"
                        onClick={() => navigate('/release')}
                        className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-[12px] transition hover:bg-white/[0.03]"
                      >
                        <div className="min-w-0">
                          <div className="truncate font-medium text-zinc-100">
                            {rec.albumTitle}
                          </div>
                          <div className="text-[10.5px] text-zinc-500">
                            {rec.artistName || '아티스트 미입력'} · {rec.trackCount}곡
                          </div>
                        </div>
                        <span className="font-mono-code shrink-0 rounded border border-white/[0.08] bg-[#111114] px-2 py-0.5 text-[10.5px] text-zinc-300">
                          이어 편집
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/release')}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-white/[0.07] bg-[#18181b] px-3.5 py-2.5 text-left text-[12px] text-zinc-300 transition hover:border-white/[0.16]"
                >
                  <span>릴리즈 폴더 검수 & 유통 시트 바로 시작</span>
                  <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
                </button>
              )}
            </div>

            {/* Zero-Retention Notice */}
            <div className="shrink-0 rounded-lg border border-white/[0.06] bg-[#18181b]/70 px-3 py-2 text-[11px] text-zinc-500">
              미발매 음원은 로컬 브라우저 또는 분석 직후 즉시 삭제(Zero-Retention)됩니다.
            </div>
          </div>

          {/* Card 2: Compact Official Launch & Core Features Card */}
          <div className="flex flex-col rounded-xl border border-white/[0.08] bg-[#111114] p-3.5">
            <div className="mb-2 flex shrink-0 items-center justify-between border-b border-white/[0.08] pb-1.5">
              <div className="flex items-center gap-1.5">
                <Megaphone className="h-3.5 w-3.5 text-[#1ed760]" strokeWidth={1.75} />
                <h3 className="text-[12.5px] font-semibold text-zinc-100">KKIRI the plug 정식 오픈</h3>
              </div>
              <span className="font-mono-code rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-1.5 py-0.5 text-[9.5px] font-semibold text-[#4ade80]">
                v1.0 LIVE
              </span>
            </div>

            <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.06] bg-[#18181b]/80">
              {HUB_UPDATES.map((news) => (
                <li key={news.title} className="px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`font-mono-code shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          news.tag === 'LAUNCH' || news.tag === 'STUDIO'
                            ? 'bg-[#1ed760]/15 text-[#4ade80]'
                            : news.tag === 'RELEASE'
                              ? 'bg-sky-500/15 text-sky-300'
                              : 'bg-purple-500/15 text-purple-300'
                        }`}
                      >
                        {news.tag}
                      </span>
                      <span className="truncate text-[11.5px] font-semibold text-zinc-100">
                        {news.title}
                      </span>
                    </div>
                    <span className="font-mono-code shrink-0 text-[9.5px] text-zinc-500">
                      {news.date}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-[10.5px] text-zinc-400">{news.summary}</p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}
