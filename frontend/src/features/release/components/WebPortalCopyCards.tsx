import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  Sparkles,
} from 'lucide-react';
import type {
  TrackAIDisclosure,
  TrackAIParticipation,
  TrackAIParticipationOpt,
  TrackMetadata,
  WebPortalCopyCard,
} from '../types/release';
import {
  classifyTrackAI,
  createDefaultTrackAIDisclosure,
  formatAILevelShort,
  summarizeTracksAI,
} from '../utils/aiDisclosure';

interface WebPortalCopyCardsProps {
  cards: WebPortalCopyCard[];
  tracks?: TrackMetadata[];
  onChangeTrackAI?: (trackIndex: number, next: TrackAIDisclosure) => void;
  onSetAllTracksNoAI?: () => void;
}

type CardFilter = 'all' | 'basic' | 'credits' | 'extra' | 'lyrics';

const THREE_OPTIONS: Array<{ value: TrackAIParticipation; label: string }> = [
  { value: 'HUMAN', label: '사람' },
  { value: 'HUMAN_AND_AI', label: '사람+AI' },
  { value: 'AI', label: 'AI' },
];

const FOUR_OPTIONS: Array<{ value: TrackAIParticipationOpt; label: string }> = [
  { value: 'HUMAN', label: '사람' },
  { value: 'HUMAN_AND_AI', label: '사람+AI' },
  { value: 'AI', label: 'AI' },
  { value: 'NA', label: '해당없음' },
];

