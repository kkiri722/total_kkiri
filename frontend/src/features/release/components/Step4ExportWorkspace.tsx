import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowUpRight,
  AudioLines,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  FileSpreadsheet,
  FileText,
  FolderCog,
  FolderOutput,
  Home,
  Image as ImageIcon,
  Loader2,
  Music2,
  SlidersHorizontal,
} from 'lucide-react';
import type { CanonicalRelease, CompileSheetResponse } from '../types/release';
import type { DetectedTemplateItem } from '../utils/fileClassifier';
import {
  buildCompiledDocFilename,
  buildKkiriFolderName,
  isDirectoryExportSupported,
  type ExportFolderSummary,
} from '../utils/folderExporter';

interface Step4ExportWorkspaceProps {
  release: CanonicalRelease;
  compileResult: CompileSheetResponse;
  fallbackFolderName: string | null;
  detectedTemplates: DetectedTemplateItem[];
  uploadedTemplateFilename: string | null;
  selectedPresetId: string | null;
  audioCount: number;
  hasCover: boolean;
  lyricsCount: number;
  profileCount: number;
  missingRequired: string[];
  effectiveErrorCount: number;
  savedExportDirName: string | null;
  isExporting: boolean;
  lastExportSummary: ExportFolderSummary | null;
  onExportFolder: () => void;
  onChangeExportDir: () => void;
  onExportDoc: (kind: 'xlsx' | 'docx' | 'csv') => void;
  onExportDdexZip?: () => void;
  onExportRoyaltySeedCsv?: () => void;
  onGoBackToDocs: () => void;
  onGoConfirm: () => void;
  onGoHome: () => void;
}

