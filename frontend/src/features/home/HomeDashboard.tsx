import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Check,
  Copy,
  Disc3,
  FolderOpen,
  History,
  MessageSquare,
  Palette,
  Sliders,
} from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from '../../shared/auth/supabaseClient';
import { resolveApiUrl } from '../release/api/client';
import { API_BASE_URL } from '../studio/components/SingleAnalyzer';
import { extractMetrics, HISTORY_STORAGE_KEY } from '../studio/utils/historyGrowth';

interface HomeCommunityPreview {
  id: string;
  category: string;
  title: string;
  studio_score: number | null;
  lufs_value: number | null;
  created_at: string;
}

type MarketKey = 'KR' | 'GLOBAL';

interface ChartDnaTarget {
  bpm: number;
  loudness: number;
  energy: number;
  danceability: number;
  valence?: number;
}

interface ChartTrendsResponse {
  status: string;
  updated_at?: string;
  chart_dna_targets?: Record<string, ChartDnaTarget>;
}

interface CoverGenreStat {
  n: number;
  brightness: number;
  saturation: number;
  neutral?: number;
  colors: Array<[string, number]>;
}

interface CoverTrendsResponse {
  status: string;
  meta?: {
    total_rows: number;
    kr_rows: number;
    countries: number;
  };
  kr?: Record<string, CoverGenreStat>;
  global?: Record<string, CoverGenreStat>;
}

interface HubOverviewFallback {
  notice?: {
    date: string;
    tag: string;
    title: string;
    summary: string;
  };
  chart_updated_at?: string;
  genres?: Array<{
    id: string;
    label: string;
    avg_lufs: number;
    avg_bpm: number;
    energy: number;
    danceability: number;
    cover_palette: string[];
  }>;
}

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

const GENRE_TABS: Array<{ id: string; coverKey: string; label: string }> = [
  { id: 'k-pop', coverKey: 'k-pop', label: 'K-POP' },
  { id: 'r-n-b', coverKey: 'r-n-b', label: 'R&B' },
  { id: 'hip-hop', coverKey: 'hip-hop', label: 'Hip-Hop' },
  { id: 'indie', coverKey: 'indie-pop', label: 'Indie' },
  { id: 'pop', coverKey: 'pop', label: 'Pop' },
];

const DEFAULT_DNA: Record<string, ChartDnaTarget> = {
  'k-pop': { bpm: 122, loudness: -6.8, energy: 0.78, danceability: 0.74 },
  'r-n-b': { bpm: 92, loudness: -8.4, energy: 0.58, danceability: 0.68 },
  'hip-hop': { bpm: 96, loudness: -7.5, energy: 0.71, danceability: 0.81 },
  indie: { bpm: 110, loudness: -9.2, energy: 0.6, danceability: 0.62 },
  pop: { bpm: 118, loudness: -7.2, energy: 0.74, danceability: 0.72 },
};

function readLocalHistory(): LocalHistoryEntry[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && item.data).slice(0, 4);
  } catch {
    return [];
  }
}

