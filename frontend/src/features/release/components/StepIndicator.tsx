import { useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FolderCog,
  FolderInput,
  FolderOutput,
  Loader2,
} from 'lucide-react';

export type WizardStep = 0 | 1 | 2 | 3 | 4;

interface StepIndicatorProps {
  currentStep: WizardStep;
  canGoEditor: boolean;
  onGoStep: (step: WizardStep) => void;
  errorCount: number;
  warnCount: number;
  hasCompiled?: boolean;
  templateFormat?: 'xlsx' | 'csv' | 'docx';
  isExporting?: boolean;
  detectedTemplatesCount?: number;
  savedExportDirName?: string | null;
  missingRequired?: string[];
  onGoMaterials?: () => void;
  onExportFolder?: () => void;
  onChangeExportDir?: () => void;
  onExportDoc?: (kind: 'xlsx' | 'docx') => void;
  onJumpToFirstError?: () => void;
}

const STEPS: Array<{
  id: WizardStep;
  label: string;
  shortLabel: string;
  desc: string;
  icon: typeof FolderInput;
}> = [
  { id: 1, label: '1. 자료 · 양식 넣기', shortLabel: '1. 자료', desc: '폴더 · 양식 · 메모', icon: FolderInput },
  { id: 2, label: '2. 핵심 확인', shortLabel: '2. 확인', desc: '기본정보 · 누락 · AI', icon: ClipboardCheck },
  { id: 3, label: '3. 문서 확인', shortLabel: '3. 문서', desc: '엑셀 · 워드 · 웹복사', icon: FolderOutput },
  { id: 4, label: '4. 폴더 저장', shortLabel: '4. 저장', desc: '납품 폴더 생성', icon: FolderOutput },
];

