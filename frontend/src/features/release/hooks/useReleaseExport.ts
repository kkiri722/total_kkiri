import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { toast } from 'sonner';
import { trackFunnel } from '../../../shared/analytics/ga4';
import { exportFile, parseMemo } from '../api/client';
import type { QuickMissingMeta } from '../components/QuickMissingMetaCard';
import type { WizardStep } from '../components/StepIndicator';
import type {
  CanonicalRelease,
  LocalMediaQAReport,
  RiskGates,
  TargetMarket,
} from '../types/release';
import { loadSavedExportDir, saveExportDir } from '../utils/exportDirDb';
import type { DetectedTemplateItem } from '../utils/fileClassifier';
import {
  buildCompiledDocFilename,
  buildKkiriFolderName,
  ensureDirectoryWritePermission,
  exportReleaseAsZip,
  exportReleaseToDirectory,
  isDirectoryExportSupported,
  pickExportParentDirectory,
  type DirectoryHandleLike,
  type ExportFolderSummary,
} from '../utils/folderExporter';
import type { InferredAudioTrack } from '../utils/folderScanner';
import {
  applyQuickMetaAndAudioToRelease,
  selectExportTargets,
} from '../utils/releaseHelpers';

export interface ExportSnapshotInput {
  release: CanonicalRelease | null;
  rawMemo: string;
  lyricsFiles: Record<string, string>;
  targetMarket: TargetMarket;
  riskGates: RiskGates;
  quickMeta: QuickMissingMeta;
  audioTrackHints: InferredAudioTrack[];
  artistBioText: string;
  inferredArtistEn: string;
  mediaReport: LocalMediaQAReport;
  detectedTemplates: DetectedTemplateItem[];
  uploadedTemplate: { base64: string; filename: string } | null;
  selectedPresetId: string | null;
  columnOverrides: Record<string, string>;
  cellOverrides: Record<string, string>;
  cellOverridesByTemplate: Record<string, Record<string, string>>;
}

export async function buildExportDocsForRelease(snapshot: ExportSnapshotInput): Promise<{
  relToUse: CanonicalRelease;
  compiledDocs: Array<{ filename: string; blob: Blob }>;
}> {
  let relToUse = snapshot.release
    ? { ...snapshot.release, risk_gates: snapshot.riskGates }
    : null;
  if (!relToUse) {
    const parsed = await parseMemo({
      raw_memo: snapshot.rawMemo,
      lyrics_files: snapshot.lyricsFiles,
      target_market: snapshot.targetMarket,
      risk_gates: snapshot.riskGates,
      use_llm: false,
    });
    relToUse = applyQuickMetaAndAudioToRelease(
      parsed.release,
      snapshot.quickMeta,
      snapshot.audioTrackHints,
      snapshot.artistBioText,
      snapshot.inferredArtistEn
    );
  }

  const mediaPayload =
    snapshot.mediaReport.audio_files.length > 0 || snapshot.mediaReport.cover_art
      ? snapshot.mediaReport
      : null;

  const exportPlan = selectExportTargets(
    snapshot.detectedTemplates,
    snapshot.uploadedTemplate
  );
  let compiledDocs: Array<{ filename: string; blob: Blob }> = [];

  if (exportPlan.mode === 'standard') {
    const presetToUse = snapshot.selectedPresetId || 'standard';
    const primaryBlob = await exportFile('xlsx', {
      release: relToUse,
      target_market: snapshot.targetMarket,
      preset_id: presetToUse,
      template_base64: null,
      template_filename: null,
      column_overrides: snapshot.columnOverrides,
      cell_overrides: snapshot.cellOverrides,
      media_report: mediaPayload,
    });
    compiledDocs = [
      {
        filename: buildCompiledDocFilename(null, 'xlsx', relToUse),
        blob: primaryBlob,
      },
    ];
  } else {
    compiledDocs = await Promise.all(
      exportPlan.templates.map(async (tmpl) => {
        const tmplLow = tmpl.filename.toLowerCase();
        const tFmt: 'xlsx' | 'docx' | 'csv' =
          tmpl.format === 'docx' || tmplLow.endsWith('.docx')
            ? 'docx'
            : tmpl.format === 'csv' || tmplLow.endsWith('.csv')
              ? 'csv'
              : 'xlsx';
        const isActive = exportPlan.activeFilename === tmpl.filename;
        const tmplCellOv = isActive
          ? snapshot.cellOverrides
          : snapshot.cellOverridesByTemplate[tmpl.filename] || {};
        const tmplColOv = isActive ? snapshot.columnOverrides : {};
        const blob = await exportFile(tFmt, {
          release: relToUse,
          target_market: snapshot.targetMarket,
          preset_id: null,
          template_base64: tmpl.base64,
          template_filename: tmpl.filename,
          column_overrides: tmplColOv,
          cell_overrides: tmplCellOv,
          media_report: mediaPayload,
        });
        return {
          filename: buildCompiledDocFilename(tmpl.filename, tFmt, relToUse),
          blob,
        };
      })
    );
  }

  return { relToUse, compiledDocs };
}

