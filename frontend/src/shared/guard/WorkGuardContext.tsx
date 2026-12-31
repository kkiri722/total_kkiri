import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AlertTriangle, RotateCw, ShieldAlert } from 'lucide-react';
import { trackFunnel, type FunnelFeature } from '../analytics/ga4';
import { useLanguage } from '../i18n/LanguageContext';

const WORK_GUARD_FUNNEL_MAP: Record<string, FunnelFeature> = {
  'studio-single': 'single',
  'studio-deep-coach': 'deep_coach',
  'studio-mixing': 'mix',
  'studio-mastering': 'master',
  'creative-ai-cover': 'artwork',
  'creative-cover-editor': 'cover_editor',
  'creative-title-picker': 'title_picker',
  'creative-rhyme': 'rhyme',
  'release-workspace': 'release',
};

export interface WorkGuardEntry {
  id: string;
  active: boolean;
  processing?: boolean;
  blockTabLeave?: boolean;
  unsavedOnly?: boolean;
  labelKo: string;
  labelEn: string;
}

export interface WorkGuardSummary {
  hasWork: boolean;
  hasProcessing: boolean;
  activeEntries: WorkGuardEntry[];
}

export function isRefreshKeyShortcut(e: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}): boolean {
  if (e.altKey) return false;
  if (e.key === 'F5') return true;
  if ((e.ctrlKey || e.metaKey) && (e.key === 'r' || e.key === 'R')) {
    return true;
  }
  return false;
}

export function summarizeWorkGuards(
  entries: Iterable<WorkGuardEntry>,
): WorkGuardSummary {
  const activeEntries: WorkGuardEntry[] = [];
  let hasProcessing = false;
  for (const entry of entries) {
    if (entry.active || entry.processing) {
      activeEntries.push(entry);
      if (entry.processing) hasProcessing = true;
    }
  }
  return {
    hasWork: activeEntries.length > 0,
    hasProcessing,
    activeEntries,
  };
}

let _suppressUntilMs = 0;

export function suppressWorkGuardFor(ms = 4000): void {
  _suppressUntilMs = ms <= 0 ? 0 : Date.now() + ms;
}

export function isWorkGuardSuppressed(): boolean {
  return Date.now() < _suppressUntilMs;
}

interface WorkGuardContextValue {
  upsert: (entry: WorkGuardEntry) => void;
  remove: (id: string) => void;
  confirmNavigation: (onProceed: () => void) => void;
}

const NOOP_CONTEXT: WorkGuardContextValue = {
  upsert: () => {},
  remove: () => {},
  confirmNavigation: (onProceed) => onProceed(),
};

const WorkGuardContext = createContext<WorkGuardContextValue>(NOOP_CONTEXT);

export function useWorkGuard(): { confirmNavigation: (onProceed: () => void) => void } {
  const { confirmNavigation } = useContext(WorkGuardContext);
  return { confirmNavigation };
}

export function useRegisterWorkGuard(
  id: string,
  spec: {
    active: boolean;
    processing?: boolean;
    blockTabLeave?: boolean;
    unsavedOnly?: boolean;
    labelKo: string;
    labelEn: string;
  },
): void {
  const { upsert, remove } = useContext(WorkGuardContext);
  const active = Boolean(spec.active);
  const processing = Boolean(spec.processing);
  const blockTabLeave = Boolean(spec.blockTabLeave);
  const unsavedOnly = Boolean(spec.unsavedOnly);
  const labelKo = spec.labelKo;
  const labelEn = spec.labelEn;

  useEffect(() => {
    upsert({ id, active, processing, blockTabLeave, unsavedOnly, labelKo, labelEn });
  }, [id, active, processing, blockTabLeave, unsavedOnly, labelKo, labelEn, upsert]);

  useEffect(() => {
    return () => remove(id);
  }, [id, remove]);
}

