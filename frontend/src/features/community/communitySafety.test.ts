import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkContentSafety,
  checkRateLimit,
  isAllowedCommunityMediaUrl,
  recordRateLimitHit,
} from './communitySafety';

describe('communitySafety', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
      },
    });
  });

  it('blocks Korean/English profanity, obfuscations, and sexual vulgarities', () => {
    expect(checkContentSafety('시발 이거 믹싱 왜 이럼').ok).toBe(false);
    expect(checkContentSafety('씨.발123 장난하나').ok).toBe(false);
    expect(checkContentSafety('완전 병신 같네').ok).toBe(false);
    expect(checkContentSafety('보지 자지 도배').ok).toBe(false);
    expect(checkContentSafety('좆같네 진짜').ok).toBe(false);
    expect(checkContentSafety('what the fuck is this mix').ok).toBe(false);
  });

  it('allows normal Korean music discussions without false positives', () => {
    expect(checkContentSafety('후렴 보컬 한번 들어보지 않으실래요?').ok).toBe(true);
    expect(checkContentSafety('이 장르 믹싱은 아직 해보지 않아서 의견 구합니다.').ok).toBe(true);
    expect(checkContentSafety('저역대 킥이랑 베이스 밸런스 체크 부탁드려요!').ok).toBe(true);
  });

  it('blocks excessive repeated-character spam', () => {
    expect(checkContentSafety('아아아아아아아아아아아아').ok).toBe(false);
    expect(checkContentSafety('ㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋㅋ').ok).toBe(false);
  });

  it('enforces cooldown, burst cap, and duplicate prevention', () => {
    const t0 = 1_700_000_000_000;
    expect(checkRateLimit('post', '첫 트랙 피드백 부탁드려요', t0).ok).toBe(true);
    recordRateLimitHit('post', '첫 트랙 피드백 부탁드려요', t0);

    // 10s later -> blocked by 30s cooldown
    const tooSoon = checkRateLimit('post', '두번째 다른 글', t0 + 10_000);
    expect(tooSoon.ok).toBe(false);

    // 40s later with identical content -> blocked by duplicate rule
    const dup = checkRateLimit('post', '첫 트랙 피드백 부탁드려요', t0 + 40_000);
    expect(dup.ok).toBe(false);

    // 40s later with different content -> allowed
    expect(checkRateLimit('post', '새로운 트랙 v2 올립니다', t0 + 40_000).ok).toBe(true);
  });

  it('allows only YouTube and SoundCloud http(s) URLs', () => {
    expect(isAllowedCommunityMediaUrl('https://soundcloud.com/artist/track')).toBe(true);
    expect(isAllowedCommunityMediaUrl('https://on.soundcloud.com/abc123')).toBe(true);
    expect(isAllowedCommunityMediaUrl('https://www.youtube.com/watch?v=abc123')).toBe(true);
    expect(isAllowedCommunityMediaUrl('https://youtu.be/abc123')).toBe(true);
    expect(isAllowedCommunityMediaUrl('javascript:alert(1)')).toBe(false);
    expect(isAllowedCommunityMediaUrl('https://evil-site.example.com/file.mp3')).toBe(false);
  });
});
