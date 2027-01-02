export interface QuizStreakState {
  lastPassedKstDate: string | null;
  streak: number;
}

export const DAILY_QUIZ_STREAK_STORAGE_KEY = 'kkiri_daily_quiz_streak_v1';

export function getKstDateKey(now: Date = new Date()): string {
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const kst = new Date(kstMs);
  const y = kst.getUTCFullYear();
  const m = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const d = String(kst.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getPreviousDateKey(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - 1);
  const py = dt.getUTCFullYear();
  const pm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const pd = String(dt.getUTCDate()).padStart(2, '0');
  return `${py}-${pm}-${pd}`;
}

export function updateQuizStreak(prev: QuizStreakState, todayKst: string): QuizStreakState {
  if (prev.lastPassedKstDate === todayKst) {
    return prev;
  }
  if (prev.lastPassedKstDate && prev.lastPassedKstDate === getPreviousDateKey(todayKst)) {
    return {
      lastPassedKstDate: todayKst,
      streak: Math.max(1, prev.streak) + 1,
    };
  }
  return {
    lastPassedKstDate: todayKst,
    streak: 1,
  };
}

export function getEffectiveQuizStreak(
  state: QuizStreakState,
  todayKst: string = getKstDateKey(),
): number {
  if (!state.lastPassedKstDate || state.streak <= 0) {
    return 0;
  }
  if (
    state.lastPassedKstDate === todayKst ||
    state.lastPassedKstDate === getPreviousDateKey(todayKst)
  ) {
    return Math.floor(state.streak);
  }
  return 0;
}

function getStreakStorageKey(userId?: string): string {
  return userId ? `${DAILY_QUIZ_STREAK_STORAGE_KEY}:${userId}` : DAILY_QUIZ_STREAK_STORAGE_KEY;
}

export function loadQuizStreak(
  todayKst: string = getKstDateKey(),
  userId?: string,
): QuizStreakState {
  try {
    const raw = localStorage.getItem(getStreakStorageKey(userId));
    if (!raw) return { lastPassedKstDate: null, streak: 0 };
    const parsed = JSON.parse(raw) as Partial<QuizStreakState>;
    const lastPassedKstDate =
      typeof parsed.lastPassedKstDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(parsed.lastPassedKstDate)
        ? parsed.lastPassedKstDate
        : null;
    const streak = Number.isFinite(Number(parsed.streak)) ? Math.max(0, Math.floor(Number(parsed.streak))) : 0;
    const candidate: QuizStreakState = { lastPassedKstDate, streak };
    if (getEffectiveQuizStreak(candidate, todayKst) === 0) {
      return { lastPassedKstDate: null, streak: 0 };
    }
    return candidate;
  } catch {
    return { lastPassedKstDate: null, streak: 0 };
  }
}

export function saveQuizStreak(state: QuizStreakState, userId?: string): void {
  try {
    localStorage.setItem(getStreakStorageKey(userId), JSON.stringify(state));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}