export function StepIndicator({
  currentStep,
  canGoEditor,
  onGoStep,
  errorCount,
  warnCount: _warnCount,
  hasCompiled = false,
  templateFormat = 'xlsx',
  isExporting = false,
  detectedTemplatesCount = 0,
  savedExportDirName = null,
  missingRequired = [],
  onGoMaterials,
  onExportFolder,
  onChangeExportDir,
  onExportDoc,
  onJumpToFirstError,
}: StepIndicatorProps) {
  const [confirmKind, setConfirmKind] = useState<'folder' | 'doc' | null>(null);

  const primaryDocKind: 'xlsx' | 'docx' = templateFormat === 'docx' ? 'docx' : 'xlsx';
  const hasMissing = missingRequired.length > 0;

  const requestExport = (kind: 'folder' | 'doc') => {
    if (!hasCompiled) return;
    if (errorCount > 0 || hasMissing) {
      setConfirmKind(kind);
    } else if (kind === 'folder') {
      onExportFolder?.();
    } else {
      onExportDoc?.(primaryDocKind);
    }
  };

  return (
    <>
      <nav
        aria-label="진행 단계"
        className="relative z-10 -mb-px flex min-w-0 flex-wrap items-end justify-between gap-2 px-0.5"
      >
        <div className="grid w-full grid-cols-4 items-end gap-1 sm:flex sm:w-auto sm:max-w-full sm:flex-nowrap">
          {STEPS.map((st) => {
            const Icon = st.icon;
            const isActive = currentStep === st.id;
            const isCompleted = currentStep > st.id && st.id > 0;
            const clickable =
              st.id === 1 ||
              ((st.id === 2 || st.id === 3 || st.id === 4) && canGoEditor);

            return (
              <button
                key={st.id}
                type="button"
                disabled={!clickable}
                onClick={() => clickable && onGoStep(st.id)}
                className={`group relative flex shrink-0 items-center justify-center gap-1 rounded-t-xl border border-b-0 px-1.5 py-1.5 text-center whitespace-nowrap transition sm:justify-start sm:gap-2 sm:px-3.5 sm:py-2 sm:text-left ${
                  isActive
                    ? 'z-10 border-[#343440] border-t-2 border-t-[#22C55E] bg-[#101014] pb-2.5 text-white'
                    : isCompleted
                      ? 'border-[#30303A] bg-[#15151A] text-[#E4E4E7] hover:bg-[#1B1B22] hover:text-white cursor-pointer'
                      : clickable
                        ? 'border-[#30303A] bg-[#15151A] text-[#D4D4D8] hover:border-[#3F3F4C] hover:bg-[#1B1B22] hover:text-white cursor-pointer'
                        : 'border-[#26262E] bg-[#121216] text-[#8E8E98] cursor-not-allowed'
                }`}
              >
                <span
                  className={`hidden h-[18px] w-[18px] items-center justify-center rounded font-mono-code text-[10px] font-bold sm:flex ${
                    isActive
                      ? 'bg-[#22C55E] text-[#0B0B0C]'
                      : isCompleted
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : clickable
                          ? 'bg-[#272730] text-[#D4D4D8]'
                          : 'bg-[#22222A] text-[#8E8E98]'
                  }`}
                >
                  {isCompleted ? <Check className="h-3 w-3" /> : <Icon className="h-3 w-3" />}
                </span>
                <div className="flex items-baseline gap-1.5">
                  <span className="text-[11.5px] font-bold tracking-tight sm:hidden">{st.shortLabel}</span>
                  <span className="hidden text-[13px] font-bold tracking-tight sm:inline">{st.label}</span>
                  {st.desc && (
                    <span
                      className={`hidden lg:inline font-mono-code text-[10px] ${
                        isActive ? 'text-[#D4D4D8]' : 'text-[#9E9EA8]'
                      }`}
                    >
                      {st.desc}
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {(currentStep === 2 || currentStep === 3) && hasCompiled && (
          <div className="mb-1.5 flex flex-wrap items-center gap-1.5">
            {hasMissing ? (
              <button
                type="button"
                onClick={onGoMaterials}
                title={`비어 있는 필수 항목: ${missingRequired.join(', ')}`}
                className="inline-flex items-center gap-1 rounded-md border border-rose-500/45 bg-rose-500/12 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20 cursor-pointer"
              >
                <AlertCircle className="h-3 w-3 text-rose-400" />
                빈 필수 ({missingRequired.length})
              </button>
            ) : errorCount > 0 ? (
              <button
                type="button"
                onClick={onJumpToFirstError}
                className="inline-flex items-center gap-1 rounded-md border border-amber-400/45 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 cursor-pointer"
              >
                <AlertCircle className="h-3 w-3 text-amber-300" />
                확인 {errorCount}건
              </button>
            ) : (
              <span className="hidden xl:inline-flex items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-mono-code text-[11px] font-semibold text-emerald-300">
                <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                READY
              </span>
            )}

            {savedExportDirName && onChangeExportDir && (
              <button
                type="button"
                disabled={isExporting}
                onClick={onChangeExportDir}
                title="저장 위치 변경"
                className="inline-flex items-center gap-1.5 rounded-md border border-[#2A2A32] bg-[#101014] px-2.5 py-1 text-[11px] font-medium text-[#D4D4D8] transition hover:border-[#22C55E]/55 hover:text-white disabled:opacity-40 cursor-pointer"
              >
                <FolderCog className="h-3.5 w-3.5 text-emerald-400" />
                <span className="max-w-[100px] truncate font-semibold text-[#F4F4F5]">
                  {savedExportDirName}
                </span>
                <span className="text-[#8E8E98]">변경</span>
              </button>
            )}

            <button
              type="button"
              disabled={isExporting}
              onClick={() => requestExport('doc')}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2A2A32] bg-[#101014] px-2.5 py-1 text-[11px] font-semibold text-[#E4E4E7] transition hover:border-[#22C55E]/55 hover:text-white disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              <Download className="h-3 w-3 text-[#9E9EA8]" />
              {templateFormat === 'docx' ? '.docx만' : '.xlsx만'}
            </button>

            <button
              type="button"
              disabled={isExporting}
              onClick={() => requestExport('folder')}
              className="kkiri-gradient-btn inline-flex items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-extrabold disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
            >
              {isExporting ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : (
                <FolderOutput className="h-3 w-3" />
              )}
              {isExporting
                ? '저장 중...'
                : detectedTemplatesCount >= 2
                  ? `폴더 저장 (${detectedTemplatesCount})`
                  : '폴더 저장'}
            </button>
          </div>
        )}
      </nav>

      {confirmKind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/45 bg-[#10151C] p-5 shadow-2xl">
            <div className="flex items-center gap-2.5 text-rose-300">
              <AlertCircle className="h-5 w-5 text-rose-400" />
              <h3 className="text-sm font-bold">
                {hasMissing
                  ? `필수 정보가 비어 있습니다: ${missingRequired.join(', ')}`
                  : `반려 확정 오류 ${errorCount}건이 남아 있습니다`}
              </h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
              {hasMissing
                ? '이대로 저장하면 유통사 양식에 해당 칸이 비어 있는 채로 나갑니다. 자료를 보완하거나, 알고 있다면 그대로 저장할 수 있어요.'
                : '오류를 수정하거나 실제 문제가 없다면 [문제없음]으로 승인한 뒤 저장하는 것을 권장합니다.'}
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const k = confirmKind;
                  setConfirmKind(null);
                  if (k === 'folder') onExportFolder?.();
                  else onExportDoc?.(primaryDocKind);
                }}
                className="rounded-lg border border-white/12 bg-[#151C25] px-3 py-1.5 text-xs font-semibold text-[#CBD5E1] hover:text-[#F3F6FA] cursor-pointer"
              >
                그래도 저장
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmKind(null);
                  if (hasMissing && onGoMaterials) onGoMaterials();
                  else onJumpToFirstError?.();
                }}
                className="rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-bold text-[#04150A] hover:bg-emerald-400 cursor-pointer"
              >
                {hasMissing ? '자료 보완하러 가기' : '오류 먼저 확인하기'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
