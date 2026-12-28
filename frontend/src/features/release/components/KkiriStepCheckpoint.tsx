import type { ReactNode } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Circle,
} from 'lucide-react';

export interface KkiriCheckpointItem {
  id: string;
  label: string;
  statusText: string;
  tone: 'ready' | 'attention' | 'danger' | 'neutral';
  onClick?: () => void;
  title?: string;
}

interface KkiriStepCheckpointProps {
  stepLabel: string;
  headline: string;
  subtext?: string;
  overallTone: 'ready' | 'attention' | 'danger' | 'neutral';
  items: KkiriCheckpointItem[];
  primaryAction?: {
    label: string;
    onClick: () => void;
    disabled?: boolean;
  };
  secondaryAction?: {
    label: string;
    onClick: () => void;
    back?: boolean;
  };
  extraRight?: ReactNode;
  showMascot?: boolean;
}

export function KkiriStepCheckpoint({
  stepLabel,
  headline,
  subtext,
  overallTone,
  items,
  primaryAction,
  secondaryAction,
  extraRight,
  showMascot = true,
}: KkiriStepCheckpointProps) {
  const borderClass =
    overallTone === 'ready'
      ? 'border-emerald-500/35 bg-[#1E1E22]'
      : overallTone === 'danger'
        ? 'border-rose-500/45 bg-[#221A1D]'
        : overallTone === 'attention'
          ? 'border-amber-400/40 bg-[#221F1A]'
          : 'border-[#2A2A32] bg-[#1E1E22]';

  return (
    <div
      className={`rounded-2xl border ${borderClass} px-4 py-3 shadow-lg shadow-black/25`}
    >
      <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        {/* Left: KKIRI Identity Mascot + A&R Headline */}
        <div className="flex min-w-0 items-start gap-3">
          {showMascot && (
          <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-[#22C55E]/65 bg-[#131318] p-1 kkiri-brand-ring">
            <img
              src="/kkiri-loading.webp"
              onError={(e) => {
                e.currentTarget.src = '/assets/kkiri-avatar.jpg';
              }}
              alt="KKIRI A&R"
              className="h-full w-full rounded-lg object-contain"
            />
          </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 rounded border border-[#3A3A42] bg-[#1A1A20] px-1.5 py-0.5 text-[11px] font-semibold text-[#A1A1AA]">
                {stepLabel}
              </span>
              <span className="text-xs font-extrabold text-[#F2F6FC] sm:text-[13px]">
                {headline}
              </span>
            </div>
            {subtext && (
              <p className="mt-0.5 text-[11.5px] leading-relaxed text-[#C2CCDA] sm:text-xs">
                {subtext}
              </p>
            )}
          </div>
        </div>

        {/* Right: Actions / Extra Controls */}
        {(secondaryAction || primaryAction || extraRight) && (
          <div className="flex shrink-0 flex-wrap items-center gap-2 pl-0 sm:pl-14 lg:pl-0">
            {secondaryAction && (
              <button
                type="button"
                onClick={secondaryAction.onClick}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-1.5 text-xs font-semibold text-[#D4D4D8] transition hover:border-[#22C55E]/55 hover:text-white cursor-pointer"
              >
                {secondaryAction.back && <ArrowLeft className="h-3.5 w-3.5" />}
                {secondaryAction.label}
              </button>
            )}
            {primaryAction && (
              <button
                type="button"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onClick}
                className="kkiri-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-extrabold disabled:opacity-40 cursor-pointer"
              >
                {primaryAction.label}
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            )}
            {extraRight}
          </div>
        )}
      </div>

      {/* Bottom Strip: Interactive Live Status Pills */}
      {items.length > 0 && (
        <div className={`mt-2.5 flex flex-wrap items-center gap-1.5 pl-0 ${showMascot ? 'sm:pl-14' : ''}`}>
          {items.map((item) => {
            const pillCls =
              item.tone === 'ready'
                ? 'border-emerald-500/35 bg-emerald-500/[0.09] text-emerald-200'
                : item.tone === 'attention'
                  ? 'border-amber-400/45 bg-amber-500/[0.12] text-amber-100'
                  : item.tone === 'danger'
                    ? 'border-rose-400/50 bg-rose-500/[0.14] text-rose-100'
                    : 'border-white/12 bg-white/[0.04] text-[#CBD5E1]';

            const icon =
              item.tone === 'ready' ? (
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
              ) : item.tone === 'attention' ? (
                <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              ) : item.tone === 'danger' ? (
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              ) : (
                <Circle className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
              );

            const content = (
              <>
                {icon}
                <span className="font-semibold">{item.label}</span>
                <span className="opacity-85">· {item.statusText}</span>
              </>
            );

            if (item.onClick) {
              return (
                <button
                  key={item.id}
                  type="button"
                  title={item.title}
                  onClick={item.onClick}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] transition hover:brightness-115 cursor-pointer ${pillCls}`}
                >
                  {content}
                  <span className="ml-0.5 rounded bg-white/15 px-1 py-0.2 text-[9px] font-bold text-white">
                    확인
                  </span>
                </button>
              );
            }

            return (
              <div
                key={item.id}
                title={item.title}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] ${pillCls}`}
              >
                {content}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