export function WebPortalCopyCards({
  cards,
  tracks = [],
  onChangeTrackAI,
  onSetAllTracksNoAI,
}: WebPortalCopyCardsProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [filter, setFilter] = useState<CardFilter>('all');
  const [expandedLyrics, setExpandedLyrics] = useState<Record<string, boolean>>({});
  const { overallLevel, hasAnyUsed } = summarizeTracksAI(tracks);
  const [showAIDrawer, setShowAIDrawer] = useState(false);
  const aiPanelOpen = hasAnyUsed || showAIDrawer;

  const filteredCards = useMemo(() => {
    if (filter === 'all') return cards;
    if (filter === 'basic') {
      return cards.filter((c) => c.category === 'album' || c.category === 'description');
    }
    if (filter === 'credits') {
      return cards.filter(
        (c) =>
          c.category === 'credits' ||
          c.category === 'tracks' ||
          c.category === 'ai_disclosure'
      );
    }
    if (filter === 'extra') {
      return cards.filter(
        (c) =>
          c.category === 'pitching' ||
          c.category === 'rights' ||
          c.category === 'codes'
      );
    }
    return cards.filter((c) => c.category === 'lyrics');
  }, [cards, filter]);

  const handleCopy = async (card: WebPortalCopyCard) => {
    try {
      await navigator.clipboard.writeText(card.content);
      setCopiedId(card.id);
      setTimeout(() => {
        setCopiedId((prev) => (prev === card.id ? null : prev));
      }, 1800);
    } catch {
      // Fallback ignored
    }
  };

  if (cards.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-white/15 bg-[#0A0E18] p-8 text-center">
        <p className="text-sm font-bold text-[#F2F6FC]">
          웹 유통사용 복사 카드가 아직 생성되지 않았습니다
        </p>
        <p className="mt-1 text-xs text-[#9AA8BA]">
          국내·해외 웹 유통사 등록 폼에 붙여넣을 수 있도록 항목별로 자동 생성됩니다.
        </p>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-hidden">
      {/* Clean Top Toolbar: Category Filter + Inline YouTube AI Toggle */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0A0E18] px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          {(
            [
              ['all', '전체'],
              ['basic', '기본정보·소개'],
              ['credits', '크레딧·AI'],
              ['extra', '피칭·권리·코드'],
              ['lyrics', '가사'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition cursor-pointer ${
                filter === id
                  ? 'bg-white/14 text-[#F2F6FC]'
                  : 'text-[#9AA8BA] hover:bg-white/[0.05] hover:text-[#E2E8F0]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tracks.length > 0 && onChangeTrackAI && (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="hidden sm:inline text-[11px] text-[#9AA8BA]">
              생성형 AI:
            </span>
            <button
              type="button"
              onClick={() => {
                setShowAIDrawer(false);
                onSetAllTracksNoAI?.();
              }}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                !aiPanelOpen
                  ? 'border border-emerald-400/40 bg-emerald-500/15 text-emerald-200'
                  : 'border border-[#25252D] bg-[#1A1A20] text-[#A1A1AA] hover:text-white'
              }`}
            >
              전 트랙 미사용
            </button>
            <button
              type="button"
              onClick={() => {
                const nextOpen = !aiPanelOpen;
                setShowAIDrawer(nextOpen);
                if (nextOpen && !hasAnyUsed && tracks.length > 0) {
                  const first = tracks[0];
                  onChangeTrackAI(
                    0,
                    first.ai_disclosure
                      ? { ...first.ai_disclosure, used_ai: true }
                      : createDefaultTrackAIDisclosure(first.is_instrumental, true)
                  );
                }
              }}
              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                aiPanelOpen
                  ? 'border border-[#22C55E]/55 bg-[#22C55E]/15 text-[#86EFAC]'
                  : 'border border-[#25252D] bg-[#1A1A20] text-[#A1A1AA] hover:text-white'
              }`}
            >
              <Sparkles className="h-3 w-3 text-[#22C55E]" />
              AI 사용한 트랙 설정
              {aiPanelOpen ? (
                <ChevronUp className="h-3 w-3" />
              ) : (
                <ChevronDown className="h-3 w-3" />
              )}
            </button>
          </div>
        )}
      </div>

      {/* Expandable YouTube AI Per-Track Editor (only when AI used is toggled) */}
      {aiPanelOpen && tracks.length > 0 && onChangeTrackAI && (
        <div className="shrink-0 space-y-2 rounded-xl border border-[#22C55E]/35 bg-[#131318] p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#F2F6FC]">
              트랙별 생성형 AI 사용 설정
            </span>
            <span className="text-[11px] text-[#9AA8BA]">
              음정 보정·노이즈 제거·믹싱만 했다면 ‘미사용’ 유지
            </span>
          </div>

          <div className="grid max-h-56 grid-cols-1 gap-2 overflow-y-auto pr-1 lg:grid-cols-2">
            {tracks.map((tr, idx) => {
              const disc =
                tr.ai_disclosure ||
                createDefaultTrackAIDisclosure(tr.is_instrumental, false);
              const lvl = classifyTrackAI(disc, tr.is_instrumental);
              const trackTitle =
                tr.title_kr.value || tr.title_en.value || `트랙 ${tr.track_no}`;

              return (
                <div
                  key={`${tr.track_no}-${idx}`}
                  className={`rounded-lg border px-3 py-2 ${
                    disc.used_ai
                      ? 'border-[#22C55E]/45 bg-[#1A1A20]'
                      : 'border-[#25252D] bg-[#101014]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-xs font-semibold text-[#E2E8F0]">
                      {tr.track_no}. {trackTitle}
                    </span>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {disc.used_ai && (
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            lvl === 'FULL'
                              ? 'bg-amber-400/20 text-amber-200'
                              : lvl === 'PARTIAL'
                                ? 'bg-[#22C55E]/20 text-[#86EFAC]'
                                : 'bg-[#10B981]/15 text-[#34D399]'
                          }`}
                        >
                          {formatAILevelShort(lvl)}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          onChangeTrackAI(idx, {
                            ...disc,
                            used_ai: !disc.used_ai,
                            lyrics: tr.is_instrumental ? 'NA' : disc.lyrics,
                            vocal: tr.is_instrumental ? 'NA' : disc.vocal,
                          })
                        }
                        className={`rounded px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                          disc.used_ai
                            ? 'bg-[#22C55E] text-white hover:bg-[#34D673]'
                            : 'border border-[#2A2A32] bg-[#101014] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        {disc.used_ai ? '사용' : '미사용'}
                      </button>
                    </div>
                  </div>

                  {disc.used_ai && (
                    <div className="mt-2 space-y-1 border-t border-white/8 pt-1.5 text-[10px]">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[#A3B1C2]">작곡·멜로디</span>
                        <div className="flex gap-1">
                          {THREE_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                onChangeTrackAI(idx, { ...disc, composition: opt.value })
                              }
                              className={`rounded px-1.5 py-0.5 font-semibold cursor-pointer ${
                                disc.composition === opt.value
                                  ? opt.value === 'AI'
                                    ? 'bg-amber-400 text-[#1A1200]'
                                    : 'bg-[#22C55E] text-white'
                                  : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[#A3B1C2]">작사</span>
                        <div className="flex gap-1">
                          {FOUR_OPTIONS.map((opt) => {
                            const current = tr.is_instrumental ? 'NA' : disc.lyrics;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  onChangeTrackAI(idx, { ...disc, lyrics: opt.value })
                                }
                                className={`rounded px-1.5 py-0.5 font-semibold cursor-pointer ${
                                  current === opt.value
                                    ? opt.value === 'AI'
                                      ? 'bg-amber-400 text-[#1A1200]'
                                      : opt.value === 'NA'
                                        ? 'bg-white/20 text-white'
                                        : 'bg-[#22C55E] text-white'
                                    : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[#A3B1C2]">보컬</span>
                        <div className="flex gap-1">
                          {FOUR_OPTIONS.map((opt) => {
                            const current = tr.is_instrumental ? 'NA' : disc.vocal;
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() =>
                                  onChangeTrackAI(idx, { ...disc, vocal: opt.value })
                                }
                                className={`rounded px-1.5 py-0.5 font-semibold cursor-pointer ${
                                  current === opt.value
                                    ? opt.value === 'AI'
                                      ? 'bg-amber-400 text-[#1A1200]'
                                      : opt.value === 'NA'
                                        ? 'bg-white/20 text-white'
                                        : 'bg-[#22C55E] text-white'
                                    : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-1">
                        <span className="text-[#A3B1C2]">편곡·연주</span>
                        <div className="flex gap-1">
                          {THREE_OPTIONS.map((opt) => (
                            <button
                              key={opt.value}
                              type="button"
                              onClick={() =>
                                onChangeTrackAI(idx, { ...disc, arrangement: opt.value })
                              }
                              className={`rounded px-1.5 py-0.5 font-semibold cursor-pointer ${
                                disc.arrangement === opt.value
                                  ? opt.value === 'AI'
                                    ? 'bg-amber-400 text-[#1A1200]'
                                    : 'bg-[#22C55E] text-white'
                                  : 'bg-white/[0.05] text-[#A1A1AA] hover:text-white'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {overallLevel === 'FULL' && (
            <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/45 bg-amber-500/12 px-2.5 py-1 text-[11px] font-medium text-amber-200">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
              전체 AI 생성 트랙은 국내 심사 차단·KOMCA 정산 보류 유의
            </div>
          )}
        </div>
      )}

      {/* Clean Single-Layer Copy Cards Grid (no nested double boxes) */}
      <div className="grid min-h-0 flex-1 grid-cols-1 content-start gap-3 overflow-y-auto pr-1 xl:grid-cols-2">
        {filteredCards.map((card) => {
          const isCopied = copiedId === card.id;
          const limit = card.recommended_max_chars;
          const overLimit = Boolean(limit && card.char_count > limit);
          const pct = limit ? Math.min(100, Math.round((card.char_count / limit) * 100)) : 0;
          const isLyrics = card.category === 'lyrics';
          const isLyricsExpanded = filter === 'lyrics' || Boolean(expandedLyrics[card.id]);
          const lineCount = card.content ? card.content.split('\n').length : 0;

          return (
            <div
              key={card.id}
              className="flex flex-col rounded-xl border border-white/10 bg-[#0A0E18] p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-bold text-[#F2F6FC]">{card.title}</h3>
                  {card.platform_hint && (
                    <p className="mt-0.5 text-[11px] text-[#9AA8BA]">
                      {card.platform_hint}
                    </p>
                  )}
                </div>

                {isLyrics &&
                (!card.content.trim() ||
                  card.content.trim() === '(가사 없음 — Instrumental)') ? (
                  <span className="shrink-0 rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-medium text-[#8E9BA8]">
                    가사 없음
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void handleCopy(card)}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                      isCopied
                        ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                        : 'border-white/12 bg-white/[0.04] text-[#CBD5E1] hover:border-white/25 hover:text-white'
                    }`}
                  >
                    {isCopied ? (
                      <>
                        <Check className="h-3 w-3" />
                        복사됨
                      </>
                    ) : (
                      <>
                        <ClipboardCopy className="h-3 w-3 text-[#9AA8BA]" />
                        복사
                      </>
                    )}
                  </button>
                )}
              </div>

              {limit ? (
                <div className="mt-2.5">
                  <div className="flex justify-between font-mono-code text-[10px]">
                    <span className={overLimit ? 'font-bold text-rose-300' : 'text-emerald-300'}>
                      {card.char_count.toLocaleString()} / {limit.toLocaleString()}자
                    </span>
                    <span className="text-[#9AA8BA]">{pct}%</span>
                  </div>
                  <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all ${
                        overLimit ? 'bg-rose-500' : 'bg-emerald-400'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              ) : null}

              <div className="mt-2.5 border-t border-white/8 pt-2.5">
                <div
                  className={`whitespace-pre-wrap text-xs leading-relaxed text-[#DCE5F0] ${
                    isLyrics && !isLyricsExpanded ? 'line-clamp-4' : ''
                  }`}
                >
                  {card.content || '(내용 없음)'}
                </div>

                {isLyrics && filter !== 'lyrics' && lineCount > 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedLyrics((prev) => ({
                        ...prev,
                        [card.id]: !prev[card.id],
                      }))
                    }
                    className="mt-1.5 text-[11px] font-semibold text-[#4ADE80] hover:text-[#4ADE80] cursor-pointer"
                  >
                    {isLyricsExpanded ? '접기 ▲' : '전체 가사 보기 ▼'}
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
