import { useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Info,
  Layers,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import type { AutoFixItem, QAIssue, SheetCellPreview, TargetMarket } from '../types/release';
import type { ResolvedChangeItem } from './ResolvedChangesFeed';

export interface UnifiedIssueItem {
  key: string;
  issue: QAIssue;
  cell?: SheetCellPreview;
  navCell?: SheetCellPreview;
  sheetIndex?: number;
  sheetName?: string;
  navTarget?: 'sheet' | 'portal';
  targetLabel: string;
  currentValue: string;
  actionHint: string;
  sameRuleCount: number;
  advisoryNames?: string[];
}

interface IssueFixQueueProps {
  activeItems: UnifiedIssueItem[];
  advisoryItems?: UnifiedIssueItem[];
  totalSheets?: number;
  targetMarket?: TargetMarket;
  selectedIssueKey: string | null;
  onSelectIssue: (item: UnifiedIssueItem) => void;
  onApplyFix: (item: UnifiedIssueItem, value: string) => void;
  onApplyAllForRule: (ruleId: string, value: string) => void;
  onDismissIssue: (item: UnifiedIssueItem) => void;
  onDismissIssueGroup?: (items: UnifiedIssueItem[]) => void;
  onDismissAdvisory?: (item: UnifiedIssueItem, rememberForever: boolean) => void;
  hasCoverHandle?: boolean;
  hasAudioHandles?: boolean;
  onOpenCoverFix?: () => void;
  onOpenAudioFix?: () => void;
  resolvedChanges?: ResolvedChangeItem[];
  autoFixes?: AutoFixItem[];
  autoFixedCells?: Array<{
    ref: string;
    label: string;
    before: string;
    after: string;
  }>;
  onUndoChange?: (item: ResolvedChangeItem) => void;
}

export function getIssueKey(iss: QAIssue): string {
  return `${iss.rule_id}::${iss.field_key}::${iss.cell_ref || ''}`;
}

export function getFieldTargetLabel(fieldKey: string): string {
  if (fieldKey === 'media.audio_files') return '음원 마스터';
  if (fieldKey === 'media.cover_art') return '커버 이미지';
  if (fieldKey === 'album.description') return '앨범 소개글';
  if (fieldKey === 'album.instagram_url') return '인스타그램 URL';
  if (fieldKey === 'album.primary_artists') return '앨범 아티스트명';
  if (fieldKey === 'album.title_kr') return '앨범명 (국문)';
  if (fieldKey === 'album.title_en') return '앨범명 (영문)';
  if (fieldKey === 'album.melon_artist_url') return '멜론 아티스트 URL';
  if (fieldKey === 'album.upc') return 'UPC / 바코드';
  if (fieldKey === 'album.album_code') return '앨범 코드';
  if (fieldKey === 'album.release_date') return '발매일';
  if (fieldKey.startsWith('risk_gates.')) return '권리 / AI 고지';
  const m = fieldKey.match(/^tracks\[(\d+)\]\.(.+)$/);
  if (m) {
    const tno = Number(m[1]) + 1;
    const attrMap: Record<string, string> = {
      title_kr: '곡명',
      title_en: '영문 곡명',
      lyricist: '작사자',
      composer: '작곡·저작자',
      arranger: '편곡자',
      isrc: 'ISRC 코드',
      lyrics: '가사',
      explicit: '19금 여부',
      version: '버전',
      featured_artists: '피처링',
      remarks: '비고',
    };
    return `트랙 ${tno} ${attrMap[m[2]] || m[2]}`;
  }
  return fieldKey;
}

export function getActionHintForRule(ruleId: string): string {
  const hints: Record<string, string> = {
    'ART-03': '앨범·트랙 아티스트 표기를 동일하게 맞춰주세요.',
    'ART-06': '멜론 아티스트 URL을 입력하거나 기존 이력 체크를 해제하세요.',
    'TTL-02': 'Apple Title Case로 맞추거나 의도된 표기라면 승인하세요.',
    'FEA-01': '글로벌 제목에서 (feat. X)를 빼고 피처링 칸으로 분리하세요.',
    'CRD-01': 'Apple Music 3대 역할(실연·작사/작곡·프로듀서) 확인이 필요합니다.',
    'CRD-02': '연주곡(Inst.)은 작사가 칸을 비워야 통과합니다.',
    'LYR-02': '가사 안 [Verse], 1절 같은 섹션 라벨을 제거하세요.',
    'LYR-03': '줄 끝 마침표·쉼표를 제거하세요.',
    'EXP-03': '비속어가 포함된 경우 19금(Explicit)으로 표시하세요.',
    'AUD-04': '재생시간·무음·피크 문제는 파일 형식 보정으로 고쳐지지 않습니다. 마스터 음원을 다시 내보내거나, 의도한 짧은 트랙이면 [문제없음]으로 승인하세요.',
    'COD-01': '유통사 자동 발급을 위해 코드란을 공란으로 비우세요.',
    'RGT-01': '리스 비트/비독점 샘플은 Content ID를 해제하세요.',
  };
  return hints[ruleId] || '';
}

function formatSuggestionButtonLabel(suggestion: string): string {
  if (suggestion === '') return '칸 비우기 자동 수정';
  if (suggestion === 'EXPLICIT') return '19금(Explicit)으로 자동 수정';
  if (suggestion === 'CLEAN') return '클린(Clean)으로 자동 수정';
  if (suggestion.includes('\n') || suggestion.length > 34) {
    return '추천값으로 자동 수정';
  }
  return `자동 수정: "${suggestion}"`;
}

function formatLocationBadge(item: UnifiedIssueItem, totalSheets: number): string {
  const locCell = item.cell || item.navCell;
  if (locCell) {
    if (totalSheets > 1 && item.sheetName) {
      const shortSheet =
        item.sheetName.length > 10 ? `${item.sheetName.slice(0, 10)}…` : item.sheetName;
      return `${shortSheet} · ${locCell.ref}`;
    }
    return locCell.ref;
  }
  if (item.issue.field_key === 'media.cover_art') return '커버 보정';
  if (item.issue.field_key === 'media.audio_files') return '음원 점검';
  if (item.navTarget === 'portal') return '웹 유통사용';
  return '시트 이동';
}

export function IssueFixQueue({
  activeItems,
  advisoryItems = [],
  totalSheets = 1,
  targetMarket = 'BOTH',
  selectedIssueKey,
  onSelectIssue,
  onApplyFix,
  onApplyAllForRule,
  onDismissIssue,
  onDismissIssueGroup,
  onDismissAdvisory,
  hasCoverHandle = false,
  hasAudioHandles = false,
  onOpenCoverFix,
  onOpenAudioFix,
  resolvedChanges = [],
  autoFixes = [],
  autoFixedCells = [],
  onUndoChange,
}: IssueFixQueueProps) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [diffDrawerOpen, setDiffDrawerOpen] = useState(false);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const errorItems = activeItems.filter((x) => x.issue.severity === 'ERROR');
  const warnItems = activeItems.filter((x) => x.issue.severity === 'WARN');
  const totalDiffCount =
    resolvedChanges.length + autoFixes.length + autoFixedCells.length;
  const isDiffOpen = diffDrawerOpen;

  // Group error-first items by rule_id so 8 identical track issues don't flood the rail
  const orderedGroups: Array<{ ruleId: string; items: UnifiedIssueItem[] }> = [];
  const groupByRule = new Map<string, UnifiedIssueItem[]>();
  for (const item of [...errorItems, ...warnItems]) {
    const rid = item.issue.rule_id;
    let bucket = groupByRule.get(rid);
    if (!bucket) {
      bucket = [];
      groupByRule.set(rid, bucket);
      orderedGroups.push({ ruleId: rid, items: bucket });
    }
    bucket.push(item);
  }

  const renderIssueCard = (item: UnifiedIssueItem) => {
    const {
      key,
      issue,
      targetLabel,
      currentValue,
      actionHint,
      sameRuleCount,
    } = item;
    const isError = issue.severity === 'ERROR';
    const isSelected = selectedIssueKey === key;
    const draftVal = drafts[key] ?? currentValue;
    const hasSuggestion =
      issue.suggestion_value !== null &&
      issue.suggestion_value !== undefined;
    const canDirectTextEdit =
      !issue.field_key.startsWith('media.') &&
      !issue.field_key.endsWith('.lyrics') &&
      !issue.field_key.endsWith('.explicit') &&
      !issue.field_key.startsWith('risk_gates.');

    return (
      <div
        key={key}
        onClick={() => onSelectIssue(item)}
        className={`group rounded-xl border p-2.5 transition cursor-pointer ${
          isSelected
            ? isError
              ? 'border-rose-400/75 bg-rose-500/[0.09]'
              : 'border-amber-400/70 bg-amber-500/[0.09]'
            : 'border-white/10 bg-[#151C2C] hover:border-white/25'
        }`}
      >
        {/* Compact Header Row */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                isError ? 'bg-rose-400' : 'bg-amber-400'
              }`}
            />
            <span className="min-w-0 truncate text-xs font-bold text-[#F2F6FC]">
              {targetLabel}
            </span>
            <span className="inline-flex max-w-[115px] shrink-0 items-center gap-0.5 truncate rounded bg-white/[0.08] px-1.5 py-0.5 font-mono-code text-[10px] text-[#D9E2EC]">
              <span className="truncate">{formatLocationBadge(item, totalSheets)}</span>
              <ArrowUpRight className="h-2.5 w-2.5 shrink-0 text-[#A3B1C2]" />
            </span>
          </div>

          <button
            type="button"
            title="수정하지 않고 현재 값 그대로 유지"
            onClick={(e) => {
              e.stopPropagation();
              onDismissIssue(item);
            }}
            className="inline-flex shrink-0 items-center rounded-md border border-white/12 bg-[#0F1420] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1] transition hover:border-white/25 hover:text-white cursor-pointer"
          >
            그대로 두기
          </button>
        </div>

        {/* Compact / Expanded Message */}
        <p
          className={`mt-1.5 text-xs leading-relaxed ${
            isSelected ? 'text-[#E8EFF7]' : 'line-clamp-2 text-[#B4C0CE]'
          }`}
        >
          {issue.message}
        </p>

        {/* Expanded Controls */}
        {isSelected && (
          <div
            className="mt-2 space-y-2 border-t border-white/10 pt-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2 text-[11px] text-[#A3B1C2]">
              <span>{actionHint || '시트에서 직접 고치거나, 문제없다면 [그대로 두기]를 누르세요.'}</span>
              <span
                title={`검수 규칙 코드: ${issue.rule_id}`}
                className="shrink-0 font-mono-code text-[10px] text-[#64748B]/65 opacity-60 transition group-hover:opacity-100"
              >
                {issue.rule_id}
              </span>
            </div>

            {canDirectTextEdit && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={draftVal}
                  onChange={(e) =>
                    setDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                  }
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      onApplyFix(item, draftVal);
                    }
                  }}
                  placeholder="수정할 값 입력..."
                  className="min-w-0 flex-1 rounded-lg border border-white/12 bg-[#090C10] px-2.5 py-1 text-xs text-[#F3F6FA] focus:border-emerald-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => onApplyFix(item, draftVal)}
                  className="shrink-0 rounded-lg border border-white/12 bg-white/[0.06] px-2.5 py-1 text-xs font-semibold text-[#F3F6FA] hover:border-emerald-500/50 cursor-pointer"
                >
                  적용
                </button>
              </div>
            )}

            {issue.field_key === 'media.cover_art' && hasCoverHandle && onOpenCoverFix && (
              <button
                type="button"
                onClick={onOpenCoverFix}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-[#04150A] hover:bg-emerald-400 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                커버 3000×3000 로컬 보정 (미리보기)
              </button>
            )}

            {issue.field_key === 'media.audio_files' &&
              (issue.rule_id === 'AUD-01' || issue.rule_id === 'AUD-03') &&
              hasAudioHandles &&
              onOpenAudioFix && (
              <button
                type="button"
                onClick={onOpenAudioFix}
                className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-[#04150A] hover:bg-emerald-400 cursor-pointer"
              >
                <Sparkles className="h-3 w-3" />
                음원 WAV 24-bit 로컬 보정
              </button>
            )}

            {hasSuggestion && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    onApplyFix(item, issue.suggestion_value || '')
                  }
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-[#04150A] transition hover:bg-emerald-400 cursor-pointer"
                >
                  <Sparkles className="h-3 w-3" />
                  {formatSuggestionButtonLabel(issue.suggestion_value || '')}
                </button>

                {issue.can_apply_all && sameRuleCount > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      onApplyAllForRule(
                        issue.rule_id,
                        issue.suggestion_value || ''
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/40 bg-emerald-500/12 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                  >
                    <Layers className="h-3 w-3" />
                    {sameRuleCount}개 일괄 적용
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-0.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-bold text-[#E2E8F0]">
            {activeItems.length > 0 ? '개선 필요 · 확인 항목' : `확인 항목 ${activeItems.length}건`}
          </span>
          {errorItems.length > 0 && (
            <span className="rounded-md border border-rose-400/40 bg-rose-500/15 px-1.5 py-0.5 text-[10px] font-bold text-rose-200">
              오류 {errorItems.length}
            </span>
          )}
          {warnItems.length > 0 && (
            <span className="rounded-md border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
              주의 {warnItems.length}
            </span>
          )}
        </div>
        {activeItems.length > 0 && (
          <span className="text-[11px] text-[#9AA8BA]">클릭 시 해당 위치로 이동</span>
        )}
      </div>

      {activeItems.length === 0 ? (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] p-4 text-center">
          <CheckCircle2 className="mx-auto h-6 w-6 text-emerald-400" />
          <p className="mt-1.5 text-xs font-semibold text-[#F3F6FA]">
            모든 필수 검수 항목을 통과했습니다.
          </p>
          {totalDiffCount > 0 && (
            <p className="mt-1 text-[11px] leading-relaxed text-[#9AA8BA]">
              자동 정리된 {totalDiffCount}건은 아래에서 원할 때 펼쳐 전·후를 비교할 수 있어요.
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {orderedGroups.map(({ ruleId, items }) => {
            if (items.length === 1) {
              return renderIssueCard(items[0]);
            }

            const first = items[0];
            const isErrorGroup = items.some((x) => x.issue.severity === 'ERROR');
            const isExpanded = Boolean(expandedGroups[ruleId]);
            const canBatchAutoFix = items.every(
              (x) =>
                x.issue.suggestion_value !== null &&
                x.issue.suggestion_value !== undefined
            );
            const trackAttrs = items
              .map((x) => x.targetLabel.match(/^트랙 \d+\s+(.+)$/)?.[1])
              .filter(Boolean);
            const commonAttr =
              trackAttrs.length === items.length && new Set(trackAttrs).size === 1
                ? trackAttrs[0]
                : null;
            const groupTitle = commonAttr
              ? `트랙 ${items.length}곡 · ${commonAttr}`
              : `${first.targetLabel} 외 ${items.length - 1}건`;

            return (
              <div
                key={`grp-${ruleId}`}
                className={`rounded-xl border p-2.5 transition ${
                  isErrorGroup
                    ? 'border-rose-400/40 bg-rose-500/[0.06]'
                    : 'border-amber-400/35 bg-amber-500/[0.05]'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedGroups((prev) => ({
                        ...prev,
                        [ruleId]: !isExpanded,
                      }))
                    }
                    className="flex min-w-0 flex-1 items-center gap-1.5 text-left cursor-pointer"
                  >
                    <span
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isErrorGroup ? 'bg-rose-400' : 'bg-amber-400'
                      }`}
                    />
                    <span className="min-w-0 truncate text-xs font-bold text-[#F2F6FC]">
                      {groupTitle}
                    </span>
                    <span className="shrink-0 rounded bg-white/[0.1] px-1.5 py-0.5 font-mono-code text-[10px] font-bold text-[#E2E8F0]">
                      {items.length}건
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      setExpandedGroups((prev) => ({
                        ...prev,
                        [ruleId]: !isExpanded,
                      }))
                    }
                    className="inline-flex shrink-0 items-center gap-0.5 rounded-md border border-white/10 bg-[#0F1420] px-2 py-0.5 text-[11px] text-[#9AA8BA] hover:text-white cursor-pointer"
                  >
                    {isExpanded ? (
                      <>
                        접기 <ChevronUp className="h-3 w-3" />
                      </>
                    ) : (
                      <>
                        펼치기 <ChevronDown className="h-3 w-3" />
                      </>
                    )}
                  </button>
                </div>

                <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#B4C0CE]">
                  {first.actionHint || first.issue.message}
                </p>

                <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                  {canBatchAutoFix && (
                    <button
                      type="button"
                      onClick={() =>
                        onApplyAllForRule(
                          ruleId,
                          first.issue.suggestion_value || ''
                        )
                      }
                      className="inline-flex items-center gap-1 rounded-md bg-emerald-500 px-2.5 py-1 text-[11px] font-bold text-[#04150A] transition hover:bg-emerald-400 cursor-pointer"
                    >
                      <Sparkles className="h-3 w-3" />
                      모두 자동 수정
                    </button>
                  )}
                  <button
                    type="button"
                    title="수정하지 않고 모두 현재 값 그대로 유지"
                    onClick={() => {
                      if (onDismissIssueGroup) {
                        onDismissIssueGroup(items);
                      } else {
                        items.forEach((it) => onDismissIssue(it));
                      }
                    }}
                    className="inline-flex items-center rounded-md border border-white/12 bg-[#0F1420] px-2.5 py-1 text-[11px] font-medium text-[#CBD5E1] transition hover:border-white/25 hover:text-white cursor-pointer"
                  >
                    모두 그대로 두기
                  </button>
                </div>

                {isExpanded && (
                  <div className="mt-2 space-y-1.5 border-t border-white/10 pt-2">
                    {items.map((item) => renderIssueCard(item))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* 검수 변경 전 · 후 비교 (Before → After) */}
      {totalDiffCount > 0 && (
        <div className="space-y-2 border-t border-white/10 pt-2.5">
          <button
            type="button"
            onClick={() => setDiffDrawerOpen(!isDiffOpen)}
            className="flex w-full items-center justify-between rounded-xl border border-emerald-500/30 bg-emerald-500/[0.06] px-3 py-2 text-left transition hover:border-emerald-400/50 cursor-pointer"
          >
            <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-200">
              <Sparkles className="h-3.5 w-3.5 text-emerald-400" />
              검수 변경 전 · 후 ({totalDiffCount}건)
            </div>
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#9AA8BA]">
              {isDiffOpen ? (
                <>
                  접기 <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  비교 보기 <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </span>
          </button>

          {isDiffOpen && (
            <div className="space-y-2">
              {resolvedChanges.map((ch) => (
                <div
                  key={ch.id}
                  className="rounded-xl border border-emerald-500/30 bg-[#121923] p-2.5 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          ch.kind === 'DISMISSED'
                            ? 'bg-sky-500/20 text-sky-300'
                            : 'bg-emerald-500/20 text-emerald-300'
                        }`}
                      >
                        {ch.kind === 'DISMISSED' ? '예외 승인' : '수정 완료'}
                      </span>
                      <span className="truncate font-bold text-[#F3F6FA]">
                        {ch.targetLabel}
                      </span>
                      <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono-code text-[10px] text-[#9AA8BA]">
                        {ch.ruleId}
                      </span>
                    </div>
                    {ch.snapshot !== undefined && onUndoChange && (
                      <button
                        type="button"
                        onClick={() => onUndoChange(ch)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-md border border-white/12 bg-white/[0.04] px-2 py-0.5 text-[10px] font-semibold text-[#CBD5E1] hover:text-white cursor-pointer"
                      >
                        <RotateCcw className="h-3 w-3" />
                        되돌리기
                      </button>
                    )}
                  </div>

                  {ch.kind === 'DISMISSED' ? (
                    <div className="mt-2 rounded-lg border border-sky-500/25 bg-sky-500/[0.07] px-2.5 py-1.5 text-[11px] text-sky-200">
                      <span className="mr-1.5 font-bold">원본 유지</span>
                      <span className="break-all">
                        {(ch.beforeValue || '현재 값 유지').slice(0, 140)}
                      </span>
                    </div>
                  ) : (
                    <div className="mt-2 space-y-1">
                      <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/[0.07] px-2 py-1 text-[11px] text-rose-200">
                        <span className="mt-0.5 shrink-0 rounded bg-rose-500/25 px-1 py-0.2 text-[9px] font-extrabold text-rose-200">
                          전
                        </span>
                        <span className="min-w-0 break-all">
                          {(ch.beforeValue || '(공란)').slice(0, 160)}
                        </span>
                      </div>
                      <div className="flex items-start gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] px-2 py-1 text-[11px] font-medium text-emerald-200">
                        <span className="mt-0.5 shrink-0 rounded bg-emerald-500/25 px-1 py-0.2 text-[9px] font-extrabold text-emerald-200">
                          후
                        </span>
                        <span className="min-w-0 break-all">
                          {(ch.afterValue || '(공란)').slice(0, 160)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              ))}

              {autoFixes.map((af, idx) => (
                <div
                  key={`iq-af-${af.field_key}-${idx}`}
                  className="rounded-xl border border-white/10 bg-[#121923] p-2.5 text-xs"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                      자동 정리
                    </span>
                    <span className="truncate font-bold text-[#F3F6FA]">{af.label}</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono-code text-[10px] text-[#9AA8BA]">
                      {af.rule_id}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1">
                    <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/[0.07] px-2 py-1 text-[11px] text-rose-200">
                      <span className="mt-0.5 shrink-0 rounded bg-rose-500/25 px-1 py-0.2 text-[9px] font-extrabold text-rose-200">
                        전
                      </span>
                      <span className="min-w-0 break-all">
                        {(af.before || '(공란)').slice(0, 160)}
                      </span>
                    </div>
                    <div className="flex items-start gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] px-2 py-1 text-[11px] font-medium text-emerald-200">
                      <span className="mt-0.5 shrink-0 rounded bg-emerald-500/25 px-1 py-0.2 text-[9px] font-extrabold text-emerald-200">
                        후
                      </span>
                      <span className="min-w-0 break-all">
                        {(af.after || '(공란)').slice(0, 160)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}

              {autoFixedCells.map((cell, idx) => (
                <div
                  key={`iq-ac-${cell.ref}-${idx}`}
                  className="rounded-xl border border-white/10 bg-[#121923] p-2.5 text-xs"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="shrink-0 rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
                      시트 보정
                    </span>
                    <span className="truncate font-bold text-[#F3F6FA]">{cell.label}</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 font-mono-code text-[10px] text-[#9AA8BA]">
                      {cell.ref}
                    </span>
                  </div>
                  <div className="mt-2 space-y-1">
                    <div className="flex items-start gap-1.5 rounded-lg border border-rose-500/25 bg-rose-500/[0.07] px-2 py-1 text-[11px] text-rose-200">
                      <span className="mt-0.5 shrink-0 rounded bg-rose-500/25 px-1 py-0.2 text-[9px] font-extrabold text-rose-200">
                        전
                      </span>
                      <span className="min-w-0 break-all">
                        {(cell.before || '(공란)').slice(0, 160)}
                      </span>
                    </div>
                    <div className="flex items-start gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/[0.08] px-2 py-1 text-[11px] font-medium text-emerald-200">
                      <span className="mt-0.5 shrink-0 rounded bg-emerald-500/25 px-1 py-0.2 text-[9px] font-extrabold text-emerald-200">
                        후
                      </span>
                      <span className="min-w-0 break-all">
                        {(cell.after || '(공란)').slice(0, 160)}
                      </span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Non-blocking Advisory Notes (e.g. CRD-03 stage name info) */}
      {advisoryItems.length > 0 && (
        <div className="space-y-1.5 border-t border-white/8 pt-2.5">
          {advisoryItems.map((adv) => {
            const namesText =
              adv.advisoryNames && adv.advisoryNames.length > 0
                ? adv.advisoryNames.join(', ')
                : '예명';
            return (
              <div
                key={adv.key}
                onClick={() => onSelectIssue(adv)}
                className="rounded-xl border border-white/8 bg-[#12171F] p-2.5 text-[11px] text-[#9AA6B2] transition hover:border-white/15 cursor-pointer"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-medium text-[#CBD5E1]">
                    <Info className="h-3.5 w-3.5 shrink-0 text-sky-400" />
                    참고 · 저작자 활동명 ({namesText})
                  </span>
                  {(adv.cell || adv.navCell) && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 rounded bg-white/[0.05] px-1.5 py-0.5 font-mono-code text-[10px] text-[#9AA6B2]">
                      {(adv.cell || adv.navCell)!.ref}
                      <ArrowUpRight className="h-2.5 w-2.5" />
                    </span>
                  )}
                </div>
                <p className="mt-1 leading-relaxed text-[#7A8694]">
                  {targetMarket === 'KR'
                    ? '국내 유통 시트는 보통 활동명 그대로 제출합니다.'
                    : '글로벌(Apple Music 등) 제출 시 실명(성+이름)을 요구할 수 있습니다. 국내 위주거나 등록 예명이면 그대로 진행하세요.'}
                </p>
                {onDismissAdvisory && (
                  <div
                    className="mt-2 flex items-center justify-end gap-1.5"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      onClick={() => onDismissAdvisory(adv, false)}
                      className="rounded-md px-2 py-0.5 text-[10px] text-[#9AA6B2] hover:bg-white/5 hover:text-[#F3F6FA] cursor-pointer"
                    >
                      닫기
                    </button>
                    <button
                      type="button"
                      onClick={() => onDismissAdvisory(adv, true)}
                      className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10px] font-medium text-[#CBD5E1] hover:border-white/20 hover:text-[#F3F6FA] cursor-pointer"
                    >
                      그대로 사용 (다음부터 안 묻기)
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
