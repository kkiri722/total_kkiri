import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Layers, Sparkles, X } from 'lucide-react';
import type { SheetCellPreview } from '../types/release';
import { formatTrustWarningsText } from '../utils/trustHelper';

interface CellEditPopoverProps {
  cell: SheetCellPreview;
  sameRuleCount: number;
  isDismissed: boolean;
  isTrustApproved?: boolean;
  onApproveTrust?: (cellRef: string) => void;
  onApplyValue: (cellRef: string, value: string) => void;
  onApplyAllForRule: (ruleId: string, value: string) => void;
  onDismissIssue: () => void;
  onClose: () => void;
}

export function CellEditPopover({
  cell,
  sameRuleCount,
  isDismissed,
  isTrustApproved = false,
  onApproveTrust,
  onApplyValue,
  onApplyAllForRule,
  onDismissIssue,
  onClose,
}: CellEditPopoverProps) {
  const [draft, setDraft] = useState(cell.value);

  useEffect(() => {
    setDraft(cell.value);
  }, [cell.ref, cell.value]);

  const iss = cell.issue;
  const showYellowTrust =
    !iss && cell.trust_tier === 'yellow_check' && !isTrustApproved;
  const trustHint = formatTrustWarningsText(cell.trust_warnings);
  const hasSuggestion =
    iss !== null &&
    iss !== undefined &&
    iss.suggestion_value !== null &&
    iss.suggestion_value !== undefined;

  return (
    <div className="mt-3 rounded-xl border border-[#2A2A32] bg-[#101014] p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-[#22C55E]/15 px-2 py-0.5 font-mono-code text-xs font-bold text-[#4ADE80]">
            {cell.ref}
          </span>
          {cell.mapped_key && (
            <span className="rounded-md border border-[#26262E] bg-[#1A1A20] px-2 py-0.5 font-mono-code text-[11px] text-[#A1A1AA]">
              {cell.mapped_key}
            </span>
          )}
          {iss && !isDismissed && (
            <span
              className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                iss.severity === 'ERROR'
                  ? 'border border-rose-500/50 bg-rose-500/25 text-rose-200'
                  : 'border border-amber-500/50 bg-amber-500/25 text-amber-200'
              }`}
            >
              {iss.rule_id} · {iss.severity === 'ERROR' ? '반려 오류' : '주의'}
            </span>
          )}
          {isDismissed && (
            <span className="inline-flex items-center gap-1 rounded-md border border-[#10B981]/40 bg-[#10B981]/10 px-2 py-0.5 text-[11px] font-bold text-[#34D399]">
              <CheckCircle2 className="h-3 w-3" />
              예외 승인됨
            </span>
          )}
          {showYellowTrust && (
            <span className="rounded-md border border-amber-500/50 bg-amber-500/20 px-2 py-0.5 text-[11px] font-bold text-amber-200">
              추정·확인 권장
            </span>
          )}
          {!iss && cell.trust_tier === 'green_auto' && (
            <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
              <CheckCircle2 className="h-3 w-3" />
              정밀 자동확정
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {showYellowTrust && onApproveTrust && (
            <button
              type="button"
              onClick={() => onApproveTrust(cell.ref)}
              className="inline-flex items-center gap-1 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:border-emerald-400 hover:bg-emerald-500/20 hover:text-emerald-200 cursor-pointer"
            >
              <Check className="h-3 w-3" />
              확인 완료
            </button>
          )}
          {iss && !isDismissed && (
            <button
              type="button"
              onClick={onDismissIssue}
              className="inline-flex items-center gap-1 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-2.5 py-1 text-[11px] font-bold text-[#E4E4E7] hover:border-[#22C55E]/60 hover:text-white cursor-pointer"
            >
              <Check className="h-3 w-3 text-[#34D399]" />
              문제없음 (승인)
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="수정 패널 닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {iss && !isDismissed && (
        <p className="mt-2 rounded-lg border border-[#25252D] bg-[#131318] px-3 py-2 text-xs leading-relaxed text-[#F1F2F2]">
          {iss.message}
        </p>
      )}
      {showYellowTrust && trustHint && (
        <p className="mt-2 rounded-lg border border-amber-500/35 bg-amber-500/[0.08] px-3 py-2 text-xs leading-relaxed text-amber-100">
          {trustHint}
        </p>
      )}

      {cell.original_value && (
        <p className="mt-1.5 text-[11px] text-[#A1A1AA]">
          원본 입력값: <span className="line-through opacity-80">{cell.original_value}</span>
        </p>
      )}

      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.stopPropagation();
              onApplyValue(cell.ref, draft);
            }
          }}
          placeholder="셀 값을 직접 입력하세요..."
          className="min-w-[200px] flex-1 rounded-lg border border-[#26262E] bg-[#131318] px-3 py-1.5 text-xs text-[#F1F2F2] focus:border-[#22C55E] focus:outline-none"
        />

        <button
          type="button"
          onClick={() => onApplyValue(cell.ref, draft)}
          className="inline-flex items-center gap-1 rounded-lg border border-[#2A2A32] bg-[#1A1A20] px-3 py-1.5 text-xs font-bold text-[#F1F2F2] transition hover:border-[#22C55E]/60 cursor-pointer"
        >
          <Check className="h-3.5 w-3.5 text-[#34D399]" />
          직접 적용
        </button>

        {hasSuggestion && !isDismissed && (
          <button
            type="button"
            onClick={() => onApplyValue(cell.ref, iss.suggestion_value || '')}
            className="inline-flex items-center gap-1 rounded-lg bg-[#22C55E] px-3 py-1.5 text-xs font-extrabold text-[#0B0B0C] transition hover:bg-[#34D673] cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            추천 수정:{' '}
            {iss.suggestion_value === ''
              ? '(비우기)'
              : `"${iss.suggestion_value}"`}
          </button>
        )}

        {iss && !isDismissed && iss.can_apply_all && sameRuleCount > 1 && hasSuggestion && (
          <button
            type="button"
            onClick={() =>
              onApplyAllForRule(iss.rule_id, iss.suggestion_value || '')
            }
            className="inline-flex items-center gap-1 rounded-lg border border-[#22C55E]/45 bg-[#22C55E]/12 px-3 py-1.5 text-xs font-bold text-[#86EFAC] transition hover:bg-[#22C55E]/20 cursor-pointer"
          >
            <Layers className="h-3.5 w-3.5" />
            {sameRuleCount}개 일괄 적용
          </button>
        )}
      </div>
    </div>
  );
}
