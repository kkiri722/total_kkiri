import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Info,
  Loader2,
  Music2,
  Sparkles,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import type { AudioFileQAReport, TrackMetadata } from '../types/release';
import {
  buildCleanSubmissionFilename,
  fixAudioWavLocally,
  isAudioFormatError,
  type TargetWavBitDepth,
} from '../utils/localMediaFixer';

interface AudioFixModalProps {
  open: boolean;
  audioReports: AudioFileQAReport[];
  audioFilesMap: Record<string, File>;
  tracks: TrackMetadata[];
  onClose: () => void;
  onApplyFixedAudios: (
    updates: Array<{ oldFilename: string; newFile: File; newReport: AudioFileQAReport }>
  ) => void;
}

export function AudioFixModal({
  open,
  audioReports,
  audioFilesMap,
  tracks,
  onClose,
  onApplyFixedAudios,
}: AudioFixModalProps) {
  const [targetBitDepth, setTargetBitDepth] = useState<TargetWavBitDepth>(24);
  const [targetRateMode, setTargetRateMode] = useState<'44100' | '48000' | 'keep'>('44100');
  const [applyDither, setApplyDither] = useState(true);
  const [safePeakTrim, setSafePeakTrim] = useState(true);
  const [renameForSubmit, setRenameForSubmit] = useState(true);
  const [busyFile, setBusyFile] = useState<string | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState(false);

  const uniqueRates = useMemo(() => {
    const s = new Set<number>();
    for (const a of audioReports) {
      if (a.sample_rate > 0) s.add(a.sample_rate);
    }
    return Array.from(s);
  }, [audioReports]);

  const hasMixedRates = uniqueRates.length > 1;
  const hasLowRate = audioReports.some((a) => a.sample_rate > 0 && a.sample_rate < 44100);

  if (!open) return null;

  const resolveTrackCleanName = (rep: AudioFileQAReport, idx: number): string => {
    const tr =
      tracks.find((t) => t.audio_filename.value === rep.filename) || tracks[idx];
    const title = tr?.title_kr.value || tr?.title_en.value || rep.filename.replace(/\.[^/.]+$/, '');
    const tno = tr?.track_no || idx + 1;
    return buildCleanSubmissionFilename(tno, title, 'wav');
  };

  const getDesiredSampleRate = (rep: AudioFileQAReport): number => {
    if (targetRateMode === '44100') return 44100;
    if (targetRateMode === '48000') return 48000;
    return rep.sample_rate >= 44100 ? rep.sample_rate : 44100;
  };

  const needsConversion = (rep: AudioFileQAReport): boolean => {
    if (isAudioFormatError(rep) || rep.bit_depth !== targetBitDepth) {
      return true;
    }
    if (
      targetRateMode !== 'keep' &&
      rep.sample_rate > 0 &&
      rep.sample_rate !== getDesiredSampleRate(rep)
    ) {
      return true;
    }
    return false;
  };

  const allWithHandles = audioReports
    .map((rep, idx) => ({ rep, idx }))
    .filter(({ rep }) => Boolean(audioFilesMap[rep.filename]));

  const convertibleTargets = allWithHandles.filter(({ rep }) => needsConversion(rep));

  const handleConvertOne = async (rep: AudioFileQAReport, idx: number) => {
    const srcFile = audioFilesMap[rep.filename];
    if (!srcFile) {
      toast.error(`${rep.filename} 원본 파일 핸들을 찾을 수 없습니다.`);
      return;
    }
    setBusyFile(rep.filename);
    try {
      const outName = renameForSubmit ? resolveTrackCleanName(rep, idx) : undefined;
      const fixed = await fixAudioWavLocally(srcFile, {
        targetBitDepth,
        targetSampleRate: getDesiredSampleRate(rep),
        applyDither,
        safePeakTrim,
        outputFilename: outName,
      });
      onApplyFixedAudios([
        { oldFilename: rep.filename, newFile: fixed.file, newReport: fixed.report },
      ]);
      toast.success(`${fixed.file.name} 로컬 변환 완료 (${fixed.changes.join(', ')})`);
      const remainingToFix = audioReports.filter(
        (r) => r.filename !== rep.filename && Boolean(audioFilesMap[r.filename]) && needsConversion(r)
      );
      if (remainingToFix.length === 0) {
        onClose();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '음원 변환 실패');
    } finally {
      setBusyFile(null);
    }
  };

  const handleBatchFixAll = async () => {
    const targets = convertibleTargets.length > 0 ? convertibleTargets : allWithHandles;

    if (targets.length === 0) {
      toast.info('변환 가능한 WAV 파일이 없습니다.');
      return;
    }
    setIsBatchRunning(true);
    try {
      const updates: Array<{
        oldFilename: string;
        newFile: File;
        newReport: AudioFileQAReport;
      }> = [];
      for (const { rep, idx } of targets) {
        setBusyFile(rep.filename);
        const srcFile = audioFilesMap[rep.filename];
        const outName = renameForSubmit ? resolveTrackCleanName(rep, idx) : undefined;
        const fixed = await fixAudioWavLocally(srcFile, {
          targetBitDepth,
          targetSampleRate: getDesiredSampleRate(rep),
          applyDither,
          safePeakTrim,
          outputFilename: outName,
        });
        updates.push({
          oldFilename: rep.filename,
          newFile: fixed.file,
          newReport: fixed.report,
        });
      }
      onApplyFixedAudios(updates);
      toast.success(`${updates.length}곡을 ${targetBitDepth}-bit PCM WAV로 로컬 변환했습니다.`);
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '일괄 변환 중 오류 발생');
    } finally {
      setBusyFile(null);
      setIsBatchRunning(false);
    }
  };

  const handleDownloadFile = (filename: string) => {
    const f = audioFilesMap[filename];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const a = document.createElement('a');
    a.href = url;
    a.download = f.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[#2A2A32] bg-[#101014] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5">
          <div>
            <h3 className="text-sm font-bold text-[#F3F6FA]">
              마스터 음원 WAV 로컬 규격 보정 ({targetBitDepth}-bit PCM · TPDF 디더링)
            </h3>
            <p className="mt-0.5 text-[11px] text-[#7A8694]">
              비트 심도·샘플레이트 통일, 모노→스테레오, -1.0 dBTP 피크 보호 (서버 업로드 0바이트)
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[#9AA6B2] hover:bg-white/10 hover:text-[#F3F6FA] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto p-5 text-xs">
          {hasLowRate ? (
            <div className="flex items-start gap-2 rounded-xl border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <p>
                <span className="font-semibold">44.1kHz 미만 음원이 포함되어 있습니다.</span>{' '}
                규격은 맞출 수 있으나 손실된 고음역대는 복원되지 않으므로 DAW 원본 재추출 및 변환 후 1회 청음을 권장합니다.
              </p>
            </div>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-white/10 bg-[#151821] p-2.5 text-[11px] leading-relaxed text-[#B6C2CF]">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#9AA6B2]" />
              <p>
                브라우저 리샘플링·비트 변환은 유통사 제출 규격(PCM·피크 보호)을 맞추는 용도이며 원본 음질을 복원하지 않습니다.
                최상 음질이 필요하면 DAW에서 직접 추출하고, 변환 후 1회 청음을 권장합니다.
              </p>
            </div>
          )}

          {/* Conversion Controls */}
          <div className="space-y-2.5 rounded-xl border border-white/8 bg-[#1A1A20] p-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="flex items-center gap-2">
                <span className="text-[#CBD5E1]">비트 심도</span>
                <div className="inline-flex rounded-lg border border-white/10 bg-[#131318] p-0.5">
                  <button
                    type="button"
                    onClick={() => setTargetBitDepth(24)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                      targetBitDepth === 24
                        ? 'bg-[#22C55E] text-[#0B0B0C]'
                        : 'text-[#9AA6B2] hover:text-[#F3F6FA]'
                    }`}
                  >
                    24-bit (권장)
                  </button>
                  <button
                    type="button"
                    onClick={() => setTargetBitDepth(16)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                      targetBitDepth === 16
                        ? 'bg-[#22C55E] text-[#0B0B0C]'
                        : 'text-[#9AA6B2] hover:text-[#F3F6FA]'
                    }`}
                  >
                    16-bit (국내·CD 표준)
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2 text-[#CBD5E1]">
                <span>목표 샘플레이트</span>
                <select
                  value={targetRateMode}
                  onChange={(e) => setTargetRateMode(e.target.value as '44100' | '48000' | 'keep')}
                  className="rounded-lg border border-white/12 bg-[#131318] px-2 py-1 text-xs text-[#F3F6FA] focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="44100">44.1kHz 통일 (표준 권장)</option>
                  <option value="48000">48kHz 통일</option>
                  <option value="keep">원본 유지 (44.1kHz 이상)</option>
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/6 pt-2.5">
              <label className="flex cursor-pointer items-center gap-1.5 text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={applyDither}
                  onChange={(e) => setApplyDither(e.target.checked)}
                  className="accent-[#22C55E]"
                />
                TPDF 디더링
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={safePeakTrim}
                  onChange={(e) => setSafePeakTrim(e.target.checked)}
                  className="accent-[#22C55E]"
                />
                -1.0 dBTP 피크 보호
              </label>

              <label className="flex cursor-pointer items-center gap-1.5 text-[#CBD5E1]">
                <input
                  type="checkbox"
                  checked={renameForSubmit}
                  onChange={(e) => setRenameForSubmit(e.target.checked)}
                  className="accent-[#22C55E]"
                />
                제출용 파일명 정리
              </label>
            </div>
          </div>

          {/* Audio Track Table */}
          <div className="space-y-2">
            {audioReports.map((rep, idx) => {
              const hasHandle = Boolean(audioFilesMap[rep.filename]);
              const isBusy = busyFile === rep.filename;
              const cleanName = resolveTrackCleanName(rep, idx);
              const needsFix = needsConversion(rep);

              return (
                <div
                  key={rep.filename}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#1A1A20] px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <Music2 className="h-3.5 w-3.5 shrink-0 text-[#A1A1AA]" />
                      <span className="truncate font-semibold text-[#F3F6FA]">
                        {rep.filename}
                      </span>
                      {!needsFix ? (
                        <span className="inline-flex items-center gap-1 rounded bg-emerald-500/12 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3 w-3" />
                          PASS
                        </span>
                      ) : (
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">
                          {rep.format_tag === 3
                            ? '32-bit Float'
                            : `${rep.bit_depth}bit / ${(rep.sample_rate / 1000).toFixed(1)}kHz / ${rep.channels}ch`}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#7A8694]">
                      <span>
                        {rep.bit_depth}bit · {(rep.sample_rate / 1000).toFixed(2)}kHz · {rep.channels}ch
                      </span>
                      {renameForSubmit && rep.filename !== cleanName && (
                        <span className="text-[#86EFAC]">→ {cleanName}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {hasHandle ? (
                      <>
                        <button
                          type="button"
                          disabled={isBusy || isBatchRunning}
                          onClick={() => void handleConvertOne(rep, idx)}
                          className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer disabled:opacity-40 ${
                            needsFix
                              ? 'bg-[#22C55E] text-[#0B0B0C] hover:bg-[#34D673]'
                              : 'border border-white/12 bg-[#101014] text-[#CBD5E1] hover:border-[#22C55E]/55'
                          }`}
                        >
                          {isBusy ? (
                            <Loader2 className="h-3 w-3 animate-spin" />
                          ) : (
                            <Sparkles className="h-3 w-3" />
                          )}
                          {needsFix ? '규격 보정' : '재변환'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDownloadFile(rep.filename)}
                          title="이 WAV 파일 저장"
                          className="rounded-lg border border-white/10 bg-[#101014] p-1.5 text-[#9AA6B2] hover:text-[#F3F6FA] cursor-pointer"
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] text-[#64748B]">시뮬레이션 파일</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 bg-[#0D1117] px-5 py-3">
          <span className="text-[11px] text-[#7A8694]">
            변환된 파일은 브라우저 메모리에서 즉시 검수에 반영되며, 개별 저장 아이콘으로 내려받을 수 있습니다.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#9AA6B2] hover:text-[#F3F6FA] cursor-pointer"
            >
              닫기
            </button>
            <button
              type="button"
              disabled={isBatchRunning || allWithHandles.length === 0}
              onClick={() => void handleBatchFixAll()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-1.5 text-xs font-bold text-[#0B0B0C] hover:bg-[#34D673] disabled:opacity-40 cursor-pointer"
            >
              {isBatchRunning ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {convertibleTargets.length > 0
                ? `${convertibleTargets.length}곡 일괄 ${targetBitDepth}-bit WAV 변환`
                : `전체 ${allWithHandles.length}곡 재변환 · 파일명 정리`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
