import {
  getActionHintForRule,
  getFieldTargetLabel,
  getIssueKey,
  type UnifiedIssueItem,
} from '../components/IssueFixQueue';
import type {
  CanonicalRelease,
  CompileSheetResponse,
  QAIssue,
  SheetCellPreview,
} from '../types/release';
import { readCurrentValueFromRelease } from './releaseHelpers';

export interface UnifiedIssuesResult {
  activeIssueItems: UnifiedIssueItem[];
  advisoryItems: UnifiedIssueItem[];
  allActiveIssueItems: UnifiedIssueItem[];
  effectiveErrorCount: number;
  effectiveWarnCount: number;
  autoFixedCells: Array<{
    ref: string;
    label: string;
    before: string;
    after: string;
  }>;
}

export function buildUnifiedIssues(params: {
  compileResult: CompileSheetResponse | null;
  activeSheetIndex: number;
  dismissedKeys: Set<string>;
  knownAliases: Set<string>;
  release: CanonicalRelease | null;
}): UnifiedIssuesResult {
  const { compileResult, activeSheetIndex, dismissedKeys, knownAliases, release } = params;

  if (!compileResult) {
    return {
      activeIssueItems: [],
      advisoryItems: [],
      allActiveIssueItems: [],
      effectiveErrorCount: 0,
      effectiveWarnCount: 0,
      autoFixedCells: [],
    };
  }

  const activeSheet = compileResult.sheets[activeSheetIndex];
  const cellByIssueKey = new Map<
    string,
    { cell: SheetCellPreview; sheetIndex: number; sheetName: string }
  >();
  const seenKeys = new Set<string>();
  const allIssues: Array<{
    iss: QAIssue;
    cell?: SheetCellPreview;
    sheetIndex?: number;
    sheetName?: string;
  }> = [];

  // Scan ALL sheets so issues can jump across sheets automatically
  compileResult.sheets.forEach((sh, sIdx) => {
    for (const c of sh.cells) {
      if (c.issue) {
        const k = getIssueKey(c.issue);
        if (!cellByIssueKey.has(k)) {
          cellByIssueKey.set(k, { cell: c, sheetIndex: sIdx, sheetName: sh.name });
        }
        if (!seenKeys.has(k)) {
          seenKeys.add(k);
          allIssues.push({
            iss: c.issue,
            cell: c,
            sheetIndex: sIdx,
            sheetName: sh.name,
          });
        }
      }
    }
  });

  for (const iss of compileResult.qa_issues) {
    const k = getIssueKey(iss);
    if (!seenKeys.has(k)) {
      seenKeys.add(k);
      const hit = cellByIssueKey.get(k);
      allIssues.push({
        iss,
        cell: hit?.cell,
        sheetIndex: hit?.sheetIndex,
        sheetName: hit?.sheetName,
      });
    }
  }

  const findFallbackLocation = (
    iss: QAIssue
  ): {
    cell?: SheetCellPreview;
    navCell?: SheetCellPreview;
    sheetIndex?: number;
    sheetName?: string;
    navTarget: 'sheet' | 'portal';
  } => {
    const fk = iss.field_key;
    if (fk.startsWith('media.')) {
      return { navTarget: 'sheet' };
    }

    const trackMatch = fk.match(/^tracks\[(\d+)\]\.(.+)$/);
    if (trackMatch) {
      const tIdx = Number(trackMatch[1]);
      const attr = trackMatch[2];
      const exactKey = `tracks[${tIdx}].${attr}`;
      const genericKey = `tracks[].${attr}`;

      for (let sIdx = 0; sIdx < compileResult.sheets.length; sIdx++) {
        const sh = compileResult.sheets[sIdx];
        const direct = sh.cells.find(
          (c) => !c.is_header && c.mapped_key === exactKey
        );
        if (direct) {
          return {
            cell: direct,
            sheetIndex: sIdx,
            sheetName: sh.name,
            navTarget: 'sheet',
          };
        }
        const attrMatches = sh.cells
          .filter((c) => !c.is_header && c.mapped_key === genericKey)
          .sort((a, b) => a.row - b.row);
        if (attrMatches[tIdx]) {
          return {
            cell: attrMatches[tIdx],
            sheetIndex: sIdx,
            sheetName: sh.name,
            navTarget: 'sheet',
          };
        }
      }

      if (attr === 'lyrics') {
        return { navTarget: 'portal' };
      }

      // Navigation-only fallback to the track's title row (never writable as item.cell!)
      for (let sIdx = 0; sIdx < compileResult.sheets.length; sIdx++) {
        const sh = compileResult.sheets[sIdx];
        const titleCells = sh.cells
          .filter((c) => !c.is_header && c.mapped_key === 'tracks[].title_kr')
          .sort((a, b) => a.row - b.row);
        if (titleCells[tIdx]) {
          return {
            navCell: titleCells[tIdx],
            sheetIndex: sIdx,
            sheetName: sh.name,
            navTarget: 'sheet',
          };
        }
      }
    }

    if (fk.startsWith('album.')) {
      for (let sIdx = 0; sIdx < compileResult.sheets.length; sIdx++) {
        const sh = compileResult.sheets[sIdx];
        const hit = sh.cells.find((c) => !c.is_header && c.mapped_key === fk);
        if (hit) {
          return {
            cell: hit,
            sheetIndex: sIdx,
            sheetName: sh.name,
            navTarget: 'sheet',
          };
        }
      }
    }

    return { navTarget: 'sheet' };
  };

  const countByRule = new Map<string, number>();
  for (const { iss } of allIssues) {
    countByRule.set(iss.rule_id, (countByRule.get(iss.rule_id) || 0) + 1);
  }

  const allActive: UnifiedIssueItem[] = [];
  const groupedActive: UnifiedIssueItem[] = [];
  const advisories: UnifiedIssueItem[] = [];
  const crd03Entries: UnifiedIssueItem[] = [];
  const crd03Names: string[] = [];

  for (const entry of allIssues) {
    const { iss } = entry;
    const key = getIssueKey(iss);
    if (dismissedKeys.has(key)) continue;

    let resolvedCell = entry.cell;
    let resolvedNavCell: SheetCellPreview | undefined;
    let resolvedSheetIndex = entry.sheetIndex;
    let resolvedSheetName = entry.sheetName;
    let navTarget: 'sheet' | 'portal' = 'sheet';

    if (!resolvedCell) {
      const fb = findFallbackLocation(iss);
      resolvedCell = fb.cell;
      resolvedNavCell = fb.navCell;
      resolvedSheetIndex = fb.sheetIndex;
      resolvedSheetName = fb.sheetName;
      navTarget = fb.navTarget;
    }

    const baseItem: UnifiedIssueItem = {
      key,
      issue: iss,
      cell: resolvedCell,
      navCell: resolvedNavCell,
      sheetIndex: resolvedSheetIndex,
      sheetName: resolvedSheetName,
      navTarget,
      targetLabel: getFieldTargetLabel(iss.field_key),
      currentValue: readCurrentValueFromRelease(release, iss.field_key, resolvedCell),
      actionHint: getActionHintForRule(iss.rule_id),
      sameRuleCount: countByRule.get(iss.rule_id) || 1,
    };
    allActive.push(baseItem);

    if (iss.rule_id === 'CRD-03') {
      const mNames = iss.message.match(/크레딧\(([^)]+)\)/);
      if (mNames) {
        for (const rawName of mNames[1].split(',')) {
          const trimmed = rawName.trim();
          if (trimmed && !crd03Names.includes(trimmed)) {
            crd03Names.push(trimmed);
          }
        }
      }
      crd03Entries.push(baseItem);
      continue;
    }
    groupedActive.push(baseItem);
  }

  if (crd03Entries.length > 0) {
    const hasUnknownAlias =
      crd03Names.length === 0 || crd03Names.some((n) => !knownAliases.has(n));
    if (hasUnknownAlias) {
      const firstCrd = crd03Entries[0];
      advisories.push({
        ...firstCrd,
        targetLabel: '저작자 활동명 참고',
        sameRuleCount: crd03Entries.length,
        advisoryNames: crd03Names,
      });
    }
  }

  const autoFixed = (activeSheet?.cells || [])
    .filter((c) => c.severity === 'AUTO_FIXED' && c.original_value)
    .map((c) => ({
      ref: c.ref,
      label: getFieldTargetLabel(c.mapped_key || c.ref),
      before: c.original_value || '',
      after: c.value,
    }));

  return {
    activeIssueItems: groupedActive,
    advisoryItems: advisories,
    allActiveIssueItems: allActive,
    effectiveErrorCount: groupedActive.filter((x) => x.issue.severity === 'ERROR').length,
    effectiveWarnCount: groupedActive.filter((x) => x.issue.severity === 'WARN').length,
    autoFixedCells: autoFixed,
  };
}
