import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Flag,
  Lock,
  MessageSquare,
  Plus,
  ShieldAlert,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../shared/auth/AuthContext';
import { supabase } from '../../shared/auth/supabaseClient';
import { extractMetrics, HISTORY_STORAGE_KEY } from '../studio/utils/historyGrowth';
import {
  checkContentSafety,
  checkRateLimit,
  isAllowedCommunityMediaUrl,
  recordRateLimitHit,
} from './communitySafety';

type BoardCategoryId = 'COLLAB' | 'DAW' | 'AI';
type CommunityTabId = 'LOUNGE' | 'BOARD';
type TopicFilterId = 'ALL' | BoardCategoryId;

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
  icon: typeof BarChart3;
}> = [
  {
    id: 'LOUNGE',
    label: '라운지',
    icon: BarChart3,
  },
  {
    id: 'BOARD',
    label: '게시판',
    icon: MessageSquare,
  },
];

const POST_TOPICS: Record<
  BoardCategoryId,
  {
    label: string;
    titlePlaceholder: string;
    bodyPlaceholder: string;
    badgeClass: string;
  }
> = {
  DAW: {
    label: '피드백',
    titlePlaceholder: '예: 밤의 산책 (Mix v2)',
    bodyPlaceholder: '예: 후렴 보컬 밸런스나 저역대 정리 의견 부탁드립니다.',
    badgeClass: 'border-[#1ed760]/35 bg-[#1ed760]/12 text-[#4ade80]',
  },
  AI: {
    label: 'AI',
    titlePlaceholder: '예: Suno + 보컬 믹스 데모 공유',
    bodyPlaceholder: '예: AI 트랙 마스터링 톤이나 프롬프트 팁을 자유롭게 나눠보세요.',
    badgeClass: 'border-sky-400/35 bg-sky-500/12 text-sky-300',
  },
  COLLAB: {
    label: '협업',
    titlePlaceholder: '예: [R&B] 보컬 탑라인 / 믹싱 파트너 구합니다',
    bodyPlaceholder: '예: BPM 92 감성 R&B 트랙입니다. 함께 작업하실 분 찾습니다.',
    badgeClass: 'border-purple-400/35 bg-purple-500/12 text-purple-300',
  },
};

const TOPIC_FILTER_LIST: Array<{ id: TopicFilterId; label: string }> = [
  { id: 'ALL', label: '전체' },
  { id: 'DAW', label: '피드백' },
  { id: 'AI', label: 'AI' },
  { id: 'COLLAB', label: '협업' },
];

function loadSavedPollVotes(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(POLL_STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object') return {};
    return raw as Record<string, number>;
  } catch {
    return {};
  }
}

interface LocalStudioTrackOption {
  id: string;
  title: string;
  score: number | null;
  lufs: number | null;
  genre: string;
  dateLabel: string;
}

const HIGHLIGHT_PRESETS = [
  '믹싱 밸런스',
  '보컬 톤 · 선명도',
  '저역 · 펀치감',
  '후렴 임팩트',
  '유통 · 마스터링',
] as const;

