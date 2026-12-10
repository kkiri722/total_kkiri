import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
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

type CommunityTabId = 'DAW' | 'AI' | 'COLLAB';

interface CommunityPostRow {
  id: string;
  user_id: string;
  category: CommunityTabId;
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

const COMMUNITY_TABS: Array<{
  id: CommunityTabId;
  label: string;
  desc: string;
  icon: typeof Sliders;
  headline: string;
}> = [
  {
    id: 'DAW',
    label: '1. 직접 제작 / DAW',
    desc: '믹스 · 보컬 · 밸런스',
    icon: Sliders,
    headline: 'DAW · 악기 · 보컬 직접 작업 트랙 피드백 보드',
  },
  {
    id: 'AI',
    label: '2. AI / Suno·Udio',
    desc: '프롬프트 · 마스터링 · 유통',
    icon: Cpu,
    headline: 'AI · 하이브리드 트랙 피드백 & 유통 팁 보드',
  },
  {
    id: 'COLLAB',
    label: '3. 협업 · 크레딧',
    desc: '보컬 · 믹싱 · 커버',
    icon: Users,
    headline: '뮤지션 협업 & 크레딧 매칭 보드',
  },
];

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
  const [activeTab, setActiveTab] = useState<CommunityTabId>('DAW');

  const [posts, setPosts] = useState<CommunityPostRow[]>([]);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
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

  const loadBoard = useCallback(async () => {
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
      toast.warning('제목과 피드백 요청 내용을 입력해 주세요.');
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
        category: activeTab,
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
      toast.warning('구체적인 피드백을 위해 최소 20자 이상 작성해 주세요. (리워드 기준 50자+)');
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
    <div className="mx-auto flex min-h-[calc(100vh-52px)] w-full max-w-[1600px] flex-1 flex-col px-3 pb-4 pt-4 sm:px-5">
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
                  SoundCloud / YouTube 링크와 스튜디오 분석 점수를 첨부해 믹싱·유통 피드백을 주고받습니다.
                </p>
              </div>

              <button
                type="button"
                onClick={() => void handleOpenCompose()}
                disabled={schemaPending}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" strokeWidth={2} />
                <span>피드백 글 올리기</span>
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
                  아직 등록된 {activeTab} 트랙이 없습니다.
                </p>
                <p className="mt-1.5 max-w-md text-[12.5px] text-zinc-500">
                  첫 번째 트랙을 올려 피드백을 받아보거나, 스튜디오에서 먼저 곡을 분석해 보세요.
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
                            {post.embed_url && (
                              <a
                                href={post.embed_url}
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
                            <span>피드백</span>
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
                              아직 피드백 댓글이 없습니다. 첫 번째 피드백을 남겨보세요.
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
                              placeholder="믹싱·보컬·음압 관련 구체적인 피드백을 20자 이상 작성해 주세요..."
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
              <h3 className="text-[13px] font-semibold text-zinc-100">Give-to-Get 피드백 규칙</h3>
              <ul className="mt-3 space-y-2.5 text-[12px] text-zinc-400">
                <li className="flex items-start justify-between gap-2 border-b border-white/[0.06] pb-2">
                  <span>첫 글 작성 조건</span>
                  <span className="font-mono-code text-zinc-200">통합 계정 + UGC 동의</span>
                </li>
                <li className="flex items-start justify-between gap-2 border-b border-white/[0.06] pb-2">
                  <span>구조화 피드백 (60초+50자)</span>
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
                {activeTab} 보드에 피드백 글 올리기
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
                <label className="mb-1 block text-[11.5px] text-zinc-400">트랙 제목</label>
                <input
                  type="text"
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="예: 밤의 산책 (Mix v2)"
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">
                  피드백 요청 내용 / 질문
                </label>
                <textarea
                  rows={3}
                  value={postSummary}
                  onChange={(e) => setPostSummary(e.target.value)}
                  placeholder="예: 후렴 보컬 3kHz 영역이 살짝 묻히는 것 같아 밸런스 의견 부탁드립니다."
                  className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">
                  SoundCloud / YouTube 비공개·일부공개 링크 (선택)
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
