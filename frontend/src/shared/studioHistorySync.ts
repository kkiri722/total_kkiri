export interface HistoryEntryLike {
  id: string;
  cloudId?: string | number | null;
  createdAt?: string;
  dateLabel?: string;
  timestamp?: string;
  data?: {
    file_name?: string;
    is_sample?: boolean;
    detected_genre?: string;
    genre?: string;
    dual_scores?: {
      genre_score?: number;
      global_score?: number;
    };
    dual_brain?: {
      final_hit_score?: number;
    };
  };
}

function getEntryScore(entry: HistoryEntryLike): number | null {
  const raw =
    entry?.data?.dual_scores?.genre_score ??
    entry?.data?.dual_brain?.final_hit_score;
  const num = Number(raw);
  return Number.isFinite(num) ? num : null;
}

export function mergeLocalAndCloudHistory<T extends HistoryEntryLike>(
  localItems: T[],
  cloudItems: T[],
  maxItems = 20
): { merged: T[]; toUpload: T[] } {
  const cleanCloud = Array.isArray(cloudItems)
    ? cloudItems.filter((item) => item?.data && !item.data.is_sample)
    : [];

  const unsyncedLocal = Array.isArray(localItems)
    ? localItems.filter(
        (item) =>
          item &&
          !item.cloudId &&
          String(item.id || '').startsWith('local_') &&
          item.data &&
          !item.data.is_sample
      )
    : [];

  const isAlreadyInCloud = (localItem: T): boolean => {
    const localName = String(localItem.data?.file_name || '').trim();
    const localScore = getEntryScore(localItem);
    return cleanCloud.some((cloudItem) => {
      if (
        localItem.createdAt &&
        cloudItem.createdAt &&
        localItem.createdAt === cloudItem.createdAt
      ) {
        return true;
      }
      const cloudName = String(cloudItem.data?.file_name || '').trim();
      if (!localName || localName !== cloudName) return false;
      const cloudScore = getEntryScore(cloudItem);
      if (localScore === null || cloudScore === null) return true;
      return Math.abs(localScore - cloudScore) < 0.1;
    });
  };

  const toUpload: T[] = [];
  const seenLocalKeys = new Set<string>();
  for (const item of unsyncedLocal) {
    if (isAlreadyInCloud(item)) continue;
    const dedupKey = `${item.data?.file_name || ''}::${getEntryScore(item) ?? 'na'}`;
    if (seenLocalKeys.has(dedupKey)) continue;
    seenLocalKeys.add(dedupKey);
    toUpload.push(item);
  }

  const merged = [...toUpload, ...cleanCloud].slice(0, maxItems);
  return { merged, toUpload };
}

export function buildSafeLyricsFilename(lyricsText: string): string {
  const lines = String(lyricsText || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const sectionTagRe =
    /^[\[\(]\s*(?:verse|chorus|pre-?chorus|post-?chorus|bridge|hook|intro|outro|interlude|rap|refrain|drop|coda|solo|\d+절|후렴구?|간주|브릿지|브리지|인트로|아웃트로)[^\]\)]*[\]\)]$/i;

  const firstContentLine =
    lines.find((line) => !sectionTagRe.test(line)) || lines[0] || '';

  const sanitized = firstContentLine
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '')
    .replace(/[\[\]().,!?'"`~@#$%^&*+=]+/g, ' ')
    .replace(/\s+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24)
    .replace(/_+$/g, '');

  const base = sanitized || '가사';
  return `${base}_lyrics.txt`;
}

const STANDALONE_HIDDEN_MISSIONS = new Set([
  'community_activity',
  'release_compile',
  'daily_quiz',
]);

export function filterMissionsForAppMode<
  T extends { key: string; app_supported?: boolean },
>(missions: T[], isStandaloneApp: boolean): T[] {
  if (!Array.isArray(missions)) return [];
  if (!isStandaloneApp) return missions;
  return missions.filter(
    (m) => m.app_supported !== false && !STANDALONE_HIDDEN_MISSIONS.has(m.key)
  );
}
