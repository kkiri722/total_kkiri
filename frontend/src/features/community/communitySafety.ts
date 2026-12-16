export interface SafetyCheckResult {
  ok: true;
}

export interface SafetyCheckFailure {
  ok: false;
  reason: string;
}

export type SafetyResult = SafetyCheckResult | SafetyCheckFailure;

const OBFUSCATED_PROFIT_STRIP_RE = /[\s._\-*!@#$%^&()~`+=[\]{};:'",.<>/?|\\0-9]/g;
const REPEATED_CHAR_SPAM_RE = /(.)\1{9,}/u;

// Words matched in normalized (separator/number stripped) text
const NORMALIZED_BLOCK_TERMS: string[] = [
  '시발',
  '씨발',
  '씨팔',
  '시팔',
  'ㅆㅂ',
  'ㅅㅂ',
  '병신',
  'ㅂㅅ',
  '미친놈',
  '미친년',
  '개새끼',
  '새끼',
  '지랄',
  'ㅈㄹ',
  '존나',
  'ㅈㄴ',
  '느금마',
  '느금',
  '애미뒤',
  '애비뒤',
  '꺼져',
  '닥쳐',
  '부랄',
  '불알',
  '자위',
  '성기',
  '창녀',
  '창년',
  '보빨',
  '자빨',
  '호로자식',
  '니애미',
  '니미',
  '엠창',
  'motherfucker',
  'fuck',
  'bitch',
  'cunt',
  'pussy',
  'asshole',
  'bastard',
];

// Context-sensitive or short roots matched via token-safe patterns to prevent Korean verb false positives
// (e.g. "들어보지", "해보지", "알아보지", "가지" must NEVER match)
const CONTEXT_SAFE_PATTERNS: RegExp[] = [
  /(?:^|[\s.,!?'"()])보지(?:$|[\s.,!?'"()야가을를은는도만])/u,
  /(?:^|[\s.,!?'"()])자지(?:$|[\s.,!?'"()야가을를은는도만])/u,
  /(?:^|[^가-힣a-z])(?:좆|좇|씹)(?:[가-힣a-z]*)/u,
  /(?:^|[^a-z])(?:shit|dick|cock)(?:$|[^a-z])/i,
];

const KOREAN_RRN_RE = /(?:^|[^\d])\d{6}\s*[-–—]\s*[1-4]\d{6}(?:$|[^\d])/;
const KOREAN_MOBILE_RE = /(?:^|[^\d])01[016789]\s*[-.\s]?\s*\d{3,4}\s*[-.\s]?\s*\d{4}(?:$|[^\d])/;

/** Check post or comment text for profanity, sexual vulgarity, PII, and repeated-character spam. */
export function checkContentSafety(rawText: string): SafetyResult {
  const text = String(rawText || '').trim();
  if (!text) {
    return { ok: false, reason: '내용을 입력해 주세요.' };
  }

  if (KOREAN_RRN_RE.test(text)) {
    return {
      ok: false,
      reason: '개인정보 보호를 위해 주민등록번호 등 민감한 식별 정보는 작성할 수 없습니다.',
    };
  }

  if (KOREAN_MOBILE_RE.test(text)) {
    return {
      ok: false,
      reason:
        '개인정보 보호를 위해 휴대폰 번호는 게시글·댓글에 직접 기재할 수 없습니다. (협업 연락은 SNS·오픈채팅 링크를 이용해 주세요.)',
    };
  }

  if (REPEATED_CHAR_SPAM_RE.test(text)) {
    return {
      ok: false,
      reason: '동일한 문자·기호의 과도한 반복(도배성 내용)은 등록할 수 없습니다.',
    };
  }

  const lower = text.toLowerCase();
  const normalized = lower.replace(OBFUSCATED_PROFIT_STRIP_RE, '');

  for (const term of NORMALIZED_BLOCK_TERMS) {
    if (lower.includes(term) || normalized.includes(term)) {
      return {
        ok: false,
        reason: '부적절한 비속어·욕설·성적 표현이 포함되어 있어 등록할 수 없습니다.',
      };
    }
  }

  for (const pattern of CONTEXT_SAFE_PATTERNS) {
    if (pattern.test(lower)) {
      return {
        ok: false,
        reason: '부적절한 비속어·욕설·성적 표현이 포함되어 있어 등록할 수 없습니다.',
      };
    }
  }

  return { ok: true };
}

interface RateLimitState {
  timestamps: number[];
  lastContent: string;
  lastAt: number;
}

const RATE_LIMIT_CONFIG = {
  post: {
    cooldownMs: 30_000,
    windowMs: 10 * 60_000,
    maxInWindow: 5,
    dupWindowMs: 5 * 60_000,
    label: '게시글',
  },
  comment: {
    cooldownMs: 10_000,
    windowMs: 5 * 60_000,
    maxInWindow: 10,
    dupWindowMs: 2 * 60_000,
    label: '댓글',
  },
} as const;

function getStorageKey(action: 'post' | 'comment'): string {
  return `kkiri_comm_rl_v1_${action}`;
}

function readRateLimitState(action: 'post' | 'comment'): RateLimitState {
  try {
    const raw = localStorage.getItem(getStorageKey(action));
    if (!raw) return { timestamps: [], lastContent: '', lastAt: 0 };
    const parsed = JSON.parse(raw) as Partial<RateLimitState>;
    return {
      timestamps: Array.isArray(parsed.timestamps)
        ? parsed.timestamps.filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
        : [],
      lastContent: typeof parsed.lastContent === 'string' ? parsed.lastContent : '',
      lastAt: typeof parsed.lastAt === 'number' ? parsed.lastAt : 0,
    };
  } catch {
    return { timestamps: [], lastContent: '', lastAt: 0 };
  }
}

function normalizeForDup(content: string): string {
  return content.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Check whether a community post or comment complies with flood cooldown and duplicate limits. */
export function checkRateLimit(
  action: 'post' | 'comment',
  content: string,
  now = Date.now(),
): SafetyResult {
  const cfg = RATE_LIMIT_CONFIG[action];
  const state = readRateLimitState(action);
  const recent = state.timestamps.filter((ts) => now - ts < cfg.windowMs);

  if (state.lastAt > 0 && now - state.lastAt < cfg.cooldownMs) {
    const waitSec = Math.max(1, Math.ceil((cfg.cooldownMs - (now - state.lastAt)) / 1000));
    return {
      ok: false,
      reason: `도배 방지를 위해 ${cfg.label}은 ${waitSec}초 후에 다시 작성할 수 있습니다.`,
    };
  }

  if (recent.length >= cfg.maxInWindow) {
    return {
      ok: false,
      reason: `단시간 내 너무 많은 ${cfg.label}을 작성하셨습니다. 잠시 후 다시 시도해 주세요.`,
    };
  }

  const normalized = normalizeForDup(content);
  if (normalized && state.lastContent === normalized && now - state.lastAt < cfg.dupWindowMs) {
    return {
      ok: false,
      reason: `방금 등록한 내용과 동일한 ${cfg.label}은 연속으로 올릴 수 없습니다.`,
    };
  }

  return { ok: true };
}

/** Record a successful community post/comment submission for client-side flood protection. */
export function recordRateLimitHit(
  action: 'post' | 'comment',
  content: string,
  now = Date.now(),
): void {
  const cfg = RATE_LIMIT_CONFIG[action];
  const state = readRateLimitState(action);
  const recent = state.timestamps.filter((ts) => now - ts < cfg.windowMs);
  recent.push(now);
  const next: RateLimitState = {
    timestamps: recent,
    lastContent: normalizeForDup(content),
    lastAt: now,
  };
  try {
    localStorage.setItem(getStorageKey(action), JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

const ALLOWED_MEDIA_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
  'soundcloud.com',
  'www.soundcloud.com',
  'm.soundcloud.com',
  'on.soundcloud.com',
]);

/** Allow only http(s) URLs pointing to YouTube or SoundCloud. */
export function isAllowedCommunityMediaUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (ALLOWED_MEDIA_HOSTS.has(host)) return true;
    return host.endsWith('.youtube.com') || host.endsWith('.soundcloud.com');
  } catch {
    return false;
  }
}

export type TextSegment =
  | { type: 'text'; value: string }
  | { type: 'link'; label: string; href: string };

// Match http(s)://... or www.<host>/... stopping before whitespace, quotes, angle brackets, or Hangul
const URL_TOKEN_RE = /(?:https?:\/\/|www\.[a-z0-9-]+(?:\.[a-z0-9-]+)+)[^\s<>"'\u3131-\uD79D]*/gi;
const TRAILING_PUNCT_RE = /[.,!?;:\]}'"]+$/;

function trimTrailingPunctuation(rawToken: string): { clean: string; suffix: string } {
  let clean = rawToken;
  let suffix = '';

  while (clean.length > 0) {
    const m = clean.match(TRAILING_PUNCT_RE);
    if (m) {
      const cut = m[0];
      clean = clean.slice(0, -cut.length);
      suffix = cut + suffix;
      continue;
    }
    if (clean.endsWith(')')) {
      const openCount = (clean.match(/\(/g) || []).length;
      const closeCount = (clean.match(/\)/g) || []).length;
      if (closeCount > openCount) {
        clean = clean.slice(0, -1);
        suffix = ')' + suffix;
        continue;
      }
    }
    break;
  }

  return { clean, suffix };
}

const IPV4_LITERAL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

const TRUSTED_LINK_DOMAINS = [
  'kkiriplug.com',
  'kkiri-ai.netlify.app',
  'youtube.com',
  'youtu.be',
  'soundcloud.com',
  'spotify.com',
  'music.apple.com',
  'bandcamp.com',
  'melon.com',
  'genie.co.kr',
  'bugs.co.kr',
  'music-flo.com',
  'vibe.naver.com',
  'instagram.com',
  'x.com',
  'twitter.com',
  'tiktok.com',
  'github.com',
] as const;

function toSafeHttpHref(candidate: string): string | null {
  const withScheme = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
  try {
    const parsed = new URL(withScheme);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    const host = parsed.hostname.toLowerCase();
    if (!host || !host.includes('.')) return null;
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      IPV4_LITERAL_RE.test(host) ||
      /^\[.*\]$/.test(host)
    ) {
      return null;
    }
    return parsed.href;
  } catch {
    return null;
  }
}

/** Return true when a validated http(s) URL belongs to a trusted music, official, or major social domain. */
export function isTrustedCommunityLink(href: string): boolean {
  try {
    const parsed = new URL(href);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    if (parsed.username || parsed.password) return false;
    const host = parsed.hostname.toLowerCase();
    return TRUSTED_LINK_DOMAINS.some((domain) => host === domain || host.endsWith(`.${domain}`));
  } catch {
    return false;
  }
}

/** Extract normalized lowercase hostname for external link caution dialogs. */
export function extractLinkHostname(href: string): string {
  try {
    return new URL(href).hostname.toLowerCase();
  } catch {
    return href;
  }
}

/** Split plain text into safe text/link segments so http(s) and www URLs render as clickable links. */
export function splitTextWithLinks(rawText: string): TextSegment[] {
  const text = String(rawText ?? '');
  if (!text) return [];

  const segments: TextSegment[] = [];
  let cursor = 0;
  URL_TOKEN_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = URL_TOKEN_RE.exec(text)) !== null) {
    const start = match.index;
    const rawToken = match[0];

    // Skip matches embedded inside another scheme like javascript:https://... or foowww.bar.com
    if (start > 0) {
      const prevChar = text[start - 1];
      if (/[a-z0-9:]/i.test(prevChar)) {
        continue;
      }
    }

    const { clean, suffix } = trimTrailingPunctuation(rawToken);
    const href = clean ? toSafeHttpHref(clean) : null;
    if (!href) continue;

    if (start > cursor) {
      segments.push({ type: 'text', value: text.slice(cursor, start) });
    }
    segments.push({ type: 'link', label: clean, href });
    if (suffix) {
      segments.push({ type: 'text', value: suffix });
    }
    cursor = start + rawToken.length;
  }

  if (cursor < text.length) {
    segments.push({ type: 'text', value: text.slice(cursor) });
  }

  // Merge adjacent plain text segments for cleaner rendering
  const merged: TextSegment[] = [];
  for (const seg of segments) {
    const last = merged[merged.length - 1];
    if (seg.type === 'text' && last?.type === 'text') {
      last.value += seg.value;
    } else {
      merged.push(seg);
    }
  }
  return merged;
}

/** Determine whether a community post or comment has been edited after creation. */
export function isEditedRecord(
  createdAt: string,
  editedAt?: string | null,
  updatedAt?: string | null,
): boolean {
  if (editedAt && !Number.isNaN(Date.parse(editedAt))) {
    return true;
  }
  if (!updatedAt) return false;
  const createdMs = Date.parse(createdAt);
  const updatedMs = Date.parse(updatedAt);
  if (Number.isNaN(createdMs) || Number.isNaN(updatedMs)) return false;
  return updatedMs - createdMs >= 5000;
}
