import { useMemo, useState } from 'react';
import { Image as ImageIcon, Music2, Sparkles, X } from 'lucide-react';
import type { LocalMediaQAReport } from '../types/release';
import { hasMixedAudioSpecs, isAudioFormatError } from '../utils/localMediaFixer';

interface KkiriMediaPopHelperProps {
  visible: boolean;
  mediaReport: LocalMediaQAReport;
  hasCoverHandle: boolean;
  hasAudioHandles: boolean;
  coverFixApplied?: boolean;
  audioFixApplied?: boolean;
  onOpenCoverFix: () => void;
  onOpenAudioFix: () => void;
}

function formatAudioSpecShort(sampleRate: number, bitDepth: number, formatTag: number): string {
  const khz = sampleRate % 1000 === 0 ? `${sampleRate / 1000}kHz` : `${(sampleRate / 1000).toFixed(1)}kHz`;
  const floatSuffix = formatTag === 3 ? ' Float' : '';
  return `${bitDepth}-bit${floatSuffix} / ${khz}`;
}

export function KkiriMediaPopHelper({
  visible,
  mediaReport,
  hasCoverHandle,
  hasAudioHandles,
  coverFixApplied = false,
  audioFixApplied = false,
  onOpenCoverFix,
  onOpenAudioFix,
}: KkiriMediaPopHelperProps) {
  const [minimizedSig, setMinimizedSig] = useState<string | null>(null);

  const cover = mediaReport.cover_art;
  const needsCoverFix = Boolean(
    !coverFixApplied && hasCoverHandle && cover && cover.status !== 'PASS'
  );

  const badAudioReports = useMemo(
    () => (hasAudioHandles ? mediaReport.audio_files.filter(isAudioFormatError) : []),
    [hasAudioHandles, mediaReport.audio_files]
  );

  const mixedAudioSpecs = useMemo(
    () => hasAudioHandles && hasMixedAudioSpecs(mediaReport.audio_files),
    [hasAudioHandles, mediaReport.audio_files]
  );
  const needsAudioFix = badAudioReports.length > 0 || (!audioFixApplied && mixedAudioSpecs);

  const issueSig = useMemo(() => {
    const coverSig = needsCoverFix && cover
      ? `cov:${cover.filename}:${cover.width}x${cover.height}:${cover.status}`
      : '';
    const audioSig = needsAudioFix
      ? mediaReport.audio_files
          .map((a) => `${a.filename}:${a.sample_rate}/${a.bit_depth}/${a.format_tag}:${a.status}`)
          .join('|')
      : '';
    return `${coverSig}::${audioSig}`;
  }, [needsCoverFix, cover, needsAudioFix, mediaReport.audio_files]);

  if (!visible || (!needsCoverFix && !needsAudioFix)) {
    return null;
  }

  const fixCount = (needsCoverFix ? 1 : 0) + (needsAudioFix ? 1 : 0);
  const isMinimized = minimizedSig === issueSig;

  if (isMinimized) {
    return (
      <button
        type="button"
        onClick={() => setMinimizedSig(null)}
        className="fixed bottom-[88px] right-5 z-40 inline-flex items-center gap-2 rounded-full border border-amber-400/55 bg-[#101014]/95 px-3.5 py-2 text-xs font-bold text-amber-200 shadow-xl backdrop-blur-md transition hover:border-amber-300 hover:bg-[#1A1A20] cursor-pointer kkiri-pop-in"
      >
        <img
          src="/kkiri-loading.webp"
          onError={(e) => {
            e.currentTarget.src = '/assets/kkiri-avatar.jpg';
          }}
          alt="KKIRI"
          className="h-6 w-6 rounded-full object-contain"
        />
        <span>끼리 보정 알림 {fixCount}건</span>
      </button>
    );
  }

  let audioSummaryText = '';
  if (badAudioReports.length > 0) {
    const firstBad = badAudioReports[0];
    const specTxt = formatAudioSpecShort(
      firstBad.sample_rate,
      firstBad.bit_depth,
      firstBad.format_tag
    );
    audioSummaryText =
      badAudioReports.length === 1
        ? `${specTxt} · 1곡 규격 점검${mixedAudioSpecs ? ' (혼재)' : ''}`
        : `${specTxt} 등 ${badAudioReports.length}곡 규격 미달${mixedAudioSpecs ? ' · 혼재' : ''}`;
  } else if (mixedAudioSpecs) {
    audioSummaryText = `트랙 간 음원 규격 혼재 (${mediaReport.audio_files.length}곡)`;
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[88px] right-5 z-40 w-[340px] max-w-[calc(100vw-2rem)] kkiri-pop-in"
    >
      {/* Peeking animated mascot */}
      <div className="pointer-events-none absolute -top-6 -left-3 z-10 flex h-14 w-14 items-center justify-center rounded-xl border-2 border-[#22C55E]/75 bg-[#101014] p-1 shadow-xl kkiri-brand-ring">
        <img
          src="/kkiri-loading.webp"
          onError={(e) => {
            e.currentTarget.src = '/assets/kkiri-avatar.jpg';
          }}
          alt="KKIRI 마스코트"
          className="h-full w-full object-contain"
        />
      </div>

      {/* Speech-bubble helper card */}
      <div className="relative rounded-xl border border-amber-400/45 bg-[#101014]/95 p-4 pt-3.5 pl-12 shadow-2xl shadow-black/60 backdrop-blur-md">
        <div className="flex items-start justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs font-extrabold text-[#F3F6FA]">끼리 보정 도우미</span>
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
              <Sparkles className="h-2.5 w-2.5" />
              즉시 보정 가능
            </span>
          </div>
          <button
            type="button"
            title="접어두기"
            onClick={() => setMinimizedSig(issueSig)}
            className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] text-[#7A8694] transition hover:bg-white/10 hover:text-[#F3F6FA] cursor-pointer"
          >
            <span>나중에</span>
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        <p className="mt-1.5 text-xs leading-relaxed text-[#CBD5E1]">
          규격에 안 맞는 파일이 있어요! 넘어가기 전에 여기서 바로 맞춰드릴까요?
        </p>

        <div className="mt-3 space-y-2">
          {needsCoverFix && cover && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-[#151C25] px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F3F6FA]">
                  <ImageIcon className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span className="truncate">
                    앨범 커버 {cover.width}×{cover.height}
                  </span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[#9AA6B2]">
                  3000×3000 sRGB JPG 미리보기 보정
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenCoverFix}
                className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-[#1A1200] transition hover:bg-amber-300 cursor-pointer"
              >
                커버 보정
              </button>
            </div>
          )}

          {needsAudioFix && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-[#151C25] px-3 py-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F3F6FA]">
                  <Music2 className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <span className="truncate">{audioSummaryText}</span>
                </div>
                <p className="mt-0.5 truncate text-[11px] text-[#9AA6B2]">
                  44.1kHz / 24-bit(또는 16-bit) 로컬 변환
                </p>
              </div>
              <button
                type="button"
                onClick={onOpenAudioFix}
                className="shrink-0 rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-extrabold text-[#04150A] transition hover:bg-emerald-400 cursor-pointer"
              >
                WAV 보정
              </button>
            </div>
          )}
        </div>

        <p className="mt-2.5 text-[10px] text-[#7A8694]">
          100% 브라우저 로컬 처리 · 원본은 유지됩니다
        </p>
      </div>
    </div>
  );
}
