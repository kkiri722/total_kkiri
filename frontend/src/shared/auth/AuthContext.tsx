import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { Lock, LogIn, Mail, X } from 'lucide-react';
import { toast } from 'sonner';
import { supabase } from './supabaseClient';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  walletTokens: number | null;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  refreshWallet: () => Promise<void>;
  signOut: () => Promise<void>;
  requestSignOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [walletTokens, setWalletTokens] = useState<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const refreshWalletForUser = useCallback(async (uid: string | undefined) => {
    if (!supabase || !uid) {
      setWalletTokens(null);
      return;
    }
    try {
      const { data, error } = await supabase
        .from('user_wallets')
        .select('tokens')
        .eq('user_id', uid)
        .maybeSingle();
      if (!error && data && typeof data.tokens === 'number') {
        setWalletTokens(data.tokens);
      } else {
        setWalletTokens(null);
      }
    } catch {
      setWalletTokens(null);
    }
  }, []);

  const refreshWallet = useCallback(async () => {
    await refreshWalletForUser(user?.id);
  }, [refreshWalletForUser, user?.id]);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let mounted = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      const nextUser = data?.session?.user ?? null;
      setUser(nextUser);
      setLoading(false);
      void refreshWalletForUser(nextUser?.id);
    });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setLoading(false);
      void refreshWalletForUser(nextUser?.id);
    });

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, [refreshWalletForUser]);

  const openAuthModal = useCallback(() => {
    setFormError('');
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setFormError('');
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    setUser(null);
    setWalletTokens(null);
    setSignOutConfirmOpen(false);
    toast.success('KKIRI 통합 계정에서 로그아웃되었습니다.');
  }, []);

  const requestSignOut = useCallback(() => {
    setSignOutConfirmOpen(true);
  }, []);

  const handleGoogleLogin = async () => {
    if (!supabase) {
      setFormError('Supabase 연결 설정이 없습니다.');
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) throw error;
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Google 로그인에 실패했습니다.');
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setFormError('Supabase 연결 설정이 없습니다.');
      return;
    }
    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      setFormError('이메일과 비밀번호를 입력해 주세요.');
      return;
    }
    setFormError('');
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        toast.success('KKIRI 통합 계정에 로그인했습니다.');
        setAuthModalOpen(false);
      } else {
        const { error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
        });
        if (error) throw error;
        toast.success('인증 메일을 확인해 주세요. 가입 후 바로 이용할 수 있습니다.');
        setAuthModalOpen(false);
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : '인증 처리 중 오류가 발생했습니다.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        walletTokens,
        authModalOpen,
        openAuthModal,
        closeAuthModal,
        refreshWallet,
        signOut,
        requestSignOut,
      }}
    >
      {children}

      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
          onClick={closeAuthModal}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/icon-192.png"
                  alt="KKIRI"
                  className="h-8 w-8 rounded-full border border-[#1ed760]/40 object-cover"
                />
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-100">KKIRI 통합 계정</h2>
                  <p className="text-[11.5px] text-zinc-400">
                    KKIRI AI · KKIRI the plug 공용 계정
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAuthModal}
                aria-label="닫기"
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-white/[0.08] bg-[#18181b] px-3.5 py-2.5 text-[12px] leading-relaxed text-zinc-300">
              기존 <strong>KKIRI AI</strong> 계정으로 바로 로그인하고 내 조개 잔액과 스튜디오 분석 기록을 이어서 사용할 수 있습니다.
            </div>

            <button
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={submitting}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-zinc-100 px-4 py-2.5 text-[13px] font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-60"
            >
              <LogIn className="h-4 w-4" />
              <span>Google 계정으로 계속하기</span>
            </button>

            <div className="my-4 flex items-center gap-3 text-[11px] text-zinc-500">
              <span className="h-px flex-1 bg-white/[0.08]" />
              <span>또는 이메일로 계속하기</span>
              <span className="h-px flex-1 bg-white/[0.08]" />
            </div>

            <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">이메일</label>
                <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2">
                  <Mail className="h-4 w-4 text-zinc-500" />
                  <input
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">비밀번호</label>
                <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2">
                  <Lock className="h-4 w-4 text-zinc-500" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="6자 이상 입력"
                    className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              </div>

              {formError && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-[#1ed760] px-4 py-2.5 text-[13px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:opacity-60"
              >
                {submitting
                  ? '처리 중...'
                  : mode === 'signin'
                    ? '이메일로 로그인'
                    : '이메일로 새 계정 만들기'}
              </button>
            </form>

            <div className="mt-4 flex items-center justify-between text-[12px] text-zinc-400">
              <span>
                {mode === 'signin' ? '아직 KKIRI 계정이 없나요?' : '이미 계정이 있나요?'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
                  setFormError('');
                }}
                className="font-medium text-[#1ed760] hover:underline"
              >
                {mode === 'signin' ? '회원가입' : '로그인으로 돌아가기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {signOutConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
          onClick={() => setSignOutConfirmOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-[15px] font-semibold text-zinc-100">
              KKIRI AI 스튜디오를 포함해 전체 로그아웃할까요?
            </h3>
            <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-400">
              KKIRI the plug에서 로그아웃하면 연동된 KKIRI AI 스튜디오에서도 함께 로그아웃됩니다.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSignOutConfirmOpen(false)}
                className="rounded-lg border border-white/[0.1] bg-[#18181b] px-3.5 py-2 text-[12.5px] font-medium text-zinc-300 hover:bg-[#27272a]"
              >
                취소
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-lg bg-red-500 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-red-600"
              >
                전체 로그아웃
              </button>
            </div>
          </div>
        </div>
      )}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
