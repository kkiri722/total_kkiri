import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { isKkiriBusyError } from '../../../shared/components/KkiriBusyBanner';
import { compileSheet, parseMemo } from '../api/client';
import { KKIRI_SAMPLE_MEMO } from '../data/samples';
import type { ParseInfo } from '../components/AnalysisStatusBanner';
import type { QuickMissingMeta } from '../components/QuickMissingMetaCard';
import type { WizardStep } from '../components/StepIndicator';
import type {
  AutoFixItem,
  CanonicalRelease,
  CompileSheetResponse,
  LocalMediaQAReport,
  ProvenanceSpan,
  ResolvedChangeItem,
  RiskGates,
  TargetMarket,
} from '../types/release';
import type { InferredAudioTrack } from '../utils/folderScanner';
import { applyQuickMetaAndAudioToRelease } from '../utils/releaseHelpers';
import { loadLocalHeaderOverrides } from '../utils/trustHelper';

interface UseReleaseCompileParams {
  step: WizardStep;
  release: CanonicalRelease | null;
  rawMemo: string;
  lyricsFiles: Record<string, string>;
  quickMeta: QuickMissingMeta;
  audioTrackHints: InferredAudioTrack[];
  mediaReport: LocalMediaQAReport;
  targetMarket: TargetMarket;
  riskGates: RiskGates;
  selectedPresetId: string | null;
  uploadedTemplate: { base64: string; filename: string } | null;
  columnOverrides: Record<string, string>;
  cellOverrides: Record<string, string>;
  cellOverridesByTemplate: Record<string, Record<string, string>>;
  artistBioText: string;
  inferredArtistEn: string;
  studioLabelName: string;
  isSampleModeRef: { current: boolean };
  rawMemoRef: { current: string };
  fixedCoverSummaryRef: { current: string | null };
  fixedAudioCountRef: { current: number };
  persistCompiledToVault: (params: {
    relToCompile: CanonicalRelease;
    pid: string | null;
    tmpl: { base64: string; filename: string } | null;
    res: CompileSheetResponse;
    rawMemo: string;
    fixedCoverSummary: string | null;
    fixedAudioCount: number;
    isSampleMode: boolean;
    cellOverrides?: Record<string, string>;
    cellOverridesByTemplate?: Record<string, Record<string, string>>;
  }) => void;
  completeMission: (missionId: 'release_compile') => Promise<unknown> | unknown;
  setQuickMeta: Dispatch<SetStateAction<QuickMissingMeta>>;
  setBaseRelease: Dispatch<SetStateAction<CanonicalRelease | null>>;
  setRelease: Dispatch<SetStateAction<CanonicalRelease | null>>;
  setColumnOverrides: Dispatch<SetStateAction<Record<string, string>>>;
  setCellOverrides: Dispatch<SetStateAction<Record<string, string>>>;
  setDismissedKeys: Dispatch<SetStateAction<Set<string>>>;
  setResolvedChanges: Dispatch<SetStateAction<ResolvedChangeItem[]>>;
  setSelectedCellRef: Dispatch<SetStateAction<string | null>>;
  setSelectedIssueKey: Dispatch<SetStateAction<string | null>>;
  setHighlightedSpan: Dispatch<SetStateAction<ProvenanceSpan | null>>;
  setActiveSheetIndex: Dispatch<SetStateAction<number>>;
  setConfirmSection: Dispatch<SetStateAction<1 | 2 | 3>>;
  setStep: Dispatch<SetStateAction<WizardStep>>;
  setRightTab: Dispatch<SetStateAction<'sheet' | 'portal'>>;
}

