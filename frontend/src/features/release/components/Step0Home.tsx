import { useRef, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FilePlus2,
  FolderOpen,
  Lock,
  PlayCircle,
  RotateCcw,
} from 'lucide-react';
import type { StudioProfile } from './StudioLoginModal';

export interface StagedHomeSummary {
  addedSources: string[];
  audioCount: number;
  hasCover: boolean;
  lyricsCount: number;
  hasMemo: boolean;
  templateCount: number;
  totalFiles: number;
}

interface Step0HomeProps {
  studioProfile: StudioProfile | null;
  vaultCount: number;
  backendStatus: 'waking' | 'ready' | 'offline';
  staged: StagedHomeSummary;
  onProceed: () => void;
  onClearStaged: () => void;
  onDropDataTransfer: (dt: DataTransfer) => void;
  onPickFolderFiles: (files: FileList) => void;
  onPickIndividualFiles: (files: FileList) => void;
  onSimulateSample: () => void;
  onOpenStudio: () => void;
}

export function Step0Home({
  studioProfile,
  backendStatus,
  staged,
  onProceed,
  onClearStaged,
  onDropDataTransfer,
  onPickFolderFiles,
  onPickIndividualFiles,
  onSimulateSample,
}: Step0HomeProps) {
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const filesInputRef = useRef<HTMLInputElement | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  const hasStaged =
    staged.addedSources.length > 0 ||
    staged.totalFiles > 0 ||
    staged.templateCount > 0 ||
    staged.audioCount > 0 ||
    staged.hasCover ||
    staged.hasMemo;

  return (
    <div className="flex flex-1 flex-col items-center overflow-y-auto px-4 py-8 sm:px-6 sm:py-12">
      <div className="mx-auto w-full max-w-2xl">
        {studioProfile && (
          <p className="mb-3 text-xs font-semibold text-[#86EFAC]">
            {studioProfile.displayName} 스튜디오
          </p>
        )}

        <h1 className="text-2xl font-extrabold leading-snug tracking-tight text-[#F4F4F5] sm:text-[28px]">
          발매 자료 폴더를 올리면
          <br />
          서류까지 정리해 드려요
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-[#A1A1AA]">
          음원·커버·메모와 유통사 양식을 여러 번 나눠서 넣을 수 있습니다.
          모든 처리는 내 컴퓨터 안에서만 이뤄집니다.
        </p>

        {/* Primary dropzone: accumulates multiple folders/files before user clicks Proceed */}
        <div
          onDragOver={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(true);
          }}
          onDragLeave={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setIsDragging(false);
            if (e.dataTransfer) {
              onDropDataTransfer(e.dataTransfer);
            }
          }}
          className={`group mt-7 flex w-full flex-col items-center rounded-2xl border-2 border-dashed px-6 py-9 text-center transition ${
            isDragging
              ? 'border-[#22C55E] bg-[#22C55E]/[0.12] scale-[1.01]'
              : 'border-[#22C55E]/40 bg-[#22C55E]/[0.03] hover:border-[#22C55E]/70 hover:bg-[#22C55E]/[0.07]'
          }`}
        >
          <input
            ref={folderInputRef}
            id="step0-folder-input"
            aria-label="발매 폴더 업로드"
            type="file"
            multiple
            webkitdirectory=""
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
            id="step0-files-input"
            aria-label="개별 파일 여러 개 업로드"
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onPickIndividualFiles(e.target.files);
                e.target.value = '';
              }
            }}
          />
          <span className="flex h-15 w-15 items-center justify-center rounded-full border border-[#22C55E]/50 bg-[#22C55E]/10 text-[#4ADE80]">
            <FolderOpen className="h-7 w-7" />
          </span>
          <span className="mt-4 text-base font-bold text-[#F4F4F5]">
            {isDragging
              ? '여기에 놓으면 자료가 추가돼요'
              : hasStaged
                ? '추가 폴더·빈 양식을 계속 끌어다 놓으세요'
                : '여기에 폴더·파일을 끌어다 놓으세요'}
          </span>
          <span className="mt-1 text-xs text-[#8E8E98]">
            아티스트 폴더, 유통사 빈 양식을 여러 번 넣은 뒤 아래 버튼을 눌러 진행하세요
          </span>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => folderInputRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-xl border border-[#22C55E]/40 bg-[#22C55E]/15 px-4 py-2 text-xs font-bold text-[#86EFAC] transition hover:bg-[#22C55E]/25 cursor-pointer"
            >
              <FolderOpen className="h-4 w-4" />
              폴더 추가하기
            </button>
            <button
              type="button"
              onClick={() => filesInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-4 py-2 text-xs font-semibold text-[#E4E4E7] transition hover:bg-white/[0.08] cursor-pointer"
            >
              <FilePlus2 className="h-4 w-4 text-[#4ADE80]" />
              파일 여러 개 추가
            </button>
          </div>
        </div>

        {/* Staged items summary + explicit Proceed CTA */}
        <div className="mt-4 rounded-xl border border-[#25252D] bg-[#16161C] p-4">
          {hasStaged ? (
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#86EFAC]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>
                    현재 담긴 자료: 음원 {staged.audioCount}곡 · 커버 {staged.hasCover ? '1장' : '0장'} ·
                    가사 {staged.lyricsCount}개 · 빈 양식 {staged.templateCount}개
                  </span>
                </div>
                {staged.addedSources.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {staged.addedSources.map((src) => (
                      <span
                        key={src}
                        className="inline-flex items-center rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[11px] text-[#D4D4D8]"
                      >
                        {src}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  onClick={onClearStaged}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-2 text-xs font-medium text-[#A1A1AA] transition hover:bg-white/[0.05] hover:text-white cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  비우기
                </button>
                <button
                  type="button"
                  onClick={onProceed}
                  className="kkiri-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2.5 text-sm font-extrabold cursor-pointer"
                >
                  분류 · 정리 시작
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <span className="text-xs text-[#8E8E98]">
                폴더나 파일을 넣으면 여기에 요약이 쌓이고 다음 단계 버튼이 활성화됩니다.
              </span>
              <button
                type="button"
                disabled
                className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-white/[0.06] px-5 py-2.5 text-sm font-bold text-[#71717A] cursor-not-allowed"
              >
                분류 · 정리 시작
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <button
            type="button"
            onClick={onSimulateSample}
            className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-medium text-[#A1A1AA] transition hover:bg-white/[0.04] hover:text-white cursor-pointer"
          >
            <PlayCircle className="h-4 w-4 text-[#4ADE80]" />
            샘플로 먼저 써보기
          </button>
          <span className="inline-flex items-center gap-3 text-[#8E8E98]">
            <span className="inline-flex items-center gap-1.5">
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
                    ? '분석 서버 깨우는 중…'
                    : '서버 응답 대기 중'}
              </span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="h-3.5 w-3.5 text-[#4ADE80]" />
              <strong className="font-semibold text-[#4ADE80]">Zero-Upload</strong>
              · 파일이 서버로 올라가지 않아요
            </span>
          </span>
        </div>
      </div>
    </div>
  );
}
