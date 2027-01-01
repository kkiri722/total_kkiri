import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FolderCog,
  FolderInput,
  FolderOutput,
  Loader2,
} from 'lucide-react';
import { WorkspaceSubNav } from '../../../shared/ui/WorkspaceSubNav';

export type WizardStep = 0 | 1 | 2 | 3 | 4;

interface StepIndicatorProps {
  currentStep: WizardStep;
  canGoEditor: boolean;
  canGoExport?: boolean;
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
  onExportDoc?: (kind: 'xlsx' | 'docx' | 'csv') => void;
  onJumpToFirstError?: () => void;
}

const STEPS: Array<{
  id: WizardStep;
  stepNum: string;
  label: string;
  shortLabel: string;
  icon: typeof FolderInput;
}> = [
  { id: 1, stepNum: '01', label: '자료 · 양식 넣기', shortLabel: '자료', icon: FolderInput },
  { id: 2, stepNum: '02', label: '핵심 확인', shortLabel: '확인', icon: ClipboardCheck },
  { id: 3, stepNum: '03', label: '문서 확인', shortLabel: '문서', icon: FolderOutput },
  { id: 4, stepNum: '04', label: '폴더 저장', shortLabel: '저장', icon: FolderOutput },
];

export function StepIndicator({
  currentStep,
  canGoEditor,
  canGoExport,
  onGoStep,
  errorCount,
  warnCount,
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
  const allowExportStep = canGoExport ?? canGoEditor;

  const primaryDocKind: 'xlsx' | 'docx' | 'csv' =
    templateFormat === 'docx' ? 'docx' : templateFormat === 'csv' ? 'csv' : 'xlsx';
  const hasMissing = missingRequired.length > 0;
  const hasAnyWarning = errorCount > 0 || warnCount > 0 || hasMissing;

  const requestExport = (kind: 'folder' | 'doc') => {
    if (!hasCompiled) return;
    if (hasAnyWarning) {
      setConfirmKind(kind);
    } else if (kind === 'folder') {
      onExportFolder?.();
    } else {
      onExportDoc?.(primaryDocKind);
    }
  };

  const showActionBar = currentStep === 3 && hasCompiled;
  const actionControls = showActionBar ? (
    <>
      {hasMissing ? (
        <button
          type="button"
          onClick={onGoMaterials}
          title={`비어 있는 필수 항목: ${missingRequired.join(', ')}`}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-500/45 bg-rose-500/12 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20"
        >
          <AlertCircle className="h-3 w-3 text-rose-400" />
          빈 필수 ({missingRequired.length})
        </button>
      ) : errorCount > 0 ? (
        <button
          type="button"
          onClick={onJumpToFirstError}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-rose-500/45 bg-rose-500/12 px-2.5 py-1 text-[11px] font-semibold text-rose-200 hover:bg-rose-500/20"
        >
          <AlertCircle className="h-3 w-3 text-rose-400" />
          오류 {errorCount}건
        </button>
      ) : warnCount > 0 ? (
        <button
          type="button"
          onClick={onJumpToFirstError}
          className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-amber-400/45 bg-amber-500/12 px-2.5 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20"
        >
          <AlertCircle className="h-3 w-3 text-amber-300" />
          확인 필요 {warnCount}건
        </button>
      ) : (
        <span className="hidden items-center gap-1 rounded-md border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-1 font-mono-code text-[11px] font-semibold text-emerald-300 xl:inline-flex">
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
          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#2A2A32] bg-[#101014] px-2.5 py-1 text-[11px] font-medium text-[#D4D4D8] transition hover:border-[#22C55E]/55 hover:text-white disabled:opacity-40"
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
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-[#2A2A32] bg-[#101014] px-2.5 py-1 text-[11px] font-semibold text-[#E4E4E7] transition hover:border-[#22C55E]/55 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Download className="h-3 w-3 text-[#9E9EA8]" />
        {templateFormat === 'docx' ? '.docx만' : templateFormat === 'csv' ? '.csv만' : '.xlsx만'}
      </button>

      <button
        type="button"
        disabled={isExporting}
        onClick={() => requestExport('folder')}
        className="kkiri-gradient-btn inline-flex cursor-pointer items-center gap-1.5 rounded-md px-3 py-1 text-[11px] font-extrabold disabled:cursor-not-allowed disabled:opacity-40"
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
    </>
  ) : null;

  return (
    <>
      <WorkspaceSubNav
        ariaLabel="진행 단계"
        activeId={String(currentStep)}
        onSelect={(id) => {
          const next = Number(id) as WizardStep;
          const clickable =
            next === 1 ||
            ((next === 2 || next === 3) && canGoEditor) ||
            (next === 4 && allowExportStep);
          if (clickable) onGoStep(next);
        }}
        items={STEPS.map((st) => {
          const clickable =
            st.id === 1 ||
            ((st.id === 2 || st.id === 3) && canGoEditor) ||
            (st.id === 4 && allowExportStep);
          return {
            id: String(st.id),
            stepNum: st.stepNum,
            label: st.label,
            mobileLabel: st.shortLabel,
            completed: currentStep > st.id && st.id > 0,
            disabled: !clickable,
          };
        })}
        rightSlot={showActionBar ? actionControls : undefined}
        mobileRightSlot={actionControls}
      />

      {confirmKind && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs">
          <div className={`w-full max-w-md rounded-2xl border bg-[#10151C] p-5 shadow-2xl ${errorCount > 0 || hasMissing ? 'border-rose-500/45' : 'border-amber-400/45'}`}>
            <div className={`flex items-center gap-2.5 ${errorCount > 0 || hasMissing ? 'text-rose-300' : 'text-amber-200'}`}>
              <AlertCircle className={`h-5 w-5 ${errorCount > 0 || hasMissing ? 'text-rose-400' : 'text-amber-300'}`} />
              <h3 className="text-sm font-bold">
                {hasMissing
                  ? `필수 정보가 비어 있습니다: ${missingRequired.join(', ')}`
                  : errorCount > 0
                    ? `반려 확정 오류 ${errorCount}건이 남아 있습니다`
                    : `확인 필요(노랑) 항목 ${warnCount}건이 남아 있습니다`}
              </h3>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-[#CBD5E1]">
              {hasMissing
                ? '이대로 저장하면 유통사 양식에 해당 칸이 비어 있는 채로 나갑니다. 자료를 보완하거나, 알고 있다면 그대로 저장할 수 있어요.'
                : errorCount > 0
                  ? '오류를 수정하거나 실제 문제가 없다면 [문제없음]으로 승인한 뒤 저장하는 것을 권장합니다.'
                  : '아직 정리되지 않은 확인 필요 항목이 있습니다. 해당 셀로 바로 이동해 확인한 뒤 저장할 수 있어요.'}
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
                {hasMissing ? '자료 보완하러 가기' : '첫 항목 바로 확인하기'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
