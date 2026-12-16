import { beforeEach, describe, expect, it } from 'vitest';
import {
  checkContentSafety,
  checkRateLimit,
  extractLinkHostname,
  isAllowedCommunityMediaUrl,
  isEditedRecord,
  isTrustedCommunityLink,
  recordRateLimitHit,
  splitTextWithLinks,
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

  it('extracts safe http(s) and www links while blocking unsafe schemes and preserving trailing punctuation', () => {
    expect(splitTextWithLinks('그냥 일반 댓글입니다.')).toEqual([
      { type: 'text', value: '그냥 일반 댓글입니다.' },
    ]);

    expect(
      splitTextWithLinks('참고 링크: https://youtu.be/abc123, 그리고 www.soundcloud.com/artist/demo!'),
    ).toEqual([
      { type: 'text', value: '참고 링크: ' },
      { type: 'link', label: 'https://youtu.be/abc123', href: 'https://youtu.be/abc123' },
      { type: 'text', value: ', 그리고 ' },
      {
        type: 'link',
        label: 'www.soundcloud.com/artist/demo',
        href: 'https://www.soundcloud.com/artist/demo',
      },
      { type: 'text', value: '!' },
    ]);

    // Balances parentheses inside URL while stripping surrounding closing paren
    expect(splitTextWithLinks('(https://en.wikipedia.org/wiki/Audio_(sound)) 들어보세요')).toEqual([
      { type: 'text', value: '(' },
      {
        type: 'link',
        label: 'https://en.wikipedia.org/wiki/Audio_(sound)',
        href: 'https://en.wikipedia.org/wiki/Audio_(sound)',
      },
      { type: 'text', value: ') 들어보세요' },
    ]);

    // Korean text immediately following URL must not be eaten into the link
    expect(splitTextWithLinks('https://kkiriplug.com여기보세요')).toEqual([
      { type: 'link', label: 'https://kkiriplug.com', href: 'https://kkiriplug.com/' },
      { type: 'text', value: '여기보세요' },
    ]);

    // Unsafe schemes remain plain text
    expect(splitTextWithLinks('javascript:alert(1) data:text/html,<script>')).toEqual([
      { type: 'text', value: 'javascript:alert(1) data:text/html,<script>' },
    ]);
  });

  it('detects edited posts and comments from edited_at or updated_at delta', () => {
    expect(isEditedRecord('2026-12-16T01:00:00Z', null, '2026-12-16T01:00:01Z')).toBe(false);
    expect(isEditedRecord('2026-12-16T01:00:00Z', '2026-12-16T01:00:02Z', null)).toBe(true);
    expect(isEditedRecord('2026-12-16T01:00:00Z', null, '2026-12-16T01:01:00Z')).toBe(true);
  });

  it('blocks Korean RRN and mobile phone numbers while allowing normal music metadata', () => {
    expect(checkContentSafety('연락처 010-1234-5678로 주세요').ok).toBe(false);
    expect(checkContentSafety('전화 010 9876 5432 카톡 가능').ok).toBe(false);
    expect(checkContentSafety('01012345678 급구').ok).toBe(false);
    expect(checkContentSafety('주민번호 990101-1234567 확인').ok).toBe(false);

    expect(checkContentSafety('BPM 128, 2026-12-16 녹음본 (01:23 후렴)').ok).toBe(true);
    expect(checkContentSafety('https://open.spotify.com/track/010123456').ok).toBe(true);
  });

  it('rejects userinfo spoofing and IP literals and distinguishes trusted vs external domains', () => {
    expect(splitTextWithLinks('피싱 주의 https://youtube.com@evil-phishing.com/watch')).toEqual([
      { type: 'text', value: '피싱 주의 https://youtube.com@evil-phishing.com/watch' },
    ]);
    expect(splitTextWithLinks('내부 주소 http://192.168.0.1/test 확인')).toEqual([
      { type: 'text', value: '내부 주소 http://192.168.0.1/test 확인' },
    ]);

    expect(isTrustedCommunityLink('https://open.spotify.com/track/abc')).toBe(true);
    expect(isTrustedCommunityLink('https://www.kkiriplug.com/studio')).toBe(true);
    expect(isTrustedCommunityLink('https://youtube.com.evil.com/watch')).toBe(false);
    expect(isTrustedCommunityLink('https://unknown-site.xyz/download.zip')).toBe(false);
    expect(extractLinkHostname('https://Unknown-Site.xyz/a')).toBe('unknown-site.xyz');
  });
});
