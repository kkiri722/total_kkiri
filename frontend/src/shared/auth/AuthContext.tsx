import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import type { User } from '@supabase/supabase-js';
import { Lock, LogIn, Mail, User as UserIcon, X } from 'lucide-react';
import { toast } from 'sonner';
import { resolveApiUrl } from '../../features/release/api/client';
import { suppressWorkGuardFor } from '../guard/WorkGuardContext';
import { useLanguage } from '../i18n/LanguageContext';
import { getFreshAccessToken, supabase } from './supabaseClient';

const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '774281555198-ffno5091d2fbvg82ct3fttsi97g9emqa.apps.googleusercontent.com';

const LOGIN_LOCK_STORAGE_KEY = 'kkiri_login_lock_v1';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000;

interface GoogleGsiIdApi {
  initialize: (config: {
    client_id: string;
    nonce: string;
    callback: (response: { credential?: string }) => void | Promise<void>;
  }) => void;
  renderButton: (
    parent: HTMLElement,
    options: {
      type: string;
      theme: string;
      size: string;
      text: string;
      shape: string;
      width: number;
      logo_alignment: string;
    },
  ) => void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: GoogleGsiIdApi;
      };
    };
  }
}

interface LocalLockEntry {
  count: number;
  lockedUntil: number;
}

interface LocalLockState {
  count: number;
  lockedUntil: number;
  remainingSec: number;
}

