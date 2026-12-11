import { lazy, type ComponentType } from 'react';

const RELOAD_STORAGE_KEY = 'kkiri_chunk_reload_at';
const RELOAD_COOLDOWN_MS = 15_000;

export function isChunkLoadError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err || '');
  return (
    /Failed to fetch dynamically imported module/i.test(msg) ||
    /Importing a module script failed/i.test(msg) ||
    /error loading dynamically imported module/i.test(msg) ||
    /Loading chunk [\d]+ failed/i.test(msg) ||
    /ChunkLoadError/i.test(msg)
  );
}

export function reloadOnceForChunkError(): boolean {
  try {
    const now = Date.now();
    const prev = Number(sessionStorage.getItem(RELOAD_STORAGE_KEY) || '0');
    if (Number.isFinite(prev) && now - prev < RELOAD_COOLDOWN_MS) {
      return false;
    }
    sessionStorage.setItem(RELOAD_STORAGE_KEY, String(now));
    window.location.reload();
    return true;
  } catch {
    window.location.reload();
    return true;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>,
) {
  return lazy(async () => {
    try {
      return await factory();
    } catch (err) {
      if (isChunkLoadError(err) && reloadOnceForChunkError()) {
        // Keep Suspense pending while browser reloads to fetch fresh deployment manifest.
        return new Promise<{ default: T }>(() => {});
      }
      throw err;
    }
  });
}
