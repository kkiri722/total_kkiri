import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  Sparkles,
  X,
  ZoomIn,
} from 'lucide-react';
import type { CoverArtQAReport } from '../types/release';
import { fixCoverArtLocally, type FixedCoverResult } from '../utils/localMediaFixer';

interface CoverFixModalProps {
  open: boolean;
  coverFile: File | null;
  currentReport: CoverArtQAReport | null;
  onClose: () => void;
  onApplyFixedCover: (file: File, report: CoverArtQAReport, previewUrl: string) => void;
}

export function CoverFixModal({
  open,
  coverFile,
  currentReport,
  onClose,
  onApplyFixedCover,
}: CoverFixModalProps) {
  const [bgColor, setBgColor] = useState<'#FFFFFF' | '#090C10'>('#FFFFFF');
  const [applyUnsharp, setApplyUnsharp] = useState(true);
  const [zoomView, setZoomView] = useState(true);
  const [isWorking, setIsWorking] = useState(false);
  const [result, setResult] = useState<FixedCoverResult | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !coverFile) return;
    let cancelled = false;
    setIsWorking(true);
    setErrMsg(null);

    void fixCoverArtLocally(coverFile, {
      targetSize: 3000,
      bgColor,
      quality: 0.94,
      applyUnsharp,
    })
      .then((res) => {
        if (cancelled) {
          URL.revokeObjectURL(res.previewUrl);
          URL.revokeObjectURL(res.originalPreviewUrl);
          return;
        }
        setResult((prev) => {
          if (prev) {
            URL.revokeObjectURL(prev.previewUrl);
            URL.revokeObjectURL(prev.originalPreviewUrl);
          }
          return res;
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setErrMsg(err instanceof Error ? err.message : '커버 보정 중 오류가 발생했습니다.');
        }
      })
      .finally(() => {
        if (!cancelled) setIsWorking(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, coverFile, bgColor, applyUnsharp]);

  useEffect(() => {
    return () => {
      if (result) {
        URL.revokeObjectURL(result.previewUrl);
        URL.revokeObjectURL(result.originalPreviewUrl);
      }
    };
  }, [result]);

  if (!open) return null;

  const origW = result?.originalDims.width || currentReport?.width || 0;
  const origH = result?.originalDims.height || currentReport?.height || 0;
  const tooSmall = Math.min(origW, origH) > 0 && Math.min(origW, origH) < 1000;

  const handleDownload = () => {
    if (!result) return;
    const url = URL.createObjectURL(result.file);
    const a = document.createElement('a');
    a.href = url;
    a.download = result.file.name;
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
              앨범 커버 로컬 규격 보정 (3000×3000 · sRGB JPG)
            </h3>
            <p className="mt-0.5 text-[11px] text-[#7A8694]">
              서버 전송 없이 브라우저 캔버스에서만 처리됩니다.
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

        <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
          {!coverFile ? (
            <p className="py-8 text-center text-[#9AA6B2]">
              보정할 커버 이미지 파일이 없습니다. 1단계에서 이미지를 먼저 넣어주세요.
            </p>
          ) : (
            <>
              {/* Recommendation Alert when upscaling */}
              {result?.isUpscaled && (
                <div
                  className={`flex items-start gap-2.5 rounded-xl border p-3 ${
                    tooSmall
                      ? 'border-rose-500/40 bg-rose-500/10 text-rose-200'
                      : 'border-amber-500/35 bg-amber-500/10 text-amber-200'
                  }`}
                >
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="leading-relaxed">
                    <p className="font-semibold">
                      {tooSmall
                        ? `원본 해상도(${origW}×${origH})가 1000px 미만이라 3000px 업스케일 시 화질 저하로 반려될 가능성이 높습니다.`
                        : `원본(${origW}×${origH})을 3000×3000으로 확대(업스케일)합니다. 가능하면 고해상도 원본 재업로드를 권장합니다.`}
                    </p>
                    <p className="mt-0.5 text-[11px] opacity-85">
                      당장 원본이 없다면 아래 확대 미리보기로 깨짐 여부를 먼저 확인한 뒤 적용하세요.
                    </p>
                  </div>
                </div>
              )}

              {/* Options Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/8 bg-[#1A1A20] px-3.5 py-2.5">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[#9AA6B2]">투명 배경 채움:</span>
                    <button
                      type="button"
                      onClick={() => setBgColor('#FFFFFF')}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                        bgColor === '#FFFFFF'
                          ? 'border-[#22C55E] bg-white text-slate-900'
                          : 'border-white/12 bg-[#101014] text-[#CBD5E1]'
                      }`}
                    >
                      흰색
                    </button>
                    <button
                      type="button"
                      onClick={() => setBgColor('#090C10')}
                      className={`rounded-md border px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                        bgColor === '#090C10'
                          ? 'border-[#22C55E] bg-black text-white'
                          : 'border-white/12 bg-[#101014] text-[#CBD5E1]'
                      }`}
                    >
                      검정
                    </button>
                  </div>

                  <label className="flex cursor-pointer items-center gap-1.5 text-[#CBD5E1]">
                    <input
                      type="checkbox"
                      checked={applyUnsharp}
                      onChange={(e) => setApplyUnsharp(e.target.checked)}
                      className="accent-[#22C55E]"
                    />
                    선명도 보정 (Unsharp)
                  </label>
                </div>

                <button
                  type="button"
                  onClick={() => setZoomView((v) => !v)}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-medium cursor-pointer ${
                    zoomView
                      ? 'border-[#22C55E]/55 bg-[#22C55E]/12 text-[#86EFAC]'
                      : 'border-white/10 bg-[#101014] text-[#CBD5E1]'
                  }`}
                >
                  <ZoomIn className="h-3.5 w-3.5" />
                  {zoomView ? '중앙 2배 확대 비교 중' : '전체 보기'}
                </button>
              </div>

              {errMsg && (
                <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-rose-200">
                  {errMsg}
                </div>
              )}

              {/* Before / After Side-by-Side Comparison */}
              {isWorking && !result ? (
                <div className="flex h-64 items-center justify-center gap-2 text-[#9AA6B2]">
                  <Loader2 className="h-5 w-5 animate-spin text-[#22C55E]" />
                  3000×3000 보정 및 확대 미리보기 생성 중...
                </div>
              ) : (
                result && (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-white/10 bg-[#131318] p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px]">
                        <span className="font-semibold text-[#9AA6B2]">원본 이미지</span>
                        <span className="font-mono-code text-[#CBD5E1]">
                          {origW}×{origH} · {currentReport?.file_size_mb ?? '-'}MB
                        </span>
                      </div>
                      <div className="aspect-square overflow-hidden rounded-lg border border-white/8 bg-[#1A1A20]">
                        <img
                          src={result.originalPreviewUrl}
                          alt="원본 커버"
                          className={`h-full w-full object-cover transition-transform duration-200 ${
                            zoomView ? 'scale-[2.2]' : 'scale-100'
                          }`}
                        />
                      </div>
                    </div>

                    <div className="rounded-xl border border-emerald-500/35 bg-[#131318] p-3">
                      <div className="mb-2 flex items-center justify-between text-[11px]">
                        <span className="inline-flex items-center gap-1 font-semibold text-emerald-300">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          보정 결과 (sRGB JPG)
                        </span>
                        <span className="font-mono-code text-emerald-200">
                          {result.report.width}×{result.report.height} · {result.report.file_size_mb}MB
                        </span>
                      </div>
                      <div className="aspect-square overflow-hidden rounded-lg border border-white/8 bg-[#1A1A20]">
                        <img
                          src={result.previewUrl}
                          alt="보정된 커버"
                          className={`h-full w-full object-cover transition-transform duration-200 ${
                            zoomView ? 'scale-[2.2]' : 'scale-100'
                          }`}
                        />
                      </div>
                    </div>
                  </div>
                )
              )}
            </>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/8 bg-[#0D1117] px-5 py-3">
          <button
            type="button"
            disabled={!result || isWorking}
            onClick={handleDownload}
            className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#1A1A20] px-3 py-1.5 text-xs font-semibold text-[#F3F6FA] hover:border-white/25 disabled:opacity-40 cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            보정된 JPG 저장
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-white/10 px-3 py-1.5 text-xs text-[#9AA6B2] hover:text-[#F3F6FA] cursor-pointer"
            >
              취소
            </button>
            <button
              type="button"
              disabled={!result || isWorking}
              onClick={() => {
                if (!result) return;
                const keepUrl = URL.createObjectURL(result.file);
                onApplyFixedCover(result.file, result.report, keepUrl);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#22C55E] px-4 py-1.5 text-xs font-bold text-[#0B0B0C] hover:bg-[#34D673] disabled:opacity-40 cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              이 보정본으로 적용
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
