import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ClipboardList,
  FileSpreadsheet,
  FileText,
  Highlighter,
  X,
} from 'lucide-react';
import type {
  CompileSheetResponse,
  ProvenanceSpan,
  TrackAIDisclosure,
  TrackMetadata,
} from '../types/release';
import type { DetectedTemplateItem } from '../utils/fileClassifier';
import { DocxLivePreview } from './DocxLivePreview';
import { getIssueKey, type UnifiedIssueItem } from './IssueFixQueue';
import { KkiriStepCheckpoint, type KkiriCheckpointItem } from './KkiriStepCheckpoint';
import { WebPortalCopyCards } from './WebPortalCopyCards';

interface Step3ResultWorkspaceProps {
  compileResult: CompileSheetResponse;
  missingRequired: string[];
  effectiveErrorCount: number;
  effectiveWarnCount: number;
  activeIssueItems: UnifiedIssueItem[];
  isCompiling: boolean;
  rightTab: 'sheet' | 'portal';
  onChangeRightTab: (tab: 'sheet' | 'portal') => void;
  onGoConfirm: () => void;
  onGoExport: () => void;

  detectedTemplates: DetectedTemplateItem[];
  uploadedTemplateFilename: string | null;
  cellOverrides: Record<string, string>;
  cellOverridesByTemplate: Record<string, Record<string, string>>;
  onSwitchActiveTemplate: (tmpl: DetectedTemplateItem) => void;

  savedExportDirName: string | null;
  onChangeExportDir: () => void;

  audioCount: number;
  hasCover: boolean;
  lyricsCount: number;
  tracks: TrackMetadata[];
  onChangeTrackAI: (trackIndex: number, next: TrackAIDisclosure) => void;
  onSetAllTracksNoAI: () => void;

  selectedCellRef: string | null;
  dismissedKeys: Set<string>;
  onSelectIssueKey: (key: string | null) => void;
  onChangeSelectedCellRef: (ref: string | null) => void;
  onChangeHighlightedSpan: (span: ProvenanceSpan | null) => void;
  onApplyCellOverride: (cellRef: string, value: string) => void;
  onJumpToIssue?: (item: UnifiedIssueItem) => void;
  renderSpreadsheetGrid: () => ReactNode;
  renderMemoHighlight: () => ReactNode;
}

