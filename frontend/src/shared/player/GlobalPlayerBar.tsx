import { useCallback, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { Pause, Play, SkipBack, SkipForward, Volume1, Volume2, VolumeX, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import { useGlobalPlayer, type PlayerSource } from './GlobalPlayerContext';

const SOURCE_LABELS_KO: Record<PlayerSource, string> = {
  chart: '실시간 차트',
  studio: '스튜디오',
  mastering: '마스터링',
  release: '릴리즈',
  community: '커뮤니티',
};

const SOURCE_LABELS_EN: Record<PlayerSource, string> = {
  chart: 'Live Chart',
  studio: 'Studio',
  mastering: 'Mastering',
  release: 'Release',
  community: 'Community',
};

function formatTime(sec: number): string {
  if (!sec || !Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

interface HairlineSliderProps {
  value: number;
  max: number;
  step: number;
  disabled?: boolean;
  onChange: (value: number) => void;
  ariaLabel: string;
  className?: string;
  accentGlow?: boolean;
}

function HairlineSlider({
  value,
  max,
  step,
  disabled = false,
  onChange,
  ariaLabel,
  className = '',
  accentGlow = false,
}: HairlineSliderProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  const clamped = Math.min(max, Math.max(0, Number.isFinite(value) ? value : 0));
  const pct = max > 0 ? (clamped / max) * 100 : 0;

  const commitFromClientX = useCallback(
    (clientX: number) => {
      const el = trackRef.current;
      if (!el || disabled || max <= 0) return;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return;
      const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
      const raw = ratio * max;
      const stepped = step > 0 ? Math.round(raw / step) * step : raw;
      const nextValue = Math.min(max, Math.max(0, Number(stepped.toFixed(4))));
      onChange(nextValue);
    },
    [disabled, max, onChange, step],
  );

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
    commitFromClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging || disabled) return;
    commitFromClientX(e.clientX);
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    setDragging(false);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return;
    const delta = e.shiftKey ? step * 5 : step;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      onChange(Math.min(max, Number((clamped + delta).toFixed(4))));
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      onChange(Math.max(0, Number((clamped - delta).toFixed(4))));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onChange(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onChange(max);
    }
  };

  return (
    <div
      ref={trackRef}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={clamped}
      aria-disabled={disabled}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onKeyDown={handleKeyDown}
      className={`group relative flex h-4 select-none touch-none items-center rounded-full outline-none focus-visible:ring-1 focus-visible:ring-[#1ed760]/60 ${
        disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
      } ${className}`}
    >
      <div
        className={`relative w-full overflow-visible rounded-full bg-white/[0.12] transition-[height] duration-150 ${
          dragging ? 'h-[5px]' : 'h-[3px] group-hover:h-[5px]'
        }`}
      >
        <div
          className={`h-full rounded-full bg-gradient-to-r from-[#1ed760] to-[#34d399] ${
            accentGlow ? 'shadow-[0_0_8px_rgba(30,215,96,0.45)]' : ''
          }`}
          style={{ width: `${pct}%` }}
        />
        {!disabled && (
          <span
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow-[0_0_8px_rgba(30,215,96,0.75)] transition-[opacity,transform] duration-150 ${
              dragging
                ? 'scale-100 opacity-100'
                : 'scale-75 opacity-0 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100'
            }`}
            style={{ left: `${pct}%` }}
          />
        )}
      </div>
    </div>
  );
}

export function GlobalPlayerBar({ sidebarCollapsed }: { sidebarCollapsed: boolean }) {
  const { isEn } = useLanguage();
  const SOURCE_LABELS = isEn ? SOURCE_LABELS_EN : SOURCE_LABELS_KO;
  const {
    current,
    queue,
    isPlaying,
    currentTime,
    duration,
    progress,
    volume,
    toggle,
    seek,
    next,
    prev,
    setVolume,
    clear,
  } = useGlobalPlayer();

  const prevVolumeRef = useRef(0.8);

  const isIdle = !current;
  if (isIdle) return null;
  const hasMultiple = queue.length > 1;
  const clampedProgress = Math.min(100, Math.max(0, Number.isFinite(progress) ? progress : 0));

  const handleToggleMute = () => {
    if (volume > 0) {
      prevVolumeRef.current = volume;
      setVolume(0);
    } else {
      setVolume(prevVolumeRef.current > 0 ? prevVolumeRef.current : 0.8);
    }
  };

  const VolumeIcon = volume <= 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <aside
      aria-label={isEn ? 'KKIRI Global Player' : 'KKIRI 글로벌 플레이어'}
      className={`fixed bottom-[56px] left-0 right-0 z-40 h-16 border-t border-white/[0.11] bg-[#0a0a0e]/95 shadow-[0_-12px_36px_rgba(0,0,0,0.72)] backdrop-blur-xl transition-[left] duration-150 md:bottom-0 ${
        sidebarCollapsed ? 'md:left-[68px]' : 'md:left-[224px]'
      }`}
    >
      {/* Top 1px KKIRI accent hairline */}
      <div
        className={`pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r transition-opacity duration-300 ${
          isPlaying
            ? 'from-[#1ed760]/75 via-[#8b5cf6]/50 to-transparent opacity-100'
            : 'from-white/[0.14] via-white/[0.06] to-transparent opacity-80'
        }`}
      />

      {/* Mobile-only 2px top progress hairline */}
      {!isIdle && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-[2px] bg-white/[0.06] sm:hidden">
          <div
            className="h-full bg-gradient-to-r from-[#1ed760] to-[#34d399] transition-[width] duration-150"
            style={{ width: `${clampedProgress}%` }}
          />
        </div>
      )}

      <div className="mx-auto grid h-full max-w-[1360px] grid-cols-[1fr_auto] items-center gap-4 px-4 sm:px-6 md:grid-cols-[1fr_auto_1fr] lg:px-8">
        {/* Left: Artwork + Title + Artist + Source Badge */}
        <div className="flex min-w-0 items-center gap-3">
          {current ? (
            <>
              <div
                className={`h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-[#14141a] transition-shadow duration-300 ${
                  isPlaying
                    ? 'ring-1 ring-[#1ed760]/40 shadow-[0_0_16px_rgba(30,215,96,0.18)]'
                    : 'ring-1 ring-white/[0.1]'
                }`}
              >
                {current.artwork ? (
                  <img
                    src={current.artwork}
                    alt={current.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <img
                    src="/assets/kkirichart.webp"
                    alt="KKIRI"
                    className="h-full w-full object-contain p-0.5"
                  />
                )}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="truncate text-[13px] font-semibold tracking-tight text-zinc-100">
                    {current.title}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#1ed760]/30 bg-[#1ed760]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ade80]">
                    {isPlaying && (
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full bg-[#1ed760] animate-pulse"
                      />
                    )}
                    {SOURCE_LABELS[current.source]}
                  </span>
                </div>
                <div className="truncate text-[11px] text-zinc-400">
                  {current.artist || 'KKIRI Audio'}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-white/[0.04] ring-1 ring-white/[0.08]">
                <img
                  src="/icon-192.png"
                  alt="KKIRI"
                  className="h-full w-full object-cover opacity-80"
                />
              </div>
              <div className="min-w-0">
                <div className="truncate text-[13px] font-semibold tracking-tight text-zinc-200">
                  {isEn ? 'KKIRI Player' : 'KKIRI 플레이어'}
                </div>
                <div className="truncate text-[11px] text-zinc-500">
                  {isEn ? 'Play a track from Charts or Studio' : '차트·스튜디오에서 곡을 재생해 보세요'}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Center: Transport + Custom Hairline Scrub Bar */}
        <div className="flex flex-col items-center justify-center gap-1.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={prev}
              disabled={isIdle}
              aria-label={isEn ? 'Previous track' : '이전 곡'}
              className="rounded-full p-1 text-zinc-400 transition hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <SkipBack className="h-3.5 w-3.5" strokeWidth={2} />
            </button>

            <button
              type="button"
              onClick={toggle}
              disabled={isIdle}
              aria-label={isPlaying ? (isEn ? 'Pause' : '일시정지') : (isEn ? 'Play' : '재생')}
              className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                isIdle
                  ? 'cursor-not-allowed bg-white/[0.08] text-zinc-400 ring-1 ring-white/[0.08]'
                  : 'bg-[#1ed760] text-[#09090b] shadow-[0_0_16px_rgba(30,215,96,0.35)] hover:scale-[1.03] hover:brightness-105'
              }`}
            >
              {isPlaying ? (
                <Pause className="h-3.5 w-3.5 fill-current" />
              ) : (
                <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={next}
              disabled={isIdle || !hasMultiple}
              aria-label={isEn ? 'Next track' : '다음 곡'}
              className="rounded-full p-1 text-zinc-400 transition hover:text-zinc-100 disabled:cursor-not-allowed disabled:opacity-30"
            >
              <SkipForward className="h-3.5 w-3.5" strokeWidth={2} />
            </button>
          </div>

          <div className="hidden items-center gap-2.5 sm:flex">
            <span className="font-mono-code w-8 text-right text-[10px] tabular-nums text-zinc-500">
              {formatTime(currentTime)}
            </span>
            <HairlineSlider
              value={clampedProgress}
              max={100}
              step={0.5}
              disabled={isIdle}
              onChange={seek}
              ariaLabel={isEn ? 'Seek position' : '재생 위치'}
              accentGlow={isPlaying}
              className="w-48 lg:w-72"
            />
            <span className="font-mono-code w-8 text-[10px] tabular-nums text-zinc-500">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Right: Mute Toggle + Custom Hairline Volume + Clear */}
        <div className="hidden items-center justify-end gap-2 md:flex">
          <button
            type="button"
            onClick={handleToggleMute}
            aria-label={
              volume <= 0
                ? isEn ? 'Unmute' : '음소거 해제'
                : isEn ? 'Mute' : '음소거'
            }
            className="rounded-md p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <VolumeIcon className="h-4 w-4 shrink-0" strokeWidth={1.8} />
          </button>
          <HairlineSlider
            value={volume}
            max={1}
            step={0.02}
            onChange={setVolume}
            ariaLabel={isEn ? 'Volume' : '볼륨'}
            className="w-20 lg:w-24"
          />
          {current && (
            <>
              <span aria-hidden="true" className="mx-0.5 h-4 w-px bg-white/[0.08]" />
              <button
                type="button"
                onClick={clear}
                title={isEn ? 'Close player' : '플레이어 닫기'}
                aria-label={isEn ? 'Close player' : '플레이어 닫기'}
                className="rounded-md p-1 text-zinc-500 transition hover:bg-white/[0.06] hover:text-zinc-200"
              >
                <X className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </>
          )}
        </div>
      </div>
    </aside>
  );
}
