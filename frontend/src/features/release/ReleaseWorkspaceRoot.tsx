import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { useStudioPipeline } from '../../shared/pipeline/StudioPipelineContext';
import { useRegisterWorkGuard } from '../../shared/guard/WorkGuardContext';
import { useHubEconomy } from '../../shared/economy/HubEconomyContext';
import { useGlobalPlayer } from '../../shared/player/GlobalPlayerContext';
import {
  KkiriBusyBanner,
} from '../../shared/components/KkiriBusyBanner';
import {
  checkHealth,
  classifyTemplates,
} from './api/client';
import { ExportSetupModal, StatusProgressOverlay } from './components/ExportSetupModal';
import { KkiriMediaPopHelper } from './components/KkiriMediaPopHelper';
import {
  getFieldTargetLabel,
  getIssueKey,
  type UnifiedIssueItem,
} from './components/IssueFixQueue';
import {
  type QuickMissingMeta,
  type QuickTrackEditableField,
} from './components/QuickMissingMetaCard';
import { Step1DropAll } from './components/Step1DropAll';
import { StepIndicator, type WizardStep } from './components/StepIndicator';
import {
  StudioLoginModal,
} from './components/StudioLoginModal';
import { useReleaseCompile } from './hooks/useReleaseCompile';
import { useReleaseExport } from './hooks/useReleaseExport';
import { useReleaseVault } from './hooks/useReleaseVault';
import { lazyWithRetry } from '../../shared/utils/lazyWithRetry';

const SheetReviewGrid = lazyWithRetry(() =>
  import('./components/SheetReviewGrid').then((m) => ({ default: m.SheetReviewGrid })),
);

const Step2ConfirmWorkspace = lazyWithRetry(() =>
  import('./components/Step2ConfirmWorkspace').then((m) => ({ default: m.Step2ConfirmWorkspace })),
);
const Step3ResultWorkspace = lazyWithRetry(() =>
  import('./components/Step3ResultWorkspace').then((m) => ({ default: m.Step3ResultWorkspace })),
);
const Step4ExportWorkspace = lazyWithRetry(() =>
  import('./components/Step4ExportWorkspace').then((m) => ({ default: m.Step4ExportWorkspace })),
);
const AudioFixModal = lazyWithRetry(() =>
  import('./components/AudioFixModal').then((m) => ({ default: m.AudioFixModal })),
);
const CoverFixModal = lazyWithRetry(() =>
  import('./components/CoverFixModal').then((m) => ({ default: m.CoverFixModal })),
);
import { computeMissingRequired } from './utils/readiness';
import { saveLocalHeaderOverrides } from './utils/trustHelper';
import { KKIRI_SAMPLE_LYRICS, KKIRI_SAMPLE_MEMO } from './data/samples';
import type {
  AudioFileQAReport,
  CanonicalRelease,
  LocalMediaQAReport,
  ProvenanceSpan,
  ResolvedChangeItem,
  RiskGates,
  SheetCellPreview,
  TargetMarket,
  TrackAIDisclosure,
} from './types/release';
import {
  createDefaultTrackAIDisclosure,
  summarizeTracksAI,
} from './utils/aiDisclosure';
import {
  recordClassifierFeedback,
  type ClassifiedFileItem,
  type DetectedTemplateItem,
  type FileRole,
} from './utils/fileClassifier';
import {
  extractFilesFromDropEvent,
  extractFilesFromInput,
  scanReleaseFiles,
  type DuplicateAudioGroup,
  type IgnoredFileItem,
  type InferredAudioTrack,
} from './utils/folderScanner';
import { formatDuration, parseCoverImage } from './utils/localMediaParser';
import {
  saveRecentTemplate,
  type RecentTemplateRecord,
} from './utils/recentTemplatesDb';
import {
  getVaultDocuments,
  type VaultReleaseRecord,
} from './utils/releaseVaultDb';
import { buildUnifiedIssues } from './utils/issueQueueBuilder';
import {
  applyFieldFixToRelease,
  applyQuickMetaAndAudioToRelease,
  buildKkiriSampleData,
  fileToBase64,
  INITIAL_RISK_GATES,
  KNOWN_ALIASES_STORAGE_KEY,
  loadInitialQuickMeta,
  loadKnownAliases,
  mergeTemplates,
  QUICK_META_STORAGE_KEY,
  readCurrentValueFromRelease,
  type UndoSnapshot,
} from './utils/releaseHelpers';