function readLocalStudioTracks(): LocalStudioTrackOption[] {
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
    if (!Array.isArray(raw)) return [];
    const out: LocalStudioTrackOption[] = [];
    for (let i = 0; i < raw.length && out.length < 20; i += 1) {
      const entry = raw[i];
      if (!entry?.data) continue;
      const d = entry.data;
      const m = extractMetrics(d);
      const rawTitle = String(d.file_name || '').replace(/\.[^/.]+$/, '').trim();
      out.push({
        id: String(entry.id || `track-${i}`),
        title: rawTitle || `분석 트랙 ${i + 1}`,
        score: Number.isFinite(Number(m.overall)) ? Number(m.overall) : null,
        lufs:
          m.integratedLufs !== null
            ? Number(m.integratedLufs)
            : Number.isFinite(Number(m.loudness))
              ? Number(m.loudness)
              : null,
        genre: String(d.detected_genre || d.genre || '').trim(),
        dateLabel: String(entry.dateLabel || entry.timestamp || '').trim(),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export function CommunityView() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const [activeTab, setActiveTab] = useState<CommunityTabId>('LOUNGE');
  const [topicFilter, setTopicFilter] = useState<TopicFilterId>('ALL');
  const [pollVotes, setPollVotes] = useState<Record<string, number>>(() => loadSavedPollVotes());

  const [posts, setPosts] = useState<CommunityPostRow[]>([]);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);

  // Create Post Modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [postCategory, setPostCategory] = useState<BoardCategoryId>('DAW');
  const [needsUgcAgreement, setNeedsUgcAgreement] = useState(false);
  const [ugcAgreedCheck, setUgcAgreedCheck] = useState(false);
  const [postTitle, setPostTitle] = useState('');
  const [postSummary, setPostSummary] = useState('');
  const [postEmbedUrl, setPostEmbedUrl] = useState('');
  const [demoDisclaimerChecked, setDemoDisclaimerChecked] = useState(false);
  const [selectedTrackId, setSelectedTrackId] = useState('');
  const [attachScore, setAttachScore] = useState(true);
  const [attachLufs, setAttachLufs] = useState(true);
  const [attachHighlight, setAttachHighlight] = useState('');
  const [submittingPost, setSubmittingPost] = useState(false);

  // Expanded Comments
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommunityCommentRow[]>>({});
  const [commentInput, setCommentInput] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  // Report Modal
  const [reportTarget, setReportTarget] = useState<CommunityPostRow | null>(null);
  const [reportReason, setReportReason] = useState('스팸 / 무단 도용 의심');

  const studioTracks = useMemo(() => readLocalStudioTracks(), [composeOpen]);
  const selectedTrack = useMemo(
    () => studioTracks.find((t) => t.id === selectedTrackId) ?? null,
    [studioTracks, selectedTrackId],
  );
  const topicMeta = POST_TOPICS[postCategory];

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
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(50);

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
    () =>
      posts.filter((p) => {
        if (blockedUserIds.includes(p.user_id)) return false;
        if (topicFilter !== 'ALL' && p.category !== topicFilter) return false;
        return true;
      }),
    [posts, blockedUserIds, topicFilter],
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
    setPostCategory(topicFilter === 'ALL' ? 'DAW' : topicFilter);
    setPostEmbedUrl('');
    setDemoDisclaimerChecked(false);
    setSelectedTrackId('');
    setAttachScore(true);
    setAttachLufs(true);
    setAttachHighlight('');
    setComposeOpen(true);
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) return;
    if (needsUgcAgreement && !ugcAgreedCheck) {
      toast.warning('커뮤니티 이용 수칙에 동의해 주세요.');
      return;
    }
    const title = postTitle.trim();
    const rawSummary = postSummary.trim();
    if (!title || !rawSummary) {
      toast.warning('제목과 내용을 입력해 주세요.');
      return;
    }
    const summary =
      attachHighlight && !rawSummary.startsWith(`[${attachHighlight}]`)
        ? `[${attachHighlight}] ${rawSummary}`
        : rawSummary;

    const safety = checkContentSafety(`${title}\n${summary}`);
    if (!safety.ok) {
      toast.warning(safety.reason);
      return;
    }
    const rl = checkRateLimit('post', `${title}::${summary}`);
    if (!rl.ok) {
      toast.warning(rl.reason);
      return;
    }

    const cleanEmbedUrl = postEmbedUrl.trim();
    if (cleanEmbedUrl && !isAllowedCommunityMediaUrl(cleanEmbedUrl)) {
      toast.warning('외부 데모 링크는 YouTube 또는 SoundCloud 주소만 등록할 수 있습니다.');
      return;
    }
    if ((cleanEmbedUrl || selectedTrack) && !demoDisclaimerChecked) {
      toast.warning('트랙·링크 공유 시 데모곡 관리 및 책임 안내를 확인해 주세요.');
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
        category: postCategory,
        title,
        summary,
        embed_url: cleanEmbedUrl || null,
        studio_score: selectedTrack && attachScore ? selectedTrack.score : null,
        lufs_value: selectedTrack && attachLufs ? selectedTrack.lufs : null,
      };
      const { error: insertErr } = await supabase.from('community_posts').insert(payload);
      if (insertErr) throw insertErr;

      recordRateLimitHit('post', `${title}::${summary}`);
      toast.success('게시글이 등록되었습니다.');
      setComposeOpen(false);
      setPostTitle('');
      setPostSummary('');
      setPostEmbedUrl('');
      setDemoDisclaimerChecked(false);
      setSelectedTrackId('');
      setAttachHighlight('');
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
    if (body.length < 5) {
      toast.warning('최소 5자 이상 작성해 주세요.');
      return;
    }
    const safety = checkContentSafety(body);
    if (!safety.ok) {
      toast.warning(safety.reason);
      return;
    }
    const rl = checkRateLimit('comment', `${postId}::${body}`);
    if (!rl.ok) {
      toast.warning(rl.reason);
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
      recordRateLimitHit('comment', `${postId}::${body}`);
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
              <span className="text-xs font-bold tracking-tight">{tab.label}</span>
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
                <h2 className="text-[16px] font-semibold text-zinc-100">뮤지션 취향 투표</h2>
                <p className="mt-1 text-[12.5px] text-zinc-400">
                  작업 방식부터 믹싱 고민까지, 클릭 한 번으로 다른 뮤지션들의 취향과 작업 스타일을 확인해 보세요.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('BOARD')}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
              >
                <span>게시판 보러가기</span>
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

            {/* Clean CTA to Unified Board */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#141418] px-4 py-3.5">
              <div>
                <div className="text-[13.5px] font-semibold text-zinc-100">
                  다른 뮤지션들과 직접 이야기 나눠보세요
                </div>
                <p className="mt-0.5 text-[12px] text-zinc-400">
                  트랙 피드백, AI 작업 팁, 보컬·믹싱 협업 글을 한 곳에서 올리고 볼 수 있습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('BOARD')}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#18181b] px-3.5 py-2 text-[12px] font-semibold text-zinc-100 transition hover:border-[#1ed760]/45 hover:text-[#1ed760]"
              >
                <span>게시판으로 이동</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left 8 cols: Unified Community Board */}
            <div className="space-y-4 lg:col-span-8">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.08] pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-[16px] font-semibold text-zinc-100">뮤지션 커뮤니티</h2>
                    {schemaPending && (
                      <span className="font-mono-code rounded border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] text-amber-300">
                        SQL 적용 대기
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-[12.5px] text-zinc-400">
                    피드백, AI 작업 이야기, 협업 파트너 찾기를 한 게시판에서 자유롭게 나눠보세요.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => void handleOpenCompose()}
                  disabled={schemaPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" strokeWidth={2} />
                  <span>글 올리기</span>
                </button>
              </div>

              {/* Topic Filter Chips */}
              <div className="flex flex-wrap items-center gap-1.5">
                {TOPIC_FILTER_LIST.map((f) => {
                  const active = topicFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setTopicFilter(f.id)}
                      className={`rounded-full border px-3 py-1 text-[12px] font-medium transition ${
                        active
                          ? 'border-[#1ed760]/55 bg-[#1ed760]/15 font-semibold text-[#4ade80]'
                          : 'border-white/[0.08] bg-[#141418] text-zinc-400 hover:border-white/[0.16] hover:text-zinc-200'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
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
                    트랙 피드백, AI 작업 팁, 협업 제안을 첫 번째로 올려 이야기를 시작해 보세요.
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
                    const topic = POST_TOPICS[post.category] ?? POST_TOPICS.DAW;
                    return (
                      <div key={post.id} className="p-4">
                        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                          <div className="min-w-0 space-y-1.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`rounded border px-1.5 py-0.5 text-[10.5px] font-semibold ${topic.badgeClass}`}
                              >
                                {topic.label}
                              </span>
                              <span className="text-[14px] font-semibold text-zinc-100">
                                {post.title}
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
                              {isAllowedCommunityMediaUrl(post.embed_url) && post.embed_url && (
                                user ? (
                                  <a
                                    href={post.embed_url.trim()}
                                    target="_blank"
                                    rel="ugc nofollow noreferrer"
                                    className="inline-flex items-center gap-1 text-[#1ed760] hover:underline"
                                  >
                                    <span>트랙 링크 듣기</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={openAuthModal}
                                    className="inline-flex items-center gap-1 rounded border border-white/[0.1] bg-[#18181b] px-2 py-0.5 text-[10.5px] font-medium text-zinc-300 transition hover:border-[#1ed760]/45 hover:text-[#1ed760]"
                                  >
                                    <Lock className="h-2.5 w-2.5 text-[#1ed760]" />
                                    <span>로그인 후 트랙 링크 확인</span>
                                  </button>
                                )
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
                                      {c.user_id === post.user_id && (
                                        <span className="rounded bg-[#1ed760]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ade80]">
                                          작성자
                                        </span>
                                      )}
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
                                placeholder="트랙 감상이나 협업 관련 의견을 편하게 남겨보세요... (5자 이상)"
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
                <h3 className="text-[13px] font-semibold text-zinc-100">커뮤니티 이용 수칙</h3>
                <ul className="mt-3 space-y-2.5 text-[12px] leading-relaxed text-zinc-400">
                  <li className="border-b border-white/[0.06] pb-2">
                    <span className="font-semibold text-zinc-200">욕설 · 비방 · 인신공격 금지</span>
                    <p className="mt-0.5 text-[11.5px] text-zinc-400">
                      근거 없는 비난, 조롱, 혐오 표현 작성 시 즉시 삭제 및 이용이 제한됩니다.
                    </p>
                  </li>
                  <li className="border-b border-white/[0.06] pb-2">
                    <span className="font-semibold text-zinc-200">타인 저작물 무단 공유 금지</span>
                    <p className="mt-0.5 text-[11.5px] text-zinc-400">
                      본인이 제작했거나 정당한 권한이 있는 데모·음원 링크만 게시해 주세요.
                    </p>
                  </li>
                  <li className="border-b border-white/[0.06] pb-2">
                    <span className="font-semibold text-zinc-200">도배 · 스팸 · 무단 홍보 금지</span>
                    <p className="mt-0.5 text-[11.5px] text-zinc-400">
                      반복 도배, 금전 유도, 커뮤니티 취지와 무관한 상업 홍보 글은 차단됩니다.
                    </p>
                  </li>
                  <li>
                    <span className="font-semibold text-[#4ade80]">최초 1회 이용 수칙 동의 필수</span>
                    <p className="mt-0.5 text-[11.5px] text-zinc-400">
                      로그인 후 첫 글 작성 시 위 운영 원칙을 확인하고 동의해야 게시할 수 있습니다.
                    </p>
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
                    <span>원본 WAV 제로 호스팅 (YouTube · SoundCloud 링크만 등록 가능)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
                    <span>외부 링크는 로그인 회원에게만 열리며, 링크 공개·회수 및 저작권 관리는 작성자 본인 책임입니다.</span>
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
          onClick={() => setComposeOpen(false)}
        >
          <div
            className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl sm:p-7"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div>
                <h3 className="text-[16px] font-semibold text-zinc-100">커뮤니티 글 올리기</h3>
                <p className="mt-0.5 text-[12px] text-zinc-400">
                  주제를 선택하고, 필요하면 스튜디오 분석 기록이나 데모 링크를 함께 올릴 수 있습니다.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreatePost(e)} className="mt-5 space-y-4">
              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-zinc-300">
                  글 주제
                </label>
                <div className="flex flex-wrap gap-2">
                  {(['DAW', 'AI', 'COLLAB'] as BoardCategoryId[]).map((cat) => {
                    const active = postCategory === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setPostCategory(cat)}
                        className={`rounded-lg border px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
                          active
                            ? 'border-[#1ed760] bg-[#1ed760]/15 text-[#4ade80]'
                            : 'border-white/[0.1] bg-[#18181b] text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {POST_TOPICS[cat].label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-zinc-300">
                  {postCategory === 'COLLAB' ? '제목 / 모집 분야' : '제목'}
                </label>
                <input
                  type="text"
                  maxLength={100}
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder={topicMeta.titlePlaceholder}
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3.5 py-2.5 text-[13.5px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/50 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="text-[12px] font-medium text-zinc-300">
                    {postCategory === 'COLLAB' ? '협업 내용 / 원하는 스타일' : '내용'}
                  </label>
                  <span className="font-mono-code text-[11px] text-zinc-500">
                    {postSummary.length} / 1500
                  </span>
                </div>
                <textarea
                  rows={6}
                  maxLength={1500}
                  value={postSummary}
                  onChange={(e) => setPostSummary(e.target.value)}
                  placeholder={topicMeta.bodyPlaceholder}
                  className="min-h-[150px] w-full resize-y rounded-lg border border-white/[0.1] bg-[#18181b] px-3.5 py-2.5 text-[13.5px] leading-relaxed text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/50 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[12px] font-medium text-zinc-300">
                  YouTube / SoundCloud 데모 링크 (선택)
                </label>
                <input
                  type="url"
                  value={postEmbedUrl}
                  onChange={(e) => setPostEmbedUrl(e.target.value)}
                  placeholder="https://soundcloud.com/... 또는 https://youtu.be/..."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3.5 py-2.5 text-[13.5px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/50 focus:outline-none"
                />
                <p className="mt-1.5 text-[11px] text-zinc-500">
                  YouTube · SoundCloud 링크만 등록할 수 있으며, 비로그인 외부인에게는 링크가 공개되지 않습니다.
                </p>
              </div>

              {/* Studio Analysis Selector + Emphasized Aspect Chips */}
              <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#141418] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-[12px] font-semibold text-zinc-200">
                    스튜디오 분석 기록 첨부 (선택)
                  </label>
                  {selectedTrack && (
                    <button
                      type="button"
                      onClick={() => setPostTitle(selectedTrack.title)}
                      className="rounded-md border border-white/[0.1] bg-[#18181b] px-2.5 py-1 text-[11px] font-medium text-zinc-300 transition hover:border-[#1ed760]/45 hover:text-[#1ed760]"
                    >
                      곡 이름을 제목에 넣기
                    </button>
                  )}
                </div>

                {studioTracks.length > 0 ? (
                  <select
                    value={selectedTrackId}
                    onChange={(e) => setSelectedTrackId(e.target.value)}
                    className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3.5 py-2 text-[13px] text-zinc-100 focus:border-[#1ed760]/50 focus:outline-none"
                  >
                    <option value="">첨부 안 함</option>
                    {studioTracks.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.title}
                        {t.score !== null ? ` · ${t.score}점` : ''}
                        {t.lufs !== null ? ` · ${t.lufs} LUFS` : ''}
                        {t.genre ? ` · ${t.genre}` : ''}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="text-[12px] text-zinc-500">
                    아직 이 브라우저에 저장된 스튜디오 분석 기록이 없습니다.
                  </div>
                )}

                {selectedTrack && (
                  <div className="space-y-2 border-t border-white/[0.06] pt-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                      <span className="text-zinc-400">함께 표시할 항목:</span>
                      <button
                        type="button"
                        onClick={() => setAttachScore((v) => !v)}
                        className={`rounded-md border px-2.5 py-1 font-medium transition ${
                          attachScore
                            ? 'border-[#1ed760]/50 bg-[#1ed760]/15 text-[#4ade80]'
                            : 'border-white/[0.1] bg-[#18181b] text-zinc-400'
                        }`}
                      >
                        종합 점수 ({selectedTrack.score ?? '-'}점)
                      </button>
                      <button
                        type="button"
                        onClick={() => setAttachLufs((v) => !v)}
                        className={`rounded-md border px-2.5 py-1 font-medium transition ${
                          attachLufs
                            ? 'border-[#1ed760]/50 bg-[#1ed760]/15 text-[#4ade80]'
                            : 'border-white/[0.1] bg-[#18181b] text-zinc-400'
                        }`}
                      >
                        음압 ({selectedTrack.lufs ?? '-'} LUFS)
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                      <span className="mr-1 text-zinc-400">강조 포인트:</span>
                      {HIGHLIGHT_PRESETS.map((tag) => {
                        const active = attachHighlight === tag;
                        return (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setAttachHighlight(active ? '' : tag)}
                            className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                              active
                                ? 'border-[#1ed760]/55 bg-[#1ed760]/15 font-semibold text-[#4ade80]'
                                : 'border-white/[0.08] bg-[#18181b] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            #{tag}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!selectedTrack && (
                  <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
                    <span className="mr-1 text-zinc-400">강조 포인트 (선택):</span>
                    {HIGHLIGHT_PRESETS.map((tag) => {
                      const active = attachHighlight === tag;
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() => setAttachHighlight(active ? '' : tag)}
                          className={`rounded-full border px-2.5 py-0.5 text-[11px] transition ${
                            active
                              ? 'border-[#1ed760]/55 bg-[#1ed760]/15 font-semibold text-[#4ade80]'
                              : 'border-white/[0.08] bg-[#18181b] text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {(postEmbedUrl.trim().length > 0 || Boolean(selectedTrack)) && (
                <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3.5 py-2.5 text-[11.5px] leading-relaxed text-amber-100">
                  <input
                    type="checkbox"
                    checked={demoDisclaimerChecked}
                    onChange={(e) => setDemoDisclaimerChecked(e.target.checked)}
                    className="mt-0.5 accent-[#1ed760]"
                  />
                  <span>
                    <strong>[필수 확인]</strong> 공유한 트랙 정보·외부 링크의 무단 복제·유포 및 저작권 분쟁에 대한 책임은 작성자 본인에게 있으며, 링크 공개·비공개 관리를 직접 수행함을 확인합니다.
                  </span>
                </label>
              )}

              {needsUgcAgreement && (
                <div className="space-y-2 rounded-lg border border-amber-400/35 bg-amber-500/10 px-3.5 py-3 text-[11.5px] leading-relaxed text-amber-100">
                  <div className="font-bold text-amber-200">
                    [필수 확인 · 최초 1회] 커뮤니티 이용 수칙 안내
                  </div>
                  <ul className="space-y-1 text-[11px] text-amber-100/90">
                    <li>• 타인에 대한 욕설·비방·인신공격·조롱성 댓글 및 게시글 작성을 금지합니다.</li>
                    <li>• 타인의 음원·가사·아트워크 등 저작물을 무단 업로드하거나 사칭하지 않습니다.</li>
                    <li>• 도배·스팸 및 커뮤니티 취지에 맞지 않는 영리·상업적 홍보 글을 올리지 않습니다.</li>
                    <li>• 위 수칙 위반 또는 신고 3회 누적 시 게시물이 즉시 자동 블라인드되며 계정이 제한될 수 있습니다.</li>
                  </ul>
                  <label className="flex cursor-pointer items-start gap-2 border-t border-amber-400/20 pt-2 font-medium text-amber-50">
                    <input
                      type="checkbox"
                      checked={ugcAgreedCheck}
                      onChange={(e) => setUgcAgreedCheck(e.target.checked)}
                      className="mt-0.5 accent-[#1ed760]"
                    />
                    <span>위 운영 수칙을 모두 확인했으며 위반 시 제재 및 자동 블라인드 처리에 동의합니다.</span>
                  </label>
                </div>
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