interface UseReleaseExportParams extends ExportSnapshotInput {
  folderName: string | null;
  audioFilesMap: Record<string, File>;
  coverFileRef: { current: File | null };
  profileImageFiles: File[];
  effectiveErrorCount: number;
  effectiveWarnCount: number;
  fixedCoverSummaryRef: { current: string | null };
  fixedAudioCountRef: { current: number };
  setStep: Dispatch<SetStateAction<WizardStep>>;
  setConfirmSection: Dispatch<SetStateAction<1 | 2 | 3>>;
}

export function useReleaseExport(params: UseReleaseExportParams) {
  const [isExporting, setIsExporting] = useState(false);
  const [lastExportSummary, setLastExportSummary] = useState<ExportFolderSummary | null>(null);
  const [savedExportDirName, setSavedExportDirName] = useState<string | null>(null);
  const [exportSetupOpen, setExportSetupOpen] = useState(false);
  const savedExportDirRef = useRef<DirectoryHandleLike | null>(null);

  // Always hold the freshest state to prevent stale closures across async folder-picker flows
  const latestRef = useRef(params);
  latestRef.current = params;

  useEffect(() => {
    let cancelled = false;
    void loadSavedExportDir().then((savedDir) => {
      if (cancelled || !savedDir) return;
      savedExportDirRef.current = savedDir;
      setSavedExportDirName(savedDir.name);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const runDownloadExport = useCallback(
    async (
      kind: 'xlsx' | 'docx' | 'csv' | 'ddex-zip' | 'royalty-seed-csv',
      downloadFilename: string,
      okToast: string
    ) => {
      const p = latestRef.current;
      if (!p.release) return;
      setIsExporting(true);
      trackFunnel('release', 'start');
      try {
        const blob = await exportFile(kind, {
          release: { ...p.release, risk_gates: p.riskGates },
          target_market: p.targetMarket,
          preset_id: p.uploadedTemplate ? null : p.selectedPresetId || 'standard',
          template_base64: p.uploadedTemplate?.base64 ?? null,
          template_filename: p.uploadedTemplate?.filename ?? null,
          column_overrides: p.columnOverrides,
          cell_overrides: p.cellOverrides,
          media_report:
            p.mediaReport.audio_files.length > 0 || p.mediaReport.cover_art
              ? p.mediaReport
              : null,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = downloadFilename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        trackFunnel('release', 'success');
        toast.success(okToast);
      } catch (err) {
        trackFunnel('release', 'fail');
        toast.error(err instanceof Error ? err.message : '파일 다운로드 실패');
      } finally {
        setIsExporting(false);
      }
    },
    []
  );

  const handleExport = useCallback(
    async (kind: 'xlsx' | 'docx' | 'csv') => {
      const p = latestRef.current;
      if (!p.release) return;
      await runDownloadExport(
        kind,
        buildCompiledDocFilename(p.uploadedTemplate?.filename ?? null, kind, p.release),
        '문서 파일 다운로드를 시작했습니다.'
      );
    },
    [runDownloadExport]
  );

  const handleExportDdexZip = useCallback(async () => {
    const p = latestRef.current;
    if (!p.release) return;
    const folderSlug = buildKkiriFolderName(p.release, p.folderName).replace(
      /[\\/:*?"<>|]/g,
      '_'
    );
    await runDownloadExport(
      'ddex-zip',
      `${folderSlug}_DDEX_ERN43.zip`,
      'DDEX ERN 4.3 + MEAD XML 패키지를 내려받았습니다.'
    );
  }, [runDownloadExport]);

  const handleExportRoyaltySeedCsv = useCallback(async () => {
    const p = latestRef.current;
    if (!p.release) return;
    const folderSlug = buildKkiriFolderName(p.release, p.folderName).replace(
      /[\\/:*?"<>|]/g,
      '_'
    );
    await runDownloadExport(
      'royalty-seed-csv',
      `${folderSlug}_royalty_seed.csv`,
      '정산 초기 세팅용 Seed CSV를 내려받았습니다.'
    );
  }, [runDownloadExport]);

  const executeFolderWriteToParent = useCallback(
    async (parentHandle: DirectoryHandleLike) => {
      setIsExporting(true);
      trackFunnel('release', 'start');
      try {
        const p = latestRef.current;
        const { relToUse, compiledDocs } = await buildExportDocsForRelease(p);
        const summary = await exportReleaseToDirectory({
          parentHandle,
          release: relToUse,
          fallbackFolderName: p.folderName,
          compiledDocs,
          audioFilesMap: p.audioFilesMap,
          coverFile: p.coverFileRef.current,
          profileImageFiles: p.profileImageFiles,
          lyricsFiles: p.lyricsFiles,
          artistBioText: p.artistBioText,
          mediaReport: p.mediaReport,
          errorCount: p.effectiveErrorCount,
          warnCount: p.effectiveWarnCount,
          fixedCoverSummary: p.fixedCoverSummaryRef.current,
          fixedAudioCount: p.fixedAudioCountRef.current,
        });
        setLastExportSummary(summary);

        const parts: string[] = [];
        if (summary.docCount > 0) parts.push(`양식 ${summary.docCount}`);
        if (summary.audioCount > 0) parts.push(`음원 ${summary.audioCount}`);
        if (summary.hasCover) parts.push('커버 1');
        if (summary.profileCount > 0) parts.push(`프로필 ${summary.profileCount}`);
        if (summary.lyricsCount > 0) parts.push(`가사 ${summary.lyricsCount}`);

        toast.success(
          `${summary.folderName} 폴더 저장 완료!${parts.length > 0 ? ` (${parts.join(' · ')})` : ''}`
        );
        trackFunnel('release', 'success');
      } catch (err) {
        trackFunnel('release', 'fail');
        toast.error(err instanceof Error ? err.message : '발매 폴더 저장에 실패했습니다.');
      } finally {
        setIsExporting(false);
      }
    },
    []
  );

  const executeZipFallbackExport = useCallback(async () => {
    setIsExporting(true);
    trackFunnel('release', 'start');
    try {
      const p = latestRef.current;
      const { relToUse, compiledDocs } = await buildExportDocsForRelease(p);
      const zipResult = await exportReleaseAsZip({
        release: relToUse,
        fallbackFolderName: p.folderName,
        compiledDocs,
        audioFilesMap: p.audioFilesMap,
        coverFile: p.coverFileRef.current,
        profileImageFiles: p.profileImageFiles,
        lyricsFiles: p.lyricsFiles,
        artistBioText: p.artistBioText,
        mediaReport: p.mediaReport,
        errorCount: p.effectiveErrorCount,
        warnCount: p.effectiveWarnCount,
        fixedCoverSummary: p.fixedCoverSummaryRef.current,
        fixedAudioCount: p.fixedAudioCountRef.current,
      });
      const url = URL.createObjectURL(zipResult.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = zipResult.zipFilename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setLastExportSummary(zipResult);
      trackFunnel('release', 'success');
      toast.success(
        `전체 납품 패키지(${zipResult.zipFilename})를 저장했습니다! (양식·음원·커버·가사 포함)`
      );
    } catch (err) {
      trackFunnel('release', 'fail');
      toast.error(
        err instanceof Error ? err.message : '납품 ZIP 패키지 생성에 실패했습니다.'
      );
    } finally {
      setIsExporting(false);
    }
  }, []);

  const handleConfirmExportDirAndSave = useCallback(async () => {
    setExportSetupOpen(false);
    let picked: DirectoryHandleLike | null = null;
    try {
      picked = await pickExportParentDirectory();
    } catch {
      toast.error(
        '바탕화면·다운로드 폴더 자체는 브라우저 보안상 열 수 없습니다. 안쪽에 하위 폴더(예: 문서\\KKIRI)를 선택하거나 [새 폴더]를 만들어 선택해 주세요.'
      );
      setExportSetupOpen(true);
      return;
    }
    if (!picked) return;
    void saveExportDir(picked);
    savedExportDirRef.current = picked;
    setSavedExportDirName(picked.name);
    await executeFolderWriteToParent(picked);
  }, [executeFolderWriteToParent]);

  const handleExportFolder = useCallback(
    async (forcePickNew = false) => {
      const p = latestRef.current;
      if (
        !p.release &&
        !p.rawMemo.trim() &&
        p.audioTrackHints.length === 0 &&
        Object.keys(p.lyricsFiles).length === 0
      ) {
        toast.error('먼저 1단계에서 자료를 넣어주세요.');
        p.setStep(1);
        p.setConfirmSection(1);
        return;
      }

      if (!isDirectoryExportSupported()) {
        await executeZipFallbackExport();
        return;
      }

      if (forcePickNew) {
        let picked: DirectoryHandleLike | null = null;
        try {
          picked = await pickExportParentDirectory();
        } catch {
          toast.error(
            '바탕화면·다운로드 루트는 브라우저 보안상 열 수 없습니다. 하위 폴더(예: 문서\\KKIRI)를 선택해 주세요.'
          );
          return;
        }
        if (!picked) return;
        void saveExportDir(picked);
        savedExportDirRef.current = picked;
        setSavedExportDirName(picked.name);
        await executeFolderWriteToParent(picked);
        return;
      }

      if (savedExportDirRef.current) {
        const ok = await ensureDirectoryWritePermission(savedExportDirRef.current);
        if (ok) {
          await executeFolderWriteToParent(savedExportDirRef.current);
          return;
        }
      }

      setExportSetupOpen(true);
    },
    [executeFolderWriteToParent, executeZipFallbackExport]
  );

  return {
    isExporting,
    lastExportSummary,
    setLastExportSummary,
    savedExportDirName,
    exportSetupOpen,
    setExportSetupOpen,
    handleExport,
    handleExportDdexZip,
    handleExportRoyaltySeedCsv,
    handleConfirmExportDirAndSave,
    handleExportFolder,
  };
}
