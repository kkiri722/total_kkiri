import { useEffect, useMemo, useState, type ComponentType } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarCheck2,
  CheckCircle2,
  ExternalLink,
  FolderArchive,
  Headphones,
  History,
  LogIn,
  LogOut,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../shared/auth/AuthContext';
import { KkiriShellIcon } from '../../shared/components/KkiriShellIcon';
import { extractMetrics, HISTORY_STORAGE_KEY } from '../studio/utils/historyGrowth';
import { resolveApiUrl } from '../release/api/client';
import { listVaultItems, type VaultReleaseRecord } from '../release/utils/releaseVaultDb';
import {
  listRecentTemplates,
  type RecentTemplateRecord,
} from '../release/utils/recentTemplatesDb';

type MyPageTabId = 'shells' | 'history' | 'vault' | 'policy';

interface LocalHistoryItem {
  id: string;
  dateLabel?: string;
  timestamp?: string;
  data?: {
    file_name?: string;
    detected_genre?: string;
    genre?: string;
  };
}

const MYPAGE_TABS: Array<{
  id: MyPageTabId;
  label: string;
  desc: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'shells', label: '1. 출석 · 조개', desc: '일일 패스 · 300 Cap', icon: KkiriShellIcon },
  { id: 'history', label: '2. 내 분석 기록', desc: '스튜디오 로컬 이력', icon: History },
  { id: 'vault', label: '3. 릴리즈 보관함', desc: '저장된 유통 프로젝트', icon: FolderArchive },
  { id: 'policy', label: '4. 계정 · 정책', desc: '약관 · 개인정보 · 운영', icon: ShieldCheck },
];

function loadLocalStudioHistory(): LocalHistoryItem[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    return raw.filter((item) => item && item.data);
  } catch {
    return [];
  }
}

interface DailyQuizQuestion {
  id: string;
  category: string;
  prompt: string;
  options: string[];
}

interface DailyQuizResultItem {
  question_id: string;
  is_correct: boolean;
  correct_index: number;
  explanation: string;
}

interface DailyQuizGradeResponse {
  kst_date: string;
  correct_count: number;
  total: number;
  passed: boolean;
  results: DailyQuizResultItem[];
}

