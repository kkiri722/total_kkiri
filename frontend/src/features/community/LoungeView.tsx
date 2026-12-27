import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Headphones,
  LogIn,
  Play,
  RotateCcw,
  Square,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../shared/auth/AuthContext';
import { useHubEconomy } from '../../shared/economy/HubEconomyContext';
import { useGlobalPlayer } from '../../shared/player/GlobalPlayerContext';
import { resolveApiUrl } from '../release/api/client';
import {
  buildChartQuizRound,
  CHART_QUIZ_DAILY_TARGET,
  filterPlayableChartTracks,
  getEffectiveQuizStreak,
  getKstDateKey,
  incrementChartDailyProgress,
  loadChartDailyProgress,
  loadChartQuizBest,
  loadQuizStreak,
  saveChartDailyProgress,
  saveChartQuizBest,
  saveQuizStreak,
  updateQuizStreak,
  type ChartDailyProgress,
  type ChartQuizRound,
  type LiveChartQuizTrack,
  type LiveChartsQuizData,
  type QuizStreakState,
} from './loungeQuizUtils';

interface DailyQuizQuestion {
  id: string;
  category: string;
  prompt: string;
  options: string[];
}

interface DailyQuizGradedItem {
  question_id: string;
  is_correct: boolean;
  correct_index?: number;
  explanation: string;
}

interface DailyQuizResult {
  correct_count: number;
  total: number;
  passed: boolean;
  results: DailyQuizGradedItem[];
}

type ChartRegion = 'kr' | 'global';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

