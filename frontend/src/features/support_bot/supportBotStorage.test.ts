// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildRequestHistory,
  clearAllSupportMessages,
  getKstDateString,
  loadDailySupportMessages,
  saveDailySupportMessages,
  type SupportChatMessage,
} from './supportBotStorage';

describe('supportBotStorage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('formats KST dates correctly across UTC midnight boundary', () => {
    // 2026-12-23 15:30:00Z === 2026-12-24 00:30:00 KST
    expect(getKstDateString(new Date('2026-12-23T15:30:00Z'))).toBe('2026-12-24');
    // 2026-12-23 14:59:59Z === 2026-12-23 23:59:59 KST
    expect(getKstDateString(new Date('2026-12-23T14:59:59Z'))).toBe('2026-12-23');
  });

  it('persists messages for same KST day and expires automatically next KST day', () => {
    const day1 = new Date('2026-12-24T01:00:00Z');
    const day2 = new Date('2026-12-24T15:05:00Z'); // 2026-12-25 00:05 KST
    const sample: SupportChatMessage[] = [
      { id: '1', role: 'user', text: '내 이름이 고대윤인데', createdAt: day1.toISOString() },
      { id: '2', role: 'assistant', text: '반가워요!', status: 'answered_llm', createdAt: day1.toISOString() },
    ];

    saveDailySupportMessages('user-a', sample, day1);
    expect(loadDailySupportMessages('user-a', day1)).toHaveLength(2);
    expect(loadDailySupportMessages('user-b', day1)).toHaveLength(0);
    // Next KST day auto-clears stored conversation
    expect(loadDailySupportMessages('user-a', day2)).toHaveLength(0);
  });

  it('clears all accounts chat logs on sign-out wipe', () => {
    const now = new Date('2026-12-24T02:00:00Z');
    saveDailySupportMessages('user-a', [
      { id: '1', role: 'user', text: '비밀', createdAt: now.toISOString() },
    ], now);
    saveDailySupportMessages('user-b', [
      { id: '2', role: 'user', text: '대화', createdAt: now.toISOString() },
    ], now);

    clearAllSupportMessages();
    expect(loadDailySupportMessages('user-a', now)).toHaveLength(0);
    expect(loadDailySupportMessages('user-b', now)).toHaveLength(0);
  });

  it('slices history to last 6 non-error turns and truncates to 300 chars', () => {
    const longText = '가'.repeat(450);
    const msgs: SupportChatMessage[] = Array.from({ length: 8 }, (_, idx) => ({
      id: String(idx),
      role: idx % 2 === 0 ? 'user' : 'assistant',
      text: idx === 7 ? longText : `msg-${idx}`,
      status: idx === 3 ? 'error' : 'answered_llm',
      createdAt: new Date().toISOString(),
    }));

    const history = buildRequestHistory(msgs);
    expect(history).toHaveLength(6);
    expect(history.some((h) => h.text === 'msg-3')).toBe(false);
    expect(history[history.length - 1].text.length).toBe(300);
  });

  it('ignores and deletes legacy v1 cached daily chat messages', () => {
    const now = new Date('2026-12-29T03:00:00Z');
    const legacyKey = 'kkiri_support_chat_v1:user-legacy';
    localStorage.setItem(
      legacyKey,
      JSON.stringify({
        kstDate: getKstDateString(now),
        messages: [{ id: 'old-1', role: 'assistant', text: '이전 베타 답변', createdAt: now.toISOString() }],
      }),
    );

    expect(loadDailySupportMessages('user-legacy', now)).toHaveLength(0);
    expect(localStorage.getItem(legacyKey)).toBeNull();
  });
});
