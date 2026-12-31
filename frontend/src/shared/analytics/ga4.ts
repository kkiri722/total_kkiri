declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
  }
}

function isTrackableOrigin(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return host !== 'localhost' && host !== '127.0.0.1' && !host.endsWith('.local');
}

export function trackPageView(pagePath: string, pageTitle?: string): void {
  if (!isTrackableOrigin()) return;
  const payload = {
    page_path: pagePath,
    page_title: pageTitle || document.title,
    page_location: window.location.href,
  };
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: 'page_view', ...payload });
    window.gtag?.('event', 'page_view', payload);
  } catch {
    /* ignore analytics errors */
  }
}

export type FunnelFeature =
  | 'single'
  | 'deep_coach'
  | 'mix'
  | 'master'
  | 'artwork'
  | 'cover_editor'
  | 'title_picker'
  | 'rhyme'
  | 'release';

export type FunnelStage = 'start' | 'success' | 'fail' | 'abandon';

/**
 * Zero-parameter funnel telemetry.
 * Intentionally accepts NO custom parameter object so filenames, emails,
 * lyrics, or other PII can never leak into analytics events.
 */
export function trackFunnel(feature: FunnelFeature, stage: FunnelStage): void {
  if (!isTrackableOrigin()) return;
  const eventName = `funnel_${feature}_${stage}`;
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: eventName });
    window.gtag?.('event', eventName);
  } catch {
    /* ignore analytics errors */
  }
}

export function trackEvent(
  eventName: string,
  params?: Record<string, string | number | boolean | null | undefined>,
): void {
  if (!isTrackableOrigin()) return;
  const cleanParams: Record<string, string | number | boolean> = {};
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null) cleanParams[k] = v;
    }
  }
  try {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push({ event: eventName, ...cleanParams });
    window.gtag?.('event', eventName, cleanParams);
  } catch {
    /* ignore analytics errors */
  }
}