export function Step3ResultWorkspace({
  compileResult,
  missingRequired,
  effectiveErrorCount,
  effectiveWarnCount,
  activeIssueItems,
  isCompiling,
  rightTab,
  onChangeRightTab,
  onGoConfirm,
  onGoExport,
  detectedTemplates,
  uploadedTemplateFilename,
  cellOverrides,
  cellOverridesByTemplate,
  onSwitchActiveTemplate,
  savedExportDirName,
  onChangeExportDir,
  audioCount,
  hasCover,
  lyricsCount,
  tracks,
  onChangeTrackAI,
  onSetAllTracksNoAI,
  selectedCellRef,
  dismissedKeys,
  onSelectIssueKey,
  onChangeSelectedCellRef,
  onChangeHighlightedSpan,
  onApplyCellOverride,
  onJumpToIssue,
  renderSpreadsheetGrid,
  renderMemoHighlight,
}: Step3ResultWorkspaceProps) {
  const [showMemoDrawer, setShowMemoDrawer] = useState(false);
  const [showPreExportModal, setShowPreExportModal] = useState(false);
  const topContainerRef = useRef<HTMLDivElement | null>(null);

  const hasUnresolvedIssues =
    missingRequired.length > 0 ||
    effectiveErrorCount > 0 ||
    effectiveWarnCount > 0 ||
    activeIssueItems.length > 0;

  const handleRequestGoExport = () => {
    if (!hasUnresolvedIssues) {
      onGoExport();
      return;
    }
    setShowPreExportModal(true);
  };

  useEffect(() => {
    topContainerRef.current?.scrollTo({ top: 0 });
    window.scrollTo({ top: 0 });
  }, []);

  const checkpointItems: KkiriCheckpointItem[] = [
    {
      id: 'docs',
      label: '완성 문서',
      statusText:
        detectedTemplates.length > 0
          ? `${detectedTemplates.length}개 양식 생성됨`
          : '표준 시트 1개 생성됨',
      tone: 'ready',
    },
    {
      id: 'qa',
      label: '검수 상태',
      statusText:
        missingRequired.length > 0
          ? `필수 ${missingRequired.length}개 비어있음`
          : effectiveErrorCount > 0
            ? `오류 ${effectiveErrorCount}건 남음`
            : effectiveWarnCount > 0
              ? `참고 ${effectiveWarnCount}건 · 출고 가능`
              : '오류 0건 · 출고 가능',
      tone:
        missingRequired.length > 0 || effectiveErrorCount > 0
          ? 'danger'
          : effectiveWarnCount > 0
            ? 'attention'
            : 'ready',
      onClick:
        missingRequired.length > 0 || effectiveErrorCount > 0 ? onGoConfirm : undefined,
      title: '2단계로 돌아가서 바로 보완하기',
    },
    {
      id: 'package',
      label: '첨부 자료',
      statusText: `음원 ${audioCount}곡 · 커버 ${hasCover ? 'O' : 'X'}${
        lyricsCount > 0 ? ` · 가사 ${lyricsCount}곡` : ''
      }`,
      tone: audioCount > 0 && hasCover ? 'ready' : 'neutral',
    },
    {
      id: 'folder',
      label: '저장 폴더',
      statusText: savedExportDirName ? savedExportDirName : '저장 시 선택',
      tone: savedExportDirName ? 'ready' : 'neutral',
      onClick: savedExportDirName ? onChangeExportDir : undefined,
      title: savedExportDirName ? '클릭하여 저장 폴더 변경' : undefined,
    },
  ];

  const overallTone =
    missingRequired.length > 0 || effectiveErrorCount > 0
      ? 'danger'
      : effectiveWarnCount > 0
        ? 'attention'
        : 'ready';

  const headline =
    missingRequired.length > 0 || effectiveErrorCount > 0
      ? '출고 전에 확인이 필요한 항목이 남아 있습니다'
      : '모든 발매 서류와 웹 등록 자료가 완성되었습니다!';

  const subtext =
    missingRequired.length > 0 || effectiveErrorCount > 0
      ? '빨간 항목을 눌러 2단계에서 고치거나, 아래 시트에서 셀을 직접 수정한 뒤 다음 단계로 넘어가세요.'
      : '아래 완성본을 눈으로 한 번 훑어본 뒤 [다음: 발매 폴더 저장]을 눌러 원하는 위치에 한 번에 저장하세요.';

  return (
    <div ref={topContainerRef} className="flex min-h-0 flex-1 flex-col gap-2.5 px-3 py-2.5 sm:px-4">
      {/* Stage 3 KKIRI Pre-Ship Checkpoint */}
      <KkiriStepCheckpoint
        stepLabel="3단계 문서 확인"
        headline={headline}
        subtext={subtext}
        overallTone={overallTone}
        items={checkpointItems}
        secondaryAction={{
          label: '2단계 확인으로 돌아가기',
          onClick: onGoConfirm,
          back: true,
        }}
        primaryAction={{
          label: '다음: 발매 폴더 저장',
          onClick: handleRequestGoExport,
        }}
      />

      {/* Deliverable Package Summary & Output View Tabs */}
      <section className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0F1420] p-2.5">
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/8 pb-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => onChangeRightTab('sheet')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                rightTab === 'sheet'
                  ? 'border border-[#22C55E]/60 bg-[#22C55E]/15 text-white'
                  : 'border border-[#25252D] bg-[#1A1A20] text-[#A1A1AA] hover:text-[#F1F2F2]'
              }`}
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              {compileResult.file_format === 'docx'
                ? '완성 계약서 확인 · 수정'
                : '완성 엑셀 확인 · 미세 수정'}
            </button>

            <button
              type="button"
              onClick={() => onChangeRightTab('portal')}
              title="국내·해외 웹 유통사 등록 폼 입력용 1클릭 복사 카드"
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer ${
                rightTab === 'portal'
                  ? 'border border-[#22C55E]/60 bg-[#22C55E]/15 text-white'
                  : 'border border-[#25252D] bg-[#1A1A20] text-[#A1A1AA] hover:text-[#F1F2F2]'
              }`}
            >
              <ClipboardList className="h-3.5 w-3.5" />
              웹 유통사 1클릭 복사
              <span
                className={`ml-0.5 rounded-full px-1.5 py-0.5 text-[10px] ${
                  rightTab === 'portal'
                    ? 'bg-white/20 text-white'
                    : 'bg-emerald-500/15 text-emerald-300'
                }`}
              >
                {compileResult.web_portal_cards.cards.length}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Multi-template switcher */}
            {rightTab === 'sheet' && detectedTemplates.length >= 2 && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-[#26262E] bg-[#131318] p-1">
                <span className="px-2 text-[11px] font-bold text-[#A1A1AA]">
                  문서 전환 ({detectedTemplates.length})
                </span>
                {detectedTemplates.map((tmpl) => {
                  const isCurrent = uploadedTemplateFilename === tmpl.filename;
                  const editedCount = isCurrent
                    ? Object.keys(cellOverrides).length
                    : Object.keys(cellOverridesByTemplate[tmpl.filename] || {}).length;
                  return (
                    <button
                      key={`${tmpl.relativePath}-${tmpl.filename}`}
                      type="button"
                      disabled={isCompiling}
                      onClick={() => onSwitchActiveTemplate(tmpl)}
                      title={
                        editedCount > 0
                          ? `${tmpl.filename} (수동 수정 ${editedCount}건 반영됨)`
                          : tmpl.filename
                      }
                      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
                        isCurrent
                          ? 'bg-[#22C55E] text-white shadow-sm ring-1 ring-white/20'
                          : 'border border-[#25252D] bg-[#1A1A20] text-[#D4D4D8] hover:border-[#22C55E]/55 hover:bg-[#27272C] hover:text-white'
                      }`}
                    >
                      {tmpl.format === 'docx' ? (
                        <FileText
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isCurrent ? 'text-white' : 'text-sky-400'
                          }`}
                        />
                      ) : (
                        <FileSpreadsheet
                          className={`h-3.5 w-3.5 shrink-0 ${
                            isCurrent ? 'text-white' : 'text-[#34D399]'
                          }`}
                        />
                      )}
                      <span className="max-w-[200px] truncate">{tmpl.filename}</span>
                      {editedCount > 0 && (
                        <span
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                            isCurrent ? 'bg-white' : 'bg-[#22C55E]'
                          }`}
                          aria-label="수정됨"
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            {rightTab === 'sheet' && (
              <button
                type="button"
                onClick={() => setShowMemoDrawer((v) => !v)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition cursor-pointer ${
                  showMemoDrawer
                    ? 'border-[#22C55E]/60 bg-[#22C55E]/15 text-white'
                    : 'border-[#25252D] bg-[#1A1A20] text-[#D4D4D8] hover:text-white'
                }`}
              >
                <Highlighter className="h-3.5 w-3.5 text-[#34D399]" />
                원문 대조
              </button>
            )}
          </div>
        </div>

        {/* Main Result Grid + Optional Side Provenance Memo Drawer */}
        <div className="flex min-h-0 flex-1 gap-3 overflow-hidden">
          {showMemoDrawer && rightTab === 'sheet' && (
            <aside className="hidden md:flex w-72 shrink-0 flex-col rounded-xl border border-[#25252D] bg-[#131318] p-3 overflow-hidden">
              <div className="mb-2 flex items-center justify-between border-b border-[#25252D] pb-1.5">
                <span className="text-xs font-bold text-[#F1F2F2]">원문 메모 대조</span>
                <button
                  type="button"
                  onClick={() => setShowMemoDrawer(false)}
                  className="rounded p-0.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mb-2 text-[11px] text-[#A1A1AA]">
                엑셀 셀을 클릭하면 추출된 원본 구절에 형광펜이 표시됩니다.
              </p>
              <div className="min-h-0 flex-1 overflow-y-auto rounded-lg border border-[#25252D] bg-[#101014] p-2.5 text-xs leading-relaxed text-[#D4D4D8]">
                {renderMemoHighlight()}
              </div>
            </aside>
          )}

          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {rightTab === 'sheet' &&
              (compileResult.file_format === 'docx' ? (
                <DocxLivePreview
                  patchedDocxBase64={compileResult.patched_docx_base64}
                  compileResult={compileResult}
                  onApplyCellOverride={onApplyCellOverride}
                  onSelectCell={(c) => {
                    onChangeSelectedCellRef(c ? c.ref : null);
                    if (c?.issue && !dismissedKeys.has(getIssueKey(c.issue))) {
                      onSelectIssueKey(getIssueKey(c.issue));
                    } else if (c?.provenance) {
                      onChangeHighlightedSpan(c.provenance);
                    }
                  }}
                  selectedCellRef={selectedCellRef}
                  isCompiling={isCompiling}
                />
              ) : (
                renderSpreadsheetGrid()
              ))}

            {rightTab === 'portal' && (
              <WebPortalCopyCards
                cards={compileResult.web_portal_cards.cards}
                tracks={tracks}
                onChangeTrackAI={onChangeTrackAI}
                onSetAllTracksNoAI={onSetAllTracksNoAI}
              />
            )}
          </div>
        </div>
      </section>

      {/* Mobile Bottom Navigation */}
      <div className="flex sm:hidden justify-between gap-2">
        <button
          type="button"
          onClick={onGoConfirm}
          className="inline-flex items-center gap-1 rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-2 text-xs font-semibold text-[#D4D4D8]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          2단계 확인
        </button>
        <button
          type="button"
          onClick={handleRequestGoExport}
          className="kkiri-gradient-btn inline-flex items-center gap-1 rounded-xl px-4 py-2 text-xs font-extrabold"
        >
          발매 폴더 저장
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Pre-Export Red/Yellow Issue Review Modal */}
      {showPreExportModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="정리되지 않은 항목 확인"
          className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
        >
          <div
            className={`w-full max-w-xl rounded-2xl border bg-[#11151d] p-5 shadow-2xl ${
              missingRequired.length > 0 || effectiveErrorCount > 0
                ? 'border-rose-500/45'
                : 'border-amber-400/45'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle
                  className={`mt-0.5 h-5 w-5 shrink-0 ${
                    missingRequired.length > 0 || effectiveErrorCount > 0
                      ? 'text-rose-400'
                      : 'text-amber-300'
                  }`}
                />
                <div>
                  <h3 className="text-sm font-extrabold text-white sm:text-base">
                    아직 정리되지 않은 항목이 남아 있습니다
                  </h3>
                  <p className="mt-1 text-xs text-zinc-400">
                    {missingRequired.length > 0 ? `필수 누락 ${missingRequired.length}건` : null}
                    {missingRequired.length > 0 && (effectiveErrorCount > 0 || effectiveWarnCount > 0) ? ' · ' : null}
                    {effectiveErrorCount > 0 ? `오류(빨강) ${effectiveErrorCount}건` : null}
                    {effectiveErrorCount > 0 && effectiveWarnCount > 0 ? ' · ' : null}
                    {effectiveWarnCount > 0 ? `확인 필요(노랑) ${effectiveWarnCount}건` : null}
                    {missingRequired.length === 0 && effectiveErrorCount === 0 && effectiveWarnCount === 0
                      ? `확인 항목 ${activeIssueItems.length}건`
                      : null}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowPreExportModal(false)}
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-white/10 hover:text-white cursor-pointer"
                aria-label="닫기"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {missingRequired.length > 0 && (
              <div className="mt-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                <span className="font-bold">비어 있는 필수 정보:</span>{' '}
                {missingRequired.join(', ')}
              </div>
            )}

            {activeIssueItems.length > 0 && (
              <div className="mt-3 max-h-[280px] space-y-2 overflow-y-auto pr-0.5">
                {activeIssueItems.slice(0, 6).map((item) => {
                  const isError = item.issue.severity === 'ERROR';
                  const cellRef = item.cell?.ref || item.navCell?.ref || '';
                  return (
                    <div
                      key={item.key}
                      className={`flex items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-xs ${
                        isError
                          ? 'border-rose-500/30 bg-rose-500/[0.06]'
                          : 'border-amber-400/25 bg-amber-500/[0.05]'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              isError ? 'bg-rose-500' : 'bg-amber-400'
                            }`}
                          />
                          {cellRef && (
                            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono-code text-[10px] font-bold text-zinc-100">
                              {cellRef}
                            </span>
                          )}
                          <span className="truncate font-bold text-zinc-100">
                            {item.targetLabel}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-zinc-400">
                          {item.actionHint || item.issue.message}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setShowPreExportModal(false);
                          onJumpToIssue?.(item);
                        }}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/15 bg-[#1a1f2b] px-2.5 py-1.5 text-[11px] font-bold text-white transition hover:border-[#22C55E]/60 hover:text-[#86EFAC] cursor-pointer"
                      >
                        바로 보기 →
                      </button>
                    </div>
                  );
                })}
                {activeIssueItems.length > 6 && (
                  <p className="pt-0.5 text-center text-[11px] text-zinc-500">
                    외 {activeIssueItems.length - 6}건 더 있습니다.
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-wrap items-center justify-end gap-2 border-t border-white/8 pt-3.5">
              <button
                type="button"
                onClick={() => {
                  setShowPreExportModal(false);
                  onGoExport();
                }}
                className="rounded-lg border border-white/15 bg-[#181d27] px-3.5 py-2 text-xs font-semibold text-zinc-300 transition hover:text-white cursor-pointer"
              >
                그래도 폴더 저장하기
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowPreExportModal(false);
                  if (activeIssueItems[0] && onJumpToIssue) {
                    onJumpToIssue(activeIssueItems[0]);
                  } else {
                    onGoConfirm();
                  }
                }}
                className="kkiri-gradient-btn inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-extrabold cursor-pointer"
              >
                첫 항목 바로 수정하기
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
