import { useEffect, useState, type ComponentType, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  FolderArchive,
  HelpCircle,
  KeyRound,
  LifeBuoy,
  LogIn,
  LogOut,
  MessageCircle,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPen,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '../../shared/auth/AuthContext';
import { useHubEconomy } from '../../shared/economy/HubEconomyContext';
import { supabase } from '../../shared/auth/supabaseClient';
import { resolveApiUrl } from '../release/api/client';
import { KkiriShellIcon } from '../../shared/components/KkiriShellIcon';
import {
  deleteRecentTemplate,
  listRecentTemplates,
  type RecentTemplateRecord,
} from '../release/utils/recentTemplatesDb';
import {
  deleteVaultItem,
  listVaultItems,
  type VaultReleaseRecord,
} from '../release/utils/releaseVaultDb';
import { extractMetrics, HISTORY_STORAGE_KEY } from '../studio/utils/historyGrowth';

type MyPageTabId = 'support' | 'account' | 'records';

const KAKAO_OPENCHAT_URL = 'https://open.kakao.com/me/kkiriai';
const STUDIO_API_BASE_URL = String(
  import.meta.env.VITE_STUDIO_API_BASE_URL || 'https://kkiri722-kkiri722-hit-backend.hf.space',
).replace(/\/$/, '');
const COOLDOWN_DAYS = 30;
const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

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

type DeleteTarget =
  | { kind: 'studio-one'; id: string; label: string }
  | { kind: 'studio-all'; label: string }
  | { kind: 'vault-one'; id: string; label: string }
  | { kind: 'template-one'; id: string; label: string }
  | { kind: 'release-all'; label: string };

const MYPAGE_TABS: Array<{
  id: MyPageTabId;
  label: string;
  icon: ComponentType<{ className?: string; strokeWidth?: number }>;
}> = [
  { id: 'support', label: '1. 고객지원 · 가이드', icon: LifeBuoy },
  { id: 'account', label: '2. 내 계정', icon: UserCheck },
  { id: 'records', label: '3. 내 작업 기록', icon: FolderArchive },
];

const FAQ_ITEMS_KO = [
  {
    id: 'q1',
    q: 'Q1. 업로드한 내 미발매 음원이 외부에 유출되거나 AI 학습에 쓰이지 않나요?',
    a: '절대 안심하세요! 업로드하신 음원은 분석 및 마스터링 처리 직후 서버에서 즉시 영구 삭제(Zero-Retention)되며, 어떠한 경우에도 외부에 공개되거나 AI 모델 학습에 활용되지 않습니다.',
  },
  {
    id: 'q2',
    q: 'Q2. 종합 점수는 어떤 기준으로 계산되나요?',
    a: "아티스트 인지도나 마케팅 거품을 배제하고, 곡의 작곡·편곡 구조 경쟁력과 스튜디오 음향 완성도(음압·밸런스·보컬 선명도)를 입체적으로 결합해 산출합니다. 다중 비교 '타이틀곡 선정'은 대중성과 상업적 잠재력에 더욱 무게를 두며, 작곡 잠재력이 뛰어나지만 믹싱만 아쉬운 곡은 '💎 다이아몬드 원석' 배지로 표시해 드립니다.",
  },
  {
    id: 'q3',
    q: 'Q3. 음악 파일을 올렸는데 분석이 안 되거나 비음악 안내가 떠요.',
    a: '쾌적한 분석을 위해 곡 길이 최대 6분 · 용량 25MB 이하의 .mp3, .wav, .m4a, .flac 파일을 지원합니다. 고용량 WAV 파일은 MP3(320kbps)로 변환해 올려주시고, 악기 반주나 멜로디가 없는 통화 녹음·단순 음성 메모는 자동으로 필터링됩니다.',
  },
  {
    id: 'q4',
    q: 'Q4. 같은 곡인데 믹싱을 수정해서 다시 올리면 점수가 바뀌나요?',
    a: "네! 사운드 처방전에 맞춰 보컬 밸런스, 저역대 정리, 전체 음압을 다듬은 뒤 재업로드하시면 '믹싱·사운드 완성도' 점수와 종합 점수가 실제로 반영·상승하는 것을 확인하실 수 있습니다.",
  },
  {
    id: 'q5',
    q: 'Q5. 🐚 미션 조개와 일일 패스는 어떻게 모으고 사용하나요?',
    a: 'KKIRI the plug 통합웹은 100% 무료 비영리 서비스로 운영됩니다. 로그인 시 매일 00:00(KST)마다 1곡 분석 10회 · AI 마스터링 1회 · Deep Coach 1회 무료 패스가 리셋되며, 상단 [오늘의 미션]에서 활동 및 출석(3일 +2 · 7일 +4)을 완료해 미션 조개를 최대 20개까지 모을 수 있습니다. (지급일 기준 30일 경과 시 지급분별 순차 자동 소멸 · 사용 시 만료 임박분 우선 차감 · 현금 환불 및 양도 불가)',
  },
  {
    id: 'q6',
    q: 'Q6. AI 분석·커버 결과물과 릴리즈 서류 검수 책임은 어떻게 되나요?',
    a: '스튜디오 점수·Deep Coach·타이틀 추천과 AI 앨범 커버, 릴리즈 유통 시트/DDEX 결과물은 참고용 자동화 도구이며 상업적 성과나 유통사 승인을 보증하지 않습니다. 업로드 음원의 저작권 적법성, 유통사 AI 생성물 표기(YouTube Content ID 비활성화 권장 등) 및 최종 배포 전 권리 검수 책임은 이용자 본인에게 있습니다.',
  },
];

const GUIDE_STEPS: Array<{
  id: string;
  badge: '릴리즈' | '스튜디오' | '홈 허브' | '커뮤니티';
  target: '/' | '/studio' | '/release' | '/community';
  title: string;
  desc: string;
}> = [
  {
    id: 'release',
    badge: '릴리즈',
    target: '/release',
    title: '릴리즈 · 발매 자동화 (유통 시트 · QA · DDEX)',
    desc: '마스터 음원·커버·가사·메모를 올려 유통사 엑셀/DOCX 서류를 자동 채우고, 오디오 규격·AI 고지까지 로컬에서 검수합니다.',
  },
  {
    id: 'single',
    badge: '스튜디오',
    target: '/studio',
    title: '1곡 정밀 분석 & Deep Coach',
    desc: '음원을 올리면 차트 기반 히트 점수, 스튜디오 음향 계측, 하이라이트 킬링파트와 믹싱 처방전을 바로 확인할 수 있습니다.',
  },
  {
    id: 'master',
    badge: '스튜디오',
    target: '/studio',
    title: 'AI 마스터링 (KKIRI MASTER)',
    desc: '밸런스·펀치·선명 3가지 질감과 강도를 선택해 30초 Before/After A/B 비교 청취 후 MP3/WAV로 저장합니다.',
  },
  {
    id: 'charts',
    badge: '홈 허브',
    target: '/',
    title: '실시간 음원 차트 TOP 30 & 글로벌 플레이어',
    desc: '한국·글로벌 Apple Music TOP 30을 하단 통합 플레이어로 바로 미리듣기하며 최신 사운드 트렌드를 확인하세요.',
  },
  {
    id: 'cover',
    badge: '스튜디오',
    target: '/studio',
    title: 'AI 앨범 커버 스튜디오 (일 1회 · 조개 5개)',
    desc: '미션 조개 5개로 AI 커버 1장을 정밀 생성(일 1회)한 뒤 3000×3000 유통사 규격 아트워크와 9:16 숏폼 커버로 내보냅니다.',
  },
  {
    id: 'title',
    badge: '스튜디오',
    target: '/studio',
    title: '다중 비교 타이틀곡 선정 (조개 3개)',
    desc: '여러 데모나 수록곡(2~10곡)을 올려 대중성·사운드 완성도·숏폼 후킹력을 비교해 최적의 타이틀곡을 추천받으세요.',
  },
  {
    id: 'rhyme',
    badge: '스튜디오',
    target: '/studio',
    title: '한·영 라임 체커 (무제한)',
    desc: '가사를 붙여넣으면 실시간 음운 라임 맵과 자연스러운 라임 단어 추천을 무제한 무료로 받아볼 수 있습니다.',
  },
  {
    id: 'community',
    badge: '커뮤니티',
    target: '/community',
    title: '뮤지션 피드백 · AI · 협업 게시판',
    desc: '트랙 피드백, AI 작업 팁, 보컬·믹싱 협업 글을 한 게시판에서 나누고 댓글 작성 시 오늘의 미션 보상을 받을 수 있습니다.',
  },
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

function getCooldownStatus(isoDate: string | null | undefined): {
  locked: boolean;
  daysLeft: number;
  unlockDateLabel: string;
} {
  if (!isoDate) {
    return { locked: false, daysLeft: 0, unlockDateLabel: '' };
  }
  const ts = Date.parse(isoDate);
  if (!Number.isFinite(ts)) {
    return { locked: false, daysLeft: 0, unlockDateLabel: '' };
  }
  const unlockAt = ts + COOLDOWN_MS;
  const remaining = unlockAt - Date.now();
  if (remaining <= 0) {
    return { locked: false, daysLeft: 0, unlockDateLabel: '' };
  }
  const daysLeft = Math.max(1, Math.ceil(remaining / (24 * 60 * 60 * 1000)));
  const unlockDateLabel = new Date(unlockAt).toLocaleDateString('ko-KR', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  return { locked: true, daysLeft, unlockDateLabel };
}

function readLocalTimestamp(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeLocalTimestamp(key: string, iso: string): void {
  try {
    localStorage.setItem(key, iso);
  } catch {
    // ignore storage errors
  }
}

export function MyPageView() {
  const navigate = useNavigate();
  const { user, openAuthModal, requestSignOut, getAccessToken, signOut } = useAuth();
  const { economy, openMissionsModal, completeMission } = useHubEconomy();
  const missionShells = economy?.mission_shells ?? 0;
  const [activeTab, setActiveTab] = useState<MyPageTabId>('support');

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

  const [studioHistory, setStudioHistory] = useState<LocalHistoryItem[]>(() =>
    loadLocalStudioHistory(),
  );
  const [vaultItems, setVaultItems] = useState<VaultReleaseRecord[]>([]);
  const [recentTemplates, setRecentTemplates] = useState<RecentTemplateRecord[]>([]);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deletingRecord, setDeletingRecord] = useState(false);

  const [openFaqId, setOpenFaqId] = useState<string | null>('q1');
  const [copyNotice, setCopyNotice] = useState('');
  const [showEngSpecs, setShowEngSpecs] = useState(false);

  // Account settings state
  const currentNickname = String(
    user?.user_metadata?.display_name ||
      user?.user_metadata?.full_name ||
      user?.email?.split('@')[0] ||
      'KKIRI 프로듀서',
  );
  const [nicknameInput, setNicknameInput] = useState('');
  const [savingNickname, setSavingNickname] = useState(false);
  const [localNickUpdatedAt, setLocalNickUpdatedAt] = useState<string | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [localPwUpdatedAt, setLocalPwUpdatedAt] = useState<string | null>(null);

  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deleteAccountChecked, setDeleteAccountChecked] = useState(false);
  const [deleteAccountLoading, setDeleteAccountLoading] = useState(false);
  const [deleteAccountError, setDeleteAccountError] = useState('');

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

  useEffect(() => {
    if (!user) {
      setNicknameInput('');
      setLocalNickUpdatedAt(null);
      setLocalPwUpdatedAt(null);
      return;
    }
    setNicknameInput(currentNickname);
    setLocalNickUpdatedAt(readLocalTimestamp(`kkiri_nick_updated_${user.id}`));
    setLocalPwUpdatedAt(readLocalTimestamp(`kkiri_pw_updated_${user.id}`));
  }, [user, currentNickname]);

  const nickMetaAt =
    typeof user?.user_metadata?.nickname_updated_at === 'string'
      ? user.user_metadata.nickname_updated_at
      : localNickUpdatedAt;
  const pwMetaAt =
    typeof user?.user_metadata?.password_updated_at === 'string'
      ? user.user_metadata.password_updated_at
      : localPwUpdatedAt;

  const nickCooldown = getCooldownStatus(nickMetaAt);
  const pwCooldown = getCooldownStatus(pwMetaAt);
  const isGoogleProvider = user?.app_metadata?.provider === 'google';

  const handleOpenKakaoSupport = async () => {
    let recentTrackLine = '기록 없음';
    try {
      const first = studioHistory[0]?.data;
      if (first?.file_name) {
        recentTrackLine = `${first.file_name} (${first.detected_genre || first.genre || 'unknown'})`;
      }
    } catch {
      // ignore
    }

    const diagText = [
      '[KKIRI 통합 웹 1:1 문의 진단 정보]',
      `• 계정: ${user ? user.email || user.id : '비로그인 게스트'}`,
      `• 보유 미션 조개: ${user ? `${missionShells} / ${economy?.max_shells ?? 20}개` : '비로그인'}`,
      `• 최근 분석 곡: ${recentTrackLine}`,
      `• 접속 기기: ${navigator.userAgent}`,
    ].join('\n');

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(diagText);
      }
    } catch {
      // ignore clipboard errors
    }

    const msg = '문의용 진단 정보가 복사되었습니다! 열린 카카오톡 창에 붙여넣기 해주세요.';
    setCopyNotice(msg);
    toast.success(msg);
    window.setTimeout(() => setCopyNotice(''), 5000);
    window.open(KAKAO_OPENCHAT_URL, '_blank', 'noopener,noreferrer');
  };

  const handleNicknameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !supabase) {
      openAuthModal();
      return;
    }
    if (nickCooldown.locked) {
      toast.warning(`닉네임은 ${nickCooldown.unlockDateLabel} 이후에 변경할 수 있습니다.`);
      return;
    }
    const trimmed = nicknameInput.trim();
    if (trimmed.length < 2 || trimmed.length > 20) {
      toast.warning('닉네임은 2자 이상 20자 이하로 입력해 주세요.');
      return;
    }
    if (trimmed === currentNickname) {
      toast.info('현재 사용 중인 닉네임과 동일합니다.');
      return;
    }

    setSavingNickname(true);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase.auth.updateUser({
        data: {
          display_name: trimmed,
          full_name: trimmed,
          nickname_updated_at: nowIso,
        },
      });
      if (error) throw error;
      writeLocalTimestamp(`kkiri_nick_updated_${user.id}`, nowIso);
      setLocalNickUpdatedAt(nowIso);
      toast.success('닉네임이 변경되었습니다. (다음 변경은 30일 후 가능)');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '닉네임 변경 중 오류가 발생했습니다.');
    } finally {
      setSavingNickname(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !supabase) {
      openAuthModal();
      return;
    }
    if (pwCooldown.locked) {
      toast.warning(`비밀번호는 ${pwCooldown.unlockDateLabel} 이후에 변경할 수 있습니다.`);
      return;
    }
    if (newPassword.length < 8) {
      toast.warning('새 비밀번호는 최소 8자 이상으로 입력해 주세요.');
      return;
    }
    if (newPassword !== confirmPassword) {
      toast.warning('새 비밀번호와 확인 입력이 일치하지 않습니다.');
      return;
    }

    setSavingPassword(true);
    try {
      const nowIso = new Date().toISOString();
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
        data: {
          password_updated_at: nowIso,
        },
      });
      if (error) throw error;
      writeLocalTimestamp(`kkiri_pw_updated_${user.id}`, nowIso);
      setLocalPwUpdatedAt(nowIso);
      setNewPassword('');
      setConfirmPassword('');
      toast.success('비밀번호가 변경되었습니다. (다음 변경은 30일 후 가능)');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '비밀번호 변경 중 오류가 발생했습니다.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    if (!user || !deleteAccountChecked || deleteAccountLoading) return;
    setDeleteAccountLoading(true);
    setDeleteAccountError('');
    try {
      const token = await getAccessToken(true);
      if (!token) {
        setDeleteAccountError('로그인 세션이 만료되었습니다. 다시 로그인한 뒤 시도해 주세요.');
        return;
      }

      const res = await fetch(`${STUDIO_API_BASE_URL}/api/auth/delete-account`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ lang: 'ko' }),
      });
      const data = (await res.json().catch(() => ({}))) as { detail?: string };
      if (!res.ok) {
        setDeleteAccountError(
          data.detail ||
            '회원 탈퇴 처리 중 오류가 발생했습니다. 잠시 후 다시 시도하거나 1:1 오픈카카오톡으로 문의해 주세요.',
        );
        return;
      }

      try {
        localStorage.removeItem(HISTORY_STORAGE_KEY);
        localStorage.removeItem('anr_last_active_result');
        localStorage.removeItem(`kkiri_welcome_seen_${user.id}`);
        localStorage.removeItem(`kkiri_nick_updated_${user.id}`);
        localStorage.removeItem(`kkiri_pw_updated_${user.id}`);
      } catch {
        // ignore storage cleanup errors
      }
      setStudioHistory([]);
      setDeleteAccountOpen(false);
      setDeleteAccountChecked(false);
      await signOut();
      toast.success('회원 탈퇴 및 계정 데이터 파기가 완료되었습니다.');
    } catch {
      setDeleteAccountError(
        '네트워크 오류로 회원 탈퇴를 완료하지 못했습니다. 잠시 후 다시 시도해 주세요.',
      );
    } finally {
      setDeleteAccountLoading(false);
    }
  };

  const handleConfirmDeleteRecord = async () => {
    if (!deleteTarget) return;
    setDeletingRecord(true);
    try {
      if (deleteTarget.kind === 'studio-one') {
        const next = studioHistory.filter((item) => item.id !== deleteTarget.id);
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
        setStudioHistory(next);
        toast.success('스튜디오 분석 기록을 영구 삭제했습니다.');
      } else if (deleteTarget.kind === 'studio-all') {
        localStorage.removeItem(HISTORY_STORAGE_KEY);
        setStudioHistory([]);
        toast.success('모든 스튜디오 분석 기록을 영구 삭제했습니다.');
      } else if (deleteTarget.kind === 'vault-one') {
        const updated = await deleteVaultItem(deleteTarget.id);
        setVaultItems(updated);
        toast.success('릴리즈 보관함 기록을 영구 삭제했습니다.');
      } else if (deleteTarget.kind === 'template-one') {
        const updated = await deleteRecentTemplate(deleteTarget.id);
        setRecentTemplates(updated);
        toast.success('최근 서식 기록을 영구 삭제했습니다.');
      } else if (deleteTarget.kind === 'release-all') {
        for (const v of vaultItems) {
          await deleteVaultItem(v.id);
        }
        for (const t of recentTemplates) {
          await deleteRecentTemplate(t.id);
        }
        setVaultItems([]);
        setRecentTemplates([]);
        toast.success('모든 릴리즈 보관함 및 서식 기록을 영구 삭제했습니다.');
      }
      setDeleteTarget(null);
    } catch {
      toast.error('기록 삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingRecord(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[calc(100vh-116px)] w-full max-w-[1600px] flex-1 flex-col px-3 pb-4 pt-4 sm:px-5">
      {/* Folder-Tab Strip */}
      <nav
        aria-label="마이페이지 탭"
        className="relative z-10 -mb-px flex flex-wrap items-end gap-1 px-0.5"
      >
        {MYPAGE_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = tab.id === activeTab;
          const badge =
            tab.id === 'records'
              ? studioHistory.length + vaultItems.length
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
              <span className="text-xs font-bold tracking-tight">{tab.label}</span>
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
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl rounded-tl-none border border-[#25252D] bg-[#101014] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.4)] sm:p-6">
        {activeTab === 'support' && (
          <div className="space-y-5">
            {/* 1:1 KakaoTalk Support Card */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[#1ed760]/25 bg-gradient-to-r from-[#1ed760]/[0.08] via-[#141418] to-[#141418] p-5">
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 text-[15px] font-bold text-zinc-100">
                  <MessageCircle className="h-4 w-4 text-[#1ed760]" strokeWidth={2} />
                  <span>KKIRI 고객센터 · 1:1 오픈카카오톡 문의</span>
                </div>
                <p className="text-[12.5px] leading-relaxed text-zinc-400">
                  버그 제보나 기능 문의 시 아래 버튼을 누르면 계정·조개·최근 곡·기기 진단 정보가 자동 복사되어 1:1 카카오톡으로 연결됩니다.
                </p>
                {copyNotice && (
                  <div className="mt-2 inline-block rounded-lg border border-[#1ed760]/40 bg-[#1ed760]/12 px-3 py-1.5 text-[12px] font-medium text-[#86efac]">
                    {copyNotice}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => void handleOpenKakaoSupport()}
                className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-[#FEE500] px-4 py-2.5 text-[13px] font-bold text-[#191919] shadow transition hover:brightness-95"
              >
                <MessageCircle className="h-4 w-4 fill-current" />
                <span>1:1 오픈카카오톡 문의하기</span>
                <ExternalLink className="h-3.5 w-3.5 opacity-75" />
              </button>
            </div>

            {/* FAQ + 6-Step Guide 2-Column Layout */}
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              {/* Left 6 cols: FAQ Accordion */}
              <section className="space-y-3 lg:col-span-6">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2.5">
                  <HelpCircle className="h-4 w-4 text-[#1ed760]" strokeWidth={1.8} />
                  <h3 className="text-[14.5px] font-semibold text-zinc-100">
                    자주 묻는 질문 (FAQ)
                  </h3>
                </div>

                <div className="space-y-2">
                  {FAQ_ITEMS_KO.map((item) => {
                    const isOpen = openFaqId === item.id;
                    return (
                      <div
                        key={item.id}
                        className="overflow-hidden rounded-xl border border-white/[0.08] bg-[#141418]"
                      >
                        <button
                          type="button"
                          onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                          aria-expanded={isOpen}
                          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[12.5px] font-semibold text-zinc-100 transition hover:bg-white/[0.02]"
                        >
                          <span>{item.q}</span>
                          {isOpen ? (
                            <ChevronUp className="h-4 w-4 shrink-0 text-[#1ed760]" />
                          ) : (
                            <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500" />
                          )}
                        </button>
                        {isOpen && (
                          <div className="border-t border-white/[0.06] bg-[#111114] px-4 py-3 text-[12px] leading-relaxed text-zinc-300">
                            <span className="mr-1.5 font-bold text-[#1ed760]">A.</span>
                            {item.a}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* Right 6 cols: Flagship-First Individual Feature Guide */}
              <section className="space-y-3 lg:col-span-6">
                <div className="flex items-center gap-2 border-b border-white/[0.08] pb-2.5">
                  <BookOpen className="h-4 w-4 text-sky-400" strokeWidth={1.8} />
                  <h3 className="text-[14.5px] font-semibold text-zinc-100">
                    KKIRI 기능별 이용 가이드
                  </h3>
                </div>

                <div className="max-h-[420px] space-y-2 overflow-y-auto pr-1">
                  {GUIDE_STEPS.map((item) => (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#141418] px-4 py-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ade80]">
                            {item.badge}
                          </span>
                          <span className="text-[12.5px] font-bold text-zinc-100">
                            {item.title}
                          </span>
                        </div>
                        <p className="text-[11.5px] leading-relaxed text-zinc-400">{item.desc}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => navigate(item.target)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#18181b] px-2.5 py-1.5 text-[11px] font-semibold text-zinc-200 transition hover:border-[#1ed760]/45 hover:text-[#1ed760]"
                      >
                        <span>이동</span>
                        <ArrowRight className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            </div>

            {/* Today's 3-Minute Zero-API Audio Quiz (Daily Mission) */}
            {quizQuestions.length > 0 && (
              <section className="rounded-xl border border-white/[0.08] bg-[#141418] p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <h3 className="text-[14px] font-semibold text-zinc-100">오늘의 3분 오디오 퀴즈</h3>
                      <span className="rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ade80]">
                        2문항+ 통과 시 조개 +1
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11.5px] text-zinc-400">
                      마스터링 · 차트 · 유통 실무 상식을 풀고 오늘의 미션을 완료하세요.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={quizSubmitting}
                    onClick={() => void handleSubmitDailyQuiz()}
                    className="rounded-lg bg-[#1ed760] px-3.5 py-1.5 text-[12px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:opacity-50"
                  >
                    {quizSubmitting ? '채점 중...' : '퀴즈 제출'}
                  </button>
                </div>

                <div className="mt-3.5 grid grid-cols-1 gap-3 lg:grid-cols-3">
                  {quizQuestions.map((q, qIdx) => {
                    const graded = quizResult?.results.find((r) => r.question_id === q.id);
                    return (
                      <div
                        key={q.id}
                        className="flex flex-col justify-between rounded-lg border border-white/[0.07] bg-[#18181b]/70 p-3"
                      >
                        <div>
                          <div className="flex items-center justify-between text-[10.5px] text-zinc-400">
                            <span className="font-semibold text-[#4ade80]">{q.category}</span>
                            <span>Q{qIdx + 1}</span>
                          </div>
                          <p className="mt-1 text-[12px] font-medium leading-relaxed text-zinc-100">
                            {q.prompt}
                          </p>
                          <div className="mt-2.5 space-y-1.5">
                            {q.options.map((opt, optIdx) => {
                              const picked = quizAnswers[q.id] === optIdx;
                              return (
                                <button
                                  key={opt}
                                  type="button"
                                  onClick={() =>
                                    setQuizAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                                  }
                                  className={`w-full rounded-md border px-2.5 py-1.5 text-left text-[11.5px] transition ${
                                    picked
                                      ? 'border-[#1ed760]/60 bg-[#1ed760]/12 font-semibold text-[#4ade80]'
                                      : 'border-white/[0.08] bg-[#111114] text-zinc-300 hover:border-white/[0.2]'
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
                            className={`mt-2.5 rounded-md border px-2.5 py-1.5 text-[11px] leading-relaxed ${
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
              </section>
            )}

            {/* Bottom Legal Links & Collapsible Engineering Specs */}
            <div className="space-y-3 border-t border-white/[0.08] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2 text-[12px]">
                  <a
                    href="/privacy.html"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141418] px-3 py-1.5 text-zinc-300 hover:border-white/[0.2] hover:text-zinc-100"
                  >
                    <span>개인정보처리방침</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href="/terms.html"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141418] px-3 py-1.5 text-zinc-300 hover:border-white/[0.2] hover:text-zinc-100"
                  >
                    <span>이용약관 · 운영정책</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href="/delete-account.html"
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.1] bg-[#141418] px-3 py-1.5 text-zinc-300 hover:border-white/[0.2] hover:text-zinc-100"
                  >
                    <span>계정 및 데이터 삭제 안내</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>

                <button
                  type="button"
                  onClick={() => setShowEngSpecs((prev) => !prev)}
                  className="inline-flex items-center gap-1 rounded-lg border border-white/[0.08] bg-[#141418] px-3 py-1.5 text-[11.5px] font-medium text-zinc-400 transition hover:text-zinc-200"
                >
                  <span>스튜디오 엔지니어링 상세 스펙</span>
                  {showEngSpecs ? (
                    <ChevronUp className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" />
                  )}
                </button>
              </div>

              {showEngSpecs && (
                <div className="space-y-1.5 rounded-xl border border-white/[0.08] bg-[#141418] p-4 text-[12px] leading-relaxed text-zinc-300">
                  <p>
                    • <strong>듀얼 브레인 채점:</strong> 대규모 차트 데이터 기반 흥행 구조 분석 + 스튜디오 표준 음향 계측 및 오디오 AI 결합
                  </p>
                  <p>
                    • <strong>KKIRI MASTER DSP:</strong> 멀티스테이지 적응형 마스터링 엔진 (저역 모노 정돈 · 다이내믹 EQ · 멀티밴드 컴프레션 · 트루피크 세이프 리미터)
                  </p>
                  <p>
                    • <strong>Zero-Retention 보안:</strong> 업로드 음원과 렌더링 파일은 처리 직후 서버에서 영구 삭제됩니다
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === 'account' && (
          <div className="mx-auto w-full max-w-4xl space-y-4">
            {/* Profile + Shell Hero Card featuring kkiri-think.webp */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-gradient-to-r from-[#1ed760]/[0.08] via-[#141418] to-[#8b5cf6]/[0.08] px-4 py-3">
              <div className="flex items-center gap-3.5">
                <img
                  src="/assets/kkiri-think.webp"
                  alt="KKIRI 마스코트"
                  className="h-20 w-20 shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(30,215,96,0.2)] sm:h-24 sm:w-24"
                />
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-[15.5px] font-bold text-zinc-100">
                      {user ? currentNickname : 'KKIRI 통합 계정'}
                    </h2>
                    {user && economy?.is_admin && (
                      <span className="rounded border border-[#1ed760]/45 bg-[#1ed760]/15 px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                        ADMIN
                      </span>
                    )}
                    {user && isGoogleProvider && (
                      <span className="rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[10.5px] font-medium text-sky-300">
                        Google 연동
                      </span>
                    )}
                  </div>
                  <p className="text-[12.5px] text-zinc-400">
                    {user
                      ? user.email || 'KKIRI AI 스튜디오 통합 계정'
                      : '기존 KKIRI AI 계정으로 로그인해 조개 잔액과 계정 설정을 관리하세요.'}
                  </p>
                  {user && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={openMissionsModal}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.08] bg-[#18181b] px-2.5 py-1 text-[12px] font-semibold text-zinc-100 transition hover:border-[#1ed760]/45"
                      >
                        <KkiriShellIcon className="h-3.5 w-3.5 text-[#1ed760]" strokeWidth={1.8} />
                        <span className="font-mono-code">
                          미션 조개 {missionShells} / {economy?.max_shells ?? 20}
                        </span>
                      </button>
                      <span className="text-[11.5px] text-zinc-500">
                        {economy?.is_admin
                          ? '관리자 계정 · 일일 한도 및 조개 차감 무제한'
                          : economy
                            ? economy.next_expiry_date
                              ? `1곡 분석 ${economy.daily_pass.single_remaining}/10 · 다음 소멸 ${economy.next_expiry_date} (${economy.next_expiry_amount ?? 0}개)`
                              : `1곡 분석 ${economy.daily_pass.single_remaining}/10 · 획득일 30일 순차 소멸`
                            : '1곡 분석 10회 · 마스터링 1회 · Deep Coach 1회 무료'}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {user && (
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={requestSignOut}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/[0.12] bg-[#18181b] px-3.5 py-2 text-[12px] font-medium text-zinc-200 transition hover:bg-[#27272a]"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>로그아웃</span>
                  </button>
                </div>
              )}
            </div>

            {!user ? (
              <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-[#141418] px-6 py-12 text-center">
                <UserCheck className="h-7 w-7 text-zinc-500" strokeWidth={1.6} />
                <p className="mt-3 text-[14px] font-medium text-zinc-200">
                  로그인 후 계정 정보를 변경할 수 있습니다.
                </p>
                <p className="mt-1 text-[12.5px] text-zinc-500">
                  닉네임 변경, 비밀번호 설정 등 내 계정 관리 메뉴가 열립니다.
                </p>
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
                >
                  <LogIn className="h-4 w-4" />
                  <span>로그인하기</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {/* Left Card: Nickname Change with 30-day Cooldown */}
                <form
                  onSubmit={(e) => void handleNicknameSubmit(e)}
                  className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-4"
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
                      <div className="flex items-center gap-2 text-[14.5px] font-semibold text-zinc-100">
                        <UserPen className="h-4 w-4 text-[#1ed760]" strokeWidth={1.8} />
                        <span>닉네임 변경</span>
                      </div>
                      {nickCooldown.locked && (
                        <span className="font-mono-code inline-flex items-center gap-1 rounded border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                          <Clock className="h-3 w-3" />
                          D-{nickCooldown.daysLeft}
                        </span>
                      )}
                    </div>

                    <div className="rounded-lg border border-white/[0.07] bg-[#101014] px-3.5 py-2.5 text-[12px] text-zinc-400">
                      변경 후 <strong className="text-zinc-200">30일 동안</strong>은 닉네임을 다시 변경할 수 없습니다.
                      {nickCooldown.locked && (
                        <div className="mt-1 font-medium text-amber-300">
                          다음 변경 가능일: {nickCooldown.unlockDateLabel}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="mb-1.5 block text-[11.5px] text-zinc-400">
                        새 닉네임 (2~20자)
                      </label>
                      <input
                        type="text"
                        maxLength={20}
                        value={nicknameInput}
                        disabled={nickCooldown.locked || savingNickname}
                        onChange={(e) => setNicknameInput(e.target.value)}
                        placeholder="활동하실 닉네임을 입력해 주세요"
                        className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </div>
                  </div>

                  <div className="mt-5 flex justify-end">
                    <button
                      type="submit"
                      disabled={nickCooldown.locked || savingNickname}
                      className="rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {savingNickname
                        ? '변경 중...'
                        : nickCooldown.locked
                          ? `30일 제한 중 (D-${nickCooldown.daysLeft})`
                          : '닉네임 변경'}
                    </button>
                  </div>
                </form>

                {/* Right Card: Password Change with 30-day Cooldown */}
                <form
                  onSubmit={(e) => void handlePasswordSubmit(e)}
                  className="flex flex-col justify-between rounded-xl border border-white/[0.08] bg-[#141418] p-4"
                >
                  <div className="space-y-3.5">
                    <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-3">
                      <div className="flex items-center gap-2 text-[14.5px] font-semibold text-zinc-100">
                        <KeyRound className="h-4 w-4 text-[#1ed760]" strokeWidth={1.8} />
                        <span>비밀번호 변경</span>
                      </div>
                      {pwCooldown.locked && (
                        <span className="font-mono-code inline-flex items-center gap-1 rounded border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-amber-300">
                          <Clock className="h-3 w-3" />
                          D-{pwCooldown.daysLeft}
                        </span>
                      )}
                    </div>

                    <div className="rounded-lg border border-white/[0.07] bg-[#101014] px-3.5 py-2.5 text-[12px] text-zinc-400">
                      보안 정책상 비밀번호는 변경 후 <strong className="text-zinc-200">30일 동안</strong> 다시 변경할 수 없습니다.
                      {isGoogleProvider && (
                        <div className="mt-1 text-zinc-500">
                          Google 소셜 로그인 계정에서도 이메일 로그인용 비밀번호를 별도로 설정할 수 있습니다.
                        </div>
                      )}
                      {pwCooldown.locked && (
                        <div className="mt-1 font-medium text-amber-300">
                          다음 변경 가능일: {pwCooldown.unlockDateLabel}
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1.5 block text-[11.5px] text-zinc-400">
                          새 비밀번호 (8자 이상)
                        </label>
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={newPassword}
                          disabled={pwCooldown.locked || savingPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="새 비밀번호 입력"
                          className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                        />
                      </div>
                      <div>
                        <label className="mb-1.5 block text-[11.5px] text-zinc-400">
                          새 비밀번호 확인
                        </label>
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={confirmPassword}
                          disabled={pwCooldown.locked || savingPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder="비밀번호 재입력"
                          className="w-full rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[13px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/50 focus:outline-none disabled:cursor-not-allowed disabled:opacity-50"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="mt-5 flex justify-end">
                    <button
                      type="submit"
                      disabled={pwCooldown.locked || savingPassword}
                      className="rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {savingPassword
                        ? '변경 중...'
                        : pwCooldown.locked
                          ? `30일 제한 중 (D-${pwCooldown.daysLeft})`
                          : '비밀번호 변경'}
                    </button>
                  </div>
                </form>

                {/* Danger Zone: Permanent Account Deletion */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/25 bg-red-500/[0.04] px-4 py-3 lg:col-span-2">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 text-[14px] font-semibold text-red-300">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" strokeWidth={1.9} />
                      <span>회원 탈퇴 · 계정 영구 삭제</span>
                    </div>
                    <p className="text-[12px] leading-relaxed text-zinc-400">
                      탈퇴 시 보유 중인 잔여 조개(유료·무료 포함)와 계정 정보·분석 이력·커뮤니티 활동이 즉시 영구 파기되며 복구할 수 없습니다.{' '}
                      <a
                        href="/delete-account.html"
                        target="_blank"
                        rel="noreferrer"
                        className="text-red-300 underline underline-offset-2 hover:text-red-200"
                      >
                        데이터 삭제 안내 보기
                      </a>
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setDeleteAccountError('');
                      setDeleteAccountChecked(false);
                      setDeleteAccountOpen(true);
                    }}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-red-500/45 bg-red-500/15 px-4 py-2 text-[12.5px] font-semibold text-red-200 transition hover:bg-red-500 hover:text-white"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>회원 탈퇴</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {activeTab === 'records' && (
          <div className="space-y-5">
            {/* Zero-Retention Deletion Principle Notice */}
            <div className="flex items-start gap-3 rounded-xl border border-amber-400/30 bg-amber-500/[0.08] px-4 py-3.5">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#1ed760]" strokeWidth={1.9} />
              <div className="text-[12px] leading-relaxed text-zinc-300">
                <strong className="text-zinc-100">Zero-Retention & 로컬 기록 삭제 원칙:</strong> KKIRI는 원본 음원과 분석 파일을 서버에 저장하지 않습니다. 아래 목록은{' '}
                <strong className="text-amber-200">현재 브라우저에만 저장된 로컬 기록</strong>이므로 삭제 시 서버 백업 없이 즉시 영구 삭제되며 복구할 수 없습니다.
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Left: Studio Analysis History */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                  <div>
                    <h2 className="text-[15px] font-semibold text-zinc-100">
                      스튜디오 분석 기록 ({studioHistory.length})
                    </h2>
                    <p className="mt-0.5 text-[12px] text-zinc-400">
                      현재 브라우저에 저장된 곡별 히트 점수 및 LUFS 기록
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {studioHistory.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            kind: 'studio-all',
                            label: `스튜디오 분석 기록 전체 (${studioHistory.length}건)`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11.5px] font-medium text-red-300 transition hover:bg-red-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>전체 삭제</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('/studio')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-semibold text-[#09090b]"
                    >
                      <span>스튜디오</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {studioHistory.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#141418] px-5 py-10 text-center text-[12.5px] text-zinc-400">
                    이 브라우저에 저장된 스튜디오 분석 기록이 아직 없습니다.
                  </div>
                ) : (
                  <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#141418]">
                    {studioHistory.map((item) => {
                      const m = extractMetrics(item.data || {});
                      const trackTitle = item.data?.file_name || 'Untitled Track';
                      return (
                        <div
                          key={item.id}
                          className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[12.5px]"
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-zinc-100">{trackTitle}</div>
                            <div className="text-[11px] text-zinc-500">
                              {item.dateLabel || item.timestamp || '최근'} ·{' '}
                              {item.data?.detected_genre || item.data?.genre || 'unknown'}
                            </div>
                          </div>
                          <div className="flex items-center gap-2.5 text-[12px]">
                            <span className="font-mono-code text-zinc-400">
                              {m.integratedLufs !== null
                                ? `${m.integratedLufs} LUFS`
                                : `${m.loudness} dB`}
                            </span>
                            <span className="font-mono-code rounded border border-white/[0.08] bg-[#18181b] px-2 py-0.5 text-[#1ed760]">
                              {m.overall}점
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteTarget({
                                  kind: 'studio-one',
                                  id: item.id,
                                  label: trackTitle,
                                })
                              }
                              title="기록 삭제"
                              aria-label={`${trackTitle} 기록 삭제`}
                              className="rounded-md p-1 text-zinc-500 transition hover:bg-red-500/10 hover:text-red-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Right: Release Vault & Recent Templates */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/[0.08] pb-3">
                  <div>
                    <h2 className="text-[15px] font-semibold text-zinc-100">
                      릴리즈 보관함 & 서식 ({vaultItems.length + recentTemplates.length})
                    </h2>
                    <p className="mt-0.5 text-[12px] text-zinc-400">
                      로컬에 보관된 발매 세트 및 자주 쓰는 유통사 양식
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    {vaultItems.length + recentTemplates.length > 0 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDeleteTarget({
                            kind: 'release-all',
                            label: `릴리즈 보관함 및 서식 전체 (${vaultItems.length + recentTemplates.length}건)`,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11.5px] font-medium text-red-300 transition hover:bg-red-500/20"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        <span>전체 삭제</span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => navigate('/release')}
                      className="inline-flex items-center gap-1 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-semibold text-[#09090b] transition hover:brightness-105"
                    >
                      <span>릴리즈</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {vaultItems.length === 0 && recentTemplates.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#141418] px-5 py-10 text-center text-[12.5px] text-zinc-400">
                    저장된 릴리즈 프로젝트나 최근 사용한 유통사 양식이 아직 없습니다.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {vaultItems.length > 0 && (
                      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#141418]">
                        {vaultItems.map((v) => {
                          const label = `${v.albumTitle || '제목 미지정'} — ${
                            v.artistName || '아티스트 미지정'
                          }`;
                          return (
                            <div
                              key={v.id}
                              className="flex items-center justify-between gap-3 px-4 py-3 text-[12.5px]"
                            >
                              <div className="min-w-0">
                                <div className="truncate font-medium text-zinc-100">{label}</div>
                                <div className="text-[11px] text-zinc-500">
                                  트랙 {v.trackCount}곡 · {v.templateFilename}
                                </div>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <span className="font-mono-code rounded border border-white/[0.08] bg-[#18181b] px-2 py-0.5 text-[10.5px] uppercase text-zinc-300">
                                  {v.fileFormat}
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDeleteTarget({
                                      kind: 'vault-one',
                                      id: v.id,
                                      label,
                                    })
                                  }
                                  title="보관함 항목 삭제"
                                  aria-label={`${label} 삭제`}
                                  className="rounded-md p-1 text-zinc-500 transition hover:bg-red-500/10 hover:text-red-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {recentTemplates.length > 0 && (
                      <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-[#141418]">
                        {recentTemplates.map((t) => (
                          <div
                            key={t.id}
                            className="flex items-center justify-between gap-3 px-4 py-2.5 text-[12px]"
                          >
                            <span className="truncate font-medium text-zinc-200">{t.filename}</span>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="font-mono-code rounded border border-white/[0.08] bg-[#18181b] px-2 py-0.5 text-[10px] uppercase text-zinc-300">
                                {t.format}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  setDeleteTarget({
                                    kind: 'template-one',
                                    id: t.id,
                                    label: t.filename,
                                  })
                                }
                                title="서식 삭제"
                                aria-label={`${t.filename} 삭제`}
                                className="rounded-md p-1 text-zinc-500 transition hover:bg-red-500/10 hover:text-red-400"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}
      </div>

      {/* Zero-Retention Record Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
          onClick={() => !deletingRecord && setDeleteTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-[15px] font-semibold text-zinc-100">
              <AlertTriangle className="h-4 w-4 text-amber-400" strokeWidth={2} />
              <span>로컬 기록 영구 삭제 확인</span>
            </div>
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-zinc-300">
              <strong className="text-zinc-100">{deleteTarget.label}</strong> 항목을 삭제하시겠습니까?
            </p>
            <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-100">
              KKIRI의 Zero-Retention 원칙에 따라 해당 데이터는 서버에 백업되어 있지 않으며, 한 번 삭제하면 다시 복구할 수 없습니다.
            </div>
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={deletingRecord}
                onClick={() => setDeleteTarget(null)}
                className="rounded-lg border border-white/[0.1] px-3.5 py-2 text-[12.5px] text-zinc-300 hover:bg-white/[0.05]"
              >
                취소
              </button>
              <button
                type="button"
                disabled={deletingRecord}
                onClick={() => void handleConfirmDeleteRecord()}
                className="rounded-lg bg-red-500 px-4 py-2 text-[12.5px] font-semibold text-white transition hover:bg-red-600 disabled:opacity-50"
              >
                {deletingRecord ? '삭제 중...' : '영구 삭제'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Account Permanent Deletion Confirmation Modal */}
      {deleteAccountOpen && user && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
          onClick={() => !deleteAccountLoading && setDeleteAccountOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-red-500/30 bg-[#111114] p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2.5 text-[15px] font-semibold text-red-300">
              <AlertTriangle className="h-4 w-4 text-red-400" strokeWidth={2} />
              <span>KKIRI 계정 영구 탈퇴 확인</span>
            </div>
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-zinc-300">
              <strong className="text-zinc-100">{user.email || currentNickname}</strong> 계정을 영구 삭제하시겠습니까?
            </p>
            <div className="mt-3 space-y-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-red-100">
              <p>• 보유 중인 잔여 조개(유료·무료 포함)는 즉시 소멸되며 환불·복구가 불가합니다.</p>
              <p>• 프로필, 스튜디오 서버 이력, 커뮤니티 글·댓글 및 연동 데이터가 영구 파기됩니다.</p>
            </div>

            <label className="mt-3 flex cursor-pointer items-start gap-2 rounded-lg border border-white/[0.08] bg-[#18181b] px-3 py-2.5 text-[12px] text-zinc-200">
              <input
                type="checkbox"
                checked={deleteAccountChecked}
                disabled={deleteAccountLoading}
                onChange={(e) => setDeleteAccountChecked(e.target.checked)}
                className="mt-0.5 accent-red-500"
              />
              <span>위 안내를 모두 확인했으며, 계정 영구 삭제에 동의합니다.</span>
            </label>

            {deleteAccountError && (
              <div className="mt-2.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3 py-2 text-[12px] text-red-200">
                {deleteAccountError}
              </div>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={deleteAccountLoading}
                onClick={() => {
                  setDeleteAccountOpen(false);
                  setDeleteAccountChecked(false);
                  setDeleteAccountError('');
                }}
                className="rounded-lg border border-white/[0.1] px-3.5 py-2 text-[12.5px] text-zinc-300 hover:bg-white/[0.05]"
              >
                취소
              </button>
              <button
                type="button"
                disabled={!deleteAccountChecked || deleteAccountLoading}
                onClick={() => void handleDeleteAccount()}
                className="rounded-lg bg-red-600 px-4 py-2 text-[12.5px] font-semibold text-white transition hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-45"
              >
                {deleteAccountLoading ? '탈퇴 처리 중...' : '영구 탈퇴하기'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
