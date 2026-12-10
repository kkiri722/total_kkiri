import { useEffect, useMemo, useRef, useState } from 'react';
import { renderAsync } from 'docx-preview';
import {
  Columns2,
  FileText,
  Loader2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { CompileSheetResponse, SheetCellPreview } from '../types/release';
import { getFieldTargetLabel } from './IssueFixQueue';

interface DocxLivePreviewProps {
  patchedDocxBase64?: string | null;
  compileResult: CompileSheetResponse;
  onApplyCellOverride: (cellRef: string, value: string) => void;
  onSelectCell: (cell: SheetCellPreview | null) => void;
  selectedCellRef: string | null;
  isCompiling: boolean;
}

type DocxViewMode = 'split' | 'preview';

const DOCX_FALLBACK_LABELS: Record<string, string> = {
  'album.label_name': '기획사',
  'album.label_name_en': '영문 기획사명',
  'album.artist_bio': '아티스트 소개',
  'album.genre': '장르',
  'album.release_type': '앨범 유형',
  'album.distributor': '유통사',
};

function resolveFriendlyLabel(rawLabel: string | undefined, mappedKey?: string | null): string {
  const cleaned = rawLabel?.trim();
  if (cleaned) return cleaned;
  if (mappedKey) {
    if (DOCX_FALLBACK_LABELS[mappedKey]) return DOCX_FALLBACK_LABELS[mappedKey];
    const fromQueue = getFieldTargetLabel(mappedKey);
    if (fromQueue && fromQueue !== mappedKey) return fromQueue;
  }
  return '입력 항목';
}

function base64ToUint8Array(b64: string): Uint8Array {
  const binStr = atob(b64);
  const len = binStr.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  return bytes;
}

export function DocxLivePreview({
  patchedDocxBase64,
  compileResult,
  onApplyCellOverride,
  onSelectCell,
  selectedCellRef,
  isCompiling,
}: DocxLivePreviewProps) {
  const [mode, setMode] = useState<DocxViewMode>('preview');
  const [onlyEmpty, setOnlyEmpty] = useState(false);
  const [zoom, setZoom] = useState<number>(0.72);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const hostRef = useRef<HTMLDivElement | null>(null);

  const primarySheet = compileResult.sheets[0] || null;

  // Extract editable slots (strictly col >= 2 value cells paired with row label in col 1)
  const editableSlots = useMemo(() => {
    if (!primarySheet) return [];
    const labelByRow = new Map<number, string>();
    for (const c of primarySheet.cells) {
      if (c.col === 1 && c.value.trim()) {
        labelByRow.set(c.row, c.value.trim());
      }
    }
    return primarySheet.cells
      .filter((c) => c.col >= 2 && !c.is_header)
      .map((c) => ({
        cell: c,
        label: resolveFriendlyLabel(labelByRow.get(c.row), c.mapped_key),
      }));
  }, [primarySheet]);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const { cell } of editableSlots) {
      next[cell.ref] = cell.value;
    }
    setDrafts(next);
  }, [editableSlots]);

  useEffect(() => {
    const container = hostRef.current;
    if (!container || !patchedDocxBase64) return;

    let cancelled = false;
    setRenderError(null);

    void (async () => {
      try {
        const bytes = base64ToUint8Array(patchedDocxBase64);
        const blob = new Blob([bytes.buffer as ArrayBuffer], {
          type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        });
        container.innerHTML = '';
        await renderAsync(blob, container, undefined, {
          inWrapper: true,
          ignoreWidth: false,
          ignoreHeight: false,
          breakPages: true,
          useBase64URL: true,
        });
      } catch (err) {
        if (!cancelled) {
          setRenderError(
            err instanceof Error
              ? err.message
              : 'Word 문서를 브라우저에서 렌더링하지 못했습니다.'
          );
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [patchedDocxBase64]);

  const highlightSlotInDocx = (label: string, value: string) => {
    const host = hostRef.current;
    if (!host) return;

    host.querySelectorAll('.kkiri-docx-highlight').forEach((el) => {
      el.classList.remove('kkiri-docx-highlight');
    });

    const norm = (s: string) => s.replace(/\s+/g, '').toLowerCase();
    const normLabel = norm(label);
    let targetEl: Element | null = null;

    if (normLabel.length >= 2) {
      const rows = Array.from(host.querySelectorAll('table tr'));
      for (const tr of rows) {
        const cells = Array.from(tr.querySelectorAll('td, th'));
        for (const td of cells) {
          const tdNorm = norm(td.textContent || '');
          if (!tdNorm) continue;
          if (tdNorm === normLabel || tdNorm.includes(normLabel)) {
            const nextSibling = td.nextElementSibling;
            if (nextSibling && (nextSibling.tagName === 'TD' || nextSibling.tagName === 'TH')) {
              targetEl = nextSibling;
            } else if (cells.length === 1 && tr.nextElementSibling) {
              targetEl = tr.nextElementSibling.querySelector('td, th') || td;
            } else {
              targetEl = td;
            }
            break;
          }
        }
        if (targetEl) break;
      }
    }

    if (!targetEl && value.trim().length >= 2) {
      const snippet = norm(value.trim().slice(0, 28));
      const candidates = Array.from(host.querySelectorAll('td, p'));
      targetEl =
        candidates.find((el) => norm(el.textContent || '').includes(snippet)) || null;
    }

    if (targetEl) {
      targetEl.classList.add('kkiri-docx-highlight');
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  };

  const commitSlot = (cell: SheetCellPreview) => {
    const nextVal = drafts[cell.ref] ?? cell.value;
    if (nextVal !== cell.value) {
      onApplyCellOverride(cell.ref, nextVal);
    }
  };

  const emptyCount = editableSlots.filter(
    ({ cell }) => !(drafts[cell.ref] ?? cell.value).trim()
  ).length;
  const visibleSlots = onlyEmpty
    ? editableSlots.filter(({ cell }) => !(drafts[cell.ref] ?? cell.value).trim())
    : editableSlots;

  return (
    <div className="flex h-full flex-col">
      {/* Compact Single-Row Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D1117] px-3 py-1.5">
        <div className="flex items-center rounded-lg border border-white/10 bg-[#151C25] p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode('split')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
              mode === 'split'
                ? 'bg-emerald-500 text-[#04150A] font-semibold'
                : 'text-[#9AA6B2] hover:text-[#F3F6FA]'
            }`}
          >
            <Columns2 className="h-3.5 w-3.5" />
            나란히 편집
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-medium transition cursor-pointer ${
              mode === 'preview'
                ? 'bg-emerald-500 text-[#04150A] font-semibold'
                : 'text-[#9AA6B2] hover:text-[#F3F6FA]'
            }`}
          >
            <FileText className="h-3.5 w-3.5" />
            실물 Word 크게
          </button>
        </div>

        <div className="flex items-center gap-1.5 text-xs">
          {isCompiling && (
            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-300">
              <Loader2 className="h-3 w-3 animate-spin" />
              반영 중
            </span>
          )}
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.1).toFixed(2)))}
            title="축소"
            className="rounded-md border border-white/10 bg-[#151C25] p-1 text-[#9AA6B2] hover:text-[#F3F6FA] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center font-mono-code text-[11px] text-[#CBD5E1]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(1.2, +(z + 0.1).toFixed(2)))}
            title="확대"
            className="rounded-md border border-white/10 bg-[#151C25] p-1 text-[#9AA6B2] hover:text-[#F3F6FA] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div
        className={`mt-2 grid min-h-0 flex-1 gap-3 ${
          mode === 'split' ? 'grid-cols-1 xl:grid-cols-12' : 'grid-cols-1'
        }`}
      >
        {/* Left Editable Slots Drawer (in Split mode) */}
        {mode === 'split' && (
          <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0D1117] xl:col-span-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/8 px-3 py-2">
              <span className="text-xs font-bold text-[#E2E8F0]">
                입력 항목 ({editableSlots.length}개)
              </span>
              {emptyCount > 0 && (
                <div className="flex items-center rounded-lg border border-white/10 bg-[#151C25] p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setOnlyEmpty(false)}
                    className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                      !onlyEmpty ? 'bg-white/15 text-white' : 'text-[#9AA6B2] hover:text-white'
                    }`}
                  >
                    전체
                  </button>
                  <button
                    type="button"
                    onClick={() => setOnlyEmpty(true)}
                    className={`rounded-md px-2 py-0.5 font-medium transition cursor-pointer ${
                      onlyEmpty
                        ? 'bg-amber-500/25 text-amber-200'
                        : 'text-[#9AA6B2] hover:text-white'
                    }`}
                  >
                    빈 칸만 {emptyCount}
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 space-y-2 overflow-y-auto p-3">
              {visibleSlots.map(({ cell, label }) => {
                const val = drafts[cell.ref] ?? cell.value;
                const isDirty = val !== cell.value;
                const isEmpty = !val.trim();
                const isLong = val.includes('\n') || val.length > 60;
                const isFocused = selectedCellRef === cell.ref;
                return (
                  <div
                    key={cell.ref}
                    onClick={() => {
                      onSelectCell(cell);
                      highlightSlotInDocx(label, val);
                    }}
                    className={`group rounded-lg border p-2.5 transition cursor-pointer ${
                      isFocused
                        ? 'border-[#22C55E]/75 bg-[#22C55E]/[0.08]'
                        : 'border-[#25252D] bg-[#1A1A20] hover:border-[#3E3E48]'
                    }`}
                  >
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="truncate text-xs font-bold text-[#F2F6FC]">
                        {label}
                      </span>
                      {isEmpty ? (
                        <span className="shrink-0 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-200">
                          빈 칸
                        </span>
                      ) : (
                        <span className="shrink-0 text-[10px] text-[#7A8694] opacity-0 transition group-hover:opacity-100">
                          문서 위치 ↗
                        </span>
                      )}
                    </div>
                    {isLong ? (
                      <>
                        <textarea
                          rows={3}
                          value={val}
                          placeholder="직접 입력하거나 저장 후 Word에서 채울 수 있어요"
                          onFocus={() => {
                            onSelectCell(cell);
                            highlightSlotInDocx(label, val);
                          }}
                          onChange={(e) =>
                            setDrafts((p) => ({ ...p, [cell.ref]: e.target.value }))
                          }
                          onBlur={() => commitSlot(cell)}
                          className="w-full rounded border border-[#26262E] bg-[#101014] px-2.5 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                        />
                        <div className="mt-1.5 flex justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              commitSlot(cell);
                              highlightSlotInDocx(label, val);
                            }}
                            className={`rounded-md px-2.5 py-1 text-[11px] transition cursor-pointer ${
                              isDirty
                                ? 'bg-emerald-500 font-bold text-[#04150A] hover:bg-emerald-400'
                                : 'border border-[#2A2A32] bg-[#101014] font-semibold text-[#D4D4D8] hover:border-[#22C55E]/60 hover:text-white'
                            }`}
                          >
                            변경
                          </button>
                        </div>
                      </>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <input
                          type="text"
                          value={val}
                          placeholder="직접 입력하거나 저장 후 Word에서 채울 수 있어요"
                          onFocus={() => {
                            onSelectCell(cell);
                            highlightSlotInDocx(label, val);
                          }}
                          onChange={(e) =>
                            setDrafts((p) => ({ ...p, [cell.ref]: e.target.value }))
                          }
                          onBlur={() => commitSlot(cell)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitSlot(cell);
                            }
                          }}
                          className="min-w-0 flex-1 rounded border border-[#26262E] bg-[#101014] px-2.5 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            commitSlot(cell);
                            highlightSlotInDocx(label, val);
                          }}
                          className={`shrink-0 rounded-md px-2.5 py-1.5 text-[11px] transition cursor-pointer ${
                            isDirty
                              ? 'bg-emerald-500 font-bold text-[#04150A] hover:bg-emerald-400'
                              : 'border border-[#2A2A32] bg-[#101014] font-semibold text-[#D4D4D8] hover:border-[#22C55E]/60 hover:text-white'
                          }`}
                        >
                          변경
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {visibleSlots.length === 0 && (
                <p className="py-6 text-center text-xs text-[#7A8694]">
                  {onlyEmpty ? '비어 있는 입력 칸이 없습니다.' : '편집 가능한 항목이 없습니다.'}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Live MS Word Visual Viewport (docx-preview) */}
        <div
          className={`min-h-0 overflow-auto rounded-xl border border-white/10 bg-[#1B212B] ${
            mode === 'split' ? 'xl:col-span-7' : ''
          }`}
        >
          {renderError ? (
            <div className="p-6 text-center text-xs text-rose-300">
              <p className="font-semibold">Word 미리보기 오류</p>
              <p className="mt-1 text-[#9AA6B2]">{renderError}</p>
            </div>
          ) : !patchedDocxBase64 ? (
            <div className="flex h-full items-center justify-center p-6 text-xs text-[#9AA6B2]">
              Word 문서를 생성 중입니다...
            </div>
          ) : (
            <div style={{ zoom }}>
              <div ref={hostRef} className="kkiri-docx-host" />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
