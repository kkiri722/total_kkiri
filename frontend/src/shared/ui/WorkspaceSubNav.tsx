import type { ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { cn } from '../lib/cn';

export interface WorkspaceSubNavItem {
  id: string;
  label: string;
  mobileLabel?: string;
  stepNum?: string;
  completed?: boolean;
  icon?: ReactNode;
  badge?: string | number | null;
  disabled?: boolean;
}

export interface WorkspaceSubNavProps {
  ariaLabel: string;
  items: WorkspaceSubNavItem[];
  activeId: string;
  onSelect: (id: string) => void;
  rightSlot?: ReactNode;
  mobileRightSlot?: ReactNode;
  className?: string;
}

export function SubNavStatusPill({
  dot = false,
  shield = false,
  children,
  className,
}: {
  dot?: boolean;
  shield?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/[0.09] bg-[#121216] px-2.5 py-1 text-[11.5px] font-medium text-zinc-200',
        className,
      )}
    >
      {dot && (
        <span
          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]"
          aria-hidden="true"
        />
      )}
      {shield && (
        <ShieldCheck
          className="h-3.5 w-3.5 shrink-0 text-[#1ed760]"
          strokeWidth={2}
          aria-hidden="true"
        />
      )}
      <span>{children}</span>
    </span>
  );
}

export function WorkspaceSubNav({
  ariaLabel,
  items,
  activeId,
  onSelect,
  rightSlot,
  mobileRightSlot,
  className,
}: WorkspaceSubNavProps) {
  const mobileGridClass =
    items.length === 4 ? 'grid-cols-4' : items.length === 2 ? 'grid-cols-2' : 'grid-cols-3';

  return (
    <nav aria-label={ariaLabel} className={cn('min-w-0 shrink-0', className)}>
      {/* Desktop: Unified slim Toolbar Dock (Option 1, zero check/dot symbols) */}
      <div className="hidden items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#111115] p-1.5 sm:flex">
        <div role="tablist" className="flex flex-wrap items-center gap-1.5">
          {items.map((item) => {
            const isActive = item.id === activeId;
            const hasBadge =
              item.badge !== null && item.badge !== undefined && item.badge !== '';
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                disabled={item.disabled}
                onClick={() => {
                  if (!item.disabled) onSelect(item.id);
                }}
                className={cn(
                  'inline-flex shrink-0 items-center gap-2 whitespace-nowrap rounded-lg border px-4 py-1.5 text-[13px] font-bold tracking-[-0.01em] transition-colors focus-visible:outline-none',
                  item.disabled
                    ? 'cursor-not-allowed border-transparent text-zinc-600'
                    : isActive
                      ? 'cursor-pointer border-[#1ed760]/45 bg-[#0d2918] text-white'
                      : 'cursor-pointer border-transparent text-zinc-400 hover:bg-white/[0.05] hover:text-zinc-100',
                )}
              >
                <span>{item.label}</span>
                {hasBadge && (
                  <span className="rounded-full border border-white/[0.1] bg-[#18181d] px-1.5 py-0.5 font-mono-code text-[10px] font-semibold leading-none text-zinc-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {rightSlot && (
          <div className="flex flex-wrap items-center gap-2">{rightSlot}</div>
        )}
      </div>

      {/* Mobile: Compact attached 1-row dock (M-1, zero check/dot symbols) */}
      <div className="sm:hidden">
        <div
          role="tablist"
          className={cn(
            'grid gap-1 rounded-xl border border-white/[0.08] bg-[#111115] p-1',
            mobileGridClass,
          )}
        >
          {items.map((item) => {
            const isActive = item.id === activeId;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                disabled={item.disabled}
                onClick={() => {
                  if (!item.disabled) onSelect(item.id);
                }}
                className={cn(
                  'flex min-w-0 items-center justify-center gap-1 whitespace-nowrap rounded-lg border px-1.5 py-2 text-[12px] font-bold tracking-tight transition-colors focus-visible:outline-none',
                  item.disabled
                    ? 'cursor-not-allowed border-transparent text-zinc-600 opacity-55'
                    : isActive
                      ? 'cursor-pointer border-[#1ed760]/45 bg-[#0d2918] text-white'
                      : 'cursor-pointer border-transparent text-zinc-400 hover:text-zinc-200',
                )}
              >
                <span className="truncate">{item.mobileLabel ?? item.label}</span>
                {typeof item.badge === 'number' && item.badge > 0 && (
                  <span className="font-mono-code text-[10px] text-zinc-400">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        {mobileRightSlot && (
          <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
            {mobileRightSlot}
          </div>
        )}
      </div>
    </nav>
  );
}