function readLocalLockMap(): Record<string, LocalLockEntry> {
  try {
    const raw = localStorage.getItem(LOGIN_LOCK_STORAGE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (!parsed || typeof parsed !== 'object') return {};
    return parsed as Record<string, LocalLockEntry>;
  } catch {
    return {};
  }
}

function writeLocalLockMap(map: Record<string, LocalLockEntry>): void {
  try {
    localStorage.setItem(LOGIN_LOCK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

function getLocalLockState(emailNorm: string): LocalLockState {
  if (!emailNorm) return { count: 0, lockedUntil: 0, remainingSec: 0 };
  const map = readLocalLockMap();
  const entry = map[emailNorm];
  if (!entry || typeof entry !== 'object') {
    return { count: 0, lockedUntil: 0, remainingSec: 0 };
  }
  const now = Date.now();
  const lockedUntil = Number(entry.lockedUntil || 0);
  if (lockedUntil > now) {
    return {
      count: Number(entry.count || MAX_LOGIN_ATTEMPTS),
      lockedUntil,
      remainingSec: Math.max(1, Math.ceil((lockedUntil - now) / 1000)),
    };
  }
  if (lockedUntil > 0) {
    delete map[emailNorm];
    writeLocalLockMap(map);
    return { count: 0, lockedUntil: 0, remainingSec: 0 };
  }
  return { count: Number(entry.count || 0), lockedUntil: 0, remainingSec: 0 };
}

function setLocalLockState(emailNorm: string, count: number, lockedUntil = 0): void {
  if (!emailNorm) return;
  const map = readLocalLockMap();
  if (count <= 0 && !lockedUntil) {
    delete map[emailNorm];
  } else {
    map[emailNorm] = { count, lockedUntil };
  }
  writeLocalLockMap(map);
}

function formatCountdownText(sec: number, isEn = false): string {
  const s = Math.max(1, Number(sec || 0));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  if (isEn) {
    if (mins > 0 && rem > 0) return `${mins}m ${rem}s`;
    if (mins > 0) return `${mins}m`;
    return `${rem}s`;
  }
  if (mins > 0 && rem > 0) return `${mins}분 ${rem}초`;
  if (mins > 0) return `${mins}분`;
  return `${rem}초`;
}

interface AuthProxyResponse {
  access_token?: string;
  refresh_token?: string;
  user?: User;
  detail?: string;
  retry_after_sec?: number;
  failed_count?: number;
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  walletTokens: number | null;
  authModalOpen: boolean;
  openAuthModal: () => void;
  closeAuthModal: () => void;
  refreshWallet: () => Promise<void>;
  getAccessToken: (forceRefresh?: boolean) => Promise<string>;
  signOut: () => Promise<void>;
  requestSignOut: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const { lang, isEn } = useLanguage();
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [walletTokens, setWalletTokens] = useState<number | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [signOutConfirmOpen, setSignOutConfirmOpen] = useState(false);

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [formNotice, setFormNotice] = useState('');
  const [gsiReady, setGsiReady] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const normalizedEmail = email.trim().toLowerCase();
  const lockInfo =
    mode === 'signin'
      ? getLocalLockState(normalizedEmail)
      : { count: 0, lockedUntil: 0, remainingSec: 0 };
  const activeLockRemainingSec =
    lockInfo.lockedUntil > nowMs
      ? Math.max(1, Math.ceil((lockInfo.lockedUntil - nowMs) / 1000))
      : 0;
  const isLoginLocked = mode === 'signin' && activeLockRemainingSec > 0;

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

  const getAccessToken = useCallback(async (forceRefresh = false) => {
    return getFreshAccessToken(forceRefresh);
  }, []);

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

  useEffect(() => {
    if (!authModalOpen || !isLoginLocked) return undefined;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [authModalOpen, isLoginLocked]);

  useEffect(() => {
    if (!authModalOpen || !supabase) {
      setGsiReady(false);
      return undefined;
    }
    const client = supabase;
    let cancelled = false;

    const initGoogleGsi = async () => {
      const gsi = window.google?.accounts?.id;
      const btnContainer = googleBtnRef.current;
      if (!gsi || !btnContainer) return;

      try {
        const randomBytes = new Uint8Array(16);
        window.crypto.getRandomValues(randomBytes);
        const rawNonce = Array.from(randomBytes)
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        const encoded = new TextEncoder().encode(rawNonce);
        const hashBuffer = await window.crypto.subtle.digest('SHA-256', encoded);
        const hashedNonce = Array.from(new Uint8Array(hashBuffer))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');

        if (cancelled || !googleBtnRef.current) return;

        gsi.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashedNonce,
          callback: async (response) => {
            if (!response?.credential) return;
            setFormError('');
            setFormNotice('');
            setSubmitting(true);
            try {
              const { data, error } = await client.auth.signInWithIdToken({
                provider: 'google',
                token: response.credential,
                nonce: rawNonce,
              });
              if (error) throw error;
              if (data?.user) {
                toast.success(
                  isEnRef.current
                    ? 'Signed in to KKIRI Unified Account.'
                    : 'KKIRI 통합 계정에 로그인했습니다.',
                );
                setAuthModalOpen(false);
              }
            } catch (err) {
              setFormError(
                err instanceof Error
                  ? err.message
                  : isEnRef.current
                    ? 'Google authentication failed.'
                    : 'Google 토큰 인증 중 오류가 발생했습니다.',
              );
            } finally {
              setSubmitting(false);
            }
          },
        });

        googleBtnRef.current.innerHTML = '';
        gsi.renderButton(googleBtnRef.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          width: 360,
          logo_alignment: 'left',
        });
        setGsiReady(true);
      } catch {
        setGsiReady(false);
      }
    };

    const timer = window.setTimeout(() => {
      void initGoogleGsi();
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [authModalOpen]);

  const openAuthModal = useCallback(() => {
    setFormError('');
    setFormNotice('');
    setNowMs(Date.now());
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setFormError('');
    setFormNotice('');
  }, []);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    try {
      localStorage.removeItem('anr_studio_history');
      localStorage.removeItem('anr_last_active_result');
    } catch {
      // ignore storage errors
    }
    setUser(null);
    setWalletTokens(null);
    setSignOutConfirmOpen(false);
    toast.success(
      isEnRef.current
        ? 'Signed out of KKIRI Unified Account.'
        : 'KKIRI 통합 계정에서 로그아웃되었습니다.',
    );
  }, []);

  const requestSignOut = useCallback(() => {
    setSignOutConfirmOpen(true);
  }, []);

  const handleGoogleLogin = async () => {
    if (!supabase) {
      setFormError(isEn ? 'Supabase is not configured.' : 'Supabase 연결 설정이 없습니다.');
      return;
    }
    setFormError('');
    setFormNotice('');
    setSubmitting(true);
    try {
      suppressWorkGuardFor(6000);
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: window.location.origin,
        },
      });
      if (error) throw error;
    } catch (err) {
      suppressWorkGuardFor(0);
      setFormError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Google sign-in failed.'
            : 'Google 로그인에 실패했습니다.',
      );
      setSubmitting(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setFormError(isEn ? 'Supabase is not configured.' : 'Supabase 연결 설정이 없습니다.');
      return;
    }
    const cleanEmail = email.trim();
    const cleanEmailLower = cleanEmail.toLowerCase();
    if (!cleanEmail || !password) {
      setFormError(
        isEn ? 'Please enter both email and password.' : '이메일과 비밀번호를 입력해 주세요.',
      );
      return;
    }
    if (password.length < 6) {
      setFormError(
        isEn
          ? 'Password must be at least 6 characters.'
          : '비밀번호는 최소 6자 이상이어야 합니다.',
      );
      return;
    }

    if (mode === 'signin') {
      const preLock = getLocalLockState(cleanEmailLower);
      if (preLock.remainingSec > 0) {
        setNowMs(Date.now());
        setFormError(
          isEn
            ? `Locked for 10 min after ${MAX_LOGIN_ATTEMPTS} failed attempts. (Retry in ${formatCountdownText(preLock.remainingSec, true)})`
            : `로그인 ${MAX_LOGIN_ATTEMPTS}회 연속 실패로 10분간 로그인이 제한되었습니다. (${formatCountdownText(preLock.remainingSec, false)} 후 다시 시도)`,
        );
        return;
      }
    }

    setFormError('');
    setFormNotice('');
    setSubmitting(true);
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: displayName.trim() || 'KKIRI',
              display_name: displayName.trim() || 'KKIRI',
            },
          },
        });
        if (error) throw error;

        if (data?.user && data?.session) {
          toast.success(
            isEn
              ? 'Account created & signed in!'
              : 'KKIRI 통합 계정에 가입 및 로그인되었습니다.',
          );
          setAuthModalOpen(false);
        } else if (data?.user) {
          setFormNotice(
            isEn
              ? 'Verification email sent. Please confirm in your inbox before signing in.'
              : '가입 확인 메일을 발송했습니다. 메일함에서 인증을 완료한 뒤 로그인해 주세요.',
          );
        }
        return;
      }

      let handledByProxy = false;
      try {
        const res = await fetch(resolveApiUrl('/api/auth/login'), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: cleanEmailLower,
            password,
            lang,
          }),
        });
        const data = (await res.json().catch(() => null)) as AuthProxyResponse | null;

        if (res.ok && data?.access_token && data?.refresh_token) {
          handledByProxy = true;
          setLocalLockState(cleanEmailLower, 0, 0);
          const { error: sessErr } = await supabase.auth.setSession({
            access_token: data.access_token,
            refresh_token: data.refresh_token,
          });
          if (sessErr) throw sessErr;
          toast.success(
            isEn ? 'Signed in to KKIRI Unified Account.' : 'KKIRI 통합 계정에 로그인했습니다.',
          );
          setAuthModalOpen(false);
          return;
        }

        if (res.status === 429) {
          handledByProxy = true;
          const retrySec = Math.max(1, Number(data?.retry_after_sec || 600));
          const lockedUntil = Date.now() + retrySec * 1000;
          setLocalLockState(cleanEmailLower, MAX_LOGIN_ATTEMPTS, lockedUntil);
          setNowMs(Date.now());
          setFormError(
            data?.detail ||
              (isEn
                ? `Locked for 10 min after ${MAX_LOGIN_ATTEMPTS} failed attempts. (Retry in ${formatCountdownText(retrySec, true)})`
                : `로그인 ${MAX_LOGIN_ATTEMPTS}회 연속 실패로 10분간 제한됩니다. (${formatCountdownText(retrySec, false)} 후 다시 시도)`),
          );
          return;
        }

        if (res.status === 401) {
          handledByProxy = true;
          const failedCount = Number(data?.failed_count || 1);
          setLocalLockState(cleanEmailLower, failedCount, 0);
          setFormError(
            data?.detail ||
              (isEn ? 'Invalid email or password.' : '이메일 또는 비밀번호가 올바르지 않습니다.'),
          );
          return;
        }

        if (res.status === 400 || res.status === 403) {
          handledByProxy = true;
          setFormError(
            data?.detail ||
              (isEn ? 'Please check your input details.' : '입력 정보를 확인해 주세요.'),
          );
          return;
        }
      } catch (proxyErr) {
        if (handledByProxy) throw proxyErr;
      }

      // Resilient fallback ONLY when backend auth proxy is unreachable / >= 500
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (error) {
        const msgLower = String(error.message || '').toLowerCase();
        if (
          msgLower.includes('invalid login credentials') ||
          msgLower.includes('invalid_credentials')
        ) {
          const prev = getLocalLockState(cleanEmailLower);
          const nextCount = Number(prev.count || 0) + 1;
          if (nextCount >= MAX_LOGIN_ATTEMPTS) {
            const until = Date.now() + LOCKOUT_MS;
            setLocalLockState(cleanEmailLower, nextCount, until);
            setNowMs(Date.now());
            setFormError(
              isEn
                ? `Locked for 10 min after ${MAX_LOGIN_ATTEMPTS} failed attempts.`
                : `로그인 ${MAX_LOGIN_ATTEMPTS}회 연속 실패로 10분간 로그인이 제한됩니다.`,
            );
            return;
          }
          setLocalLockState(cleanEmailLower, nextCount, 0);
          const rem = MAX_LOGIN_ATTEMPTS - nextCount;
          setFormError(
            isEn
              ? `Invalid email or password. (${rem}/${MAX_LOGIN_ATTEMPTS} attempts left)`
              : `이메일 또는 비밀번호가 올바르지 않습니다. (남은 시도: ${rem}/${MAX_LOGIN_ATTEMPTS}회)`,
          );
          return;
        }
        throw error;
      }

      if (data?.user) {
        setLocalLockState(cleanEmailLower, 0, 0);
        toast.success(
          isEn ? 'Signed in to KKIRI Unified Account.' : 'KKIRI 통합 계정에 로그인했습니다.',
        );
        setAuthModalOpen(false);
      }
    } catch (err) {
      setFormError(
        err instanceof Error
          ? err.message
          : isEn
            ? 'Authentication failed.'
            : '인증 처리 중 오류가 발생했습니다.',
      );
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
        getAccessToken,
        signOut,
        requestSignOut,
      }}
    >
      {children}

      {authModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <img
                  src="/icon-192.png"
                  alt="KKIRI"
                  className="h-8 w-8 rounded-full border border-[#1ed760]/40 object-cover"
                />
                <div>
                  <h2 className="text-[15px] font-semibold text-zinc-100">
                    {isEn ? 'KKIRI Account' : 'KKIRI 통합 계정'}
                  </h2>
                  <p className="text-[11.5px] text-zinc-400">
                    {isEn
                      ? 'Shared across KKIRI AI & KKIRI the plug'
                      : 'KKIRI AI · KKIRI the plug 공용 계정'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeAuthModal}
                aria-label={isEn ? 'Close' : '닫기'}
                className="rounded-lg p-1 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 rounded-lg border border-white/[0.08] bg-[#18181b] px-3.5 py-2.5 text-[12px] leading-relaxed text-zinc-300">
              {isEn ? (
                <>
                  Sign in free for daily <strong>10 track scans · 1 AI Mastering · 1 Deep Coach</strong> (shared with existing KKIRI AI accounts).
                </>
              ) : (
                <>
                  로그인하면 매일 <strong>1곡 분석 10회 · AI 마스터링 1회 · Deep Coach 1회 무료</strong> (기존 KKIRI AI 계정 공용).
                </>
              )}
            </div>

            <div
              ref={googleBtnRef}
              className={gsiReady ? 'mt-4 flex justify-center' : 'hidden'}
            />

            <button
              type="button"
              onClick={() => void handleGoogleLogin()}
              disabled={submitting}
              className={
                gsiReady
                  ? 'mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-[#18181b] px-3 py-2 text-[12px] font-medium text-zinc-300 transition hover:bg-white/[0.06] disabled:opacity-60'
                  : 'mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-white/[0.12] bg-zinc-100 px-4 py-2.5 text-[13px] font-semibold text-zinc-950 transition hover:bg-white disabled:opacity-60'
              }
            >
              <LogIn className="h-4 w-4" />
              <span>
                {gsiReady
                  ? isEn
                    ? 'Popup blocked? Sign in with Google redirect'
                    : '팝업이 차단된 경우: 브라우저 리다이렉트로 Google 로그인'
                  : isEn
                    ? 'Continue with Google'
                    : 'Google 계정으로 계속하기'}
              </span>
            </button>

            <div className="my-4 flex items-center gap-3 text-[11px] text-zinc-500">
              <span className="h-px flex-1 bg-white/[0.08]" />
              <span>{isEn ? 'Or continue with email' : '또는 이메일로 계속하기'}</span>
              <span className="h-px flex-1 bg-white/[0.08]" />
            </div>

            <form onSubmit={(e) => void handleEmailSubmit(e)} className="space-y-3">
              {mode === 'signup' && (
                <div>
                  <label className="mb-1 block text-[11.5px] text-zinc-400">
                    {isEn ? 'Producer Name (optional)' : '활동명 (선택)'}
                  </label>
                  <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2">
                    <UserIcon className="h-4 w-4 text-zinc-500" />
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder={isEn ? 'Default: KKIRI' : '기본값: KKIRI'}
                      className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="mb-1 block text-[11.5px] text-zinc-400">
                  {isEn ? 'Email' : '이메일'}
                </label>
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
                <label className="mb-1 block text-[11.5px] text-zinc-400">
                  {isEn ? 'Password (min 6 characters)' : '비밀번호 (6자 이상)'}
                </label>
                <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2">
                  <Lock className="h-4 w-4 text-zinc-500" />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={isEn ? 'At least 6 characters' : '6자 이상 입력'}
                    className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                  />
                </div>
              </div>

              {formNotice && (
                <div className="rounded-lg border border-[#1ed760]/40 bg-[#1ed760]/10 px-3 py-2 text-[12px] font-medium text-[#86efac]">
                  {formNotice}
                </div>
              )}

              {formError && (
                <div className="rounded-lg border border-red-500/35 bg-red-500/10 px-3 py-2 text-[12px] text-red-300">
                  {formError}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || isLoginLocked}
                className="w-full rounded-lg bg-[#1ed760] px-4 py-2.5 text-[13px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {submitting
                  ? isEn ? 'Processing...' : '처리 중...'
                  : isLoginLocked
                    ? isEn
                      ? `Locked (${formatCountdownText(activeLockRemainingSec, true)})`
                      : `로그인 제한 (${formatCountdownText(activeLockRemainingSec, false)} 후 가능)`
                    : mode === 'signin'
                      ? isEn ? 'Sign In with Email' : '이메일로 로그인'
                      : isEn ? 'Create Account' : '이메일로 새 계정 만들기'}
              </button>

              <p className="pt-1 text-center text-[11px] leading-relaxed text-zinc-400">
                {isEn ? 'By continuing, you agree to our ' : '계속 진행하면 '}
                <a
                  href="/terms.html"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#1ed760] underline hover:brightness-110"
                >
                  {isEn ? 'Terms of Service' : '이용약관'}
                </a>
                {isEn ? ' and ' : ' 및 '}
                <a
                  href="/privacy.html"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[#1ed760] underline hover:brightness-110"
                >
                  {isEn ? 'Privacy Policy' : '개인정보처리방침'}
                </a>
                {isEn ? '.' : '에 동의하는 것으로 간주됩니다.'}
              </p>
            </form>

            <div className="mt-4 flex items-center justify-between text-[12px] text-zinc-400">
              <span>
                {mode === 'signin'
                  ? isEn ? "Don't have a KKIRI account?" : '아직 KKIRI 계정이 없나요?'
                  : isEn ? 'Already have an account?' : '이미 계정이 있나요?'}
              </span>
              <button
                type="button"
                onClick={() => {
                  setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
                  setFormError('');
                  setFormNotice('');
                }}
                className="font-medium text-[#1ed760] hover:underline"
              >
                {mode === 'signin'
                  ? isEn ? 'Sign Up' : '회원가입'
                  : isEn ? 'Back to Sign In' : '로그인으로 돌아가기'}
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
              {isEn ? 'Sign out of your KKIRI account?' : 'KKIRI 계정에서 로그아웃할까요?'}
            </h3>
            <p className="mt-2 text-[12.5px] leading-relaxed text-zinc-400">
              {isEn
                ? 'Signing out ends your active Studio, Release, and Community session.'
                : '로그아웃하면 스튜디오 · 릴리즈 · 커뮤니티 세션이 함께 종료됩니다.'}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setSignOutConfirmOpen(false)}
                className="rounded-lg border border-white/[0.1] bg-[#18181b] px-3.5 py-2 text-[12.5px] font-medium text-zinc-300 hover:bg-[#27272a]"
              >
                {isEn ? 'Cancel' : '취소'}
              </button>
              <button
                type="button"
                onClick={() => void signOut()}
                className="rounded-lg bg-red-500 px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-red-600"
              >
                {isEn ? 'Sign Out' : '로그아웃'}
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