export function useReleaseCompile(params: UseReleaseCompileParams) {
  const [compileResult, setCompileResult] = useState<CompileSheetResponse | null>(null);
  const [parseAutoFixes, setParseAutoFixes] = useState<AutoFixItem[]>([]);
  const [parseInfo, setParseInfo] = useState<ParseInfo | null>(null);
  const [isCompiling, setIsCompiling] = useState(false);
  const [busyNotice, setBusyNotice] = useState(false);

  const hasCompiledOnce = useRef(false);
  const lastExplicitSyncRef = useRef<{
    release: CanonicalRelease;
    riskGates: RiskGates;
  } | null>(null);

  const latestRef = useRef(params);
  latestRef.current = params;

  const runCompileWithRelease = useCallback(
    async (
      relToCompile: CanonicalRelease,
      mkt: TargetMarket,
      pid: string | null,
      tmpl: { base64: string; filename: string } | null,
      colOv: Record<string, string>,
      cellOv: Record<string, string>,
      med: LocalMediaQAReport,
      options?: { silent?: boolean }
    ) => {
      if (!options?.silent) {
        setIsCompiling(true);
      }
      try {
        const res = await compileSheet({
          release: relToCompile,
          target_market: mkt,
          preset_id: tmpl ? null : pid,
          template_base64: tmpl?.base64 ?? null,
          template_filename: tmpl?.filename ?? null,
          column_overrides: colOv,
          cell_overrides: cellOv,
          media_report: med.audio_files.length > 0 || med.cover_art ? med : null,
        });
        setCompileResult(res);
        if (res.template_fingerprint && Object.keys(colOv).length === 0) {
          const cachedColOv = loadLocalHeaderOverrides(res.template_fingerprint);
          if (Object.keys(cachedColOv).length > 0) {
            latestRef.current.setColumnOverrides(cachedColOv);
          }
        }
        latestRef.current.persistCompiledToVault({
          relToCompile,
          pid,
          tmpl,
          res,
          rawMemo: latestRef.current.rawMemoRef.current,
          fixedCoverSummary: latestRef.current.fixedCoverSummaryRef.current,
          fixedAudioCount: latestRef.current.fixedAudioCountRef.current,
          isSampleMode: latestRef.current.isSampleModeRef.current,
          cellOverrides: cellOv,
          cellOverridesByTemplate: latestRef.current.cellOverridesByTemplate,
        });
        return true;
      } catch (err) {
        if (isKkiriBusyError(err)) {
          setBusyNotice(true);
        } else {
          toast.error(
            err instanceof Error ? err.message : '컴파일 중 오류가 발생했습니다.'
          );
        }
        return false;
      } finally {
        if (!options?.silent) {
          setIsCompiling(false);
        }
      }
    },
    []
  );

  const executeParseAndCompileForTemplate = useCallback(
    async (
      pid: string | null,
      tmpl: { base64: string; filename: string } | null,
      overrideMemo?: string,
      overrideLyrics?: Record<string, string>,
      overrideMeta?: QuickMissingMeta,
      overrideHints?: InferredAudioTrack[],
      overrideMedia?: LocalMediaQAReport,
      preferredRightTab: 'sheet' | 'portal' = 'sheet',
      forceLlm = false
    ) => {
      const p = latestRef.current;
      const memoToUse = overrideMemo ?? p.rawMemo;
      const lyricsToUse = overrideLyrics ?? p.lyricsFiles;
      const metaToUse = overrideMeta ?? p.quickMeta;
      const hintsToUse = overrideHints ?? p.audioTrackHints;
      const medToUse = overrideMedia ?? p.mediaReport;

      if (
        !memoToUse.trim() &&
        hintsToUse.length === 0 &&
        Object.keys(lyricsToUse).length === 0
      ) {
        toast.error('먼저 1단계에서 폴더나 파일·메모를 넣어주세요.');
        p.setStep(1);
        p.setConfirmSection(1);
        return;
      }

      setBusyNotice(false);
      setIsCompiling(true);
      try {
        const parsed = await parseMemo({
          raw_memo: memoToUse,
          lyrics_files: lyricsToUse,
          target_market: p.targetMarket,
          risk_gates: p.riskGates,
          use_llm: true,
          force_llm: forceLlm,
        });

        const parsedArtist = parsed.release.album.primary_artists.value?.[0] || '';
        const parsedDate =
          parsed.release.album.release_date.value?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '';
        const parsedTimeRaw =
          parsed.release.album.release_time.value?.match(/\d{1,2}:\d{2}/)?.[0] ?? '';
        const parsedTime: QuickMissingMeta['release_time'] | '' =
          parsedTimeRaw === '18:00' ||
          parsedTimeRaw === '00:00' ||
          parsedTimeRaw === '12:00'
            ? parsedTimeRaw
            : '';

        const latest = latestRef.current;
        const syncedMeta: QuickMissingMeta = {
          artist: parsedArtist || metaToUse.artist || '',
          release_date: parsedDate || metaToUse.release_date || '',
          release_time: parsedTime || metaToUse.release_time || '12:00',
          genre: parsed.release.album.genre_primary.value || metaToUse.genre || '',
          label:
            parsed.release.album.label_name.value ||
            metaToUse.label ||
            latest.studioLabelName ||
            '',
        };
        latest.setQuickMeta(syncedMeta);

        const merged = applyQuickMetaAndAudioToRelease(
          parsed.release,
          syncedMeta,
          hintsToUse,
          latest.artistBioText,
          latest.inferredArtistEn
        );
        latest.setBaseRelease(parsed.release);
        latest.setRelease(merged);
        setParseAutoFixes(parsed.auto_fixes || []);
        setParseInfo({
          parserUsed: parsed.parser_used,
          llmAttempted: Boolean(parsed.llm_attempted),
          llmError: parsed.llm_error ?? null,
          llmModel: parsed.llm_model ?? null,
        });
        latest.setCellOverrides({});
        latest.setDismissedKeys(new Set());
        latest.setResolvedChanges((prev) =>
          prev.filter((x) => x.ruleId === 'COV-01' || x.ruleId === 'AUD-01')
        );
        latest.setSelectedCellRef(null);
        latest.setSelectedIssueKey(null);
        latest.setHighlightedSpan(null);
        latest.setActiveSheetIndex(0);
        hasCompiledOnce.current = true;

        lastExplicitSyncRef.current = { release: merged, riskGates: latest.riskGates };
        const ok = await runCompileWithRelease(
          merged,
          latest.targetMarket,
          tmpl ? null : pid,
          tmpl,
          latest.columnOverrides,
          {},
          medToUse
        );
        if (!ok) {
          return;
        }
        latest.setConfirmSection(1);
        latest.setStep(preferredRightTab === 'portal' ? 3 : 2);
        latest.setRightTab(preferredRightTab);
        const isSampleCompile = Boolean(
          latest.isSampleModeRef.current ||
            (memoToUse.trim().length > 0 && memoToUse.trim() === KKIRI_SAMPLE_MEMO.trim())
        );
        if (!isSampleCompile) {
          void latest.completeMission('release_compile');
        }
      } catch (err) {
        if (isKkiriBusyError(err)) {
          setBusyNotice(true);
        } else {
          toast.error(
            err instanceof Error ? err.message : '양식 채우기에 실패했습니다.'
          );
        }
      } finally {
        setIsCompiling(false);
      }
    },
    [runCompileWithRelease]
  );

  // Debounced silent re-compile while editing on Step 2 / Step 3
  useEffect(() => {
    if (!hasCompiledOnce.current || !params.release || (params.step !== 2 && params.step !== 3)) {
      return;
    }
    if (
      lastExplicitSyncRef.current &&
      lastExplicitSyncRef.current.release === params.release &&
      lastExplicitSyncRef.current.riskGates === params.riskGates
    ) {
      lastExplicitSyncRef.current = null;
      return;
    }
    const relSnapshot = params.release;
    const rgSnapshot = params.riskGates;
    const marketSnapshot = params.targetMarket;
    const presetSnapshot = params.selectedPresetId;
    const tmplSnapshot = params.uploadedTemplate;
    const colOvSnapshot = params.columnOverrides;
    const cellOvSnapshot = params.cellOverrides;
    const mediaSnapshot = params.mediaReport;

    const timer = window.setTimeout(() => {
      const syncedRelease: CanonicalRelease = { ...relSnapshot, risk_gates: rgSnapshot };
      void runCompileWithRelease(
        syncedRelease,
        marketSnapshot,
        tmplSnapshot ? null : presetSnapshot || 'standard',
        tmplSnapshot,
        colOvSnapshot,
        cellOvSnapshot,
        mediaSnapshot,
        { silent: true }
      );
    }, 380);
    return () => window.clearTimeout(timer);
  }, [
    params.targetMarket,
    params.selectedPresetId,
    params.uploadedTemplate,
    params.columnOverrides,
    params.cellOverrides,
    params.riskGates,
    params.mediaReport,
    params.release,
    params.step,
    runCompileWithRelease,
  ]);

  return {
    compileResult,
    setCompileResult,
    parseAutoFixes,
    setParseAutoFixes,
    parseInfo,
    setParseInfo,
    isCompiling,
    busyNotice,
    setBusyNotice,
    hasCompiledOnce,
    lastExplicitSyncRef,
    runCompileWithRelease,
    executeParseAndCompileForTemplate,
  };
}