export function HomeDashboard() {
  const navigate = useNavigate();
  const [market, setMarket] = useState<MarketKey>('KR');
  const [selectedGenreId, setSelectedGenreId] = useState<string>('k-pop');
  const [copiedHex, setCopiedHex] = useState<string | null>(null);

  const [chartLoading, setChartLoading] = useState(true);
  const [chartUpdatedAt, setChartUpdatedAt] = useState<string>('2026-12-01');
  const [dnaTargets, setDnaTargets] = useState<Record<string, ChartDnaTarget>>(DEFAULT_DNA);
  const [coverTrends, setCoverTrends] = useState<CoverTrendsResponse | null>(null);
  const [recentPosts, setRecentPosts] = useState<HomeCommunityPreview[]>([]);
  const [notice, setNotice] = useState({
    tag: 'LIVE DATA',
    title: '차트 사운드 DNA & 앨범 커버 빅데이터 연동됨',
    summary: '스튜디오 분석부터 릴리즈/발매 유통 문서 컴파일까지 단일 워크스페이스에서 무료로 이용할 수 있습니다.',
  });

  const localHistory = useMemo(() => readLocalHistory(), []);

  useEffect(() => {
    let active = true;

    const loadAll = async () => {
      try {
        const [chartRes, coverRes, hubRes] = await Promise.allSettled([
          fetch(`${API_BASE_URL}/api/chart-trends`).then((r) => (r.ok ? (r.json() as Promise<ChartTrendsResponse>) : null)),
          fetch(`${API_BASE_URL}/api/cover-trends-stats`).then((r) => (r.ok ? (r.json() as Promise<CoverTrendsResponse>) : null)),
          fetch(resolveApiUrl('/api/hub/overview')).then((r) => (r.ok ? (r.json() as Promise<HubOverviewFallback>) : null)),
        ]);

        if (!active) return;

        const chartData = chartRes.status === 'fulfilled' ? chartRes.value : null;
        const coverData = coverRes.status === 'fulfilled' ? coverRes.value : null;
        const hubData = hubRes.status === 'fulfilled' ? hubRes.value : null;

        if (chartData && chartData.status === 'success') {
          if (chartData.updated_at) setChartUpdatedAt(chartData.updated_at);
          if (chartData.chart_dna_targets) {
            setDnaTargets((prev) => ({ ...prev, ...chartData.chart_dna_targets }));
          }
        } else if (hubData?.genres?.length) {
          const mapped: Record<string, ChartDnaTarget> = {};
          for (const g of hubData.genres) {
            mapped[g.id] = {
              bpm: g.avg_bpm,
              loudness: g.avg_lufs,
              energy: g.energy,
              danceability: g.danceability,
            };
          }
          setDnaTargets((prev) => ({ ...prev, ...mapped }));
          if (hubData.chart_updated_at) setChartUpdatedAt(hubData.chart_updated_at);
        }

        if (coverData && coverData.status === 'success') {
          setCoverTrends(coverData);
        }

        if (hubData?.notice) {
          setNotice(hubData.notice);
        }

        if (supabase) {
          const { data: postData, error: postErr } = await supabase
            .from('community_posts')
            .select('id, category, title, studio_score, lufs_value, created_at')
            .eq('status', 'active')
            .order('created_at', { ascending: false })
            .limit(3);
          if (active && !postErr && Array.isArray(postData)) {
            setRecentPosts(postData as HomeCommunityPreview[]);
          }
        }
      } finally {
        if (active) setChartLoading(false);
      }
    };

    void loadAll();
    return () => {
      active = false;
    };
  }, []);

  const currentTab = GENRE_TABS.find((t) => t.id === selectedGenreId) ?? GENRE_TABS[0];
  const currentDna = dnaTargets[currentTab.id] ?? DEFAULT_DNA['k-pop'];

  const coverScope = market === 'KR' ? coverTrends?.kr : coverTrends?.global;
  const currentCoverStat =
    coverScope?.[currentTab.coverKey] ??
    coverTrends?.global?.[currentTab.coverKey] ??
    null;

  const handleCopyHex = async (hex: string) => {
    try {
      await navigator.clipboard.writeText(hex);
      setCopiedHex(hex);
      toast.success(`컬러 코드 ${hex} 복사됨`);
      window.setTimeout(() => setCopiedHex(null), 1500);
    } catch {
      toast.error('클립보드 복사에 실패했습니다.');
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1320px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Top Briefing Bar */}
      <section className="flex flex-col justify-between gap-5 rounded-xl border border-white/[0.08] bg-[#111114] p-5 lg:flex-row lg:items-center">
        <div className="flex items-start gap-4 sm:items-center">
          <img
            src="/icon-192.png"
            alt="KKIRI 마스코트"
            className="h-14 w-14 shrink-0 rounded-full border border-white/[0.12] bg-[#18181b] object-cover"
          />
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code rounded border border-white/[0.1] bg-[#18181b] px-2 py-0.5 text-[10.5px] font-semibold text-[#1ed760]">
                {notice.tag}
              </span>
              <span className="text-[12px] text-zinc-400">{notice.title}</span>
            </div>
            <h2 className="text-[17px] font-semibold tracking-tight text-zinc-100 sm:text-[18px]">
              DAW 트랙부터 AI 데모까지, 사운드 검수와 음원 유통 준비를 한곳에서.
            </h2>
            <p className="text-[13px] text-zinc-400">{notice.summary}</p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/studio')}
            className="inline-flex items-center gap-2 rounded-lg bg-[#1ed760] px-4 py-2 text-[13px] font-semibold text-[#09090b] transition hover:brightness-105"
          >
            <Sliders className="h-4 w-4" strokeWidth={1.8} />
            <span>스튜디오에서 곡 분석</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/release')}
            className="inline-flex items-center gap-2 rounded-lg border border-white/[0.12] bg-[#18181b] px-4 py-2 text-[13px] font-medium text-zinc-100 transition hover:bg-[#27272a]"
          >
            <Disc3 className="h-4 w-4 text-zinc-300" strokeWidth={1.7} />
            <span>릴리즈 준비</span>
          </button>
        </div>
      </section>

      {/* Main Grid: Left (Real Chart + Cover Trends) / Right (Real Local History + Studio Shortcuts) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Left 8 cols: Real Chart & Cover Big-Data Trends */}
        <div className="space-y-5 rounded-xl border border-white/[0.08] bg-[#111114] p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-3.5">
            <div className="flex items-center gap-2">
              <BarChart3 className="h-4 w-4 text-[#1ed760]" strokeWidth={1.7} />
              <h3 className="text-[14px] font-semibold text-zinc-100">
                월간 차트 & 커버 빅데이터 브리핑
              </h3>
              <span className="font-mono-code text-[11px] text-zinc-500">
                {chartUpdatedAt}
              </span>
              {coverTrends?.meta?.total_rows ? (
                <span className="font-mono-code hidden text-[10.5px] text-zinc-500 sm:inline">
                  · 커버 DB {coverTrends.meta.total_rows.toLocaleString()}곡 ({coverTrends.meta.countries}개국)
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* KR / GLOBAL Toggle */}
              <div className="inline-flex rounded-md border border-white/[0.08] bg-[#09090b] p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMarket('KR')}
                  className={`rounded px-2 py-1 font-medium transition ${
                    market === 'KR' ? 'bg-[#18181b] text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  KR 국내
                </button>
                <button
                  type="button"
                  onClick={() => setMarket('GLOBAL')}
                  className={`rounded px-2 py-1 font-medium transition ${
                    market === 'GLOBAL' ? 'bg-[#18181b] text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  GLOBAL
                </button>
              </div>

              {/* Genre Tabs */}
              <div className="flex flex-wrap gap-1">
                {GENRE_TABS.map((tab) => {
                  const active = tab.id === currentTab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSelectedGenreId(tab.id)}
                      className={`rounded-md px-2.5 py-1 text-[11.5px] font-medium transition ${
                        active
                          ? 'bg-[#18181b] text-zinc-100 ring-1 ring-white/15'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 3 Real Metric Cards: LUFS / BPM / Cover Signature Colors */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div className="rounded-lg border border-white/[0.06] bg-[#18181b] p-3.5">
              <div className="text-[11.5px] text-zinc-400">{currentTab.label} 차트 평균 음압</div>
              <div className="font-mono-code mt-1 text-[22px] font-semibold text-zinc-100">
                {Number(currentDna.loudness).toFixed(1)}{' '}
                <span className="text-[12px] text-zinc-400">LUFS</span>
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">스트리밍 권장 상한 -1.0 dBTP</div>
            </div>

            <div className="rounded-lg border border-white/[0.06] bg-[#18181b] p-3.5">
              <div className="text-[11.5px] text-zinc-400">중심 템포 · 다이내믹</div>
              <div className="font-mono-code mt-1 text-[22px] font-semibold text-zinc-100">
                {Math.round(currentDna.bpm)}{' '}
                <span className="text-[12px] text-zinc-400">BPM</span>
              </div>
              <div className="mt-1 text-[11px] text-zinc-500">
                에너지 {Math.round(currentDna.energy * 100)}% · 그루브{' '}
                {Math.round(currentDna.danceability * 100)}%
              </div>
            </div>

            <div className="rounded-lg border border-white/[0.06] bg-[#18181b] p-3.5">
              <div className="flex items-center justify-between text-[11.5px] text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <Palette className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.7} />
                  <span>차트 커버 컬러</span>
                </span>
                {currentCoverStat?.n ? (
                  <span className="font-mono-code text-[10.5px] text-zinc-500">
                    {currentCoverStat.n.toLocaleString()}곡
                  </span>
                ) : null}
              </div>

              {currentCoverStat?.colors?.length ? (
                <>
                  <div className="mt-2.5 flex items-center gap-2">
                    {currentCoverStat.colors.slice(0, 3).map(([hex, share]) => (
                      <button
                        key={hex}
                        type="button"
                        onClick={() => void handleCopyHex(hex)}
                        title={`${hex} 복사 (${Math.round(share * 100)}%)`}
                        className="group flex flex-col items-center gap-1 text-left"
                      >
                        <span
                          className="flex h-6 w-9 items-center justify-center rounded border border-white/15 transition group-hover:scale-105"
                          style={{ backgroundColor: hex }}
                        >
                          {copiedHex === hex ? (
                            <Check className="h-3 w-3 text-white drop-shadow" />
                          ) : (
                            <Copy className="h-2.5 w-2.5 text-white/0 transition group-hover:text-white/90" />
                          )}
                        </span>
                        <span className="font-mono-code text-[10px] text-zinc-400">
                          {hex.toUpperCase()}
                        </span>
                      </button>
                    ))}
                  </div>
                  <div className="mt-1 text-[10.5px] text-zinc-500">
                    명도 {Math.round(currentCoverStat.brightness * 100)}% · 채도{' '}
                    {Math.round(currentCoverStat.saturation * 100)}%
                  </div>
                </>
              ) : (
                <div className="mt-3 text-[11.5px] text-zinc-500">
                  {chartLoading ? '커버 통계 불러오는 중...' : '스튜디오 커버 탭에서 확인 가능'}
                </div>
              )}
            </div>
          </div>

          {/* Genre Loudness Bar Graph */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11.5px] text-zinc-400">
              <span>장르별 차트 평균 음압 비교 (0 LUFS 기준)</span>
              <button
                type="button"
                onClick={() => navigate('/studio')}
                className="inline-flex items-center gap-1 text-zinc-300 transition hover:text-[#1ed760]"
              >
                <span>내 곡과 비교하기</span>
                <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>
            <div className="space-y-2 rounded-lg border border-white/[0.06] bg-[#18181b] p-3.5">
              {GENRE_TABS.map((tab) => {
                const target = dnaTargets[tab.id] ?? DEFAULT_DNA[tab.id];
                const isSelected = tab.id === currentTab.id;
                const pct = Math.min(100, Math.max(20, ((14 + target.loudness) / 14) * 100));
                return (
                  <div key={tab.id} className="flex items-center gap-3 text-[12px]">
                    <span
                      className={`w-16 shrink-0 ${
                        isSelected ? 'font-semibold text-zinc-100' : 'text-zinc-400'
                      }`}
                    >
                      {tab.label}
                    </span>
                    <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#27272a]">
                      <div
                        className={`h-full rounded-full transition-all ${
                          isSelected ? 'bg-[#1ed760]' : 'bg-zinc-500/60'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="font-mono-code w-24 text-right text-[11.5px] text-zinc-300">
                      {Number(target.loudness).toFixed(1)} LUFS
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right 4 cols: Real Local Analysis History & Workspace Structure */}
        <div className="flex flex-col justify-between gap-5 rounded-xl border border-white/[0.08] bg-[#111114] p-5 lg:col-span-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div className="flex items-center gap-2">
                <History className="h-4 w-4 text-zinc-400" strokeWidth={1.7} />
                <h3 className="text-[14px] font-semibold text-zinc-100">최근 스튜디오 분석</h3>
              </div>
              <span className="font-mono-code text-[11px] text-zinc-500">
                LOCAL {localHistory.length}건
              </span>
            </div>

            {localHistory.length > 0 ? (
              <ul className="divide-y divide-white/[0.06] rounded-lg border border-white/[0.06] bg-[#18181b]">
                {localHistory.map((item) => {
                  const metrics = extractMetrics(item.data || {});
                  return (
                    <li
                      key={item.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12.5px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-zinc-100">
                          {item.data?.file_name || 'Untitled Track'}
                        </div>
                        <div className="text-[11px] text-zinc-500">
                          {item.dateLabel || item.timestamp || '최근 분석'} ·{' '}
                          {metrics.integratedLufs !== null
                            ? `${metrics.integratedLufs} LUFS`
                            : `${metrics.loudness} dB`}
                        </div>
                      </div>
                      <span className="font-mono-code shrink-0 rounded border border-white/[0.08] bg-[#111114] px-2 py-0.5 text-[11.5px] text-[#1ed760]">
                        {metrics.overall}점
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="rounded-lg border border-dashed border-white/[0.1] bg-[#18181b]/50 p-4 text-[12.5px] leading-relaxed text-zinc-400">
                <p className="font-medium text-zinc-200">아직 이 브라우저에서 분석한 곡이 없습니다.</p>
                <p className="mt-1.5 text-[12px] text-zinc-500">
                  스튜디오에서 음원을 분석하면 이곳에 최근 곡 점수·음압 기록과 릴리즈 준비 진입 카드가 자동으로 표시됩니다.
                </p>
              </div>
            )}

            <div className="space-y-2 pt-1">
              <div className="text-[11.5px] font-medium text-zinc-400">빠른 작업 진입</div>
              <button
                type="button"
                onClick={() => navigate('/studio')}
                className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[#18181b] px-3.5 py-2.5 text-left text-[12.5px] text-zinc-200 transition hover:border-white/[0.16]"
              >
                <span className="inline-flex items-center gap-2">
                  <Sliders className="h-4 w-4 text-[#1ed760]" strokeWidth={1.7} />
                  <span>스튜디오 · 1곡 분석 / 마스터링 / 커버 / 라임</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              </button>
              <button
                type="button"
                onClick={() => navigate('/release')}
                className="flex w-full items-center justify-between rounded-lg border border-white/[0.08] bg-[#18181b] px-3.5 py-2.5 text-left text-[12.5px] text-zinc-200 transition hover:border-white/[0.16]"
              >
                <span className="inline-flex items-center gap-2">
                  <FolderOpen className="h-4 w-4 text-zinc-300" strokeWidth={1.7} />
                  <span>릴리즈 · 발매 폴더 검수 & 유통 시트</span>
                </span>
                <ArrowRight className="h-3.5 w-3.5 text-zinc-500" />
              </button>
            </div>
          </div>

          <div className="rounded-lg border border-white/[0.06] bg-[#18181b]/70 px-3.5 py-2.5 text-[11.5px] text-zinc-500">
            미발매 음원은 로컬 브라우저 또는 분석 직후 즉시 삭제(Zero-Retention) 원칙으로 처리됩니다.
          </div>
        </div>
      </section>

      {/* Bottom: Real Community Posts (or Blueprint Slot when empty) */}
      <section className="rounded-xl border border-white/[0.08] bg-[#111114]">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <div className="flex items-start gap-3 sm:items-center">
            <MessageSquare className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400 sm:mt-0" strokeWidth={1.7} />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14px] font-semibold text-zinc-100">
                  뮤지션 피드백 쇼케이스
                </h3>
                <span className="font-mono-code rounded border border-white/[0.08] bg-[#18181b] px-2 py-0.5 text-[10.5px] text-zinc-400">
                  DAW / AI 분리 운영
                </span>
              </div>
              {recentPosts.length === 0 && (
                <p className="mt-0.5 text-[12px] text-zinc-400">
                  직접 제작(DAW) 트랙과 AI 하이브리드 트랙의 30초 프리뷰·스튜디오 점수 카드가 이곳에 표시됩니다.
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('/community')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181b] px-3 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:border-white/[0.16]"
          >
            <span>커뮤니티 열기</span>
            <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.7} />
          </button>
        </div>

        {recentPosts.length > 0 && (
          <div className="divide-y divide-white/[0.06] border-t border-white/[0.08]">
            {recentPosts.map((post) => (
              <button
                key={post.id}
                type="button"
                onClick={() => navigate('/community')}
                className="flex w-full items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-[#18181b]/70"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="font-mono-code rounded border border-white/[0.1] bg-[#18181b] px-1.5 py-0.5 text-[10px] text-zinc-300">
                    {post.category}
                  </span>
                  <span className="truncate text-[13px] font-medium text-zinc-100">
                    {post.title}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-3 text-[11.5px] text-zinc-400">
                  {post.lufs_value !== null && (
                    <span className="font-mono-code hidden sm:inline">{post.lufs_value} LUFS</span>
                  )}
                  {post.studio_score !== null && (
                    <span className="font-mono-code text-[#1ed760]">SCORE {post.studio_score}</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
