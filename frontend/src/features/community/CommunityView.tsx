import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  Cpu,
  ExternalLink,
  Flag,
  MessageSquare,
  Plus,
  ShieldAlert,
  Sliders,
  Trash2,
  Users,
  UserX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../shared/auth/AuthContext';
import { supabase } from '../../shared/auth/supabaseClient';
import { extractMetrics, HISTORY_STORAGE_KEY } from '../studio/utils/historyGrowth';

type BoardCategoryId = 'COLLAB' | 'DAW' | 'AI';
type CommunityTabId = 'LOUNGE' | BoardCategoryId;

interface CommunityPostRow {
  id: string;
  user_id: string;
  category: BoardCategoryId;
  title: string;
  summary: string;
  embed_url: string | null;
  studio_score: number | null;
  lufs_value: number | null;
  status: string;
  created_at: string;
}

interface CommunityCommentRow {
  id: string;
  post_id: string;
  user_id: string;
  listened_seconds: number;
  body: string;
  is_helpful: boolean;
  created_at: string;
}

interface LoungePollItem {
  id: string;
  tag: string;
  question: string;
  options: Array<{ label: string; seedVotes: number }>;
}

const POLL_STORAGE_KEY = 'kkiri_community_polls_v1';

const LOUNGE_POLLS: LoungePollItem[] = [
  {
    id: 'p-style',
    tag: '작업 방식',
    question: '요즘 내 주력 작업 스타일은?',
    options: [
      { label: 'DAW 100% 직접 제작', seedVotes: 38 },
      { label: 'DAW + AI 하이브리드', seedVotes: 44 },
      { label: 'Suno · Udio AI 중심', seedVotes: 27 },
      { label: '보컬 · 작사 중심', seedVotes: 19 },
    ],
  },
  {
    id: 'p-title',
    tag: '타이틀 기준',
    question: '타이틀곡 고를 때 제일 먼저 보는 건?',
    options: [
      { label: '첫 15초 후킹 (숏폼)', seedVotes: 46 },
      { label: '후렴 멜로디 중독성', seedVotes: 52 },
      { label: '믹싱 · 사운드 펀치감', seedVotes: 24 },
      { label: '가사 · 감정선', seedVotes: 21 },
    ],
  },
  {
    id: 'p-mix',
    tag: '사운드 고민',
    question: '믹싱·마스터링에서 제일 막히는 부분은?',
    options: [
      { label: '보컬이 반주에 묻힘', seedVotes: 49 },
      { label: '저역대 (킥·베이스) 정리', seedVotes: 37 },
      { label: '상업 음압 (LUFS) 확보', seedVotes: 31 },
      { label: '레퍼런스 톤 맞추기', seedVotes: 25 },
    ],
  },
  {
    id: 'p-routine',
    tag: '작업 루틴',
    question: '밤샘 작업할 때 나의 생존 루틴은?',
    options: [
      { label: '아아 · 카페인 풀충전', seedVotes: 58 },
      { label: '일단 자고 아침 귀로 듣기', seedVotes: 41 },
      { label: '일단 뽑고 다음날 수정', seedVotes: 34 },
      { label: '다른 사람에게 먼저 들려주기', seedVotes: 22 },
    ],
  },
];

const COMMUNITY_TABS: Array<{
  id: CommunityTabId;
  label: string;
  desc: string;
  icon: typeof Sliders;
  headline: string;
}> = [
  {
    id: 'LOUNGE',
    label: '1. 라운지 · 투표',
    desc: '취향 투표',
    icon: BarChart3,
    headline: '뮤지션 취향 투표 · 라운지',
  },
  {
    id: 'COLLAB',
    label: '2. 함께 만들어요',
    desc: '작업 파트너',
    icon: Users,
    headline: '보컬 · 믹싱 · 커버, 함께할 작업 파트너 찾기',
  },
  {
    id: 'DAW',
    label: '3. 직접 만든 곡',
    desc: '내 트랙',
    icon: Sliders,
    headline: '직접 작업한 트랙을 들려주고 의견을 나눠보세요',
  },
  {
    id: 'AI',
    label: '4. AI 작업실',
    desc: 'AI 트랙',
    icon: Cpu,
    headline: 'AI · 하이브리드 트랙과 작업 팁을 공유해 보세요',
  },
];

