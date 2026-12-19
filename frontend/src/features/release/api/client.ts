import type {
  CanonicalRelease,
  CompileSheetResponse,
  LocalMediaQAReport,
  ParseMemoResponse,
  PresetItem,
  QAIssue,
  QASummary,
  RiskGates,
  TargetMarket,
  TemplateInspection,
  WebPortalCopyCardsResponse,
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

export async function fetchPresets(): Promise<PresetItem[]> {
  const res = await fetch(resolveApiUrl('/api/presets'));
  const data = await handleJson<{ presets: PresetItem[] }>(res);
  return data.presets;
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...payload,
      use_llm: payload.use_llm ?? true,
      force_llm: payload.force_llm ?? false,
    }),
  });
  return handleJson<ParseMemoResponse>(res);
}

export async function validateRelease(payload: {
  release: CanonicalRelease;
  target_market: TargetMarket;
  media_report?: LocalMediaQAReport | null;
}): Promise<{ qa_issues: QAIssue[]; qa_summary: QASummary }> {
  const res = await fetch(resolveApiUrl('/api/validate'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<{ qa_issues: QAIssue[]; qa_summary: QASummary }>(res);
}

export async function inspectTemplate(opts: {
  file?: File;
  presetId?: string;
}): Promise<TemplateInspection> {
  if (opts.file) {
    const form = new FormData();
    form.append('file', opts.file);
    const res = await fetch(resolveApiUrl('/api/inspect-template'), {
      method: 'POST',
      body: form,
    });
    return handleJson<TemplateInspection>(res);
  }
  const pid = encodeURIComponent(opts.presetId || 'standard');
  const res = await fetch(resolveApiUrl(`/api/inspect-template?preset_id=${pid}`), {
    method: 'POST',
  });
  return handleJson<TemplateInspection>(res);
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
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<CompileSheetResponse>(res);
}

export async function fetchWebPortalCards(payload: {
  release: CanonicalRelease;
  target_market: TargetMarket;
}): Promise<WebPortalCopyCardsResponse> {
  const res = await fetch(resolveApiUrl('/api/web-portal-cards'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return handleJson<WebPortalCopyCardsResponse>(res);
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

export async function exportBatchZip(payload: {
  release: CanonicalRelease;
  target_market: TargetMarket;
  templates: Array<{ filename: string; base64: string }>;
  media_report?: LocalMediaQAReport | null;
}): Promise<Blob> {
  const res = await fetch(resolveApiUrl('/api/export/batch-zip'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(extractApiErrorMessage(await res.text(), res.status));
  }
  return res.blob();
}
