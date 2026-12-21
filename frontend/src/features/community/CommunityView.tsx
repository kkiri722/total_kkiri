import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  CheckCircle2,
  ExternalLink,
  Flag,
  Headphones,
  Link2,
  Lock,
  MessageSquare,
  Pencil,
  Plus,
  ShieldAlert,
  Shuffle,
  Sparkles,
  Trash2,
  UserX,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../shared/auth/AuthContext';
import { getFreshAccessToken, supabase } from '../../shared/auth/supabaseClient';
import { useHubEconomy } from '../../shared/economy/HubEconomyContext';
import { useWorkGuard } from '../../shared/guard/WorkGuardContext';
import { resolveApiUrl } from '../release/api/client';
import { extractMetrics, HISTORY_STORAGE_KEY } from '../studio/utils/historyGrowth';
import { lazyWithRetry } from '../../shared/utils/lazyWithRetry';
import {
  checkContentSafety,
  checkRateLimit,
  extractLinkHostname,
  isAllowedCommunityMediaUrl,
  isEditedRecord,
  isTrustedCommunityLink,
  recordRateLimitHit,
  splitTextWithLinks,
} from './communitySafety';
import {
  getCurrentLoungePoll,
  getDailyDefaultInspiration,
  pickRandomInspiration,
  type InspirationCard,
} from './loungeData';

const PersonalStudioView = lazyWithRetry(() =>
  import('./studio/PersonalStudioView').then((m) => ({
    default: m.PersonalStudioView,
  })),
);

type CommunityTabId = 'room' | 'board' | 'lounge';
function parseCommunityTab(raw: string | null): CommunityTabId {
  if (raw === 'board' || raw === 'lounge') return raw;
  return 'room';
}
const LOUNGE_POLL_STORAGE_KEY = 'kkiri_lounge_poll_votes_v1';

function pickInspirationKkiri(genre: string): string {
  if (/힙합|트랩|붐뱁|랩|Hip|Trap/i.test(genre)) return '/assets/studio/kkiri/kkiri-hoodie.webp';
  if (/인디|어쿠스틱|발라드|포크|록|Indie|Acoustic|Rock|Ballad/i.test(genre)) {
    return '/assets/studio/kkiri/kkiri-indie.webp';
  }
  if (/EDM|하우스|신스|일렉|팝|Pop|Synth|House|Disco|Funk/i.test(genre)) {
    return '/assets/studio/kkiri/kkiri-dj.webp';
  }
  return '/assets/studio/kkiri/kkiri-engineer.webp';
}

type BoardCategoryId = 'COLLAB' | 'DAW' | 'AI';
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
  updated_at?: string | null;
  edited_at?: string | null;
  is_admin_author?: boolean | null;
}

interface CommunityCommentRow {
  id: string;
  post_id: string;
  user_id: string;
  listened_seconds: number;
  body: string;
  is_helpful: boolean;
  created_at: string;
  updated_at?: string | null;
  edited_at?: string | null;
  is_admin_author?: boolean | null;
}

const POST_TOPICS: Record<
  BoardCategoryId,
  {
    label: string;
    titlePlaceholder: string;
    bodyPlaceholder: string;
    badgeClass: string;
    lightBadgeClass: string;
  }
> = {
  DAW: {
    label: '피드백',
    titlePlaceholder: '예: 밤의 산책 (Mix v2)',
    bodyPlaceholder: '예: 후렴 보컬 밸런스나 저역대 정리 의견 부탁드립니다.',
    badgeClass: 'border-[#1ed760]/35 bg-[#1ed760]/12 text-[#4ade80]',
    lightBadgeClass: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  },
  AI: {
    label: 'AI',
    titlePlaceholder: '예: Suno + 보컬 믹스 데모 공유',
    bodyPlaceholder: '예: AI 트랙 마스터링 톤이나 프롬프트 팁을 자유롭게 나눠보세요.',
    badgeClass: 'border-sky-400/35 bg-sky-500/12 text-sky-300',
    lightBadgeClass: 'border-sky-200 bg-sky-50 text-sky-700',
  },
  COLLAB: {
    label: '협업',
    titlePlaceholder: '예: [R&B] 보컬 탑라인 / 믹싱 파트너 구합니다',
    bodyPlaceholder: '예: BPM 92 감성 R&B 트랙입니다. 함께 작업하실 분 찾습니다.',
    badgeClass: 'border-purple-400/35 bg-purple-500/12 text-purple-300',
    lightBadgeClass: 'border-violet-200 bg-violet-50 text-violet-700',
  },
};

const TOPIC_FILTER_LIST: Array<{ id: TopicFilterId; label: string }> = [
  { id: 'ALL', label: '전체' },
  { id: 'DAW', label: '피드백' },
  { id: 'AI', label: 'AI' },
  { id: 'COLLAB', label: '협업' },
];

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

function formatBoardDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;
}

function formatBoardDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${formatBoardDate(iso)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isMissingColumnError(err: { code?: string; message?: string } | null | undefined): boolean {
  if (!err) return false;
  const msg = `${err.code || ''} ${err.message || ''}`.toLowerCase();
  return err.code === '42703' || msg.includes('does not exist') || msg.includes('schema cache');
}

function renderTextWithLinks(
  rawText: string,
  onUnverifiedLink: (target: { href: string; host: string }) => void,
) {
  const segments = splitTextWithLinks(rawText);
  return segments.map((seg, idx) =>
    seg.type === 'link' ? (
      <a
        key={`lnk-${idx}-${seg.href}`}
        href={seg.href}
        target="_blank"
        rel="ugc nofollow noopener noreferrer"
        onClick={(e) => {
          e.stopPropagation();
          if (!isTrustedCommunityLink(seg.href)) {
            e.preventDefault();
            onUnverifiedLink({ href: seg.href, host: extractLinkHostname(seg.href) });
          }
        }}
        className="break-all font-medium text-emerald-700 underline decoration-emerald-600/50 underline-offset-2 transition hover:text-emerald-900"
      >
        {seg.label}
      </a>
    ) : (
      <span key={`txt-${idx}`}>{seg.value}</span>
    ),
  );
}

export function CommunityView() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const { economy, completeMission } = useHubEconomy();
  const isAdmin = Boolean(
    economy?.is_admin || user?.email?.trim().toLowerCase() === '436dus@gmail.com',
  );
  const myDisplayName = useMemo(
    () =>
      String(
        user?.user_metadata?.display_name ||
          user?.user_metadata?.full_name ||
          user?.email?.split('@')[0] ||
          '나',
      ),
    [user],
  );
  const [searchParams, setSearchParams] = useSearchParams();
  const { confirmNavigation } = useWorkGuard();
  const activeTab = parseCommunityTab(searchParams.get('tab'));
  const handleSelectTab = useCallback(
    (tabId: CommunityTabId) => {
      if (tabId === activeTab) return;
      confirmNavigation(() => {
        const next = new URLSearchParams(searchParams);
        if (tabId === 'room') {
          next.delete('tab');
        } else {
          next.set('tab', tabId);
        }
        setSearchParams(next, { replace: true });
      });
    },
    [activeTab, confirmNavigation, searchParams, setSearchParams],
  );
  const [topicFilter, setTopicFilter] = useState<TopicFilterId>('ALL');
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});

  // Lounge: Inspiration Card & 1-Click Musician Poll
  const [inspiration, setInspiration] = useState<InspirationCard>(() =>
    getDailyDefaultInspiration(),
  );
  const currentPoll = useMemo(() => getCurrentLoungePoll(), []);
  const [pollVotes, setPollVotes] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem(LOUNGE_POLL_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as unknown) : {};
      return parsed && typeof parsed === 'object'
        ? (parsed as Record<string, string>)
        : {};
    } catch {
      return {};
    }
  });
  const selectedPollOptionId = pollVotes[currentPoll.id] ?? null;

  const handleVotePoll = (optionId: string) => {
    setPollVotes((prev) => {
      const next = { ...prev, [currentPoll.id]: optionId };
      try {
        localStorage.setItem(LOUNGE_POLL_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const [posts, setPosts] = useState<CommunityPostRow[]>([]);
  const [blockedUserIds, setBlockedUserIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [schemaPending, setSchemaPending] = useState(false);

  // Create / Edit Post Modal
  const [composeOpen, setComposeOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<CommunityPostRow | null>(null);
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

  // Expanded Comments + Edit/Delete Comment
  const [expandedPostId, setExpandedPostId] = useState<string | null>(null);
  const [commentsByPost, setCommentsByPost] = useState<Record<string, CommunityCommentRow[]>>({});
  const [commentInput, setCommentInput] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentBody, setEditingCommentBody] = useState('');
  const [savingCommentEdit, setSavingCommentEdit] = useState(false);
  const [deleteCommentTarget, setDeleteCommentTarget] = useState<CommunityCommentRow | null>(null);
  const [deletingComment, setDeletingComment] = useState(false);

  // Report, Delete, External Link & Rules Modals
  const [reportTarget, setReportTarget] = useState<{
    type: 'post' | 'comment';
    id: string;
    label: string;
    postId?: string;
  } | null>(null);
  const [reportReason, setReportReason] = useState('스팸 / 무단 도용 의심');
  const [deleteTarget, setDeleteTarget] = useState<CommunityPostRow | null>(null);
  const [deletingPost, setDeletingPost] = useState(false);
  const [externalLinkTarget, setExternalLinkTarget] = useState<{
    href: string;
    host: string;
  } | null>(null);
  const [rulesModalOpen, setRulesModalOpen] = useState(false);

  // Daily 3-Minute Zero-API Audio Quiz State
  const [quizQuestions, setQuizQuestions] = useState<
    Array<{ id: string; category: string; prompt: string; options: string[] }>
  >([]);
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizResult, setQuizResult] = useState<{
    correct_count: number;
    total: number;
    passed: boolean;
    results: Array<{ question_id: string; is_correct: boolean; explanation: string }>;
  } | null>(null);
  const [quizSubmitting, setQuizSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    void fetch(resolveApiUrl('/api/hub/daily-quiz'))
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { questions?: Array<{ id: string; category: string; prompt: string; options: string[] }> } | null) => {
        if (!active || !d?.questions) return;
        setQuizQuestions(d.questions);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const handleSubmitDailyQuiz = async () => {
    if (quizSubmitting || quizQuestions.length === 0) return;
    if (Object.keys(quizAnswers).length < quizQuestions.length) {
      toast.warning('3문항을 모두 선택해 주세요.');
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
            selected_index: quizAnswers[q.id] ?? 0,
          })),
        }),
      });
      if (!res.ok) throw new Error('채점에 실패했습니다.');
      const data = (await res.json()) as {
        correct_count: number;
        total: number;
        passed: boolean;
        results: Array<{ question_id: string; is_correct: boolean; explanation: string }>;
      };
      setQuizResult(data);
      if (data.passed) {
        if (user) {
          void completeMission('daily_quiz');
        } else {
          toast.success(`${data.correct_count}/${data.total} 정답! 로그인하면 퀴즈 미션 조개를 받을 수 있습니다.`);
        }
      } else {
        toast.info(`${data.correct_count}/${data.total} 정답 (2문항 이상 정답 시 미션 완료)`);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '퀴즈 채점 중 오류가 발생했습니다.');
    } finally {
      setQuizSubmitting(false);
    }
  };

  const studioTracks = useMemo(() => readLocalStudioTracks(), [composeOpen]);
  const selectedTrack = useMemo(
    () => studioTracks.find((t) => t.id === selectedTrackId) ?? null,
    [studioTracks, selectedTrackId],
  );
  const topicMeta = POST_TOPICS[postCategory];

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

      const primaryPostRes = await supabase
        .from('community_posts')
        .select(
          'id, user_id, category, title, summary, embed_url, studio_score, lufs_value, status, created_at, updated_at, edited_at, is_admin_author',
        )
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(50);

      let postRows: CommunityPostRow[] | null =
        (primaryPostRes.data as CommunityPostRow[] | null) ?? null;
      let postErr = primaryPostRes.error;

      if (postErr && isMissingColumnError(postErr)) {
        const fallbackPostRes = await supabase
          .from('community_posts')
          .select(
            'id, user_id, category, title, summary, embed_url, studio_score, lufs_value, status, created_at, updated_at',
          )
          .eq('status', 'active')
          .order('created_at', { ascending: false })
          .limit(50);
        postRows = (fallbackPostRes.data as CommunityPostRow[] | null) ?? null;
        postErr = fallbackPostRes.error;
      }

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
      const loadedPosts = (postRows || []) as CommunityPostRow[];
      setPosts(loadedPosts);

      if (loadedPosts.length > 0) {
        const postIds = loadedPosts.map((p) => p.id);
        const { data: commentRows } = await supabase
          .from('community_comments')
          .select('post_id')
          .eq('status', 'active')
          .in('post_id', postIds);
        if (Array.isArray(commentRows)) {
          const counts: Record<string, number> = {};
          for (const row of commentRows) {
            const pid = String((row as { post_id: string }).post_id);
            counts[pid] = (counts[pid] ?? 0) + 1;
          }
          setCommentCounts(counts);
        }
      } else {
        setCommentCounts({});
      }
    } finally {
      setLoading(false);
    }
  }, [user?.id]);

  useEffect(() => {
    void loadBoard();
  }, [loadBoard]);

  const visiblePosts = useMemo(
    () =>
      posts.filter((p) => {
        if (!p.is_admin_author && blockedUserIds.includes(p.user_id)) return false;
        if (topicFilter !== 'ALL' && p.category !== topicFilter) return false;
        return true;
      }),
    [posts, blockedUserIds, topicFilter],
  );

  const selectedPost = useMemo(
    () => visiblePosts.find((p) => p.id === expandedPostId) ?? null,
    [visiblePosts, expandedPostId],
  );
  const selectedRowNumber = useMemo(() => {
    if (!selectedPost) return null;
    const idx = visiblePosts.findIndex((p) => p.id === selectedPost.id);
    return idx >= 0 ? visiblePosts.length - idx : null;
  }, [visiblePosts, selectedPost]);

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
    setEditingPost(null);
    setPostCategory(topicFilter === 'ALL' ? 'DAW' : topicFilter);
    setPostTitle('');
    setPostSummary('');
    setPostEmbedUrl('');
    setDemoDisclaimerChecked(false);
    setSelectedTrackId('');
    setAttachScore(true);
    setAttachLufs(true);
    setAttachHighlight('');
    setComposeOpen(true);
  };

  const handleOpenEditPost = (post: CommunityPostRow) => {
    if (!user || user.id !== post.user_id) return;
    setEditingPost(post);
    setNeedsUgcAgreement(false);
    setUgcAgreedCheck(true);
    setPostCategory(post.category);
    setPostTitle(post.title);
    setPostSummary(post.summary);
    setPostEmbedUrl(post.embed_url ?? '');
    setDemoDisclaimerChecked(Boolean(post.embed_url));
    setSelectedTrackId('');
    setAttachHighlight('');
    setComposeOpen(true);
  };

  const handleCreatePost = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase || !user) return;

    const title = postTitle.trim();
    const rawSummary = postSummary.trim();
    if (!title || !rawSummary) {
      toast.warning('제목과 내용을 입력해 주세요.');
      return;
    }

    const cleanEmbedUrl = postEmbedUrl.trim();
    if (cleanEmbedUrl && !isAllowedCommunityMediaUrl(cleanEmbedUrl)) {
      toast.warning('외부 데모 링크는 YouTube 또는 SoundCloud 주소만 등록할 수 있습니다.');
      return;
    }

    if (editingPost) {
      const safety = checkContentSafety(`${title}\n${rawSummary}`);
      if (!safety.ok) {
        toast.warning(safety.reason);
        return;
      }
      if (cleanEmbedUrl && !demoDisclaimerChecked) {
        toast.warning('트랙·링크 공유 시 데모곡 관리 및 책임 안내를 확인해 주세요.');
        return;
      }

      const nextEmbedUrl = cleanEmbedUrl || null;
      if (
        postCategory === editingPost.category &&
        title === editingPost.title &&
        rawSummary === editingPost.summary &&
        nextEmbedUrl === (editingPost.embed_url ?? null)
      ) {
        setComposeOpen(false);
        setEditingPost(null);
        toast.info('변경된 내용이 없습니다.');
        return;
      }

      setSubmittingPost(true);
      try {
        const nowIso = new Date().toISOString();
        let updateRes = await supabase
          .from('community_posts')
          .update({
            category: postCategory,
            title,
            summary: rawSummary,
            embed_url: nextEmbedUrl,
            updated_at: nowIso,
            edited_at: nowIso,
          })
          .eq('id', editingPost.id)
          .eq('user_id', user.id)
          .select('id');

        if (updateRes.error && isMissingColumnError(updateRes.error)) {
          updateRes = await supabase
            .from('community_posts')
            .update({
              category: postCategory,
              title,
              summary: rawSummary,
              embed_url: nextEmbedUrl,
              updated_at: nowIso,
            })
            .eq('id', editingPost.id)
            .eq('user_id', user.id)
            .select('id');
        }
        if (updateRes.error) throw updateRes.error;
        if (!updateRes.data || updateRes.data.length === 0) {
          toast.error('게시글 수정 권한이 없거나 대상을 찾을 수 없습니다.');
          return;
        }

        setPosts((prev) =>
          prev.map((p) =>
            p.id === editingPost.id
              ? {
                  ...p,
                  category: postCategory,
                  title,
                  summary: rawSummary,
                  embed_url: nextEmbedUrl,
                  updated_at: nowIso,
                  edited_at: nowIso,
                }
              : p,
          ),
        );
        toast.success('게시글을 수정했습니다.');
        setComposeOpen(false);
        setEditingPost(null);
        setPostTitle('');
        setPostSummary('');
        setPostEmbedUrl('');
        setDemoDisclaimerChecked(false);
      } catch (err) {
        toast.error(err instanceof Error ? err.message : '게시글 수정에 실패했습니다.');
      } finally {
        setSubmittingPost(false);
      }
      return;
    }

    if (needsUgcAgreement && !ugcAgreedCheck) {
      toast.warning('커뮤니티 이용 수칙에 동의해 주세요.');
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
      void completeMission('community_activity');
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

  const fetchCommentsForPost = useCallback(async (postId: string) => {
    if (!supabase) return;
    const primaryRes = await supabase
      .from('community_comments')
      .select(
        'id, post_id, user_id, listened_seconds, body, is_helpful, created_at, updated_at, edited_at, is_admin_author',
      )
      .eq('post_id', postId)
      .eq('status', 'active')
      .order('created_at', { ascending: true });

    let commentData: CommunityCommentRow[] | null =
      (primaryRes.data as CommunityCommentRow[] | null) ?? null;
    let commentErr = primaryRes.error;

    if (commentErr && isMissingColumnError(commentErr)) {
      const fallbackRes = await supabase
        .from('community_comments')
        .select('id, post_id, user_id, listened_seconds, body, is_helpful, created_at')
        .eq('post_id', postId)
        .eq('status', 'active')
        .order('created_at', { ascending: true });
      commentData = (fallbackRes.data as CommunityCommentRow[] | null) ?? null;
      commentErr = fallbackRes.error;
    }

    if (!commentErr && Array.isArray(commentData)) {
      const rows = commentData;
      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: rows,
      }));
      setCommentCounts((prev) => ({
        ...prev,
        [postId]: rows.length,
      }));
    }
  }, []);

  const handleToggleComments = async (postId: string) => {
    setExpandedPostId(postId);
    setCommentInput('');
    setEditingCommentId(null);
    setEditingCommentBody('');
    await fetchCommentsForPost(postId);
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
      void completeMission('community_activity');
      await fetchCommentsForPost(postId);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '댓글 등록에 실패했습니다.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleStartEditComment = (comment: CommunityCommentRow) => {
    if (!user || user.id !== comment.user_id) return;
    setEditingCommentId(comment.id);
    setEditingCommentBody(comment.body);
  };

  const handleCancelEditComment = () => {
    setEditingCommentId(null);
    setEditingCommentBody('');
  };

  const handleSaveCommentEdit = async (postId: string, comment: CommunityCommentRow) => {
    if (!user || user.id !== comment.user_id || !supabase || savingCommentEdit) return;
    const body = editingCommentBody.trim();
    if (body.length < 5) {
      toast.warning('댓글은 최소 5자 이상 작성해 주세요.');
      return;
    }
    if (body === comment.body) {
      handleCancelEditComment();
      toast.info('변경된 내용이 없습니다.');
      return;
    }
    const safety = checkContentSafety(body);
    if (!safety.ok) {
      toast.warning(safety.reason);
      return;
    }

    setSavingCommentEdit(true);
    try {
      const nowIso = new Date().toISOString();
      const res = await supabase
        .from('community_comments')
        .update({
          body,
          updated_at: nowIso,
          edited_at: nowIso,
        })
        .eq('id', comment.id)
        .eq('user_id', user.id)
        .select('id');

      if (res.error) {
        if (isMissingColumnError(res.error)) {
          toast.error('댓글 수정을 위해 Supabase에서 004_community_edit_delete.sql 마이그레이션을 먼저 실행해 주세요.');
        } else {
          toast.error(res.error.message || '댓글 수정에 실패했습니다.');
        }
        return;
      }
      if (!res.data || res.data.length === 0) {
        toast.error('댓글 수정 권한이 없습니다. (Supabase 004_community_edit_delete.sql RLS 확인 필요)');
        return;
      }

      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).map((item) =>
          item.id === comment.id
            ? { ...item, body, updated_at: nowIso, edited_at: nowIso }
            : item,
        ),
      }));
      handleCancelEditComment();
      toast.success('댓글을 수정했습니다.');
    } finally {
      setSavingCommentEdit(false);
    }
  };

  const handleDeleteComment = async () => {
    if (!deleteCommentTarget || !user || deletingComment) return;
    const commentId = deleteCommentTarget.id;
    const postId = deleteCommentTarget.post_id;
    const isMine = deleteCommentTarget.user_id === user.id;

    setDeletingComment(true);
    try {
      if (isMine && supabase) {
        const { data, error } = await supabase
          .from('community_comments')
          .delete()
          .eq('id', commentId)
          .eq('user_id', user.id)
          .select('id');
        if (error) {
          toast.error('댓글 삭제 중 오류가 발생했습니다.');
          return;
        }
        if (!data || data.length === 0) {
          toast.error('댓글 삭제 권한이 없습니다. (Supabase 004_community_edit_delete.sql RLS 확인 필요)');
          return;
        }
      } else if (isAdmin) {
        const token = await getFreshAccessToken();
        if (!token) {
          toast.error('관리자 인증 세션을 확인할 수 없습니다.');
          return;
        }
        const res = await fetch(
          resolveApiUrl(`/api/hub/community/comments/${encodeURIComponent(commentId)}`),
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { detail?: string } | null;
          toast.error(err?.detail || '관리자 댓글 삭제에 실패했습니다.');
          return;
        }
      } else {
        toast.error('댓글 삭제 권한이 없습니다.');
        return;
      }

      setCommentsByPost((prev) => ({
        ...prev,
        [postId]: (prev[postId] || []).filter((item) => item.id !== commentId),
      }));
      setCommentCounts((prev) => ({
        ...prev,
        [postId]: Math.max(0, (prev[postId] ?? 1) - 1),
      }));
      if (editingCommentId === commentId) {
        handleCancelEditComment();
      }
      setDeleteCommentTarget(null);
      toast.success(isAdmin && !isMine ? '관리자 권한으로 댓글을 삭제했습니다.' : '댓글을 삭제했습니다.');
    } finally {
      setDeletingComment(false);
    }
  };

  const handleDeletePost = async () => {
    if (!deleteTarget || !user || deletingPost) return;
    const postId = deleteTarget.id;
    const isMine = deleteTarget.user_id === user.id;

    setDeletingPost(true);
    try {
      if (isMine && supabase) {
        const { error } = await supabase
          .from('community_posts')
          .delete()
          .eq('id', postId)
          .eq('user_id', user.id);
        if (error) {
          toast.error('삭제 권한이 없거나 오류가 발생했습니다.');
          return;
        }
      } else if (isAdmin) {
        const token = await getFreshAccessToken();
        if (!token) {
          toast.error('관리자 인증 세션을 확인할 수 없습니다.');
          return;
        }
        const res = await fetch(
          resolveApiUrl(`/api/hub/community/posts/${encodeURIComponent(postId)}`),
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (!res.ok) {
          const err = (await res.json().catch(() => null)) as { detail?: string } | null;
          toast.error(err?.detail || '관리자 게시글 삭제에 실패했습니다.');
          return;
        }
      } else {
        toast.error('삭제 권한이 없습니다.');
        return;
      }

      setPosts((prev) => prev.filter((p) => p.id !== postId));
      if (expandedPostId === postId) {
        setExpandedPostId(null);
      }
      setDeleteTarget(null);
      toast.success(isAdmin && !isMine ? '관리자 권한으로 게시글을 삭제했습니다.' : '게시글을 삭제했습니다.');
    } finally {
      setDeletingPost(false);
    }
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
      if (error.code === 'P0001' && error.message) {
        toast.info(error.message);
      } else {
        toast.error('차단 처리 중 오류가 발생했습니다.');
      }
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
      target_type: reportTarget.type,
      target_id: reportTarget.id,
      reason: reportReason,
    });
    if (error) {
      if (error.code === 'P0001' && error.message) {
        toast.info(error.message);
      } else {
        toast.error(
          error.code === '23505'
            ? reportTarget.type === 'comment'
              ? '이미 신고한 댓글입니다.'
              : '이미 신고한 게시물입니다.'
            : '신고 접수 중 오류가 발생했습니다.',
        );
      }
      setReportTarget(null);
      return;
    }
    toast.success('신고가 접수되었습니다. (3명 이상 누적 시 자동 블라인드)');
    const targetSnapshot = reportTarget;
    setReportTarget(null);
    if (targetSnapshot.type === 'comment' && targetSnapshot.postId) {
      await fetchCommentsForPost(targetSnapshot.postId);
    } else {
      await loadBoard();
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-68px)] w-full max-w-[1360px] flex-1 flex-col px-3 pb-4 pt-4 sm:px-5">
      {/* Folder-Tab Strip (게시판 · 라운지) */}
      <nav
        aria-label="커뮤니티 보드 탭"
        className="relative z-10 -mb-px flex flex-wrap items-end gap-1"
      >
        {(
          [
            { id: 'room', label: '내 작업실', icon: Headphones, badge: 'Beta' },
            { id: 'board', label: '게시판', icon: MessageSquare, badge: '' },
            { id: 'lounge', label: '라운지', icon: Sparkles, badge: '' },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => handleSelectTab(tab.id)}
              className={`group relative flex items-center gap-2 rounded-t-xl border border-b-0 px-3.5 py-2 text-left transition ${
                isActive
                  ? 'z-10 border-[#25252D] border-t-2 border-t-[#1ed760] bg-[#101014] pb-2.5 text-white'
                  : 'cursor-pointer border-[#30303A] bg-[#15151A] text-[#D4D4D8] hover:border-[#3F3F4C] hover:bg-[#1B1B22] hover:text-white'
              }`}
            >
              <span
                className={`flex h-[18px] w-[18px] items-center justify-center rounded ${
                  isActive ? 'bg-[#1ed760] text-[#09090b]' : 'bg-[#272730] text-[#D4D4D8]'
                }`}
              >
                <Icon className="h-3 w-3" strokeWidth={2.2} />
              </span>
              <span className="text-[13px] font-bold tracking-tight">{tab.label}</span>
              {tab.badge && (
                <span className="rounded-full border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-bold leading-none text-amber-300">
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Attached Workspace Frame */}
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-2xl rounded-tl-none border border-[#25252D] bg-[#101014] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.4)] sm:p-6">
        {activeTab === 'board' ? (
          <div className="flex min-h-0 flex-1 flex-col space-y-4">
            {/* Top Header Row */}
            <div className="flex flex-wrap items-center justify-between gap-3">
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

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setRulesModalOpen(true)}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#16161B] px-3 py-2 text-[12px] font-medium text-zinc-300 transition hover:border-white/[0.22] hover:text-white"
                >
                  <ShieldAlert className="h-3.5 w-3.5 text-zinc-400" strokeWidth={1.8} />
                  <span>이용 수칙 · 음원 보호</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleOpenCompose()}
                  disabled={schemaPending}
                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12.5px] font-bold text-[#09090b] transition hover:brightness-105 disabled:opacity-50"
                >
                  <Plus className="h-4 w-4" strokeWidth={2.2} />
                  <span>글쓰기</span>
                </button>
              </div>
            </div>

            {/* Soft-Gray Inven-Style Bulletin Board Box (Spacious Full-Height) */}
            <div className="flex min-h-[540px] flex-1 flex-col overflow-hidden rounded-xl border border-zinc-300/80 bg-[#F3F4F6] text-zinc-900 shadow-sm">
              {selectedPost ? (
                /* Dedicated Article Detail View */
                (() => {
                  const rawPostComments = commentsByPost[selectedPost.id] || [];
                  const postComments = rawPostComments.filter(
                    (c) => Boolean(c.is_admin_author) || !blockedUserIds.includes(c.user_id),
                  );
                  const commentCount =
                    commentsByPost[selectedPost.id] !== undefined
                      ? postComments.length
                      : (commentCounts[selectedPost.id] ?? 0);
                  const isMine = user?.id === selectedPost.user_id;
                  const isPostByAdmin = Boolean(selectedPost.is_admin_author || (isMine && isAdmin));
                  const authorLabel = isPostByAdmin
                    ? '[관리자]'
                    : isMine
                      ? myDisplayName
                      : `뮤지션_${selectedPost.user_id.slice(0, 4)}`;
                  const topic = POST_TOPICS[selectedPost.category] ?? POST_TOPICS.DAW;
                  const hasValidLink = Boolean(
                    selectedPost.embed_url &&
                      isAllowedCommunityMediaUrl(selectedPost.embed_url),
                  );
                  const isPostEdited = isEditedRecord(
                    selectedPost.created_at,
                    selectedPost.edited_at,
                    selectedPost.updated_at,
                  );
                  return (
                    <div className="flex flex-1 flex-col bg-[#F3F4F6]">
                      {/* Detail Top Navigation Bar */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-300/80 bg-[#EAECEF] px-4 py-2.5 sm:px-6">
                        <button
                          type="button"
                          onClick={() => setExpandedPostId(null)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-300 bg-[#F8F9FA] px-2.5 py-1 text-[12px] font-semibold text-zinc-700 transition hover:bg-zinc-200/70 hover:text-zinc-900"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>목록으로</span>
                        </button>
                        <div className="flex items-center gap-2 text-[12px]">
                          <span
                            className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${topic.lightBadgeClass}`}
                          >
                            {topic.label}
                          </span>
                          {selectedRowNumber !== null && (
                            <span className="font-mono-code text-[11.5px] text-zinc-500">
                              No.{selectedRowNumber}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Article Header */}
                      <div className="border-b border-zinc-300/80 px-5 py-5 sm:px-7">
                        <h3 className="text-[18px] font-bold tracking-tight text-zinc-900 sm:text-[20px]">
                          {selectedPost.title}
                        </h3>
                        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[12px] text-zinc-600">
                          <div className="flex flex-wrap items-center gap-2">
                            {isPostByAdmin ? (
                              <span className="rounded border border-emerald-300 bg-emerald-100/80 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800">
                                [관리자]
                              </span>
                            ) : (
                              <span className="font-semibold text-zinc-800">{authorLabel}</span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="tabular-nums">
                              {formatBoardDate(selectedPost.created_at)}
                            </span>
                            {isPostEdited && (
                              <span
                                title={
                                  formatBoardDateTime(
                                    selectedPost.edited_at || selectedPost.updated_at,
                                  )
                                    ? `수정일: ${formatBoardDateTime(selectedPost.edited_at || selectedPost.updated_at)}`
                                    : '수정된 게시글'
                                }
                                className="text-[11px] text-zinc-400"
                              >
                                (수정됨)
                              </span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span>
                              댓글 <strong className="font-semibold text-zinc-800">{commentCount}</strong>
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {isMine && (
                              <button
                                type="button"
                                onClick={() => handleOpenEditPost(selectedPost)}
                                title="게시글 수정"
                                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-300 bg-[#F8F9FA] px-2.5 py-1 text-[11.5px] text-zinc-700 transition hover:border-emerald-400 hover:bg-emerald-50 hover:text-emerald-800"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                <span>수정</span>
                              </button>
                            )}
                            {(isMine || isAdmin) && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(selectedPost)}
                                title={isAdmin && !isMine ? '관리자 권한으로 삭제' : '삭제'}
                                className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-300 bg-[#F8F9FA] px-2.5 py-1 text-[11.5px] text-zinc-700 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                <span>삭제</span>
                              </button>
                            )}
                            {!isMine && !isPostByAdmin && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setReportTarget({
                                      type: 'post',
                                      id: selectedPost.id,
                                      label: selectedPost.title,
                                    })
                                  }
                                  title="신고"
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-300 bg-[#F8F9FA] px-2.5 py-1 text-[11.5px] text-zinc-700 transition hover:border-red-300 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Flag className="h-3.5 w-3.5" />
                                  <span>신고</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void handleBlockAuthor(selectedPost.user_id)}
                                  title="작성자 차단"
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-zinc-300 bg-[#F8F9FA] px-2.5 py-1 text-[11.5px] text-zinc-700 transition hover:bg-zinc-200/70 hover:text-zinc-900"
                                >
                                  <UserX className="h-3.5 w-3.5" />
                                  <span>차단</span>
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Article Body (Spacious) */}
                      <div className="min-h-[220px] flex-1 space-y-5 px-5 py-6 sm:px-7">
                        <p className="whitespace-pre-wrap break-words text-[14px] leading-7 text-zinc-800">
                          {renderTextWithLinks(selectedPost.summary, setExternalLinkTarget)}
                        </p>

                        {(selectedPost.studio_score !== null ||
                          selectedPost.lufs_value !== null ||
                          hasValidLink) && (
                          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-300/80 bg-[#EAECEF] p-4">
                            <div className="flex flex-wrap items-center gap-2 text-[12px]">
                              {selectedPost.studio_score !== null && (
                                <span className="font-mono-code rounded border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">
                                  SCORE {selectedPost.studio_score}
                                </span>
                              )}
                              {selectedPost.lufs_value !== null && (
                                <span className="font-mono-code rounded border border-zinc-300 bg-[#F8F9FA] px-2.5 py-1 text-zinc-700">
                                  {selectedPost.lufs_value} LUFS
                                </span>
                              )}
                            </div>

                            {hasValidLink &&
                              selectedPost.embed_url &&
                              (user ? (
                                <a
                                  href={selectedPost.embed_url.trim()}
                                  target="_blank"
                                  rel="ugc nofollow noreferrer"
                                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-[12px] font-semibold text-emerald-800 transition hover:bg-emerald-100"
                                >
                                  <span>트랙 링크 듣기</span>
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              ) : (
                                <button
                                  type="button"
                                  onClick={openAuthModal}
                                  className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-300 bg-[#F8F9FA] px-3 py-1.5 text-[12px] font-medium text-zinc-700 transition hover:border-emerald-500 hover:text-emerald-800"
                                >
                                  <Lock className="h-3.5 w-3.5 text-emerald-600" />
                                  <span>로그인 후 트랙 링크 확인</span>
                                </button>
                              ))}
                          </div>
                        )}
                      </div>

                      {/* Comments Section */}
                      <div className="space-y-3.5 border-t border-zinc-300/80 bg-[#EAECEF] px-5 py-5 sm:px-7">
                        <div className="text-[13px] font-bold text-zinc-800">
                          댓글 <span className="text-emerald-700">{postComments.length}</span>
                        </div>

                        {postComments.length === 0 ? (
                          <div className="rounded-lg border border-dashed border-zinc-300 bg-[#F3F4F6] px-4 py-4 text-[12px] text-zinc-500">
                            아직 댓글이 없습니다. 첫 번째 의견을 남겨보세요.
                          </div>
                        ) : (
                          <ul className="divide-y divide-zinc-200 rounded-lg border border-zinc-300/80 bg-[#F3F4F6]">
                            {postComments.map((c) => {
                              const isMyComment = user?.id === c.user_id;
                              const isCommentByAdmin = Boolean(c.is_admin_author || (isMyComment && isAdmin));
                              const isCommentEdited = isEditedRecord(
                                c.created_at,
                                c.edited_at,
                                c.updated_at,
                              );
                              const isEditingThis = editingCommentId === c.id;
                              return (
                                <li key={c.id} className="px-4 py-3 text-[12.5px] text-zinc-800">
                                  {isEditingThis ? (
                                    <div className="space-y-2">
                                      <textarea
                                        rows={2}
                                        maxLength={500}
                                        value={editingCommentBody}
                                        onChange={(e) => setEditingCommentBody(e.target.value)}
                                        placeholder="수정할 댓글 내용을 입력하세요... (5자 이상)"
                                        className="w-full resize-y rounded-lg border border-emerald-500/60 bg-white px-3 py-2 text-[12.5px] leading-relaxed text-zinc-900 focus:border-emerald-600 focus:outline-none"
                                      />
                                      <div className="flex items-center justify-end gap-1.5">
                                        <button
                                          type="button"
                                          disabled={savingCommentEdit}
                                          onClick={handleCancelEditComment}
                                          className="cursor-pointer rounded-md border border-zinc-300 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-600 hover:bg-zinc-100 disabled:opacity-50"
                                        >
                                          취소
                                        </button>
                                        <button
                                          type="button"
                                          disabled={savingCommentEdit}
                                          onClick={() => void handleSaveCommentEdit(selectedPost.id, c)}
                                          className="cursor-pointer rounded-md bg-[#1ed760] px-3 py-1 text-[11px] font-bold text-[#09090b] hover:brightness-105 disabled:opacity-50"
                                        >
                                          {savingCommentEdit ? '저장 중...' : '저장'}
                                        </button>
                                      </div>
                                    </div>
                                  ) : (
                                    <p className="whitespace-pre-wrap break-words leading-relaxed">
                                      {renderTextWithLinks(c.body, setExternalLinkTarget)}
                                    </p>
                                  )}

                                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
                                    <div className="flex flex-wrap items-center gap-2">
                                      {isCommentByAdmin ? (
                                        <span className="rounded border border-emerald-300 bg-emerald-100/80 px-1.5 py-0.5 text-[10.5px] font-bold text-emerald-800">
                                          [관리자]
                                        </span>
                                      ) : c.user_id === selectedPost.user_id ? (
                                        <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                          작성자
                                        </span>
                                      ) : (
                                        <span className="font-medium text-zinc-600">
                                          뮤지션_{c.user_id.slice(0, 4)}
                                        </span>
                                      )}
                                      <span className="tabular-nums">
                                        {formatBoardDate(c.created_at)}
                                      </span>
                                      {isCommentEdited && (
                                        <span
                                          title={
                                            formatBoardDateTime(c.edited_at || c.updated_at)
                                              ? `수정일: ${formatBoardDateTime(c.edited_at || c.updated_at)}`
                                              : '수정된 댓글'
                                          }
                                          className="text-[10.5px] text-zinc-400"
                                        >
                                          (수정됨)
                                        </span>
                                      )}
                                      {c.is_helpful && (
                                        <span className="inline-flex items-center gap-0.5 font-medium text-emerald-700">
                                          <CheckCircle2 className="h-3 w-3" /> 도움됨 채택
                                        </span>
                                      )}
                                    </div>

                                    {!isEditingThis && (
                                      <div className="flex items-center gap-2 text-[11px]">
                                        {isMyComment && (
                                          <button
                                            type="button"
                                            onClick={() => handleStartEditComment(c)}
                                            className="cursor-pointer text-zinc-500 transition hover:text-zinc-900"
                                          >
                                            수정
                                          </button>
                                        )}
                                        {(isMyComment || isAdmin) && (
                                          <button
                                            type="button"
                                            onClick={() => setDeleteCommentTarget(c)}
                                            title={isAdmin && !isMyComment ? '관리자 권한으로 삭제' : '댓글 삭제'}
                                            className="cursor-pointer text-zinc-500 transition hover:text-red-600"
                                          >
                                            삭제
                                          </button>
                                        )}
                                        {!isMyComment && !isCommentByAdmin && (
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setReportTarget({
                                                type: 'comment',
                                                id: c.id,
                                                label: c.body.slice(0, 60),
                                                postId: selectedPost.id,
                                              })
                                            }
                                            className="cursor-pointer text-zinc-500 transition hover:text-red-600"
                                          >
                                            신고
                                          </button>
                                        )}
                                      </div>
                                    )}
                                  </div>
                                </li>
                              );
                            })}
                          </ul>
                        )}

                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={commentInput}
                            onChange={(e) => setCommentInput(e.target.value)}
                            placeholder="트랙 감상이나 협업 관련 의견을 편하게 남겨보세요... (5자 이상)"
                            className="flex-1 rounded-lg border border-zinc-300 bg-[#F8F9FA] px-3.5 py-2 text-[12.5px] text-zinc-900 placeholder:text-zinc-400 focus:border-emerald-600 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => void handleSubmitComment(selectedPost.id)}
                            disabled={submittingComment}
                            className="cursor-pointer rounded-lg bg-[#1ed760] px-4 py-2 text-[12px] font-bold text-[#09090b] transition hover:brightness-105 disabled:opacity-50"
                          >
                            등록
                          </button>
                        </div>
                      </div>

                      {/* Detail Bottom Footer Bar */}
                      <div className="flex items-center justify-start border-t border-zinc-300/80 bg-[#EAECEF] px-5 py-3 sm:px-7">
                        <button
                          type="button"
                          onClick={() => setExpandedPostId(null)}
                          className="inline-flex cursor-pointer items-center gap-1.5 rounded-md border border-zinc-300 bg-[#F8F9FA] px-3 py-1.5 text-[12px] font-semibold text-zinc-700 transition hover:bg-zinc-200/70 hover:text-zinc-900"
                        >
                          <ArrowLeft className="h-3.5 w-3.5" />
                          <span>목록으로</span>
                        </button>
                      </div>
                    </div>
                  );
                })()
              ) : (
                /* Inven-Style List View */
                <>
                  {/* Top Category Bar (전체 | 피드백 | AI | 협업) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-300/80 bg-[#EAECEF] px-4 py-2.5">
                    <div className="flex flex-wrap items-center gap-1">
                      {TOPIC_FILTER_LIST.map((f, idx) => {
                        const active = topicFilter === f.id;
                        return (
                          <div key={f.id} className="flex items-center">
                            {idx > 0 && (
                              <span
                                className="mx-1.5 text-[11px] text-zinc-400"
                                aria-hidden="true"
                              >
                                |
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() => setTopicFilter(f.id)}
                              className={`cursor-pointer transition ${
                                active
                                  ? 'rounded-full bg-zinc-700 px-3 py-0.5 text-[12px] font-semibold text-white'
                                  : 'px-1.5 py-0.5 text-[12px] font-medium text-zinc-600 hover:text-zinc-900'
                              }`}
                            >
                              {f.label}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                    <span className="text-[11.5px] text-zinc-500">
                      총 <strong className="font-semibold text-zinc-700">{visiblePosts.length}</strong>건
                    </span>
                  </div>

                  {/* Classic Table Header */}
                  <div className="hidden border-b border-zinc-300 bg-[#EAECEF] px-3 py-2 text-[12px] font-bold text-zinc-800 sm:grid sm:grid-cols-[72px_minmax(0,1fr)_120px_96px] sm:items-center">
                    <span className="text-center">번호</span>
                    <span className="text-center">제목</span>
                    <span className="text-center">글쓴이</span>
                    <span className="text-center">등록일</span>
                  </div>

                  {/* Posts Table Body */}
                  <div className="flex flex-1 flex-col bg-[#F3F4F6]">
                    {/* Pinned 공지 Rows */}
                    {!schemaPending && (
                      <div>
                        <button
                          type="button"
                          onClick={() => setRulesModalOpen(true)}
                          className="grid w-full cursor-pointer grid-cols-1 items-center border-b border-zinc-300/75 border-l-[3px] border-l-[#16a34a] bg-[#EAF2EC] px-3 py-2.5 text-left transition hover:bg-[#E1EDE4] sm:grid-cols-[72px_minmax(0,1fr)_120px_96px]"
                        >
                          <span className="hidden text-center text-[11.5px] font-semibold text-zinc-700 sm:block">
                            공지
                          </span>
                          <div className="flex min-w-0 items-center gap-1.5 pr-2">
                            <span className="shrink-0 text-[12.5px] font-medium text-[#15803d] sm:hidden">
                              [공지]
                            </span>
                            <span className="shrink-0 text-[12.5px] text-zinc-600">[안내]</span>
                            <span className="truncate text-[13px] font-bold text-zinc-900">
                              커뮤니티 이용 수칙 및 음원 보호 · UGC 안전 원칙 안내
                            </span>
                          </div>
                          <span className="hidden truncate text-center text-[12px] font-medium text-zinc-700 sm:block">
                            KKIRI 운영팀
                          </span>
                          <span className="hidden text-center text-[11.5px] font-semibold text-[#15803d] sm:block">
                            필독
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void handleOpenCompose()}
                          className="grid w-full cursor-pointer grid-cols-1 items-center border-b border-zinc-300/75 border-l-[3px] border-l-[#16a34a] bg-[#EAF2EC] px-3 py-2.5 text-left transition hover:bg-[#E1EDE4] sm:grid-cols-[72px_minmax(0,1fr)_120px_96px]"
                        >
                          <span className="hidden text-center text-[11.5px] font-semibold text-zinc-700 sm:block">
                            공지
                          </span>
                          <div className="flex min-w-0 items-center gap-1.5 pr-2">
                            <span className="shrink-0 text-[12.5px] font-medium text-[#15803d] sm:hidden">
                              [공지]
                            </span>
                            <span className="shrink-0 text-[12.5px] text-zinc-600">[안내]</span>
                            <span className="truncate text-[13px] font-bold text-zinc-900">
                              트랙 피드백 · AI 작업 팁 · 협업 파트너를 자유롭게 올려보세요
                            </span>
                          </div>
                          <span className="hidden truncate text-center text-[12px] font-medium text-zinc-700 sm:block">
                            KKIRI 운영팀
                          </span>
                          <span className="hidden text-center text-[11.5px] text-zinc-600 sm:block">
                            안내
                          </span>
                        </button>
                      </div>
                    )}

                    {schemaPending ? (
                      <div className="m-4 rounded-xl border border-amber-300 bg-amber-50 p-5 text-[13px] leading-relaxed text-amber-900">
                        <p className="font-semibold text-amber-950">
                          Supabase 커뮤니티 테이블 초기화가 필요합니다.
                        </p>
                        <p className="mt-1.5 text-[12px] text-amber-800">
                          프로젝트 루트의 <code className="font-mono-code">supabase/migrations/001_hub_extension_schema.sql</code> 내용을 Supabase SQL Editor에서 1회 실행하면 즉시 실시간 글 작성·댓글·신고·차단이 동작합니다.
                        </p>
                      </div>
                    ) : loading ? (
                      <div className="flex flex-1 items-center justify-center px-6 py-16 text-[13px] text-zinc-500">
                        게시글을 불러오는 중입니다...
                      </div>
                    ) : visiblePosts.length === 0 ? (
                      <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
                        <MessageSquare className="h-7 w-7 text-zinc-400" strokeWidth={1.6} />
                        <p className="mt-3 text-[14px] font-semibold text-zinc-800">
                          아직 등록된 글이 없습니다.
                        </p>
                        <p className="mt-1.5 max-w-md text-[12.5px] text-zinc-500">
                          트랙 피드백, AI 작업 팁, 협업 제안을 첫 번째로 올려 이야기를 시작해 보세요.
                        </p>
                        <button
                          type="button"
                          onClick={() => void handleOpenCompose()}
                          className="mt-4 inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-bold text-[#09090b] transition hover:brightness-105"
                        >
                          <Plus className="h-4 w-4" />
                          <span>첫 글 올리기</span>
                        </button>
                      </div>
                    ) : (
                      <div>
                        {visiblePosts.map((post, idx) => {
                          const postComments = commentsByPost[post.id] || [];
                          const commentCount =
                            commentsByPost[post.id] !== undefined
                              ? postComments.length
                              : (commentCounts[post.id] ?? 0);
                          const isMine = user?.id === post.user_id;
                          const isPostByAdmin = Boolean(post.is_admin_author || (isMine && isAdmin));
                          const authorLabel = isPostByAdmin
                            ? '[관리자]'
                            : isMine
                              ? myDisplayName
                              : `뮤지션_${post.user_id.slice(0, 4)}`;
                          const topic = POST_TOPICS[post.category] ?? POST_TOPICS.DAW;
                          const hasValidLink = Boolean(
                            post.embed_url && isAllowedCommunityMediaUrl(post.embed_url),
                          );
                          const rowNumber = visiblePosts.length - idx;
                          return (
                            <button
                              key={post.id}
                              type="button"
                              onClick={() => void handleToggleComments(post.id)}
                              className="grid w-full cursor-pointer grid-cols-1 items-center border-b border-zinc-300/75 bg-[#F3F4F6] px-3 py-2.5 text-left transition hover:bg-[#EAECEF] sm:grid-cols-[72px_minmax(0,1fr)_120px_96px]"
                            >
                              <span className="hidden text-center text-[12px] text-zinc-500 tabular-nums sm:block">
                                {rowNumber}
                              </span>

                              <div className="flex min-w-0 items-center gap-1.5 pr-2">
                                <span className="shrink-0 text-[12.5px] text-zinc-500">
                                  [{topic.label}]
                                </span>
                                <span className="truncate text-[13px] font-medium text-zinc-900">
                                  {post.title}
                                </span>
                                {commentCount > 0 && (
                                  <span className="shrink-0 text-[12px] font-semibold text-rose-500 tabular-nums">
                                    [{commentCount}]
                                  </span>
                                )}
                                {isEditedRecord(post.created_at, post.edited_at, post.updated_at) && (
                                  <span className="shrink-0 text-[10.5px] text-zinc-400">
                                    (수정됨)
                                  </span>
                                )}
                                {post.studio_score !== null && (
                                  <span className="font-mono-code shrink-0 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                    SCORE {post.studio_score}
                                  </span>
                                )}
                                {hasValidLink && (
                                  <Link2
                                    className="h-3.5 w-3.5 shrink-0 text-zinc-400"
                                    aria-label="데모 링크 포함"
                                  />
                                )}
                              </div>

                              <span
                                className={`hidden truncate text-center text-[12px] sm:block ${
                                  isPostByAdmin ? 'font-bold text-emerald-700' : 'text-zinc-700'
                                }`}
                              >
                                {authorLabel}
                              </span>

                              <span className="hidden text-center text-[12px] text-zinc-500 tabular-nums sm:block">
                                {formatBoardDate(post.created_at)}
                              </span>

                              {/* Mobile compact sub-row */}
                              <div className="mt-1 flex items-center justify-between text-[11px] text-zinc-500 sm:hidden">
                                <span>
                                  No.{rowNumber} ·{' '}
                                  <span className={isPostByAdmin ? 'font-bold text-emerald-700' : ''}>
                                    {authorLabel}
                                  </span>
                                </span>
                                <span className="tabular-nums">
                                  {formatBoardDate(post.created_at)}
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </div>
        ) : activeTab === 'lounge' ? (
          <div className="space-y-4 lg:space-y-3">
            {/* Lounge Header */}
            <div className="flex flex-col gap-0.5 border-b border-white/[0.08] pb-2.5 sm:flex-row sm:items-baseline sm:gap-3">
              <h2 className="shrink-0 text-[16px] font-semibold text-zinc-100">뮤지션 라운지</h2>
              <p className="text-[12px] text-zinc-400">
                3분 퀴즈로 미션 조개도 챙기고, 영감 뽑기와 투표로 작업 방향을 바꿔보세요.
              </p>
            </div>

            {/* 1. [3분 퀴즈] (120문제 · 40일 비중복 로테이션) */}
            <section className="rounded-xl border border-white/[0.08] bg-[#141418] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2.5">
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                  <h3 className="text-[14px] font-semibold text-zinc-100">3분 퀴즈</h3>
                  <span className="rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
                    2문항+ 통과 시 조개 +1
                  </span>
                  <span className="text-[11.5px] text-zinc-400">
                    매일 00:00 새로운 3문제 출제
                  </span>
                </div>
                {quizQuestions.length > 0 && (
                  <button
                    type="button"
                    disabled={quizSubmitting}
                    onClick={() => void handleSubmitDailyQuiz()}
                    className="cursor-pointer rounded-lg bg-[#1ed760] px-4 py-1.5 text-[12px] font-bold text-[#09090b] transition hover:brightness-105 disabled:opacity-50"
                  >
                    {quizSubmitting ? '채점 중...' : '퀴즈 제출'}
                  </button>
                )}
              </div>

              {quizQuestions.length > 0 ? (
                <div className="mt-3 grid grid-cols-1 gap-2.5 lg:grid-cols-3">
                  {quizQuestions.map((q, qIdx) => {
                    const graded = quizResult?.results.find((r) => r.question_id === q.id);
                    return (
                      <div
                        key={q.id}
                        className="flex flex-col justify-between rounded-lg border border-white/[0.07] bg-[#18181b]/70 p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between text-[11px] text-zinc-400">
                            <span className="font-semibold text-[#4ade80]">{q.category}</span>
                            <span className="font-mono-code">Q{qIdx + 1}</span>
                          </div>
                          <p className="mt-1 text-[12px] font-medium leading-snug text-zinc-100">
                            {q.prompt}
                          </p>
                          <div className="mt-2 space-y-1.5 lg:space-y-1">
                            {q.options.map((opt, optIdx) => {
                              const picked = quizAnswers[q.id] === optIdx;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                                  }
                                  className={`w-full cursor-pointer rounded-md border px-2.5 py-2 text-left text-[12px] transition lg:py-1 lg:text-[11.5px] ${
                                    picked
                                      ? 'border-[#1ed760]/60 bg-[#1ed760]/12 font-semibold text-[#4ade80]'
                                      : 'border-white/[0.08] bg-[#111114] text-zinc-300 hover:border-white/[0.22]'
                                  }`}
                                >
                                  {opt}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        {graded && (
                          <div
                            className={`mt-2.5 rounded-md border px-2.5 py-1.5 text-[11.5px] leading-snug ${
                              graded.is_correct
                                ? 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#86efac]'
                                : 'border-rose-500/35 bg-rose-500/10 text-rose-200'
                            }`}
                          >
                            {graded.explanation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="mt-3 rounded-lg border border-dashed border-white/[0.08] bg-[#111114] px-4 py-5 text-center text-[12.5px] text-zinc-400">
                  오늘의 3분 퀴즈를 불러오는 중입니다. 잠시 후 다시 확인해 주세요.
                </div>
              )}
            </section>

            {/* 2. Bottom Split: 오늘의 영감 뽑기 + 뮤지션 1클릭 투표 */}
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:gap-3.5">
              {/* Left: 작업이 잘 안되시나요? (오늘의 영감 뽑기) */}
              <section className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-3.5">
                <div>
                  <div className="flex flex-wrap items-center gap-2 border-b border-white/[0.08] pb-2">
                    <h3 className="text-[14px] font-semibold text-zinc-100">
                      작업이 잘 안되시나요?
                    </h3>
                    <span className="rounded border border-white/[0.12] bg-white/[0.04] px-2 py-0.5 text-[10.5px] font-medium text-zinc-300">
                      오늘의 영감 뽑기
                    </span>
                  </div>

                  <div className="mt-2.5 rounded-xl border border-white/[0.07] bg-[#111114] p-3">
                    <div className="flex items-center justify-between gap-2.5">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded-md border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[11px] font-semibold text-[#4ade80]">
                            {inspiration.genre}
                          </span>
                          <span className="font-mono-code rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-200">
                            {inspiration.bpm}
                          </span>
                          <span className="font-mono-code rounded-md border border-white/[0.1] bg-white/[0.04] px-2 py-0.5 text-[11px] text-zinc-200">
                            {inspiration.musicalKey}
                          </span>
                        </div>

                        <p className="mt-2 text-[13.5px] font-semibold leading-snug text-zinc-100">
                          “{inspiration.moodLine}”
                        </p>
                      </div>
                      <img
                        src={pickInspirationKkiri(inspiration.genre)}
                        alt="KKIRI 영감 캐릭터"
                        className="h-12 w-12 shrink-0 object-contain drop-shadow-[0_4px_10px_rgba(30,215,96,0.18)]"
                      />
                    </div>

                    <div className="mt-2.5 space-y-1 border-t border-white/[0.06] pt-2.5 text-[11.5px]">
                      <div className="text-zinc-400">
                        <span className="font-medium text-zinc-300">추천 사운드</span>
                        <span className="mx-1.5 text-zinc-600">·</span>
                        <span>{inspiration.instruments}</span>
                      </div>
                      <div className="leading-snug text-zinc-400">
                        <span className="font-medium text-[#4ade80]">작업 팁</span>
                        <span className="mx-1.5 text-zinc-600">·</span>
                        <span>{inspiration.tip}</span>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setInspiration((prev) => pickRandomInspiration(prev.id))}
                    className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12px] font-bold text-[#09090b] transition hover:brightness-105 lg:py-1.5"
                  >
                    <Shuffle className="h-3.5 w-3.5" strokeWidth={2.2} />
                    <span>오늘의 영감 뽑기</span>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => navigate('/creative?tab=rhyme')}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-200 transition hover:border-white/[0.2] hover:text-white"
                    >
                      <span>작사 · 라임</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/creative?tab=photo-cover')}
                      className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-white/[0.1] bg-white/[0.03] px-2.5 py-1.5 text-[11.5px] font-medium text-zinc-200 transition hover:border-white/[0.2] hover:text-white"
                    >
                      <span>커버 에디터</span>
                      <ArrowRight className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </section>

              {/* Right: 뮤지션 1클릭 밸런스 투표 */}
              <section className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-3.5">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-2">
                    <div className="flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-[#4ade80]" strokeWidth={2} />
                      <h3 className="text-[14px] font-semibold text-zinc-100">
                        뮤지션 1클릭 투표
                      </h3>
                      <span className="rounded border border-white/[0.12] bg-white/[0.04] px-2 py-0.5 text-[10.5px] font-medium text-zinc-300">
                        {currentPoll.tag}
                      </span>
                    </div>
                    <span className="font-mono-code text-[11px] text-zinc-500">
                      주간 테마 투표
                    </span>
                  </div>

                  <p className="mt-2.5 text-[13px] font-semibold leading-snug text-zinc-100">
                    {currentPoll.question}
                  </p>

                  {(() => {
                    const totalVotes =
                      currentPoll.options.reduce((acc, o) => acc + o.baseVotes, 0) +
                      (selectedPollOptionId ? 1 : 0);
                    return (
                      <div className="mt-2.5 space-y-1.5">
                        {currentPoll.options.map((opt) => {
                          const isSelected = selectedPollOptionId === opt.id;
                          const count = opt.baseVotes + (isSelected ? 1 : 0);
                          const pct =
                            totalVotes > 0 ? Math.round((count / totalVotes) * 100) : 0;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => handleVotePoll(opt.id)}
                              className={`relative w-full cursor-pointer overflow-hidden rounded-lg border px-3 py-2.5 text-left transition lg:py-1.5 ${
                                isSelected
                                  ? 'border-[#1ed760]/60 bg-[#1ed760]/10 text-white'
                                  : 'border-white/[0.08] bg-[#111114] text-zinc-200 hover:border-white/[0.22]'
                              }`}
                            >
                              {selectedPollOptionId && (
                                <div
                                  className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-300 ${
                                    isSelected ? 'bg-[#1ed760]/18' : 'bg-white/[0.05]'
                                  }`}
                                  style={{ width: `${pct}%` }}
                                />
                              )}
                              <div className="relative flex items-center justify-between gap-3">
                                <span className="flex items-center gap-2 text-[12px] font-medium">
                                  {isSelected && (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#4ade80]" />
                                  )}
                                  <span>{opt.label}</span>
                                </span>
                                {selectedPollOptionId && (
                                  <span className="font-mono-code shrink-0 text-[11px] font-semibold text-zinc-300">
                                    {pct}% ({count})
                                  </span>
                                )}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>

                <p className="mt-2.5 text-[11px] text-zinc-500">
                  {selectedPollOptionId
                    ? '참여 완료 · 다른 항목을 누르면 선택을 바꿀 수 있습니다.'
                    : '클릭 한 번으로 참여하고 다른 뮤지션들의 선택 비율을 확인해 보세요.'}
                </p>
              </section>
            </div>
          </div>
        ) : (
          <Suspense
            fallback={
              <div className="flex min-h-[420px] flex-1 items-center justify-center text-sm text-zinc-400">
                <div className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#14141b] px-4 py-3">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-[#1ed760]" />
                  <span>내 작업실을 불러오는 중입니다...</span>
                </div>
              </div>
            }
          >
            <PersonalStudioView />
          </Suspense>
        )}
      </div>

      {/* Create Post Modal */}
      {composeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs">
          <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl sm:p-7">
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div>
                <h3 className="text-[16px] font-semibold text-zinc-100">
                  {editingPost ? '게시글 수정' : '커뮤니티 글 올리기'}
                </h3>
                <p className="mt-0.5 text-[12px] text-zinc-400">
                  {editingPost
                    ? '수정된 게시글에는 작성일 옆에 (수정됨) 표시가 남습니다.'
                    : '주제를 선택하고, 필요하면 스튜디오 분석 기록이나 데모 링크를 함께 올릴 수 있습니다.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setComposeOpen(false);
                  setEditingPost(null);
                }}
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

              {/* Studio Analysis Selector + Emphasized Aspect Chips (Create mode only) */}
              {!editingPost && (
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
              )}

              {(postEmbedUrl.trim().length > 0 || (!editingPost && Boolean(selectedTrack))) && (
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
                  onClick={() => {
                    setComposeOpen(false);
                    setEditingPost(null);
                  }}
                  className="rounded-lg border border-white/[0.1] px-3.5 py-2 text-[12.5px] text-zinc-300 hover:bg-white/[0.05]"
                >
                  취소
                </button>
                <button
                  type="submit"
                  disabled={submittingPost}
                  className="rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] disabled:opacity-50"
                >
                  {editingPost
                    ? submittingPost
                      ? '저장 중...'
                      : '수정 저장'
                    : submittingPost
                      ? '등록 중...'
                      : '게시글 등록'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Report Modal */}
      {reportTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4">
          <div className="w-full max-w-md rounded-xl border border-white/[0.12] bg-[#111114] p-5">
            <h3 className="text-[15px] font-semibold text-zinc-100">
              {reportTarget.type === 'comment' ? '댓글 신고' : '게시물 신고'}
            </h3>
            <p className="mt-1 line-clamp-2 text-[12.5px] text-zinc-400">
              대상: {reportTarget.label} (3건 누적 시 자동 블라인드 처리)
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

      {/* Delete Post Confirm Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-5 shadow-2xl">
            <h3 className="text-[15px] font-semibold text-zinc-100">글을 삭제하시겠습니까?</h3>
            <p className="mt-1.5 text-[12.5px] text-zinc-400">
              대상: <strong className="text-zinc-200">{deleteTarget.title}</strong>
            </p>
            <p className="mt-1 text-[11.5px] text-zinc-500">
              삭제된 게시글과 댓글은 복구할 수 없습니다.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingPost}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-[12.5px] text-zinc-300 hover:bg-white/[0.05] disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={deletingPost}
                onClick={() => void handleDeletePost()}
                className="rounded-lg bg-red-500 px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-red-600 disabled:opacity-50"
              >
                {deletingPost ? '삭제 중...' : '삭제하기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Comment Confirm Modal */}
      {deleteCommentTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-5 shadow-2xl">
            <h3 className="text-[15px] font-semibold text-zinc-100">댓글을 삭제하시겠습니까?</h3>
            <p className="mt-1.5 line-clamp-2 text-[12.5px] text-zinc-400">
              {deleteCommentTarget.body}
            </p>
            <p className="mt-1 text-[11.5px] text-zinc-500">
              삭제된 댓글은 복구할 수 없습니다.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingComment}
                onClick={() => setDeleteCommentTarget(null)}
                className="rounded-lg border border-white/[0.1] px-3 py-1.5 text-[12.5px] text-zinc-300 hover:bg-white/[0.05] disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={deletingComment}
                onClick={() => void handleDeleteComment()}
                className="rounded-lg bg-red-500 px-3.5 py-1.5 text-[12.5px] font-semibold text-white hover:bg-red-600 disabled:opacity-50"
              >
                {deletingComment ? '삭제 중...' : '삭제하기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unverified External Link Caution Modal */}
      {externalLinkTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-5 shadow-2xl">
            <h3 className="text-[15px] font-semibold text-zinc-100">외부 사이트로 이동합니다</h3>
            <p className="mt-2 rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 font-mono text-[12px] text-amber-200">
              이동 도메인: {externalLinkTarget.host}
            </p>
            <p className="mt-2.5 text-[12px] leading-relaxed text-zinc-400">
              공식 음원 플랫폼이 아닌 외부 링크입니다. 출처가 불분명한 파일 다운로드나 로그인·개인정보 입력을 요구하는 페이지에는 각별히 주의하세요.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setExternalLinkTarget(null)}
                className="cursor-pointer rounded-lg border border-white/[0.1] px-3 py-1.5 text-[12.5px] text-zinc-300 hover:bg-white/[0.05]"
              >
                취소
              </button>
              <a
                href={externalLinkTarget.href}
                target="_blank"
                rel="ugc nofollow noopener noreferrer"
                onClick={() => setExternalLinkTarget(null)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-1.5 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
              >
                <span>외부 사이트로 이동</span>
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Community Rules & Audio Safety Modal */}
      {rulesModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
          onClick={() => setRulesModalOpen(false)}
        >
          <div
            className="max-h-[88vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/[0.08] pb-3.5">
              <div className="flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-[#1ed760]" />
                <h3 className="text-[15px] font-semibold text-zinc-100">
                  커뮤니티 이용 수칙 · 음원 보호 원칙
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRulesModalOpen(false)}
                className="cursor-pointer rounded-lg p-1.5 text-zinc-400 hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-5">
              <div>
                <h4 className="text-[13px] font-semibold text-zinc-100">커뮤니티 이용 수칙</h4>
                <ul className="mt-2.5 space-y-2.5 rounded-xl border border-white/[0.08] bg-[#141418] p-4 text-[12px] leading-relaxed text-zinc-400">
                  <li className="border-b border-white/[0.06] pb-2">
                    <span className="font-semibold text-zinc-200">욕설 · 비방 · 인신공격 금지</span>
                    <p className="mt-0.5 text-[11.5px]">
                      근거 없는 비난, 조롱, 혐오 표현 작성 시 즉시 삭제 및 이용이 제한됩니다.
                    </p>
                  </li>
                  <li className="border-b border-white/[0.06] pb-2">
                    <span className="font-semibold text-zinc-200">타인 저작물 무단 공유 금지</span>
                    <p className="mt-0.5 text-[11.5px]">
                      본인이 제작했거나 정당한 권한이 있는 데모·음원 링크만 게시해 주세요.
                    </p>
                  </li>
                  <li className="border-b border-white/[0.06] pb-2">
                    <span className="font-semibold text-zinc-200">도배 · 스팸 · 무단 홍보 금지</span>
                    <p className="mt-0.5 text-[11.5px]">
                      반복 도배, 금전 유도, 커뮤니티 취지와 무관한 상업 홍보 글은 차단됩니다.
                    </p>
                  </li>
                  <li>
                    <span className="font-semibold text-[#4ade80]">최초 1회 이용 수칙 동의 필수</span>
                    <p className="mt-0.5 text-[11.5px]">
                      로그인 후 첫 글 작성 시 위 운영 원칙을 확인하고 동의해야 게시할 수 있습니다.
                    </p>
                  </li>
                </ul>
              </div>

              <div>
                <h4 className="text-[13px] font-semibold text-zinc-100">음원 보호 & UGC 안전 원칙</h4>
                <ul className="mt-2.5 space-y-2 rounded-xl border border-white/[0.08] bg-[#141418] p-4 text-[12px] leading-relaxed text-zinc-400">
                  <li className="flex items-start gap-2">
                    <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-zinc-500" />
                    <span>원본 WAV 제로 호스팅 (YouTube · SoundCloud 링크만 등록 가능)</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#1ed760]" />
                    <span>
                      본문·댓글 외부 링크의 안전성·저작권 책임은 작성자 본인에게 있으며, 미검증 외부 도메인 이동 시 보안 안내가 표시됩니다. 피싱·불법 링크 및 개인정보(전화번호·주민번호) 노출 게시물은 즉시 숨김 및 제재됩니다.
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Flag className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span>신고 3건 누적 시 DB 트리거로 게시글·댓글 즉시 자동 블라인드 처리</span>
                  </li>
                  <li className="flex items-start gap-2">
                    <UserX className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                    <span>유저 차단 시 해당 작성자의 글/댓글 즉시 숨김 처리</span>
                  </li>
                </ul>
              </div>
            </div>

            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => setRulesModalOpen(false)}
                className="cursor-pointer rounded-lg bg-[#1ed760] px-4 py-1.5 text-[12.5px] font-bold text-[#09090b] transition hover:brightness-105"
              >
                확인
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
