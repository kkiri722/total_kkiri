import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardPaste,
  FileText,
  FolderPlus,
  Globe,
  Image as ImageIcon,
  Loader2,
  Music2,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { LocalMediaQAReport } from '../types/release';
import type {
  ClassifiedFileItem,
  DetectedTemplateItem,
  FileRole,
} from '../utils/fileClassifier';
import type { DuplicateAudioGroup, IgnoredFileItem } from '../utils/folderScanner';
import { hasFixableAudioIssue } from '../utils/localMediaFixer';
import { DuplicateMasterResolver } from './DuplicateMasterResolver';
import { KkiriStepCheckpoint, type KkiriCheckpointItem } from './KkiriStepCheckpoint';

interface Step1DropAllProps {
  addedSources: string[];
  rawMemo: string;
  onChangeMemo: (val: string) => void;
  lyricsCount: number;
  mediaReport: LocalMediaQAReport;
  coverPreviewUrl: string | null;
  ignoredFiles: IgnoredFileItem[];
  classifiedFiles: ClassifiedFileItem[];
  duplicateAudioGroups?: DuplicateAudioGroup[];
  hasCoverHandle?: boolean;
  hasAudioHandles?: boolean;
  detectedTemplates: DetectedTemplateItem[];
  recentTemplatesCount: number;
  backendStatus?: 'waking' | 'ready' | 'offline';
  isCompiling: boolean;
  onResolveDuplicateGroup?: (groupId: string, chosenFilename: string) => void;
  onOpenCoverFix?: () => void;
  onOpenAudioFix?: () => void;
  onOverrideFileRole: (fileId: string, newRole: FileRole) => void;
  onRemoveClassifiedFile: (fileId: string) => void;
  onDropDataTransfer: (dt: DataTransfer) => void;
  onPickFolderFiles: (files: FileList) => void;
  onPickIndividualFiles: (files: FileList) => void;
  onAddTemplates: (files: FileList | File[]) => void;
  onRemoveTemplate: (filename: string) => void;
  onOpenStudio: () => void;
  onProceedWithTemplates: () => void;
  onProceedStandardSheet: () => void;
  onProceedWebPortalOnly: () => void;
  onSimulateSampleFolder: () => void;
  onClearAll: () => void;
}

