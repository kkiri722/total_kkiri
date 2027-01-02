import { useEffect, useState, type ComponentType, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  ChevronDown,
  ChevronUp,
  Clock,
  Coffee,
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
import { useLanguage } from '../../shared/i18n/LanguageContext';
import { trackEvent } from '../../shared/analytics/ga4';
import { supabase } from '../../shared/auth/supabaseClient';
import { localizeAuthError, validateNewPassword } from '../../shared/auth/passwordPolicy';
import { KkiriShellIcon } from '../../shared/components/KkiriShellIcon';
import { KKIRI_BOT_HELPER_FACE_IMG } from '../support_bot/supportBotQuickData';
import { WorkspaceSubNav } from '../../shared/ui/WorkspaceSubNav';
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
import { clearSavedExportDir } from '../release/utils/exportDirDb';
import { clearSupportMessages } from '../support_bot/supportBotStorage';
import {
  extractMetrics,
  formatHistoryDateLabel,
  HISTORY_STORAGE_KEY,
  MAX_HISTORY_ITEMS,
} from '../studio/utils/historyGrowth';
import { mergeLocalAndCloudHistory } from '../../shared/studioHistorySync';

type MyPageTabId = 'support' | 'account' | 'records';

const KAKAO_OPENCHAT_URL = 'https://open.kakao.com/me/kkiriai';
const BUY_ME_A_COFFEE_URL = 'https://buymeacoffee.com/kkiri722';
const STUDIO_API_BASE_URL = String(
  import.meta.env.VITE_STUDIO_API_BASE_URL ||
    import.meta.env.VITE_AI_API_BASE_URL ||
    import.meta.env.VITE_API_URL ||
    'https://kkiri722-kkiri722-hit-backend.hf.space',
).replace(/\/$/, '');
const COOLDOWN_DAYS = 30;
const COOLDOWN_MS = COOLDOWN_DAYS * 24 * 60 * 60 * 1000;

interface LocalHistoryItem {
  id: string;
  cloudId?: string | number | null;
  createdAt?: string;
  dateLabel?: string;
  timestamp?: string;
  data?: {
    file_name?: string;
    is_sample?: boolean;
    detected_genre?: string;
    genre?: string;
    dual_scores?: {
      genre_score?: number;
      global_score?: number;
    };
    dual_brain?: {
      final_hit_score?: number;
    };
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
  { id: 'account', label: '1. 내 계정', icon: UserCheck },
  { id: 'support', label: '2. 고객지원 · 가이드', icon: LifeBuoy },
  { id: 'records', label: '3. 내 작업 기록', icon: FolderArchive },
];

function parseMyPageTab(raw: string | null): MyPageTabId | null {
  if (raw === 'account' || raw === 'support' || raw === 'records') return raw;
  return null;
}

const FAQ_ITEMS_KO = [
  {
    id: 'q1',
    q: 'Q1. 업로드한 내 미발매 음원이나 사진이 유출되거나 AI 학습에 쓰이지 않나요?',
    a: '절대 안심하세요! 커버 에디터와 2트랙 AI 믹스는 100% 브라우저 로컬에서 처리되어 서버에 파일이 업로드되지 않습니다. 곡 분석·1트랙 보정·마스터링으로 전송된 음원도 처리 직후 서버에서 즉시 영구 삭제(Zero-Retention)되며, 외부 공개나 AI 모델 학습에 절대 활용되지 않습니다.',
  },
  {
    id: 'q2',
    q: 'Q2. RELEASE SCORE(발매 완성도 점수)는 어떤 기준으로 계산되나요?',
    a: "아티스트 인지도나 마케팅 거품을 배제하고, 스튜디오 음향 완성도(70%: 48kHz DSP + CLAP)와 곡의 작곡·편곡 구조 참고 지표(30%: Spotify 인기도 기반)에 장르별 상업 사운드 기준선 보정을 결합해 산출합니다. 다중 비교 '타이틀 선정'은 러프 데모 음압 불이익을 완화한 4축 공정 비교(작곡·편곡 구조 38% · 15초 훅 22% · 장르 트렌드 15% · 사운드 완성도 25%)를 기반으로 발매 목적 3모드(밸런스·숏폼·사운드)에 따라 가중치를 전환하며, 작곡 잠재력이 뛰어나지만 믹싱만 아쉬운 곡은 '다이아몬드 원석' 배지로 표시해 드립니다.",
  },
  {
    id: 'q3',
    q: 'Q3. 음악 파일을 올렸는데 분석이 안 되거나 비음악 안내가 떠요.',
    a: '쾌적한 분석을 위해 곡 길이 최대 6분 · 용량 80MB 이하의 .mp3, .wav, .m4a, .flac 파일을 지원합니다. 80MB를 초과하는 초고용량 WAV 파일은 MP3(320kbps)로 변환해 올려주시고, 악기 반주나 멜로디가 없는 통화 녹음·단순 음성 메모는 자동으로 필터링됩니다.',
  },
  {
    id: 'q4',
    q: 'Q4. 같은 곡인데 믹싱을 수정해서 다시 올리면 점수가 바뀌나요?',
    a: "네! 사운드 처방전에 맞춰 보컬 밸런스, 저역대 정리, 전체 음압을 다듬은 뒤 재업로드하시면 '사운드 완성도' 점수와 RELEASE SCORE가 실제로 반영·상승하는 것을 확인하실 수 있습니다.",
  },
  {
    id: 'q5',
    q: 'Q5. 🐚 미션 조개와 일일 패스는 어떻게 모으고 사용하나요?',
    a: 'KKIRI the plug 통합웹은 유료 결제 없는 100% 무료 플랫폼입니다. 커버 에디터 · 보컬+비트 2트랙 AI 믹스 · 작사·라임은 무제한 무료이며, 로그인 시 매일 00:00(KST)마다 곡 분석 10회 · AI 마스터링 1회 · Deep Coach 1회 · 1트랙 비교 6회가 리셋됩니다. 상단 [오늘의 미션]에서 활동 및 출석(3일 +2 · 7일 +4)을 완료해 미션 조개를 최대 20개까지 모을 수 있고(1트랙 WAV·마스터링 추가 2개 / Deep Coach 추가 3개 / 타이틀 선정 2~5곡 3개·6~10곡 5개 / AI 아트워크 5개·일 1회), 지급일 기준 30일 순차 소멸·현금 환불 불가 정책이 적용됩니다. 단, 샘플 곡·샘플 사진·라임 샘플 가사·릴리즈 샘플 폴더 등 기본 샘플 체험은 오늘의 미션 달성에서 제외되며, 본인 음원·가사·발매 자료로 실행할 때만 완료됩니다.',
  },
  {
    id: 'q6',
    q: 'Q6. AI 분석·커버 결과물과 릴리즈 서류 검수 책임은 어떻게 되나요?',
    a: '스튜디오 점수·Deep Coach·타이틀 추천과 AI 아트워크, 릴리즈 유통 시트/DDEX 결과물은 참고용 자동화 도구이며 상업적 성과나 유통사 승인을 보증하지 않습니다. 업로드 음원의 저작권 적법성, 유통사 AI 생성물 표기(YouTube Content ID 비활성화 권장 등) 및 최종 배포 전 권리 검수 책임은 이용자 본인에게 있습니다.',
  },
];

const GUIDE_STEPS: Array<{
  id: string;
  badge: '릴리즈' | '스튜디오' | '크리에이티브' | '홈 허브' | '커뮤니티';
  target: string;
  title: string;
  desc: string;
}> = [
  {
    id: 'release',
    badge: '릴리즈',
    target: '/release',
    title: '릴리즈 · 발매 자동화 (유통 시트 · QA · DDEX)',
    desc: '샘플 폴더 1클릭 체험을 지원하며(샘플 체험은 오늘의 미션 달성 제외), 마스터 음원·커버·가사·메모를 올려 유통사 엑셀/DOCX 서류를 자동 채우고 엑셀 배율/전체화면 검수·저장 전 미정리 항목 점검·오디오 규격/AI 고지까지 로컬에서 확인합니다.',
  },
  {
    id: 'single',
    badge: '스튜디오',
    target: '/studio',
    title: '곡 분석 & Deep Coach (전곡 정밀 청취 · 구간 노트)',
    desc: '비로그인 3초 샘플 리포트 체험(한·영 Deep Coach 포함 · 샘플 체험은 오늘의 미션 달성 제외)을 지원합니다. 음원을 올리면 RELEASE SCORE(발매 완성도 점수), AI 사운드 닥터, 오디오 DNA(48kHz 정밀 계측 · 플랫폼별 재생 음압 비교 · 사운드 성향 프로필), 전곡 정밀 청취 기반 구간별 처방·귀로 확인 가이드를 바로 확인합니다.',
  },
  {
    id: 'mixing',
    badge: '스튜디오',
    target: '/studio?tab=mixing',
    title: '믹스 · 보정 (2트랙 무제한 무료 · 1트랙 WAV 2개)',
    desc: '보컬+비트 2트랙 믹스는 5종 사운드 프리셋(보컬 선명·단단한 펀치·몽환 공간감·따뜻한 질감·드라이 밀착)과 7단계 로컬 DSP로 브라우저에서 무제한 무료, 합본 1트랙 보정은 30초 비교(일 6회 무료) 후 24-bit WAV(조개 2개)로 저장합니다.',
  },
  {
    id: 'master',
    badge: '스튜디오',
    target: '/studio?tab=master',
    title: 'AI 마스터링 (KKIRI MASTER)',
    desc: '밸런스·펀치·선명 3가지 질감과 강도를 선택해 30초 Before/After A/B 비교 청취 후 무손실 WAV 24-bit로 저장합니다.',
  },
  {
    id: 'photo-cover',
    badge: '크리에이티브',
    target: '/creative?tab=photo-cover',
    title: '커버 에디터 (무제한 무료 · 로컬 편집)',
    desc: '무료 로그인 후 조개 차감 없이 내 사진에 원클릭 앨범 스타일 6종, 멀티 텍스트, 손글씨 펜을 더해 3000×3000 유통 규격 커버와 9:16 스토리를 바로 저장합니다.',
  },
  {
    id: 'cover',
    badge: '크리에이티브',
    target: '/creative?tab=cover',
    title: 'AI 아트워크 (1곡 분석 연동 · 일 1회 · 조개 5개)',
    desc: '2단계 워크벤치(비주얼 쇼케이스 → 핵심 구도 5종 · 프롬프트 반영 강도 3단 올인원 설정)에서 곡 분석 DNA와 16,004곡 차트 색감 데이터를 바탕으로 3000×3000 맞춤 AI 아트워크 1장을 생성합니다.',
  },
  {
    id: 'title',
    badge: '크리에이티브',
    target: '/creative?tab=title',
    title: '타이틀 선정 · 추천 트랙순서 (2~5곡 3개 · 6~10곡 5개)',
    desc: '후보곡 2~10곡을 비교해 1위 타이틀, 블라인드 15초 A/B 청음, 9:16 결과 카드와 추천 트랙순서를 정리합니다.',
  },
  {
    id: 'rhyme',
    badge: '크리에이티브',
    target: '/creative?tab=rhyme',
    title: '작사 · 라임 (무제한 무료)',
    desc: '본인 가사를 붙여넣으면 실시간 음운 라임 맵과 자연스러운 라임 단어 추천을 무제한 무료로 확인합니다. (기본 샘플 가사 체험은 오늘의 미션 달성 제외)',
  },
  {
    id: 'studio-room',
    badge: '커뮤니티',
    target: '/community',
    title: '내 작업실 · 영구 꾸미기 · 구경하기',
    desc: '로그인 후 7종 테마·소품·업적 트로피·벽면 앨범 액자로 나만의 작업실을 꾸미고 영구 저장하세요. 오픈 이벤트로 꾸미고 공개 전환 시 AI 아트워크 1회 무료 이용권을 드립니다.',
  },
  {
    id: 'community',
    badge: '커뮤니티',
    target: '/community?tab=board',
    title: '피드백·협업 게시판 & 퀴즈',
    desc: '피드백·협업 게시판과 매일 열리는 3분 퀴즈(2문항+ 정답)로 오늘의 미션 조개(+1)를 모아보세요.',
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

export function MyPageView({
  onOpenSupportBot,
}: {
  onOpenSupportBot?: (initialPrompt?: string) => void;
}) {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { isEn } = useLanguage();
  const { user, openAuthModal, requestSignOut, getAccessToken, signOut } = useAuth();
  const { economy, openMissionsModal } = useHubEconomy();
  const missionShells = economy?.mission_shells ?? 0;
  const [activeTab, setActiveTab] = useState<MyPageTabId>(
    () => parseMyPageTab(searchParams.get('tab')) ?? 'account',
  );
  const [botDraft, setBotDraft] = useState('');

  useEffect(() => {
    const requested = parseMyPageTab(searchParams.get('tab'));
    if (requested) setActiveTab(requested);
  }, [searchParams]);

  const handleSelectTab = (tabId: MyPageTabId) => {
    setActiveTab(tabId);
    setSearchParams(tabId === 'account' ? {} : { tab: tabId }, { replace: true });
  };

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
      'KKIRI',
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

  useEffect(() => {
    if (!supabase || !user?.id) return;
    let cancelled = false;
    supabase
      .from('analysis_history')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(MAX_HISTORY_ITEMS)
      .then(({ data: rows, error }) => {
        if (cancelled || error || !Array.isArray(rows)) return;
        const cloudItems: LocalHistoryItem[] = rows
          .filter((r) => r.report_json)
          .map((r) => ({
            id: r.id,
            cloudId: r.id,
            createdAt: r.created_at,
            dateLabel: formatHistoryDateLabel(r.created_at),
            timestamp: new Date(r.created_at).toLocaleTimeString('ko-KR', {
              hour: '2-digit',
              minute: '2-digit',
            }),
            data: r.report_json,
          }));
        const localCurrent = loadLocalStudioHistory();
        const { merged, toUpload } = mergeLocalAndCloudHistory(
          localCurrent,
          cloudItems,
          MAX_HISTORY_ITEMS
        );
        setStudioHistory(merged);
        try {
          localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(merged));
          if (merged.length === 0) {
            localStorage.removeItem('anr_last_active_result');
          }
        } catch {
          // ignore storage errors
        }
        for (const pending of toUpload) {
          const d = pending.data;
          if (!d || !supabase) continue;
          supabase
            .from('analysis_history')
            .insert({
              user_id: user.id,
              file_name: d.file_name || 'Unknown Track',
              detected_genre: d.detected_genre || d.genre || 'pop',
              genre_score: d.dual_scores?.genre_score ?? d.dual_brain?.final_hit_score ?? 0,
              global_score: d.dual_scores?.global_score ?? 0,
              report_json: d,
            })
            .select('id')
            .maybeSingle()
            .then(({ data: inserted }) => {
              if (cancelled || !inserted?.id) return;
              setStudioHistory((prev) => {
                const updated = prev.map((item) =>
                  item.id === pending.id ? { ...item, cloudId: inserted.id } : item
                );
                try {
                  localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
                } catch {
                  // ignore storage errors
                }
                return updated;
              });
            });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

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
      `• 보유 미션 조개: ${user ? (economy ? `${missionShells} / ${economy.max_shells ?? 20}개` : '확인 중') : '비로그인'}`,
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
    const pwCheck = validateNewPassword(newPassword, confirmPassword, {
      email: user.email,
      isEn: false,
    });
    if (!pwCheck.valid) {
      toast.warning(pwCheck.error);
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
      toast.error(localizeAuthError(err, false));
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
        clearSupportMessages(user.id);
        localStorage.removeItem(`kkiri_support_chat_v2:${user.id}`);
        localStorage.removeItem(`kkiri_support_chat_v1:${user.id}`);
        localStorage.removeItem('kkiri_login_lock_v1');
        localStorage.removeItem(HISTORY_STORAGE_KEY);
        localStorage.removeItem('anr_last_active_result');
        localStorage.removeItem(`kkiri_welcome_seen_${user.id}`);
        localStorage.removeItem(`kkiri_welcomed_${user.id}`);
        localStorage.removeItem(`kkiri_nick_updated_${user.id}`);
        localStorage.removeItem(`kkiri_pw_updated_${user.id}`);
        sessionStorage.removeItem(`kkiri_econ_snap_v1:${user.id}`);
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
        const targetEntry = studioHistory.find((item) => item.id === deleteTarget.id);
        const cloudId =
          targetEntry?.cloudId ??
          (!String(deleteTarget.id || '').startsWith('local_') ? deleteTarget.id : null);
        if (supabase && user?.id && cloudId !== null && cloudId !== undefined) {
          const { error: delErr } = await supabase
            .from('analysis_history')
            .delete()
            .eq('user_id', user.id)
            .eq('id', cloudId);
          if (delErr) throw delErr;
        }
        const next = studioHistory.filter((item) => item.id !== deleteTarget.id);
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
        if (next.length === 0) {
          localStorage.removeItem('anr_last_active_result');
        }
        setStudioHistory(next);
        toast.success('스튜디오 분석 기록을 영구 삭제했습니다.');
      } else if (deleteTarget.kind === 'studio-all') {
        if (supabase && user?.id) {
          const { error: delAllErr } = await supabase
            .from('analysis_history')
            .delete()
            .eq('user_id', user.id);
          if (delAllErr) throw delAllErr;
        }
        localStorage.removeItem(HISTORY_STORAGE_KEY);
        localStorage.removeItem('anr_last_active_result');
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
        await clearSavedExportDir();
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
    <div className="mx-auto flex min-h-[calc(100vh-68px)] w-full max-w-[1360px] flex-1 flex-col px-3 pb-4 pt-4 sm:px-5">
      <WorkspaceSubNav
        ariaLabel="마이페이지 탭"
        activeId={activeTab}
        onSelect={(id) => handleSelectTab(id as MyPageTabId)}
        items={MYPAGE_TABS.map((tab, idx) => {
          const totalRecords = studioHistory.length + vaultItems.length;
          return {
            id: tab.id,
            stepNum: `0${idx + 1}`,
            label: tab.label.replace(/^\d+\.\s*/, ''),
            mobileLabel:
              tab.id === 'support'
                ? '고객지원'
                : tab.id === 'records'
                  ? '작업 기록'
                  : '내 계정',
            badge: tab.id === 'records' && totalRecords > 0 ? totalRecords : null,
          };
        })}
      />

      {/* Detached SaaS Workspace Frame */}
      <div className="mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto rounded-2xl border border-white/[0.08] bg-[#121216] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:mt-2.5 sm:p-6">
        {activeTab === 'support' && (
          <div className="space-y-5">
            {/* Single unified top bar: KKIRI Guide Bot input + 1:1 KakaoTalk button */}
            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#141418] p-3.5">
              <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center">
                {onOpenSupportBot ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const q = botDraft.trim();
                      setBotDraft('');
                      onOpenSupportBot(q || undefined);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2"
                  >
                    <img
                      src={KKIRI_BOT_HELPER_FACE_IMG}
                      alt="Kkiri Manager"
                      className="h-9 w-9 shrink-0 rounded-full border border-[#1ed760]/40 bg-[#111114] object-cover"
                    />
                    <input
                      type="text"
                      maxLength={300}
                      value={botDraft}
                      onChange={(e) => setBotDraft(e.target.value)}
                      placeholder={
                        isEn
                          ? 'Ask Kkiri Manager (e.g. passes, privacy, 1-track vs 2-track)...'
                          : '끼리 매니저에게 편하게 물어보세요 (예: 남은 패스, 음원 저장 여부, 1트랙 vs 2트랙)...'
                      }
                      className="min-w-0 flex-1 rounded-lg border border-white/[0.1] bg-[#0a0b0d] px-3 py-2 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/55 focus:outline-none"
                    />
                    <button
                      type="submit"
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg bg-[#1ed760] px-3.5 py-2 text-[12px] font-bold text-[#09090b] transition hover:brightness-105"
                    >
                      <span>{isEn ? 'Ask' : '질문하기'}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </form>
                ) : (
                  <div className="flex flex-1 items-center gap-2 text-[13px] font-semibold text-zinc-100">
                    <MessageCircle className="h-4 w-4 text-[#1ed760]" strokeWidth={2} />
                    <span>KKIRI 고객센터 · 이용 가이드</span>
                  </div>
                )}

                <div className="hidden h-7 w-px bg-white/[0.08] lg:block" aria-hidden="true" />

                <button
                  type="button"
                  onClick={() => void handleOpenKakaoSupport()}
                  title="버그 제보나 기능 문의 시 계정·조개·최근 곡·기기 진단 정보가 자동 복사되어 1:1 카카오톡으로 연결됩니다."
                  className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg bg-[#FEE500] px-3.5 py-2 text-[12px] font-bold text-[#191919] shadow-sm transition hover:brightness-95"
                >
                  <MessageCircle className="h-3.5 w-3.5 fill-current" />
                  <span>1:1 오픈카톡 문의</span>
                  <ExternalLink className="h-3 w-3 opacity-75" />
                </button>
              </div>

              {copyNotice ? (
                <div className="rounded-lg border border-[#1ed760]/35 bg-[#1ed760]/10 px-3 py-1.5 text-[11.5px] font-medium text-[#86efac]">
                  {copyNotice}
                </div>
              ) : (
                <p className="px-0.5 text-[11px] text-zinc-500">
                  버그·계정 문의는 <span className="text-zinc-300">1:1 오픈카톡 문의</span>를 누르면 기기·조개·최근 곡 진단 정보가 자동 복사됩니다.
                </p>
              )}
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
          <div className="w-full space-y-4">
            {/* Profile + Shell Hero Card featuring kkiri-think.webp */}
            <div className="space-y-3 rounded-xl border border-white/[0.08] bg-gradient-to-r from-[#1ed760]/[0.08] via-[#141418] to-[#8b5cf6]/[0.08] px-4 py-3.5 sm:px-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3.5">
                  <img
                    src={
                      user && (economy?.is_admin || (economy?.streak?.longest ?? 0) >= 7)
                        ? '/assets/studio/kkiri/kkiri-crown.webp'
                        : user && (economy?.streak?.current ?? 0) >= 3
                          ? '/assets/studio/kkiri/kkiri-engineer.webp'
                          : '/assets/studio/kkiri/kkiri-classic.webp'
                    }
                    alt="KKIRI 마스코트"
                    className="h-20 w-20 shrink-0 object-contain drop-shadow-[0_6px_14px_rgba(30,215,96,0.2)] sm:h-24 sm:w-24"
                  />
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-[15.5px] font-bold text-zinc-100">
                        {user ? currentNickname : 'KKIRI 통합 계정'}
                      </h2>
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
                            {economy
                              ? `미션 조개 ${missionShells} / ${economy.max_shells ?? 20}`
                              : '미션 조개 -- / 20'}
                          </span>
                        </button>
                        <span className="text-[11.5px] text-zinc-500">
                          {economy
                            ? economy.next_expiry_date
                              ? `다음 소멸 ${economy.next_expiry_date} (${economy.next_expiry_amount ?? 0}개)`
                              : '획득일 기준 30일 순차 소멸 · 현금 환불 불가'
                            : '매일 00:00(KST) 무료 패스 리셋'}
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

              {user && (
                <div className="grid grid-cols-2 gap-2 border-t border-white/[0.06] pt-3 sm:grid-cols-4">
                  {[
                    {
                      label: '곡 분석',
                      val: !economy
                        ? '--'
                        : `${economy.daily_pass.single_remaining} / ${economy.daily_pass.single_limit}`,
                    },
                    {
                      label: 'AI 마스터링',
                      val: !economy
                        ? '--'
                        : `${economy.daily_pass.master_free_remaining} / ${economy.daily_pass.master_free_total}`,
                    },
                    {
                      label: 'Deep Coach',
                      val: !economy
                        ? '--'
                        : `${economy.daily_pass.deep_coach_free_remaining} / ${economy.daily_pass.deep_coach_free_limit}`,
                    },
                    {
                      label: '1트랙 비교',
                      val: !economy
                        ? '--'
                        : economy.daily_pass.mix_preview_remaining !== undefined
                          ? `${economy.daily_pass.mix_preview_remaining} / ${economy.daily_pass.mix_preview_limit ?? 6}`
                          : `일 ${economy.daily_pass.mix_preview_limit ?? 6}회 무료`,
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#111114]/80 px-3 py-2"
                    >
                      <span className="text-[11.5px] font-medium text-zinc-400">{item.label}</span>
                      <span className="font-mono-code text-[12px] font-bold text-[#4ade80]">
                        {item.val}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Pure voluntary Buy Me a Coffee bar (moved to Account tab) */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/20 bg-gradient-to-r from-amber-400/[0.07] via-[#131318] to-[#111114] px-4 py-3">
              <div className="flex min-w-0 flex-1 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-amber-400/30 bg-amber-400/15 text-amber-300">
                  <Coffee className="h-4 w-4" strokeWidth={2} />
                </div>
                <p className="text-[12px] leading-relaxed text-zinc-300">
                  {isEn
                    ? 'KKIRI is 100% free with no paid tiers · Support server & AI costs with a coffee'
                    : 'KKIRI는 유료 결제 없는 100% 무료 음악 AI 플랫폼입니다 · 작업에 도움이 됐다면 커피 한 잔으로 응원해 주세요'}
                </p>
              </div>
              <a
                href={BUY_ME_A_COFFEE_URL}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => trackEvent('bmc_click', { location: 'mypage' })}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-amber-400/40 bg-amber-400/15 px-3.5 py-2 text-[12px] font-bold text-amber-200 transition hover:border-amber-300/70 hover:bg-amber-400/25"
              >
                <Coffee className="h-3.5 w-3.5" strokeWidth={2} />
                <span>{isEn ? 'Buy me a coffee' : '커피 한 잔 응원'}</span>
                <ExternalLink className="h-3 w-3 opacity-75" />
              </a>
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
                          새 비밀번호 (8자 이상 · 영문+숫자 조합)
                        </label>
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={newPassword}
                          disabled={pwCooldown.locked || savingPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="8자 이상 영문+숫자 조합"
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
                      탈퇴 시 보유 중인 미션 조개와 계정 정보·분석 이력·커뮤니티 활동이 즉시 영구 파기되며 복구할 수 없습니다.{' '}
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
                <strong className="text-zinc-100">Zero-Retention & 기록 삭제 원칙:</strong> KKIRI는 원본 음원 파일을 서버에 절대 저장하지 않습니다. 로그인 시 <strong className="text-zinc-100">분석 요약 리포트(최대 20건)</strong>는 클라우드(<code className="font-mono-code text-[11px] text-zinc-200">analysis_history</code>)와 동기화되며 삭제 시 <strong className="text-amber-200">브라우저와 서버에서 함께 영구 삭제</strong>됩니다. 반면 릴리즈 보관함·최근 서식은 <strong className="text-amber-200">현재 브라우저 IndexedDB에만 저장</strong>되어 삭제 시 복구할 수 없습니다.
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
                      현재 브라우저에 저장된 곡별 RELEASE SCORE 및 LUFS 기록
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-5 shadow-2xl">
            <div className="flex items-center gap-2.5 text-[15px] font-semibold text-zinc-100">
              <AlertTriangle className="h-4 w-4 text-amber-400" strokeWidth={2} />
              <span>
                {deleteTarget.kind === 'studio-one' || deleteTarget.kind === 'studio-all'
                  ? '분석 요약 기록 영구 삭제 확인'
                  : '로컬 기록 영구 삭제 확인'}
              </span>
            </div>
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-zinc-300">
              <strong className="text-zinc-100">{deleteTarget.label}</strong> 항목을 삭제하시겠습니까?
            </p>
            <div className="mt-3 rounded-lg border border-amber-400/30 bg-amber-500/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-amber-100">
              {deleteTarget.kind === 'studio-one' || deleteTarget.kind === 'studio-all'
                ? '원본 음원은 서버에 저장되지 않으며, 삭제 시 현재 브라우저와 로그인 계정의 클라우드 분석 요약 기록(analysis_history)에서 모두 영구 삭제되어 복구할 수 없습니다.'
                : '릴리즈 보관함과 최근 서식은 현재 브라우저의 IndexedDB에만 저장되어 서버 백업이 없으며, 한 번 삭제하면 다시 복구할 수 없습니다.'}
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-red-500/30 bg-[#111114] p-5 shadow-2xl">
            <div className="flex items-center gap-2.5 text-[15px] font-semibold text-red-300">
              <AlertTriangle className="h-4 w-4 text-red-400" strokeWidth={2} />
              <span>KKIRI 계정 영구 탈퇴 확인</span>
            </div>
            <p className="mt-2.5 text-[12.5px] leading-relaxed text-zinc-300">
              <strong className="text-zinc-100">{user.email || currentNickname}</strong> 계정을 영구 삭제하시겠습니까?
            </p>
            <div className="mt-3 space-y-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-[12px] leading-relaxed text-red-100">
              <p>• 보유 중인 미션 조개(무상 지급 포인트), 일일 패스, 작업 기록은 즉시 소멸되며 복구가 불가합니다.</p>
              <p>• 프로필, 스튜디오 서버 이력(analysis_history), 커뮤니티 글·댓글 및 연동 데이터가 영구 파기됩니다.</p>
              <p>• 이 브라우저의 릴리즈 보관함·서식(IndexedDB)은 계정 탈퇴와 별개로 로컬에 남을 수 있어, 필요 시 [내 작업 기록] 탭에서 직접 삭제해 주세요.</p>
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