export function LoungeView() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const userId = user?.id ?? null;
  const { economy, completeMission } = useHubEconomy();
  const { pause: pauseGlobalPlayer, playTrack: playGlobalTrack } = useGlobalPlayer();

  // ---------------- Left: Daily 3-Minute Quiz (Stepper A) ----------------
  const [quizQuestions, setQuizQuestions] = useState<DailyQuizQuestion[]>([]);
  const [quizLoading, setQuizLoading] = useState(true);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [activeStep, setActiveStep] = useState(0);
  const [quizResult, setQuizResult] = useState<DailyQuizResult | null>(null);
  const [quizSubmitting, setQuizSubmitting] = useState(false);
  const [streakState, setStreakState] = useState<QuizStreakState>(() => loadQuizStreak());
  const autoAdvanceTimerRef = useRef<number | null>(null);

  const dailyQuizMissionDone = useMemo(
    () => Boolean(economy?.missions?.some((m) => m.key === 'daily_quiz' && m.completed)),
    [economy?.missions],
  );

  const clearAutoAdvance = useCallback(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!userId) {
      setQuizLoading(false);
      return;
    }
    let active = true;
    setQuizLoading(true);
    void fetch(resolveApiUrl('/api/hub/daily-quiz'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { questions?: DailyQuizQuestion[] } | null) => {
        if (!active) return;
        if (Array.isArray(d?.questions)) {
          setQuizQuestions(d.questions);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setQuizLoading(false);
      });
    return () => {
      active = false;
      clearAutoAdvance();
    };
  }, [clearAutoAdvance, userId]);

  const answeredCount = quizQuestions.filter((q) => quizAnswers[q.id] !== undefined).length;
  const allAnswered = quizQuestions.length > 0 && answeredCount === quizQuestions.length;
  const currentQuestion = quizQuestions[activeStep] ?? quizQuestions[0] ?? null;

  const handleSelectDailyOption = (qId: string, optIdx: number) => {
    clearAutoAdvance();
    const nextAnswers = { ...quizAnswers, [qId]: optIdx };
    setQuizAnswers(nextAnswers);

    if (quizQuestions.length > 1) {
      const nextUnanswered = quizQuestions.findIndex(
        (item, idx) => idx > activeStep && nextAnswers[item.id] === undefined,
      );
      if (nextUnanswered >= 0) {
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          setActiveStep(nextUnanswered);
          autoAdvanceTimerRef.current = null;
        }, 220);
      } else if (activeStep < quizQuestions.length - 1 && nextAnswers[quizQuestions[activeStep + 1].id] === undefined) {
        autoAdvanceTimerRef.current = window.setTimeout(() => {
          setActiveStep((prev) => Math.min(quizQuestions.length - 1, prev + 1));
          autoAdvanceTimerRef.current = null;
        }, 220);
      }
    }
  };

  const handleSubmitDailyQuiz = async () => {
    if (quizSubmitting || quizQuestions.length === 0) return;
    if (!allAnswered) {
      const firstMissing = quizQuestions.findIndex((q) => quizAnswers[q.id] === undefined);
      if (firstMissing >= 0) setActiveStep(firstMissing);
      toast.warning(`${quizQuestions.length}문항을 모두 선택해 주세요.`);
      return;
    }

    clearAutoAdvance();
    setQuizSubmitting(true);
    try {
      const res = await fetch(resolveApiUrl('/api/hub/daily-quiz/submit'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answers: quizQuestions.map((q) => ({
            question_id: q.id,
            selected_index: quizAnswers[q.id] ?? 0,
          })),
        }),
      });
      if (!res.ok) throw new Error('채점에 실패했습니다.');
      const data = (await res.json()) as DailyQuizResult;
      setQuizResult(data);

      if (data.passed) {
        const nextStreak = updateQuizStreak(streakState, getKstDateKey());
        setStreakState(nextStreak);
        saveQuizStreak(nextStreak);
        if (!dailyQuizMissionDone) {
          void completeMission('daily_quiz');
        }
      } else {
        toast.info(`${data.correct_count}/${data.total} 정답 (2문항+ 통과 또는 차트 퀴즈 3곡 정답 시 미션 완료)`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '퀴즈 채점 중 오류가 발생했습니다.');
    } finally {
      setQuizSubmitting(false);
    }
  };

  const handleRetryDailyQuiz = () => {
    clearAutoAdvance();
    setQuizResult(null);
    setQuizAnswers({});
    setActiveStep(0);
  };

  // ---------------- Right: Live Chart 6s Highlight Quiz ----------------
  const [chartData, setChartData] = useState<LiveChartsQuizData | null>(null);
  const [chartLoading, setChartLoading] = useState(true);
  const [region, setRegion] = useState<ChartRegion>('kr');
  const [round, setRound] = useState<ChartQuizRound | null>(null);
  const [pickedTrackId, setPickedTrackId] = useState<string | null>(null);
  const [chartStreak, setChartStreak] = useState(0);
  const [chartBest, setChartBest] = useState<number>(() => loadChartQuizBest());
  const [chartDaily, setChartDaily] = useState<ChartDailyProgress>(() => loadChartDailyProgress());

  const [isSnippetPlaying, setIsSnippetPlaying] = useState(false);
  const [snippetLimitSec, setSnippetLimitSec] = useState<number>(6);
  const [snippetElapsedSec, setSnippetElapsedSec] = useState<number>(0);

  const privateAudioRef = useRef<HTMLAudioElement | null>(null);
  const snippetTimerRef = useRef<number | null>(null);
  const snippetStartRef = useRef<number>(10);
  const playbackTokenRef = useRef<number>(0);
  const loadedSrcRef = useRef<string | null>(null);
  const metadataListenerRef = useRef<(() => void) | null>(null);
  const errorListenerRef = useRef<(() => void) | null>(null);
  const chartMissionClaimedRef = useRef<boolean>(false);
  const recentIdsRef = useRef<Record<ChartRegion, string[]>>({ kr: [], global: [] });

  const stopPrivateSnippet = useCallback(() => {
    playbackTokenRef.current += 1;
    if (snippetTimerRef.current !== null) {
      window.clearInterval(snippetTimerRef.current);
      snippetTimerRef.current = null;
    }
    const el = privateAudioRef.current;
    if (el && metadataListenerRef.current) {
      el.removeEventListener('loadedmetadata', metadataListenerRef.current);
      metadataListenerRef.current = null;
    }
    if (el && errorListenerRef.current) {
      el.removeEventListener('error', errorListenerRef.current);
      errorListenerRef.current = null;
    }
    if (el) {
      el.pause();
      try {
        el.currentTime = snippetStartRef.current;
      } catch {
        // Ignore seek error before metadata
      }
    }
    setIsSnippetPlaying(false);
    setSnippetElapsedSec(0);
  }, []);

  const krTracks = useMemo(() => filterPlayableChartTracks(chartData?.kr), [chartData?.kr]);
  const globalTracks = useMemo(() => filterPlayableChartTracks(chartData?.global), [chartData?.global]);
  const activePool = region === 'kr' ? krTracks : globalTracks;

  const startNextChartRound = useCallback(
    (targetRegion: ChartRegion, poolOverride?: LiveChartQuizTrack[]) => {
      stopPrivateSnippet();
      const pool = poolOverride ?? (targetRegion === 'kr' ? krTracks : globalTracks);
      const recent = recentIdsRef.current[targetRegion];
      const next = buildChartQuizRound(pool, recent);
      if (!next) {
        setRound(null);
        setPickedTrackId(null);
        return;
      }
      const nextRecent =
        recent.length >= pool.length - 1 ? [next.target.id] : [...recent, next.target.id];
      recentIdsRef.current[targetRegion] = nextRecent;
      setRound(next);
      setPickedTrackId(null);
      snippetStartRef.current = 10;
      setSnippetLimitSec(6);
      setSnippetElapsedSec(0);
    },
    [globalTracks, krTracks, stopPrivateSnippet],
  );

  useEffect(() => {
    if (!userId) {
      stopPrivateSnippet();
      setChartLoading(false);
      return;
    }
    let active = true;
    setChartLoading(true);
    void fetch('/data/live-charts.json')
      .then((r) => (r.ok ? (r.json() as Promise<LiveChartsQuizData>) : null))
      .then((data) => {
        if (!active || !data) return;
        setChartData(data);
        const initialKr = filterPlayableChartTracks(data.kr);
        const initialGlobal = filterPlayableChartTracks(data.global);
        if (initialKr.length >= 4) {
          setRegion('kr');
          const first = buildChartQuizRound(initialKr, []);
          if (first) {
            recentIdsRef.current.kr = [first.target.id];
            setRound(first);
          }
        } else if (initialGlobal.length >= 4) {
          setRegion('global');
          const first = buildChartQuizRound(initialGlobal, []);
          if (first) {
            recentIdsRef.current.global = [first.target.id];
            setRound(first);
          }
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setChartLoading(false);
      });

    return () => {
      active = false;
      playbackTokenRef.current += 1;
      if (snippetTimerRef.current !== null) {
        window.clearInterval(snippetTimerRef.current);
        snippetTimerRef.current = null;
      }
      const el = privateAudioRef.current;
      if (el && metadataListenerRef.current) {
        el.removeEventListener('loadedmetadata', metadataListenerRef.current);
        metadataListenerRef.current = null;
      }
      if (el && errorListenerRef.current) {
        el.removeEventListener('error', errorListenerRef.current);
        errorListenerRef.current = null;
      }
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      loadedSrcRef.current = null;
    };
  }, [stopPrivateSnippet, userId]);

  const handleSwitchRegion = (nextRegion: ChartRegion) => {
    if (nextRegion === region) return;
    setRegion(nextRegion);
    startNextChartRound(nextRegion, nextRegion === 'kr' ? krTracks : globalTracks);
  };

  const handlePlaySnippet = (limitSec: number) => {
    if (!round?.target.preview_url) return;
    if (isSnippetPlaying && snippetLimitSec === limitSec) {
      stopPrivateSnippet();
      return;
    }

    stopPrivateSnippet();
    const token = ++playbackTokenRef.current;
    pauseGlobalPlayer();

    let el = privateAudioRef.current;
    if (!el) {
      el = new Audio();
      el.preload = 'auto';
      privateAudioRef.current = el;
    }

    const src = round.target.preview_url;
    const isNewSrc = loadedSrcRef.current !== src;
    if (isNewSrc) {
      loadedSrcRef.current = src;
      el.src = src;
      el.load();
    }

    el.volume = 0.85;
    setSnippetLimitSec(limitSec);
    setSnippetElapsedSec(0);
    setIsSnippetPlaying(true);

    const handleLoadFailure = () => {
      if (playbackTokenRef.current !== token) return;
      stopPrivateSnippet();
      loadedSrcRef.current = null;
      toast.info('오디오를 불러오지 못해 다음 곡으로 넘깁니다.');
      startNextChartRound(region);
    };

    const beginAtHighlight = () => {
      if (playbackTokenRef.current !== token) return;
      const audio = privateAudioRef.current;
      if (!audio) return;
      const dur = audio.duration;
      const startOffset =
        Number.isFinite(dur) && dur > 0
          ? dur >= 22
            ? 10
            : Math.max(0, Math.min(dur - limitSec - 0.5, dur * 0.35))
          : 10;
      snippetStartRef.current = startOffset;
      try {
        audio.currentTime = startOffset;
      } catch {
        // Ignore seek errors
      }

      void audio
        .play()
        .then(() => {
          if (playbackTokenRef.current !== token) return;
          if (snippetTimerRef.current !== null) {
            window.clearInterval(snippetTimerRef.current);
          }
          snippetTimerRef.current = window.setInterval(() => {
            if (playbackTokenRef.current !== token) return;
            const curAudio = privateAudioRef.current;
            if (!curAudio) return;
            const elapsed = Math.max(0, (curAudio.currentTime || 0) - snippetStartRef.current);
            if (elapsed >= limitSec || curAudio.ended) {
              stopPrivateSnippet();
            } else {
              setSnippetElapsedSec(Math.min(limitSec, elapsed));
            }
          }, 50);
        })
        .catch(() => {
          if (playbackTokenRef.current !== token) return;
          handleLoadFailure();
        });
    };

    if (el.readyState >= 1 && !isNewSrc) {
      beginAtHighlight();
    } else {
      const cleanupListeners = () => {
        if (metadataListenerRef.current) {
          el?.removeEventListener('loadedmetadata', metadataListenerRef.current);
          metadataListenerRef.current = null;
        }
        if (errorListenerRef.current) {
          el?.removeEventListener('error', errorListenerRef.current);
          errorListenerRef.current = null;
        }
      };
      const onLoaded = () => {
        cleanupListeners();
        beginAtHighlight();
      };
      const onError = () => {
        cleanupListeners();
        handleLoadFailure();
      };
      metadataListenerRef.current = onLoaded;
      errorListenerRef.current = onError;
      el.addEventListener('loadedmetadata', onLoaded);
      el.addEventListener('error', onError);
    }
  };

  const handlePickChartOption = (track: LiveChartQuizTrack) => {
    if (!round || pickedTrackId) return;
    stopPrivateSnippet();
    setPickedTrackId(track.id);
    if (track.id === round.target.id) {
      const nextStreak = chartStreak + 1;
      setChartStreak(nextStreak);
      if (nextStreak > chartBest) {
        setChartBest(nextStreak);
        saveChartQuizBest(nextStreak);
      }

      const nextDaily = incrementChartDailyProgress(chartDaily, getKstDateKey());
      setChartDaily(nextDaily);
      saveChartDailyProgress(nextDaily);

      if (nextDaily.correctCount >= CHART_QUIZ_DAILY_TARGET) {
        const nextDailyStreak = updateQuizStreak(streakState, getKstDateKey());
        setStreakState(nextDailyStreak);
        saveQuizStreak(nextDailyStreak);
        if (!dailyQuizMissionDone && !chartMissionClaimedRef.current) {
          chartMissionClaimedRef.current = true;
          void Promise.resolve(completeMission('daily_quiz')).catch(() => {
            chartMissionClaimedRef.current = false;
          });
        }
      }
    } else {
      setChartStreak(0);
    }
  };

  const handlePlayFullPreviewInGlobal = () => {
    if (!round?.target) return;
    stopPrivateSnippet();
    playGlobalTrack({
      id: `chart-${round.target.id}`,
      title: round.target.title,
      artist: round.target.artist,
      artwork: round.target.artwork,
      src: round.target.preview_url,
      source: 'chart',
    });
  };

  const snippetProgressPct =
    snippetLimitSec > 0 ? Math.min(100, (snippetElapsedSec / snippetLimitSec) * 100) : 0;

  // Reaction asset for Daily Quiz graded summary
  const dailyReaction = useMemo(() => {
    if (!quizResult) return null;
    if (quizResult.correct_count === quizResult.total && quizResult.total > 0) {
      return {
        img: '/assets/studio/kkiri/kkiri-crown.webp',
        title: `완벽해요! ${quizResult.correct_count}/${quizResult.total} 만점 마스터`,
        toneClass: 'border-[#1ed760]/40 bg-[#1ed760]/10 text-[#86efac]',
      };
    }
    if (quizResult.passed) {
      return {
        img: '/assets/studio/kkiri/kkiri-engineer.webp',
        title: `통과! ${quizResult.correct_count}/${quizResult.total} 정답 · 미션 달성`,
        toneClass: 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#86efac]',
      };
    }
    return {
      img: '/assets/kkiri-think.webp',
      title: `아쉬워요! ${quizResult.correct_count}/${quizResult.total} 정답 (2문항+ 통과 시 미션 완료)`,
      toneClass: 'border-amber-400/35 bg-amber-500/10 text-amber-200',
    };
  }, [quizResult]);

  const activeStreak = getEffectiveQuizStreak(streakState, getKstDateKey());

  if (!userId) {
    return (
      <div className="relative flex min-h-[440px] items-center justify-center overflow-hidden rounded-2xl border border-white/[0.08] bg-[#101214] p-6">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_20%,rgba(30,215,96,0.14),transparent_60%)]"
        />
        <div className="relative z-10 flex w-full max-w-md flex-col items-center rounded-2xl border border-white/[0.12] bg-[#111317]/90 px-6 py-7 text-center shadow-2xl backdrop-blur-md">
          <img
            src="/assets/kkiri-chart-live.webp"
            alt="KKIRI 퀴즈"
            className="h-20 w-20 object-contain drop-shadow-[0_10px_24px_rgba(30,215,96,0.28)]"
          />
          <span className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2.5 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
            오늘의 퀴즈 · 매일 조개 +1
          </span>
          <h3 className="mt-3 text-[19px] font-extrabold leading-snug tracking-tight text-white">
            로그인하고 오늘의 퀴즈에 도전해보세요!
          </h3>
          <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-300">
            무료 로그인하면 매일 열리는 3분 퀴즈와 실시간 차트 6초 퀴즈에 참여하고,
            둘 중 1개만 달성해도 오늘의 미션 조개(+1)를 바로 받을 수 있어요.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 text-[11px] font-semibold text-zinc-200">
            <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1">
              오늘의 3분 퀴즈
            </span>
            <span className="rounded-lg border border-white/10 bg-white/[0.05] px-2.5 py-1">
              실시간 차트 6초 퀴즈
            </span>
            <span className="rounded-lg border border-[#1ed760]/35 bg-[#1ed760]/10 px-2.5 py-1 text-[#4ade80]">
              달성 시 조개 +1
            </span>
          </div>
          <button
            type="button"
            onClick={openAuthModal}
            className="mt-5 inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1ed760] px-5 py-2.5 text-[13px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.28)] transition hover:brightness-105"
          >
            <LogIn className="h-4 w-4" strokeWidth={2.2} />
            <span>무료 로그인하고 퀴즈 시작하기</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Compact Mission Status Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
        <p className="text-[12px] text-zinc-400">
          3분 퀴즈 2문항+ 정답 또는 실시간 차트 6초 퀴즈 3곡+ 정답 시 오늘의 미션 완료
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
              dailyQuizMissionDone
                ? 'border-[#1ed760]/45 bg-[#1ed760]/15 text-[#4ade80]'
                : 'border-[#1ed760]/30 bg-[#1ed760]/10 text-[#4ade80]'
            }`}
          >
            {dailyQuizMissionDone ? '오늘 미션 완료 · 조개 +1 수령' : '둘 중 1개 달성 시 조개 +1'}
          </span>
          {activeStreak > 0 && (
            <span className="rounded-full border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
              {activeStreak}일 연속
            </span>
          )}
        </div>
      </div>

      {/* Balanced 2-Column Layout */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch lg:gap-4">
        {/* ================= LEFT: 오늘의 3분 퀴즈 (Step Card) ================= */}
        <section className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-4">
          <div className="space-y-3">
            {/* Card Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-[14.5px] font-semibold text-zinc-100">오늘의 3분 퀴즈</h3>
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                    dailyQuizMissionDone
                      ? 'border-[#1ed760]/40 bg-[#1ed760]/15 text-[#4ade80]'
                      : 'border-[#1ed760]/30 bg-[#1ed760]/10 text-[#4ade80]'
                  }`}
                >
                  {dailyQuizMissionDone ? '참여 완료' : '2문항+ 정답 시 조개 +1'}
                </span>
              </div>
              <span className="text-[11px] text-zinc-500">매일 00:00 리셋</span>
            </div>

            {quizLoading ? (
              <div className="rounded-lg border border-dashed border-white/[0.08] bg-[#111114] px-4 py-12 text-center text-[12.5px] text-zinc-400">
                오늘의 3분 퀴즈를 불러오는 중입니다...
              </div>
            ) : quizQuestions.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/[0.08] bg-[#111114] px-4 py-12 text-center text-[12.5px] text-zinc-400">
                퀴즈를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.
              </div>
            ) : !quizResult && currentQuestion ? (
              <>
                {/* Step pills + mascot */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {quizQuestions.map((q, idx) => {
                      const isActive = idx === activeStep;
                      const isAnswered = quizAnswers[q.id] !== undefined;
                      return (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => {
                            clearAutoAdvance();
                            setActiveStep(idx);
                          }}
                          className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                            isActive
                              ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]'
                              : isAnswered
                                ? 'border-white/[0.16] bg-white/[0.06] text-zinc-200'
                                : 'border-white/[0.08] bg-[#111114] text-zinc-400 hover:border-white/[0.18]'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isActive
                                ? 'bg-[#1ed760]'
                                : isAnswered
                                  ? 'bg-[#4ade80]/80'
                                  : 'bg-zinc-600'
                            }`}
                          />
                          <span>Q{idx + 1}</span>
                        </button>
                      );
                    })}
                  </div>
                  <div className="flex items-center gap-2">
                    <img
                      src="/assets/kkiri-think.webp"
                      alt="퀴즈 고민 중인 끼리"
                      className="h-9 w-9 shrink-0 object-contain drop-shadow-[0_4px_10px_rgba(30,215,96,0.16)]"
                    />
                  </div>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full bg-[#1ed760] transition-all duration-300"
                    style={{
                      width: `${Math.round(((answeredCount || 0) / quizQuestions.length) * 100)}%`,
                    }}
                  />
                </div>

                {/* Active question card */}
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-4">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="rounded bg-[#1ed760]/12 px-2 py-0.5 font-semibold text-[#4ade80]">
                      {currentQuestion.category}
                    </span>
                    <span className="font-mono-code text-zinc-400">
                      Q{activeStep + 1} / {quizQuestions.length}
                    </span>
                  </div>

                  <p className="mt-3 text-[14.5px] font-semibold leading-snug text-zinc-100">
                    {currentQuestion.prompt}
                  </p>

                  <div className="mt-3.5 space-y-2">
                    {currentQuestion.options.map((opt, optIdx) => {
                      const picked = quizAnswers[currentQuestion.id] === optIdx;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => handleSelectDailyOption(currentQuestion.id, optIdx)}
                          className={`flex w-full cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-left text-[12.5px] transition ${
                            picked
                              ? 'border-[#1ed760]/65 bg-[#1ed760]/14 font-semibold text-[#86efac]'
                              : 'border-white/[0.09] bg-[#16171c] text-zinc-200 hover:border-white/[0.24] hover:bg-[#1c1e24]'
                          }`}
                        >
                          <span
                            className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${
                              picked
                                ? 'bg-[#1ed760] text-[#09090b]'
                                : 'bg-white/[0.06] text-zinc-400'
                            }`}
                          >
                            {OPTION_LETTERS[optIdx] ?? optIdx + 1}
                          </span>
                          <span className="min-w-0 flex-1">{opt}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : quizResult && dailyReaction ? (
              <div className="space-y-3">
                {/* Reaction Banner */}
                <div
                  className={`flex items-center gap-3 rounded-xl border p-3 ${dailyReaction.toneClass}`}
                >
                  <img
                    src={dailyReaction.img}
                    alt="끼리 리액션"
                    className="h-14 w-14 shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(0,0,0,0.35)]"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-bold leading-snug">{dailyReaction.title}</p>
                    <p className="mt-0.5 text-[11.5px] opacity-85">
                      {quizResult.passed
                        ? '오늘의 퀴즈 미션이 완료 처리되었어요.'
                        : '정답 해설을 확인하고 바로 다시 도전해 보세요!'}
                    </p>
                  </div>
                </div>

                {/* Compact Review List */}
                <div className="space-y-2">
                  {quizQuestions.map((q, idx) => {
                    const graded = quizResult.results.find((r) => r.question_id === q.id);
                    const isCorrect = Boolean(graded?.is_correct);
                    const correctOpt =
                      typeof graded?.correct_index === 'number'
                        ? q.options[graded.correct_index]
                        : null;
                    return (
                      <div
                        key={q.id}
                        className={`rounded-lg border p-2.5 text-[12px] ${
                          isCorrect
                            ? 'border-[#1ed760]/25 bg-[#1ed760]/[0.06]'
                            : 'border-rose-500/25 bg-rose-500/[0.06]'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          {isCorrect ? (
                            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4ade80]" />
                          ) : (
                            <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                          )}
                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="font-semibold leading-snug text-zinc-100">
                              <span className="font-mono-code mr-1.5 text-[11px] text-zinc-400">
                                Q{idx + 1}
                              </span>
                              {q.prompt}
                            </p>
                            {!isCorrect && correctOpt && (
                              <p className="text-[11.5px] font-medium text-[#86efac]">
                                정답: {correctOpt}
                              </p>
                            )}
                            {graded?.explanation && (
                              <p className="text-[11.5px] leading-snug text-zinc-300">
                                {graded.explanation}
                              </p>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          {/* Left Card Footer Actions */}
          {quizQuestions.length > 0 && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
              {!quizResult ? (
                <>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={activeStep === 0}
                      onClick={() => {
                        clearAutoAdvance();
                        setActiveStep((prev) => Math.max(0, prev - 1));
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] bg-[#111114] px-2.5 py-1.5 text-[12px] font-medium text-zinc-300 transition hover:border-white/[0.22] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>이전</span>
                    </button>
                    <button
                      type="button"
                      disabled={activeStep >= quizQuestions.length - 1}
                      onClick={() => {
                        clearAutoAdvance();
                        setActiveStep((prev) => Math.min(quizQuestions.length - 1, prev + 1));
                      }}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] bg-[#111114] px-2.5 py-1.5 text-[12px] font-medium text-zinc-300 transition hover:border-white/[0.22] disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <span>다음</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={quizSubmitting || !allAnswered}
                    onClick={() => void handleSubmitDailyQuiz()}
                    className="cursor-pointer rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-bold text-[#09090b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {quizSubmitting
                      ? '채점 중...'
                      : `퀴즈 채점하기 (${answeredCount}/${quizQuestions.length})`}
                  </button>
                </>
              ) : !quizResult.passed ? (
                <button
                  type="button"
                  onClick={handleRetryDailyQuiz}
                  className="inline-flex w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-bold text-[#09090b] transition hover:brightness-105"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>다시 도전하기</span>
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={handleRetryDailyQuiz}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.03] px-3 py-1.5 text-[11.5px] font-medium text-zinc-300 transition hover:border-white/[0.2] hover:text-white"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>다시 풀기</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/studio')}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-1.5 text-[12px] font-bold text-[#09090b] transition hover:brightness-105"
                  >
                    <span>스튜디오에서 1곡 분석</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </>
              )}
            </div>
          )}
        </section>

        {/* ================= RIGHT: 실시간 차트 6초 하이라이트 퀴즈 ================= */}
        <section className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-4">
          <div className="space-y-3">
            {/* Card Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <Headphones className="h-4 w-4 text-[#4ade80]" strokeWidth={2} />
                <h3 className="text-[14.5px] font-semibold text-zinc-100">
                  실시간 차트 6초 퀴즈
                </h3>
                <span
                  className={`rounded border px-1.5 py-0.5 text-[10.5px] font-semibold ${
                    dailyQuizMissionDone || chartDaily.correctCount >= CHART_QUIZ_DAILY_TARGET
                      ? 'border-[#1ed760]/40 bg-[#1ed760]/15 text-[#4ade80]'
                      : 'border-[#1ed760]/30 bg-[#1ed760]/10 text-[#4ade80]'
                  }`}
                >
                  {dailyQuizMissionDone || chartDaily.correctCount >= CHART_QUIZ_DAILY_TARGET
                    ? '참여 완료'
                    : '3곡 정답 시 조개 +1'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-white/[0.08] bg-[#111114] p-0.5 text-[10.5px] font-semibold">
                  <button
                    type="button"
                    onClick={() => handleSwitchRegion('kr')}
                    className={`cursor-pointer rounded-md px-2 py-0.5 transition ${
                      region === 'kr'
                        ? 'bg-[#1ed760] text-[#09090b]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    KR TOP 30
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSwitchRegion('global')}
                    className={`cursor-pointer rounded-md px-2 py-0.5 transition ${
                      region === 'global'
                        ? 'bg-[#1ed760] text-[#09090b]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    GLOBAL
                  </button>
                </div>
                <span className="font-mono-code rounded border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[10.5px] text-zinc-300">
                  연속 {chartStreak}
                  <span className="ml-1 text-zinc-500">· 최고 {chartBest}</span>
                </span>
              </div>
            </div>

            {chartLoading ? (
              <div className="rounded-lg border border-dashed border-white/[0.08] bg-[#111114] px-4 py-12 text-center text-[12.5px] text-zinc-400">
                실시간 차트 음원을 불러오는 중입니다...
              </div>
            ) : !round || activePool.length < 4 ? (
              <div className="rounded-lg border border-dashed border-white/[0.08] bg-[#111114] px-4 py-12 text-center text-[12.5px] text-zinc-400">
                재생 가능한 차트 곡이 부족합니다. 잠시 후 다시 확인해 주세요.
              </div>
            ) : (
              <>
                {/* Matching 3-step progress row */}
                <div className="flex min-h-[36px] items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {Array.from({ length: CHART_QUIZ_DAILY_TARGET }, (_, idx) => {
                      const step = idx + 1;
                      const isDone = step <= chartDaily.correctCount;
                      const isCurrent =
                        chartDaily.correctCount < CHART_QUIZ_DAILY_TARGET &&
                        step === Math.min(CHART_QUIZ_DAILY_TARGET, chartDaily.correctCount + 1);
                      return (
                        <span
                          key={step}
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                            isDone
                              ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]'
                              : isCurrent
                                ? 'border-white/[0.22] bg-white/[0.06] text-zinc-100'
                                : 'border-white/[0.08] bg-[#111114] text-zinc-500'
                          }`}
                        >
                          <span
                            className={`h-1.5 w-1.5 rounded-full ${
                              isDone
                                ? 'bg-[#1ed760]'
                                : isCurrent
                                  ? 'animate-pulse bg-[#4ade80]'
                                  : 'bg-zinc-600'
                            }`}
                          />
                          <span>Q{step}</span>
                        </span>
                      );
                    })}
                  </div>
                  <span className="font-mono-code text-[11px] text-zinc-400">
                    {chartDaily.correctCount >= CHART_QUIZ_DAILY_TARGET
                      ? `${CHART_QUIZ_DAILY_TARGET} / ${CHART_QUIZ_DAILY_TARGET} 달성 · 자유 플레이`
                      : `${Math.min(chartDaily.correctCount, CHART_QUIZ_DAILY_TARGET)} / ${CHART_QUIZ_DAILY_TARGET} 정답`}
                  </span>
                </div>

                {/* Progress bar */}
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                  <div
                    className="h-full rounded-full bg-[#1ed760] transition-all duration-300"
                    style={{
                      width: `${Math.min(
                        100,
                        Math.round((chartDaily.correctCount / CHART_QUIZ_DAILY_TARGET) * 100),
                      )}%`,
                    }}
                  />
                </div>

                {/* Center Stage: Blind vs Revealed */}
                <div className="rounded-xl border border-white/[0.08] bg-[#111114] p-3.5">
                  {!pickedTrackId ? (
                    <div className="flex flex-col gap-3">
                      <div className="flex items-center gap-3">
                        <div
                          className={`relative flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border bg-[#0d1110] p-1 ${
                            isSnippetPlaying
                              ? 'border-[#1ed760]/70 shadow-[0_0_20px_rgba(30,215,96,0.28)]'
                              : 'border-white/[0.1]'
                          }`}
                        >
                          <img
                            src="/assets/kkiri-chart-live.webp"
                            alt="실시간 차트 퀴즈 끼리"
                            className={`h-full w-full object-contain ${
                              isSnippetPlaying ? 'animate-pulse' : ''
                            }`}
                          />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-[13.5px] font-semibold leading-snug text-zinc-100">
                            하이라이트 6초를 듣고 어떤 차트곡인지 맞혀보세요!
                          </p>
                          <p className="text-[11px] text-zinc-400">
                            Apple Music 실시간 차트 · {chartData?.updated_label || '매일 자동 갱신'}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handlePlaySnippet(6)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-bold text-[#09090b] transition hover:brightness-105"
                        >
                          {isSnippetPlaying && snippetLimitSec === 6 ? (
                            <>
                              <Square className="h-3.5 w-3.5 fill-current" />
                              <span>정지</span>
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5 fill-current" />
                              <span>6초 듣기</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handlePlaySnippet(12)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-2 text-[12px] font-semibold text-zinc-200 transition hover:border-white/[0.24] hover:text-white"
                        >
                          {isSnippetPlaying && snippetLimitSec === 12 ? (
                            <>
                              <Square className="h-3 w-3 fill-current" />
                              <span>정지</span>
                            </>
                          ) : (
                            <span>+12초 힌트</span>
                          )}
                        </button>
                        <span className="font-mono-code ml-auto text-[11px] text-zinc-400">
                          {snippetElapsedSec.toFixed(1)}s / {snippetLimitSec.toFixed(1)}s
                        </span>
                      </div>

                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
                        <div
                          className="h-full rounded-full bg-[#1ed760] transition-[width] duration-75"
                          style={{ width: `${snippetProgressPct}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center gap-3">
                        {round.target.artwork ? (
                          <img
                            src={round.target.artwork}
                            alt={round.target.title}
                            className="h-16 w-16 shrink-0 rounded-lg border border-white/[0.12] object-cover"
                          />
                        ) : (
                          <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-lg border border-white/[0.12] bg-zinc-800 text-zinc-400">
                            <Headphones className="h-6 w-6" />
                          </div>
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-mono-code rounded bg-[#1ed760]/15 px-1.5 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                              #{round.target.rank}
                            </span>
                            {round.target.genre && (
                              <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10.5px] text-zinc-300">
                                {round.target.genre}
                              </span>
                            )}
                          </div>
                          <p className="mt-1 truncate text-[14px] font-bold text-zinc-50">
                            {round.target.title}
                          </p>
                          <p className="truncate text-[12px] text-zinc-400">
                            {round.target.artist}
                          </p>
                        </div>
                      </div>

                      <div
                        className={`rounded-lg border px-2.5 py-1.5 text-[12px] font-semibold ${
                          pickedTrackId === round.target.id
                            ? 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#86efac]'
                            : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                        }`}
                      >
                        {pickedTrackId === round.target.id
                          ? !dailyQuizMissionDone && chartDaily.correctCount < CHART_QUIZ_DAILY_TARGET
                            ? `정답! 오늘 ${chartDaily.correctCount}/${CHART_QUIZ_DAILY_TARGET}곡 달성 (3곡 달성 시 조개 +1)`
                            : `정답! 연속 ${chartStreak}정답 중`
                          : `아쉬워요! 정답은 #${round.target.rank} ${round.target.artist} - ${round.target.title}`}
                      </div>
                    </div>
                  )}
                </div>

                {/* 4 Options */}
                <div className="space-y-2">
                  {round.options.map((opt, idx) => {
                    const isPicked = pickedTrackId === opt.id;
                    const isCorrect = opt.id === round.target.id;
                    const revealed = Boolean(pickedTrackId);

                    let btnClass =
                      'border-white/[0.09] bg-[#16171c] text-zinc-200 hover:border-white/[0.24] hover:bg-[#1c1e24]';
                    let badgeClass = 'bg-white/[0.06] text-zinc-400';

                    if (revealed) {
                      if (isCorrect) {
                        btnClass = 'border-[#1ed760]/65 bg-[#1ed760]/14 text-[#86efac]';
                        badgeClass = 'bg-[#1ed760] text-[#09090b]';
                      } else if (isPicked) {
                        btnClass = 'border-rose-500/55 bg-rose-500/12 text-rose-200';
                        badgeClass = 'bg-rose-500 text-white';
                      } else {
                        btnClass = 'border-white/[0.05] bg-[#121317] text-zinc-500 opacity-65';
                      }
                    }

                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={revealed}
                        onClick={() => handlePickChartOption(opt)}
                        className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2 text-left transition ${
                          revealed ? 'cursor-default' : 'cursor-pointer'
                        } ${btnClass}`}
                      >
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${badgeClass}`}
                        >
                          {OPTION_LETTERS[idx] ?? idx + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[12.5px] font-semibold">{opt.title}</div>
                          <div className="truncate text-[11px] opacity-75">{opt.artist}</div>
                        </div>
                        {revealed && isCorrect && (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#4ade80]" />
                        )}
                        {revealed && isPicked && !isCorrect && (
                          <XCircle className="h-4 w-4 shrink-0 text-rose-400" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* Right Card Footer */}
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
            {pickedTrackId && round ? (
              <>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handlePlayFullPreviewInGlobal}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-white/[0.04] px-3 py-1.5 text-[11.5px] font-semibold text-zinc-200 transition hover:border-white/[0.24] hover:text-white"
                  >
                    <Play className="h-3 w-3 fill-current" />
                    <span>30초 미리듣기</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/studio')}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.08] bg-transparent px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-400 transition hover:text-zinc-100"
                  >
                    <span>내 곡 분석하기</span>
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => startNextChartRound(region)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-1.5 text-[12px] font-bold text-[#09090b] transition hover:brightness-105"
                >
                  <span>다음 문제</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </>
            ) : (
              <div className="flex w-full items-center justify-between text-[11px] text-zinc-500">
                <span>정답 공개 전엔 하단 플레이어가 숨겨져요</span>
                <button
                  type="button"
                  onClick={() => startNextChartRound(region)}
                  className="cursor-pointer font-medium text-zinc-400 transition hover:text-zinc-200"
                >
                  다른 곡으로 바꾸기
                </button>
              </div>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
