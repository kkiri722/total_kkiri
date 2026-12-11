import { AlertTriangle, Loader2, RefreshCw, Sparkles, Undo2 } from 'lucide-react';

export interface ParseInfo {
  parserUsed: 'rule' | 'openai' | 'gemini';
  llmAttempted: boolean;
  llmError: string | null;
  llmModel?: string | null;
}

interface AnalysisStatusBannerProps {
  missingRequired: string[];
  parseInfo: ParseInfo | null;
  isRetrying: boolean;
  onRetry: () => void;
  onGoMaterials: () => void;
}

/** 편집 화면 맨 위: "AI 분석 실패"와 "못 읽은 필수 정보"를 숨기지 않고 보여준다. */
export function AnalysisStatusBanner({
  missingRequired,
  parseInfo,
  isRetrying,
  onRetry,
  onGoMaterials,
}: AnalysisStatusBannerProps) {
  const aiFailed = Boolean(
    parseInfo && parseInfo.parserUsed === 'rule' && parseInfo.llmAttempted && parseInfo.llmError
  );
  const hasMissing = missingRequired.length > 0;
  const canBoostWithAi = Boolean(parseInfo && parseInfo.parserUsed === 'rule' && !aiFailed);
  if (!aiFailed && !hasMissing) return null;

  return (
    <div className="mx-2.5 mt-2.5 space-y-2">
      {aiFailed && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/45 bg-amber-500/[0.09] px-3.5 py-2.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-amber-100">
                AI 분석에 실패해서 간이 분석 결과를 보여주고 있어요
              </p>
              <p className="mt-0.5 text-[#CBD5E1]">
                사유: {parseInfo?.llmError} · 간이 분석은 카톡 대화·영문 메모를 놓칠 수 있어요.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRetrying}
            onClick={onRetry}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-[#1B1200] transition hover:bg-amber-300 disabled:opacity-60 cursor-pointer"
          >
            {isRetrying ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {isRetrying ? '다시 분석 중...' : 'AI로 다시 분석'}
          </button>
        </div>
      )}

      {hasMissing && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/50 bg-rose-500/[0.09] px-3.5 py-2.5">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-300" />
            <div className="min-w-0 text-xs">
              <p className="font-bold text-rose-100">
                읽어내지 못한 필수 정보가 있어요: {missingRequired.join(' · ')}
              </p>
              <p className="mt-0.5 text-[#CBD5E1]">
                이대로는 양식이 비어 있어요. 자료(메모·가사·음원 파일명)를 보완하거나 아래 칸에서 직접 입력하세요.
                그대로 저장도 가능하지만 한 번 더 확인을 드려요.
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {canBoostWithAi && (
              <button
                type="button"
                disabled={isRetrying}
                onClick={onRetry}
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-3 py-1.5 text-xs font-bold text-[#1ed760] transition hover:bg-emerald-500/25 disabled:opacity-60 cursor-pointer"
              >
                {isRetrying ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5" />
                )}
                {isRetrying ? 'AI 분석 중...' : 'AI 정밀 보강'}
              </button>
            )}
            <button
              type="button"
              onClick={onGoMaterials}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300/50 bg-[#151C2C] px-3 py-1.5 text-xs font-bold text-rose-100 transition hover:bg-rose-500/20 cursor-pointer"
            >
              <Undo2 className="h-3.5 w-3.5" />
              자료 보완하러 가기
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