export function MyPageView() {
  const navigate = useNavigate();
  const { user, walletTokens, openAuthModal, requestSignOut } = useAuth();
  const [activeTab, setActiveTab] = useState<MyPageTabId>('shells');
  const [checkedInToday, setCheckedInToday] = useState(() => {
    try {
      const kstDay = new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);
      return localStorage.getItem(`kkiri_daily_quiz_done_${kstDay}`) === '1';
    } catch {
      return false;
    }
  });
  const [vaultItems, setVaultItems] = useState<VaultReleaseRecord[]>([]);
  const [recentTemplates, setRecentTemplates] = useState<RecentTemplateRecord[]>([]);
  const studioHistory = useMemo(() => loadLocalStudioHistory(), []);

  const [quizLoading, setQuizLoading] = useState(false);
  const [quizDate, setQuizDate] = useState('');
  const [quizQuestions, setQuizQuestions] = useState<DailyQuizQuestion[]>([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizGrade, setQuizGrade] = useState<DailyQuizGradeResponse | null>(null);
  const [quizSubmitting, setQuizSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void Promise.all([listVaultItems(), listRecentTemplates()]).then(([vaults, tpls]) => {
      if (!active) return;
      setVaultItems(vaults);
      setRecentTemplates(tpls);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleStartDailyQuiz = async () => {
    setQuizLoading(true);
    setQuizGrade(null);
    setQuizAnswers({});
    try {
      const res = await fetch(resolveApiUrl('/api/hub/daily-quiz'));
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as {
        kst_date: string;
        questions: DailyQuizQuestion[];
      };
      setQuizDate(data.kst_date);
      setQuizQuestions(data.questions || []);
    } catch {
      toast.error('오늘의 퀴즈를 불러오지 못했습니다. 백엔드(8000)가 실행 중인지 확인해 주세요.');
    } finally {
      setQuizLoading(false);
    }
  };

  const handleSubmitDailyQuiz = async () => {
    if (quizQuestions.length === 0) return;
    const unanswered = quizQuestions.some((q) => quizAnswers[q.id] === undefined);
    if (unanswered) {
      toast.warning('3문항 모두 보기를 선택해 주세요.');
      return;
    }
    setQuizSubmitting(true);
    try {
      const res = await fetch(resolveApiUrl('/api/hub/daily-quiz/submit'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          answers: quizQuestions.map((q) => ({
            question_id: q.id,
            selected_index: quizAnswers[q.id],
          })),
        }),
      });
      if (!res.ok) {
        const txt = await res.text();
        throw new Error(txt || `HTTP ${res.status}`);
      }
      const graded = (await res.json()) as DailyQuizGradeResponse;
      setQuizGrade(graded);
      if (graded.passed) {
        setCheckedInToday(true);
        try {
          localStorage.setItem(`kkiri_daily_quiz_done_${graded.kst_date}`, '1');
        } catch {
          /* ignore */
        }
        toast.success(`데일리 워밍업 통과! (${graded.correct_count}/${graded.total} 정답)`);
      } else {
        toast.info(`${graded.correct_count}/${graded.total} 정답 — 해설을 확인하고 다시 도전해 보세요.`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '채점 중 오류가 발생했습니다.');
    } finally {
      setQuizSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-52px)] w-full max-w-[1600px] flex-1 flex-col px-3 pb-4 pt-4 sm:px-5">
      {/* Folder-Tab Strip (Matches Release Workspace Grammar) */}
      <nav
        aria-label="마이페이지 탭"
        className="relative z-10 -mb-px flex flex-wrap items-end gap-1 px-0.5"
      >
        {MYPAGE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.id === activeTab;
          const badge =
            tab.id === 'history'
              ? studioHistory.length
              : tab.id === 'vault'
                ? vaultItems.length + recentTemplates.length
                : null;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`group relative flex items-center gap-2 rounded-t-xl border border-b-0 px-3.5 py-2 text-left transition ${
                isActive
                  ? 'z-10 border-[#2A2A32] border-t-2 border-t-[#1ed760] bg-[#101014] pb-2.5 text-[#F4F4F5]'
                  : 'cursor-pointer border-[#2A2A30] bg-[#131316] text-[#9E9EA8] hover:border-[#2A2A32] hover:text-[#F1F2F2]'
              }`}
            >
              <span
                className={`flex h-4 w-4 items-center justify-center rounded ${
                  isActive ? 'bg-[#1ed760] text-[#09090b]' : 'bg-[#242429] text-[#8E8E98]'
                }`}
              >
                <Icon className="h-2.5 w-2.5" strokeWidth={2} />
              </span>
              <div className="flex items-baseline gap-1.5">
                <span className="text-xs font-bold tracking-tight">{tab.label}</span>
                <span className="font-mono-code hidden text-[10px] text-zinc-500 lg:inline">
                  {tab.desc}
                </span>
              </div>
              {badge !== null && badge > 0 && (
                <span className="font-mono-code rounded bg-[#18181b] px-1.5 py-0.5 text-[10px] text-zinc-300">
                  {badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Attached Workspace Frame */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl rounded-tl-none border border-[#25252D] bg-[#101014] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.4)] sm:p-6">
        {activeTab === 'shells' && (
          <div className="space-y-5">
            <div className="border-b border-white/[0.08] pb-4">
              <h2 className="text-[16px] font-semibold text-zinc-100">
                출석제 조개 & 일일 패스 정책
              </h2>
              <p className="mt-1 text-[12.5px] text-zinc-400">
                유료 결제 없이 매일 리셋되는 일일 패스와 출석·피드백 조개(최대 300 Cap)로 운영됩니다. (통합 로그인 및 서버 원장 연동은 Step 3 예정)
              </p>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-4">
                <div className="flex items-center justify-between text-[12px] text-zinc-400">
                  <span>일일 패스 (Daily Pass)</span>
                  <span className="font-mono-code rounded bg-[#18181b] px-2 py-0.5 text-[10.5px] text-[#1ed760]">
                    KST 00:00 리셋
                  </span>
                </div>
                <div className="mt-2 text-[18px] font-semibold text-zinc-100">당일 소멸 무료 패스</div>
                <p className="mt-2 text-[12px] leading-relaxed text-zinc-400">
                  1곡 DSP 계측·라임 체커·릴리즈 로컬 검수 무제한 / 마스터링 프리뷰 일 3회 · Deep Coach 일 1회
                </p>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-4">
                <div className="flex items-center justify-between text-[12px] text-zinc-400">
                  <span>누적 조개 (Shells)</span>
                  <KkiriShellIcon className="h-4 w-4 text-[#1ed760]" strokeWidth={1.75} />
                </div>
                {user ? (
                  <div className="font-mono-code mt-2 text-[22px] font-semibold text-zinc-100">
                    {walletTokens ?? 0} <span className="text-[12px] text-zinc-500">/ 300 Cap</span>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={openAuthModal}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-semibold text-[#09090b] transition hover:brightness-105"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    <span>KKIRI 통합 계정으로 로그인</span>
                  </button>
                )}
                <p className="mt-2 text-[12px] leading-relaxed text-zinc-400">
                  현금 구매·환불·양도가 불가한 단일 서비스 내 무상 활동 포인트입니다.
                </p>
              </div>

              <div className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-4">
                <div>
                  <div className="flex items-center justify-between text-[12px] text-zinc-400">
                    <span>출석 체크 · 연속 보너스</span>
                    <CalendarCheck2 className="h-4 w-4 text-zinc-400" strokeWidth={1.7} />
                  </div>
                  <p className="mt-2 text-[12px] text-zinc-400">
                    일일 출석(+10) 및 3·7·14·30일 연속 마일스톤(+20/+50/+100/+200)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleStartDailyQuiz()}
                  disabled={quizLoading}
                  className="mt-4 w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[12.5px] font-medium text-zinc-200 transition hover:border-[#1ed760]/40 disabled:opacity-60"
                >
                  {checkedInToday
                    ? '오늘 워밍업 완료 (다시 풀기)'
                    : quizLoading
                      ? '문항 불러오는 중...'
                      : '3분 워밍업으로 오늘 출석 인증'}
                </button>
              </div>
            </div>

            <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-[14px] font-semibold text-zinc-100">
                    <Headphones className="h-4 w-4 text-[#1ed760]" strokeWidth={1.7} />
                    <span>3분 데일리 차트·청음 워밍업 (Zero-API)</span>
                    {quizDate && (
                      <span className="font-mono-code rounded bg-[#18181b] px-2 py-0.5 text-[10.5px] text-zinc-400">
                        {quizDate}
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[12.5px] text-zinc-400">
                    외부 AI API 비용 없이 차트 기준·마스터링·유통 규격 3문항 중 2문항 이상 맞히면 오늘 출석 워밍업이 인증됩니다.
                  </p>
                </div>

                {quizQuestions.length === 0 && (
                  <button
                    type="button"
                    onClick={() => void handleStartDailyQuiz()}
                    disabled={quizLoading}
                    className="rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:opacity-60"
                  >
                    {quizLoading ? '불러오는 중...' : '오늘의 3문항 시작하기'}
                  </button>
                )}
              </div>

              {quizQuestions.length > 0 && (
                <div className="mt-4 space-y-4 border-t border-white/[0.08] pt-4">
                  {quizQuestions.map((q, qIdx) => {
                    const gradedItem = quizGrade?.results.find((r) => r.question_id === q.id);
                    return (
                      <div
                        key={q.id}
                        className="rounded-lg border border-white/[0.08] bg-[#18181b] p-4"
                      >
                        <div className="flex items-center gap-2 text-[11.5px] text-zinc-400">
                          <span className="font-mono-code rounded bg-[#111114] px-1.5 py-0.5 text-[#1ed760]">
                            Q{qIdx + 1} · {q.category}
                          </span>
                        </div>
                        <p className="mt-2 text-[13px] font-medium text-zinc-100">{q.prompt}</p>
                        <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {q.options.map((opt, optIdx) => {
                            const selected = quizAnswers[q.id] === optIdx;
                            const isCorrectOpt = gradedItem?.correct_index === optIdx;
                            let cls =
                              'border-white/[0.08] bg-[#111114] text-zinc-300 hover:border-white/[0.18]';
                            if (gradedItem) {
                              if (isCorrectOpt) {
                                cls = 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]';
                              } else if (selected && !gradedItem.is_correct) {
                                cls = 'border-red-500/50 bg-red-500/10 text-red-300';
                              }
                            } else if (selected) {
                              cls = 'border-[#1ed760]/70 bg-[#1ed760]/12 text-zinc-100';
                            }
                            return (
                              <button
                                key={opt}
                                type="button"
                                disabled={Boolean(quizGrade)}
                                onClick={() =>
                                  setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                                }
                                className={`rounded-lg border px-3 py-2 text-left text-[12.5px] transition ${cls}`}
                              >
                                {opt}
                              </button>
                            );
                          })}
                        </div>
                        {gradedItem && (
                          <div className="mt-2.5 flex items-start gap-2 rounded-md border border-white/[0.06] bg-[#111114] px-3 py-2 text-[11.5px] text-zinc-300">
                            {gradedItem.is_correct ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
                            ) : (
                              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-red-400" />
                            )}
                            <span>{gradedItem.explanation}</span>
                          </div>
                        )}
                      </div>
                    );
                  })}

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    {quizGrade ? (
                      <div className="text-[13px] font-semibold text-zinc-100">
                        결과: {quizGrade.correct_count}/{quizGrade.total} 정답{' '}
                        <span className={quizGrade.passed ? 'text-[#1ed760]' : 'text-amber-300'}>
                          ({quizGrade.passed ? '출석 워밍업 인증됨' : '2문항 이상 정답 필요'})
                        </span>
                      </div>
                    ) : (
                      <span className="text-[12px] text-zinc-500">
                        3문항 선택 후 채점하기를 눌러주세요.
                      </span>
                    )}

                    <div className="flex items-center gap-2">
                      {!quizGrade ? (
                        <button
                          type="button"
                          onClick={() => void handleSubmitDailyQuiz()}
                          disabled={quizSubmitting}
                          className="rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:opacity-60"
                        >
                          {quizSubmitting ? '채점 중...' : '답안 제출 및 채점'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void handleStartDailyQuiz()}
                          className="rounded-lg border border-white/[0.12] bg-[#18181b] px-3.5 py-2 text-[12.5px] font-medium text-zinc-200 hover:bg-[#27272a]"
                        >
                          다시 풀기
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'history' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div>
                <h2 className="text-[16px] font-semibold text-zinc-100">내 스튜디오 분석 기록</h2>
                <p className="mt-1 text-[12.5px] text-zinc-400">
                  현재 브라우저(`localStorage`)에 저장된 실제 스튜디오 분석 결과 목록입니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/studio')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b]"
              >
                <span>스튜디오 열기</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {studioHistory.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#141418] px-6 py-12 text-center text-[13px] text-zinc-400">
                이 브라우저에 저장된 스튜디오 분석 기록이 아직 없습니다.
              </div>
            ) : (
              <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#141418]">
                {studioHistory.map((item) => {
                  const m = extractMetrics(item.data || {});
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[13px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-medium text-zinc-100">
                          {item.data?.file_name || 'Untitled Track'}
                        </div>
                        <div className="text-[11.5px] text-zinc-500">
                          {item.dateLabel || item.timestamp || '최근'} ·{' '}
                          {item.data?.detected_genre || item.data?.genre || 'unknown'}
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-[12px]">
                        <span className="font-mono-code text-zinc-400">
                          {m.integratedLufs !== null ? `${m.integratedLufs} LUFS` : `${m.loudness} dB`}
                        </span>
                        <span className="font-mono-code rounded border border-white/[0.08] bg-[#18181b] px-2 py-0.5 text-[#1ed760]">
                          {m.overall}점
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'vault' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div>
                <h2 className="text-[16px] font-semibold text-zinc-100">릴리즈 보관함 & 최근 양식</h2>
                <p className="mt-1 text-[12.5px] text-zinc-400">
                  브라우저 IndexedDB에 로컬 저장된 실제 발매 프로젝트와 유통사 양식 목록입니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => navigate('/release')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b]"
              >
                <span>릴리즈 워크스페이스 열기</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {vaultItems.length === 0 && recentTemplates.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#141418] px-6 py-12 text-center text-[13px] text-zinc-400">
                저장된 릴리즈 프로젝트나 최근 사용한 유통사 양식이 아직 없습니다.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-zinc-400">
                    저장된 발매 프로젝트 ({vaultItems.length})
                  </div>
                  <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#141418]">
                    {vaultItems.length === 0 ? (
                      <div className="px-4 py-6 text-[12.5px] text-zinc-500">없음</div>
                    ) : (
                      vaultItems.map((v) => (
                        <div key={v.id} className="flex items-center justify-between px-4 py-3 text-[12.5px]">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-zinc-100">
                              {v.albumTitle || '제목 미지정'} — {v.artistName || '아티스트 미지정'}
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              트랙 {v.trackCount}곡 · {v.templateFilename}
                            </div>
                          </div>
                          <span className="font-mono-code rounded border border-white/[0.08] bg-[#18181b] px-2 py-0.5 text-[10.5px] uppercase text-zinc-300">
                            {v.fileFormat}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[12px] font-medium text-zinc-400">
                    최근 사용한 유통사 양식 ({recentTemplates.length})
                  </div>
                  <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#141418]">
                    {recentTemplates.length === 0 ? (
                      <div className="px-4 py-6 text-[12.5px] text-zinc-500">없음</div>
                    ) : (
                      recentTemplates.map((t) => (
                        <div key={t.id} className="flex items-center justify-between px-4 py-3 text-[12.5px]">
                          <div className="min-w-0 truncate font-medium text-zinc-100">{t.filename}</div>
                          <span className="font-mono-code rounded border border-white/[0.08] bg-[#18181b] px-2 py-0.5 text-[10.5px] uppercase text-zinc-300">
                            {t.format}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'policy' && (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div>
                <h2 className="text-[16px] font-semibold text-zinc-100">계정 · 운영 원칙 · 약관</h2>
                <p className="mt-1 text-[12.5px] text-zinc-400">
                  KKIRI the plug 통합 웹은 인앱결제·광고·후원 없이 비사업자 무료 창구로 운영되며, 미발매 음원 Zero-Retention을 준수합니다.
                </p>
              </div>
              {user ? (
                <div className="flex items-center gap-2.5 rounded-lg border border-white/[0.08] bg-[#141418] px-3 py-2 text-[12px]">
                  <span className="text-zinc-300">{user.email}</span>
                  <button
                    type="button"
                    onClick={requestSignOut}
                    className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#18181b] px-2.5 py-1 text-[11.5px] text-zinc-200 hover:bg-[#27272a]"
                  >
                    <LogOut className="h-3 w-3" />
                    <span>로그아웃</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>로그인</span>
                </button>
              )}
            </div>

            <div className="flex flex-wrap gap-2.5 text-[12.5px]">
              <a
                href="/privacy.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141418] px-3.5 py-2 text-zinc-200 hover:border-white/[0.2]"
              >
                <span>개인정보처리방침</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href="/terms.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141418] px-3.5 py-2 text-zinc-200 hover:border-white/[0.2]"
              >
                <span>이용약관</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
              <a
                href="/delete-account.html"
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141418] px-3.5 py-2 text-zinc-200 hover:border-white/[0.2]"
              >
                <span>계정 삭제 안내</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