const ROLE_BADGES: Record<FileRole, { label: string; cls: string }> = {
  AUDIO_MASTER: { label: '마스터 음원', cls: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30' },
  COVER_ART: { label: '대표 커버', cls: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30' },
  PROFILE_IMAGE: { label: '프로필 사진', cls: 'bg-sky-500/12 text-sky-300 border-sky-500/30' },
  SENSITIVE_DOC: { label: '로컬 보호', cls: 'bg-amber-500/12 text-amber-200 border-amber-500/30' },
  LYRICS: { label: '가사', cls: 'bg-teal-500/12 text-teal-300 border-teal-500/30' },
  ALBUM_MEMO: { label: '소개·크레딧', cls: 'bg-indigo-500/12 text-indigo-300 border-indigo-500/30' },
  ARTIST_BIO: { label: '아티스트 소개', cls: 'bg-cyan-500/12 text-cyan-300 border-cyan-500/30' },
  TARGET_TEMPLATE: { label: '빈 양식', cls: 'bg-emerald-500/15 text-emerald-200 border-emerald-500/40' },
  EXAMPLE_TEMPLATE: { label: '예시 제외', cls: 'bg-amber-500/12 text-amber-300 border-amber-500/30' },
  SOURCE_SHEET: { label: '기존 작성본', cls: 'bg-slate-500/15 text-slate-300 border-slate-500/30' },
  IGNORED: { label: '제외', cls: 'bg-white/5 text-[#7A8694] border-white/10' },
};

export function Step1DropAll({
  addedSources,
  rawMemo,
  onChangeMemo,
  lyricsCount,
  mediaReport,
  coverPreviewUrl,
  ignoredFiles,
  classifiedFiles,
  duplicateAudioGroups = [],
  hasCoverHandle = false,
  hasAudioHandles = false,
  detectedTemplates,
  recentTemplatesCount,
  backendStatus = 'ready',
  isCompiling,
  onResolveDuplicateGroup,
  onOpenCoverFix,
  onOpenAudioFix,
  onOverrideFileRole,
  onRemoveClassifiedFile,
  onDropDataTransfer,
  onPickFolderFiles,
  onPickIndividualFiles,
  onAddTemplates,
  onRemoveTemplate,
  onOpenStudio,
  onProceedWithTemplates,
  onProceedStandardSheet,
  onProceedWebPortalOnly,
  onSimulateSampleFolder,
  onClearAll,
}: Step1DropAllProps) {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const templateInputRef = useRef<HTMLInputElement | null>(null);

  const [isDragging, setIsDragging] = useState(false);
  const [isDraggingTmpl, setIsDraggingTmpl] = useState(false);
  const [showMemoBox, setShowMemoBox] = useState(false);
  const [showClassifierDetails, setShowClassifierDetails] = useState(false);
  const [confirmOverwriteId, setConfirmOverwriteId] = useState<string | null>(null);

  const audioCount = mediaReport.audio_files.length;
  const hasCover = Boolean(mediaReport.cover_art);
  const hasMemo = Boolean(rawMemo.trim());
  const templateCount = detectedTemplates.length;
  const coverNeedsFix = Boolean(
    hasCoverHandle && mediaReport.cover_art && mediaReport.cover_art.status !== 'PASS'
  );
  const audioNeedsFix = hasAudioHandles && hasFixableAudioIssue(mediaReport.audio_files);
  const dupCount = duplicateAudioGroups.length;

  const hasArtistSources =
    audioCount > 0 ||
    hasCover ||
    hasMemo ||
    lyricsCount > 0 ||
    classifiedFiles.some(
      (f) =>
        f.role === 'SOURCE_SHEET' ||
        f.role === 'ALBUM_MEMO' ||
        f.role === 'ARTIST_BIO' ||
        f.role === 'LYRICS' ||
        f.role === 'AUDIO_MASTER' ||
        f.role === 'COVER_ART'
    );

  const hasMaterials =
    addedSources.length > 0 ||
    hasArtistSources ||
    templateCount > 0;

  const artistSourceLabels = addedSources.filter(
    (s) => !/\.(xlsx|xls|csv|docx)$/i.test(s)
  );

  const activeTemplateNames = new Set(detectedTemplates.map((t) => t.filename));
  const sourceSheets = classifiedFiles.filter(
    (f) => f.role === 'SOURCE_SHEET' && !activeTemplateNames.has(f.filename)
  );

  // Global paste handler for KakaoTalk / text memos on Step 1
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) {
        return;
      }
      const txt = e.clipboardData?.getData('text/plain');
      if (txt && txt.trim().length > 10) {
        onChangeMemo(rawMemo ? `${rawMemo}\n\n${txt.trim()}` : txt.trim());
        setShowMemoBox(true);
        toast.success('클립보드 메모가 추가되었습니다.');
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [rawMemo, onChangeMemo]);

  return (
    <div className="flex flex-1 flex-col items-center overflow-y-auto px-4 py-6 sm:px-6 sm:py-8">
      <div className="mx-auto my-auto w-full max-w-6xl space-y-5">
        {/* Hidden file/folder inputs stay mounted in both empty and active modes */}
        <input
          ref={folderInputRef}
          id="step1-folder-input"
          aria-label="발매 폴더 추가"
          type="file"
          multiple
          {...({ webkitdirectory: '', directory: '' } as Record<string, string>)}
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onPickFolderFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={filesInputRef}
          id="step1-files-input"
          aria-label="파일 여러 개 추가"
          type="file"
          multiple
          accept=".wav,.flac,.jpg,.jpeg,.png,.txt,.md,.csv,.xlsx,.docx"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onPickIndividualFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={templateInputRef}
          id="step1-template-input"
          aria-label="유통사 빈 양식 추가"
          type="file"
          multiple
          accept=".xlsx,.xls,.csv,.docx"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files.length > 0) {
              onAddTemplates(e.target.files);
              e.target.value = '';
            }
          }}
        />

        {/* Unified Main Studio Card matching Step0Home geometry */}
        <section className="kkiri-hero-bg flex flex-col rounded-2xl border border-white/12 px-6 py-6 shadow-2xl shadow-black/40 sm:px-8 sm:py-7 lg:min-h-[480px]">
          {/* Top Workspace Header Row (consistent across empty and populated states) */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div className="min-w-0">
              <h1 className="text-lg font-extrabold tracking-tight text-[#F2F6FC] sm:text-xl">
                자료 · 유통 양식 정리
              </h1>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {!hasMaterials ? (
                <button
                  type="button"
                  onClick={onSimulateSampleFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-1.5 text-xs font-semibold text-[#D4D4D8] transition hover:border-[#22C55E]/55 hover:text-white cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                  샘플 체험
                </button>
              ) : (
                <>
                  {classifiedFiles.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setShowClassifierDetails((v) => !v)}
                      className="rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] hover:text-[#F2F6FC] cursor-pointer"
                    >
                      {showClassifierDetails ? '파일 목록 접기 ▲' : `파일 ${classifiedFiles.length}개 ▼`}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onClearAll}
                    title="전체 비우기"
                    className="inline-flex items-center gap-1 rounded-lg border border-white/12 bg-white/[0.04] px-2.5 py-1.5 text-xs font-medium text-[#A3B1C2] transition hover:border-rose-500/40 hover:text-rose-300 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    초기화
                  </button>
                </>
              )}
            </div>
          </div>

          {(() => {
            const items: KkiriCheckpointItem[] = [
              {
                id: 'memo',
                label: '메모·소개',
                statusText: hasMemo ? `입력됨 (${rawMemo.trim().length}자)` : '미입력',
                tone: hasMemo ? 'ready' : hasMaterials ? 'attention' : 'neutral',
                onClick: () => setShowMemoBox(true),
                title: '클릭하여 메모/발매정보 입력창 열기',
              },
              {
                id: 'audio',
                label: '마스터 음원',
                statusText:
                  audioCount === 0
                    ? '대기 중'
                    : dupCount > 0
                      ? `${audioCount}곡 · 중복 ${dupCount}그룹 선택 필요`
                      : audioNeedsFix
                        ? `${audioCount}곡 · WAV 보정 권장`
                        : `${audioCount}곡 OK`,
                tone:
                  audioCount === 0
                    ? 'neutral'
                    : dupCount > 0 || audioNeedsFix
                      ? 'attention'
                      : 'ready',
                onClick: audioNeedsFix && onOpenAudioFix ? onOpenAudioFix : undefined,
                title: audioNeedsFix ? '클릭하여 44.1kHz WAV 규격 맞추기' : undefined,
              },
              {
                id: 'cover',
                label: '앨범 커버',
                statusText: !hasCover
                  ? '대기 중'
                  : coverNeedsFix && mediaReport.cover_art
                    ? `${mediaReport.cover_art.width}×${mediaReport.cover_art.height} · 보정 권장`
                    : mediaReport.cover_art
                      ? `${mediaReport.cover_art.width}×${mediaReport.cover_art.height} OK`
                      : '확인됨',
                tone: !hasCover ? 'neutral' : coverNeedsFix ? 'attention' : 'ready',
                onClick: coverNeedsFix && onOpenCoverFix ? onOpenCoverFix : undefined,
                title: coverNeedsFix ? '클릭하여 3000×3000 sRGB JPG로 보정하기' : undefined,
              },
              {
                id: 'template',
                label: '유통 양식',
                statusText:
                  templateCount > 0
                    ? `${templateCount}개 준비됨`
                    : '미선택',
                tone: templateCount > 0 ? 'ready' : 'neutral',
                onClick: templateCount === 0 ? () => templateInputRef.current?.click() : undefined,
                title: templateCount === 0 ? '빈 유통 양식(.xlsx/.docx) 추가하기' : undefined,
              },
            ];

            const overallTone = !hasMaterials
              ? 'neutral'
              : dupCount > 0 || coverNeedsFix || audioNeedsFix || !hasMemo
                ? 'attention'
                : 'ready';

            const headline = !hasMaterials
              ? '자료와 빈 양식을 올려주세요'
              : dupCount > 0
                ? '중복 음원이 있어요. 최종 마스터 1개만 고르세요'
                : coverNeedsFix || audioNeedsFix
                  ? '규격 보정만 확인하고 넘어가세요'
                  : !hasMemo
                    ? '메모·크레딧을 넣으면 정확도가 높아집니다'
                    : templateCount > 0
                      ? '준비가 끝났어요. 다음 단계로 넘어가세요'
                      : '빈 양식을 넣거나 표준 시트로 진행하세요';

            return (
              <div className="mb-4">
                <KkiriStepCheckpoint
                  stepLabel="1단계 점검"
                  headline={headline}
                  overallTone={overallTone}
                  items={items}
                  showMascot={false}
                />
              </div>
            );
          })()}

          {/* Equal-Height Desktop Web 2-Column Split Workspace (always rendered) */}
          <div className="grid flex-1 grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
            {/* LEFT COLUMN (7 cols): 아티스트 자료 — 직접 드롭 가능 */}
            <section
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragging(false);
                if (e.dataTransfer) {
                  onDropDataTransfer(e.dataTransfer);
                }
              }}
              className={`flex min-h-[340px] flex-col rounded-xl border p-5 transition lg:col-span-7 lg:min-h-[370px] ${
                isDragging
                  ? 'border-[#22C55E] bg-[#22C55E]/[0.08] kkiri-brand-ring'
                  : 'border-[#25252D] bg-[#131318]'
              }`}
            >
            {/* Left Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-[#F2F6FC]">아티스트 자료</h2>
                {artistSourceLabels.length > 0 ? (
                  <span className="inline-flex max-w-[280px] items-center gap-1.5 truncate rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-xs font-semibold text-[#F3F6FA]">
                    {coverPreviewUrl && (
                      <img
                        src={coverPreviewUrl}
                        alt="커버"
                        className="h-4 w-4 shrink-0 rounded object-cover"
                      />
                    )}
                    <span className="truncate">
                      {artistSourceLabels.length === 1
                        ? `${artistSourceLabels[0]}`
                        : `${artistSourceLabels[0]} 외 ${artistSourceLabels.length - 1}건`}
                    </span>
                  </span>
                ) : !hasArtistSources ? (
                  <span className="rounded-md border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#9AA8BA]">
                    대기 중
                  </span>
                ) : null}
              </div>

              {hasArtistSources && (
                <span className="rounded-md border border-emerald-400/35 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                  자료 준비됨
                </span>
              )}
            </div>

            {/* Left Body */}
            <div className="mt-3.5 flex flex-1 flex-col">
              {!hasArtistSources ? (
                <div className="flex flex-1 flex-col items-center justify-center rounded-xl border-2 border-dashed border-[#22C55E]/40 bg-[#101014] px-5 py-8 text-center">
                  <img
                    src="/kkiri-loading.webp"
                    alt="KKIRI"
                    className="h-14 w-14 rounded-xl object-contain"
                  />
                  <p className="mt-3 text-sm font-extrabold text-[#F2F6FC] sm:text-base">
                    폴더나 파일을 여기에 놓아주세요
                  </p>
                  <p className="mt-1 max-w-md text-xs leading-relaxed text-[#9AA8BA]">
                    <span className="font-semibold text-[#D9E2EC]">Ctrl+V</span>로 메모를 붙여넣을 수도 있어요
                  </p>
                  <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="kkiri-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold cursor-pointer"
                    >
                      <FolderPlus className="h-4 w-4" />
                      폴더 통째로 넣기
                    </button>
                    <button
                      type="button"
                      onClick={() => filesInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-3.5 py-2 text-xs font-semibold text-[#F1F2F2] transition hover:border-[#22C55E]/55 hover:bg-[#27272C] cursor-pointer"
                    >
                      <Plus className="h-3.5 w-3.5 text-[#34D399]" />
                      파일 추가
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowMemoBox((v) => !v)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-3.5 py-2 text-xs font-semibold text-[#F1F2F2] transition hover:border-[#22C55E]/55 hover:bg-[#27272C] cursor-pointer"
                    >
                      <ClipboardPaste className="h-3.5 w-3.5 text-[#22C55E]" />
                      메모 입력 / Ctrl+V
                    </button>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Compact Top Add/Drop Strip */}
                  <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-dashed border-[#22C55E]/45 bg-[#101014] px-3.5 py-2.5">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <img
                        src="/kkiri-loading.webp"
                        alt="KKIRI"
                        className="h-9 w-9 shrink-0 rounded-lg object-contain"
                      />
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#F2F6FC]">
                          추가 파일이나 폴더, 여기로 던져주세요
                        </p>
                        <p className="truncate text-[11px] text-[#9AA8BA]">
                          음원·커버·가사·텍스트 · Ctrl+V 메모 추가
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => folderInputRef.current?.click()}
                        className="kkiri-gradient-btn inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-extrabold cursor-pointer"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                        폴더 추가
                      </button>
                      <button
                        type="button"
                        onClick={() => filesInputRef.current?.click()}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-2.5 py-1.5 text-xs font-semibold text-[#F1F2F2] hover:border-[#22C55E]/55 cursor-pointer"
                      >
                        <Plus className="h-3.5 w-3.5 text-[#22C55E]" />
                        파일 추가
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowMemoBox((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-2.5 py-1.5 text-xs font-semibold text-[#F1F2F2] hover:border-[#22C55E]/55 cursor-pointer"
                      >
                        <ClipboardPaste className="h-3.5 w-3.5 text-[#A3B1C2]" />
                        메모
                      </button>
                    </div>
                  </div>

                  {/* 2x2 Visual Media Status Grid */}
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {/* 1. 음원 */}
                    <div
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                        audioCount > 0
                          ? 'border-white/10 bg-[#151C28]'
                          : 'border-amber-500/30 bg-amber-500/[0.06]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05]">
                          {audioCount > 0 ? (
                            <Music2 className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-amber-300" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#F2F6FC]">
                            {audioCount > 0 ? `음원 ${audioCount}곡` : '음원 없음'}
                          </p>
                          <p className="truncate text-[11px] text-[#9AA8BA]">
                            {audioCount > 0 ? 'WAV / FLAC 마스터 인식됨' : '음원 파일을 추가해 주세요'}
                          </p>
                        </div>
                      </div>
                      {audioCount > 0 &&
                        hasAudioHandles &&
                        onOpenAudioFix &&
                        hasFixableAudioIssue(mediaReport.audio_files) && (
                          <button
                            type="button"
                            onClick={onOpenAudioFix}
                            className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 cursor-pointer"
                          >
                            WAV 규격 보정
                          </button>
                        )}
                    </div>

                    {/* 2. 앨범 커버 */}
                    <div
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                        hasCover
                          ? 'border-white/10 bg-[#151C28]'
                          : 'border-amber-500/30 bg-amber-500/[0.06]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        {coverPreviewUrl ? (
                          <img
                            src={coverPreviewUrl}
                            alt="커버"
                            className="h-8 w-8 shrink-0 rounded-lg border border-white/15 object-cover"
                          />
                        ) : (
                          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05]">
                            {hasCover ? (
                              <ImageIcon className="h-4 w-4 text-emerald-400" />
                            ) : (
                              <AlertTriangle className="h-4 w-4 text-amber-300" />
                            )}
                          </div>
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#F2F6FC]">
                            {hasCover
                              ? `커버 ${mediaReport.cover_art?.width}×${mediaReport.cover_art?.height}`
                              : '커버 없음'}
                          </p>
                          <p className="truncate text-[11px] text-[#9AA8BA]">
                            {hasCover
                              ? mediaReport.cover_art?.status === 'PASS'
                                ? '정사각 고해상도 규격 통과'
                                : '해상도·비율 보정 가능'
                              : '3000×3000 JPG/PNG 권장'}
                          </p>
                        </div>
                      </div>
                      {hasCover &&
                        hasCoverHandle &&
                        onOpenCoverFix &&
                        mediaReport.cover_art &&
                        mediaReport.cover_art.status !== 'PASS' && (
                          <button
                            type="button"
                            onClick={onOpenCoverFix}
                            className="shrink-0 rounded-lg border border-amber-500/40 bg-amber-500/15 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 cursor-pointer"
                          >
                            로컬 보정
                          </button>
                        )}
                    </div>

                    {/* 3. 소개·크레딧 메모 */}
                    <div
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                        hasMemo
                          ? 'border-white/10 bg-[#151C28]'
                          : 'border-amber-500/30 bg-amber-500/[0.06]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05]">
                          {hasMemo ? (
                            <FileText className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 text-amber-300" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#F2F6FC]">
                            {hasMemo ? '메모 입력됨' : '크레딧 메모 없음'}
                          </p>
                          <p className="truncate text-[11px] text-[#9AA8BA]">
                            {hasMemo ? '카톡·곡 소개·크레딧 포함' : '작사·작곡·발매일 붙여넣기'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowMemoBox((v) => !v)}
                        className={`shrink-0 rounded-lg border px-2 py-1 text-[11px] font-semibold cursor-pointer ${
                          hasMemo
                            ? 'border-white/14 bg-white/[0.05] text-[#CBD5E1] hover:text-white'
                            : 'border-amber-500/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/30'
                        }`}
                      >
                        {hasMemo ? '수정' : '+ 입력'}
                      </button>
                    </div>

                    {/* 4. 가사 */}
                    <div
                      className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                        lyricsCount > 0
                          ? 'border-white/10 bg-[#151C28]'
                          : audioCount > 0
                            ? 'border-amber-500/30 bg-amber-500/[0.06]'
                            : 'border-white/8 bg-[#131924]'
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.05]">
                          {lyricsCount > 0 ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          ) : audioCount > 0 ? (
                            <AlertTriangle className="h-4 w-4 text-amber-300" />
                          ) : (
                            <FileText className="h-4 w-4 text-[#7A8694]" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-[#F2F6FC]">
                            {lyricsCount > 0 ? `가사 ${lyricsCount}개` : '가사 없음'}
                          </p>
                          <p className="truncate text-[11px] text-[#9AA8BA]">
                            {lyricsCount > 0
                              ? '트랙별 가사 텍스트 감지됨'
                              : audioCount > 0
                                ? '가사 파일이 있으면 넣어주세요'
                                : '보컬 트랙 시 선택 입력'}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {ignoredFiles.length > 0 && (
                    <p className="text-[11px] text-[#9AA8BA]">
                      {classifiedFiles.length > 0
                        ? `자동 제외된 파일 ${ignoredFiles.length}개 · 상단 [파일 ${classifiedFiles.length}개 ▼]에서 확인 및 복구 가능`
                        : `자동 제외됨 (${ignoredFiles.length}개): ${ignoredFiles.map((f) => f.filename).join(', ')}`}
                    </p>
                  )}
                </div>
              )}

              {/* Inline Memo Box (inside Left Card) */}
              {showMemoBox && (
                <div className="mt-3 rounded-xl border border-white/10 bg-[#10151C] p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F3F6FA]">
                      카톡 대화 · 곡 소개 · 크레딧 메모 (추가하면 기존 내용과 함께 파싱됩니다)
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowMemoBox(false)}
                      className="text-xs text-[#7A8694] hover:text-[#F3F6FA] cursor-pointer"
                    >
                      접기
                    </button>
                  </div>
                  <textarea
                    id="step1-raw-memo"
                    name="rawMemo"
                    aria-label="발매 정보 및 크레딧 메모"
                    value={rawMemo}
                    onChange={(e) => onChangeMemo(e.target.value)}
                    rows={5}
                    placeholder="예시) 아티스트: 끼리 / 레이블: 끼리유통사 / 1. 미드나잇 시그널 (작사 끼리, 작곡 끼리) / 2027-03-15 발매"
                    className="w-full rounded-lg border border-white/10 bg-[#090C10] p-3 text-xs leading-relaxed text-[#F3F6FA] placeholder-[#586472] focus:border-emerald-500/60 focus:outline-none"
                  />
                </div>
              )}

              {/* Duplicate Master Audio Conflict Resolver */}
              {duplicateAudioGroups.length > 0 && onResolveDuplicateGroup && (
                <div className="mt-3">
                  <DuplicateMasterResolver
                    groups={duplicateAudioGroups}
                    onResolveGroup={onResolveDuplicateGroup}
                  />
                </div>
              )}

              {/* Expandable File Classifier Review + Individual Remove */}
              {showClassifierDetails && classifiedFiles.length > 0 && (
                <div className="mt-3 border-t border-white/8 pt-3">
                  <div className="mb-2 flex items-center justify-between text-[11px] text-[#7A8694]">
                    <span>자동 분류 내역 (역할 변경 또는 개별 삭제 가능)</span>
                    <span>Zero-LLM 로컬 분류</span>
                  </div>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {classifiedFiles.map((item) => {
                      const badge = ROLE_BADGES[item.role];
                      const isTextEditable = item.textContent !== undefined;
                      const isTemplateEditable = item.base64 !== undefined;
                      return (
                        <div
                          key={item.id}
                          className="flex items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#151C25] px-2.5 py-1.5 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold ${badge.cls}`}
                              >
                                {badge.label}
                              </span>
                              <span className="truncate font-medium text-[#F3F6FA]">
                                {item.filename}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-[#7A8694]">
                              {item.reason}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            {isTextEditable && (
                              <select
                                name={`file-role-text-${item.id}`}
                                aria-label={`${item.filename} 파일 역할`}
                                value={item.role}
                                onChange={(e) =>
                                  onOverrideFileRole(item.id, e.target.value as FileRole)
                                }
                                className="rounded border border-white/12 bg-[#0B0F15] px-1.5 py-1 text-[11px] text-[#F3F6FA] focus:border-emerald-500 focus:outline-none cursor-pointer"
                              >
                                <option value="LYRICS">가사</option>
                                <option value="ALBUM_MEMO">소개·크레딧</option>
                                <option value="ARTIST_BIO">아티스트 소개</option>
                                <option value="IGNORED">제외</option>
                              </select>
                            )}
                            {isTemplateEditable && (
                              <select
                                name={`file-role-tmpl-${item.id}`}
                                aria-label={`${item.filename} 양식 역할`}
                                value={item.role}
                                onChange={(e) =>
                                  onOverrideFileRole(item.id, e.target.value as FileRole)
                                }
                                className="rounded border border-white/12 bg-[#0B0F15] px-1.5 py-1 text-[11px] text-[#F3F6FA] focus:border-emerald-500 focus:outline-none cursor-pointer"
                              >
                                <option value="TARGET_TEMPLATE">빈 양식</option>
                                <option value="EXAMPLE_TEMPLATE">예시 제외</option>
                                <option value="SOURCE_SHEET">기존 작성본</option>
                                <option value="IGNORED">제외</option>
                              </select>
                            )}
                            <button
                              type="button"
                              onClick={() => onRemoveClassifiedFile(item.id)}
                              title="목록에서 제거"
                              className="rounded p-1 text-[#7A8694] hover:bg-white/10 hover:text-rose-300 cursor-pointer"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* RIGHT COLUMN (5 cols): 채워질 유통 문서 — 직접 드롭 가능 */}
          <section
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingTmpl(true);
            }}
            onDragLeave={() => setIsDraggingTmpl(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingTmpl(false);
              if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                onAddTemplates(e.dataTransfer.files);
              }
            }}
            className={`flex min-h-[340px] flex-col rounded-xl border p-5 transition lg:col-span-5 lg:min-h-[370px] ${
              isDraggingTmpl
                ? 'border-[#22C55E] bg-[#22C55E]/[0.08] kkiri-brand-ring'
                : 'border-[#25252D] bg-[#131318]'
            }`}
          >
            {/* Right Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-3">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-sm font-bold text-[#F2F6FC]">채워질 유통 문서</h2>
                {templateCount > 0 ? (
                  <span className="rounded-md border border-emerald-400/40 bg-emerald-500/12 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                    {templateCount}개 선택됨
                  </span>
                ) : (
                  <span className="rounded-md border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[11px] font-medium text-[#9AA8BA]">
                    미선택
                  </span>
                )}
              </div>
              <button
                type="button"
                disabled={isCompiling}
                onClick={() => templateInputRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-2.5 py-1 text-xs font-semibold text-[#E4E4E7] transition hover:border-[#22C55E]/55 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5 text-[#22C55E]" />
                빈 양식 추가
              </button>
            </div>

            {/* Right Body */}
            <div className="flex flex-1 flex-col justify-between gap-3 pt-3">
              <div className="flex flex-1 flex-col gap-3">
                {templateCount > 0 ? (
                  <div className="space-y-2">
                    {detectedTemplates.map((tmpl) => (
                      <div
                        key={`${tmpl.relativePath}-${tmpl.filename}`}
                        className="flex items-center justify-between gap-2.5 rounded-lg border border-[#10B981]/35 bg-[#101014] px-3 py-2.5"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-2.5">
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="rounded bg-white/[0.08] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold text-emerald-300">
                                .{tmpl.format}
                              </span>
                              <span className="truncate text-xs font-semibold text-[#F2F6FC]">
                                {tmpl.filename}
                              </span>
                            </div>
                            <p className="mt-0.5 truncate text-[11px] text-[#9AA8BA]">
                              {tmpl.reason}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={isCompiling}
                          onClick={() => onRemoveTemplate(tmpl.filename)}
                          title="이 양식 제외"
                          className="rounded-lg p-1.5 text-[#9AA8BA] transition hover:bg-white/10 hover:text-rose-300 disabled:opacity-40 cursor-pointer"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[#2A2A32] bg-[#101014]/80 px-4 py-6 text-center">
                    <p className="text-xs font-semibold text-[#E2E8F0]">
                      빈 양식(.xlsx · .docx)을 여기에 놓아주세요
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-[#9AA8BA]">
                      없으면 아래 <strong className="text-emerald-300">[KKIRI 표준 시트로 분석·확인]</strong>
                    </p>
                  </div>
                )}

                {/* Existing Completed Files (SOURCE_SHEET) */}
                {sourceSheets.length > 0 && (
                  <div className="space-y-1.5 border-t border-white/10 pt-3">
                    <p className="text-[11px] font-semibold text-sky-200">
                      이미 작성된 파일 ({sourceSheets.length}개) — 틀로 덮어쓰려면 선택하세요
                    </p>
                    {sourceSheets.map((f) => (
                      <div
                        key={f.id}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-400/25 bg-[#101014] px-3 py-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-semibold text-[#F3F6FA]">
                            {f.filename}
                          </p>
                          <p className="truncate text-[11px] text-[#9AA8BA]">{f.reason}</p>
                        </div>
                        {confirmOverwriteId === f.id ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-amber-200">
                              기존 값을 덮어씁니다. 계속할까요?
                            </span>
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmOverwriteId(null);
                                onOverrideFileRole(f.id, 'TARGET_TEMPLATE');
                              }}
                              className="rounded-lg bg-emerald-500 px-2.5 py-1 text-xs font-bold text-[#04150A] hover:bg-emerald-400 cursor-pointer"
                            >
                              예, 덮어쓰기
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmOverwriteId(null)}
                              className="rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-[#CBD5E1] hover:text-white cursor-pointer"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isCompiling}
                              onClick={() => setConfirmOverwriteId(f.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-300/45 bg-sky-500/15 px-2.5 py-1 text-xs font-bold text-sky-100 transition hover:bg-sky-500/25 disabled:opacity-50 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              양식으로 쓰기
                            </button>
                            <button
                              type="button"
                              disabled={isCompiling}
                              onClick={() => onOverrideFileRole(f.id, 'IGNORED')}
                              className="rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-xs font-semibold text-[#CBD5E1] hover:text-white disabled:opacity-50 cursor-pointer"
                            >
                              제외
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Quiet Studio Link for Saved Templates */}
              {recentTemplatesCount > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 pt-2.5 text-[11px]">
                  <span className="text-[#9AA8BA]">
                    자주 쓰는 유통 서식 {recentTemplatesCount}개가 저장돼 있어요
                  </span>
                  <button
                    type="button"
                    onClick={onOpenStudio}
                    className="inline-flex items-center gap-1 font-semibold text-[#4ADE80] transition hover:text-[#4ADE80] cursor-pointer"
                  >
                    내 스튜디오에서 불러오기
                    <ArrowRight className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>
          </section>
        </div>
        </section>

        {/* Bottom Sticky Action Bar spanning full max-w-6xl width (always rendered) */}
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#2A2A32] bg-[#131318]/95 px-5 py-3.5 shadow-[0_-8px_24px_rgba(0,0,0,0.45)] backdrop-blur">
          {!hasMaterials ? (
            <>
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                <span className="rounded-lg border border-[#25252D] bg-[#1A1A20] px-2.5 py-1 font-medium text-[#A1A1AA]">
                  자료나 빈 양식을 넣어주세요
                </span>
                <span className="inline-flex items-center gap-1.5 px-1.5 text-[11px] text-[#8E8E98]">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      backendStatus === 'ready'
                        ? 'bg-[#4ADE80]'
                        : backendStatus === 'waking'
                          ? 'animate-pulse bg-amber-400'
                          : 'bg-rose-400'
                    }`}
                  />
                  <span>
                    {backendStatus === 'ready'
                      ? '분석 서버 연결됨'
                      : backendStatus === 'waking'
                        ? '분석 서버 깨어나는 중...'
                        : '분석 서버 오프라인'}
                  </span>
                  <span className="hidden sm:inline text-[#64748B]">· Zero-Upload 로컬 처리</span>
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onSimulateSampleFolder}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-3.5 py-2.5 text-xs font-semibold text-[#D4D4D8] transition hover:border-[#22C55E]/55 hover:text-white cursor-pointer"
                >
                  <Sparkles className="h-3.5 w-3.5 text-emerald-300" />
                  샘플 체험
                </button>
                <button
                  type="button"
                  disabled
                  className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.05] px-5 py-2.5 text-sm font-bold text-[#64748B] cursor-not-allowed"
                >
                  핵심 확인으로 이동
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                {templateCount > 0 ? (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/12 px-2.5 py-1 font-bold text-emerald-300">
                    <Check className="h-3.5 w-3.5" />
                    채울 양식 {templateCount}개 선택됨
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-500/12 px-2.5 py-1 font-bold text-amber-200">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    채울 양식 없음
                  </span>
                )}
                <span
                  className={`rounded-lg border px-2.5 py-1 font-semibold ${
                    hasArtistSources
                      ? 'border-white/12 bg-white/[0.04] text-[#D9E2EC]'
                      : 'border-amber-400/45 bg-amber-500/12 text-amber-200'
                  }`}
                >
                  {hasArtistSources ? '아티스트 자료 준비됨' : '아티스트 자료 대기 중'}
                </span>
                {templateCount === 0 && sourceSheets.length > 0 && (
                  <span className="text-[11px] text-sky-200">
                    작성된 파일 {sourceSheets.length}개는 오른쪽 카드에서 [양식으로 쓰기]를 눌러야 채워져요
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {templateCount > 0 ? (
                  <button
                    type="button"
                    disabled={isCompiling}
                    onClick={onProceedWithTemplates}
                    className="kkiri-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-extrabold disabled:opacity-60 cursor-pointer"
                  >
                    {isCompiling ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        문서 채우는 중...
                      </>
                    ) : (
                      <>
                        {hasArtistSources ? '자동 분석 · 핵심 확인' : '자료 없이 핵심 확인으로'}
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      disabled={isCompiling}
                      onClick={onProceedWebPortalOnly}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-3.5 py-2.5 text-xs font-semibold text-[#CBD5E1] transition hover:border-sky-400/50 hover:text-sky-300 disabled:opacity-50 cursor-pointer"
                    >
                      <Globe className="h-4 w-4 text-sky-400" />
                      웹 유통사용만
                    </button>
                    <button
                      type="button"
                      disabled={isCompiling}
                      onClick={onProceedStandardSheet}
                      className="kkiri-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-sm font-extrabold disabled:opacity-60 cursor-pointer"
                    >
                      {isCompiling ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          표준 시트 준비 중...
                        </>
                      ) : (
                        <>
                          KKIRI 표준 시트로 분석·확인
                          <ArrowRight className="h-4 w-4" />
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
