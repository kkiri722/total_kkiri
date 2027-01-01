import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import {
  createColumnHelper,
  getCoreRowModel,
  useReactTable,
  type ColumnDef,
} from '@tanstack/react-table';
import {
  AlertCircle,
  AlertTriangle,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Maximize2,
  Minimize2,
  Moon,
  Sun,
  Tag,
  X,
} from 'lucide-react';
import {
  CANONICAL_KEY_OPTIONS,
  type CellSeverity,
  type CompileSheetResponse,
  type ProvenanceSpan,
  type SheetCellPreview,
  type TrustTier,
} from '../types/release';
import { formatTrustWarningsText } from '../utils/trustHelper';
import { CellEditPopover } from './CellEditPopover';
import { getIssueKey } from './IssueFixQueue';

interface SheetReviewGridProps {
  compileResult: CompileSheetResponse;
  dismissedKeys: Set<string>;
  onDismissIssueKey: (key: string) => void;
  activeSheetIndex: number;
  onChangeActiveSheet: (idx: number) => void;
  selectedCellRef: string | null;
  onSelectCell: (cell: SheetCellPreview | null) => void;
  onHighlightProvenance: (span: ProvenanceSpan | null) => void;
  onApplyCellOverride: (cellRef: string, value: string) => void;
  onApplyAllForRule: (ruleId: string, value: string) => void;
  onOverrideColumn: (headerRef: string, canonicalKey: string) => void;
  columnOverrides: Record<string, string>;
  effectiveErrorCount: number;
  effectiveWarnCount: number;
  onOpenBasicInfoEdit?: () => void;
  editedRefs?: string[];
  focusRequestSeq?: number;
}

interface GridRowRecord {
  rowNum: number;
}

function indexToColLetters(idx: number): string {
  let n = idx;
  let res = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    n = Math.floor((n - 1) / 26);
    res = String.fromCharCode(65 + rem) + res;
  }
  return res;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62;
}

function findDataValidationOptions(
  ref: string,
  col: number,
  row: number,
  dvs: Record<string, string[]>
): string[] | null {
  for (const [sqref, opts] of Object.entries(dvs || {})) {
    if (!opts || opts.length === 0) continue;
    const upper = sqref.toUpperCase();
    if (upper === ref.toUpperCase()) return opts;
    const m = upper.match(/^([A-Z]+)(\d+):([A-Z]+)(\d+)$/);
    if (m) {
      const colIdx = (s: string) =>
        s.split('').reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0);
      const c1 = colIdx(m[1]);
      const r1 = Number(m[2]);
      const c2 = colIdx(m[3]);
      const r2 = Number(m[4]);
      if (
        col >= Math.min(c1, c2) &&
        col <= Math.max(c1, c2) &&
        row >= Math.min(r1, r2) &&
        row <= Math.max(r1, r2)
      ) {
        return opts;
      }
    }
  }
  return null;
}

const columnHelper = createColumnHelper<GridRowRecord>();

