import { supabase } from '../../../shared/auth/supabaseClient';
import type {
  CanonicalRelease,
  CompileSheetResponse,
  LocalMediaQAReport,
  ParseMemoResponse,
  RiskGates,
  TargetMarket,
} from '../types/release';

const API_BASE_URL = (() => {
  const raw = (import.meta.env.VITE_API_BASE_URL || '').trim().replace(/\/+$/, '');
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  return `https://${raw}`;
})();

export function resolveApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return API_BASE_URL ? `${API_BASE_URL}${normalizedPath}` : normalizedPath;
}

function extractApiErrorMessage(errText: string, status: number): string {
  const raw = (errText || '').trim();
  if (!raw) return `HTTP ${status}`;
  try {
    const parsed = JSON.parse(raw) as { detail?: unknown; message?: unknown };
    if (typeof parsed.detail === 'string' && parsed.detail.trim()) {
      return parsed.detail.trim();
    }
    if (Array.isArray(parsed.detail) && parsed.detail.length > 0) {
      const first = parsed.detail[0] as { msg?: unknown };
      if (first && typeof first.msg === 'string' && first.msg.trim()) {
        return first.msg.trim();
      }
    }
    if (typeof parsed.message === 'string' && parsed.message.trim()) {
      return parsed.message.trim();
    }
  } catch {
    // non-JSON body
  }
  return raw;
}

async function handleJson<T>(res: Response): Promise<T> {
  if (!res.ok) {
    if (res.status === 503) {
      throw new Error('HTTP 503: 접속자가 몰려 순서대로 처리 중이에요! 잠시만 기다려 주세요.');
    }
    const errText = await res.text();
    throw new Error(extractApiErrorMessage(errText, res.status));
  }
  return res.json() as Promise<T>;
}

export async function checkHealth(): Promise<boolean> {
  try {
    const res = await fetch(resolveApiUrl('/health'));
    return res.ok;
  } catch {
    return false;
  }
}

async function buildJsonHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  try {
    const token = supabase
      ? (await supabase.auth.getSession()).data?.session?.access_token
      : undefined;
    if (token) {
      headers.Authorization = `Bearer ${token}`;
    }
  } catch {
    // proceed unauthenticated if session lookup fails
  }
  return headers;
}

export async function parseMemo(payload: {
  raw_memo: string;
  lyrics_files: Record<string, string>;
  target_market: TargetMarket;
  risk_gates: RiskGates;
  use_llm?: boolean;
  force_llm?: boolean;
}): Promise<ParseMemoResponse> {
  const res = await fetch(resolveApiUrl('/api/parse-memo'), {
    method: 'POST',
    headers: await buildJsonHeaders(),
    body: JSON.stringify({
      ...payload,
      use_llm: payload.use_llm ?? true,
      force_llm: payload.force_llm ?? false,
    }),
  });
  return handleJson<ParseMemoResponse>(res);
}

export async function compileSheet(payload: {
  release: CanonicalRelease;
  target_market: TargetMarket;
  preset_id?: string | null;
  template_base64?: string | null;
  template_filename?: string | null;
  column_overrides?: Record<string, string>;
  cell_overrides?: Record<string, string>;
  media_report?: LocalMediaQAReport | null;
}): Promise<CompileSheetResponse> {
  const res = await fetch(resolveApiUrl('/api/compile-sheet'), {
    method: 'POST',
    headers: await buildJsonHeaders(),
    body: JSON.stringify(payload),
  });
  return handleJson<CompileSheetResponse>(res);
}

export interface TemplateClassificationItem {
  filename: string;
  file_format: 'xlsx' | 'csv' | 'docx';
  role: 'TARGET_TEMPLATE' | 'EXAMPLE_TEMPLATE' | 'SOURCE_SHEET' | 'UNKNOWN';
  empty_ratio: number;
  slot_count: number;
  has_example_marker: boolean;
  confidence: number;
  reason: string;
}

export async function classifyTemplates(
  templates: Array<{ filename: string; base64: string }>
): Promise<TemplateClassificationItem[]> {
  const res = await fetch(resolveApiUrl('/api/classify-templates'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templates }),
  });
  const data = await handleJson<{ results: TemplateClassificationItem[] }>(res);
  return data.results;
}

export async function exportFile(
  kind: 'xlsx' | 'docx' | 'csv' | 'zip' | 'ddex-zip' | 'royalty-seed-csv',
  payload: {
    release: CanonicalRelease;
    target_market: TargetMarket;
    preset_id?: string | null;
    template_base64?: string | null;
    template_filename?: string | null;
    column_overrides?: Record<string, string>;
    cell_overrides?: Record<string, string>;
    media_report?: LocalMediaQAReport | null;
  }
): Promise<Blob> {
  const res = await fetch(resolveApiUrl(`/api/export/${kind}`), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(extractApiErrorMessage(await res.text(), res.status));
  }
  return res.blob();
}
