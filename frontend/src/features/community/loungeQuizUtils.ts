export interface LiveChartQuizTrack {
  rank: number;
  id: string;
  title: string;
  artist: string;
  genre?: string;
  artwork: string;
  url?: string;
  release_date?: string;
  preview_url: string;
}

export interface LiveChartsQuizData {
  updated_at?: string;
  updated_label?: string;
  source?: string;
  kr?: LiveChartQuizTrack[];
  global?: LiveChartQuizTrack[];
}

export interface ChartQuizRound {
  target: LiveChartQuizTrack;
  options: LiveChartQuizTrack[];
}

export interface QuizStreakState {
  lastPassedKstDate: string | null;
  streak: number;
}

export interface ChartDailyProgress {
  kstDate: string;
  correctCount: number;
}

export const DAILY_QUIZ_STREAK_STORAGE_KEY = 'kkiri_daily_quiz_streak_v1';
export const CHART_QUIZ_BEST_STORAGE_KEY = 'kkiri_chart_quiz_best_v1';
export const CHART_QUIZ_DAILY_STORAGE_KEY = 'kkiri_chart_quiz_daily_v1';
export const CHART_QUIZ_DAILY_TARGET = 3;

export function filterPlayableChartTracks(tracks: unknown): LiveChartQuizTrack[] {
  if (!Array.isArray(tracks)) return [];
  const seen = new Set<string>();
  const result: LiveChartQuizTrack[] = [];

  for (const raw of tracks) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as Record<string, unknown>;
    const id = String(item.id ?? '').trim();
    const title = String(item.title ?? '').trim();
    const artist = String(item.artist ?? '').trim();
    const previewUrl = String(item.preview_url ?? '').trim();
    if (!id || !title || !artist || !previewUrl || seen.has(id)) continue;
    seen.add(id);
    result.push({
      rank: Number.isFinite(Number(item.rank)) ? Number(item.rank) : result.length + 1,
      id,
      title,
      artist,
      genre: typeof item.genre === 'string' && item.genre.trim() ? item.genre.trim() : undefined,
      artwork: typeof item.artwork === 'string' ? item.artwork.trim() : '',
      url: typeof item.url === 'string' ? item.url.trim() : undefined,
      release_date: typeof item.release_date === 'string' ? item.release_date.trim() : undefined,
      preview_url: previewUrl,
    });
  }

  return result;
}

function normalizeLabelKey(track: LiveChartQuizTrack): string {
  return `${track.title.trim().toLowerCase()}::${track.artist.trim().toLowerCase()}`;
}

function shuffleWithRng<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function buildChartQuizRound(
  tracks: LiveChartQuizTrack[],
  recentTargetIds: string[],
  rng: () => number = Math.random,
): ChartQuizRound | null {
  const uniqueTracks = filterPlayableChartTracks(tracks);
  if (uniqueTracks.length < 4) return null;

  const recentSet = new Set(recentTargetIds);
  const unseenPool = uniqueTracks.filter((t) => !recentSet.has(t.id));
  const targetPool = unseenPool.length > 0 ? unseenPool : uniqueTracks;
  const target = targetPool[Math.floor(rng() * targetPool.length)];
  const targetLabelKey = normalizeLabelKey(target);

  const distinctCandidates = shuffleWithRng(
    uniqueTracks.filter((t) => t.id !== target.id && normalizeLabelKey(t) !== targetLabelKey),
    rng,
  );
  const fallbackCandidates = shuffleWithRng(
    uniqueTracks.filter((t) => t.id !== target.id),
    rng,
  );

  const distractors: LiveChartQuizTrack[] = [];
  const usedIds = new Set<string>([target.id]);
  const usedLabels = new Set<string>([targetLabelKey]);

  for (const cand of distinctCandidates) {
    if (distractors.length >= 3) break;
    const key = normalizeLabelKey(cand);
    if (usedIds.has(cand.id) || usedLabels.has(key)) continue;
    usedIds.add(cand.id);
    usedLabels.add(key);
    distractors.push(cand);
  }

  for (const cand of fallbackCandidates) {
    if (distractors.length >= 3) break;
    if (usedIds.has(cand.id)) continue;
    usedIds.add(cand.id);
    distractors.push(cand);
  }

  if (distractors.length < 3) return null;

  return {
    target,
    options: shuffleWithRng([target, ...distractors], rng),
  };
}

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

export function loadQuizStreak(todayKst: string = getKstDateKey()): QuizStreakState {
  try {
    const raw = localStorage.getItem(DAILY_QUIZ_STREAK_STORAGE_KEY);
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

export function saveQuizStreak(state: QuizStreakState): void {
  try {
    localStorage.setItem(DAILY_QUIZ_STREAK_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function loadChartQuizBest(): number {
  try {
    const raw = Number(localStorage.getItem(CHART_QUIZ_BEST_STORAGE_KEY) || '0');
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
  } catch {
    return 0;
  }
}

export function saveChartQuizBest(best: number): void {
  try {
    localStorage.setItem(CHART_QUIZ_BEST_STORAGE_KEY, String(Math.max(0, Math.floor(best))));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

export function incrementChartDailyProgress(
  prev: ChartDailyProgress | null,
  todayKst: string,
): ChartDailyProgress {
  if (prev && prev.kstDate === todayKst) {
    return { kstDate: todayKst, correctCount: Math.max(0, Math.floor(prev.correctCount)) + 1 };
  }
  return { kstDate: todayKst, correctCount: 1 };
}

export function loadChartDailyProgress(todayKst: string = getKstDateKey()): ChartDailyProgress {
  try {
    const raw = localStorage.getItem(CHART_QUIZ_DAILY_STORAGE_KEY);
    if (!raw) return { kstDate: todayKst, correctCount: 0 };
    const parsed = JSON.parse(raw) as Partial<ChartDailyProgress>;
    if (parsed.kstDate !== todayKst) {
      return { kstDate: todayKst, correctCount: 0 };
    }
    const count = Number.isFinite(Number(parsed.correctCount))
      ? Math.max(0, Math.floor(Number(parsed.correctCount)))
      : 0;
    return { kstDate: todayKst, correctCount: count };
  } catch {
    return { kstDate: todayKst, correctCount: 0 };
  }
}

export function saveChartDailyProgress(state: ChartDailyProgress): void {
  try {
    localStorage.setItem(CHART_QUIZ_DAILY_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}