export function SheetReviewGrid({
  compileResult,
  dismissedKeys,
  onDismissIssueKey,
  activeSheetIndex,
  onChangeActiveSheet,
  selectedCellRef,
  onSelectCell,
  onHighlightProvenance,
  onApplyCellOverride,
  onApplyAllForRule,
  onOverrideColumn,
  columnOverrides,
  effectiveErrorCount,
  effectiveWarnCount,
  editedRefs,
  focusRequestSeq,
}: SheetReviewGridProps) {
  const editedRefSet = useMemo(
    () => new Set((editedRefs ?? []).map((r) => r.toUpperCase())),
    [editedRefs]
  );
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [paperMode, setPaperMode] = useState(true);
  const [showMappings, setShowMappings] = useState(false);
  const [showGuideBar, setShowGuideBar] = useState(true);
  const [zoomPct, setZoomPct] = useState<65 | 75 | 85 | 100>(75);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [editingHeaderRef, setEditingHeaderRef] = useState<string | null>(null);
  const [popoverCellRef, setPopoverCellRef] = useState<string | null>(null);
  const [inlineEditRef, setInlineEditRef] = useState<string | null>(null);
  const [inlineDraft, setInlineDraft] = useState<string>('');
  const [approvedTrustRefs, setApprovedTrustRefs] = useState<Set<string>>(() => new Set());
  const gridScrollRef = useRef<HTMLDivElement | null>(null);
  const selectedTdRef = useRef<HTMLTableCellElement | null>(null);

  const openFullscreen = () => {
    setIsFullscreen(true);
    setZoomPct(100);
  };

  const closeFullscreen = () => {
    setIsFullscreen(false);
    setZoomPct(75);
  };

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !inlineEditRef && !popoverCellRef) {
        setIsFullscreen(false);
        setZoomPct(75);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isFullscreen, inlineEditRef, popoverCellRef]);

  const scrollGridHorizontally = (delta: number) => {
    const el = gridScrollRef.current;
    if (!el) return;
    el.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const activeSheet = compileResult.sheets[activeSheetIndex] || null;
  const totalIssuesCount = effectiveErrorCount + effectiveWarnCount;

  const getEffectiveSeverity = (cell: SheetCellPreview): CellSeverity => {
    if (cell.severity === 'WARN' && !cell.issue) {
      return cell.original_value ? 'AUTO_FIXED' : 'PASS';
    }
    if (
      cell.issue &&
      (cell.issue.rule_id === 'CRD-03' || dismissedKeys.has(getIssueKey(cell.issue)))
    ) {
      return cell.original_value ? 'AUTO_FIXED' : 'PASS';
    }
    return cell.severity;
  };

  const { activeSheetIssueCount, firstSheetWithIssuesIdx, allSheetsIssueCount } = useMemo(() => {
    let curCount = 0;
    let totalCellIssues = 0;
    let firstIdx = -1;
    compileResult.sheets.forEach((sh, idx) => {
      let shCount = 0;
      for (const c of sh.cells) {
        const sev = getEffectiveSeverity(c);
        if (sev === 'ERROR' || sev === 'WARN') {
          shCount += 1;
        }
      }
      totalCellIssues += shCount;
      if (idx === activeSheetIndex) curCount = shCount;
      if (firstIdx === -1 && shCount > 0) firstIdx = idx;
    });
    return {
      activeSheetIssueCount: curCount,
      firstSheetWithIssuesIdx: firstIdx,
      allSheetsIssueCount: totalCellIssues,
    };
  }, [compileResult.sheets, activeSheetIndex, dismissedKeys]);

  useEffect(() => {
    if (onlyIssues && activeSheetIssueCount === 0) {
      setOnlyIssues(false);
    }
  }, [onlyIssues, activeSheetIssueCount]);

  // Scroll selected cell into view (works even immediately after cross-sheet tab switch)
  useEffect(() => {
    if (!selectedCellRef) return;
    const raf = requestAnimationFrame(() => {
      selectedTdRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
        inline: 'center',
      });
    });
    return () => cancelAnimationFrame(raf);
  }, [selectedCellRef, activeSheetIndex]);

  // Open cell edit/guidance popover automatically on explicit jump requests
  useEffect(() => {
    if (!focusRequestSeq || !selectedCellRef) return;
    setOnlyIssues(false);
    setPopoverCellRef(selectedCellRef);
  }, [focusRequestSeq, selectedCellRef]);

  const visibleRowNumbers = useMemo(() => {
    if (!activeSheet) return [];
    const collapsedBannerRows = new Set<number>();
    for (const c of activeSheet.cells) {
      if (!c.value.trim() && c.row_span >= 4 && c.col_span >= 4) {
        for (let rr = c.row + 1; rr < c.row + c.row_span; rr++) {
          collapsedBannerRows.add(rr);
        }
      }
    }

    const allRows = Array.from({ length: activeSheet.max_row }, (_, i) => i + 1);
    if (!onlyIssues) {
      const nonEmptyRows = new Set(activeSheet.cells.map((c) => c.row));
      return allRows.filter(
        (r) => nonEmptyRows.has(r) && !collapsedBannerRows.has(r)
      );
    }
    const matchingRows = new Set<number>();
    let hasDataIssueRow = false;
    for (const c of activeSheet.cells) {
      if (c.is_header) matchingRows.add(c.row);
      const sev = getEffectiveSeverity(c);
      if (sev === 'ERROR' || sev === 'WARN') {
        matchingRows.add(c.row);
        if (!c.is_header) hasDataIssueRow = true;
      }
    }
    if (!hasDataIssueRow) {
      const nonEmptyRows = new Set(activeSheet.cells.map((c) => c.row));
      return allRows.filter(
        (r) => nonEmptyRows.has(r) && !collapsedBannerRows.has(r)
      );
    }
    return allRows.filter(
      (r) => matchingRows.has(r) && !collapsedBannerRows.has(r)
    );
  }, [activeSheet, onlyIssues, dismissedKeys]);

  const visibleRowSet = useMemo(
    () => new Set(visibleRowNumbers),
    [visibleRowNumbers]
  );

  const { cellByCoord, coveredCoords } = useMemo(() => {
    const byCoord = new Map<string, SheetCellPreview>();
    const covered = new Set<string>();
    if (!activeSheet) return { cellByCoord: byCoord, coveredCoords: covered };

    for (const c of activeSheet.cells) {
      byCoord.set(`${c.row}:${c.col}`, c);
      if ((c.row_span > 1 || c.col_span > 1) && visibleRowSet.has(c.row)) {
        for (let rr = c.row; rr < c.row + c.row_span; rr++) {
          for (let cc = c.col; cc < c.col + c.col_span; cc++) {
            if (rr === c.row && cc === c.col) continue;
            covered.add(`${rr}:${cc}`);
          }
        }
      }
    }
    return { cellByCoord: byCoord, coveredCoords: covered };
  }, [activeSheet, visibleRowSet]);

  const headerMappingByRef = useMemo(() => {
    const m = new Map<string, string>();
    if (!activeSheet) return m;
    for (const cm of activeSheet.column_mappings) {
      m.set(cm.header_ref, columnOverrides[cm.header_ref] || cm.mapped_key);
    }
    return m;
  }, [activeSheet, columnOverrides]);

  const headerTrustByRef = useMemo(() => {
    const m = new Map<string, TrustTier | null>();
    if (!activeSheet) return m;
    for (const cm of activeSheet.column_mappings) {
      if (columnOverrides[cm.header_ref]) {
        m.set(cm.header_ref, 'green_auto');
      } else {
        m.set(cm.header_ref, cm.trust_tier ?? null);
      }
    }
    return m;
  }, [activeSheet, columnOverrides]);

  const issueCells = useMemo(() => {
    if (!activeSheet) return [];
    return activeSheet.cells.filter((c) => {
      const sev = getEffectiveSeverity(c);
      return sev === 'ERROR' || sev === 'WARN';
    });
  }, [activeSheet, dismissedKeys]);

  const selectedCell = useMemo(() => {
    if (!activeSheet || !selectedCellRef) return null;
    return (
      activeSheet.cells.find(
        (c) => c.ref.toUpperCase() === selectedCellRef.toUpperCase()
      ) || null
    );
  }, [activeSheet, selectedCellRef]);

  const popoverCell = useMemo(() => {
    if (!activeSheet || !popoverCellRef || popoverCellRef !== selectedCellRef) return null;
    return (
      activeSheet.cells.find(
        (c) => c.ref.toUpperCase() === popoverCellRef.toUpperCase()
      ) || null
    );
  }, [activeSheet, popoverCellRef, selectedCellRef]);

  const rowData = useMemo<GridRowRecord[]>(
    () => visibleRowNumbers.map((rowNum) => ({ rowNum })),
    [visibleRowNumbers]
  );

  const columns = useMemo<ColumnDef<GridRowRecord, unknown>[]>(() => {
    if (!activeSheet) return [];

    // Estimate minimum readable width from header labels so Korean headers don't crush vertically
    const maxHeaderLenByCol = new Map<number, number>();
    for (const c of activeSheet.cells) {
      if (c.is_header && c.col_span === 1 && c.value.trim()) {
        const longestLine = Math.max(
          ...c.value
            .split(/\r?\n/)
            .map((line) => line.trim().length)
        );
        const prev = maxHeaderLenByCol.get(c.col) || 0;
        if (longestLine > prev) maxHeaderLenByCol.set(c.col, longestLine);
      }
    }

    const cols: ColumnDef<GridRowRecord, unknown>[] = [];
    for (let cIdx = 1; cIdx <= activeSheet.max_col; cIdx++) {
      const excelWidth = activeSheet.col_widths?.[cIdx];
      const excelPx = excelWidth
        ? Math.min(340, Math.max(105, Math.round(excelWidth * 8 + 20)))
        : 145;
      const hdrLen = maxHeaderLenByCol.get(cIdx) || 0;
      const headerMinPx =
        hdrLen > 0 ? Math.min(230, Math.max(115, hdrLen * 11 + 28)) : 120;
      const pxWidth = Math.max(excelPx, headerMinPx);

      cols.push(
        columnHelper.display({
          id: `col_${cIdx}`,
          header: indexToColLetters(cIdx),
          size: pxWidth,
          minSize: 80,
          maxSize: 520,
        })
      );
    }
    return cols;
  }, [activeSheet]);

  const table = useReactTable({
    data: rowData,
    columns,
    getCoreRowModel: getCoreRowModel(),
    columnResizeMode: 'onChange',
  });

  const startInlineEdit = (cell: SheetCellPreview) => {
    if (cell.is_header) return;
    setPopoverCellRef(null);
    setInlineEditRef(cell.ref);
    setInlineDraft(cell.value);
    onSelectCell(cell);
  };

  const commitInlineEdit = (
    cellRef: string,
    moveDirection?: 'down' | 'right' | 'left'
  ) => {
    const cell = activeSheet?.cells.find((c) => c.ref === cellRef);
    const prevVal = cell?.value ?? '';
    if (inlineDraft !== prevVal) {
      onApplyCellOverride(cellRef, inlineDraft);
    }
    setInlineEditRef(null);

    if (moveDirection && cell && activeSheet) {
      let nextRow = cell.row;
      let nextCol = cell.col;
      if (moveDirection === 'down') nextRow += cell.row_span;
      else if (moveDirection === 'right') nextCol += cell.col_span;
      else if (moveDirection === 'left') nextCol = Math.max(1, nextCol - 1);

      const candidate =
        cellByCoord.get(`${nextRow}:${nextCol}`) ||
        activeSheet.cells.find(
          (c) => c.row === nextRow && c.col >= nextCol && !c.is_header
        );
      if (candidate && !candidate.is_header) {
        onSelectCell(candidate);
        onHighlightProvenance(candidate.provenance || null);
      }
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!activeSheet) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (inlineEditRef) return;

      if (e.key === 'Tab' && issueCells.length > 0) {
        e.preventDefault();
        const currIdx = issueCells.findIndex((c) => c.ref === selectedCellRef);
        const nextIdx = currIdx >= 0 ? (currIdx + 1) % issueCells.length : 0;
        const target = issueCells[nextIdx];
        onSelectCell(target);
        onHighlightProvenance(target.provenance || null);
        return;
      }

      if (!selectedCell) return;

      if (e.key === 'F2') {
        e.preventDefault();
        startInlineEdit(selectedCell);
        return;
      }

      if (e.key === 'Enter') {
        if (
          selectedCell.issue &&
          !dismissedKeys.has(getIssueKey(selectedCell.issue)) &&
          selectedCell.issue.suggestion_value !== undefined &&
          selectedCell.issue.suggestion_value !== null
        ) {
          e.preventDefault();
          onApplyCellOverride(selectedCell.ref, selectedCell.issue.suggestion_value);
        } else if (!selectedCell.is_header) {
          e.preventDefault();
          startInlineEdit(selectedCell);
        }
        return;
      }

      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
        e.preventDefault();
        const rowPos = visibleRowNumbers.indexOf(selectedCell.row);
        let nextCell: SheetCellPreview | undefined;
        if (e.key === 'ArrowDown' && rowPos >= 0 && rowPos + 1 < visibleRowNumbers.length) {
          const nr = visibleRowNumbers[rowPos + 1];
          nextCell =
            cellByCoord.get(`${nr}:${selectedCell.col}`) ||
            activeSheet.cells.find((c) => c.row === nr && !c.is_header);
        } else if (e.key === 'ArrowUp' && rowPos > 0) {
          const pr = visibleRowNumbers[rowPos - 1];
          nextCell =
            cellByCoord.get(`${pr}:${selectedCell.col}`) ||
            activeSheet.cells.find((c) => c.row === pr && !c.is_header);
        } else if (e.key === 'ArrowRight') {
          for (
            let cc = selectedCell.col + selectedCell.col_span;
            cc <= activeSheet.max_col;
            cc++
          ) {
            const c = cellByCoord.get(`${selectedCell.row}:${cc}`);
            if (c) {
              nextCell = c;
              break;
            }
          }
        } else if (e.key === 'ArrowLeft') {
          for (let cc = selectedCell.col - 1; cc >= 1; cc--) {
            const c = cellByCoord.get(`${selectedCell.row}:${cc}`);
            if (c) {
              nextCell = c;
              break;
            }
          }
        }
        if (nextCell) {
          setPopoverCellRef(null);
          onSelectCell(nextCell);
          onHighlightProvenance(nextCell.provenance || null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    activeSheet,
    issueCells,
    selectedCellRef,
    selectedCell,
    inlineEditRef,
    visibleRowNumbers,
    cellByCoord,
    dismissedKeys,
    onSelectCell,
    onHighlightProvenance,
    onApplyCellOverride,
  ]);

  const sameRuleCount = useMemo(() => {
    if (!popoverCell?.issue || !activeSheet) return 0;
    return activeSheet.cells.filter(
      (c) => c.issue?.rule_id === popoverCell.issue?.rule_id
    ).length;
  }, [popoverCell, activeSheet]);

  const handleCellClick = (cell: SheetCellPreview) => {
    if (cell.is_header) {
      if (showMappings) {
        setEditingHeaderRef((prev) => (prev === cell.ref ? null : cell.ref));
      }
      return;
    }
    setPopoverCellRef(cell.ref);
    onSelectCell(cell);
    onHighlightProvenance(cell.provenance || null);
  };

  if (!activeSheet) return null;

  const gridContent = (
    <div className="flex h-full min-h-0 flex-col">
      {/* Minimal Single-Row Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 rounded-xl border border-[#25252D] bg-[#131318] px-2.5 py-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-lg border border-[#25252D] bg-[#1A1A20] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setOnlyIssues(false)}
              className={`rounded-md px-2.5 py-0.5 font-medium transition cursor-pointer ${
                !onlyIssues
                  ? 'bg-white/15 text-[#F2F6FC]'
                  : 'text-[#A3B1C2] hover:text-[#F2F6FC]'
              }`}
            >
              전체
            </button>
            {(activeSheetIssueCount > 0 || (firstSheetWithIssuesIdx >= 0 && allSheetsIssueCount > 0)) && (
              <button
                type="button"
                onClick={() => {
                  if (activeSheetIssueCount === 0 && firstSheetWithIssuesIdx >= 0) {
                    onChangeActiveSheet(firstSheetWithIssuesIdx);
                  }
                  setOnlyIssues(true);
                }}
                className={`rounded-md px-2.5 py-0.5 font-medium transition cursor-pointer ${
                  onlyIssues
                    ? 'bg-amber-500/25 text-amber-200'
                    : 'text-[#A3B1C2] hover:text-[#F2F6FC]'
                }`}
              >
                확인 필요 {activeSheetIssueCount > 0 ? activeSheetIssueCount : allSheetsIssueCount}
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="엑셀 배율 조절"
            className="flex items-center rounded-lg border border-[#25252D] bg-[#1A1A20] p-0.5 text-[11px]"
          >
            {([65, 75, 85, 100] as const).map((pct) => (
              <button
                key={pct}
                type="button"
                onClick={() => setZoomPct(pct)}
                title={`엑셀 보기 배율 ${pct}%`}
                className={`rounded-md px-1.5 py-0.5 font-mono-code font-semibold transition cursor-pointer ${
                  zoomPct === pct
                    ? 'bg-[#22C55E]/20 text-[#86EFAC]'
                    : 'text-[#A1A1AA] hover:text-white'
                }`}
              >
                {pct}%
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center rounded-lg border border-[#25252D] bg-[#1A1A20] p-0.5">
            <button
              type="button"
              onClick={() => scrollGridHorizontally(-320)}
              title="엑셀 왼쪽 열로 이동"
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#CBD5E1] transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              왼쪽
            </button>
            <button
              type="button"
              onClick={() => scrollGridHorizontally(320)}
              title="엑셀 오른쪽 열로 이동"
              className="inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-[#CBD5E1] transition hover:bg-white/10 hover:text-white cursor-pointer"
            >
              오른쪽
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setShowMappings((v) => !v);
              if (showMappings) setEditingHeaderRef(null);
            }}
            title="컬럼 자동 매핑 라벨 표시 / 재매핑"
            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
              showMappings
                ? 'border-[#22C55E]/60 bg-[#22C55E]/15 text-[#86EFAC]'
                : 'border-[#25252D] bg-[#1A1A20] text-[#A1A1AA] hover:text-[#F1F2F2]'
            }`}
          >
            <Tag className="h-3 w-3" />
            매핑
          </button>

          <button
            type="button"
            onClick={() => setPaperMode((v) => !v)}
            title="엑셀 실물 라이트 뷰 / 다크 뷰 전환"
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
              paperMode
                ? 'border-amber-300/70 bg-amber-50 text-slate-900 shadow-xs'
                : 'border-amber-400/30 bg-amber-400/[0.08] text-amber-100 hover:border-amber-300/55 hover:bg-amber-400/[0.15]'
            }`}
          >
            {paperMode ? (
              <Moon className="h-3.5 w-3.5 text-slate-700" />
            ) : (
              <Sun className="h-3.5 w-3.5 text-amber-300" />
            )}
            {paperMode ? '다크 뷰로 보기' : '밝은 엑셀 보기'}
          </button>

          <button
            type="button"
            onClick={() => (isFullscreen ? closeFullscreen() : openFullscreen())}
            title={isFullscreen ? '전체화면 닫기 (ESC)' : '실제 엑셀처럼 전체화면으로 보기'}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#22C55E]/55 bg-[#22C55E]/15 px-2.5 py-1 text-[11px] font-bold text-[#86EFAC] transition hover:bg-[#22C55E]/25 hover:text-white cursor-pointer"
          >
            {isFullscreen ? (
              <>
                <Minimize2 className="h-3.5 w-3.5" />
                닫기 (ESC)
              </>
            ) : (
              <>
                <Maximize2 className="h-3.5 w-3.5" />
                전체화면
              </>
            )}
          </button>
        </div>
      </div>

      {/* First-Time Friendly Editing Hint Bar (collapsible) */}
      {showGuideBar && (
        <div
          className={`mt-1.5 flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-1 text-[11px] ${
            paperMode
              ? 'border-slate-200 bg-slate-50 text-slate-600'
              : 'border-white/8 bg-[#0D1320] text-[#9AA8BA]'
          }`}
        >
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-medium">
              <strong className={paperMode ? 'text-slate-800' : 'text-[#E2E8F0]'}>클릭</strong> 수정창 ·{' '}
              <strong className={paperMode ? 'text-slate-800' : 'text-[#E2E8F0]'}>더블클릭</strong> 바로 입력 (Enter 저장)
            </span>
            <span className="hidden md:inline-flex items-center gap-2 text-[10px]">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-red-500" />
                필수 수정
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-amber-400" />
                확인
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-300" />
                자동 정리
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-sky-600" />
                내가 수정
              </span>
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setShowGuideBar(false)}
              title="안내 줄 접기"
              className={`rounded p-0.5 transition cursor-pointer ${
                paperMode
                  ? 'text-slate-400 hover:bg-slate-200 hover:text-slate-700'
                  : 'text-[#64748B] hover:bg-white/10 hover:text-[#CBD5E1]'
              }`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Header Remapping Bar */}
      {editingHeaderRef && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-500/40 bg-[#0D1117] px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            <span className="font-mono-code font-bold text-emerald-400">
              {editingHeaderRef}
            </span>
            <span className="text-[#CBD5E1]">표준 필드 매핑 변경:</span>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={headerMappingByRef.get(editingHeaderRef) || 'UNMAPPED'}
              onChange={(e) => {
                onOverrideColumn(editingHeaderRef, e.target.value);
                setEditingHeaderRef(null);
              }}
              className="rounded-lg border border-white/15 bg-[#090C10] px-2.5 py-1 text-xs text-[#F3F6FA] focus:border-emerald-500 focus:outline-none"
            >
              {CANONICAL_KEY_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setEditingHeaderRef(null)}
              className="rounded-lg border border-white/12 px-2 py-1 text-[#9AA6B2] hover:text-[#F3F6FA] cursor-pointer"
            >
              닫기
            </button>
          </div>
        </div>
      )}

      {/* Spreadsheet Grid powered by @tanstack/react-table */}
      <div
        ref={gridScrollRef}
        className={`mt-1.5 flex-1 overflow-auto rounded-xl border kkiri-excel-scroll ${
          paperMode
            ? 'kkiri-excel-scroll-light border-slate-300 bg-white text-slate-900'
            : 'kkiri-excel-scroll-dark border-[#25252D] bg-[#131318] text-[#F1F2F2]'
        }`}
      >
        <table
          className="border-collapse text-[12.5px] leading-snug"
          style={
            {
              width: Math.max(600, table.getTotalSize() + 42),
              zoom: `${zoomPct}%`,
            } as CSSProperties
          }
        >
          <thead
            className={`sticky top-0 z-20 ${
              paperMode ? 'bg-slate-100 text-slate-700' : 'bg-[#1A1A20] text-[#A1A1AA]'
            }`}
          >
            {table.getHeaderGroups().map((hg) => (
              <tr key={hg.id}>
                <th
                  className={`sticky left-0 z-30 w-[42px] border-b border-r px-1.5 py-1 font-mono-code text-[11px] ${
                    paperMode
                      ? 'border-slate-300 bg-slate-200 text-slate-700'
                      : 'border-[#25252D] bg-[#101014] text-[#A1A1AA]'
                  }`}
                >
                  #
                </th>
                {hg.headers.map((header) => (
                  <th
                    key={header.id}
                    style={{ width: header.getSize(), minWidth: header.getSize() }}
                    className={`relative select-none border-b border-r px-2 py-1 text-center font-mono-code text-[11px] font-semibold ${
                      paperMode ? 'border-slate-300' : 'border-white/12'
                    }`}
                  >
                    {header.column.columnDef.header as string}
                    <div
                      onMouseDown={header.getResizeHandler()}
                      onTouchStart={header.getResizeHandler()}
                      title="드래그하여 열 너비 조절"
                      className={`absolute right-0 top-0 h-full w-1.5 cursor-col-resize select-none touch-none transition ${
                        header.column.getIsResizing()
                          ? 'bg-[#22C55E]'
                          : 'hover:bg-[#22C55E]/60'
                      }`}
                    />
                  </th>
                ))}
              </tr>
            ))}
          </thead>

          <tbody>
            {table.getRowModel().rows.map((row) => {
              const rIdx = row.original.rowNum;
              return (
                <tr
                  key={row.id}
                  className={paperMode ? 'hover:bg-slate-50/70' : 'hover:bg-white/[0.03]'}
                >
                  <td
                    className={`sticky left-0 z-10 border-b border-r px-1.5 py-1.5 text-center font-mono-code text-[11px] ${
                      paperMode
                        ? 'border-slate-300 bg-slate-100 text-slate-600'
                        : 'border-[#25252D] bg-[#101014] text-[#A1A1AA]'
                    }`}
                  >
                    {rIdx}
                  </td>

                  {Array.from({ length: activeSheet.max_col }, (_, i) => i + 1).map((cIdx) => {
                    if (coveredCoords.has(`${rIdx}:${cIdx}`)) {
                      return null;
                    }
                    const cell = cellByCoord.get(`${rIdx}:${cIdx}`);
                    const colWidth = table.getColumn(`col_${cIdx}`)?.getSize() ?? 145;

                    if (!cell) {
                      return (
                        <td
                          key={`${rIdx}:${cIdx}`}
                          style={{ width: colWidth }}
                          className={`border-b border-r px-2 py-1.5 ${
                            paperMode ? 'border-slate-200' : 'border-white/[0.08]'
                          }`}
                        />
                      );
                    }

                    const isSelected = selectedCellRef === cell.ref;
                    const isInlineEditing = inlineEditRef === cell.ref;
                    const mappedHdrKey = headerMappingByRef.get(cell.ref);
                    const mappedHdrTrust = headerTrustByRef.get(cell.ref) ?? null;
                    const effSev = getEffectiveSeverity(cell);
                    const isDismissed = Boolean(
                      cell.issue && dismissedKeys.has(getIssueKey(cell.issue))
                    );
                    const isTrustApproved = approvedTrustRefs.has(cell.ref);
                    const isEdited = !cell.is_header && editedRefSet.has(cell.ref.toUpperCase());
                    const isYellowTrust =
                      !cell.is_header &&
                      effSev === 'PASS' &&
                      !isDismissed &&
                      !isTrustApproved &&
                      cell.trust_tier === 'yellow_check';
                    const isRedManualEmpty =
                      !cell.is_header &&
                      effSev === 'PASS' &&
                      !isDismissed &&
                      !isTrustApproved &&
                      cell.trust_tier === 'red_manual' &&
                      Boolean(cell.mapped_key) &&
                      !cell.value.trim();

                    const isEmptyLogoBanner =
                      !cell.value.trim() && cell.row_span >= 4 && cell.col_span >= 4;
                    let effectiveRowSpan = 1;
                    if (!isEmptyLogoBanner && cell.row_span > 1) {
                      let visCount = 0;
                      for (let rr = cell.row; rr < cell.row + cell.row_span; rr++) {
                        if (visibleRowSet.has(rr)) visCount++;
                      }
                      effectiveRowSpan = Math.max(1, visCount);
                    }

                    let cellStyle = paperMode
                      ? 'bg-white text-slate-900 border-slate-300'
                      : 'bg-[#101014] text-[#F1F2F2] border-[#25252D]';

                    if (cell.is_header) {
                      cellStyle = paperMode
                        ? 'bg-slate-100 text-slate-900 font-semibold border-slate-300'
                        : 'bg-[#232329] text-[#F1F2F2] font-semibold border-[#26262E] hover:bg-[#2A2A32]';
                    } else if (effSev === 'ERROR') {
                      cellStyle = paperMode
                        ? 'bg-rose-50 text-rose-900 border-rose-400 font-semibold'
                        : 'bg-rose-500/18 text-rose-100 border-rose-500/60 font-semibold';
                    } else if (effSev === 'WARN') {
                      cellStyle = paperMode
                        ? 'bg-amber-50 text-amber-900 border-amber-400 font-medium'
                        : 'bg-amber-500/15 text-amber-100 border-amber-500/50 font-medium';
                    } else if (isEdited) {
                      cellStyle = paperMode
                        ? 'bg-sky-200 text-sky-950 border-sky-600 font-semibold'
                        : 'bg-sky-500/25 text-sky-50 border-sky-400 font-semibold';
                    } else if (effSev === 'AUTO_FIXED') {
                      cellStyle = paperMode
                        ? 'bg-sky-100 text-sky-950 border-sky-400'
                        : 'bg-sky-500/15 text-sky-50 border-sky-500/50';
                    } else if (isDismissed || isTrustApproved) {
                      cellStyle = paperMode
                        ? 'bg-emerald-50 text-emerald-900 border-emerald-300'
                        : 'bg-emerald-500/10 text-emerald-200 border-emerald-500/35';
                    } else if (isYellowTrust) {
                      cellStyle = paperMode
                        ? 'bg-amber-50/90 text-amber-950 border-amber-300'
                        : 'bg-amber-500/10 text-amber-100 border-amber-400/40';
                    } else if (isRedManualEmpty) {
                      cellStyle = paperMode
                        ? 'bg-rose-50/50 text-slate-900 border-dashed border-rose-400/70'
                        : 'bg-rose-500/[0.06] text-[#F1F2F2] border-dashed border-rose-400/45';
                    }

                    const inlineCustomStyle: React.CSSProperties = {
                      width: colWidth,
                      textAlign:
                        cell.text_align === 'center' || cell.text_align === 'right'
                          ? (cell.text_align as 'center' | 'right')
                          : undefined,
                    };
                    if (
                      cell.bg_hex &&
                      effSev !== 'ERROR' &&
                      effSev !== 'WARN' &&
                      !isEmptyLogoBanner
                    ) {
                      if (paperMode) {
                        inlineCustomStyle.backgroundColor = cell.bg_hex;
                        inlineCustomStyle.color = isLightHex(cell.bg_hex) ? '#111827' : '#F8FAFC';
                      } else {
                        inlineCustomStyle.boxShadow = `inset 0 2px 0 0 ${cell.bg_hex}`;
                      }
                    }

                    const dvOptions = findDataValidationOptions(
                      cell.ref,
                      cell.col,
                      cell.row,
                      activeSheet.data_validations
                    );

                    return (
                      <td
                        key={cell.ref}
                        ref={isSelected ? selectedTdRef : undefined}
                        rowSpan={effectiveRowSpan}
                        colSpan={cell.col_span}
                        style={inlineCustomStyle}
                        onClick={() => !isEmptyLogoBanner && handleCellClick(cell)}
                        onDoubleClick={() => {
                          if (isEmptyLogoBanner) return;
                          if (cell.is_header) {
                            setShowMappings(true);
                            setEditingHeaderRef(cell.ref);
                          } else {
                            startInlineEdit(cell);
                          }
                        }}
                        title={
                          isEmptyLogoBanner
                            ? '유통사 원본 로고 영역 (내보내기 시 원본 보존)'
                            : cell.original_value
                              ? `원본: ${cell.original_value} → 교정: ${cell.value}`
                              : isDismissed || isTrustApproved
                                ? '확인 완료됨'
                                : cell.issue?.message ||
                                  (isYellowTrust
                                    ? formatTrustWarningsText(cell.trust_warnings) ||
                                      '추정값 — 클릭하여 빠른 확인'
                                    : undefined)
                        }
                        className={`border-b border-r px-2.5 py-1.5 align-middle transition ${
                          cell.is_bold ? 'font-semibold' : ''
                        } ${
                          isEmptyLogoBanner
                            ? paperMode
                              ? 'bg-slate-50 text-slate-600 border-slate-300 text-center'
                              : 'bg-[#0E141B] text-emerald-300/80 border-white/10 text-center'
                            : `cursor-pointer ${cellStyle}`
                        } ${isSelected ? 'cell-focus-ring z-10 relative' : ''} ${
                          isEdited ? 'ring-2 ring-inset ring-sky-500' : ''
                        }`}
                      >
                        {isEmptyLogoBanner ? (
                          <span className="text-[11px] font-medium">
                            유통사 원본 로고 영역 (원본 보존)
                          </span>
                        ) : isInlineEditing ? (
                          dvOptions ? (
                            <select
                              autoFocus
                              value={inlineDraft}
                              onChange={(e) => {
                                setInlineDraft(e.target.value);
                                onApplyCellOverride(cell.ref, e.target.value);
                                setInlineEditRef(null);
                              }}
                              onBlur={() => setInlineEditRef(null)}
                              onKeyDown={(e) => {
                                if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setInlineEditRef(null);
                                }
                              }}
                              className="w-full rounded border border-emerald-400 bg-[#090C10] px-1.5 py-0.5 text-xs text-[#F3F6FA] focus:outline-none"
                            >
                              {dvOptions.map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <input
                              autoFocus
                              type="text"
                              value={inlineDraft}
                              onChange={(e) => setInlineDraft(e.target.value)}
                              onBlur={() => commitInlineEdit(cell.ref)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineEdit(cell.ref, 'down');
                                } else if (e.key === 'Tab') {
                                  e.preventDefault();
                                  commitInlineEdit(cell.ref, e.shiftKey ? 'left' : 'right');
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setInlineEditRef(null);
                                }
                              }}
                              className="w-full rounded border border-emerald-400 bg-[#090C10] px-1.5 py-0.5 text-xs text-[#F3F6FA] focus:outline-none"
                            />
                          )
                        ) : (
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              className={`whitespace-pre-wrap break-keep leading-snug ${
                                effSev === 'AUTO_FIXED'
                                  ? 'border-b border-dotted border-sky-400'
                                  : ''
                              }`}
                            >
                              {cell.value}
                            </span>

                            {showMappings && cell.is_header && mappedHdrKey && (
                              <span
                                className={`inline-flex shrink-0 items-center gap-0.5 rounded px-1.5 py-0.5 font-mono-code text-[10px] font-medium ${
                                  mappedHdrKey === 'UNMAPPED' || mappedHdrTrust === 'red_manual'
                                    ? 'bg-rose-500/15 text-rose-400'
                                    : mappedHdrTrust === 'yellow_check'
                                      ? 'bg-amber-500/15 text-amber-400'
                                      : 'bg-emerald-500/15 text-emerald-400'
                                }`}
                              >
                                {mappedHdrKey === 'UNMAPPED'
                                  ? '미매핑'
                                  : mappedHdrKey.replace('tracks[].', '')}
                                <ChevronDown className="h-2.5 w-2.5" />
                              </span>
                            )}

                            {isEdited && (
                              <span className="shrink-0 rounded bg-sky-600 px-1 py-px text-[9px] font-bold text-white">
                                수정
                              </span>
                            )}
                            {!cell.is_header && effSev === 'ERROR' && (
                              <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                            )}
                            {!cell.is_header && (effSev === 'WARN' || isYellowTrust) && (
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                            )}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Sheet Tabs Footer */}
      {compileResult.sheets.length > 0 && (
        <div className="mt-2 flex items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-1">
            {compileResult.sheets.map((s, idx) => (
              <button
                key={s.name}
                type="button"
                onClick={() => {
                  onChangeActiveSheet(idx);
                  onSelectCell(null);
                  setPopoverCellRef(null);
                  setInlineEditRef(null);
                }}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 font-medium transition cursor-pointer ${
                  idx === activeSheetIndex
                    ? 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300'
                    : 'border-white/10 bg-[#10151C] text-[#9AA6B2] hover:text-[#F3F6FA]'
                }`}
              >
                <FileSpreadsheet className="h-3.5 w-3.5" />
                {s.name}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Selected Cell Quick Popover (opens only on direct grid click) */}
      {popoverCell && !popoverCell.is_header && !inlineEditRef && (
        <CellEditPopover
          cell={popoverCell}
          sameRuleCount={sameRuleCount}
          isDismissed={Boolean(
            popoverCell.issue && dismissedKeys.has(getIssueKey(popoverCell.issue))
          )}
          isTrustApproved={approvedTrustRefs.has(popoverCell.ref)}
          onApproveTrust={(cellRef) => {
            setApprovedTrustRefs((prev) => {
              const next = new Set(prev);
              next.add(cellRef);
              return next;
            });
          }}
          onApplyValue={(cellRef, val) => {
            setApprovedTrustRefs((prev) => {
              const next = new Set(prev);
              next.add(cellRef);
              return next;
            });
            onApplyCellOverride(cellRef, val);
          }}
          onApplyAllForRule={onApplyAllForRule}
          onDismissIssue={() => {
            if (popoverCell.issue) {
              onDismissIssueKey(getIssueKey(popoverCell.issue));
            }
          }}
          onClose={() => {
            setPopoverCellRef(null);
            onSelectCell(null);
            onHighlightProvenance(null);
          }}
        />
      )}
    </div>
  );

  if (isFullscreen && typeof document !== 'undefined') {
    return createPortal(
      <div
        role="dialog"
        aria-modal="true"
        aria-label="엑셀 전체화면 검수"
        className="fixed inset-0 z-[70] flex flex-col bg-[#0a0c10]/96 p-3 backdrop-blur-sm sm:p-5"
      >
        <div className="mb-2 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 text-sm font-extrabold text-white">
            <FileSpreadsheet className="h-4 w-4 shrink-0 text-[#4ADE80]" />
            <span className="truncate">엑셀 전체화면 검수 · {activeSheet.name}</span>
          </div>
          <button
            type="button"
            onClick={closeFullscreen}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-[#1a1a20] px-3 py-1.5 text-xs font-bold text-zinc-100 transition hover:border-[#22C55E]/60 hover:text-white cursor-pointer"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            닫기 (ESC)
          </button>
        </div>
        <div className="min-h-0 flex-1">{gridContent}</div>
      </div>,
      document.body
    );
  }

  return gridContent;
}
