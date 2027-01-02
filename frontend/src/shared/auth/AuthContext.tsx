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
import { clearSessionAudioAndPredictCache } from '../../features/studio/utils/predictCache';
import { getFreshAccessToken, supabase } from './supabaseClient';
import {
  EMAIL_RESEND_COOLDOWN_MS,
  evaluatePasswordStrength,
  localizeAuthError,
  validateNewPassword,
} from './passwordPolicy';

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

function hashLockKey(emailNorm: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < emailNorm.length; i += 1) {
    const ch = emailNorm.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `h_${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function getLocalLockState(emailNorm: string): LocalLockState {
  if (!emailNorm) return { count: 0, lockedUntil: 0, remainingSec: 0 };
  const map = readLocalLockMap();
  const key = hashLockKey(emailNorm);
  const entry = map[key] ?? map[emailNorm];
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
  if (lockedUntil > 0 || emailNorm in map) {
    delete map[key];
    delete map[emailNorm];
    writeLocalLockMap(map);
    return { count: 0, lockedUntil: 0, remainingSec: 0 };
  }
  return { count: Number(entry.count || 0), lockedUntil: 0, remainingSec: 0 };
}

function setLocalLockState(emailNorm: string, count: number, lockedUntil = 0): void {
  if (!emailNorm) return;
  const map = readLocalLockMap();
  const key = hashLockKey(emailNorm);
  if (emailNorm in map) {
    delete map[emailNorm];
  }
  if (count <= 0 && !lockedUntil) {
    delete map[key];
  } else {
    map[key] = { count, lockedUntil };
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
  code?: string;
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

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot' | 'recovery'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [agreeAge14, setAgreeAge14] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(false);
  const [agreePrivacyOverseas, setAgreePrivacyOverseas] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const allConsentsChecked = agreeAge14 && agreeTerms && agreePrivacyOverseas;

  const resetConsents = useCallback(() => {
    setAgreeAge14(false);
    setAgreeTerms(false);
    setAgreePrivacyOverseas(false);
  }, []);
  const [formError, setFormError] = useState('');
  const [formNotice, setFormNotice] = useState('');
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState('');
  const [resendCooldownUntil, setResendCooldownUntil] = useState(0);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const googleBtnRef = useRef<HTMLDivElement | null>(null);

  const showGoogleSection = mode === 'signin' || mode === 'signup';
  const isNewPasswordMode = mode === 'signup' || mode === 'recovery';
  const pwStrength = isNewPasswordMode ? evaluatePasswordStrength(password) : null;
  const resendCooldownSec =
    resendCooldownUntil > nowMs
      ? Math.max(1, Math.ceil((resendCooldownUntil - nowMs) / 1000))
      : 0;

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

  // Legacy walletTokens retained as null for interface compatibility (HubEconomyContext is SSOT).
  const refreshWallet = useCallback(async () => {
    setWalletTokens(null);
  }, []);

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
    });

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      const nextUser = session?.user ?? null;
      setUser(nextUser);
      setLoading(false);
      if (event === 'PASSWORD_RECOVERY') {
        setMode('recovery');
        setPassword('');
        setConfirmPassword('');
        setFormError('');
        setFormNotice('');
        setPendingConfirmEmail('');
        setNowMs(Date.now());
        setAuthModalOpen(true);
      }
    });

    return () => {
      mounted = false;
      listener?.subscription?.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!authModalOpen || (!isLoginLocked && resendCooldownSec <= 0)) return undefined;
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [authModalOpen, isLoginLocked, resendCooldownSec]);

  useEffect(() => {
    if (!authModalOpen || !showGoogleSection || !supabase) {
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
              setFormError(localizeAuthError(err, isEnRef.current));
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
  }, [authModalOpen, showGoogleSection]);

  const openAuthModal = useCallback(() => {
    setMode((prev) => (prev === 'forgot' || prev === 'recovery' ? 'signin' : prev));
    setFormError('');
    setFormNotice('');
    setConfirmPassword('');
    setPendingConfirmEmail('');
    resetConsents();
    setNowMs(Date.now());
    setAuthModalOpen(true);
  }, [resetConsents]);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setMode((prev) => (prev === 'forgot' || prev === 'recovery' ? 'signin' : prev));
    setFormError('');
    setFormNotice('');
    setConfirmPassword('');
    setPendingConfirmEmail('');
    resetConsents();
  }, [resetConsents]);

  useEffect(() => {
    if (!authModalOpen && !signOutConfirmOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (signOutConfirmOpen) {
        setSignOutConfirmOpen(false);
      } else if (authModalOpen) {
        closeAuthModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, signOutConfirmOpen, closeAuthModal]);

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
    clearSessionAudioAndPredictCache();
    try {
      localStorage.removeItem('anr_studio_history');
      localStorage.removeItem('anr_last_active_result');
      for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith('kkiri_econ_snap_v1:')) {
          sessionStorage.removeItem(k);
        }
      }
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
      setFormError(localizeAuthError(err, isEn));
      setSubmitting(false);
    }
  };

  const handleResendVerification = async () => {
    if (!supabase || !pendingConfirmEmail || resendCooldownSec > 0 || resendingEmail) return;
    setFormError('');
    setResendingEmail(true);
    try {
      const { error } = await supabase.auth.resend({
        type: 'signup',
        email: pendingConfirmEmail,
        options: {
          emailRedirectTo: window.location.origin,
        },
      });
      if (error) {
        const msgLower = String(error.message || '').toLowerCase();
        if (error.status === 429 || msgLower.includes('rate')) {
          setFormError(
            isEn
              ? 'Too many email requests. Please wait a moment and try again.'
              : '메일 발송 요청이 잠시 많습니다. 잠시 후 다시 시도해 주세요.',
          );
          return;
        }
        throw error;
      }
      setResendCooldownUntil(Date.now() + EMAIL_RESEND_COOLDOWN_MS);
      setNowMs(Date.now());
      setFormNotice(
        isEn
          ? 'Verification email resent. Please check your inbox (including spam).'
          : '인증 메일을 다시 발송했습니다. 메일함(스팸함 포함)을 확인해 주세요.',
      );
    } catch (err) {
      setFormError(localizeAuthError(err, isEn));
    } finally {
      setResendingEmail(false);
    }
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setFormError(isEn ? 'Supabase is not configured.' : 'Supabase 연결 설정이 없습니다.');
      return;
    }

    if (mode === 'recovery') {
      const pwCheck = validateNewPassword(password, confirmPassword, {
        email: user?.email || '',
        isEn,
      });
      if (!pwCheck.valid) {
        setFormError(pwCheck.error);
        return;
      }
      setFormError('');
      setFormNotice('');
      setSubmitting(true);
      try {
        const { error } = await supabase.auth.updateUser({
          password,
          data: {
            password_updated_at: new Date().toISOString(),
          },
        });
        if (error) throw error;
        if (window.location.hash) {
          window.history.replaceState(null, '', window.location.pathname + window.location.search);
        }
        setPassword('');
        setConfirmPassword('');
        setPendingConfirmEmail('');
        setMode('signin');
        setAuthModalOpen(false);
        toast.success(
          isEn
            ? 'Password updated successfully.'
            : '비밀번호가 새 비밀번호로 변경되었습니다.',
        );
      } catch (err) {
        setFormError(localizeAuthError(err, isEn));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const cleanEmail = email.trim();
    const cleanEmailLower = cleanEmail.toLowerCase();

    if (mode === 'forgot') {
      if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
        setFormError(
          isEn ? 'Please enter a valid email address.' : '올바른 이메일 주소를 입력해 주세요.',
        );
        return;
      }
      if (resendCooldownSec > 0) {
        setNowMs(Date.now());
        setFormError(
          isEn
            ? `Please wait ${resendCooldownSec}s before requesting another email.`
            : `${resendCooldownSec}초 후에 다시 요청할 수 있습니다.`,
        );
        return;
      }
      setFormError('');
      setFormNotice('');
      setSubmitting(true);
      try {
        const { error } = await supabase.auth.resetPasswordForEmail(cleanEmailLower, {
          redirectTo: window.location.origin,
        });
        if (error) {
          const msgLower = String(error.message || '').toLowerCase();
          if (
            error.status === 429 ||
            msgLower.includes('rate') ||
            msgLower.includes('over_email_send_rate_limit')
          ) {
            setFormError(
              isEn
                ? 'Too many email requests. Please wait a moment and try again.'
                : '메일 발송 요청이 잠시 많습니다. 잠시 후 다시 시도해 주세요.',
            );
            return;
          }
          if (
            (error.status && error.status >= 500) ||
            msgLower.includes('error sending') ||
            msgLower.includes('535') ||
            msgLower.includes('smtp')
          ) {
            setFormError(localizeAuthError(error, isEn));
            return;
          }
          // Non-rate-limit, non-5xx errors stay neutral to prevent account enumeration
        }
        setResendCooldownUntil(Date.now() + EMAIL_RESEND_COOLDOWN_MS);
        setNowMs(Date.now());
        setFormNotice(
          isEn
            ? 'If an account exists for that email, a password reset link has been sent. Please check your inbox (including spam).'
            : '입력하신 이메일로 등록된 계정이 있다면 비밀번호 재설정 링크를 발송했습니다. 메일함(스팸함 포함)을 확인해 주세요.',
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (!cleanEmail || !password) {
      setFormError(
        isEn ? 'Please enter both email and password.' : '이메일과 비밀번호를 입력해 주세요.',
      );
      return;
    }

    if (mode === 'signup') {
      const pwCheck = validateNewPassword(password, confirmPassword, {
        email: cleanEmailLower,
        isEn,
      });
      if (!pwCheck.valid) {
        setFormError(pwCheck.error);
        return;
      }
      if (!allConsentsChecked) {
        setFormError(
          isEn
            ? 'Please agree to all required terms (age 14+, Terms, Privacy & overseas transfer) to create an account.'
            : '회원가입을 위해 필수 항목(만 14세 이상, 이용약관, 개인정보 수집·이용 및 국외 이전)에 모두 동의해 주세요.',
        );
        return;
      }
    } else if (password.length < 6) {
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
            emailRedirectTo: window.location.origin,
            data: {
              full_name: displayName.trim() || 'KKIRI',
              display_name: displayName.trim() || 'KKIRI',
              terms_version: '2027-01-02-v1',
              privacy_version: '2027-01-02-v1',
              age_14_verified: true,
              overseas_transfer_agreed: true,
              consented_at: new Date().toISOString(),
            },
          },
        });
        if (error) throw error;

        if (data?.user && data?.session) {
          setPendingConfirmEmail('');
          setConfirmPassword('');
          toast.success(
            isEn
              ? 'Account created & signed in!'
              : 'KKIRI 통합 계정에 가입 및 로그인되었습니다.',
          );
          setAuthModalOpen(false);
        } else if (data?.user) {
          setPendingConfirmEmail(cleanEmailLower);
          setResendCooldownUntil(Date.now() + EMAIL_RESEND_COOLDOWN_MS);
          setNowMs(Date.now());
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
          setPendingConfirmEmail('');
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
          const detailText = String(data?.detail || '');
          if (
            res.status === 403 &&
            (data?.code === 'EMAIL_NOT_CONFIRMED' ||
              detailText.includes('인증') ||
              detailText.toLowerCase().includes('confirm'))
          ) {
            setPendingConfirmEmail(cleanEmailLower);
          }
          setFormError(
            detailText ||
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
        if (msgLower.includes('email not confirmed')) {
          setPendingConfirmEmail(cleanEmailLower);
          setFormError(
            isEn
              ? 'Email is not confirmed yet. Please check your inbox before signing in.'
              : '이메일 인증이 아직 완료되지 않았습니다. 메일함에서 인증을 먼저 완료해 주세요.',
          );
          return;
        }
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
        setPendingConfirmEmail('');
        toast.success(
          isEn ? 'Signed in to KKIRI Unified Account.' : 'KKIRI 통합 계정에 로그인했습니다.',
        );
        setAuthModalOpen(false);
      }
    } catch (err) {
      setFormError(localizeAuthError(err, isEn));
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
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 backdrop-blur-xs"
          onClick={closeAuthModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={isEn ? 'KKIRI Account' : 'KKIRI 통합 계정'}
            className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#111114] p-6 shadow-2xl"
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
                  <h2 className="text-[15px] font-semibold text-zinc-100">
                    {isEn ? 'KKIRI Account' : 'KKIRI 통합 계정'}
                  </h2>
                  <p className="text-[11.5px] text-zinc-400">
                    {mode === 'forgot'
                      ? isEn
                        ? 'Reset password'
                        : '비밀번호 재설정'
                      : mode === 'recovery'
                        ? isEn
                          ? 'Set a new password'
                          : '새 비밀번호 설정'
                        : isEn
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

            {showGoogleSection && (
              <>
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
              </>
            )}

            <form
              onSubmit={(e) => void handleEmailSubmit(e)}
              className={showGoogleSection ? 'space-y-3' : 'mt-4 space-y-3'}
            >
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

              {mode !== 'recovery' && (
                <div>
                  <label className="mb-1 block text-[11.5px] text-zinc-400">
                    {isEn ? 'Email' : '이메일'}
                  </label>
                  <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2">
                    <Mail className="h-4 w-4 text-zinc-500" />
                    <input
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        if (pendingConfirmEmail) setPendingConfirmEmail('');
                      }}
                      placeholder="name@example.com"
                      className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                  </div>
                  {mode === 'forgot' && (
                    <p className="mt-1.5 text-[11px] leading-relaxed text-zinc-500">
                      {isEn
                        ? 'If you signed up with Google, please use Google sign-in instead.'
                        : 'Google로 가입한 계정은 Google 로그인을 이용해 주세요.'}
                    </p>
                  )}
                </div>
              )}

              {mode !== 'forgot' && (
                <div>
                  <div className="mb-1 flex items-center justify-between gap-2">
                    <label className="block text-[11.5px] text-zinc-400">
                      {mode === 'recovery'
                        ? isEn
                          ? 'New Password (8+ chars · letters & numbers)'
                          : '새 비밀번호 (8자 이상 · 영문+숫자)'
                        : mode === 'signup'
                          ? isEn
                            ? 'Password (8+ chars · letters & numbers)'
                            : '비밀번호 (8자 이상 · 영문+숫자)'
                          : isEn
                            ? 'Password'
                            : '비밀번호'}
                    </label>
                    {mode === 'signin' && (
                      <button
                        type="button"
                        onClick={() => {
                          setMode('forgot');
                          setPassword('');
                          setConfirmPassword('');
                          setFormError('');
                          setFormNotice('');
                          setPendingConfirmEmail('');
                        }}
                        className="text-[11px] text-zinc-400 transition hover:text-[#1ed760] hover:underline"
                      >
                        {isEn ? 'Forgot password?' : '비밀번호를 잊으셨나요?'}
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2">
                    <Lock className="h-4 w-4 text-zinc-500" />
                    <input
                      type="password"
                      autoComplete={isNewPasswordMode ? 'new-password' : 'current-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={
                        isNewPasswordMode
                          ? isEn
                            ? '8+ chars with letters & numbers'
                            : '8자 이상 영문+숫자 조합'
                          : isEn
                            ? 'Enter your password'
                            : '비밀번호 입력'
                      }
                      className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                  </div>
                  {pwStrength && password.length > 0 && (
                    <div className="mt-2 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        {[1, 2, 3].map((step) => {
                          const active = pwStrength.score >= step;
                          const colorClass =
                            pwStrength.score === 1
                              ? 'bg-red-500'
                              : pwStrength.score === 2
                                ? 'bg-amber-400'
                                : 'bg-[#1ed760]';
                          return (
                            <span
                              key={step}
                              className={`h-1 flex-1 rounded-full transition-colors ${active ? colorClass : 'bg-white/[0.1]'}`}
                            />
                          );
                        })}
                        <span
                          className={`ml-1 text-[10.5px] font-medium ${
                            pwStrength.score === 1
                              ? 'text-red-400'
                              : pwStrength.score === 2
                                ? 'text-amber-300'
                                : 'text-[#1ed760]'
                          }`}
                        >
                          {isEn ? pwStrength.labelEn : pwStrength.labelKo}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5 text-[10.5px]">
                        <span
                          className={`rounded-full border px-2 py-0.5 ${
                            pwStrength.checks.lengthOk
                              ? 'border-[#1ed760]/40 bg-[#1ed760]/10 text-[#86efac]'
                              : 'border-white/[0.08] bg-white/[0.03] text-zinc-500'
                          }`}
                        >
                          {pwStrength.checks.lengthOk ? '✓ ' : ''}
                          {isEn ? '8+ chars' : '8자 이상'}
                        </span>
                        <span
                          className={`rounded-full border px-2 py-0.5 ${
                            pwStrength.checks.letterOk && pwStrength.checks.numberOk
                              ? 'border-[#1ed760]/40 bg-[#1ed760]/10 text-[#86efac]'
                              : 'border-white/[0.08] bg-white/[0.03] text-zinc-500'
                          }`}
                        >
                          {pwStrength.checks.letterOk && pwStrength.checks.numberOk ? '✓ ' : ''}
                          {isEn ? 'Letters + numbers' : '영문+숫자'}
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {isNewPasswordMode && (
                <div>
                  <label className="mb-1 block text-[11.5px] text-zinc-400">
                    {isEn ? 'Confirm Password' : '비밀번호 확인'}
                  </label>
                  <div className="flex items-center gap-2 rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2">
                    <Lock className="h-4 w-4 text-zinc-500" />
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder={isEn ? 'Re-enter your password' : '비밀번호 다시 입력'}
                      className="w-full bg-transparent text-[13px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none"
                    />
                  </div>
                  {confirmPassword.length > 0 && confirmPassword !== password && (
                    <p className="mt-1 text-[11px] text-red-400">
                      {isEn ? 'Passwords do not match.' : '비밀번호가 일치하지 않습니다.'}
                    </p>
                  )}
                </div>
              )}

              {mode === 'signup' && (
                <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#18181b]/90 px-3.5 py-3 text-[11.5px] text-zinc-300">
                  <label className="flex cursor-pointer items-center gap-2 border-b border-white/[0.07] pb-2 font-semibold text-zinc-100">
                    <input
                      type="checkbox"
                      checked={allConsentsChecked}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setAgreeAge14(checked);
                        setAgreeTerms(checked);
                        setAgreePrivacyOverseas(checked);
                        if (checked) setFormError('');
                      }}
                      className="h-3.5 w-3.5 accent-[#1ed760]"
                    />
                    <span>{isEn ? 'Agree to all required terms' : '전체 동의'}</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                    <input
                      type="checkbox"
                      checked={agreeAge14}
                      onChange={(e) => {
                        setAgreeAge14(e.target.checked);
                        if (e.target.checked && agreeTerms && agreePrivacyOverseas) setFormError('');
                      }}
                      className="h-3.5 w-3.5 shrink-0 accent-[#1ed760]"
                    />
                    <span>{isEn ? '[Required] I am 14 years of age or older' : '[필수] 만 14세 이상입니다'}</span>
                  </label>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                      <input
                        type="checkbox"
                        checked={agreeTerms}
                        onChange={(e) => {
                          setAgreeTerms(e.target.checked);
                          if (agreeAge14 && e.target.checked && agreePrivacyOverseas) setFormError('');
                        }}
                        className="h-3.5 w-3.5 shrink-0 accent-[#1ed760]"
                      />
                      <span>{isEn ? '[Required] Terms of Service' : '[필수] 이용약관 동의'}</span>
                    </label>
                    <a
                      href="/terms.html"
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-[11px] text-[#1ed760] underline hover:brightness-110"
                    >
                      {isEn ? 'View' : '보기'}
                    </a>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex cursor-pointer items-center gap-2 text-zinc-300">
                      <input
                        type="checkbox"
                        checked={agreePrivacyOverseas}
                        onChange={(e) => {
                          setAgreePrivacyOverseas(e.target.checked);
                          if (agreeAge14 && agreeTerms && e.target.checked) setFormError('');
                        }}
                        className="h-3.5 w-3.5 shrink-0 accent-[#1ed760]"
                      />
                      <span>
                        {isEn
                          ? '[Required] Privacy & Overseas Transfer'
                          : '[필수] 개인정보 수집·이용 및 국외 이전 동의'}
                      </span>
                    </label>
                    <a
                      href="/privacy.html"
                      target="_blank"
                      rel="noreferrer"
                      className="shrink-0 text-[11px] text-[#1ed760] underline hover:brightness-110"
                    >
                      {isEn ? 'View' : '보기'}
                    </a>
                  </div>
                </div>
              )}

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

              {pendingConfirmEmail && showGoogleSection && (
                <button
                  type="button"
                  onClick={() => void handleResendVerification()}
                  disabled={resendingEmail || resendCooldownSec > 0}
                  className="w-full rounded-lg border border-white/[0.14] bg-[#18181b] px-4 py-2 text-[12px] font-medium text-zinc-200 transition hover:bg-white/[0.06] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  {resendingEmail
                    ? isEn
                      ? 'Sending...'
                      : '발송 중...'
                    : resendCooldownSec > 0
                      ? isEn
                        ? `Resend verification email (${resendCooldownSec}s)`
                        : `인증 메일 다시 보내기 (${resendCooldownSec}초)`
                      : isEn
                        ? 'Resend verification email'
                        : '인증 메일 다시 보내기'}
                </button>
              )}

              <button
                type="submit"
                disabled={submitting || isLoginLocked || (mode === 'forgot' && resendCooldownSec > 0)}
                className="w-full rounded-lg bg-[#1ed760] px-4 py-2.5 text-[13px] font-semibold text-[#09090b] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-55"
              >
                {submitting
                  ? isEn
                    ? 'Processing...'
                    : '처리 중...'
                  : mode === 'forgot'
                    ? resendCooldownSec > 0
                      ? isEn
                        ? `Resend available in ${resendCooldownSec}s`
                        : `${resendCooldownSec}초 후 다시 요청 가능`
                      : isEn
                        ? 'Send Reset Link'
                        : '재설정 링크 보내기'
                    : mode === 'recovery'
                      ? isEn
                        ? 'Save New Password'
                        : '새 비밀번호 저장'
                      : isLoginLocked
                        ? isEn
                          ? `Locked (${formatCountdownText(activeLockRemainingSec, true)})`
                          : `로그인 제한 (${formatCountdownText(activeLockRemainingSec, false)} 후 가능)`
                        : mode === 'signin'
                          ? isEn
                            ? 'Sign In with Email'
                            : '이메일로 로그인'
                          : isEn
                            ? 'Create Account'
                            : '이메일로 새 계정 만들기'}
              </button>

              {mode === 'signin' && (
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
              )}
            </form>

            <div className="mt-4 flex items-center justify-between text-[12px] text-zinc-400">
              {mode === 'forgot' || mode === 'recovery' ? (
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setPassword('');
                    setConfirmPassword('');
                    setFormError('');
                    setFormNotice('');
                    setPendingConfirmEmail('');
                    resetConsents();
                  }}
                  className="font-medium text-[#1ed760] hover:underline"
                >
                  {isEn ? '← Back to Sign In' : '← 로그인으로 돌아가기'}
                </button>
              ) : (
                <>
                  <span>
                    {mode === 'signin'
                      ? isEn ? "Don't have a KKIRI account?" : '아직 KKIRI 계정이 없나요?'
                      : isEn ? 'Already have an account?' : '이미 계정이 있나요?'}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setMode((m) => (m === 'signin' ? 'signup' : 'signin'));
                      setConfirmPassword('');
                      setFormError('');
                      setFormNotice('');
                      setPendingConfirmEmail('');
                      resetConsents();
                    }}
                    className="font-medium text-[#1ed760] hover:underline"
                  >
                    {mode === 'signin'
                      ? isEn ? 'Sign Up' : '회원가입'
                      : isEn ? 'Back to Sign In' : '로그인으로 돌아가기'}
                  </button>
                </>
              )}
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
            role="dialog"
            aria-modal="true"
            aria-label={isEn ? 'Confirm Sign Out' : '로그아웃 확인'}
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
