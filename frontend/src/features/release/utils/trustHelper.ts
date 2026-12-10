const HEADER_FP_STORAGE_KEY = 'kkiri_header_fingerprints_v1';

const TRUST_WARNING_LABELS: Record<string, string> = {
  empty_value: '값이 비어 있어 직접 입력이 필요합니다.',
  empty_or_missing: '원문에서 찾지 못해 직접 확인·입력이 필요합니다.',
  credit_too_long_maybe_intro_or_lyrics:
    '크레딧 길이가 80자를 초과해 소개글이나 가사 혼입이 의심됩니다.',
  multiline_in_single_credit_field:
    '단일 크레딧 칸에 여러 줄이 들어갔습니다. 확인해 주세요.',
  lyrics_too_short: '가사가 4줄 미만으로 짧습니다. 누락된 절이 없는지 확인하세요.',
  looks_like_credits_not_lyrics:
    '가사 내 콜론(:) 줄 비율이 높아 크레딧이 잘못 들어갔을 수 있습니다.',
  invalid_isrc_format: 'ISRC 표준 형식(예: KRABC2600001)과 다릅니다.',
  title_too_long: '곡명이 100자를 초과해 다른 문장이 섞였을 수 있습니다.',
  url_detected_in_title: '곡명에 URL이 포함되어 있습니다.',
  audio_extension_left_in_title: '곡명에 오디오 파일 확장자(.wav 등)가 남아 있습니다.',
  inferred_or_medium_confidence: '추정·자동 추론된 값입니다. 맞는지 가볍게 확인해 주세요.',
  low_confidence: '신뢰도가 낮아 직접 확인이 필요합니다.',
};

export function formatTrustWarning(code: string): string {
  if (code.startsWith('track_count_mismatch')) {
    return '파싱된 트랙 수와 폴더 내 음원 파일 수가 다릅니다.';
  }
  return TRUST_WARNING_LABELS[code] || code;
}

export function formatTrustWarningsText(warnings?: string[] | null): string {
  if (!warnings || warnings.length === 0) return '';
  return warnings.map(formatTrustWarning).join(' · ');
}

export function loadLocalHeaderOverrides(fingerprint: string): Record<string, string> {
  if (!fingerprint) return {};
  try {
    const raw = localStorage.getItem(HEADER_FP_STORAGE_KEY);
    if (!raw) return {};
    const store = JSON.parse(raw) as Record<string, Record<string, string>>;
    return store[fingerprint] || {};
  } catch {
    return {};
  }
}

export function saveLocalHeaderOverrides(
  fingerprint: string,
  overrides: Record<string, string>
): void {
  if (!fingerprint || Object.keys(overrides).length === 0) return;
  try {
    const raw = localStorage.getItem(HEADER_FP_STORAGE_KEY);
    const store = raw ? (JSON.parse(raw) as Record<string, Record<string, string>>) : {};
    store[fingerprint] = { ...(store[fingerprint] || {}), ...overrides };
    localStorage.setItem(HEADER_FP_STORAGE_KEY, JSON.stringify(store));
  } catch {
    // ignore storage quota errors
  }
}
