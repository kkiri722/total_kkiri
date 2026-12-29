import type { SupportDeepLink } from './supportBotQuickData';

export type SupportMessageStatus =
  | 'local_quick'
  | 'answered_parsed'
  | 'answered_llm'
  | 'answered_fallback'
  | 'out_of_scope'
  | 'security_refusal'
  | 'quota_exceeded'
  | 'error';

export interface SupportChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  status?: SupportMessageStatus;
  deepLinks?: SupportDeepLink[];
  showLegalNotice?: boolean;
  suggestedQuestions?: string[];
  usedLlm?: boolean;
  createdAt: string;
}

interface StoredThreadPayload {
  kstDate: string;
  messages: SupportChatMessage[];
}

const LEGACY_STORAGE_PREFIX = 'kkiri_support_chat_v1:';
const STORAGE_PREFIX = 'kkiri_support_chat_v2:';
const MAX_STORED_MESSAGES = 30;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_TEXT_LEN = 300;

export function getKstDateString(now: Date = new Date()): string {
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000;
  return new Date(kstMs).toISOString().slice(0, 10);
}

function storageKey(userId: string): string {
  return `${STORAGE_PREFIX}${userId}`;
}

export function loadDailySupportMessages(
  userId: string | null | undefined,
  now: Date = new Date(),
): SupportChatMessage[] {
  if (!userId) return [];
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const key = storageKey(userId);
    // Discard stale pre-launch v1 daily chat logs so users never see old cached Beta replies
    window.localStorage.removeItem(`${LEGACY_STORAGE_PREFIX}${userId}`);
    const raw = window.localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as Partial<StoredThreadPayload> | null;
    if (!parsed || typeof parsed !== 'object') return [];
    if (parsed.kstDate !== getKstDateString(now) || !Array.isArray(parsed.messages)) {
      window.localStorage.removeItem(key);
      return [];
    }
    return parsed.messages.filter(
      (m): m is SupportChatMessage =>
        Boolean(m) &&
        (m.role === 'user' || m.role === 'assistant') &&
        typeof m.text === 'string' &&
        typeof m.id === 'string',
    );
  } catch {
    return [];
  }
}

export function saveDailySupportMessages(
  userId: string | null | undefined,
  messages: SupportChatMessage[],
  now: Date = new Date(),
): void {
  if (!userId) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const payload: StoredThreadPayload = {
      kstDate: getKstDateString(now),
      messages: messages.slice(-MAX_STORED_MESSAGES),
    };
    window.localStorage.setItem(storageKey(userId), JSON.stringify(payload));
  } catch {
    // Ignore private-mode / quota storage errors
  }
}

export function clearSupportMessages(userId: string | null | undefined): void {
  if (!userId) return;
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(storageKey(userId));
  } catch {
    // Ignore
  }
}

export function clearAllSupportMessages(): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const keys: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && (k.startsWith(STORAGE_PREFIX) || k.startsWith(LEGACY_STORAGE_PREFIX))) {
        keys.push(k);
      }
    }
    for (const k of keys) {
      window.localStorage.removeItem(k);
    }
  } catch {
    // Ignore
  }
}

export function buildRequestHistory(
  messages: SupportChatMessage[],
): Array<{ role: 'user' | 'assistant'; text: string }> {
  return messages
    .filter(
      (m) =>
        (m.role === 'user' || m.role === 'assistant') &&
        m.status !== 'error' &&
        m.status !== 'quota_exceeded' &&
        m.text.trim().length > 0,
    )
    .slice(-MAX_HISTORY_TURNS)
    .map((m) => ({
      role: m.role,
      text: m.text.trim().slice(0, MAX_HISTORY_TEXT_LEN),
    }));
}