function isSafeHttpUrl(raw: string | null | undefined): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function loadSavedPollVotes(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(POLL_STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    return raw as Record<string, number>;
  } catch {
    return {};
  }
}

function readLatestLocalTrack(): {
  title: string;
  score: number | null;
  lufs: number | null;
} | null {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw) || raw.length === 0 || !raw[0]?.data) return null;
    const latest = raw[0].data;
    const m = extractMetrics(latest);
    return {
      title: String(latest.file_name || '').replace(/\.[^/.]+$/, ''),
      score: Number.isFinite(Number(m.overall)) ? Number(m.overall) : null,
      lufs:
        m.integratedLufs !== null
          ? Number(m.integratedLufs)
          : Number.isFinite(Number(m.loudness))
            ? Number(m.loudness)
            : null,
    };
  } catch {
    return null;
  }
}

export function CommunityView() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const [activeTab, setActiveTab] = useState<CommunityTabId>('LOUNGE');
  const [pollVotes, setPollVotes] = useState<Record<string, number>>(() => loadSavedPollVotes());

  const [posts, setPosts] = useState<CommunityPostRow[]>([]);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);

  // Create Post Modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [needsUgcAgreement, setNeedsUgcAgreement] = useState(false);
  const [ugcAgreedCheck, setUgcAgreedCheck] = useState(false);
  const [postTitle, setPostTitle] = useState('');
  const [postSummary, setPostSummary] = useState('');
  const [postEmbedUrl, setPostEmbedUrl] = useState('');
  const [attachStudioMeta, setAttachStudioMeta] = useState(true);
  const [submittingPost, setSubmittingPost] = useState(false);

  // Expanded Comments
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommunityCommentRow[]>>({});
  const [commentInput, setCommentInput] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // Report Modal
  const [reportTarget, setReportTarget] = useState<CommunityPostRow | null>(null);
  const [reportReason, setReportReason] = useState('스팸 / 무단 도용 의심');

  const latestLocalTrack = useMemo(() => readLatestLocalTrack(), []);
  const current = COMMUNITY_TABS.find((t) => t.id === activeTab) ?? COMMUNITY_TABS[0];
  const activeBoardCategory: BoardCategoryId = activeTab === 'LOUNGE' ? 'COLLAB' : activeTab;

  const handleVotePoll = (pollId: string, optionIdx: number) => {
    setPollVotes((prev) => {
      const next = { ...prev, [pollId]: optionIdx };
      try {
        localStorage.setItem(POLL_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
    toast.success('투표가 반영되었습니다.');
  };

  const loadBoard = useCallback(async () => {
    if (activeTab === 'LOUNGE') {
      setLoading(false);
      return;
    }
    if (!supabase) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      let blocked: string[] = [];
      if (user?.id) {
        const { data: blockRows, error: blockErr } = await supabase
          .from('community_user_blocks')
          .select('blocked_id')
          .eq('blocker_id', user.id);
        if (!blockErr && Array.isArray(blockRows)) {
          blocked = blockRows.map((r) => String(r.blocked_id));
        }
      }
      setBlockedUserIds(blocked);

      const { data: postRows, error: postErr } = await supabase
        .from('community_posts')
        .select(
          'id, user_id, category, title, summary, embed_url, studio_score, lufs_value, status, created_at',
        )
        .eq('category', activeTab)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(30);

      if (postErr) {
        const msg = `${postErr.message || ''} ${postErr.code || ''}`;
        if (
          msg.includes('42P01') ||
          msg.includes('PGRST205') ||
          msg.includes('does not exist') ||
          msg.includes('schema cache')
        ) {
          setSchemaPending(true);
        }
        setPosts([]);
        return;
      }

      setSchemaPending(false);
      setPosts((postRows || []) as CommunityPostRow[]);
    } finally {
      setLoading(false);
    }
  }, [activeTab, user?.id]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const visiblePosts = useMemo(
    () => posts.filter((p) => !blockedUserIds.includes(p.user_id)),
    [posts, blockedUserIds],
  );

  const handleOpenCompose = async () => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (supabase) {
      const { data } = await supabase
        .from('hub_community_agreements')
        .select('user_id')
        .eq('user_id', user.id)
        .maybeSingle();
      setNeedsUgcAgreement(!data);
      setUgcAgreedCheck(Boolean(data));
    }
    if (!postTitle && latestLocalTrack?.title) {
      setPostTitle(latestLocalTrack.title);
    }
    setComposeOpen(true);
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) return;
    if (needsUgcAgreement && !ugcAgreedCheck) {
      toast.warning('커뮤니티 가이드라인 및 저작권 원칙에 동의해 주세요.');
      return;
    }
    const title = postTitle.trim();
    const summary = postSummary.trim();
    if (!title || !summary) {
      toast.warning('제목과 내용을 입력해 주세요.');
      return;
    }
    const cleanEmbedUrl = postEmbedUrl.trim();
    if (cleanEmbedUrl && !isSafeHttpUrl(cleanEmbedUrl)) {
      toast.warning('http:// 또는 https:// 로 시작하는 링크만 등록할 수 있습니다.');
      return;
    }
    setSubmittingPost(true);
    try {
      if (needsUgcAgreement) {
        const { error: agreeErr } = await supabase
          .from('hub_community_agreements')
          .upsert({ user_id: user.id, terms_version: '2026-12-10-v1' });
        if (agreeErr) throw agreeErr;
        setNeedsUgcAgreement(false);
      }

      const payload = {
        user_id: user.id,
        category: activeBoardCategory,
        title,
        summary,
        embed_url: postEmbedUrl.trim() || null,
        studio_score: attachStudioMeta ? latestLocalTrack?.score ?? null : null,
        lufs_value: attachStudioMeta ? latestLocalTrack?.lufs ?? null : null,
      };
      const { error: insertErr } = await supabase.from('community_posts').insert(payload);
      if (insertErr) throw insertErr;

      toast.success('게시글이 등록되었습니다.');
      setComposeOpen(false);
      setPostTitle('');
      setPostSummary('');
      setPostEmbedUrl('');
      await loadBoard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '게시글 등록에 실패했습니다.');
    } finally {
      setSubmittingPost(false);
    }
  };

  const handleToggleComments = async (postId: string) => {
    if (expandedPostId === postId) {
      setExpandedPostId(null);
      return;
    }
    setExpandedPostId(postId);
    if (!supabase) return;
    const { data, error } = await supabase
      .from('community_comments')
      .select('id, post_id, user_id, listened_seconds, body, is_helpful, created_at')
      .eq('post_id', postId)
      .eq('status', 'active')
      .order('created_at', { ascending: true });
    if (!error && Array.isArray(data)) {
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: data as CommunityCommentRow[],
      }));
    }
  };

  const handleSubmitComment = async (postId: string) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!supabase) return;
    const body = commentInput.trim();
    if (body.length < 20) {
      toast.warning('구체적인 의견을 위해 최소 20자 이상 작성해 주세요. (리워드 기준 50자+)');
      return;
    }
    setSubmittingComment(true);
    try {
      const { error } = await supabase.from('community_comments').insert({
        post_id: postId,
        user_id: user.id,
        listened_seconds: 60,
        body,
      });
      if (error) throw error;
      setCommentInput('');
      toast.success('피드백 댓글이 등록되었습니다.');
      const { data } = await supabase
        .from('community_comments')
        .select('id, post_id, user_id, listened_seconds, body, is_helpful, created_at')
        .eq('post_id', postId)
        .eq('status', 'active')
        .order('created_at', { ascending: true });
      if (Array.isArray(data)) {
        setCommentsByPost((prev) => ({
          ...prev,
          [postId]: data as CommunityCommentRow[],
        }));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '댓글 등록에 실패했습니다.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleDeletePost = async (postId: string) => {
    if (!supabase || !user) return;
    const { error } = await supabase
      .from('community_posts')
      .delete()
      .eq('id', postId)
      .eq('user_id', user.id);
    if (error) {
      toast.error('삭제 권한이 없거나 오류가 발생했습니다.');
      return;
    }
    setPosts((prev) => prev.filter((p) => p.id !== postId));
    toast.success('게시글을 삭제했습니다.');
  };

  const handleBlockAuthor = async (authorId: string) => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (authorId === user.id) {
      toast.info('본인 계정은 차단할 수 없습니다.');
      return;
    }
    if (!supabase) return;
    const { error } = await supabase.from('community_user_blocks').upsert({
      blocker_id: user.id,
      blocked_id: authorId,
    });
    if (error) {
      toast.error('차단 처리 중 오류가 발생했습니다.');
      return;
    }
    setBlockedUserIds((prev) => (prev.includes(authorId) ? prev : [...prev, authorId]));
    toast.success('해당 유저를 차단했습니다. 게시물이 즉시 숨겨집니다.');
  };

  const handleSubmitReport = async () => {
    if (!user) {
      openAuthModal();
      return;
    }
    if (!supabase || !reportTarget) return;
    const { error } = await supabase.from('community_reports').insert({
      reporter_id: user.id,
      target_type: 'post',
      target_id: reportTarget.id,
      reason: reportReason,
    });
    if (error) {
      toast.error(
        error.code === '23505'
          ? '이미 신고한 게시물입니다.'
          : '신고 접수 중 오류가 발생했습니다.',
      );
      setReportTarget(null);
      return;
    }
    toast.success('신고가 접수되었습니다. (3명 이상 누적 시 자동 블라인드)');
    setReportTarget(null);
    await loadBoard();
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-116px)] w-full max-w-[1600px] flex-1 flex-col px-3 pb-4 pt-4 sm:px-5">
      {/* Folder-Tab Strip */}
      <nav
        aria-label="커뮤니티 보드 탭"
        className="relative z-10 -mb-px flex flex-wrap items-end gap-1 px-0.5"
      >
        {COMMUNITY_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.id === activeTab;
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
            </button>
          );
        })}
      </nav>

      {/* Attached Workspace Frame */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl rounded-tl-none border border-[#25252D] bg-[#101014] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.4)] sm:p-6">
        {activeTab === 'LOUNGE' ? (
          <div className="space-y-6">
            {/* Lounge Header */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-[16px] font-semibold text-zinc-100">{current.headline}</h2>
                  <span className="font-mono-code rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
                    POLL · {LOUNGE_POLLS.length}
                  </span>
                </div>
                <p className="mt-1 text-[12.5px] text-zinc-400">
                  작업 방식부터 믹싱 고민까지, 클릭 한 번으로 다른 뮤지션들의 취향과 작업 스타일을 확인해 보세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('COLLAB')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
              >
                <span>함께 만들어요 가기</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>

            {/* 2-Column Poll Cards */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {LOUNGE_POLLS.map((poll) => {
                const selectedIdx = pollVotes[poll.id];
                const hasVoted = typeof selectedIdx === 'number';
                const counts = poll.options.map(
                  (opt, idx) => opt.seedVotes + (selectedIdx === idx ? 1 : 0),
                );
                const totalVotes = counts.reduce((sum, n) => sum + n, 0);

                return (
                  <section
                    key={poll.id}
                    className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-4 sm:p-5"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="rounded-md border border-[#1ed760]/25 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
                          {poll.tag}
                        </span>
                        <span className="font-mono-code text-[11px] text-zinc-500">
                          {totalVotes}명 참여
                        </span>
                      </div>
                      <h3 className="mt-2.5 text-[14.5px] font-semibold text-zinc-100">
                        {poll.question}
                      </h3>

                      <div className="mt-3.5 space-y-2">
                        {poll.options.map((opt, idx) => {
                          const isSelected = selectedIdx === idx;
                          const pct = totalVotes > 0 ? Math.round((counts[idx] / totalVotes) * 100) : 0;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              onClick={() => handleVotePoll(poll.id, idx)}
                              className={`relative w-full overflow-hidden rounded-lg border px-3.5 py-2.5 text-left transition ${
                                isSelected
                                  ? 'border-[#1ed760]/55 bg-[#1ed760]/[0.08] text-zinc-100'
                                  : 'border-white/[0.08] bg-[#18181b]/70 text-zinc-300 hover:border-white/[0.18] hover:text-zinc-100'
                              }`}
                            >
                              {hasVoted && (
                                <span
                                  aria-hidden="true"
                                  className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-300 ${
                                    isSelected ? 'bg-[#1ed760]/20' : 'bg-white/[0.05]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              )}
                              <div className="relative z-10 flex items-center justify-between gap-3 text-[12.5px]">
                                <span className="flex items-center gap-2 font-medium">
                                  {isSelected && (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
                                  )}
                                  <span>{opt.label}</span>
                                </span>
                                {hasVoted ? (
                                  <span
                                    className={`font-mono-code shrink-0 text-[11.5px] font-semibold ${
                                      isSelected ? 'text-[#4ade80]' : 'text-zinc-400'
                                    }`}
                                  >
                                    {pct}%
                                  </span>
                                ) : (
                                  <span className="shrink-0 text-[11px] text-zinc-500">투표</span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </section>
                );
              })}
            </div>

            {/* Bottom Quick Jump Cards */}
            <div className="space-y-2.5 border-t border-white/[0.08] pt-4">
              <div className="text-[12.5px] font-semibold text-zinc-300">이야기 이어가기</div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                {COMMUNITY_TABS.filter((t) => t.id !== 'LOUNGE').map((board) => {
                  const Icon = board.icon;
                  return (
                    <button
                      key={board.id}
                      type="button"
                      onClick={() => setActiveTab(board.id)}
                      className="group flex items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#141418] px-4 py-3.5 text-left transition hover:border-[#1ed760]/40 hover:bg-[#18181c]"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/[0.08] bg-[#18181b] text-[#1ed760]">
                          <Icon className="h-4 w-4" strokeWidth={1.8} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-semibold text-zinc-100">
                              {board.label}
                            </span>
                            <span className="font-mono-code text-[10px] text-zinc-500">
                              {board.desc}
                            </span>
                          </div>
                          <p className="mt-0.5 truncate text-[11.5px] text-zinc-400">
                            {board.headline}
                          </p>
                        </div>
                      </div>
                      <ArrowRight className="h-4 w-4 shrink-0 text-zinc-500 transition group-hover:translate-x-0.5 group-hover:text-[#1ed760]" />
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left 8 cols: Real Supabase Board */}
            <div className="space-y-4 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-semibold text-zinc-100">{current.headline}</h2>
                    <span className="font-mono-code rounded border border-white/[0.1] bg-[#18181b] px-2 py-0.5 text-[10.5px] text-[#1ed760]">
                      {schemaPending ? 'SQL 적용 대기' : `LIVE ${visiblePosts.length}`}
                    </span>
                  </div>
                  <p className="mt-1 text-[12.5px] text-zinc-400">
                    {activeTab === 'COLLAB'
                      ? '보컬·작곡·믹싱·커버 파트너를 찾고 크레딧과 작업 방식을 편하게 맞춰보세요.'
                      : 'SoundCloud / YouTube 링크와 스튜디오 분석 점수를 첨부해 믹싱·유통 이야기를 나눠보세요.'}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleOpenCompose()}
                  disabled={schemaPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" strokeWidth={2} />
                  <span>{activeTab === 'COLLAB' ? '협업 글 올리기' : '트랙 글 올리기'}</span>
                </button>
              </div>

              {schemaPending ? (
                <div className="rounded-xl border border-amber-400/35 bg-amber-500/10 p-5 text-[13px] leading-relaxed text-amber-100">
                  <p className="font-semibold text-amber-200">
                    Supabase 커뮤니티 테이블 초기화가 필요합니다.
                  </p>
                  <p className="mt-1.5 text-[12px] text-amber-100/85">
                    프로젝트 루트의 <code className="font-mono-code">supabase/migrations/001_hub_extension_schema.sql</code> 내용을 Supabase SQL Editor에서 1회 실행하면 즉시 실시간 글 작성·댓글·신고·차단이 동작합니다.
                  </p>
                </div>
              ) : loading ? (
                <div className="rounded-xl border border-white/[0.08] bg-[#141418] px-6 py-12 text-center text-[13px] text-zinc-400">
                  게시글을 불러오는 중입니다...
                </div>
              ) : visiblePosts.length === 0 ? (
                <div className="flex min-h-[260px] flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-[#141418] px-6 py-12 text-center">
                  <MessageSquare className="h-7 w-7 text-zinc-500" strokeWidth={1.6} />
                  <p className="mt-3 text-[14px] font-medium text-zinc-200">
                    아직 등록된 글이 없습니다.
                  </p>
                  <p className="mt-1.5 max-w-md text-[12.5px] text-zinc-500">
                    {activeTab === 'COLLAB'
                      ? '첫 번째 작업 파트너 모집 글을 올리거나, 라운지 투표에 참여해 보세요.'
                      : '첫 번째 트랙을 올려 피드백을 받아보거나, 스튜디오에서 먼저 곡을 분석해 보세요.'}
                  </p>
                  <div className="mt-5 flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleOpenCompose()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b]"
                    >
                      <Plus className="h-4 w-4" />
                      <span>첫 글 올리기</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/studio')}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#18181b] px-4 py-2 text-[12.5px] font-medium text-zinc-200"
                    >
                      <span>스튜디오로 이동</span>
                      <ArrowRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#141418]">
                  {visiblePosts.map((post) => {
                    const isExpanded = expandedPostId === post.id;
                    const postComments = commentsByPost[post.id] || [];
                    const isMine = user?.id === post.user_id;
                    return (
                      <div key={post.id} className="p-4">
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-[14px] font-semibold text-zinc-100">
                                {post.title}
                              </span>
                              <span className="font-mono-code rounded border border-white/[0.1] bg-[#18181b] px-1.5 py-0.5 text-[10px] text-zinc-300">
                                {post.category}
                              </span>
                              {post.studio_score !== null && (
                                <span className="font-mono-code rounded bg-[#1ed760]/15 px-1.5 py-0.5 text-[10.5px] text-[#1ed760]">
                                  SCORE {post.studio_score}
                                </span>
                              )}
                              {post.lufs_value !== null && (
                                <span className="font-mono-code text-[11px] text-zinc-400">
                                  {post.lufs_value} LUFS
                                </span>
                              )}
                            </div>
                            <p className="text-[12.5px] leading-relaxed text-zinc-300">
                              {post.summary}
                            </p>
                            <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-500">
                              <span>{new Date(post.created_at).toLocaleDateString('ko-KR')}</span>
                              {isSafeHttpUrl(post.embed_url) && post.embed_url && (
                                <a
                                  href={post.embed_url.trim()}
                                  target="_blank"
                                  rel="ugc nofollow noreferrer"
                                  className="inline-flex items-center gap-1 text-[#1ed760] hover:underline"
                                >
                                  <span>트랙 링크 듣기</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </div>

                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => void handleToggleComments(post.id)}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-1.5 text-[12px] font-medium text-zinc-200 hover:border-[#1ed760]/40"
                            >
                              <MessageSquare className="h-3.5 w-3.5" />
                              <span>의견 나누기</span>
                            </button>

                            {isMine ? (
                              <button
                                type="button"
                                onClick={() => void handleDeletePost(post.id)}
                                title="삭제"
                                className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#18181b] px-2.5 py-1.5 text-[11.5px] text-zinc-400 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setReportTarget(post)}
                                  title="신고"
                                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#18181b] px-2.5 py-1.5 text-[11.5px] text-zinc-400 hover:text-red-400"
                                >
                                  <Flag className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleBlockAuthor(post.user_id)}
                                  title="작성자 차단"
                                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#18181b] px-2.5 py-1.5 text-[11.5px] text-zinc-400 hover:text-zinc-100"
                                >
                                  <UserX className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {isExpanded && (
                          <div className="mt-4 space-y-3 rounded-lg border border-white/[0.06] bg-[#101014] p-3.5">
                            {postComments.length === 0 ? (
                              <div className="text-[12px] text-zinc-500">
                                아직 댓글이 없습니다. 첫 번째 의견을 남겨보세요.
                              </div>
                            ) : (
                              <ul className="space-y-2">
                                {postComments.map((c) => (
                                  <li
                                    key={c.id}
                                    className="rounded-md border border-white/[0.06] bg-[#18181b] px-3 py-2 text-[12px] text-zinc-200"
                                  >
                                    <p>{c.body}</p>
                                    <div className="mt-1 flex items-center gap-2 text-[10.5px] text-zinc-500">
                                      <span>{new Date(c.created_at).toLocaleString('ko-KR')}</span>
                                      {c.is_helpful && (
                                        <span className="inline-flex items-center gap-0.5 text-[#1ed760]">
                                          <CheckCircle2 className="h-3 w-3" /> 도움됨 채택
                                        </span>
                                      )}
                                    </div>
                                  </li>
                                ))}
                              </ul>
                            )}

                            <div className="flex gap-2">
                              <input
                                type="text"
                                value={commentInput}
                                onChange={(e) => setCommentInput(e.target.value)}
                                placeholder="구체적인 의견이나 피드백을 20자 이상 작성해 주세요..."
                                className="flex-1 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-1.5 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => void handleSubmitComment(post.id)}
                                disabled={submittingComment}
                                className="rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-semibold text-[#09090b] disabled:opacity-50"
                              >
                                등록
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Right 4 cols: Compact Governance & Reward Spec */}
            <div className="space-y-4 lg:col-span-4">
              <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-4">
                <h3 className="text-[13px] font-semibold text-zinc-100">커뮤니티 참여 안내</h3>
                <ul className="mt-3 space-y-2.5 text-[12px] text-zinc-400">
                  <li className="flex items-start justify-between gap-2 border-b border-white/[0.06] pb-2">
                    <span>첫 글 작성 조건</span>
                    <span className="font-mono-code text-zinc-200">통합 계정 + UGC 동의</span>
                  </li>
                  <li className="flex items-start justify-between gap-2 border-b border-white/[0.06] pb-2">
                    <span>정성 피드백 (50자+)</span>
                    <span className="font-mono-code text-[#1ed760]">+15 조개 (일 3회)</span>
                  </li>
                  <li className="flex items-start justify-between gap-2">
                    <span>작성자 '도움됨' 채택</span>
                    <span className="font-mono-code text-[#1ed760]">+10 조개 (검증 2배)</span>
                  </li>
                </ul>
              </div>

              <div className="rounded-xl border border-white/[0.08] bg-[#141418] p-4">
                <div className="flex items-center gap-2 text-[13px] font-semibold text-zinc-100">
                  <ShieldAlert className="h-4 w-4 text-zinc-400" strokeWidth={1.7} />
                  <span>음원 보호 & UGC 안전 원칙</span>
                </div>
                <ul className="mt-3 space-y-2 text-[12px] leading-relaxed text-zinc-400">
                  <li className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-500" />
                    <span>원본 WAV 제로 호스팅 (SoundCloud/YouTube 임베드 링크 권장)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span>신고 3건 누적 시 DB 트리거로 즉시 자동 블라인드 처리</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <UserX className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span>유저 차단 시 해당 작성자의 글/댓글 즉시 숨김 처리</span>
                  </li>
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Create Post Modal */}
      {composeOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
          onClick={() => setComposeOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-semibold text-zinc-100">
                {current.label}에 글 올리기
              </h3>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="rounded p-1 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreatePost(e)} className="mt-4 space-y-3.5">
              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">
                  {activeBoardCategory === 'COLLAB' ? '제목 / 모집 분야' : '트랙 제목'}
                </label>
                <input
                  type="text"
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder={
                    activeBoardCategory === 'COLLAB'
                      ? '예: [R&B] 보컬 탑라인 / 믹싱 파트너 구합니다'
                      : '예: 밤의 산책 (Mix v2)'
                  }
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">
                  {activeBoardCategory === 'COLLAB'
                    ? '협업 내용 / 원하는 스타일'
                    : '이야기 · 피드백 요청 내용'}
                </label>
                <textarea
                  rows={3}
                  value={postSummary}
                  onChange={(e) => setPostSummary(e.target.value)}
                  placeholder={
                    activeBoardCategory === 'COLLAB'
                      ? '예: BPM 92 감성 R&B 트랙입니다. 후렴 코러스 화음 맞춰보실 보컬 분 찾습니다.'
                      : '예: 후렴 보컬 3kHz 영역이 살짝 묻히는 것 같아 밸런스 의견 부탁드립니다.'
                  }
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">
                  SoundCloud / YouTube 데모 링크 (선택)
                </label>
                <input
                  type="url"
                  value={postEmbedUrl}
                  onChange={(e) => setPostEmbedUrl(e.target.value)}
                  placeholder="https://soundcloud.com/..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 focus:outline-none"
                />
              </div>

              {latestLocalTrack && (
                <label className="flex items-center gap-2 rounded-lg border border-white/[0.08] bg-[#18181b] px-3 py-2 text-[12px] text-zinc-300">
                  <input
                    type="checkbox"
                    checked={attachStudioMeta}
                    onChange={(e) => setAttachStudioMeta(e.target.checked)}
                    className="accent-[#1ed760]"
                  />
                  <span>
                    최근 스튜디오 분석 점수 첨부 ({latestLocalTrack.title} · SCORE{' '}
                    {latestLocalTrack.score ?? '-'} · {latestLocalTrack.lufs ?? '-'} LUFS)
                  </span>
                </label>
              )}

              {needsUgcAgreement && (
                <label className="flex items-start gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3 py-2.5 text-[11.5px] leading-relaxed text-amber-100">
                  <input
                    type="checkbox"
                    checked={ugcAgreedCheck}
                    onChange={(e) => setUgcAgreedCheck(e.target.checked)}
                    className="mt-1 accent-[#1ed760]"
                  />
                  <span>
                    <strong>[필수 · 최초 1회]</strong> 타인의 저작물 무단 업로드·스팸·비방 금지 및 신고 3회 누적 시 자동 블라인드 처리되는 커뮤니티(UGC) 운영 원칙에 동의합니다.
                  </span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setComposeOpen(false)}
                  className="rounded-lg border border-white/[0.1] px-3.5 py-2 text-[12.5px] text-zinc-300 hover:bg-white/[0.05]"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={submittingPost}
                  className="rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] disabled:opacity-50"
                >
                  {submittingPost ? '등록 중...' : '게시글 등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4"
          onClick={() => setReportTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-xl border border-white/[0.12] bg-[#111114] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[15px] font-semibold text-zinc-100">게시물 신고</h3>
            <p className="mt-1 text-[12.5px] text-zinc-400">
              대상: {reportTarget.title} (3건 누적 시 자동 블라인드 처리)
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="mt-3 w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 focus:outline-none"
            >
              <option value="스팸 / 무단 도용 의심">스팸 / 무단 도용 의심</option>
              <option value="저작권 침해 음원">저작권 침해 음원</option>
              <option value="욕설 / 비방 / 부적절 콘텐츠">욕설 / 비방 / 부적절 콘텐츠</option>
            </select>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setReportTarget(null)}
                className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-[12.5px] text-zinc-300 hover:bg-white/[0.05]"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => void handleSubmitReport()}
                className="rounded-lg bg-red-500 px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-red-600"
              >
                신고 접수
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
