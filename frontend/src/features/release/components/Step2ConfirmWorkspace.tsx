import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileSpreadsheet,
  Highlighter,
  ShieldCheck,
} from 'lucide-react';
import { toast } from 'sonner';
import type {
  AutoFixItem,
  CompileSheetResponse,
  ProvenanceSpan,
  ResolvedChangeItem,
  RiskGates,
  TargetMarket,
  TrackAIDisclosure,
  TrackMetadata,
} from '../types/release';
import {
  buildYoutubeAiDeclaration,
  classifyTrackAI,
  createDefaultTrackAIDisclosure,
  formatAILevelShort,
  summarizeTracksAI,
} from '../utils/aiDisclosure';
import type { DetectedTemplateItem } from '../utils/fileClassifier';
import { AnalysisStatusBanner, type ParseInfo } from './AnalysisStatusBanner';
import { IssueFixQueue, type UnifiedIssueItem } from './IssueFixQueue';
import {
  QuickMissingMetaCard,
  type QuickMissingMeta,
  type QuickTrackEditableField,
} from './QuickMissingMetaCard';
import { RiskGatePanel } from './RiskGatePanel';

export type ConfirmSection = 1 | 2 | 3;

interface Step2ConfirmWorkspaceProps {
  compileResult: CompileSheetResponse;
  albumTitle: string;
  missingRequired: string[];
  parseInfo: ParseInfo | null;
  isCompiling: boolean;
  onRetryAnalysis: () => void;
  onGoMaterials: () => void;
  onGoResult: (targetTab?: 'sheet' | 'portal') => void;
  activeSection?: ConfirmSection;
  onChangeActiveSection?: (sec: ConfirmSection) => void;

  effectiveErrorCount: number;
  effectiveWarnCount: number;
  activeIssueItems: UnifiedIssueItem[];
  advisoryItems: UnifiedIssueItem[];
  targetMarket: TargetMarket;
  selectedIssueKey: string | null;
  onSelectIssueKey: (key: string | null) => void;
  onChangeActiveSheetIndex: (idx: number) => void;
  onChangeSelectedCellRef: (ref: string | null) => void;
  onChangeHighlightedSpan: (span: ProvenanceSpan | null) => void;

  onApplyFixFromQueue: (item: UnifiedIssueItem, value: string) => void;
  onApplyAllForRule: (ruleId: string, value: string) => void;
  onDismissIssue: (item: UnifiedIssueItem) => void;
  onDismissIssueGroup: (items: UnifiedIssueItem[]) => void;
  onDismissAdvisory: (item: UnifiedIssueItem, rememberForever: boolean) => void;
  hasCoverHandle: boolean;
  hasAudioHandles: boolean;
  onOpenCoverFix: () => void;
  onOpenAudioFix: () => void;
  resolvedChanges: ResolvedChangeItem[];
  parseAutoFixes: AutoFixItem[];
  autoFixedCells: Array<{
    ref: string;
    label: string;
    before: string;
    after: string;
  }>;
  onUndoChange: (item: ResolvedChangeItem) => void;

  quickMeta: QuickMissingMeta;
  onChangeAlbumTitle?: (nextTitle: string) => void;
  onChangeQuickMeta: (meta: QuickMissingMeta) => void;
  onToggleTitleTrack?: (trackIndex: number) => void;
  onToggleExplicit?: (trackIndex: number) => void;
  onBulkExplicit?: (explicit: boolean) => void;
  onUpdateTrackField?: (
    trackIndex: number,
    field: QuickTrackEditableField,
    value: string
  ) => void;
  riskGates: RiskGates;
  onChangeRiskGates: (rg: RiskGates) => void;
  tracks: TrackMetadata[];
  onChangeTrackAI: (trackIndex: number, next: TrackAIDisclosure) => void;
  onSetAllTracksNoAI: () => void;
  onBulkSetTracksAI?: (usedAi: boolean) => void;
  renderMemoHighlight: () => ReactNode;

  detectedTemplates: DetectedTemplateItem[];
  uploadedTemplateFilename: string | null;
  onInspectTemplateInResult: (tmpl: DetectedTemplateItem) => void;
}

