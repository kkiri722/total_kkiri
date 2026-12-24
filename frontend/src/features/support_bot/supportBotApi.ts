import { resolveApiUrl } from '../release/api/client';
import { getFreshAccessToken } from '../../shared/auth/supabaseClient';
import type { SupportDeepLink } from './supportBotQuickData';
import type { SupportMessageStatus } from './supportBotStorage';

export interface SupportQuotaInfo {
  used: number;
  limit: number;
  remaining: number;
  reset_at_kst: string;
}

export interface SupportChatApiResponse {
  status: Exclude<SupportMessageStatus, 'local_quick' | 'error'>;
  answer: string;
  cited_doc_ids: string[];
  deep_links: SupportDeepLink[];
  show_legal_notice: boolean;
  used_llm: boolean;
  quota: SupportQuotaInfo;
  suggested_questions?: string[];
}

export class SupportApiError extends Error {
  status: number;
  code: string;
  quota?: SupportQuotaInfo;
  deepLinks?: SupportDeepLink[];

  constructor(
    message: string,
    opts: {
      status: number;
      code?: string;
      quota?: SupportQuotaInfo;
      deepLinks?: SupportDeepLink[];
    },
  ) {
    super(message);
    this.status = opts.status;
    this.code = opts.code || 'SUPPORT_ERROR';
    this.quota = opts.quota;
    this.deepLinks = opts.deepLinks;
  }
}

export async function fetchSupportQuota(): Promise<SupportQuotaInfo | null> {
  const token = await getFreshAccessToken();
  if (!token) return null;
  const res = await fetch(resolveApiUrl('/api/hub/support/quota'), {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (res.status === 401) return null;
  if (!res.ok) {
    throw new Error(`HTTP ${res.status}`);
  }
  const data = (await res.json()) as { quota?: SupportQuotaInfo };
  return data.quota ?? null;
}

export async function sendSupportChat(params: {
  message: string;
  lang: 'ko' | 'en';
  history: Array<{ role: 'user' | 'assistant'; text: string }>;
}): Promise<SupportChatApiResponse> {
  const token = await getFreshAccessToken(true);
  if (!token) {
    throw new SupportApiError(
      params.lang === 'en'
        ? 'Please sign in to chat with Kkiri Manager.'
        : '로그인 후 끼리 매니저 자유 질문을 이용할 수 있어요.',
      { status: 401, code: 'SUPPORT_AUTH_REQUIRED' },
    );
  }

  const res = await fetch(resolveApiUrl('/api/hub/support/chat'), {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: params.message,
      lang: params.lang,
      history: params.history,
    }),
  });

  const payload = (await res.json().catch(() => ({}))) as Record<string, unknown>;

  if (!res.ok) {
    const detail =
      payload.detail && typeof payload.detail === 'object'
        ? (payload.detail as Record<string, unknown>)
        : payload;
    const msg =
      params.lang === 'en'
        ? String(detail.message_en || detail.message_ko || 'Request failed.')
        : String(detail.message_ko || detail.message_en || '요청을 처리하지 못했어요.');
    throw new SupportApiError(msg, {
      status: res.status,
      code: String(detail.code || 'SUPPORT_ERROR'),
      quota: detail.quota as SupportQuotaInfo | undefined,
      deepLinks: detail.deep_links as SupportDeepLink[] | undefined,
    });
  }

  return payload as unknown as SupportChatApiResponse;
}
