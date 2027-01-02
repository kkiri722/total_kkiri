import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  Flame,
  Keyboard,
  Lightbulb,
  LogIn,
  RotateCcw,
  Scissors,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../shared/auth/AuthContext';
import { getFreshAccessToken } from '../../shared/auth/supabaseClient';
import { useHubEconomy } from '../../shared/economy/HubEconomyContext';
import { resolveApiUrl } from '../release/api/client';
import {
  getEffectiveQuizStreak,
  getKstDateKey,
  loadQuizStreak,
  saveQuizStreak,
  updateQuizStreak,
  type QuizStreakState,
} from './loungeQuizUtils';
import { loadQuizSfxEnabled, playQuizSfx, saveQuizSfxEnabled } from './quizSfx';

interface DailyQuizQuestion {
  id: string;
  category: string;
  prompt: string;
  options: string[];
  hint?: string;
}

interface DailyQuizGradedItem {
  question_id: string;
  is_correct: boolean;
  correct_index?: number;
  explanation: string;
}

interface DailyQuizSubmitResponse {
  correct_count: number;
  total: number;
  passed: boolean;
  results: DailyQuizGradedItem[];
}

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function formatElapsed(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function LoungeView() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const userId = user?.id ?? null;
  const { economy, completeMission } = useHubEconomy();

  const [quizQuestions, setQuizQuestions] = useState<DailyQuizQuestion[]>([]);
  const [quizLoading, setQuizLoading] = useState(true);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [gradedMap, setGradedMap] = useState<Record<string, DailyQuizGradedItem>>({});
  const [gradingQuestionId, setGradingQuestionId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const [showSummary, setShowSummary] = useState(false);
  const [combo, setCombo] = useState(0);
  const [maxCombo, setMaxCombo] = useState(0);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [sfxEnabled, setSfxEnabled] = useState<boolean>(() => loadQuizSfxEnabled());
  const [reactionTick, setReactionTick] = useState(0);
  const [lastFeedback, setLastFeedback] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [eliminatedMap, setEliminatedMap] = useState<Record<string, number>>({});
  const [lifelineUsed, setLifelineUsed] = useState(false);
  const [lifelineLoading, setLifelineLoading] = useState(false);
  const [hintFeedbackMode, setHintFeedbackMode] = useState<'none' | 'hint' | 'lifeline'>('none');
  const [streakState, setStreakState] = useState<QuizStreakState>(() =>
    loadQuizStreak(getKstDateKey(), userId ?? undefined),
  );

  const gradingInFlightRef = useRef(false);
  const attemptSeqRef = useRef(0);
  const prevUserIdRef = useRef<string | null>(userId);

  useEffect(() => {
    if (prevUserIdRef.current === userId) return;
    prevUserIdRef.current = userId;
    attemptSeqRef.current += 1;
    gradingInFlightRef.current = false;
    setQuizQuestions([]);
    setQuizAnswers({});
    setGradedMap({});
    setGradingQuestionId(null);
    setActiveStep(0);
    setShowSummary(false);
    setCombo(0);
    setMaxCombo(0);
    setElapsedSec(0);
    setLastFeedback('idle');
    setRevealedHints({});
    setEliminatedMap({});
    setLifelineUsed(false);
    setLifelineLoading(false);
    setHintFeedbackMode('none');
    setStreakState(loadQuizStreak(getKstDateKey(), userId ?? undefined));
  }, [userId]);

  const dailyQuizMissionDone = useMemo(
    () => Boolean(economy?.missions?.some((m) => m.key === 'daily_quiz' && m.completed)),
    [economy?.missions],
  );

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
    };
  }, [userId]);

  const gradedCount = useMemo(
    () => quizQuestions.filter((q) => Boolean(gradedMap[q.id])).length,
    [quizQuestions, gradedMap],
  );

  const correctCount = useMemo(
    () => quizQuestions.filter((q) => Boolean(gradedMap[q.id]?.is_correct)).length,
    [quizQuestions, gradedMap],
  );

  const totalCount = quizQuestions.length;
  const passThreshold = Math.min(2, totalCount || 2);
  const allGraded = totalCount > 0 && gradedCount === totalCount;
  const passed = allGraded && correctCount >= passThreshold;
  const currentQuestion = quizQuestions[activeStep] ?? quizQuestions[0] ?? null;
  const currentGraded = currentQuestion ? gradedMap[currentQuestion.id] ?? null : null;

  // Non-punitive stopwatch ticking only while actively solving
  useEffect(() => {
    if (!userId || quizLoading || totalCount === 0 || allGraded || showSummary) return;
    const timer = window.setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [userId, quizLoading, totalCount, allGraded, showSummary]);

  const toggleSfx = useCallback(() => {
    setSfxEnabled((prev) => {
      const next = !prev;
      saveQuizSfxEnabled(next);
      if (next) playQuizSfx('correct', true);
      return next;
    });
  }, []);

  const handleSelectOption = useCallback(
    async (question: DailyQuizQuestion, optIdx: number) => {
      if (gradingInFlightRef.current || gradedMap[question.id]) return;
      if (eliminatedMap[question.id] === optIdx) return;
      if (optIdx < 0 || optIdx >= question.options.length) return;

      gradingInFlightRef.current = true;
      const seqAtStart = attemptSeqRef.current;
      setGradingQuestionId(question.id);
      setHintFeedbackMode('none');
      setQuizAnswers((prev) => ({ ...prev, [question.id]: optIdx }));

      try {
        const token = userId ? await getFreshAccessToken() : '';
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }
        const res = await fetch(resolveApiUrl('/api/hub/daily-quiz/submit'), {
          method: 'POST',
          headers,
          body: JSON.stringify({
            answers: [{ question_id: question.id, selected_index: optIdx }],
          }),
        });
        if (attemptSeqRef.current !== seqAtStart) return;
        if (!res.ok) throw new Error('채점에 실패했습니다.');
        const data = (await res.json()) as DailyQuizSubmitResponse;
        if (attemptSeqRef.current !== seqAtStart) return;
        const graded = data.results?.[0];
        if (!graded) throw new Error('채점 결과를 확인하지 못했습니다.');

        const nextGradedMap = { ...gradedMap, [question.id]: graded };
        setGradedMap(nextGradedMap);

        const nextCombo = graded.is_correct ? combo + 1 : 0;
        const nextMaxCombo = Math.max(maxCombo, nextCombo);
        setCombo(nextCombo);
        setMaxCombo(nextMaxCombo);
        setLastFeedback(graded.is_correct ? 'correct' : 'wrong');
        setReactionTick((prev) => prev + 1);

        const nextGradedCount = quizQuestions.filter((q) => Boolean(nextGradedMap[q.id])).length;
        const nextCorrectCount = quizQuestions.filter((q) => Boolean(nextGradedMap[q.id]?.is_correct)).length;
        const completedAll = quizQuestions.length > 0 && nextGradedCount === quizQuestions.length;
        const nextPassed = completedAll && nextCorrectCount >= Math.min(2, quizQuestions.length);

        if (completedAll && nextPassed) {
          playQuizSfx(nextCorrectCount === quizQuestions.length ? 'perfect' : 'pass', sfxEnabled);
          const nextStreak = updateQuizStreak(streakState, getKstDateKey());
          setStreakState(nextStreak);
          saveQuizStreak(nextStreak, userId ?? undefined);
          if (!dailyQuizMissionDone) {
            void completeMission('daily_quiz');
          }
        } else {
          playQuizSfx(graded.is_correct ? 'correct' : 'wrong', sfxEnabled);
          if (completedAll && !nextPassed) {
            toast.info(`${nextCorrectCount}/${quizQuestions.length} 정답 · 해설을 확인하고 다시 도전해 보세요!`);
          }
        }
      } catch (err) {
        if (attemptSeqRef.current !== seqAtStart) return;
        setQuizAnswers((prev) => {
          const copy = { ...prev };
          delete copy[question.id];
          return copy;
        });
        toast.error(err instanceof Error ? err.message : '퀴즈 채점 중 오류가 발생했습니다.');
      } finally {
        if (attemptSeqRef.current === seqAtStart) {
          gradingInFlightRef.current = false;
          setGradingQuestionId(null);
        }
      }
    },
    [
      combo,
      completeMission,
      dailyQuizMissionDone,
      eliminatedMap,
      gradedMap,
      maxCombo,
      quizQuestions,
      sfxEnabled,
      streakState,
      userId,
    ],
  );

  const nextUnansweredIdx = useMemo(() => {
    if (!currentQuestion) return -1;
    const after = quizQuestions.findIndex((q, idx) => idx > activeStep && !gradedMap[q.id]);
    if (after >= 0) return after;
    return quizQuestions.findIndex((q) => !gradedMap[q.id]);
  }, [activeStep, currentQuestion, gradedMap, quizQuestions]);

  const handleRevealHint = useCallback(() => {
    if (!currentQuestion || currentGraded) return;
    setRevealedHints((prev) => ({ ...prev, [currentQuestion.id]: true }));
    setHintFeedbackMode('hint');
    setReactionTick((prev) => prev + 1);
    playQuizSfx('hint', sfxEnabled);
  }, [currentGraded, currentQuestion, sfxEnabled]);

  const handleUseLifeline = useCallback(async () => {
    if (!currentQuestion || currentGraded || lifelineUsed || lifelineLoading) return;
    const seqAtStart = attemptSeqRef.current;
    setLifelineLoading(true);
    try {
      const res = await fetch(resolveApiUrl('/api/hub/daily-quiz/lifeline'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question_id: currentQuestion.id }),
      });
      if (attemptSeqRef.current !== seqAtStart) return;
      if (!res.ok) throw new Error('오답 소거 찬스를 사용하지 못했습니다.');
      const data = (await res.json()) as { eliminated_index?: number };
      if (attemptSeqRef.current !== seqAtStart) return;
      if (typeof data.eliminated_index !== 'number') {
        throw new Error('소거할 오답 정보를 확인하지 못했습니다.');
      }
      setEliminatedMap((prev) => ({ ...prev, [currentQuestion.id]: data.eliminated_index! }));
      setLifelineUsed(true);
      setHintFeedbackMode('lifeline');
      setReactionTick((prev) => prev + 1);
      playQuizSfx('hint', sfxEnabled);
    } catch (err) {
      if (attemptSeqRef.current !== seqAtStart) return;
      toast.error(err instanceof Error ? err.message : '오답 소거 중 오류가 발생했습니다.');
    } finally {
      if (attemptSeqRef.current === seqAtStart) {
        setLifelineLoading(false);
      }
    }
  }, [currentGraded, currentQuestion, lifelineLoading, lifelineUsed, sfxEnabled]);

  const handleAdvance = useCallback(() => {
    if (nextUnansweredIdx >= 0) {
      setActiveStep(nextUnansweredIdx);
      setLastFeedback('idle');
      setHintFeedbackMode('none');
      return;
    }
    if (allGraded) {
      setShowSummary(true);
      setHintFeedbackMode('none');
      setReactionTick((prev) => prev + 1);
    }
  }, [allGraded, nextUnansweredIdx]);

  const handleRetryDailyQuiz = useCallback(() => {
    attemptSeqRef.current += 1;
    gradingInFlightRef.current = false;
    setQuizAnswers({});
    setGradedMap({});
    setGradingQuestionId(null);
    setActiveStep(0);
    setShowSummary(false);
    setCombo(0);
    setMaxCombo(0);
    setElapsedSec(0);
    setLastFeedback('idle');
    setRevealedHints({});
    setEliminatedMap({});
    setLifelineUsed(false);
    setLifelineLoading(false);
    setHintFeedbackMode('none');
    setReactionTick((prev) => prev + 1);
  }, []);

  // Keyboard shortcuts: 1-4 / A-D to pick, Enter to advance
  useEffect(() => {
    if (!userId || quizLoading || showSummary || !currentQuestion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }

      const key = e.key.toLowerCase();
      if (key === 'enter') {
        if (currentGraded) {
          e.preventDefault();
          handleAdvance();
        }
        return;
      }

      if (key === 'h') {
        if (!currentGraded) {
          e.preventDefault();
          handleRevealHint();
        }
        return;
      }

      if (currentGraded || gradingQuestionId) return;
      const idxMap: Record<string, number> = {
        '1': 0,
        '2': 1,
        '3': 2,
        '4': 3,
        a: 0,
        b: 1,
        c: 2,
        d: 3,
      };
      if (key in idxMap) {
        const pickedIdx = idxMap[key];
        if (
          pickedIdx < currentQuestion.options.length &&
          eliminatedMap[currentQuestion.id] !== pickedIdx
        ) {
          e.preventDefault();
          void handleSelectOption(currentQuestion, pickedIdx);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    currentGraded,
    currentQuestion,
    eliminatedMap,
    gradingQuestionId,
    handleAdvance,
    handleRevealHint,
    handleSelectOption,
    quizLoading,
    showSummary,
    userId,
  ]);

  const activeStreak = getEffectiveQuizStreak(streakState, getKstDateKey());

  // Live MC mascot state & speech bubble
  const mcState = useMemo(() => {
    if (showSummary && allGraded) {
      if (correctCount === totalCount && totalCount > 0) {
        return {
          img: '/assets/studio/kkiri/kkiri-crown.webp',
          badge: 'PERFECT',
          rankTitle: '마스터 엔지니어',
          line: '3문제 올클리어! 귀도 감각도 완전히 프로급인데요?',
          glow: 'rgba(30,215,96,0.28)',
          anim: 'kkiri-quiz-pop',
          bubbleClass: 'border-[#1ed760]/40 bg-[#1ed760]/10 text-[#bbf7d0]',
        };
      }
      if (passed) {
        return {
          img: '/assets/studio/kkiri/kkiri-engineer.webp',
          badge: 'PASSED',
          rankTitle: '스튜디오 프로듀서',
          line: '깔끔하게 통과! 오늘의 퀴즈 조개 +1 챙겨가세요.',
          glow: 'rgba(30,215,96,0.24)',
          anim: 'kkiri-quiz-pop',
          bubbleClass: 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#bbf7d0]',
        };
      }
      return {
        img: '/assets/kkiri-think.webp',
        badge: 'RETRY',
        rankTitle: '루키 엔지니어',
        line: '조금만 더! 해설 한 번 보고 바로 다시 도전해볼까요?',
        glow: 'rgba(245,158,11,0.22)',
        anim: 'kkiri-quiz-fade-up',
        bubbleClass: 'border-amber-400/35 bg-amber-500/10 text-amber-200',
      };
    }

    if (currentGraded) {
      if (currentGraded.is_correct) {
        if (combo >= 2) {
          return {
            img: '/assets/studio/kkiri/kkiri-crown.webp',
            badge: `${combo} COMBO`,
            rankTitle: '',
            line: `오오 ${combo}연속 정답! 오늘 컨디션 미쳤는데요?`,
            glow: 'rgba(30,215,96,0.32)',
            anim: 'kkiri-quiz-pop',
            bubbleClass: 'border-[#1ed760]/45 bg-[#1ed760]/12 text-[#bbf7d0]',
          };
        }
        return {
          img: '/assets/studio/kkiri/kkiri-dj.webp',
          badge: 'NICE!',
          rankTitle: '',
          line: '정답! 역시 감각 살아있네요. 다음 라운드 가볼까요?',
          glow: 'rgba(30,215,96,0.26)',
          anim: 'kkiri-quiz-pop',
          bubbleClass: 'border-[#1ed760]/40 bg-[#1ed760]/10 text-[#bbf7d0]',
        };
      }
      return {
        img: '/assets/studio/kkiri/kkiri-out-of-scope.webp',
        badge: 'MISS',
        rankTitle: '',
        line: '앗, 아깝다! 아래 한 줄 해설 챙겨두면 다음엔 100%예요.',
        glow: 'rgba(244,63,94,0.24)',
        anim: 'kkiri-quiz-shake',
        bubbleClass: 'border-rose-400/35 bg-rose-500/10 text-rose-200',
      };
    }

    if (!currentGraded && hintFeedbackMode === 'lifeline') {
      return {
        img: '/assets/studio/kkiri/kkiri-helper.webp',
        badge: 'CHANCE',
        rankTitle: '',
        line: '오답 하나 싹 지워줬어요! 남은 3개 중에 골라보세요.',
        glow: 'rgba(245,158,11,0.22)',
        anim: 'kkiri-quiz-pop',
        bubbleClass: 'border-amber-400/35 bg-amber-500/10 text-amber-100',
      };
    }

    if (
      !currentGraded &&
      currentQuestion &&
      (hintFeedbackMode === 'hint' || revealedHints[currentQuestion.id])
    ) {
      return {
        img: '/assets/studio/kkiri/kkiri-helper.webp',
        badge: 'HINT',
        rankTitle: '',
        line: '쉿! 이 힌트 보면 감이 딱 올 걸요?',
        glow: 'rgba(245,158,11,0.22)',
        anim: 'kkiri-quiz-pop',
        bubbleClass: 'border-amber-400/35 bg-amber-500/10 text-amber-100',
      };
    }

    if (lastFeedback === 'idle' && gradedCount > 0) {
      return {
        img: '/assets/kkiri-think.webp',
        badge: `ROUND ${activeStep + 1}`,
        rankTitle: '',
        line:
          combo >= 2
            ? `${combo}연속 콤보 유지 중! 이 기세로 맞혀볼까요?`
            : '좋아요, 이번 라운드 정답 패드를 골라보세요!',
        glow: 'rgba(30,215,96,0.16)',
        anim: '',
        bubbleClass: 'border-white/[0.1] bg-[#18181f] text-zinc-200',
      };
    }

    return {
      img: '/assets/kkiri-think.webp',
      badge: 'READY',
      rankTitle: '',
      line: '패드를 누르거나 키보드 1~4로 바로 채점해보세요!',
      glow: 'rgba(30,215,96,0.16)',
      anim: '',
      bubbleClass: 'border-white/[0.1] bg-[#18181f] text-zinc-200',
    };
  }, [
    activeStep,
    allGraded,
    combo,
    correctCount,
    currentGraded,
    currentQuestion,
    gradedCount,
    hintFeedbackMode,
    lastFeedback,
    passed,
    revealedHints,
    showSummary,
    totalCount,
  ]);

  if (!userId) {
    return (
      <div className="relative mx-auto w-full max-w-4xl overflow-hidden rounded-2xl border border-white/[0.09] bg-[#101215] p-6 sm:p-8">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_22%_45%,rgba(30,215,96,0.16),transparent_58%)]"
        />
        <div className="relative z-10 grid grid-cols-1 items-center gap-6 md:grid-cols-12">
          <div className="flex flex-col items-center justify-center md:col-span-5">
            <div className="relative flex h-40 w-40 items-center justify-center rounded-full border border-[#1ed760]/20 bg-[#1ed760]/[0.06]">
              <img
                src="/assets/studio/kkiri/kkiri-dj.webp"
                alt="KKIRI 퀴즈 MC"
                className="h-32 w-32 object-contain drop-shadow-[0_12px_28px_rgba(30,215,96,0.28)]"
              />
            </div>
            <span className="mt-3 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-zinc-300">
              매일 00:00(KST) 새 문제 3라운드 오픈
            </span>
          </div>

          <div className="space-y-4 text-center md:col-span-7 md:text-left">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2.5 py-0.5 text-[11px] font-bold text-[#4ade80]">
              <Sparkles className="h-3 w-3" />
              <span>KKIRI 스튜디오 퀴즈 쇼</span>
            </span>
            <h3 className="text-[22px] font-extrabold leading-snug tracking-tight text-white sm:text-[24px]">
              고르는 순간 바로 채점되는
              <br />
              오늘의 3분 퀴즈에 도전해 보세요!
            </h3>
            <p className="text-[13px] leading-relaxed text-zinc-300">
              2×2 사운드 패드 · 즉시 정답 리액션 · 콤보 기록까지 가볍게 즐기면서,
              2문항 이상 맞히면 오늘의 미션 조개(+1)가 바로 지급됩니다.
            </p>
            <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-3">
              <div className="rounded-xl border border-white/[0.08] bg-[#16171d] px-3 py-2 text-[11.5px] font-semibold text-zinc-200">
                ⚡ 문제별 즉시 채점
              </div>
              <div className="rounded-xl border border-white/[0.08] bg-[#16171d] px-3 py-2 text-[11.5px] font-semibold text-zinc-200">
                🔊 스튜디오 효과음
              </div>
              <div className="rounded-xl border border-[#1ed760]/30 bg-[#1ed760]/10 px-3 py-2 text-[11.5px] font-semibold text-[#4ade80]">
                🐚 통과 시 조개 +1
              </div>
            </div>
            <div className="pt-1">
              <button
                type="button"
                onClick={openAuthModal}
                className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1ed760] px-5 py-2.5 text-[13px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.28)] transition hover:brightness-105"
              >
                <LogIn className="h-4 w-4" strokeWidth={2.2} />
                <span>무료 로그인하고 퀴즈 시작하기</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="grid w-full grid-cols-1 gap-5 lg:grid-cols-12">
      {/* ================= Left Column: KKIRI MC & Live Scoreboard ================= */}
      <aside className="flex flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#111216] p-5 lg:col-span-4">
        <div className="space-y-4">
          {/* Mascot Stage */}
          <div
            className="relative flex flex-col items-center overflow-hidden rounded-xl border border-white/[0.07] bg-[#16171d] px-4 pb-4 pt-5"
            style={{
              backgroundImage: `radial-gradient(circle at 50% 35%, ${mcState.glow}, transparent 68%)`,
            }}
          >
            <span className="mb-2 inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-black/35 px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-zinc-200">
              {mcState.badge}
            </span>
            <div key={reactionTick} className={mcState.anim}>
              <img
                src={mcState.img}
                alt="KKIRI 퀴즈 MC"
                className="h-28 w-28 object-contain drop-shadow-[0_10px_24px_rgba(0,0,0,0.45)] sm:h-32 sm:w-32"
              />
            </div>
            <div
              className={`mt-3 w-full rounded-xl border px-3 py-2.5 text-center text-[12.5px] font-medium leading-snug ${mcState.bubbleClass}`}
            >
              {mcState.line}
            </div>
          </div>

          {/* 3-Slot Studio Round LED Track */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
              <span>라운드 진행</span>
              <span className="font-mono-code text-zinc-500">
                {gradedCount} / {totalCount || 3}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {(quizQuestions.length > 0 ? quizQuestions : [null, null, null]).map((q, idx) => {
                const graded = q ? gradedMap[q.id] : null;
                const isActive = !showSummary && idx === activeStep && Boolean(q);
                return (
                  <button
                    key={q ? q.id : `slot-${idx}`}
                    type="button"
                    disabled={!q}
                    onClick={() => {
                      if (!q) return;
                      setShowSummary(false);
                      setActiveStep(idx);
                      setHintFeedbackMode('none');
                      setLastFeedback(graded ? (graded.is_correct ? 'correct' : 'wrong') : 'idle');
                    }}
                    className={`flex cursor-pointer items-center justify-center gap-1.5 rounded-lg border py-2 text-[11.5px] font-bold transition disabled:cursor-default ${
                      graded
                        ? graded.is_correct
                          ? 'border-[#1ed760]/50 bg-[#1ed760]/14 text-[#86efac]'
                          : 'border-rose-400/45 bg-rose-500/12 text-rose-300'
                        : isActive
                          ? 'border-[#1ed760]/60 bg-[#1ed760]/10 text-[#4ade80] shadow-[0_0_12px_rgba(30,215,96,0.18)]'
                          : 'border-white/[0.08] bg-[#16171d] text-zinc-400 hover:border-white/[0.2]'
                    }`}
                  >
                    {graded ? (
                      graded.is_correct ? (
                        <CheckCircle2 className="h-3.5 w-3.5" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5" />
                      )
                    ) : (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          isActive ? 'bg-[#1ed760]' : 'bg-zinc-600'
                        }`}
                      />
                    )}
                    <span>Q{idx + 1}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2x2 Live Stats Grid */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl border border-white/[0.07] bg-[#16171d] px-3 py-2.5">
              <div className="text-[10.5px] text-zinc-500">현재 정답</div>
              <div className="font-mono-code mt-0.5 text-[16px] font-extrabold text-white">
                {correctCount} <span className="text-[12px] font-semibold text-zinc-500">/ {totalCount || 3}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-zinc-400">{passThreshold}문항+ 통과</div>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-[#16171d] px-3 py-2.5">
              <div className="text-[10.5px] text-zinc-500">연속 콤보</div>
              <div className="font-mono-code mt-0.5 flex items-center gap-1 text-[16px] font-extrabold text-amber-300">
                <Flame className="h-4 w-4 shrink-0" />
                <span>{combo}</span>
              </div>
              <div className="mt-0.5 text-[10px] text-zinc-400">최고 {maxCombo} COMBO</div>
            </div>

            <div className="rounded-xl border border-white/[0.07] bg-[#16171d] px-3 py-2.5">
              <div className="text-[10.5px] text-zinc-500">연속 참여</div>
              <div className="font-mono-code mt-0.5 text-[15px] font-bold text-zinc-100">
                {activeStreak}일 연속
              </div>
              <div className="mt-0.5 text-[10px] text-zinc-400">매일 00:00 리셋</div>
            </div>

            <div
              className={`rounded-xl border px-3 py-2.5 ${
                dailyQuizMissionDone
                  ? 'border-[#1ed760]/40 bg-[#1ed760]/10'
                  : 'border-white/[0.07] bg-[#16171d]'
              }`}
            >
              <div className="text-[10.5px] text-zinc-400">오늘의 미션</div>
              <div
                className={`mt-0.5 text-[13px] font-extrabold ${
                  dailyQuizMissionDone ? 'text-[#4ade80]' : 'text-zinc-100'
                }`}
              >
                {dailyQuizMissionDone ? '조개 +1 수령' : '조개 +1 대기'}
              </div>
              <div className="mt-0.5 text-[10px] text-zinc-400">
                {dailyQuizMissionDone ? '오늘 미션 완료' : '통과 시 즉시 지급'}
              </div>
            </div>
          </div>
        </div>

        {/* Utility Row: Sound FX Toggle & Keyboard Hint */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3">
          <button
            type="button"
            onClick={toggleSfx}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition ${
              sfxEnabled
                ? 'border-[#1ed760]/40 bg-[#1ed760]/10 text-[#4ade80]'
                : 'border-white/[0.1] bg-[#16171d] text-zinc-400 hover:text-zinc-200'
            }`}
          >
            {sfxEnabled ? <Volume2 className="h-3.5 w-3.5" /> : <VolumeX className="h-3.5 w-3.5" />}
            <span>{sfxEnabled ? '효과음 ON' : '효과음 OFF'}</span>
          </button>

          <span className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#16171d] px-2 py-1 text-[10.5px] text-zinc-400">
            <Keyboard className="h-3 w-3 text-zinc-500" />
            <span>1~4 선택 · H 힌트 · Enter 다음</span>
          </span>
        </div>
      </aside>

      {/* ================= Right Column: Interactive 2x2 Studio Quiz Deck ================= */}
      <section className="flex min-h-[470px] flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#14151a] p-5 sm:p-6 lg:col-span-8">
        {quizLoading ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-white/[0.08] bg-[#101115] px-4 py-16 text-center text-[13px] text-zinc-400">
            <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[#1ed760]" />
            <span>오늘의 3분 퀴즈 세트를 준비하는 중입니다...</span>
          </div>
        ) : quizQuestions.length === 0 ? (
          <div className="flex flex-1 items-center justify-center rounded-xl border border-dashed border-white/[0.08] bg-[#101115] px-4 py-16 text-center text-[13px] text-zinc-400">
            퀴즈를 불러오지 못했습니다. 잠시 후 다시 확인해 주세요.
          </div>
        ) : showSummary && allGraded ? (
          /* ================= Final Summary Scorecard ================= */
          <div className="kkiri-quiz-fade-up flex flex-1 flex-col justify-between gap-5">
            <div className="space-y-4">
              <div
                className={`flex flex-wrap items-center justify-between gap-4 rounded-xl border p-5 ${
                  passed
                    ? 'border-[#1ed760]/40 bg-[#1ed760]/[0.08]'
                    : 'border-amber-400/35 bg-amber-500/[0.08]'
                }`}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border ${
                      passed
                        ? 'border-[#1ed760]/40 bg-[#1ed760]/15 text-[#4ade80]'
                        : 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    <Trophy className="h-6 w-6" />
                  </div>
                  <div>
                    <div className="text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                      오늘의 퀴즈 결과 리포트
                    </div>
                    <h3 className="mt-0.5 text-[20px] font-extrabold text-white">
                      {mcState.rankTitle}
                    </h3>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="rounded-lg border border-white/[0.1] bg-black/30 px-3 py-1.5 text-center">
                    <div className="text-[10px] text-zinc-400">점수</div>
                    <div className="font-mono-code text-[15px] font-extrabold text-white">
                      {correctCount} / {totalCount}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.1] bg-black/30 px-3 py-1.5 text-center">
                    <div className="text-[10px] text-zinc-400">풀이 시간</div>
                    <div className="font-mono-code text-[15px] font-extrabold text-white">
                      {formatElapsed(elapsedSec)}
                    </div>
                  </div>
                  <div className="rounded-lg border border-white/[0.1] bg-black/30 px-3 py-1.5 text-center">
                    <div className="text-[10px] text-zinc-400">최고 콤보</div>
                    <div className="font-mono-code text-[15px] font-extrabold text-amber-300">
                      {maxCombo}
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {quizQuestions.map((q, idx) => {
                  const graded = gradedMap[q.id];
                  const isCorrect = Boolean(graded?.is_correct);
                  const correctOpt =
                    typeof graded?.correct_index === 'number'
                      ? q.options[graded.correct_index]
                      : null;
                  return (
                    <div
                      key={q.id}
                      className={`rounded-xl border p-3.5 text-[12.5px] ${
                        isCorrect
                          ? 'border-[#1ed760]/25 bg-[#1ed760]/[0.05]'
                          : 'border-rose-500/25 bg-rose-500/[0.05]'
                      }`}
                    >
                      <div className="flex items-start gap-2.5">
                        {isCorrect ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#4ade80]" />
                        ) : (
                          <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                        )}
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono-code rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] font-bold text-zinc-300">
                              Q{idx + 1}
                            </span>
                            <span className="text-[10.5px] font-medium text-zinc-400">
                              {q.category}
                            </span>
                          </div>
                          <p className="font-semibold leading-snug text-zinc-100">{q.prompt}</p>
                          {!isCorrect && correctOpt && (
                            <p className="text-[12px] font-semibold text-[#86efac]">
                              정답: {correctOpt}
                            </p>
                          )}
                          {graded?.explanation && (
                            <p className="text-[12px] leading-relaxed text-zinc-300">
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

            <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.07] pt-4">
              <button
                type="button"
                onClick={handleRetryDailyQuiz}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2.5 text-[12.5px] font-bold transition ${
                  passed
                    ? 'border border-white/[0.12] bg-white/[0.04] text-zinc-200 hover:border-white/[0.24] hover:text-white'
                    : 'w-full justify-center bg-[#1ed760] text-[#09090b] hover:brightness-105 sm:w-auto'
                }`}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>{passed ? '다시 풀기' : '다시 도전하기'}</span>
              </button>

              {passed && (
                <button
                  type="button"
                  onClick={() => navigate('/studio')}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1ed760] px-4 py-2.5 text-[12.5px] font-bold text-[#09090b] transition hover:brightness-105"
                >
                  <span>스튜디오에서 1곡 분석</span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        ) : currentQuestion ? (
          /* ================= Active Round Stage ================= */
          <div className="flex flex-1 flex-col justify-between gap-5">
            <div className="space-y-4">
              {/* Deck Header + 3-Segment LED Bar */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-[#1ed760]/30 bg-[#1ed760]/12 px-2.5 py-0.5 text-[11px] font-bold text-[#4ade80]">
                      {currentQuestion.category}
                    </span>
                    <span className="font-mono-code text-[12px] font-semibold text-zinc-300">
                      ROUND {activeStep + 1} / {totalCount}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5 text-[11.5px] text-zinc-400">
                    <span className="font-mono-code inline-flex items-center gap-1 rounded-md border border-white/[0.08] bg-[#101115] px-2 py-0.5 text-zinc-300">
                      <Clock className="h-3 w-3 text-zinc-500" />
                      <span>{formatElapsed(elapsedSec)}</span>
                    </span>
                    <span className="hidden sm:inline">매일 00:00 리셋</span>
                  </div>
                </div>

                {/* 3-Segment Progress Bar */}
                <div className="grid grid-cols-3 gap-2">
                  {quizQuestions.map((q, idx) => {
                    const g = gradedMap[q.id];
                    const isCurrent = idx === activeStep;
                    return (
                      <div
                        key={q.id}
                        className={`h-2 rounded-full transition-all duration-300 ${
                          g
                            ? g.is_correct
                              ? 'bg-[#1ed760] shadow-[0_0_10px_rgba(30,215,96,0.45)]'
                              : 'bg-rose-500/80'
                            : isCurrent
                              ? 'bg-white/30'
                              : 'bg-white/[0.07]'
                        }`}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Question Prompt */}
              <div className="rounded-xl border border-white/[0.07] bg-[#101115] px-5 py-5">
                <h3 className="text-[18px] font-bold leading-snug tracking-tight text-white sm:text-[20px]">
                  {currentQuestion.prompt}
                </h3>
              </div>

              {/* Interactive Hint & Lifeline Strip (bridges Question and 2x2 Pads) */}
              {!currentGraded && (
                revealedHints[currentQuestion.id] ? (
                  <div className="kkiri-quiz-fade-up flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/30 bg-amber-500/[0.07] px-4 py-3">
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                      <div className="min-w-0">
                        <div className="text-[10.5px] font-bold tracking-wide text-amber-300">
                          끼리 힌트
                        </div>
                        <p className="mt-0.5 text-[12.5px] leading-snug text-amber-100">
                          {currentQuestion.hint?.trim() || '카테고리 핵심 개념을 떠올려 보세요!'}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={lifelineUsed || lifelineLoading || eliminatedMap[currentQuestion.id] !== undefined}
                      onClick={() => void handleUseLifeline()}
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/15 px-3 py-1.5 text-[11.5px] font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      <Scissors className="h-3.5 w-3.5" />
                      <span>
                        {eliminatedMap[currentQuestion.id] !== undefined
                          ? '오답 1개 소거됨'
                          : lifelineUsed
                            ? '오답 지우기 사용됨'
                            : lifelineLoading
                              ? '지우는 중...'
                              : '오답 1개 지우기 (1/1)'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#101115] px-4 py-3">
                    <div className="flex items-center gap-2 text-[12px] text-zinc-400">
                      <Lightbulb className="h-4 w-4 shrink-0 text-amber-300/80" />
                      <span>헷갈리면 끼리 힌트나 오답 지우기 찬스를 써보세요</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleRevealHint}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-1.5 text-[11.5px] font-bold text-amber-200 transition hover:bg-amber-500/20"
                      >
                        <Lightbulb className="h-3.5 w-3.5" />
                        <span>힌트 보기 (H)</span>
                      </button>

                      <button
                        type="button"
                        disabled={lifelineUsed || lifelineLoading || eliminatedMap[currentQuestion.id] !== undefined}
                        onClick={() => void handleUseLifeline()}
                        className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#181920] px-3 py-1.5 text-[11.5px] font-bold text-zinc-200 transition hover:border-[#1ed760]/45 hover:text-[#4ade80] disabled:cursor-not-allowed disabled:opacity-45"
                      >
                        <Scissors className="h-3.5 w-3.5" />
                        <span>
                          {eliminatedMap[currentQuestion.id] !== undefined
                            ? '오답 1개 소거됨'
                            : lifelineUsed
                              ? '오답 지우기 사용됨'
                              : lifelineLoading
                                ? '지우는 중...'
                                : '오답 1개 지우기 (1/1)'}
                        </span>
                      </button>
                    </div>
                  </div>
                )
              )}

              {/* 2x2 Tactile Answer Pads */}
              <div className="grid grid-cols-1 gap-3 pt-1 sm:grid-cols-2">
                {currentQuestion.options.map((opt, optIdx) => {
                  const pickedIdx = quizAnswers[currentQuestion.id];
                  const isPicked = pickedIdx === optIdx;
                  const isGraded = Boolean(currentGraded);
                  const isEliminated = !isGraded && eliminatedMap[currentQuestion.id] === optIdx;
                  const isCorrectOpt =
                    isGraded && typeof currentGraded?.correct_index === 'number'
                      ? optIdx === currentGraded.correct_index
                      : false;
                  const isWrongPick = isGraded && isPicked && !currentGraded?.is_correct;
                  const isRightPick = isGraded && isPicked && Boolean(currentGraded?.is_correct);
                  const isBusy = gradingQuestionId === currentQuestion.id;

                  let padClass =
                    'border-white/[0.1] bg-[#191a21] text-zinc-100 hover:-translate-y-0.5 hover:border-[#1ed760]/45 hover:bg-[#1e2028]';
                  let badgeClass = 'bg-white/[0.07] text-zinc-300';
                  let statusLabel: string | null = null;
                  let animClass = '';

                  if (isEliminated) {
                    padClass =
                      'border-white/[0.05] bg-[#121318] text-zinc-500 opacity-35 line-through';
                    badgeClass = 'bg-white/[0.04] text-zinc-600';
                    statusLabel = '오답 소거';
                  } else if (isGraded) {
                    if (isCorrectOpt) {
                      padClass =
                        'border-[#1ed760]/70 bg-[#1ed760]/14 text-[#dcfce7] shadow-[0_0_18px_rgba(30,215,96,0.16)]';
                      badgeClass = 'bg-[#1ed760] text-[#09090b]';
                      statusLabel = '정답';
                      if (isRightPick) animClass = 'kkiri-quiz-pop';
                    } else if (isWrongPick) {
                      padClass = 'border-rose-400/65 bg-rose-500/14 text-rose-100';
                      badgeClass = 'bg-rose-500 text-white';
                      statusLabel = '내 선택';
                      animClass = 'kkiri-quiz-shake';
                    } else {
                      padClass = 'border-white/[0.05] bg-[#131419] text-zinc-500 opacity-60';
                      badgeClass = 'bg-white/[0.04] text-zinc-600';
                    }
                  } else if (isPicked && isBusy) {
                    padClass = 'border-[#1ed760]/55 bg-[#1ed760]/12 text-[#bbf7d0]';
                    badgeClass = 'bg-[#1ed760] text-[#09090b]';
                  }

                  return (
                    <button
                      key={`${currentQuestion.id}-${optIdx}`}
                      type="button"
                      disabled={isGraded || isBusy || isEliminated}
                      onClick={() => void handleSelectOption(currentQuestion, optIdx)}
                      className={`group flex min-h-[88px] w-full cursor-pointer flex-col justify-between rounded-xl border p-3.5 text-left transition-all duration-150 disabled:cursor-default ${padClass} ${animClass}`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span
                          className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-extrabold ${badgeClass}`}
                        >
                          {OPTION_LETTERS[optIdx] ?? optIdx + 1}
                        </span>
                        {statusLabel ? (
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              isEliminated
                                ? 'bg-white/[0.07] text-zinc-400'
                                : isCorrectOpt
                                  ? 'bg-[#1ed760]/20 text-[#86efac]'
                                  : 'bg-rose-500/20 text-rose-200'
                            }`}
                          >
                            {isEliminated ? (
                              <Scissors className="h-3 w-3" />
                            ) : isCorrectOpt ? (
                              <CheckCircle2 className="h-3 w-3" />
                            ) : (
                              <XCircle className="h-3 w-3" />
                            )}
                            <span>{statusLabel}</span>
                          </span>
                        ) : (
                          <span className="font-mono-code rounded border border-white/[0.07] bg-white/[0.03] px-1.5 py-0.5 text-[10px] text-zinc-500 group-hover:text-zinc-300">
                            {optIdx + 1}
                          </span>
                        )}
                      </div>
                      <span className="mt-2.5 text-[13.5px] font-semibold leading-snug">
                        {opt}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Instant Explanation Drawer / Footer */}
            {currentGraded ? (
              <div
                className={`kkiri-quiz-fade-up flex flex-wrap items-center justify-between gap-4 rounded-xl border p-4 ${
                  currentGraded.is_correct
                    ? 'border-[#1ed760]/35 bg-[#1ed760]/[0.08]'
                    : 'border-rose-400/35 bg-rose-500/[0.08]'
                }`}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2 text-[13px] font-extrabold">
                    {currentGraded.is_correct ? (
                      <CheckCircle2 className="h-4 w-4 text-[#4ade80]" />
                    ) : (
                      <XCircle className="h-4 w-4 text-rose-400" />
                    )}
                    <span
                      className={currentGraded.is_correct ? 'text-[#86efac]' : 'text-rose-200'}
                    >
                      {currentGraded.is_correct
                        ? combo >= 2
                          ? `정답! ${combo}연속 콤보`
                          : '정답입니다!'
                        : '아쉽네요! 정답을 확인해 보세요'}
                    </span>
                  </div>
                  {currentGraded.explanation && (
                    <p className="text-[12.5px] leading-relaxed text-zinc-200">
                      {currentGraded.explanation}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={handleAdvance}
                  className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-xl bg-[#1ed760] px-4 py-2.5 text-[12.5px] font-extrabold text-[#09090b] transition hover:brightness-105"
                >
                  <span>
                    {nextUnansweredIdx >= 0
                      ? `다음 문제 (Q${nextUnansweredIdx + 1})`
                      : '최종 결과 리포트 보기'}
                  </span>
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3 text-[11.5px] text-zinc-400">
                <span>
                  {gradingQuestionId
                    ? '채점 중...'
                    : '패드를 클릭하거나 키보드 1~4를 누르면 즉시 정답과 해설이 열립니다.'}
                </span>
                {allGraded && (
                  <button
                    type="button"
                    onClick={() => setShowSummary(true)}
                    className="inline-flex cursor-pointer items-center gap-1 font-semibold text-[#4ade80] hover:underline"
                  >
                    <span>결과 리포트 보기</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        ) : null}
      </section>
    </div>
  );
}
