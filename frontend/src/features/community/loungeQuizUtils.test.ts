import { describe, expect, it, vi } from 'vitest';
import {
  DAILY_QUIZ_STREAK_STORAGE_KEY,
  getEffectiveQuizStreak,
  getKstDateKey,
  loadQuizStreak,
  updateQuizStreak,
} from './loungeQuizUtils';

describe('loungeQuizUtils', () => {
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