export function App() {
  const { pendingFiles, pendingCount, consumePendingFiles } = useStudioPipeline();
  const { completeMission } = useHubEconomy();
  const { current: activePlayerTrack } = useGlobalPlayer();
  const [step, setStep] = useState<WizardStep>(1);
  const [hasVisitedResultStep, setHasVisitedResultStep] = useState(false);
  const [gridFocusSeq, setGridFocusSeq] = useState(0);
  const [isSampleMode, setIsSampleMode] = useState(false);
  const isSampleModeRef = useRef(false);

  const {
    studioProfile,
    loginOpen,
    setLoginOpen,
    vaultItems,
    recentTemplates,
    activeVaultIdRef,
    persistCompiledToVault,
    handleSaveStudioProfile,
    handleLogoutStudioProfile,
    handleDownloadVaultDoc,
    handleExtractTemplateFromVault,
    handleDeleteVaultItem,
    handleDeleteRecentTemplate,
    refreshRecentTemplates,
  } = useReleaseVault();

  const [folderName, setFolderName] = useState<string | null>(null);
  const [addedSources, setAddedSources] = useState<string[]>([]);
  const [rawMemo, setRawMemo] = useState('');
  const [memoFiles, setMemoFiles] = useState<string[]>([]);
  const [lyricsFiles, setLyricsFiles] = useState<Record<string, string>>({});
  const [mediaReport, setMediaReport] = useState<LocalMediaQAReport>({
    audio_files: [],
    cover_art: null,
  });
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const coverFileRef = useRef<File | null>(null);
  const [audioFilesMap, setAudioFilesMap] = useState<Record<string, File>>({});
  const [profileImageFiles, setProfileImageFiles] = useState<File[]>([]);
  const [duplicateAudioGroups, setDuplicateAudioGroups] = useState<DuplicateAudioGroup[]>([]);
  const [coverFixOpen, setCoverFixOpen] = useState(false);
  const [audioFixOpen, setAudioFixOpen] = useState(false);
  const [coverFixApplied, setCoverFixApplied] = useState(false);
  const [audioFixApplied, setAudioFixApplied] = useState(false);
  const [ignoredFiles, setIgnoredFiles] = useState<IgnoredFileItem[]>([]);
  const [classifiedFiles, setClassifiedFiles] = useState<ClassifiedFileItem[]>([]);
  const [detectedTemplates, setDetectedTemplates] = useState<DetectedTemplateItem[]>([]);
  const [cellOverridesByTemplate, setCellOverridesByTemplate] = useState<
    Record<string, Record<string, string>>
  >({});
  const [artistBioText, setArtistBioText] = useState('');
  const [inferredArtistEn, setInferredArtistEn] = useState('');
  const [audioTrackHints, setAudioTrackHints] = useState<InferredAudioTrack[]>([]);
  const [quickMeta, setQuickMeta] = useState<QuickMissingMeta>(loadInitialQuickMeta);

  const [targetMarket, setTargetMarket] = useState<TargetMarket>('BOTH');
  const [riskGates, setRiskGates] = useState<RiskGates>(INITIAL_RISK_GATES);

  const [selectedPresetId, setSelectedPresetId] = useState<string | null>('standard');
  const [uploadedTemplate, setUploadedTemplate] = useState<{
    base64: string;
    filename: string;
  } | null>(null);

  const [baseRelease, setBaseRelease] = useState<CanonicalRelease | null>(null);
  const [release, setRelease] = useState<CanonicalRelease | null>(null);

  const [rightTab, setRightTab] = useState<'sheet' | 'portal'>('sheet');
  const [confirmSection, setConfirmSection] = useState<1 | 2 | 3>(1);
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [selectedCellRef, setSelectedCellRef] = useState<string | null>(null);
  const [selectedIssueKey, setSelectedIssueKey] = useState<string | null>(null);
  const [highlightedSpan, setHighlightedSpan] = useState<ProvenanceSpan | null>(
    null
  );
  const [columnOverrides, setColumnOverrides] = useState<Record<string, string>>({});
  const [cellOverrides, setCellOverrides] = useState<Record<string, string>>({});
  const [dismissedKeys, setDismissedKeys] = useState<Set<string>>(new Set());
  const [knownAliases, setKnownAliases] = useState<Set<string>>(loadKnownAliases);
  const [resolvedChanges, setResolvedChanges] = useState<ResolvedChangeItem[]>([]);

  const [backendStatus, setBackendStatus] = useState<'waking' | 'ready' | 'offline'>('waking');

  const markRef = useRef<HTMLElement | null>(null);
  const rawMemoRef = useRef('');
  const fixedCoverSummaryRef = useRef<string | null>(null);
  const fixedAudioCountRef = useRef(0);

  const {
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
  } = useReleaseCompile({
    step,
    release,
    rawMemo,
    lyricsFiles,
    quickMeta,
    audioTrackHints,
    mediaReport,
    targetMarket,
    riskGates,
    selectedPresetId,
    uploadedTemplate,
    columnOverrides,
    cellOverrides,
    cellOverridesByTemplate,
    artistBioText,
    inferredArtistEn,
    studioLabelName: studioProfile?.labelName || '',
    isSampleModeRef,
    rawMemoRef,
    fixedCoverSummaryRef,
    fixedAudioCountRef,
    persistCompiledToVault,
    completeMission,
    setQuickMeta,
    setBaseRelease,
    setRelease,
    setColumnOverrides,
    setCellOverrides,
    setDismissedKeys,
    setResolvedChanges,
    setSelectedCellRef,
    setSelectedIssueKey,
    setHighlightedSpan,
    setActiveSheetIndex,
    setConfirmSection,
    setStep,
    setRightTab,
  });

  useEffect(() => {
    rawMemoRef.current = rawMemo;
  }, [rawMemo]);

  useEffect(() => {
    isSampleModeRef.current = isSampleMode;
  }, [isSampleMode]);

  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

    const wakeUp = async (attempt = 0) => {
      const ok = await checkHealth();
      if (cancelled) return;
      if (ok) {
        setBackendStatus('ready');
        if (!keepAliveTimer) {
          keepAliveTimer = setInterval(() => {
            if (!document.hidden) {
              void checkHealth().then((alive) => {
                if (!cancelled && !alive) {
                  setBackendStatus('waking');
                }
              });
            }
          }, 10 * 60 * 1000);
        }
        return;
      }
      if (attempt < 15) {
        setBackendStatus('waking');
        timer = setTimeout(() => {
          void wakeUp(attempt + 1);
        }, 4000);
      } else {
        setBackendStatus('offline');
      }
    };

    void wakeUp(0);

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (keepAliveTimer) clearInterval(keepAliveTimer);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (coverPreviewUrl && coverPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(coverPreviewUrl);
      }
    };
  }, [coverPreviewUrl]);

  useEffect(() => {
    if (highlightedSpan && markRef.current) {
      markRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [highlightedSpan]);

  const showToast = (msg: string, kind: 'ok' | 'err' = 'err') => {
    if (kind === 'ok') toast.success(msg);
    else toast.error(msg);
  };

  const makeSnapshot = (): UndoSnapshot => ({
    release: release ? structuredClone(release) : null,
    baseRelease: baseRelease ? structuredClone(baseRelease) : null,
    quickMeta: { ...quickMeta },
    riskGates: { ...riskGates },
    cellOverrides: { ...cellOverrides },
    dismissedKeys: Array.from(dismissedKeys),
  });

  const hasExistingMaterials = Boolean(
    rawMemo.trim() ||
      mediaReport.audio_files.length > 0 ||
      mediaReport.cover_art ||
      Object.keys(lyricsFiles).length > 0 ||
      classifiedFiles.length > 0
  );

  const handleScannedEntries = async (
    entries: Array<{ file: File; relativePath: string }>,
    rootName: string | null,
    appendMode: boolean,
    suppressToast = false
  ) => {
    const isTemplateOnly =
      !rootName &&
      entries.length > 0 &&
      entries.every((e) => /\.(xlsx|xls|csv|docx)$/i.test(e.file.name));
    const replacedSample = isSampleMode && !isTemplateOnly;
    const replacedFolder = Boolean(rootName) && hasExistingMaterials && !replacedSample;
    const effectiveAppend = replacedSample || Boolean(rootName) ? false : appendMode;

    if (replacedSample) {
      isSampleModeRef.current = false;
      setIsSampleMode(false);
    }

    if (!effectiveAppend) {
      setUploadedTemplate(null);
      setSelectedPresetId('standard');
      setColumnOverrides({});
      setCellOverrides({});
      setCellOverridesByTemplate({});
      setRiskGates(INITIAL_RISK_GATES);
      setCompileResult(null);
      setHasVisitedResultStep(false);
      setBaseRelease(null);
      setRelease(null);
      hasCompiledOnce.current = false;
      activeVaultIdRef.current = null;
      setLastExportSummary(null);
      setCoverFixApplied(false);
      setAudioFixApplied(false);
      fixedCoverSummaryRef.current = null;
      fixedAudioCountRef.current = 0;
    }

    const scanned = await scanReleaseFiles(
      entries,
      rootName,
      effectiveAppend
        ? {
            audioReports: mediaReport.audio_files,
            audioFilesMap,
            coverFile: coverFileRef.current,
            coverReport: mediaReport.cover_art,
            memoText: rawMemo,
            memoFiles,
            lyricsFiles,
            artistBioText,
            profileImageFiles,
            classifiedFiles,
            ignoredFiles,
          }
        : undefined
    );

    if (scanned.rootFolderName) {
      setFolderName((prev) => (effectiveAppend && prev ? prev : scanned.rootFolderName));
      setAddedSources((prev) =>
        effectiveAppend
          ? prev.includes(scanned.rootFolderName!)
            ? prev
            : [...prev, scanned.rootFolderName!]
          : [scanned.rootFolderName!]
      );
    } else if (entries.length > 0) {
      const label = entries.length === 1 ? entries[0].file.name : `개별 파일 ${entries.length}개`;
      if (!effectiveAppend) {
        setFolderName(null);
      }
      setAddedSources((prev) =>
        effectiveAppend ? (prev.includes(label) ? prev : [...prev, label]) : [label]
      );
    }

    if (!effectiveAppend) {
      setCoverFixApplied(false);
      setAudioFixApplied(false);
    } else if (entries.some((e) => /\.(wav|flac)$/i.test(e.file.name))) {
      setAudioFixApplied(false);
    }

    if (scanned.coverFile && scanned.coverFile !== coverFileRef.current) {
      coverFileRef.current = scanned.coverFile;
      setCoverFixApplied(false);
      setCoverPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return URL.createObjectURL(scanned.coverFile!);
      });
    } else if (!effectiveAppend && !scanned.coverFile) {
      coverFileRef.current = null;
      setCoverPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
    }

    setRawMemo(scanned.memoText);
    setMemoFiles(scanned.memoFiles);
    setLyricsFiles(scanned.lyricsFiles);
    setArtistBioText(scanned.artistBioText);
    if (!effectiveAppend) {
      setInferredArtistEn(scanned.inferredArtistEn || '');
    } else if (scanned.inferredArtistEn) {
      setInferredArtistEn(scanned.inferredArtistEn);
    }
    setAudioFilesMap(scanned.audioFilesMap);
    setProfileImageFiles(scanned.profileImageFiles);
    setDuplicateAudioGroups(scanned.duplicateAudioGroups);
    setIgnoredFiles(scanned.ignoredFiles);
    setAudioTrackHints(scanned.audioTrackHints);

    let nextClassified = scanned.classifiedFiles;
    let nextTemplates = scanned.detectedTemplates;

    // Refine Excel/Word template role via backend structural emptiness ratio (Zero-LLM)
    const templateCandidates = nextClassified.filter(
      (f) => f.base64 && !f.reason?.startsWith('사용자')
    );
    if (templateCandidates.length > 0) {
      try {
        const clsResults = await classifyTemplates(
          templateCandidates.map((t) => ({ filename: t.filename, base64: t.base64! }))
        );
        const byName = new Map(clsResults.map((r) => [r.filename, r]));
        nextClassified = nextClassified.map((item) => {
          if (!item.base64) return item;
          if (item.reason?.startsWith('사용자')) return item; // 사용자가 직접 지정한 역할은 재분류로 덮어쓰지 않는다
          const res = byName.get(item.filename);
          if (!res || res.role === 'UNKNOWN') return item;
          return {
            ...item,
            role: res.role,
            predictedRole: res.role,
            confidence: res.confidence,
            reason: res.reason,
          };
        });
        nextTemplates = nextClassified
          .filter((f) => f.base64 && f.role === 'TARGET_TEMPLATE')
          .map((f) => ({
            filename: f.filename,
            relativePath: f.relativePath,
            base64: f.base64!,
            format: f.format || 'xlsx',
            role: 'TARGET_TEMPLATE' as const,
            reason: f.reason,
          }));
      } catch {
        // Offline/fallback: keep filename heuristic
      }
    }

    setClassifiedFiles(nextClassified);
    if (effectiveAppend) {
      setDetectedTemplates((prev) => mergeTemplates(prev, nextTemplates, nextClassified));
    } else {
      setDetectedTemplates(nextTemplates);
    }

    const nextMedia: LocalMediaQAReport = {
      audio_files: scanned.audioReports,
      cover_art: scanned.coverReport,
    };
    setMediaReport(nextMedia);

    if (scanned.coverReport?.has_ai_metadata) {
      setRiskGates((rg) => ({ ...rg, ai_usage_artwork: 'FULL' }));
      setBaseRelease((prev) =>
        prev
          ? {
              ...prev,
              risk_gates: { ...prev.risk_gates, ai_usage_artwork: 'FULL' },
            }
          : prev
      );
      setRelease((prev) =>
        prev
          ? {
              ...prev,
              risk_gates: { ...prev.risk_gates, ai_usage_artwork: 'FULL' },
            }
          : prev
      );
      if (!suppressToast) {
        toast.info(
          'AI 생성 이미지 메타데이터가 감지되어 앨범 커버 AI 사용을 [전체 AI]로 자동 설정했습니다.'
        );
      }
    }

    const nextMeta: QuickMissingMeta = effectiveAppend
      ? {
          ...quickMeta,
          artist: quickMeta.artist || scanned.inferredArtist || '',
        }
      : {
          artist: scanned.inferredArtist || '',
          release_date: '',
          release_time: '12:00',
          genre: '',
          label: '',
        };
    setQuickMeta(nextMeta);

    if (!suppressToast) {
      const hasUsable =
        scanned.audioReports.length > 0 ||
        Boolean(scanned.coverReport) ||
        Object.keys(scanned.lyricsFiles).length > 0 ||
        Boolean(scanned.memoText.trim()) ||
        nextTemplates.length > 0;

      if (!hasUsable && entries.length > 0) {
        const names = entries.map((e) => e.file.name.toLowerCase());
        if (names.some((n) => /\.(zip|rar|7z|tar|gz)$/.test(n))) {
          showToast(
            '앗, 압축 파일(.zip) 통째로는 바로 열 수 없어요! 압축을 먼저 풀고 폴더째 올려주시면 끼리가 바로 정리해 드릴게요!'
          );
        } else if (names.some((n) => /\.(hwp|hwpx|doc|xls|pages|numbers|odt|ods)$/.test(n))) {
          showToast(
            '한글(.hwp)·구버전 엑셀(.xls)·워드(.doc) 파일은 바로 편집하기 어려워요! .xlsx나 .docx로 저장해 올려주시면 끼리가 바로 채워드릴게요!'
          );
        } else if (names.some((n) => n.endsWith('.pdf'))) {
          showToast(
            'PDF는 글자가 고정되어 있어 양식 칸을 채울 수 없어요! 원본 엑셀(.xlsx)·워드(.docx) 양식이나 텍스트 메모를 올려주세요!'
          );
        } else {
          showToast(
            '끼리가 사용할 수 있는 음원(WAV/FLAC)·커버·가사·텍스트 메모나 빈 양식(.xlsx/.docx)을 찾지 못했어요! 파일 구성을 한 번 확인해 주세요.'
          );
        }
      } else {
        showToast(
          scanned.duplicateAudioGroups.length > 0
            ? `중복 마스터 후보 ${scanned.duplicateAudioGroups.length}곡 감지됨 — 아래에서 최종본을 선택해 주세요.`
            : replacedSample
              ? '샘플 자료를 비우고 새 앨범 자료로 교체했어요!'
              : replacedFolder
                ? `새 폴더로 교체됨: 음원 ${scanned.audioReports.length}곡 · 커버 ${scanned.coverReport ? '1장' : '0장'} · 가사 ${Object.keys(scanned.lyricsFiles).length}곡 · 빈 양식 ${nextTemplates.length}개`
                : `자료 추가됨: 음원 ${scanned.audioReports.length}곡 · 커버 ${scanned.coverReport ? '1장' : '0장'} · 가사 ${Object.keys(scanned.lyricsFiles).length}곡 · 빈 양식 ${nextTemplates.length}개`,
          'ok'
        );
      }
    }
  };

  const handleScannedEntriesRef = useRef(handleScannedEntries);
  handleScannedEntriesRef.current = handleScannedEntries;

  const handleAcceptPendingStudioFiles = () => {
    const items = consumePendingFiles();
    if (items.length === 0) return;
    const entries = items.map((item) => ({
      file: item.file,
      relativePath: item.file.name,
    }));
    const coverItem = [...items].reverse().find((item) => item.kind === 'cover') ?? null;
    const previousCoverFile = coverFileRef.current;
    if (hasCompiledOnce.current) {
      hasCompiledOnce.current = false;
    }
    void handleScannedEntriesRef.current(entries, null, true, Boolean(coverItem)).then(async () => {
      if (coverItem) {
        const coverReport = await parseCoverImage(coverItem.file);
        const isAi = Boolean(coverItem.isAiOrigin || coverReport.has_ai_metadata);
        coverFileRef.current = coverItem.file;
        setCoverFixApplied(false);
        setCoverPreviewUrl((prev) => {
          if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
          return URL.createObjectURL(coverItem.file);
        });
        setMediaReport((prev) => ({
          ...prev,
          cover_art: coverReport,
        }));
        setProfileImageFiles((prev) => {
          const next = prev.filter((f) => f.name !== coverItem.file.name);
          if (
            previousCoverFile &&
            previousCoverFile.name !== coverItem.file.name &&
            !next.some((f) => f.name === previousCoverFile.name)
          ) {
            next.push(previousCoverFile);
          }
          return next;
        });
        setClassifiedFiles((prev) => {
          const hasMatch = prev.some((cf) => cf.filename === coverItem.file.name);
          const updated = prev.map((cf) => {
            if (cf.filename === coverItem.file.name) {
              return {
                ...cf,
                role: 'COVER_ART' as const,
                predictedRole: 'COVER_ART' as const,
                confidence: 1,
                reason: '스튜디오 커버 에디터에서 전달된 대표 커버',
              };
            }
            if (cf.role === 'COVER_ART') {
              return {
                ...cf,
                role: 'PROFILE_IMAGE' as const,
                reason: '스튜디오 전달 커버로 교체됨 — 보조 이미지 분류',
              };
            }
            return cf;
          });
          if (!hasMatch) {
            updated.push({
              id: `${coverItem.file.name}::${coverItem.file.size}`,
              filename: coverItem.file.name,
              relativePath: coverItem.file.name,
              role: 'COVER_ART',
              predictedRole: 'COVER_ART',
              confidence: 1,
              reason: '스튜디오 커버 에디터에서 전달된 대표 커버',
            });
          }
          return updated;
        });
        if (isAi) {
          setRiskGates((prev) => ({ ...prev, ai_usage_artwork: 'FULL' }));
          setBaseRelease((prev) =>
            prev
              ? { ...prev, risk_gates: { ...prev.risk_gates, ai_usage_artwork: 'FULL' } }
              : prev
          );
          setRelease((prev) =>
            prev
              ? { ...prev, risk_gates: { ...prev.risk_gates, ai_usage_artwork: 'FULL' } }
              : prev
          );
        }
        toast.info(
          isAi
            ? '스튜디오 커버로 대표 커버를 교체하고, AI 원본 메타에 따라 앨범 커버 AI 사용을 [전체 AI]로 설정했습니다.'
            : `스튜디오에서 전달된 '${coverItem.file.name}' 파일로 대표 커버를 교체했습니다.`
        );
      }
      setStep(1);
      toast.success(`스튜디오 파일 ${items.length}건을 릴리즈 자료에 반영했습니다.`);
    });
  };

  const handleDismissPendingStudioFiles = () => {
    consumePendingFiles();
  };

  const handleSimulateSampleFolder = async () => {
    const sample = buildKkiriSampleData();
    isSampleModeRef.current = true;
    setIsSampleMode(true);
    setFolderName(sample.folderName);
    setAddedSources([sample.sourceLabel]);
    coverFileRef.current = null;
    setCoverPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return '/assets/kkiri-avatar.jpg';
    });
    setRawMemo(KKIRI_SAMPLE_MEMO);
    setMemoFiles(sample.memoFiles);
    setLyricsFiles(KKIRI_SAMPLE_LYRICS);
    setMediaReport(sample.mediaReport);
    setAudioTrackHints(sample.audioTrackHints);
    setQuickMeta(sample.quickMeta);
    setClassifiedFiles([]);
    setDetectedTemplates([]);
    setUploadedTemplate(null);
    setSelectedPresetId('standard');
    setColumnOverrides({});
    setCellOverrides({});
    setCellOverridesByTemplate({});
    setRiskGates(INITIAL_RISK_GATES);
    setBaseRelease(null);
    setRelease(null);
    setCompileResult(null);
    setHasVisitedResultStep(false);
    hasCompiledOnce.current = false;
    setLastExportSummary(null);
    setDismissedKeys(new Set());
    setResolvedChanges([]);
    setParseAutoFixes([]);
    setParseInfo(null);
    setSelectedCellRef(null);
    setSelectedIssueKey(null);
    setArtistBioText('');
    setInferredArtistEn('KKIRI');
    setAudioFilesMap({});
    setProfileImageFiles([]);
    setDuplicateAudioGroups([]);
    setCoverFixApplied(false);
    setAudioFixApplied(false);
    fixedCoverSummaryRef.current = null;
    fixedAudioCountRef.current = 0;
    activeVaultIdRef.current = null;
    setIgnoredFiles(sample.ignoredFiles);

    showToast('KKIRI 가상 샘플 폴더(음원 4곡·커버·메모·가사) 로드 완료!', 'ok');
    setStep(1);
    setConfirmSection(1);
  };

  const handleResolveDuplicateGroup = (groupId: string, chosenFilename: string) => {
    const grp = duplicateAudioGroups.find((g) => g.id === groupId);
    if (!grp) return;
    const rejected = new Set(
      grp.candidates.map((c) => c.filename).filter((fn) => fn !== chosenFilename)
    );
    setMediaReport((prev) => ({
      ...prev,
      audio_files: prev.audio_files.filter((a) => !rejected.has(a.filename)),
    }));
    setAudioTrackHints((prev) => prev.filter((h) => !rejected.has(h.filename)));
    setClassifiedFiles((prev) =>
      prev.map((cf) =>
        rejected.has(cf.filename)
          ? { ...cf, role: 'IGNORED', reason: `중복 마스터 제외 (${chosenFilename} 선택됨)` }
          : cf
      )
    );
    setAudioFilesMap((prev) => {
      const next = { ...prev };
      for (const r of rejected) delete next[r];
      return next;
    });
    setDuplicateAudioGroups((prev) => prev.filter((g) => g.id !== groupId));
    showToast(`${chosenFilename} 최종 마스터로 확정되었습니다.`, 'ok');
  };

  const handleApplyFixedCover = (
    newFile: File,
    newReport: NonNullable<LocalMediaQAReport['cover_art']>,
    newPreviewUrl: string
  ) => {
    const prevCov = mediaReport.cover_art;
    coverFileRef.current = newFile;
    setCoverFixApplied(true);
    fixedCoverSummaryRef.current = `${newReport.width}×${newReport.height}`;
    setCoverPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return newPreviewUrl;
    });
    setMediaReport((prev) => ({
      ...prev,
      cover_art: newReport,
    }));
    setResolvedChanges((prev) => [
      {
        id: `cov-fix-${Date.now()}`,
        ruleId: 'COV-01',
        targetLabel: '앨범 커버 이미지',
        kind: 'FIXED',
        beforeValue: prevCov
          ? `${prevCov.width}×${prevCov.height} (${prevCov.color_mode}, ${prevCov.file_size_mb}MB)`
          : '원본 커버 이미지',
        afterValue: `${newReport.width}×${newReport.height} sRGB JPG (${newReport.file_size_mb}MB)`,
        timestamp: Date.now(),
      },
      ...prev.filter((x) => x.ruleId !== 'COV-01'),
    ]);
    showToast(`커버가 ${newReport.width}×${newReport.height} sRGB JPG로 보정되었습니다.`, 'ok');
  };

  const handleApplyFixedAudios = (
    updates: Array<{
      oldFilename: string;
      newFile: File;
      newReport: AudioFileQAReport;
    }>
  ) => {
    if (updates.length === 0) return;
    const oldSpecLabels = Array.from(
      new Set(
        updates.map((u) => {
          const old = mediaReport.audio_files.find((a) => a.filename === u.oldFilename);
          return old
            ? `${old.bit_depth}bit/${(old.sample_rate / 1000).toFixed(1)}kHz/${old.channels === 1 ? 'Mono' : 'Stereo'}`
            : u.oldFilename;
        })
      )
    );
    const firstNew = updates[0].newReport;
    setAudioFixApplied(true);
    fixedAudioCountRef.current += updates.length;
    const byOld = new Map(updates.map((u) => [u.oldFilename, u]));

    setAudioFilesMap((prev) => {
      const next = { ...prev };
      for (const u of updates) {
        if (u.oldFilename !== u.newFile.name) delete next[u.oldFilename];
        next[u.newFile.name] = u.newFile;
      }
      return next;
    });

    setMediaReport((prev) => ({
      ...prev,
      audio_files: prev.audio_files.map((rep) => byOld.get(rep.filename)?.newReport || rep),
    }));

    setClassifiedFiles((prev) =>
      prev.map((cf) => {
        const u = byOld.get(cf.filename);
        if (!u) return cf;
        return {
          ...cf,
          filename: u.newFile.name,
          relativePath: cf.relativePath
            ? cf.relativePath.replace(cf.filename, u.newFile.name)
            : u.newFile.name,
        };
      })
    );

    setResolvedChanges((prev) => [
      {
        id: `aud-fix-${Date.now()}`,
        ruleId: 'AUD-01',
        targetLabel: `음원 마스터 보정 (${updates.length}곡)`,
        kind: 'FIXED',
        beforeValue: oldSpecLabels.join(', '),
        afterValue: `${firstNew.bit_depth}bit / ${(firstNew.sample_rate / 1000).toFixed(1)}kHz Stereo WAV`,
        timestamp: Date.now(),
      },
      ...prev.filter((x) => x.ruleId !== 'AUD-01'),
    ]);

    setAudioTrackHints((prev) =>
      prev.map((h) => {
        const u = byOld.get(h.filename);
        if (!u) return h;
        return {
          ...h,
          filename: u.newFile.name,
          durationStr: formatDuration(u.newReport.duration_sec),
        };
      })
    );

    if (release) {
      const patchAudios = (prev: CanonicalRelease | null): CanonicalRelease | null => {
        if (!prev) return prev;
        const next = structuredClone(prev);
        for (const tr of next.tracks) {
          const cur = tr.audio_filename.value;
          if (cur && byOld.has(cur)) {
            const u = byOld.get(cur)!;
            tr.audio_filename.value = u.newFile.name;
            tr.duration.value = formatDuration(u.newReport.duration_sec);
          }
        }
        return next;
      };
      setBaseRelease((prev) => patchAudios(prev));
      setRelease((prev) => patchAudios(prev));
    }
  };

  const handleRemoveClassifiedFile = (fileId: string) => {
    const target = classifiedFiles.find((f) => f.id === fileId);
    if (!target) return;
    const updated = classifiedFiles.filter((f) => f.id !== fileId);
    setClassifiedFiles(updated);

    if (target.role === 'AUDIO_MASTER') {
      setMediaReport((prev) => ({
        ...prev,
        audio_files: prev.audio_files.filter((a) => a.filename !== target.filename),
      }));
      setAudioFilesMap((prev) => {
        const next = { ...prev };
        delete next[target.filename];
        return next;
      });
      setAudioTrackHints((prev) => prev.filter((h) => h.filename !== target.filename));
    } else if (target.role === 'COVER_ART') {
      coverFileRef.current = null;
      setCoverPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      setMediaReport((prev) => ({ ...prev, cover_art: null }));
    } else if (target.role === 'PROFILE_IMAGE') {
      setProfileImageFiles((prev) => prev.filter((f) => f.name !== target.filename));
    }

    const nextMemoChunks: string[] = [];
    const nextMemoFiles: string[] = [];
    const nextLyrics: Record<string, string> = {};
    const nextBios: string[] = [];
    const nextTemplates: DetectedTemplateItem[] = [];

    for (const item of updated) {
      if (item.textContent !== undefined) {
        if (item.role === 'LYRICS') {
          nextLyrics[item.filename] = item.textContent;
        } else if (item.role === 'ALBUM_MEMO') {
          nextMemoChunks.push(item.textContent);
          nextMemoFiles.push(item.filename);
        } else if (item.role === 'ARTIST_BIO') {
          nextBios.push(item.textContent.trim());
        }
      } else if (item.base64 && item.role === 'TARGET_TEMPLATE') {
        nextTemplates.push({
          filename: item.filename,
          relativePath: item.relativePath,
          base64: item.base64,
          format: item.format || 'xlsx',
          role: 'TARGET_TEMPLATE',
          reason: item.reason,
        });
      }
    }
    if (target.textContent !== undefined) {
      if (target.role === 'ALBUM_MEMO') {
        setRawMemo(nextMemoChunks.join('\n\n').trim());
        setMemoFiles(nextMemoFiles);
      } else if (target.role === 'LYRICS') {
        setLyricsFiles(nextLyrics);
      } else if (target.role === 'ARTIST_BIO') {
        setArtistBioText(nextBios.join('\n\n'));
      }
    }
    const mergedAfterRemove = mergeTemplates(detectedTemplates, nextTemplates, updated);
    setDetectedTemplates(mergedAfterRemove);
    if (target.role === 'TARGET_TEMPLATE') {
      setCellOverridesByTemplate((prev) => {
        if (!(target.filename in prev)) return prev;
        const next = { ...prev };
        delete next[target.filename];
        return next;
      });
      if (uploadedTemplate?.filename === target.filename) {
        setUploadedTemplate(null);
        setCellOverrides({});
        if (mergedAfterRemove.length === 0) {
          setSelectedPresetId('standard');
        }
      }
    }
    showToast(`${target.filename} 제거됨`, 'ok');
  };

  const handleOverrideFileRole = (fileId: string, newRole: FileRole) => {
    const target = classifiedFiles.find((f) => f.id === fileId);
    if (!target) return;
    recordClassifierFeedback(target, newRole);
    const roleReasonMap: Partial<Record<FileRole, string>> = {
      TARGET_TEMPLATE: '사용자 지정 · 채울 유통 양식',
      SOURCE_SHEET: '사용자 지정 · 참고용 작성본',
      ALBUM_MEMO: '사용자 지정 · 소개·크레딧 메모',
      LYRICS: '사용자 지정 · 가사 파일',
      ARTIST_BIO: '사용자 지정 · 아티스트 소개글',
      IGNORED: '사용자 지정 · 목록에서 제외',
    };
    const friendlyReason = roleReasonMap[newRole] || '사용자 지정';
    const updated = classifiedFiles.map((f) =>
      f.id === fileId
        ? { ...f, role: newRole, reason: friendlyReason }
        : f
    );
    setClassifiedFiles(updated);

    const nextMemoChunks: string[] = [];
    const nextMemoFiles: string[] = [];
    const nextLyrics: Record<string, string> = {};
    const nextBios: string[] = [];
    const nextTemplates: DetectedTemplateItem[] = [];

    for (const item of updated) {
      if (item.textContent !== undefined) {
        if (item.role === 'LYRICS') {
          nextLyrics[item.filename] = item.textContent;
        } else if (item.role === 'ALBUM_MEMO') {
          nextMemoChunks.push(item.textContent);
          nextMemoFiles.push(item.filename);
        } else if (item.role === 'ARTIST_BIO') {
          nextBios.push(item.textContent.trim());
        }
      } else if (item.base64 && item.role === 'TARGET_TEMPLATE') {
        nextTemplates.push({
          filename: item.filename,
          relativePath: item.relativePath,
          base64: item.base64,
          format: item.format || 'xlsx',
          role: 'TARGET_TEMPLATE',
          reason: item.reason,
        });
      }
    }
    if (target.textContent !== undefined) {
      if (target.role === 'ALBUM_MEMO' || newRole === 'ALBUM_MEMO') {
        setRawMemo(nextMemoChunks.join('\n\n').trim());
        setMemoFiles(nextMemoFiles);
      }
      if (target.role === 'LYRICS' || newRole === 'LYRICS') {
        setLyricsFiles(nextLyrics);
      }
      if (target.role === 'ARTIST_BIO' || newRole === 'ARTIST_BIO') {
        setArtistBioText(nextBios.join('\n\n'));
      }
    }
    setDetectedTemplates((prev) => mergeTemplates(prev, nextTemplates, updated));
    showToast(`${target.filename} 역할이 변경되었습니다.`, 'ok');
  };

  const clearCellOverridesForFields = (
    fieldKeys: string[],
    trackIndex?: number
  ) => {
    if (!compileResult?.sheets?.length || fieldKeys.length === 0) return;
    const keySet = new Set(fieldKeys);
    const refsToClear = new Set<string>();
    for (const sheet of compileResult.sheets) {
      for (const cell of sheet.cells) {
        const mkey = cell.mapped_key || '';
        const ikey = cell.issue?.field_key || '';
        if (!keySet.has(mkey) && !keySet.has(ikey)) continue;
        if (
          trackIndex !== undefined &&
          typeof cell.track_index === 'number' &&
          cell.track_index !== trackIndex
        ) {
          continue;
        }
        refsToClear.add(cell.ref.toUpperCase());
      }
    }
    if (refsToClear.size === 0) return;
    setCellOverrides((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(prev)) {
        if (refsToClear.has(k.toUpperCase())) {
          changed = true;
        } else {
          next[k] = v;
        }
      }
      return changed ? next : prev;
    });
    if (uploadedTemplate?.filename) {
      const tmplName = uploadedTemplate.filename;
      setCellOverridesByTemplate((prev) => {
        const cur = prev[tmplName];
        if (!cur) return prev;
        let changed = false;
        const nextMap: Record<string, string> = {};
        for (const [k, v] of Object.entries(cur)) {
          if (refsToClear.has(k.toUpperCase())) {
            changed = true;
          } else {
            nextMap[k] = v;
          }
        }
        return changed ? { ...prev, [tmplName]: nextMap } : prev;
      });
    }
  };

  const handleQuickMetaChange = (nextMeta: QuickMissingMeta) => {
    const prevMeta = quickMeta;
    setQuickMeta(nextMeta);

    const changedKeys: string[] = [];
    if (nextMeta.artist !== prevMeta.artist) {
      changedKeys.push('album.primary_artists', 'tracks[].primary_artists');
    }
    if (nextMeta.release_date !== prevMeta.release_date) {
      changedKeys.push('album.release_date', 'album.service_date');
    }
    if (nextMeta.release_time !== prevMeta.release_time) {
      changedKeys.push('album.release_time');
    }
    if (nextMeta.genre !== prevMeta.genre) {
      changedKeys.push('album.genre_primary');
    }
    if (nextMeta.label !== prevMeta.label) {
      changedKeys.push('album.label_name', 'album.p_line', 'album.c_line');
    }
    clearCellOverridesForFields(changedKeys);

    const patchQuickMeta = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev) return prev;
      const merged = applyQuickMetaAndAudioToRelease(
        prev,
        nextMeta,
        audioTrackHints,
        artistBioText,
        inferredArtistEn
      );
      if (prevMeta.artist.trim() && !nextMeta.artist.trim()) {
        merged.album.primary_artists = {
          ...merged.album.primary_artists,
          value: [],
          mode: 'MISSING',
          confidence: 0,
        };
      }
      if (prevMeta.release_date.trim() && !nextMeta.release_date.trim()) {
        merged.album.release_date = {
          ...merged.album.release_date,
          value: null,
          mode: 'MISSING',
          confidence: 0,
        };
      }
      if (prevMeta.genre.trim() && !nextMeta.genre.trim()) {
        merged.album.genre_primary = {
          ...merged.album.genre_primary,
          value: null,
          mode: 'MISSING',
          confidence: 0,
        };
      }
      if (prevMeta.label.trim() && !nextMeta.label.trim()) {
        merged.album.label_name = {
          ...merged.album.label_name,
          value: null,
          mode: 'MISSING',
          confidence: 0,
        };
      }
      return merged;
    };

    setBaseRelease((prev) => patchQuickMeta(prev));
    setRelease((prev) => patchQuickMeta(prev ?? baseRelease));
  };

  const syncMirroredTitleEn = (
    oldTitleKr: string | null | undefined,
    oldTitleEn: CanonicalRelease['album']['title_en'],
    nextTitleKr: string
  ): CanonicalRelease['album']['title_en'] => {
    const oldKr = (oldTitleKr || '').trim();
    const oldEn = (oldTitleEn?.value || '').trim();
    if (!oldEn || oldEn !== oldKr) return oldTitleEn;
    const isAsciiOnly = /^[\x20-\x7E]+$/.test(nextTitleKr.trim());
    return {
      ...oldTitleEn,
      value: isAsciiOnly ? nextTitleKr : '',
      mode: isAsciiOnly && nextTitleKr.trim() ? 'INFERRED' : 'MISSING',
    };
  };

  const handleChangeAlbumTitle = (nextTitle: string) => {
    clearCellOverridesForFields(['album.title_kr', 'album.title_en']);
    const patch = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      const oldKr = next.album.title_kr.value;
      next.album.title_kr = {
        ...next.album.title_kr,
        value: nextTitle,
        mode: nextTitle.trim() ? 'EXPLICIT' : 'MISSING',
      };
      next.album.title_en = syncMirroredTitleEn(
        oldKr,
        next.album.title_en,
        nextTitle
      );
      return next;
    };
    setBaseRelease((prev) => patch(prev));
    setRelease((prev) => patch(prev));
  };

  const handleToggleTitleTrack = (trackIndex: number) => {
    clearCellOverridesForFields([
      'tracks[].is_title_track',
      'tracks[].remarks',
      `tracks[${trackIndex}].is_title_track`,
      `tracks[${trackIndex}].remarks`,
    ]);
    const patch = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev || !prev.tracks[trackIndex]) return prev;
      const next = structuredClone(prev);
      next.tracks = next.tracks.map((tr, i) => ({
        ...tr,
        is_title_track: i === trackIndex,
      }));
      return next;
    };
    setBaseRelease((prev) => patch(prev));
    setRelease((prev) => patch(prev));
  };

  const handleToggleExplicit = (trackIndex: number) => {
    clearCellOverridesForFields(
      ['tracks[].explicit', `tracks[${trackIndex}].explicit`],
      trackIndex
    );
    const patch = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev || !prev.tracks[trackIndex]) return prev;
      const next = structuredClone(prev);
      const cur = next.tracks[trackIndex].explicit;
      next.tracks[trackIndex].explicit =
        cur === 'EXPLICIT' ? 'NOT_EXPLICIT' : 'EXPLICIT';
      return next;
    };
    setBaseRelease((prev) => patch(prev));
    setRelease((prev) => patch(prev));
  };

  const handleBulkExplicit = (explicit: boolean) => {
    const allTrackExplicitKeys = [
      'tracks[].explicit',
      ...(release?.tracks || []).map((_, idx) => `tracks[${idx}].explicit`),
    ];
    clearCellOverridesForFields(allTrackExplicitKeys);
    const patch = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      next.tracks = next.tracks.map((tr) => ({
        ...tr,
        explicit: explicit ? 'EXPLICIT' : 'NOT_EXPLICIT',
      }));
      return next;
    };
    setBaseRelease((prev) => patch(prev));
    setRelease((prev) => patch(prev));
  };

  const handleUpdateTrackField = (
    trackIndex: number,
    field: QuickTrackEditableField,
    value: string
  ) => {
    const fieldKeys =
      field === 'title_kr'
        ? [
            'tracks[].title_kr',
            'tracks[].title_en',
            `tracks[${trackIndex}].title_kr`,
            `tracks[${trackIndex}].title_en`,
          ]
        : [`tracks[].${field}`, `tracks[${trackIndex}].${field}`];
    clearCellOverridesForFields(fieldKeys, trackIndex);

    const patch = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev || !prev.tracks[trackIndex]) return prev;
      const next = structuredClone(prev);
      const tr = next.tracks[trackIndex];
      if (field === 'title_kr') {
        const oldKr = tr.title_kr.value;
        tr.title_kr = {
          ...tr.title_kr,
          value,
          mode: value.trim() ? 'EXPLICIT' : 'MISSING',
        };
        tr.title_en = syncMirroredTitleEn(oldKr, tr.title_en, value);
      } else {
        const names = value
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        tr[field] = {
          ...tr[field],
          value: names,
          mode: names.length > 0 ? 'EXPLICIT' : 'MISSING',
        };
      }
      return next;
    };
    setBaseRelease((prev) => patch(prev));
    setRelease((prev) => patch(prev));
  };

  const handleChangeTrackAI = (trackIndex: number, nextDisc: TrackAIDisclosure) => {
    const patchTracks = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev || !prev.tracks[trackIndex]) return prev;
      const next = structuredClone(prev);
      next.tracks[trackIndex].ai_disclosure = nextDisc;
      return next;
    };
    setBaseRelease((prev) => patchTracks(prev));
    setRelease((prev) => {
      const updated = patchTracks(prev);
      if (updated) {
        const { overallLevel } = summarizeTracksAI(updated.tracks);
        setRiskGates((rg) => ({
          ...rg,
          ai_usage_audio: overallLevel,
          ai_usage_composition: overallLevel,
        }));
      }
      return updated;
    });
  };

  const handleSetAllTracksNoAI = () => {
    const clearTracks = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      next.tracks = next.tracks.map((tr) => ({
        ...tr,
        ai_disclosure: createDefaultTrackAIDisclosure(tr.is_instrumental, false),
      }));
      return next;
    };
    setBaseRelease((prev) => clearTracks(prev));
    setRelease((prev) => clearTracks(prev));
    setRiskGates((rg) => ({
      ...rg,
      ai_usage_audio: 'NONE',
      ai_usage_composition: 'NONE',
    }));
  };

  const handleBulkSetTracksAI = (usedAi: boolean) => {
    if (!usedAi) {
      handleSetAllTracksNoAI();
      return;
    }
    const patchAll = (prev: CanonicalRelease | null): CanonicalRelease | null => {
      if (!prev) return prev;
      const next = structuredClone(prev);
      next.tracks = next.tracks.map((tr) => ({
        ...tr,
        ai_disclosure: {
          used_ai: true,
          composition: 'HUMAN_AND_AI',
          lyrics: tr.is_instrumental ? 'NA' : 'HUMAN',
          vocal: tr.is_instrumental ? 'NA' : 'HUMAN_AND_AI',
          arrangement: 'HUMAN_AND_AI',
        },
      }));
      return next;
    };
    setBaseRelease((prev) => patchAll(prev));
    setRelease((prev) => patchAll(prev));
    setRiskGates((rg) => ({
      ...rg,
      ai_usage_audio: 'PARTIAL',
      ai_usage_composition: 'PARTIAL',
    }));
  };

  useEffect(() => {
    if (!uploadedTemplate?.filename) return;
    setCellOverridesByTemplate((prev) => ({
      ...prev,
      [uploadedTemplate.filename]: cellOverrides,
    }));
  }, [cellOverrides, uploadedTemplate?.filename]);

  const handleClearAll = (silent = false, targetStep: 0 | 1 = 1) => {
    isSampleModeRef.current = false;
    setIsSampleMode(false);
    setFolderName(null);
    setAddedSources([]);
    coverFileRef.current = null;
    setCoverPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setRawMemo('');
    setMemoFiles([]);
    setLyricsFiles({});
    setMediaReport({ audio_files: [], cover_art: null });
    setAudioFilesMap({});
    setProfileImageFiles([]);
    setDuplicateAudioGroups([]);
    setCoverFixApplied(false);
    setAudioFixApplied(false);
    setIgnoredFiles([]);
    setClassifiedFiles([]);
    setDetectedTemplates([]);
    setUploadedTemplate(null);
    setSelectedPresetId('standard');
    setColumnOverrides({});
    setCellOverridesByTemplate({});
    setRiskGates(INITIAL_RISK_GATES);
    setArtistBioText('');
    setInferredArtistEn('');
    setAudioTrackHints([]);
    fixedCoverSummaryRef.current = null;
    fixedAudioCountRef.current = 0;
    activeVaultIdRef.current = null;
    setQuickMeta(loadInitialQuickMeta());
    try {
      localStorage.removeItem(QUICK_META_STORAGE_KEY);
    } catch {
      // ignore
    }
    setBaseRelease(null);
    setRelease(null);
    setCompileResult(null);
    setHasVisitedResultStep(false);
    setSelectedCellRef(null);
    setSelectedIssueKey(null);
    setHighlightedSpan(null);
    setCellOverrides({});
    setDismissedKeys(new Set());
    setResolvedChanges([]);
    setParseAutoFixes([]);
    setParseInfo(null);
    hasCompiledOnce.current = false;
    setLastExportSummary(null);
    setStep(targetStep);
    setConfirmSection(1);
    if (!silent) {
      toast.info('모든 자료를 비웠습니다.');
    }
  };

  const handleOpenVaultItem = async (rec: VaultReleaseRecord) => {
    isSampleModeRef.current = false;
    setIsSampleMode(false);
    activeVaultIdRef.current = rec.id;
    fixedCoverSummaryRef.current = rec.fixedCoverSummary ?? null;
    fixedAudioCountRef.current = rec.fixedAudioCount ?? 0;

    // 이전 작업 중인 다른 앨범의 로컬 음원/커버/가사 파일이 섞이지 않도록 비운다
    setFolderName(null);
    setAddedSources([]);
    coverFileRef.current = null;
    setCoverPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setAudioFilesMap({});
    setProfileImageFiles([]);
    setLyricsFiles({});
    setArtistBioText('');
    setClassifiedFiles([]);
    setIgnoredFiles([]);
    setDuplicateAudioGroups([]);
    setAudioTrackHints([]);
    setMediaReport({ audio_files: [], cover_art: null });

    const docs = getVaultDocuments(rec);
    const primaryDoc = docs[0];
    const tmpl = primaryDoc?.templateBase64
      ? { base64: primaryDoc.templateBase64, filename: primaryDoc.templateFilename }
      : null;

    // 세트 안의 모든 유통 양식(.xlsx/.docx)을 함께 복원한다.
    const restoredTemplates: DetectedTemplateItem[] = docs
      .filter((d) => Boolean(d.templateBase64))
      .map((d) => ({
        filename: d.templateFilename,
        relativePath: d.templateFilename,
        base64: d.templateBase64 as string,
        format: d.fileFormat === 'docx' ? 'docx' : 'xlsx',
        role: 'TARGET_TEMPLATE' as const,
        reason: '최근 발매 세트에서 복원됨',
      }));
    setDetectedTemplates(restoredTemplates);

    setUploadedTemplate(tmpl);
    setSelectedPresetId(tmpl ? null : primaryDoc?.presetId || 'standard');
    setRawMemo(rec.rawMemo || '');
    const restoredRelease = structuredClone(rec.release);
    const restoredRiskGates = structuredClone(
      rec.release.risk_gates ?? INITIAL_RISK_GATES
    );
    const album = restoredRelease.album;
    const parsedTimeRaw =
      album.release_time.value?.match(/\d{1,2}:\d{2}/)?.[0] ?? '';
    const restoredTime: QuickMissingMeta['release_time'] =
      parsedTimeRaw === '18:00' ||
      parsedTimeRaw === '00:00' ||
      parsedTimeRaw === '12:00'
        ? parsedTimeRaw
        : '12:00';
    setQuickMeta({
      artist: (album.primary_artists.value || []).join(', '),
      release_date:
        album.release_date.value?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '',
      release_time: restoredTime,
      genre: album.genre_primary.value || '',
      label: album.label_name.value || '',
    });
    setRiskGates(restoredRiskGates);
    setBaseRelease(restoredRelease);
    setRelease(restoredRelease);
    lastExplicitSyncRef.current = {
      release: restoredRelease,
      riskGates: restoredRiskGates,
    };
    const restoredByTemplate = rec.cellOverridesByTemplate
      ? structuredClone(rec.cellOverridesByTemplate)
      : {};
    const restoredCellOverrides = structuredClone(
      primaryDoc?.cellOverrides ??
        (tmpl ? restoredByTemplate[tmpl.filename] : undefined) ??
        rec.cellOverrides ??
        {}
    );
    setCellOverridesByTemplate(restoredByTemplate);
    setCellOverrides(restoredCellOverrides);
    setDismissedKeys(new Set());
    setResolvedChanges([]);
    setParseAutoFixes([]);
    setParseInfo(null);
    setActiveSheetIndex(0);
    setSelectedCellRef(null);
    setSelectedIssueKey(null);
    hasCompiledOnce.current = true;

    const ok = await runCompileWithRelease(
      restoredRelease,
      targetMarket,
      tmpl ? null : primaryDoc?.presetId || 'standard',
      tmpl,
      {},
      restoredCellOverrides,
      { audio_files: [], cover_art: null }
    );
    if (!ok) {
      return;
    }
    setConfirmSection(1);
    setStep(2);
    setRightTab('sheet');
    toast.success(`${rec.albumTitle} 세트(${docs.length}종)를 이어서 열었습니다.`);
  };

  const {
    activeIssueItems,
    advisoryItems,
    allActiveIssueItems,
    effectiveErrorCount,
    effectiveWarnCount,
    autoFixedCells,
  } = useMemo(
    () =>
      buildUnifiedIssues({
        compileResult,
        activeSheetIndex,
        dismissedKeys,
        knownAliases,
        release,
      }),
    [compileResult, activeSheetIndex, dismissedKeys, knownAliases, release]
  );

  const {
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
  } = useReleaseExport({
    release,
    rawMemo,
    lyricsFiles,
    targetMarket,
    riskGates,
    quickMeta,
    audioTrackHints,
    artistBioText,
    inferredArtistEn,
    mediaReport,
    detectedTemplates,
    uploadedTemplate,
    selectedPresetId,
    columnOverrides,
    cellOverrides,
    cellOverridesByTemplate,
    folderName,
    audioFilesMap,
    coverFileRef,
    profileImageFiles,
    effectiveErrorCount,
    effectiveWarnCount,
    fixedCoverSummaryRef,
    fixedAudioCountRef,
    setStep,
    setConfirmSection,
  });

  const isReleaseProcessing = Boolean(isCompiling || isExporting);
  const hasReleaseWork = Boolean(
    isReleaseProcessing ||
      (!isSampleMode &&
        (classifiedFiles.length > 0 ||
          detectedTemplates.length > 0 ||
          uploadedTemplate !== null ||
          rawMemo.trim().length > 0 ||
          Object.keys(lyricsFiles).length > 0 ||
          release !== null))
  );
  useRegisterWorkGuard('release-workspace', {
    active: hasReleaseWork,
    processing: isReleaseProcessing,
    labelKo: '릴리즈 · 유통 서류 작업',
    labelEn: 'Release Workspace',
  });

  const handleApplyFixFromQueue = (item: UnifiedIssueItem, value: string) => {
    if (item.issue.rule_id === 'CRD-03' && item.sameRuleCount > 1) {
      handleApplyAllForRule('CRD-03', value);
      return;
    }
    const snap = makeSnapshot();
    const beforeVal = item.currentValue || readCurrentValueFromRelease(release, item.issue.field_key, item.cell);

    if (item.issue.field_key === 'risk_gates.youtube_content_id') {
      setRiskGates((rg) => ({
        ...rg,
        youtube_content_id: false,
        meta_rights_manager: false,
      }));
    } else if (item.issue.field_key === 'risk_gates.ai_usage_audio') {
      setRiskGates((rg) => ({
        ...rg,
        ai_usage_audio: rg.ai_usage_audio || 'NONE',
        ai_usage_composition: rg.ai_usage_composition || 'NONE',
        ai_usage_artwork: rg.ai_usage_artwork || 'NONE',
      }));
    } else if (release) {
      if (item.issue.field_key === 'album.primary_artists') {
        setQuickMeta((m) => ({ ...m, artist: value }));
      }
      const patchFix = (prev: CanonicalRelease | null) =>
        prev
          ? applyFieldFixToRelease(prev, item.issue.field_key, item.cell, value)
          : prev;
      setBaseRelease(patchFix);
      setRelease(patchFix);
    }
    const canOverrideDirectCell =
      Boolean(item.cell) &&
      !item.issue.field_key.endsWith('.explicit') &&
      !item.issue.field_key.startsWith('risk_gates.') &&
      !item.issue.field_key.startsWith('media.');
    if (canOverrideDirectCell && item.cell) {
      setCellOverrides((prev) => ({ ...prev, [item.cell!.ref]: value }));
    }

    setResolvedChanges((prev) => [
      {
        id: `${item.key}-${Date.now()}`,
        ruleId: item.issue.rule_id,
        targetLabel: item.targetLabel,
        kind: 'FIXED',
        beforeValue: beforeVal,
        afterValue: value,
        cellRef: item.cell?.ref,
        snapshot: snap,
        timestamp: Date.now(),
      },
      ...prev,
    ]);
    showToast(`${item.targetLabel} 수정 완료`, 'ok');
  };

  const handleApplyCellOverride = (cellRef: string, value: string) => {
    const snap = makeSnapshot();
    const activeSheet = compileResult?.sheets[activeSheetIndex];
    const cellObj = activeSheet?.cells.find(
      (c) => c.ref.toUpperCase() === cellRef.toUpperCase()
    );
    const fkey = cellObj?.issue?.field_key || cellObj?.mapped_key || '';
    if (fkey === 'album.primary_artists') {
      setQuickMeta((m) => ({ ...m, artist: value }));
    }
    if (release && cellObj) {
      const patchCell = (prev: CanonicalRelease | null) =>
        prev ? applyFieldFixToRelease(prev, fkey, cellObj, value) : prev;
      setBaseRelease(patchCell);
      setRelease(patchCell);
    }
    setCellOverrides((prev) => ({ ...prev, [cellRef]: value }));

    if (cellObj) {
      setResolvedChanges((prev) => [
        {
          id: `${cellRef}-${Date.now()}`,
          ruleId: cellObj.issue?.rule_id || 'EDIT',
          targetLabel: getFieldTargetLabel(fkey),
          kind: 'FIXED',
          beforeValue: cellObj.value,
          afterValue: value,
          cellRef,
          snapshot: snap,
          timestamp: Date.now(),
        },
        ...prev,
      ]);
    }
  };

  const handleApplyAllForRule = (ruleId: string, value: string) => {
    const snap = makeSnapshot();
    const activeSheet = compileResult?.sheets[activeSheetIndex];
    const matchingItems = allActiveIssueItems.filter(
      (x) => x.issue.rule_id === ruleId
    );
    const nextOverrides = { ...cellOverrides };
    let nextRel = release ? structuredClone(release) : null;
    const newFeedCards: ResolvedChangeItem[] = [];

    for (const item of matchingItems) {
      const valToUse = item.issue.suggestion_value ?? value;
      const allowCellOv =
        Boolean(item.cell) &&
        !item.issue.field_key.endsWith('.explicit') &&
        !item.issue.field_key.startsWith('risk_gates.') &&
        !item.issue.field_key.startsWith('media.');
      if (allowCellOv && item.cell) {
        nextOverrides[item.cell.ref] = valToUse;
      }
      if (nextRel) {
        nextRel = applyFieldFixToRelease(
          nextRel,
          item.issue.field_key,
          item.cell,
          valToUse
        );
      }
      newFeedCards.push({
        id: `${item.key}-${Date.now()}-${Math.random()}`,
        ruleId,
        targetLabel: item.targetLabel,
        kind: 'FIXED',
        beforeValue: item.currentValue,
        afterValue: valToUse,
        cellRef: item.cell?.ref,
        snapshot: snap,
        timestamp: Date.now(),
      });
    }
    if (activeSheet) {
      for (const c of activeSheet.cells) {
        if (c.issue?.rule_id === ruleId) {
          const fkey = c.issue.field_key || '';
          const allowCellOv =
            !fkey.endsWith('.explicit') &&
            !fkey.startsWith('risk_gates.') &&
            !fkey.startsWith('media.');
          if (allowCellOv) {
            nextOverrides[c.ref] = c.issue.suggestion_value ?? value;
          }
        }
      }
    }
    if (nextRel) {
      setBaseRelease(structuredClone(nextRel));
      setRelease(nextRel);
    }
    setCellOverrides(nextOverrides);
    if (newFeedCards.length > 0) {
      setResolvedChanges((prev) => [...newFeedCards, ...prev]);
    }
    showToast(`${ruleId} ${matchingItems.length}건 일괄 수정 완료`, 'ok');
  };

  const handleDismissIssue = (item: UnifiedIssueItem) => {
    const snap = makeSnapshot();
    const keysToDismiss =
      item.issue.rule_id === 'CRD-03'
        ? allActiveIssueItems
            .filter((x) => x.issue.rule_id === 'CRD-03')
            .map((x) => x.key)
            .concat(
              (compileResult?.qa_issues || [])
                .filter((x) => x.rule_id === 'CRD-03')
                .map((x) => getIssueKey(x))
            )
            .concat([item.key])
        : [item.key];
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      for (const k of keysToDismiss) next.add(k);
      return next;
    });
    setResolvedChanges((prev) => [
      {
        id: `dismiss-${item.key}-${Date.now()}`,
        ruleId: item.issue.rule_id,
        targetLabel: item.targetLabel,
        kind: 'DISMISSED',
        beforeValue: item.currentValue,
        afterValue: item.currentValue,
        cellRef: item.cell?.ref,
        dismissKey: item.key,
        snapshot: snap,
        timestamp: Date.now(),
      },
      ...prev,
    ]);
  };

  const handleDismissIssueGroup = (items: UnifiedIssueItem[]) => {
    if (items.length === 0) return;
    const snap = makeSnapshot();
    const first = items[0];
    const keysToDismiss = items.map((x) => x.key);
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      for (const k of keysToDismiss) next.add(k);
      return next;
    });
    setResolvedChanges((prev) => [
      {
        id: `dismiss-grp-${first.issue.rule_id}-${Date.now()}`,
        ruleId: first.issue.rule_id,
        targetLabel: `${first.targetLabel} 외 ${items.length - 1}건`,
        kind: 'DISMISSED',
        beforeValue: first.currentValue,
        afterValue: first.currentValue,
        cellRef: first.cell?.ref,
        dismissKey: first.key,
        snapshot: snap,
        timestamp: Date.now(),
      },
      ...prev,
    ]);
    showToast(`${items.length}건 원본 그대로 유지 처리했어요.`, 'ok');
  };

  const handleDismissAdvisory = (item: UnifiedIssueItem, rememberForever: boolean) => {
    const crdItems = allActiveIssueItems.filter((x) => x.issue.rule_id === 'CRD-03');
    const crdKeysFromCompile = (compileResult?.qa_issues || [])
      .filter((x) => x.rule_id === 'CRD-03')
      .map((x) => getIssueKey(x));
    setDismissedKeys((prev) => {
      const next = new Set(prev);
      for (const it of crdItems) next.add(it.key);
      for (const k of crdKeysFromCompile) next.add(k);
      next.add(item.key);
      return next;
    });

    if (rememberForever) {
      const nextAliases = new Set(knownAliases);
      for (const name of item.advisoryNames || []) {
        nextAliases.add(name);
      }
      setKnownAliases(nextAliases);
      try {
        localStorage.setItem(
          KNOWN_ALIASES_STORAGE_KEY,
          JSON.stringify(Array.from(nextAliases))
        );
      } catch {
        // ignore
      }
      setRiskGates((rg) => ({ ...rg, komca_alias_registered: true }));
      if (release) {
        setRelease((prev) =>
          prev
            ? {
                ...prev,
                risk_gates: { ...prev.risk_gates, komca_alias_registered: true },
              }
            : prev
        );
      }
      toast.info('활동명 참고를 기억했습니다.');
    }
  };

  const handleUndoChange = (ch: ResolvedChangeItem) => {
    const snap = ch.snapshot as UndoSnapshot | undefined;
    if (snap) {
      setRelease(snap.release);
      setBaseRelease(snap.baseRelease);
      setQuickMeta(snap.quickMeta);
      setRiskGates(snap.riskGates);
      setCellOverrides(snap.cellOverrides);
      setDismissedKeys(new Set(snap.dismissedKeys));
      setResolvedChanges((prev) => prev.filter((x) => x.id !== ch.id));
    } else if (ch.dismissKey) {
      setDismissedKeys((prev) => {
        const next = new Set(prev);
        next.delete(ch.dismissKey!);
        return next;
      });
      setResolvedChanges((prev) => prev.filter((x) => x.id !== ch.id));
    }
    showToast('이전 상태로 되돌렸습니다.', 'ok');
  };

  const handleJumpToIssueInSheet = (item: UnifiedIssueItem) => {
    setSelectedIssueKey(item.key);
    const targetCell = item.cell || item.navCell;
    if (targetCell && item.sheetIndex !== undefined) {
      setStep(3);
      setRightTab('sheet');
      setActiveSheetIndex(item.sheetIndex);
      setSelectedCellRef(targetCell.ref);
      setHighlightedSpan(targetCell.provenance || null);
      setGridFocusSeq((n) => n + 1);
    } else if (item.navTarget === 'portal') {
      setStep(3);
      setRightTab('portal');
    } else {
      setStep(2);
    }
  };

  const handleJumpToFirstError = () => {
    const firstErr =
      activeIssueItems.find((x) => x.issue.severity === 'ERROR') ||
      activeIssueItems[0];
    if (firstErr) {
      handleJumpToIssueInSheet(firstErr);
    } else {
      setStep(2);
    }
  };

  const handleAddTemplatesOnStep2 = async (filesInput: FileList | File[]) => {
    const allFiles = Array.from(filesInput);
    const validFiles: File[] = [];
    let firstWarning: string | null = null;
    const setWarning = (msg: string) => {
      if (!firstWarning) firstWarning = msg;
    };

    for (const file of allFiles) {
      const low = file.name.toLowerCase();
      if (/\.(zip|rar|7z|tar|gz)$/.test(low)) {
        setWarning(
          '앗, 압축 파일(.zip)은 통째로 열 수 없어요! 압축을 먼저 풀고 안에 있는 엑셀(.xlsx)이나 워드(.docx) 양식을 올려주시면 끼리가 바로 채워드릴게요!'
        );
        continue;
      }
      if (/\.(hwp|hwpx|doc|pages|numbers|odt|ods)$/.test(low)) {
        setWarning(
          '한글(.hwp)·구버전 워드(.doc) 문서는 끼리가 바로 편집할 수 없어요! 엑셀(.xlsx)이나 워드(.docx)로 다시 저장해서 올려주세요!'
        );
        continue;
      }
      if (low.endsWith('.pdf')) {
        setWarning(
          'PDF 문서는 글자가 고정되어 있어서 끼리가 칸을 채울 수 없어요! 유통사에서 받은 원본 엑셀(.xlsx)이나 워드(.docx) 양식을 올려주세요!'
        );
        continue;
      }
      if (/\.(wav|flac|mp3|m4a|aac|ogg|jpg|jpeg|png|gif|webp)$/.test(low)) {
        setWarning(
          '음원·커버 파일은 왼쪽 [아티스트 자료] 칸에 놓아주시면 끼리가 규격 검수를 도와드릴게요! 오른쪽 양식 칸에는 .xlsx, .docx, .csv 문서만 올려주세요.'
        );
        continue;
      }
      if (low.endsWith('.xls')) {
        const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
        const isOle =
          head.length >= 4 &&
          head[0] === 0xd0 &&
          head[1] === 0xcf &&
          head[2] === 0x11 &&
          head[3] === 0xe0;
        if (isOle || head.includes(0)) {
          setWarning(
            '구버전 엑셀(.xls) 파일은 끼리가 바로 편집할 수 없어요! 엑셀에서 [다른 이름으로 저장 → .xlsx]로 바꾼 뒤 올려주시면 바로 채워드릴게요!'
          );
          continue;
        }
        validFiles.push(file);
        continue;
      }
      if (low.endsWith('.xlsx') || low.endsWith('.docx')) {
        const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
        if (head.length < 2 || head[0] !== 0x50 || head[1] !== 0x4b) {
          setWarning(
            '끼리가 양식 파일을 열지 못했어요! 파일이 손상되었거나 확장자만 바뀐 파일일 수 있으니 엑셀(.xlsx)·워드(.docx)에서 다시 저장해 올려주세요!'
          );
          continue;
        }
        validFiles.push(file);
        continue;
      }
      if (low.endsWith('.csv')) {
        const head = new Uint8Array(await file.slice(0, 4096).arrayBuffer());
        const isUtf16 =
          head.length >= 2 &&
          ((head[0] === 0xff && head[1] === 0xfe) || (head[0] === 0xfe && head[1] === 0xff));
        if (!isUtf16 && head.includes(0)) {
          setWarning(
            '끼리가 양식 파일을 읽지 못했어요! 올바른 .xlsx, .docx 또는 .csv 양식 파일을 올려주세요.'
          );
          continue;
        }
        validFiles.push(file);
        continue;
      }
      setWarning('유통사 빈 양식은 .xlsx, .docx 또는 .csv 파일만 지원해요! 파일 형식을 확인해 주세요.');
    }

    if (firstWarning && validFiles.length === 0) {
      showToast(firstWarning);
      return;
    }

    const newItems: DetectedTemplateItem[] = [];
    for (const file of validFiles) {
      const b64 = await fileToBase64(file);
      const fmt: 'xlsx' | 'docx' = file.name.toLowerCase().endsWith('.docx') ? 'docx' : 'xlsx';
      await saveRecentTemplate({ filename: file.name, base64: b64 });
      newItems.push({
        filename: file.name,
        relativePath: file.name,
        base64: b64,
        format: fmt,
        role: 'TARGET_TEMPLATE',
        reason: '직접 추가한 빈 유통 양식',
      });
    }
    await refreshRecentTemplates();
    setDetectedTemplates((prev) => {
      const byName = new Map(prev.map((x) => [x.filename, x]));
      for (const n of newItems) byName.set(n.filename, n);
      return Array.from(byName.values());
    });
    if (firstWarning) {
      showToast(`${newItems.length}개 양식이 추가되었어요! (지원되지 않는 일부 파일은 건너뛰었어요)`, 'ok');
    } else {
      showToast(`${newItems.length}개 양식이 채워질 문서 목록에 추가되었습니다.`, 'ok');
    }
  };

  const handleRemoveTemplateOnStep2 = (filename: string) => {
    const remaining = detectedTemplates.filter((t) => t.filename !== filename);
    setDetectedTemplates(remaining);
    setCellOverridesByTemplate((prev) => {
      if (!(filename in prev)) return prev;
      const next = { ...prev };
      delete next[filename];
      return next;
    });
    if (uploadedTemplate?.filename === filename) {
      setUploadedTemplate(null);
      setCellOverrides({});
      if (remaining.length === 0) {
        setSelectedPresetId('standard');
      }
    }
    // 자동 감지된 양식이면 분류 목록에서도 '제외'로 바꿔야 다음 드롭 때 다시 살아나지 않는다.
    setClassifiedFiles((prev) =>
      prev.map((f) =>
        f.filename === filename && f.role === 'TARGET_TEMPLATE'
          ? { ...f, role: 'IGNORED' as const, reason: '사용자가 양식 목록에서 제외' }
          : f
      )
    );
  };

  const handleAddRecentTemplateOnStep2 = (rec: RecentTemplateRecord) => {
    const item: DetectedTemplateItem = {
      filename: rec.filename,
      relativePath: rec.filename,
      base64: rec.base64,
      format: rec.format,
      role: 'TARGET_TEMPLATE',
      reason: '최근 사용한 내 양식에서 추가',
    };
    setDetectedTemplates((prev) => {
      if (prev.some((x) => x.filename === rec.filename)) return prev;
      return [...prev, item];
    });
    showToast(`${rec.filename} 추가됨`, 'ok');
  };

  const handleProceedWithTemplatesOnStep2 = async () => {
    if (detectedTemplates.length === 0) return;
    activeVaultIdRef.current = null;
    const first = detectedTemplates[0];
    const tmpl = { base64: first.base64, filename: first.filename };
    const nextOv = cellOverridesByTemplate[first.filename] || {};
    setUploadedTemplate(tmpl);
    setSelectedPresetId(null);
    setColumnOverrides({});
    setCellOverrides(nextOv);
    await executeParseAndCompileForTemplate(null, tmpl);
  };

  const handleSwitchActiveTemplate = async (tmplItem: DetectedTemplateItem) => {
    if (!release) return;
    if (uploadedTemplate?.filename === tmplItem.filename) return;
    const tmpl = { base64: tmplItem.base64, filename: tmplItem.filename };
    const nextOv = cellOverridesByTemplate[tmplItem.filename] || {};
    setUploadedTemplate(tmpl);
    setSelectedPresetId(null);
    setActiveSheetIndex(0);
    setSelectedCellRef(null);
    setSelectedIssueKey(null);
    setCellOverrides(nextOv);
    await runCompileWithRelease(
      { ...release, risk_gates: riskGates },
      targetMarket,
      null,
      tmpl,
      {},
      nextOv,
      mediaReport
    );
  };

  const canGoEditor = Boolean(compileResult);

  const isZeroIssue = effectiveErrorCount === 0 && effectiveWarnCount === 0;
  const missingRequired = useMemo(() => computeMissingRequired(release), [release]);
  const handleRetryAnalysis = () => {
    void executeParseAndCompileForTemplate(
      uploadedTemplate ? null : selectedPresetId || 'standard',
      uploadedTemplate,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      rightTab,
      true
    );
  };

  const renderMemoHighlight = () => {
    if (!rawMemo) {
      return <p className="text-xs text-[#7A8694]">입력된 메모가 없습니다.</p>;
    }
    if (!highlightedSpan) {
      return <span className="whitespace-pre-wrap">{rawMemo}</span>;
    }
    const s = Math.max(0, Math.min(highlightedSpan.char_start, rawMemo.length));
    const e = Math.max(s, Math.min(highlightedSpan.char_end, rawMemo.length));
    return (
      <span className="whitespace-pre-wrap">
        {rawMemo.slice(0, s)}
        <mark ref={markRef} className="memo-highlight-mark font-semibold">
          {rawMemo.slice(s, e)}
        </mark>
        {rawMemo.slice(e)}
      </span>
    );
  };

  const renderSpreadsheetGrid = () =>
    compileResult ? (
      <Suspense
        fallback={
          <div className="flex min-h-[260px] items-center justify-center rounded-xl border border-white/[0.08] bg-[#111114] text-xs text-zinc-400">
            검수 시트를 불러오는 중입니다...
          </div>
        }
      >
        <SheetReviewGrid
          compileResult={compileResult}
          dismissedKeys={dismissedKeys}
          onDismissIssueKey={(k) => {
            const found = activeIssueItems.find((x) => x.key === k);
            if (found) handleDismissIssue(found);
          }}
          activeSheetIndex={activeSheetIndex}
          onChangeActiveSheet={setActiveSheetIndex}
          selectedCellRef={selectedCellRef}
          onSelectCell={(c) => {
            setSelectedCellRef(c ? c.ref : null);
            if (c?.issue && !dismissedKeys.has(getIssueKey(c.issue))) {
              setSelectedIssueKey(getIssueKey(c.issue));
            } else if (c?.provenance) {
              setHighlightedSpan(c.provenance);
            }
          }}
          onHighlightProvenance={(sp) => {
            setHighlightedSpan(sp);
          }}
          onApplyCellOverride={handleApplyCellOverride}
          onApplyAllForRule={handleApplyAllForRule}
          onOverrideColumn={(hdr, key) =>
            setColumnOverrides((prev) => {
              const next = { ...prev, [hdr]: key };
              if (compileResult?.template_fingerprint) {
                saveLocalHeaderOverrides(compileResult.template_fingerprint, next);
              }
              return next;
            })
          }
          columnOverrides={columnOverrides}
          effectiveErrorCount={effectiveErrorCount}
          effectiveWarnCount={effectiveWarnCount}
          editedRefs={Object.keys(cellOverrides)}
          focusRequestSeq={gridFocusSeq}
          onOpenBasicInfoEdit={() => {
            setStep(2);
          }}
        />
      </Suspense>
    ) : null;

  const isSplitPaneStep = step === 2 || step === 3;

  return (
    <div
      className={`kkiri-app-bg flex flex-col text-[#F1F2F2] ${
        isSplitPaneStep
          ? activePlayerTrack
            ? 'min-h-[calc(100dvh-188px)] md:h-[calc(100dvh-116px)] md:overflow-hidden'
            : 'min-h-[calc(100dvh-124px)] md:h-[calc(100dvh-52px)] md:overflow-hidden'
          : activePlayerTrack
            ? 'min-h-[calc(100dvh-188px)] md:min-h-[calc(100dvh-116px)]'
            : 'min-h-[calc(100dvh-124px)] md:min-h-[calc(100dvh-52px)]'
      }`}
    >
      <div className="mx-auto flex min-h-0 w-full max-w-[1360px] flex-1 flex-col px-3 pb-6 pt-4 sm:px-5 sm:pb-8">
        <StepIndicator
          currentStep={step}
          canGoEditor={canGoEditor}
          canGoExport={canGoEditor && (hasVisitedResultStep || step >= 3)}
          onGoStep={(next) => {
            if (next >= 3) setHasVisitedResultStep(true);
            setStep(next);
          }}
          errorCount={effectiveErrorCount}
          warnCount={effectiveWarnCount}
          hasCompiled={step === 3 && Boolean(compileResult)}
          templateFormat={
            compileResult?.file_format ||
            (uploadedTemplate?.filename.toLowerCase().endsWith('.docx')
              ? 'docx'
              : uploadedTemplate?.filename.toLowerCase().endsWith('.csv')
                ? 'csv'
                : 'xlsx')
          }
          isExporting={isExporting}
          detectedTemplatesCount={detectedTemplates.length}
          savedExportDirName={savedExportDirName}
          missingRequired={missingRequired}
          onGoMaterials={() => setStep(1)}
          onExportFolder={() => void handleExportFolder(false)}
          onChangeExportDir={() => void handleExportFolder(true)}
          onExportDoc={(k) => void handleExport(k)}
          onJumpToFirstError={() => {
            handleJumpToFirstError();
          }}
        />

        <div
          className={
            isSplitPaneStep
              ? 'mt-2 flex min-h-0 flex-1 flex-col rounded-2xl border border-white/[0.08] bg-[#121216] shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:mt-2.5 md:overflow-hidden'
              : 'mt-2 flex flex-1 flex-col gap-3 sm:mt-2.5'
          }
        >
      {busyNotice && (
        <div
          className={
            isSplitPaneStep
              ? 'border-b border-white/[0.06] p-3 sm:p-4'
              : 'rounded-2xl border border-white/[0.08] bg-[#121216] p-3 sm:p-4'
          }
        >
          <KkiriBusyBanner
            context="release"
            actionLabel="닫기"
            onAction={() => setBusyNotice(false)}
          />
        </div>
      )}
      {pendingCount > 0 && (
        <div
          className={
            isSplitPaneStep
              ? 'flex flex-wrap items-center justify-between gap-2.5 border-b border-[#1ed760]/25 bg-[#1ed760]/[0.07] px-4 py-2 text-[12px]'
              : 'flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1ed760]/30 bg-[#0d2918]/75 px-4 py-2.5 text-[12px]'
          }
        >
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#1ed760]" />
            <span className="font-semibold text-zinc-100">
              스튜디오에서 보낸 파일 {pendingCount}건
            </span>
            <span className="truncate text-zinc-400">
              ({pendingFiles.map((f) => f.label).join(', ')})
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={handleAcceptPendingStudioFiles}
              className="rounded-lg bg-[#1ed760] px-3 py-1 text-[11.5px] font-semibold text-[#09090b] transition hover:brightness-105"
            >
              가져오기
            </button>
            <button
              type="button"
              onClick={handleDismissPendingStudioFiles}
              className="rounded-lg border border-white/[0.1] bg-[#18181b] px-2.5 py-1 text-[11.5px] text-zinc-300 transition hover:bg-[#27272a]"
            >
              무시
            </button>
          </div>
        </div>
      )}
      {step === 1 && (
        <Step1DropAll
          addedSources={addedSources}
          rawMemo={rawMemo}
          onChangeMemo={setRawMemo}
          lyricsCount={Object.keys(lyricsFiles).length}
          mediaReport={mediaReport}
          coverPreviewUrl={coverPreviewUrl}
          ignoredFiles={ignoredFiles}
          classifiedFiles={classifiedFiles}
          duplicateAudioGroups={duplicateAudioGroups}
          hasCoverHandle={Boolean(coverFileRef.current)}
          hasAudioHandles={Object.keys(audioFilesMap).length > 0}
          detectedTemplates={detectedTemplates}
          recentTemplatesCount={recentTemplates.length}
          backendStatus={backendStatus}
          isCompiling={isCompiling}
          onResolveDuplicateGroup={handleResolveDuplicateGroup}
          onOpenCoverFix={() => setCoverFixOpen(true)}
          onOpenAudioFix={() => setAudioFixOpen(true)}
          onOverrideFileRole={handleOverrideFileRole}
          onRemoveClassifiedFile={handleRemoveClassifiedFile}
          onDropDataTransfer={(dt) => {
            void extractFilesFromDropEvent(dt).then(({ files, rootFolderName }) => {
              void handleScannedEntries(files, rootFolderName, hasExistingMaterials);
            });
          }}
          onPickFolderFiles={(fl) => {
            const { files, rootFolderName } = extractFilesFromInput(fl);
            void handleScannedEntries(files, rootFolderName, hasExistingMaterials);
          }}
          onPickIndividualFiles={(fl) => {
            const { files, rootFolderName } = extractFilesFromInput(fl);
            void handleScannedEntries(files, rootFolderName, hasExistingMaterials);
          }}
          onAddTemplates={(fl) => {
            activeVaultIdRef.current = null;
            void handleAddTemplatesOnStep2(fl);
          }}
          onRemoveTemplate={handleRemoveTemplateOnStep2}
          onOpenStudio={() => setLoginOpen(true)}
          onProceedWithTemplates={() => void handleProceedWithTemplatesOnStep2()}
          onProceedStandardSheet={() => {
            activeVaultIdRef.current = null;
            setSelectedPresetId('standard');
            setUploadedTemplate(null);
            setColumnOverrides({});
            void executeParseAndCompileForTemplate('standard', null);
          }}
          onProceedWebPortalOnly={() => {
            activeVaultIdRef.current = null;
            setSelectedPresetId('standard');
            setUploadedTemplate(null);
            setColumnOverrides({});
            void executeParseAndCompileForTemplate(
              'standard',
              null,
              undefined,
              undefined,
              undefined,
              undefined,
              undefined,
              'portal'
            );
          }}
          onSimulateSampleFolder={() => void handleSimulateSampleFolder()}
          onClearAll={() => handleClearAll(false)}
        />
      )}

      {step === 2 && compileResult && (
        <Suspense fallback={<div className="py-12 text-center text-xs text-zinc-400">2단계 확인 화면을 불러오는 중입니다...</div>}>
          <Step2ConfirmWorkspace
          compileResult={compileResult}
          albumTitle={release?.album.title_kr.value || ''}
          missingRequired={missingRequired}
          parseInfo={parseInfo}
          isCompiling={isCompiling}
          onRetryAnalysis={handleRetryAnalysis}
          onGoMaterials={() => setStep(1)}
          onGoResult={(targetTab) => {
            if (targetTab) setRightTab(targetTab);
            setStep(3);
          }}
          activeSection={confirmSection}
          onChangeActiveSection={setConfirmSection}
          effectiveErrorCount={effectiveErrorCount}
          effectiveWarnCount={effectiveWarnCount}
          activeIssueItems={activeIssueItems}
          advisoryItems={advisoryItems}
          targetMarket={targetMarket}
          selectedIssueKey={selectedIssueKey}
          onSelectIssueKey={setSelectedIssueKey}
          onChangeActiveSheetIndex={setActiveSheetIndex}
          onChangeSelectedCellRef={setSelectedCellRef}
          onChangeHighlightedSpan={setHighlightedSpan}
          onApplyFixFromQueue={handleApplyFixFromQueue}
          onApplyAllForRule={handleApplyAllForRule}
          onDismissIssue={handleDismissIssue}
          onDismissIssueGroup={handleDismissIssueGroup}
          onDismissAdvisory={handleDismissAdvisory}
          hasCoverHandle={Boolean(coverFileRef.current)}
          hasAudioHandles={Object.keys(audioFilesMap).length > 0}
          onOpenCoverFix={() => setCoverFixOpen(true)}
          onOpenAudioFix={() => setAudioFixOpen(true)}
          resolvedChanges={resolvedChanges}
          parseAutoFixes={parseAutoFixes}
          autoFixedCells={autoFixedCells}
          onUndoChange={handleUndoChange}
          quickMeta={quickMeta}
          onChangeAlbumTitle={handleChangeAlbumTitle}
          onChangeQuickMeta={handleQuickMetaChange}
          onToggleTitleTrack={handleToggleTitleTrack}
          onToggleExplicit={handleToggleExplicit}
          onBulkExplicit={handleBulkExplicit}
          onUpdateTrackField={handleUpdateTrackField}
          riskGates={riskGates}
          onChangeRiskGates={setRiskGates}
          tracks={release?.tracks || []}
          onChangeTrackAI={handleChangeTrackAI}
          onSetAllTracksNoAI={handleSetAllTracksNoAI}
          onBulkSetTracksAI={handleBulkSetTracksAI}
          renderMemoHighlight={renderMemoHighlight}
          detectedTemplates={detectedTemplates}
          uploadedTemplateFilename={uploadedTemplate?.filename ?? null}
          onInspectTemplateInResult={(tmpl) => {
            void handleSwitchActiveTemplate(tmpl);
            setRightTab('sheet');
            setStep(3);
          }}
        />
        </Suspense>
      )}

      {step === 3 && compileResult && (
        <Suspense fallback={<div className="py-12 text-center text-xs text-zinc-400">3단계 문서 검수 화면을 불러오는 중입니다...</div>}>
          <Step3ResultWorkspace
          compileResult={compileResult}
          missingRequired={missingRequired}
          effectiveErrorCount={effectiveErrorCount}
          effectiveWarnCount={effectiveWarnCount}
          activeIssueItems={activeIssueItems}
          isCompiling={isCompiling}
          rightTab={rightTab}
          onChangeRightTab={setRightTab}
          onGoConfirm={() => setStep(2)}
          onGoExport={() => {
            setHasVisitedResultStep(true);
            setStep(4);
          }}
          onJumpToIssue={handleJumpToIssueInSheet}
          detectedTemplates={detectedTemplates}
          uploadedTemplateFilename={uploadedTemplate?.filename ?? null}
          cellOverrides={cellOverrides}
          cellOverridesByTemplate={cellOverridesByTemplate}
          onSwitchActiveTemplate={(tmpl) => void handleSwitchActiveTemplate(tmpl)}
          savedExportDirName={savedExportDirName}
          onChangeExportDir={() => void handleExportFolder(true)}
          audioCount={
            isSampleMode && Object.keys(audioFilesMap).length === 0
              ? mediaReport.audio_files.length
              : Object.keys(audioFilesMap).length
          }
          hasCover={Boolean(coverFileRef.current) || (isSampleMode && Boolean(mediaReport.cover_art))}
          lyricsCount={Object.keys(lyricsFiles).length}
          tracks={release?.tracks || []}
          onChangeTrackAI={handleChangeTrackAI}
          onSetAllTracksNoAI={handleSetAllTracksNoAI}
          selectedCellRef={selectedCellRef}
          dismissedKeys={dismissedKeys}
          onSelectIssueKey={setSelectedIssueKey}
          onChangeSelectedCellRef={setSelectedCellRef}
          onChangeHighlightedSpan={setHighlightedSpan}
          onApplyCellOverride={handleApplyCellOverride}
          renderSpreadsheetGrid={renderSpreadsheetGrid}
          renderMemoHighlight={renderMemoHighlight}
        />
        </Suspense>
      )}

      {step === 4 && compileResult && release && (
        <Suspense fallback={<div className="py-12 text-center text-xs text-zinc-400">4단계 내보내기 화면을 불러오는 중입니다...</div>}>
          <Step4ExportWorkspace
          release={release}
          compileResult={compileResult}
          fallbackFolderName={folderName}
          detectedTemplates={detectedTemplates}
          uploadedTemplateFilename={uploadedTemplate?.filename ?? null}
          selectedPresetId={selectedPresetId}
          audioCount={
            isSampleMode && Object.keys(audioFilesMap).length === 0
              ? mediaReport.audio_files.length
              : Object.keys(audioFilesMap).length
          }
          hasCover={Boolean(coverFileRef.current) || (isSampleMode && Boolean(mediaReport.cover_art))}
          lyricsCount={Object.keys(lyricsFiles).length}
          profileCount={profileImageFiles.length}
          missingRequired={missingRequired}
          effectiveErrorCount={effectiveErrorCount}
          savedExportDirName={savedExportDirName}
          isExporting={isExporting}
          lastExportSummary={lastExportSummary}
          onExportFolder={() => void handleExportFolder(false)}
          onChangeExportDir={() => void handleExportFolder(true)}
          onExportDoc={(k) => void handleExport(k)}
          onExportDdexZip={() => void handleExportDdexZip()}
          onExportRoyaltySeedCsv={() => void handleExportRoyaltySeedCsv()}
          onGoBackToDocs={() => setStep(3)}
          onGoConfirm={() => setStep(2)}
          onGoHome={() => {
            setLastExportSummary(null);
            setStep(1);
          }}
        />
        </Suspense>
      )}
        </div>
      </div>

      {loginOpen && (
        <Suspense fallback={null}>
          <StudioLoginModal
            open={loginOpen}
            profile={studioProfile}
            vaultItems={vaultItems}
            recentTemplates={recentTemplates}
            isCompiling={isCompiling}
            onClose={() => setLoginOpen(false)}
            onSaveProfile={(p) =>
              handleSaveStudioProfile(p, (labelName) => {
                if (!quickMeta.label) {
                  handleQuickMetaChange({ ...quickMeta, label: labelName });
                }
              })
            }
            onLogout={handleLogoutStudioProfile}
            onOpenVaultItem={(rec) => void handleOpenVaultItem(rec)}
            onDownloadVaultDoc={handleDownloadVaultDoc}
            onExtractTemplateFromVault={(doc, pinFavorite) =>
              handleExtractTemplateFromVault(doc, pinFavorite, (item) => {
                setDetectedTemplates((prev) => {
                  if (prev.some((x) => x.filename === item.filename)) return prev;
                  return [...prev, item];
                });
                if (step !== 1) {
                  setStep(1);
                  setConfirmSection(1);
                }
                toast.success(`'${item.filename}' 빈 서식만 현재 작업에 추가했습니다.`);
              })
            }
            onDeleteVaultItem={handleDeleteVaultItem}
            onUseRecentTemplate={(rec) => {
              handleAddRecentTemplateOnStep2(rec);
              setLoginOpen(false);
            }}
            onDeleteRecentTemplate={handleDeleteRecentTemplate}
          />
        </Suspense>
      )}

      {coverFixOpen && (
        <Suspense fallback={null}>
          <CoverFixModal
            open={coverFixOpen}
            coverFile={coverFileRef.current}
            currentReport={mediaReport.cover_art ?? null}
            onClose={() => setCoverFixOpen(false)}
            onApplyFixedCover={handleApplyFixedCover}
          />
        </Suspense>
      )}

      {audioFixOpen && (
        <Suspense fallback={null}>
          <AudioFixModal
            open={audioFixOpen}
            audioReports={mediaReport.audio_files}
            audioFilesMap={audioFilesMap}
            tracks={release?.tracks || []}
            onClose={() => setAudioFixOpen(false)}
            onApplyFixedAudios={handleApplyFixedAudios}
          />
        </Suspense>
      )}

      <StatusProgressOverlay
        visible={isCompiling || isExporting}
        isExporting={isExporting}
      />

      <KkiriMediaPopHelper
        visible={
          step === 1 &&
          !coverFixOpen &&
          !audioFixOpen &&
          !loginOpen &&
          !exportSetupOpen
        }
        mediaReport={mediaReport}
        hasCoverHandle={Boolean(coverFileRef.current)}
        hasAudioHandles={Object.keys(audioFilesMap).length > 0}
        coverFixApplied={coverFixApplied}
        audioFixApplied={audioFixApplied}
        onOpenCoverFix={() => setCoverFixOpen(true)}
        onOpenAudioFix={() => setAudioFixOpen(true)}
      />

      <ExportSetupModal
        open={exportSetupOpen}
        onClose={() => setExportSetupOpen(false)}
        onConfirm={() => void handleConfirmExportDirAndSave()}
      />
    </div>
  );
}

export default App;