export function WorkGuardProvider({ children }: { children: ReactNode }) {
  const { isEn } = useLanguage();
  const [entries, setEntries] = useState<Record<string, WorkGuardEntry>>({});
  const entriesRef = useRef<Record<string, WorkGuardEntry>>(entries);
  entriesRef.current = entries;

  const [modalOpen, setModalOpen] = useState(false);
  const [modalMode, setModalMode] = useState<'reload' | 'navigate'>('reload');
  const pendingNavRef = useRef<(() => void) | null>(null);

  const upsert = useCallback((next: WorkGuardEntry) => {
    setEntries((prev) => {
      const cur = prev[next.id];
      if (
        cur &&
        cur.active === next.active &&
        Boolean(cur.processing) === Boolean(next.processing) &&
        Boolean(cur.blockTabLeave) === Boolean(next.blockTabLeave) &&
        Boolean(cur.unsavedOnly) === Boolean(next.unsavedOnly) &&
        cur.labelKo === next.labelKo &&
        cur.labelEn === next.labelEn
      ) {
        return prev;
      }
      return { ...prev, [next.id]: next };
    });
  }, []);

  const remove = useCallback((id: string) => {
    setEntries((prev) => {
      if (!(id in prev)) return prev;
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  }, []);

  const confirmNavigation = useCallback((onProceed: () => void) => {
    if (isWorkGuardSuppressed()) {
      onProceed();
      return;
    }
    const shouldBlock = Object.values(entriesRef.current).some(
      (entry) => (entry.active || entry.processing) && entry.blockTabLeave,
    );
    if (!shouldBlock) {
      onProceed();
      return;
    }
    pendingNavRef.current = onProceed;
    setModalMode('navigate');
    setModalOpen(true);
  }, []);

  const summary = useMemo(
    () => summarizeWorkGuards(Object.values(entries)),
    [entries],
  );

  const isUnsavedOnly =
    summary.activeEntries.length > 0 &&
    summary.activeEntries.every((e) => Boolean(e.unsavedOnly));
  const useUnsavedCopy = modalMode === 'navigate' || isUnsavedOnly;

  useEffect(() => {
    if (!summary.hasWork && modalOpen) {
      pendingNavRef.current = null;
      setModalOpen(false);
    }
  }, [summary.hasWork, modalOpen]);

  const emitAbandonForActiveEntries = useCallback((onlyProcessing: boolean) => {
    for (const entry of Object.values(entriesRef.current)) {
      const shouldEmit = onlyProcessing
        ? Boolean(entry.processing)
        : Boolean(entry.active || entry.processing);
      if (!shouldEmit) continue;
      const feature = WORK_GUARD_FUNNEL_MAP[entry.id];
      if (feature) {
        trackFunnel(feature, 'abandon');
      }
    }
  }, []);

  // Attach native beforeunload and refresh-shortcut guards ONLY while work is active
  // so idle pages keep bfcache intact and never nag users.
  useEffect(() => {
    if (!summary.hasWork) return undefined;

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (isWorkGuardSuppressed()) return;
      emitAbandonForActiveEntries(true);
      e.preventDefault();
      e.returnValue = '';
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isWorkGuardSuppressed()) return;
      if (!isRefreshKeyShortcut(e)) return;
      e.preventDefault();
      e.stopPropagation();
      pendingNavRef.current = null;
      setModalMode('reload');
      setModalOpen(true);
    };

    window.addEventListener('beforeunload', handleBeforeUnload);
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      window.removeEventListener('beforeunload', handleBeforeUnload);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [summary.hasWork, emitAbandonForActiveEntries]);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        pendingNavRef.current = null;
        setModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [modalOpen]);

  const ctxValue = useMemo(
    () => ({ upsert, remove, confirmNavigation }),
    [upsert, remove, confirmNavigation],
  );

  const handleCloseModal = () => {
    pendingNavRef.current = null;
    setModalOpen(false);
  };

  const handleConfirmReload = () => {
    emitAbandonForActiveEntries(false);
    pendingNavRef.current = null;
    suppressWorkGuardFor(5000);
    setModalOpen(false);
    window.location.reload();
  };

  const handleConfirmNavigate = () => {
    emitAbandonForActiveEntries(false);
    const fn = pendingNavRef.current;
    pendingNavRef.current = null;
    setModalOpen(false);
    fn?.();
  };

  return (
    <WorkGuardContext.Provider value={ctxValue}>
      {children}
      {modalOpen && summary.hasWork && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          onClick={handleCloseModal}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="kkiri-work-guard-title"
            aria-describedby="kkiri-work-guard-desc"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#14141b] p-5 shadow-[0_24px_72px_rgba(0,0,0,0.65)]"
          >
            <div className="flex items-start gap-3">
              <div
                className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  !useUnsavedCopy && summary.hasProcessing
                    ? 'border-amber-400/40 bg-amber-500/12 text-amber-300'
                    : 'border-[#1ed760]/35 bg-[#1ed760]/12 text-[#4ade80]'
                }`}
              >
                {!useUnsavedCopy && summary.hasProcessing ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <ShieldAlert className="h-5 w-5" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold ${
                    !useUnsavedCopy && summary.hasProcessing
                      ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                      : 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#4ade80]'
                  }`}
                >
                  {useUnsavedCopy
                    ? isEn
                      ? 'Unsaved Changes'
                      : '저장되지 않은 변경 사항'
                    : summary.hasProcessing
                      ? isEn
                        ? 'AI Processing · Zero-Retention'
                        : 'AI 작업 진행 중 · Zero-Retention'
                      : isEn
                        ? 'Zero-Retention · Local Privacy Guard'
                        : 'Zero-Retention · 원본 서버 무보관 보호'}
                </span>
                <h3
                  id="kkiri-work-guard-title"
                  className="mt-2 text-[16px] font-extrabold leading-snug text-white"
                >
                  {useUnsavedCopy
                    ? modalMode === 'navigate'
                      ? isEn
                        ? 'Leaving without saving will discard your changes'
                        : '저장하지 않고 이동하면 변경 내용이 사라집니다'
                      : isEn
                        ? 'Refreshing without saving will discard your changes'
                        : '저장하지 않고 새로고침하면 변경 내용이 사라집니다'
                    : summary.hasProcessing
                      ? isEn
                        ? 'AI processing is currently in progress'
                        : '현재 AI 분석·작업이 진행 중입니다'
                      : isEn
                        ? 'Refreshing will reset your current work'
                        : '새로고침하면 현재 작업이 초기화됩니다'}
                </h3>
                <p
                  id="kkiri-work-guard-desc"
                  className="mt-2 text-[12.5px] leading-relaxed text-zinc-300"
                >
                  {useUnsavedCopy
                    ? isEn
                      ? 'Your studio layout and setting changes have not been saved yet. Click [Save] in the header first, or continue without saving.'
                      : '내 작업실에서 수정한 구조물·설정이 아직 저장되지 않았습니다. 상단의 [저장] 버튼을 눌러 저장한 뒤 이동하거나, 저장하지 않고 그대로 이동할 수 있습니다.'
                    : summary.hasProcessing
                      ? isEn
                        ? "Refreshing now will interrupt active analysis or rendering and discard the result. Under KKIRI's Zero-Retention policy, your files are never stored on our servers — please wait until processing completes."
                        : '지금 새로고침하면 진행 중인 분석·렌더링이 즉시 중단되고 결과가 사라집니다. KKIRI는 원본 보호(Zero-Retention · 서버 무보관) 원칙에 따라 작업 파일을 서버에 저장하지 않으니 완료될 때까지 잠시만 기다려 주세요.'
                      : isEn
                        ? "Under KKIRI's Zero-Retention policy, uploaded audio, photos, and edits stay in your browser and are never stored on our servers. Refreshing now will clear your current work."
                        : 'KKIRI는 아티스트 원본 보호(Zero-Retention · 서버 무보관) 원칙에 따라 업로드한 음원·사진과 편집 상태를 서버에 저장하지 않습니다. 지금 새로고침하면 진행 중인 내용이 모두 사라집니다.'}
                </p>
              </div>
            </div>

            {summary.activeEntries.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#0b0b0f] p-2.5">
                {summary.activeEntries.map((entry) => (
                  <span
                    key={entry.id}
                    className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-bold ${
                      entry.processing
                        ? 'border-amber-400/35 bg-amber-500/12 text-amber-200'
                        : 'border-white/12 bg-white/[0.05] text-zinc-200'
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 rounded-full ${
                        entry.processing
                          ? 'animate-pulse bg-amber-300'
                          : 'bg-[#1ed760]'
                      }`}
                    />
                    <span>{isEn ? entry.labelEn : entry.labelKo}</span>
                  </span>
                ))}
              </div>
            )}

            <div className="mt-5 flex items-center justify-end gap-2">
              {modalMode === 'navigate' ? (
                <button
                  type="button"
                  onClick={handleConfirmNavigate}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/35 bg-red-500/12 px-3.5 py-2 text-[12px] font-bold text-red-200 transition hover:bg-red-500/20"
                >
                  <span>{isEn ? 'Leave Without Saving' : '저장 안 하고 이동'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleConfirmReload}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-red-400/35 bg-red-500/12 px-3.5 py-2 text-[12px] font-bold text-red-200 transition hover:bg-red-500/20"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Refresh Anyway' : '새로고침'}</span>
                </button>
              )}
              <button
                type="button"
                autoFocus
                onClick={handleCloseModal}
                className="rounded-xl bg-[#1ed760] px-4 py-2 text-[12.5px] font-extrabold text-[#09090b] shadow-[0_8px_20px_rgba(30,215,96,0.22)] transition hover:brightness-105"
              >
                {isEn ? 'Keep Working' : '계속 작업하기'}
              </button>
            </div>
          </div>
        </div>
      )}
    </WorkGuardContext.Provider>
  );
}