export function Step2ConfirmWorkspace({
  compileResult,
  albumTitle,
  missingRequired,
  parseInfo,
  isCompiling,
  onRetryAnalysis,
  onGoMaterials,
  onGoResult,
  activeSection: controlledSection,
  onChangeActiveSection,
  effectiveErrorCount,
  effectiveWarnCount,
  activeIssueItems,
  advisoryItems,
  targetMarket,
  selectedIssueKey,
  onSelectIssueKey,
  onApplyFixFromQueue,
  onApplyAllForRule,
  onDismissIssue,
  onDismissIssueGroup,
  onDismissAdvisory,
  hasCoverHandle,
  hasAudioHandles,
  onOpenCoverFix,
  onOpenAudioFix,
  resolvedChanges,
  parseAutoFixes,
  autoFixedCells,
  onUndoChange,
  quickMeta,
  onChangeAlbumTitle,
  onChangeQuickMeta,
  onToggleTitleTrack,
  onToggleExplicit,
  onBulkExplicit,
  onUpdateTrackField,
  riskGates,
  onChangeRiskGates,
  tracks,
  onChangeTrackAI,
  onSetAllTracksNoAI,
  onBulkSetTracksAI,
  renderMemoHighlight,
  detectedTemplates,
  uploadedTemplateFilename,
}: Step2ConfirmWorkspaceProps) {
  const [localSection, setLocalSection] = useState<ConfirmSection>(1);
  const activeSection = controlledSection ?? localSection;
  const setActiveSection = (sec: ConfirmSection) => {
    setLocalSection(sec);
    onChangeActiveSection?.(sec);
    topContainerRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const [visitedSections, setVisitedSections] = useState<Set<ConfirmSection>>(
    () => new Set([1])
  );
  const [showMemoDrawer, setShowMemoDrawer] = useState(false);
  const [showAdvisoryQueue, setShowAdvisoryQueue] = useState(false);
  const topContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    topContainerRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, []);

  const goSection = (sec: ConfirmSection) => {
    setVisitedSections((prev) => {
      const next = new Set(prev);
      next.add(activeSection);
      next.add(sec);
      return next;
    });
    setActiveSection(sec);
  };

  const filledCellCount = useMemo(() => {
    let count = 0;
    for (const s of compileResult.sheets) {
      for (const c of s.cells) {
        if (!c.is_header && c.mapped_key && c.value.trim()) {
          count += 1;
        }
      }
    }
    return count;
  }, [compileResult.sheets]);

  const { hasAnyUsed: hasAnyAITrack } = summarizeTracksAI(tracks);
  const docCount = Math.max(1, detectedTemplates.length);
  const activeDocLabel =
    uploadedTemplateFilename ||
    detectedTemplates[0]?.filename ||
    'KKIRI 표준 시트';
  const summaryLineText = useMemo(() => {
    const parts: string[] = [];
    if (albumTitle.trim()) parts.push(albumTitle.trim());
    if (quickMeta.artist.trim()) parts.push(quickMeta.artist.trim());
    if (tracks.length > 0) parts.push(`${tracks.length}곡`);
    if (parts.length > 0) {
      return `${parts.join(' · ')} (${filledCellCount}칸 자동 채움)`;
    }
    return `${docCount > 1 ? `${docCount}개 서류` : activeDocLabel} · ${filledCellCount}칸 자동 채움됨`;
  }, [albumTitle, quickMeta.artist, tracks.length, filledCellCount, docCount, activeDocLabel]);

  const stepMeta: Record<
    ConfirmSection,
    { num: string; title: string; kkiriLine: string }
  > = {
    1: {
      num: '1/3',
      title: '앨범 기본 정보',
      kkiriLine: '먼저 앨범명 · 아티스트 · 발매일시가 맞는지 확인하고 [다음]을 누르세요.',
    },
    2: {
      num: '2/3',
      title: '트랙 · 타이틀 · 피처링 · 19금',
      kkiriLine: '곡명, 피처링, ★타이틀곡, 19금 여부를 쓱 확인하고 [다음]으로 넘어가세요.',
    },
    3: {
      num: '3/3',
      title: 'AI · 리스비트 · 최종 점검',
      kkiriLine: '생성형 AI 사용 여부와 리스비트만 체크하면 바로 결과 문서가 나옵니다.',
    },
  };

  const currentGuide = stepMeta[activeSection];

  return (
    <div
      ref={topContainerRef}
      className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5 sm:py-4"
    >
      <div className="w-full space-y-3">
        {/* Compact Top KKIRI Stepper Header */}
        <div className="rounded-xl border border-[#26262E] bg-[#131318] px-4 py-3 shadow-lg">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#22C55E]/55 bg-[#101014] p-1 kkiri-brand-ring">
                <img
                  src="/kkiri-loading.webp"
                  onError={(e) => {
                    e.currentTarget.src = '/assets/kkiri-avatar.jpg';
                  }}
                  alt="KKIRI"
                  className="h-full w-full rounded-md object-contain"
                />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-[#22C55E]/15 px-1.5 py-0.5 font-mono-code text-[10px] font-extrabold text-[#4ADE80]">
                    KKIRI 확인 {currentGuide.num}
                  </span>
                  <span className="truncate text-xs font-extrabold text-[#F1F2F2] sm:text-sm">
                    {currentGuide.kkiriLine}
                  </span>
                </div>
                <p className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[#9AA8BA]">
                  <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                    <CheckCircle2 className="h-3 w-3" />
                    {summaryLineText}
                  </span>
                  {effectiveErrorCount > 0 && (
                    <span className="text-rose-300 font-semibold">
                      · 오류 {effectiveErrorCount}건
                    </span>
                  )}
                  {effectiveErrorCount === 0 && effectiveWarnCount > 0 && (
                    <span className="text-amber-300 font-semibold">
                      · 참고 {effectiveWarnCount}건
                    </span>
                  )}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onGoMaterials}
              className="inline-flex items-center gap-1 rounded-lg border border-[#25252D] bg-[#1A1A20] px-2.5 py-1 text-[11px] font-semibold text-[#D4D4D8] hover:border-[#22C55E]/55 hover:text-white cursor-pointer"
            >
              <ArrowLeft className="h-3 w-3" />
              1단계 자료
            </button>
          </div>

          {/* Sequential Progress Strip (Click 1, 2, or 3 only) */}
          <div className="mt-3 grid grid-cols-3 gap-1.5">
            {([1, 2, 3] as ConfirmSection[]).map((sec) => {
              const isCurrent = activeSection === sec;
              const isDone = visitedSections.has(sec) && sec < activeSection;
              const labels: Record<ConfirmSection, string> = {
                1: '1. 기본정보',
                2: `2. 트랙 (${tracks.length}곡)`,
                3: '3. AI · 권리',
              };
              return (
                <button
                  key={sec}
                  type="button"
                  onClick={() => goSection(sec)}
                  className={`flex items-center justify-center gap-1.5 rounded-lg border px-2 py-1.5 text-xs font-bold transition cursor-pointer ${
                    isCurrent
                      ? 'border-[#22C55E]/70 bg-[#22C55E]/15 text-white shadow-xs'
                      : isDone
                        ? 'border-[#10B981]/35 bg-[#10B981]/10 text-[#6EE7B7] hover:bg-[#10B981]/15'
                        : 'border-[#25252D] bg-[#101014] text-[#A1A1AA] hover:text-white'
                  }`}
                >
                  {isDone ? (
                    <Check className="h-3.5 w-3.5 text-[#10B981]" />
                  ) : (
                    <ShieldCheck
                      className={`h-3.5 w-3.5 ${
                        isCurrent ? 'text-[#22C55E]' : 'text-[#71717A]'
                      }`}
                    />
                  )}
                  <span className="truncate">{labels[sec]}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* AI / Required Missing Alert (Only shown if actually missing or AI failed) */}
        <AnalysisStatusBanner
          missingRequired={missingRequired}
          parseInfo={parseInfo}
          isRetrying={isCompiling}
          onRetry={onRetryAnalysis}
          onGoMaterials={onGoMaterials}
        />

        {/* SINGLE FOCUSED CARD FOR ACTIVE SUB-STEP */}
        <section
          key={activeSection}
          className="rounded-xl border border-[#25252D] bg-[#131318] p-4 shadow-xl transition-all duration-200 sm:p-5"
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#25252D] pb-2.5">
            <div className="flex items-center gap-2.5">
              <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#22C55E] text-xs font-extrabold text-white">
                {activeSection}
              </span>
              <h2 className="text-sm font-extrabold text-[#F1F2F2] sm:text-base">
                {currentGuide.title}
              </h2>
              <span className="inline-flex items-center gap-1 pl-1" aria-label={`카드 ${activeSection} / 3`}>
                {([1, 2, 3] as ConfirmSection[]).map((dot) => (
                  <span
                    key={dot}
                    className={`h-1.5 rounded-full transition-all duration-200 ${
                      dot === activeSection
                        ? 'w-4 bg-[#22C55E]'
                        : dot < activeSection
                          ? 'w-1.5 bg-[#10B981]/70'
                          : 'w-1.5 bg-white/15'
                    }`}
                  />
                ))}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowMemoDrawer((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold transition cursor-pointer ${
                  showMemoDrawer
                    ? 'border-[#22C55E]/60 bg-[#22C55E]/15 text-white'
                    : 'border-[#25252D] bg-[#1A1A20] text-[#D4D4D8] hover:text-white'
                }`}
              >
                <Highlighter className="h-3.5 w-3.5 text-[#34D399]" />
                {showMemoDrawer ? '원문 메모 닫기' : '내 메모 보기'}
              </button>
              <span className="hidden sm:inline-flex items-center gap-1 text-[11px] text-[#A1A1AA]">
                <FileSpreadsheet className="h-3.5 w-3.5 text-[#10B981]" />
                서류 즉시 반영
              </span>
            </div>
          </div>

          {showMemoDrawer && (
            <div className="mb-3 max-h-40 overflow-y-auto rounded-lg border border-[#22C55E]/35 bg-[#101014] p-3 text-xs leading-relaxed text-[#D4D4D8]">
              {renderMemoHighlight()}
            </div>
          )}

          {/* SUB-STEP 1: ALBUM BASIC META */}
          {activeSection === 1 && (
            <QuickMissingMetaCard
              sectionMode="album"
              hideCardChrome
              albumTitle={albumTitle}
              onChangeAlbumTitle={onChangeAlbumTitle}
              meta={quickMeta}
              onChangeMeta={onChangeQuickMeta}
            />
          )}

          {/* SUB-STEP 2: TRACKS / TITLE / FEATURING / EXPLICIT / CREDITS */}
          {activeSection === 2 && (
            <QuickMissingMetaCard
              sectionMode="tracks"
              hideCardChrome
              meta={quickMeta}
              onChangeMeta={onChangeQuickMeta}
              tracks={tracks}
              onToggleTitleTrack={onToggleTitleTrack}
              onToggleExplicit={onToggleExplicit}
              onBulkExplicit={onBulkExplicit}
              onUpdateTrackField={onUpdateTrackField}
            />
          )}

          {/* SUB-STEP 3: YOUTUBE AI + LEASED BEAT + OPTIONAL QA ITEMS */}
          {activeSection === 3 && (
            <div className="space-y-3.5">
              {tracks.length > 0 && (
                <div className="rounded-lg border border-[#25252D] bg-[#101014] p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F1F2F2]">
                      생성형 AI 사용 여부
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={onSetAllTracksNoAI}
                        className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                          !hasAnyAITrack
                            ? 'border-[#10B981]/50 bg-[#10B981]/15 text-[#6EE7B7]'
                            : 'border-[#25252D] bg-[#1A1A20] text-[#D4D4D8] hover:border-[#10B981]/40'
                        }`}
                      >
                        전 트랙 미사용
                      </button>
                      {onBulkSetTracksAI && (
                        <button
                          type="button"
                          onClick={() => onBulkSetTracksAI(true)}
                          className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold cursor-pointer ${
                            hasAnyAITrack &&
                            tracks.every(
                              (t) =>
                                classifyTrackAI(t.ai_disclosure, t.is_instrumental) !==
                                'NONE'
                            )
                              ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                              : 'border-white/12 bg-[#121826] text-[#CBD5E1] hover:border-amber-400/50'
                          }`}
                        >
                          전 트랙 AI 사용
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                    {tracks.map((tr, idx) => {
                      const ai =
                        tr.ai_disclosure ??
                        createDefaultTrackAIDisclosure(tr.is_instrumental, false);
                      const lvl = classifyTrackAI(tr.ai_disclosure, tr.is_instrumental);
                      const used = lvl !== 'NONE';
                      return (
                        <div
                          key={`ai-chk-${tr.track_no}-${idx}`}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-xs ${
                            used
                              ? 'border-amber-400/45 bg-amber-500/[0.08]'
                              : 'border-[#25252D] bg-[#1A1A20]'
                          }`}
                        >
                          <span className="min-w-0 truncate font-medium text-[#F2F6FC]">
                            {tr.track_no}. {tr.title_kr.value || `트랙 ${tr.track_no}`}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onChangeTrackAI(
                                idx,
                                used
                                  ? createDefaultTrackAIDisclosure(
                                      tr.is_instrumental,
                                      false
                                    )
                                  : {
                                      ...ai,
                                      used_ai: true,
                                      composition: 'HUMAN_AND_AI',
                                      arrangement: 'HUMAN_AND_AI',
                                      vocal: tr.is_instrumental ? 'NA' : 'HUMAN_AND_AI',
                                    }
                              )
                            }
                            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-bold transition cursor-pointer ${
                              used
                                ? 'bg-amber-400 text-[#1A1200]'
                                : 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                            }`}
                          >
                            {used ? formatAILevelShort(lvl) : '미사용'}
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  {(() => {
                    const summary = summarizeTracksAI(tracks);
                    if (!summary.hasAnyUsed) return null;
                    const declarationText = buildYoutubeAiDeclaration(
                      albumTitle,
                      quickMeta.artist,
                      summary.overallLevel
                    );
                    return (
                      <div className="mt-3 rounded-lg border border-amber-400/35 bg-amber-500/10 p-3 text-[11.5px] text-amber-100">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 font-bold text-amber-200">
                            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                            <span>AI 음원 유통 컴플라이언스 가드</span>
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(declarationText);
                                toast.success('YouTube AI 선언 문구를 복사했습니다.');
                              } catch {
                                toast.error('클립보드 복사에 실패했습니다.');
                              }
                            }}
                            className="inline-flex items-center gap-1 rounded border border-amber-400/40 bg-[#18181b] px-2 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-[#27272a] cursor-pointer"
                          >
                            <Copy className="h-3 w-3" />
                            <span>YouTube AI 선언 문구 복사</span>
                          </button>
                        </div>
                        <ul className="mt-2 space-y-1 text-[11px] leading-relaxed text-amber-100/90">
                          <li>• Suno·Udio 등 사용 시 <strong>상업적 이용 가능 유료 플랜</strong> 권리 보유 여부를 확인하세요.</li>
                          <li>• 유통사 제출 시 <strong>YouTube Content ID(CID)</strong> 및 <strong>Meta Rights Manager</strong> 등록은 반드시 비활성화하세요.</li>
                        </ul>
                        <pre className="mt-2 whitespace-pre-wrap rounded border border-white/[0.08] bg-[#09090b]/80 p-2 font-mono-code text-[10.5px] leading-relaxed text-zinc-300">
                          {declarationText}
                        </pre>
                      </div>
                    );
                  })()}
                </div>
              )}

              <RiskGatePanel
                riskGates={riskGates}
                onChangeRiskGates={onChangeRiskGates}
              />

              {activeIssueItems.length > 0 ? (
                <div className="rounded-xl border border-amber-400/35 bg-[#0A0E18] p-3">
                  <div className="mb-2 text-xs font-bold text-amber-100">
                    추가 확인 항목 ({activeIssueItems.length})
                  </div>
                  <IssueFixQueue
                    activeItems={activeIssueItems}
                    advisoryItems={advisoryItems}
                    totalSheets={compileResult.sheets.length}
                    targetMarket={targetMarket}
                    selectedIssueKey={selectedIssueKey}
                    onSelectIssue={(item) => {
                      onSelectIssueKey(item.key);
                    }}
                    onApplyFix={onApplyFixFromQueue}
                    onApplyAllForRule={onApplyAllForRule}
                    onDismissIssue={onDismissIssue}
                    onDismissIssueGroup={onDismissIssueGroup}
                    onDismissAdvisory={onDismissAdvisory}
                    hasCoverHandle={hasCoverHandle}
                    hasAudioHandles={hasAudioHandles}
                    onOpenCoverFix={onOpenCoverFix}
                    onOpenAudioFix={onOpenAudioFix}
                    resolvedChanges={resolvedChanges}
                    autoFixes={parseAutoFixes}
                    autoFixedCells={autoFixedCells}
                    onUndoChange={onUndoChange}
                  />
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#10B981]/35 bg-[#10B981]/10 px-3.5 py-2.5 text-xs">
                    <div className="flex items-center gap-2 font-semibold text-[#6EE7B7]">
                      <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22C55E]" />
                      <span>
                        누락·오류 항목 0건 — 모든 필수 항목이 채워졌습니다. 바로 3단계 완성 엑셀을 확인하세요!
                      </span>
                    </div>
                    {advisoryItems.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAdvisoryQueue((v) => !v)}
                        className="shrink-0 rounded-lg border border-[#10B981]/40 bg-[#0d1f18] px-2.5 py-1 text-[11px] font-bold text-[#86EFAC] transition hover:bg-[#10B981]/20 cursor-pointer"
                      >
                        {showAdvisoryQueue
                          ? '참고 제안 닫기'
                          : `참고 제안 ${advisoryItems.length}건 보기`}
                      </button>
                    )}
                  </div>
                  {advisoryItems.length > 0 && showAdvisoryQueue && (
                    <div className="rounded-xl border border-white/10 bg-[#0A0E18] p-3">
                      <IssueFixQueue
                        activeItems={activeIssueItems}
                        advisoryItems={advisoryItems}
                        totalSheets={compileResult.sheets.length}
                        targetMarket={targetMarket}
                        selectedIssueKey={selectedIssueKey}
                        onSelectIssue={(item) => {
                          onSelectIssueKey(item.key);
                        }}
                        onApplyFix={onApplyFixFromQueue}
                        onApplyAllForRule={onApplyAllForRule}
                        onDismissIssue={onDismissIssue}
                        onDismissIssueGroup={onDismissIssueGroup}
                        onDismissAdvisory={onDismissAdvisory}
                        hasCoverHandle={hasCoverHandle}
                        hasAudioHandles={hasAudioHandles}
                        onOpenCoverFix={onOpenCoverFix}
                        onOpenAudioFix={onOpenAudioFix}
                        resolvedChanges={resolvedChanges}
                        autoFixes={parseAutoFixes}
                        autoFixedCells={autoFixedCells}
                        onUndoChange={onUndoChange}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* SINGLE CLEAR FOOTER NAVIGATION */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-2 border-t border-[#25252D] pt-4">
            <div>
              {activeSection > 1 && (
                <button
                  type="button"
                  onClick={() => goSection((activeSection - 1) as ConfirmSection)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#1A1A20] px-3.5 py-2 text-xs font-semibold text-[#D4D4D8] hover:border-[#22C55E]/55 hover:text-white cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  이전 단계
                </button>
              )}
            </div>

            <div className="flex items-center gap-2">
              {activeSection < 3 ? (
                <button
                  type="button"
                  onClick={() => goSection((activeSection + 1) as ConfirmSection)}
                  className="kkiri-gradient-btn inline-flex items-center gap-1.5 rounded-xl px-5 py-2 text-xs font-extrabold cursor-pointer"
                >
                  {activeSection === 1
                    ? '다음: 트랙 · 피처링 확인'
                    : '다음: AI · 리스비트 확인'}
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => onGoResult('sheet')}
                  className="kkiri-gradient-btn inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs font-extrabold cursor-pointer sm:text-sm"
                >
                  <ClipboardCheck className="h-4 w-4" />
                  확인 완료 · 최종 결과 보기 (3단계)
                  <ArrowRight className="h-4 w-4" />
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
