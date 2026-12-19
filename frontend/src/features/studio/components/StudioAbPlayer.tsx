import { Pause, Play } from 'lucide-react';
import { useLanguage } from '../../../shared/i18n/LanguageContext';

export interface StudioAbBadge {
  label: string;
  tone?: 'emerald' | 'amber' | 'sky';
}

interface StudioAbPlayerProps {
  title?: string;
  subtitle?: string;
  badges?: StudioAbBadge[];
  abMode: 'before' | 'after';
  beforeLabel?: string;
  afterLabel?: string;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  showScrubber?: boolean;
  onTogglePlay: () => void;
  onSwitchAb: (mode: 'before' | 'after') => void;
  onSeek?: (ratio1000: number) => void;
}

const STUDIO_WAVE_SHAPE = [
  24, 34, 48, 38, 56, 72, 46, 62, 84, 68, 44, 58, 76, 92,
  64, 48, 36, 54, 78, 96, 74, 52, 66, 88, 60, 42, 30, 48,
  70, 90, 100, 78, 56, 40, 62, 82, 94, 72, 50, 68, 86, 60,
  44, 58, 74, 90, 66, 48, 38, 56, 76, 62, 46, 36, 28, 22,
];

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function StudioAbPlayer({
  title,
  subtitle = '',
  badges = [],
  abMode,
  beforeLabel,
  afterLabel,
  isPlaying,
  currentTime,
  duration,
  showScrubber = false,
  onTogglePlay,
  onSwitchAb,
  onSeek,
}: StudioAbPlayerProps) {
  const { isEn } = useLanguage();
  const resolvedTitle = title ?? (isEn ? 'Live A/B Comparison' : '실시간 A/B 비교');
  const resolvedBefore = beforeLabel ?? (isEn ? 'Original (Before)' : '원본 (Before)');
  const resolvedAfter = afterLabel ?? (isEn ? 'Processed (After)' : '보정 (After)');
  const safeDur = Number.isFinite(duration) && duration > 0 ? duration : 30;
  const safeTime = Math.max(0, Math.min(safeDur, Number(currentTime) || 0));
  const pct = Math.max(0, Math.min(100, (safeTime / safeDur) * 100));
  const sliderVal = Math.max(0, Math.min(1000, Math.round((safeTime / safeDur) * 1000)));

  return (
    <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-4 shadow-[0_8px_28px_rgba(0,0,0,0.32)]">
      {(resolvedTitle || subtitle || badges.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            {resolvedTitle && (
              <div className="text-[13.5px] font-bold tracking-tight text-zinc-100">
                {resolvedTitle}
              </div>
            )}
            {subtitle && (
              <div className="mt-0.5 text-[11.5px] text-zinc-400">{subtitle}</div>
            )}
          </div>
          {badges.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {badges.map((b, idx) => {
                const toneCls =
                  b.tone === 'amber'
                    ? 'border-amber-400/35 bg-amber-500/10 text-amber-200'
                    : b.tone === 'sky'
                      ? 'border-sky-400/35 bg-sky-500/10 text-sky-300'
                      : 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#4ade80]';
                return (
                  <span
                    key={`${b.label}-${idx}`}
                    className={`rounded-md border px-2 py-0.5 text-[10.5px] font-semibold ${toneCls}`}
                  >
                    {b.label}
                  </span>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Studio Monitor Transport & Waveform Console */}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.06] bg-[#0b0b0f] px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? (isEn ? 'Pause' : '일시정지') : (isEn ? 'Play' : '재생')}
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1ed760] text-[#09090b] shadow-[0_0_20px_rgba(30,215,96,0.28)] transition hover:scale-[1.03] hover:brightness-105 ${
              isPlaying ? 'ring-4 ring-[#1ed760]/20' : ''
            }`}
          >
            {isPlaying ? (
              <Pause className="h-4 w-4" fill="currentColor" strokeWidth={2} />
            ) : (
              <Play className="ml-0.5 h-4 w-4" fill="currentColor" strokeWidth={2} />
            )}
          </button>

          <div
            role="group"
            aria-label={isEn ? 'A/B switch' : 'A/B 비교 전환'}
            className="inline-flex items-center rounded-xl border border-white/[0.08] bg-[#131319] p-1"
          >
            <button
              type="button"
              onClick={() => onSwitchAb('after')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] transition ${
                abMode === 'after'
                  ? 'bg-[#1ed760] font-bold text-[#09090b] shadow-sm'
                  : 'font-medium text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {abMode === 'after' && (
                <span className="h-1.5 w-1.5 rounded-full bg-[#09090b]/75" aria-hidden="true" />
              )}
              <span>{resolvedAfter}</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchAb('before')}
              className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] transition ${
                abMode === 'before'
                  ? 'bg-zinc-200 font-bold text-zinc-950 shadow-sm'
                  : 'font-medium text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {abMode === 'before' && (
                <span className="h-1.5 w-1.5 rounded-full bg-zinc-950/75" aria-hidden="true" />
              )}
              <span>{resolvedBefore}</span>
            </button>
          </div>
        </div>

        {/* 56-bar Full-Width Studio Waveform / Level Monitor */}
        <div
          role={onSeek ? 'slider' : undefined}
          aria-label={onSeek ? (isEn ? 'Seek waveform' : '파형 구간 클릭 이동') : undefined}
          aria-valuemin={onSeek ? 0 : undefined}
          aria-valuemax={onSeek ? 1000 : undefined}
          aria-valuenow={onSeek ? sliderVal : undefined}
          onClick={(e) => {
            if (!onSeek) return;
            const rect = e.currentTarget.getBoundingClientRect();
            if (!rect.width) return;
            const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
            onSeek(Math.round(ratio * 1000));
          }}
          className={`mx-1 hidden h-8 min-w-[110px] flex-1 items-center justify-between gap-[2px] px-0 sm:flex ${
            onSeek ? 'cursor-pointer' : ''
          }`}
        >
          {STUDIO_WAVE_SHAPE.map((hPct, idx) => {
            const barThreshold = ((idx + 0.5) / STUDIO_WAVE_SHAPE.length) * 100;
            const lit = barThreshold <= pct;
            const barColor = lit
              ? abMode === 'after'
                ? 'bg-[#1ed760]'
                : 'bg-zinc-200'
              : isPlaying
                ? 'bg-white/[0.22]'
                : 'bg-white/[0.14]';
            return (
              <span
                key={idx}
                className={`min-w-[2px] max-w-[4px] flex-1 rounded-full transition-colors duration-200 ${barColor} ${
                  isPlaying ? 'kkiri-wave-bar-live' : ''
                }`}
                style={{
                  height: `${hPct}%`,
                  ...(isPlaying ? { animationDelay: `${(idx % 7) * 90}ms` } : {}),
                }}
              />
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              isPlaying
                ? abMode === 'after'
                  ? 'animate-pulse bg-[#1ed760]'
                  : 'animate-pulse bg-zinc-200'
                : 'bg-zinc-600'
            }`}
          />
          <span className="font-mono-code text-[12px] font-semibold tabular-nums text-zinc-300">
            {fmtSec(safeTime)} <span className="text-zinc-500">/ {fmtSec(safeDur)}</span>
          </span>
        </div>
      </div>

      {/* Standalone Scrubber (only when bottom GlobalPlayerBar is absent) */}
      {showScrubber && onSeek && (
        <div className="relative mt-3 flex h-5 items-center">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.1]">
            <div
              className="h-full rounded-full bg-gradient-to-r from-[#1ed760] to-[#34d399]"
              style={{ width: `${pct}%` }}
            />
          </div>
          <div
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-[#09090b] bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.75)]"
            style={{ left: `${pct}%` }}
          />
          <input
            type="range"
            min={0}
            max={1000}
            value={sliderVal}
            onChange={(e) => onSeek(Number(e.target.value))}
            aria-label={isEn ? 'Seek playback position' : '재생 구간 이동'}
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>
      )}
    </div>
  );
}
