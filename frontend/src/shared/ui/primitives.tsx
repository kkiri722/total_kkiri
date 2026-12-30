import * as React from 'react';
import * as TabsPrimitive from '@radix-ui/react-tabs';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../lib/cn';

const uiButtonVariants = cva(
  'inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl text-sm font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1ed760]/60 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        primary:
          'bg-[#1ed760] text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.22)] hover:brightness-105 active:scale-[0.99]',
        secondary:
          'border border-white/[0.1] bg-[#18181b] text-zinc-100 hover:border-white/[0.2] hover:bg-[#202026]',
        emeraldSoft:
          'border border-[#1ed760]/35 bg-[#1ed760]/10 text-[#4ade80] hover:border-[#1ed760]/60 hover:bg-[#1ed760]/15',
        ghost:
          'bg-transparent text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100',
      },
      size: {
        sm: 'h-8 px-3 text-xs',
        md: 'h-10 px-4 text-[13px]',
        lg: 'h-11 px-5 text-sm',
        icon: 'h-9 w-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
);

export interface UiButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof uiButtonVariants> {
  asChild?: boolean;
}

export const UiButton = React.forwardRef<HTMLButtonElement, UiButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        className={cn(uiButtonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
UiButton.displayName = 'UiButton';

const uiBadgeVariants = cva(
  'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[11px] font-semibold tracking-tight',
  {
    variants: {
      tone: {
        neutral: 'border-white/[0.1] bg-white/[0.04] text-zinc-300',
        emerald: 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#4ade80]',
        sky: 'border-sky-400/35 bg-sky-500/10 text-sky-300',
        amber: 'border-amber-400/35 bg-amber-500/10 text-amber-300',
        violet: 'border-violet-400/35 bg-violet-500/10 text-violet-300',
      },
    },
    defaultVariants: {
      tone: 'neutral',
    },
  },
);

export interface UiBadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof uiBadgeVariants> {}

export function UiBadge({ className, tone, ...props }: UiBadgeProps) {
  return <span className={cn(uiBadgeVariants({ tone }), className)} {...props} />;
}

export const UiCard = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn(
      'rounded-2xl border border-white/[0.08] bg-[#121216]/95 shadow-[0_12px_32px_rgba(0,0,0,0.28)]',
      className,
    )}
    {...props}
  />
));
UiCard.displayName = 'UiCard';

export const UiTabs = TabsPrimitive.Root;

export const UiTabsList = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.List>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.List>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.List
    ref={ref}
    className={cn(
      'inline-flex items-center gap-1 border-b border-white/[0.08]',
      className,
    )}
    {...props}
  />
));
UiTabsList.displayName = TabsPrimitive.List.displayName;

export const UiTabsTrigger = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Trigger>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Trigger
    ref={ref}
    className={cn(
      'relative inline-flex cursor-pointer items-center gap-2 whitespace-nowrap px-3 py-2.5 text-[13px] font-semibold text-zinc-400 transition-colors hover:text-zinc-100 focus-visible:outline-none data-[state=active]:text-white data-[state=active]:after:absolute data-[state=active]:after:inset-x-0 data-[state=active]:after:bottom-0 data-[state=active]:after:h-[2px] data-[state=active]:after:bg-[#1ed760]',
      className,
    )}
    {...props}
  />
));
UiTabsTrigger.displayName = TabsPrimitive.Trigger.displayName;

export const UiTabsContent = React.forwardRef<
  React.ComponentRef<typeof TabsPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof TabsPrimitive.Content>
>(({ className, ...props }, ref) => (
  <TabsPrimitive.Content
    ref={ref}
    className={cn('focus-visible:outline-none', className)}
    {...props}
  />
));
UiTabsContent.displayName = TabsPrimitive.Content.displayName;

/** Subtle dark-mode dot-grid surface inspired by Magic UI for Studio dropzones and racks. */
export function DotGridBackdrop({
  className,
  children,
}: {
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn('relative overflow-hidden', className)}
      style={{
        backgroundImage:
          'radial-gradient(rgba(255,255,255,0.08) 1px, transparent 1px)',
        backgroundSize: '18px 18px',
      }}
    >
      {children}
    </div>
  );
}
