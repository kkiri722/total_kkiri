import { describe, expect, it, vi } from 'vitest';
import {
  buildChartQuizRound,
  DAILY_QUIZ_STREAK_STORAGE_KEY,
  filterPlayableChartTracks,
  getEffectiveQuizStreak,
  getKstDateKey,
  incrementChartDailyProgress,
  loadQuizStreak,
  updateQuizStreak,
  type LiveChartQuizTrack,
} from './loungeQuizUtils';

function makeTrack(idx: number, overrides: Partial<LiveChartQuizTrack> = {}): LiveChartQuizTrack {
  return {
    rank: idx,
    id: `t-${idx}`,
    title: `Song ${idx}`,
    artist: `Artist ${idx}`,
    genre: 'K-Pop',
    artwork: `https://example.com/${idx}.jpg`,
    preview_url: `https://example.com/${idx}.m4a`,
    ...overrides,
  };
}

describe('loungeQuizUtils', () => {
  it('filters out tracks missing required fields or preview_url and deduplicates IDs', () => {
    const tracks = filterPlayableChartTracks([
      makeTrack(1),
      makeTrack(1),
      { id: 'x', title: 'No Preview', artist: 'A', artwork: '', preview_url: '   ' },
      { id: 'y', title: '', artist: 'B', artwork: '', preview_url: 'https://example.com/y.m4a' },
      null,
      makeTrack(2),
    ]);

    expect(tracks.map((t) => t.id)).toEqual(['t-1', 't-2']);
  });

  it('builds a 4-option round containing target, avoids recent targets, and resets when exhausted', () => {
    const pool = [makeTrack(1), makeTrack(2), makeTrack(3), makeTrack(4)];
    const round = buildChartQuizRound(pool, ['t-1', 't-2', 't-3'], () => 0);

    expect(round).not.toBeNull();
    expect(round!.target.id).toBe('t-4');
    expect(round!.options).toHaveLength(4);
    expect(new Set(round!.options.map((o) => o.id)).size).toBe(4);
    expect(round!.options.some((o) => o.id === round!.target.id)).toBe(true);

    // Exhausted recent list should reset cleanly instead of returning null
    const resetRound = buildChartQuizRound(pool, ['t-1', 't-2', 't-3', 't-4'], () => 0.25);
    expect(resetRound).not.toBeNull();
    expect(resetRound!.options).toHaveLength(4);

    // Too few tracks returns null
    expect(buildChartQuizRound(pool.slice(0, 3), [])).toBeNull();
  });

  it('computes KST date keys and updates consecutive daily quiz streaks idempotently', () => {
    // 2026-12-26T15:30:00Z === 2026-12-27 00:30 KST
    expect(getKstDateKey(new Date('2026-12-26T15:30:00Z'))).toBe('2026-12-27');

    const first = updateQuizStreak({ lastPassedKstDate: null, streak: 0 }, '2026-12-27');
    expect(first).toEqual({ lastPassedKstDate: '2026-12-27', streak: 1 });

    // Same day pass is idempotent
    expect(updateQuizStreak(first, '2026-12-27')).toEqual(first);

    // Next day increments
    const second = updateQuizStreak(first, '2026-12-28');
    expect(second).toEqual({ lastPassedKstDate: '2026-12-28', streak: 2 });

    // Gap resets to 1
    const reset = updateQuizStreak(second, '2026-12-30');
    expect(reset).toEqual({ lastPassedKstDate: '2026-12-30', streak: 1 });
  });

  it('tracks KST daily chart quiz correct counts and resets on the next day', () => {
    const first = incrementChartDailyProgress(null, '2026-12-27');
    expect(first).toEqual({ kstDate: '2026-12-27', correctCount: 1 });

    const second = incrementChartDailyProgress(first, '2026-12-27');
    const third = incrementChartDailyProgress(second, '2026-12-27');
    expect(third).toEqual({ kstDate: '2026-12-27', correctCount: 3 });

    const nextDay = incrementChartDailyProgress(third, '2026-12-28');
    expect(nextDay).toEqual({ kstDate: '2026-12-28', correctCount: 1 });
  });

  it('expires broken streaks older than yesterday in KST', () => {
    expect(
      getEffectiveQuizStreak({ lastPassedKstDate: '2026-12-27', streak: 4 }, '2026-12-27'),
    ).toBe(4);
    expect(
      getEffectiveQuizStreak({ lastPassedKstDate: '2026-12-27', streak: 4 }, '2026-12-28'),
    ).toBe(4);
    expect(
      getEffectiveQuizStreak({ lastPassedKstDate: '2026-12-27', streak: 4 }, '2026-12-29'),
    ).toBe(0);
    expect(getEffectiveQuizStreak({ lastPassedKstDate: null, streak: 3 }, '2026-12-27')).toBe(0);

    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });
    try {
      localStorage.setItem(
        DAILY_QUIZ_STREAK_STORAGE_KEY,
        JSON.stringify({ lastPassedKstDate: '2026-12-20', streak: 5 }),
      );
      expect(loadQuizStreak('2026-12-27')).toEqual({ lastPassedKstDate: null, streak: 0 });
      expect(loadQuizStreak('2026-12-21')).toEqual({ lastPassedKstDate: '2026-12-20', streak: 5 });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