export function Step4ExportWorkspace({
  release,
  compileResult,
  fallbackFolderName,
  detectedTemplates,
  uploadedTemplateFilename,
  selectedPresetId,
  audioCount,
  hasCover,
  lyricsCount,
  profileCount,
  missingRequired,
  effectiveErrorCount,
  savedExportDirName,
  isExporting,
  lastExportSummary,
  onExportFolder,
  onChangeExportDir,
  onExportDoc,
  onExportDdexZip,
  onExportRoyaltySeedCsv,
  onGoBackToDocs,
  onGoConfirm,
  onGoHome,
}: Step4ExportWorkspaceProps) {
  const navigate = useNavigate();
  const [showAdvancedExports, setShowAdvancedExports] = useState(false);

  const primaryFmt: 'xlsx' | 'docx' | 'csv' =
    compileResult.file_format === 'docx'
      ? 'docx'
      : compileResult.file_format === 'csv'
        ? 'csv'
        : 'xlsx';
  const targetFolderName = buildKkiriFolderName(release, fallbackFolderName);
  const supportsDirectDir = isDirectoryExportSupported();

  const docNames: Array<{ name: string; format: 'xlsx' | 'docx' | 'csv' }> = [];
  if (detectedTemplates.length > 0) {
    for (const tmpl of detectedTemplates) {
      const fmt: 'xlsx' | 'docx' | 'csv' =
        tmpl.format === 'docx' ? 'docx' : tmpl.format === 'csv' ? 'csv' : 'xlsx';
      docNames.push({
        name: buildCompiledDocFilename(tmpl.filename, fmt, release),
        format: fmt,
      });
    }
  } else {
    docNames.push({
      name: buildCompiledDocFilename(
        uploadedTemplateFilename ?? (selectedPresetId === 'standard' ? null : null),
        primaryFmt,
        release
      ),
      format: primaryFmt,
    });
  }

  const hasWarning = missingRequired.length > 0 || effectiveErrorCount > 0;

  return (
    <div className="flex flex-1 flex-col items-center px-2 py-4 sm:px-4 sm:py-6">
      <div className="w-full max-w-3xl space-y-4">
        {/* Main Hero Card */}
        <section className="rounded-2xl border border-white/[0.08] bg-[#121216] p-6 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-8">
          <div className="flex flex-col items-center text-center">
            <img
              src="/kkiri-loading.webp"
              alt="KKIRI"
              className="h-28 w-28 object-contain"
            />

            <h1 className="mt-4 text-xl font-extrabold tracking-tight text-[#F1F2F2] sm:text-2xl">
              끼리가 완벽하게 폴더를 만들었어요!
            </h1>
            <p className="mt-1.5 text-sm font-semibold text-[#34D399]">
              어디다 저장해드릴까요?
            </p>
          </div>

          {/* Optional Gentle Warning */}
          {hasWarning && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/[0.08] px-3.5 py-2.5 text-xs">
              <div className="flex items-center gap-2 text-amber-200">
                <AlertCircle className="h-4 w-4 shrink-0 text-amber-300" />
                <span>
                  {missingRequired.length > 0
                    ? `필수 정보(${missingRequired.join(', ')})가 비어 있지만 지금 바로 저장할 수 있어요.`
                    : `확인 추천 ${effectiveErrorCount}건이 남아 있지만 지금 바로 저장할 수 있어요.`}
                </span>
              </div>
              <button
                type="button"
                onClick={onGoConfirm}
                className="shrink-0 rounded-lg border border-amber-300/40 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-100 hover:bg-amber-500/25 cursor-pointer"
              >
                2단계로 돌아가 수정
              </button>
            </div>
          )}

          {/* Folder Package Preview */}
          <div className="mt-5 rounded-xl border border-[#25252D] bg-[#101014] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#25252D] pb-3">
              <div className="flex min-w-0 items-center gap-2">
                <FolderOutput className="h-4 w-4 shrink-0 text-[#22C55E]" />
                <span className="truncate font-mono-code text-sm font-extrabold text-[#F1F2F2]">
                  {targetFolderName}
                </span>
              </div>
              <span className="rounded border border-[#10B981]/35 bg-[#10B981]/10 px-2 py-0.5 text-[11px] font-semibold text-[#34D399]">
                납품 패키지 준비 완료
              </span>
            </div>

            {/* Compiled Docs List */}
            <div className="mt-3 space-y-1.5">
              {docNames.map((doc, idx) => (
                <div
                  key={`${doc.name}-${idx}`}
                  className="flex items-center gap-2 rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-2 text-xs"
                >
                  {doc.format === 'docx' ? (
                    <FileText className="h-4 w-4 shrink-0 text-sky-400" />
                  ) : (
                    <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#34D399]" />
                  )}
                  <span className="truncate font-semibold text-[#F1F2F2]">{doc.name}</span>
                </div>
              ))}
            </div>

            {/* Media & Extras Summary Pills */}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[11px] text-[#D4D4D8]">
              <span className="inline-flex items-center gap-1 rounded border border-[#25252D] bg-[#1A1A20] px-2.5 py-1">
                <Music2 className="h-3.5 w-3.5 text-[#34D399]" />
                음원 {audioCount}곡
              </span>
              <span className="inline-flex items-center gap-1 rounded border border-[#25252D] bg-[#1A1A20] px-2.5 py-1">
                <ImageIcon className="h-3.5 w-3.5 text-[#34D399]" />
                커버 {hasCover ? '포함' : '미첨부'}
              </span>
              {lyricsCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-[#25252D] bg-[#1A1A20] px-2.5 py-1">
                  가사 {lyricsCount}곡
                </span>
              )}
              {profileCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded border border-[#25252D] bg-[#1A1A20] px-2.5 py-1">
                  프로필 {profileCount}장
                </span>
              )}
              <span className="inline-flex items-center gap-1 rounded border border-[#25252D] bg-[#1A1A20] px-2.5 py-1">
                앨범소개_및_크레딧.txt
              </span>
            </div>
          </div>

          {/* Primary Save Actions */}
          <div className="mt-5 flex flex-col items-center gap-3">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                disabled={isExporting}
                onClick={onExportFolder}
                className="kkiri-gradient-btn inline-flex items-center gap-2 rounded-xl px-6 py-3 text-sm font-extrabold disabled:opacity-50 cursor-pointer"
              >
                {isExporting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    {supportsDirectDir ? '폴더 저장 중...' : 'ZIP 패키지 생성 중...'}
                  </>
                ) : !supportsDirectDir ? (
                  <>
                    <Download className="h-4 w-4" />
                    전체 납품 패키지(.zip) 내려받기
                  </>
                ) : savedExportDirName ? (
                  <>
                    <FolderOutput className="h-4 w-4" />
                    ‘{savedExportDirName}’ 폴더에 바로 저장
                  </>
                ) : (
                  <>
                    <FolderOutput className="h-4 w-4" />
                    저장할 폴더 선택하기
                  </>
                )}
              </button>

              {supportsDirectDir && savedExportDirName && (
                <button
                  type="button"
                  disabled={isExporting}
                  onClick={onChangeExportDir}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-4 py-3 text-xs font-semibold text-[#E4E4E7] transition hover:border-[#22C55E]/55 hover:text-white disabled:opacity-40 cursor-pointer"
                >
                  <FolderCog className="h-4 w-4 text-[#34D399]" />
                  다른 폴더 고르기
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => onExportDoc(primaryFmt)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-[#9AA8BA] underline-offset-4 transition hover:text-white hover:underline disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              {primaryFmt === 'docx'
                ? '폴더 없이 완성 문서(.docx)만 내려받기'
                : primaryFmt === 'csv'
                  ? '폴더 없이 완성 문서(.csv)만 내려받기'
                  : '폴더 없이 완성 문서(.xlsx)만 내려받기'}
            </button>

            {(onExportDdexZip || onExportRoyaltySeedCsv) && (
              <div className="mt-2 w-full border-t border-white/8 pt-3">
                <div className="flex justify-center">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedExports((v) => !v)}
                    aria-expanded={showAdvancedExports}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#2A2A34] bg-[#16161B] px-3 py-1.5 text-[11px] font-semibold text-[#A1A1AA] transition hover:border-[#3E3E4A] hover:text-[#E4E4E7] cursor-pointer"
                  >
                    <SlidersHorizontal className="h-3 w-3 text-[#8E8E98]" />
                    <span>레이블 · 유통사 고급 내보내기</span>
                    {showAdvancedExports ? (
                      <ChevronUp className="h-3.5 w-3.5 text-[#8E8E98]" />
                    ) : (
                      <ChevronDown className="h-3.5 w-3.5 text-[#8E8E98]" />
                    )}
                  </button>
                </div>

                {showAdvancedExports && (
                  <div className="mt-2.5 rounded-xl border border-[#25252D] bg-[#101014] p-3 text-center">
                    <p className="text-[11px] text-[#8E8E98]">
                      유통사 시스템 직접 연동(DDEX)이나 정산 툴 이관 시에만 사용하세요.
                    </p>
                    <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                      {onExportDdexZip && (
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={onExportDdexZip}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#131318] px-3 py-1.5 text-[11px] font-semibold text-[#D4D4D8] transition hover:border-[#22C55E]/55 hover:text-white disabled:opacity-40 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5 text-[#4ADE80]" />
                          글로벌 DDEX (ERN 4.3 + MEAD) XML 패키지 (.zip)
                        </button>
                      )}
                      {onExportRoyaltySeedCsv && (
                        <button
                          type="button"
                          disabled={isExporting}
                          onClick={onExportRoyaltySeedCsv}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#131318] px-3 py-1.5 text-[11px] font-semibold text-[#D4D4D8] transition hover:border-emerald-400/50 hover:text-white disabled:opacity-40 cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5 text-emerald-400" />
                          정산 초기 세팅용(Seed) CSV 받기
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Saved Confirmation Banner */}
          {lastExportSummary && (
            <div className="mt-5 rounded-xl border border-emerald-400/45 bg-emerald-500/12 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 font-bold text-emerald-200">
                  <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  <span>‘{lastExportSummary.folderName}’ 저장 완료!</span>
                </div>
                <button
                  type="button"
                  onClick={onGoHome}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-bold text-[#04150A] hover:bg-emerald-400 cursor-pointer"
                >
                  <Home className="h-3 w-3" />
                  홈으로 (새 작업)
                </button>
              </div>
              <p className="mt-1 text-[11px] text-emerald-200/85">
                양식 {lastExportSummary.docCount}개
                {lastExportSummary.audioCount > 0 ? ` · 음원 ${lastExportSummary.audioCount}곡` : ''}
                {lastExportSummary.hasCover ? ' · 커버 1장' : ''}
                {lastExportSummary.lyricsCount > 0 ? ` · 가사 ${lastExportSummary.lyricsCount}곡` : ''}
                이 모두 정리되어 저장되었습니다.
              </p>
            </div>
          )}
        </section>

        {/* Cross-promo Card to Sister App: KKIRI AI */}
        <section
          className={`rounded-2xl border p-4 transition ${
            lastExportSummary
              ? 'border-[#1ed760]/40 bg-[#0d2918]/50'
              : 'border-white/[0.08] bg-[#121216]'
          }`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#22C55E]/40 bg-[#22C55E]/10 text-[#4ADE80]">
                <AudioLines className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <h2 className="text-xs font-extrabold text-[#F1F2F2] sm:text-sm">
                    곡 분석 · AI 마스터링 · 앨범 커버가 필요하다면?
                  </h2>
                  <span className="rounded border border-[#22C55E]/35 bg-[#22C55E]/10 px-1.5 py-0.5 font-mono-code text-[10px] font-bold text-[#4ADE80]">
                    KKIRI 스튜디오
                  </span>
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                  유통사 제출 전 플랫폼별 음압(LUFS) 비교, AI 마스터링, 앨범 커버 작업까지 KKIRI 스튜디오에서 바로 이어서 해보세요.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate('/studio')}
              className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-[#22C55E]/50 bg-[#22C55E]/15 px-3.5 py-2 text-xs font-bold text-[#86EFAC] transition hover:bg-[#22C55E]/25 hover:text-white"
            >
              <span>스튜디오에서 바로 이어하기</span>
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </section>

        {/* Bottom Back Link */}
        <div className="flex items-center justify-between text-xs">
          <button
            type="button"
            onClick={onGoBackToDocs}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#131318] px-3.5 py-2 font-semibold text-[#D4D4D8] transition hover:border-[#4A4A55] hover:text-white cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            3단계 문서 확인으로 돌아가기
          </button>

          <button
            type="button"
            onClick={onGoHome}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#131318] px-3.5 py-2 font-semibold text-[#A1A1AA] transition hover:border-[#4A4A55] hover:text-white cursor-pointer"
          >
            <Home className="h-3.5 w-3.5" />
            홈으로
          </button>
        </div>
      </div>
    </div>
  );
}
