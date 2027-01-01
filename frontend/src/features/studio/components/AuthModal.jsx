import React, { useState, useEffect, useRef } from 'react';
import { supabase } from '../supabaseClient';
import { suppressWorkGuardFor } from '../../../shared/guard/WorkGuardContext';
import {
  EMAIL_RESEND_COOLDOWN_MS,
  evaluatePasswordStrength,
  localizeAuthError,
  validateNewPassword,
} from '../../../shared/auth/passwordPolicy';

const GOOGLE_CLIENT_ID =
  import.meta.env.VITE_GOOGLE_CLIENT_ID ||
  '774281555198-ffno5091d2fbvg82ct3fttsi97g9emqa.apps.googleusercontent.com';

const DEFAULT_API_BASE_URL =
  import.meta.env.VITE_API_URL || 'https://kkiri722-kkiri722-hit-backend.hf.space';

const LOGIN_LOCK_STORAGE_KEY = 'kkiri_login_lock_v1';
const MAX_LOGIN_ATTEMPTS = 5;
const LOCKOUT_MS = 10 * 60 * 1000;

function readLocalLockMap() {
  try {
    const raw = localStorage.getItem(LOGIN_LOCK_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalLockMap(map) {
  try {
    localStorage.setItem(LOGIN_LOCK_STORAGE_KEY, JSON.stringify(map));
  } catch {
    /* ignore storage quota errors */
  }
}

function getLocalLockState(emailNorm) {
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

function setLocalLockState(emailNorm, count, lockedUntil = 0) {
  if (!emailNorm) return;
  const map = readLocalLockMap();
  if (count <= 0 && !lockedUntil) {
    delete map[emailNorm];
  } else {
    map[emailNorm] = { count, lockedUntil };
  }
  writeLocalLockMap(map);
}

function formatCountdownText(sec, isEn) {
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

export default function AuthModal({
  isOpen,
  onClose,
  onAuthSuccess,
  apiBaseUrl = '',
  lang = 'ko',
  initialMode = 'login',
}) {
  const isEn = lang === 'en';
  const effectiveApiBase = apiBaseUrl || DEFAULT_API_BASE_URL;
  const [mode, setMode] = useState(initialMode || 'login'); // 'login' | 'signup' | 'forgot' | 'recovery'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [noticeMsg, setNoticeMsg] = useState('');
  const [pendingConfirmEmail, setPendingConfirmEmail] = useState('');
  const [resendCooldownUntil, setResendCooldownUntil] = useState(0);
  const [resendingEmail, setResendingEmail] = useState(false);
  const [gsiReady, setGsiReady] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const googleBtnRef = useRef(null);

  const showGoogleSection = mode === 'login' || mode === 'signup';
  const isNewPasswordMode = mode === 'signup' || mode === 'recovery';
  const pwStrength = isNewPasswordMode ? evaluatePasswordStrength(password) : null;
  const resendCooldownSec =
    resendCooldownUntil > nowMs
      ? Math.max(1, Math.ceil((resendCooldownUntil - nowMs) / 1000))
      : 0;

  const normalizedEmail = email.trim().toLowerCase();
  const lockInfo = mode === 'login' ? getLocalLockState(normalizedEmail) : { count: 0, lockedUntil: 0, remainingSec: 0 };
  const activeLockRemainingSec =
    lockInfo.lockedUntil > nowMs
      ? Math.max(1, Math.ceil((lockInfo.lockedUntil - nowMs) / 1000))
      : 0;
  const isLoginLocked = mode === 'login' && activeLockRemainingSec > 0;

  useEffect(() => {
    if (!isOpen) return;
    setMode(initialMode || 'login');
    setErrorMsg('');
    setNoticeMsg('');
    setPassword('');
    setConfirmPassword('');
    setPendingConfirmEmail('');
    setNowMs(Date.now());
  }, [isOpen, initialMode]);

  useEffect(() => {
    if (!isOpen || (!isLoginLocked && resendCooldownSec <= 0)) return undefined;
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [isOpen, isLoginLocked, resendCooldownSec]);

  useEffect(() => {
    if (!isOpen || !showGoogleSection || !supabase) {
      setGsiReady(false);
      return undefined;
    }

    let cancelled = false;

    const initGoogleGsi = async () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;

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

        if (cancelled) return;

        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          nonce: hashedNonce,
          callback: async (response) => {
            if (!response?.credential) return;
            setErrorMsg('');
            setLoading(true);
            try {
              const { data, error } = await supabase.auth.signInWithIdToken({
                provider: 'google',
                token: response.credential,
                nonce: rawNonce,
              });
              if (error) throw error;
              if (data?.user) {
                if (onAuthSuccess) onAuthSuccess(data.user);
                onClose();
              }
            } catch (err) {
              setErrorMsg(localizeAuthError(err, isEn));
            } finally {
              setLoading(false);
            }
          },
        });

        googleBtnRef.current.innerHTML = '';
        window.google.accounts.id.renderButton(googleBtnRef.current, {
          type: 'standard',
          theme: 'outline',
          size: 'large',
          text: 'continue_with',
          shape: 'pill',
          width: 320,
          logo_alignment: 'left',
        });
        setGsiReady(true);
      } catch {
        setGsiReady(false);
      }
    };

    const timer = setTimeout(initGoogleGsi, 120);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, showGoogleSection, onAuthSuccess, onClose]);

  if (!isOpen) return null;

  const handleGoogleLogin = async () => {
    if (!supabase) {
      setErrorMsg('Supabase 환경변수가 설정되지 않았습니다.');
      return;
    }
    setErrorMsg('');
    setLoading(true);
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
      setErrorMsg(localizeAuthError(err, isEn));
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    if (!supabase || !pendingConfirmEmail || resendCooldownSec > 0 || resendingEmail) return;
    setErrorMsg('');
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
          setErrorMsg(
            isEn
              ? 'Too many email requests. Please wait a moment and try again.'
              : '메일 발송 요청이 잠시 많습니다. 잠시 후 다시 시도해 주세요.'
          );
          return;
        }
        throw error;
      }
      setResendCooldownUntil(Date.now() + EMAIL_RESEND_COOLDOWN_MS);
      setNowMs(Date.now());
      setNoticeMsg(
        isEn
          ? 'Verification email resent. Please check your inbox (including spam).'
          : '인증 메일을 다시 발송했습니다. 메일함(스팸함 포함)을 확인해 주세요.'
      );
    } catch (err) {
      setErrorMsg(localizeAuthError(err, isEn));
    } finally {
      setResendingEmail(false);
    }
  };

  const handleEmailAuth = async (e) => {
    e.preventDefault();
    if (!supabase) {
      setErrorMsg('Supabase 환경변수가 설정되지 않았습니다.');
      return;
    }

    if (mode === 'recovery') {
      const pwCheck = validateNewPassword(password, confirmPassword, {
        email: email.trim().toLowerCase(),
        isEn,
      });
      if (!pwCheck.valid) {
        setErrorMsg(pwCheck.error);
        return;
      }
      setErrorMsg('');
      setNoticeMsg('');
      setLoading(true);
      try {
        const { data, error } = await supabase.auth.updateUser({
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
        if (data?.user && onAuthSuccess) onAuthSuccess(data.user);
        setMode('login');
        onClose();
      } catch (err) {
        setErrorMsg(localizeAuthError(err, isEn));
      } finally {
        setLoading(false);
      }
      return;
    }

    const cleanEmail = email.trim();
    const cleanEmailLower = cleanEmail.toLowerCase();

    if (mode === 'forgot') {
      if (!cleanEmail || !cleanEmail.includes('@') || !cleanEmail.includes('.')) {
        setErrorMsg(isEn ? 'Please enter a valid email address.' : '올바른 이메일 주소를 입력해 주세요.');
        return;
      }
      if (resendCooldownSec > 0) {
        setNowMs(Date.now());
        setErrorMsg(
          isEn
            ? `Please wait ${resendCooldownSec}s before requesting another email.`
            : `${resendCooldownSec}초 후에 다시 요청할 수 있습니다.`
        );
        return;
      }
      setErrorMsg('');
      setNoticeMsg('');
      setLoading(true);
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
            setErrorMsg(
              isEn
                ? 'Too many email requests. Please wait a moment and try again.'
                : '메일 발송 요청이 잠시 많습니다. 잠시 후 다시 시도해 주세요.'
            );
            return;
          }
          if (
            (error.status && error.status >= 500) ||
            msgLower.includes('error sending') ||
            msgLower.includes('535') ||
            msgLower.includes('smtp')
          ) {
            setErrorMsg(localizeAuthError(error, isEn));
            return;
          }
          // Non-rate-limit, non-5xx errors stay neutral to prevent account enumeration
        }
        setResendCooldownUntil(Date.now() + EMAIL_RESEND_COOLDOWN_MS);
        setNowMs(Date.now());
        setNoticeMsg(
          isEn
            ? 'If an account exists for that email, a password reset link has been sent. Please check your inbox (including spam).'
            : '입력하신 이메일로 등록된 계정이 있다면 비밀번호 재설정 링크를 발송했습니다. 메일함(스팸함 포함)을 확인해 주세요.'
        );
      } finally {
        setLoading(false);
      }
      return;
    }

    if (!cleanEmail || !password) {
      setErrorMsg(isEn ? 'Please enter both email and password.' : '이메일과 비밀번호를 모두 입력해 주세요.');
      return;
    }

    if (mode === 'signup') {
      const pwCheck = validateNewPassword(password, confirmPassword, {
        email: cleanEmailLower,
        isEn,
      });
      if (!pwCheck.valid) {
        setErrorMsg(pwCheck.error);
        return;
      }
    } else if (password.length < 6) {
      setErrorMsg(isEn ? 'Password must be at least 6 characters.' : '비밀번호는 최소 6자 이상이어야 합니다.');
      return;
    }

    if (mode === 'login') {
      const preLock = getLocalLockState(cleanEmailLower);
      if (preLock.remainingSec > 0) {
        setNowMs(Date.now());
        setErrorMsg(
          isEn
            ? `Login temporarily locked after ${MAX_LOGIN_ATTEMPTS} consecutive failures. Try again in ${formatCountdownText(preLock.remainingSec, true)}.`
            : `로그인 ${MAX_LOGIN_ATTEMPTS}회 연속 실패로 10분간 로그인이 제한되었습니다. (${formatCountdownText(preLock.remainingSec, false)} 후 다시 시도)`
        );
        return;
      }
    }

    setErrorMsg('');
    setNoticeMsg('');
    setLoading(true);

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
            },
          },
        });
        if (error) throw error;

        if (data?.user && data?.session) {
          setPendingConfirmEmail('');
          setConfirmPassword('');
          if (onAuthSuccess) onAuthSuccess(data.user);
          onClose();
        } else if (data?.user) {
          setPendingConfirmEmail(cleanEmailLower);
          setResendCooldownUntil(Date.now() + EMAIL_RESEND_COOLDOWN_MS);
          setNowMs(Date.now());
          setNoticeMsg(
            isEn
              ? 'Verification email sent. Please confirm from your inbox before signing in.'
              : '가입 확인 메일을 발송했습니다. 메일함에서 인증을 완료한 뒤 로그인해 주세요.'
          );
        }
      } else {
        let handledByProxy = false;
        try {
          const res = await fetch(`${effectiveApiBase}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              email: cleanEmailLower,
              password,
              lang: isEn ? 'en' : 'ko',
            }),
          });
          const data = await res.json().catch(() => null);

          if (res.ok && data?.access_token && data?.refresh_token) {
            handledByProxy = true;
            setLocalLockState(cleanEmailLower, 0, 0);
            setPendingConfirmEmail('');
            const { data: sessData, error: sessErr } = await supabase.auth.setSession({
              access_token: data.access_token,
              refresh_token: data.refresh_token,
            });
            if (sessErr) throw sessErr;
            const loggedUser = sessData?.user || data.user;
            if (loggedUser) {
              if (onAuthSuccess) onAuthSuccess(loggedUser);
              onClose();
            }
            return;
          }

          if (res.status === 429) {
            handledByProxy = true;
            const retrySec = Math.max(1, Number(data?.retry_after_sec || 600));
            const lockedUntil = Date.now() + retrySec * 1000;
            setLocalLockState(cleanEmailLower, MAX_LOGIN_ATTEMPTS, lockedUntil);
            setNowMs(Date.now());
            setErrorMsg(
              data?.detail ||
                (isEn
                  ? `Too many failed attempts. Locked for ${formatCountdownText(retrySec, true)}.`
                  : `로그인 5회 연속 실패로 10분간 제한됩니다. (${formatCountdownText(retrySec, false)} 후 다시 시도)`)
            );
            return;
          }

          if (res.status === 401) {
            handledByProxy = true;
            const failedCount = Number(data?.failed_count || 1);
            setLocalLockState(cleanEmailLower, failedCount, 0);
            setErrorMsg(
              data?.detail ||
                (isEn ? 'Invalid email or password.' : '이메일 또는 비밀번호가 올바르지 않습니다.')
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
            setErrorMsg(
              detailText ||
                (isEn ? 'Unable to sign in with these details.' : '입력 정보를 확인해 주세요.')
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
            setErrorMsg(
              isEn
                ? 'Please verify your email address from your inbox before signing in.'
                : '이메일 인증이 완료되지 않았습니다. 메일함에서 가입 확인 링크를 먼저 눌러 주세요.'
            );
            return;
          }
          if (msgLower.includes('invalid login credentials') || msgLower.includes('invalid_credentials')) {
            const prev = getLocalLockState(cleanEmailLower);
            const nextCount = Number(prev.count || 0) + 1;
            if (nextCount >= MAX_LOGIN_ATTEMPTS) {
              const until = Date.now() + LOCKOUT_MS;
              setLocalLockState(cleanEmailLower, nextCount, until);
              setNowMs(Date.now());
              setErrorMsg(
                isEn
                  ? 'Login locked for 10 minutes after 5 consecutive failed attempts.'
                  : '로그인 5회 연속 실패로 10분간 로그인이 제한됩니다.'
              );
              return;
            }
            setLocalLockState(cleanEmailLower, nextCount, 0);
            const rem = MAX_LOGIN_ATTEMPTS - nextCount;
            setErrorMsg(
              isEn
                ? `Invalid email or password. (${rem}/${MAX_LOGIN_ATTEMPTS} attempts remaining)`
                : `이메일 또는 비밀번호가 올바르지 않습니다. (남은 시도: ${rem}/${MAX_LOGIN_ATTEMPTS}회)`
            );
            return;
          }
          throw error;
        }

        if (data?.user) {
          setLocalLockState(cleanEmailLower, 0, 0);
          setPendingConfirmEmail('');
          if (onAuthSuccess) onAuthSuccess(data.user);
          onClose();
        }
      }
    } catch (err) {
      setErrorMsg(localizeAuthError(err, isEn));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-modal-backdrop">
      <div className="auth-modal-card">
        <div className="auth-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <div className="kkiri-holo-avatar sm">
              <img src="/icon-192.png" alt="KKIRI" />
            </div>
            <div>
              <div className="auth-modal-title">KKIRI AI Sound Producer 멤버십</div>
              <div className="auth-modal-subtitle">
                {mode === 'forgot'
                  ? isEn
                    ? 'Reset password'
                    : '비밀번호 재설정'
                  : mode === 'recovery'
                    ? isEn
                      ? 'Set a new password'
                      : '새 비밀번호 설정'
                    : isEn
                      ? 'Daily 10 scans · 1 Mastering · 1 Deep Coach free'
                      : '매일 분석 10회 · 마스터링 1회 · Deep Coach 1회 무료'}
              </div>
            </div>
          </div>
          <button type="button" className="auth-close-btn" onClick={onClose}>
            ✕
          </button>
        </div>

        {showGoogleSection && (
          <>
            {/* Google 직접 인증 버튼 (jinythhqgbrklnbabklx.supabase.co 노출 방지) */}
            <div
              ref={googleBtnRef}
              style={{
                display: gsiReady ? 'flex' : 'none',
                justifyContent: 'center',
                marginBottom: '8px',
              }}
            />

            {/* 기본 Google 로그인 버튼 (폴백용) */}
            <button
              type="button"
              className="google-oauth-btn"
              onClick={handleGoogleLogin}
              disabled={loading}
              style={gsiReady ? { fontSize: '12px', padding: '8px 12px', opacity: 0.85 } : undefined}
            >
              <span>
                {gsiReady
                  ? isEn
                    ? 'Popup blocked? Sign in with Google redirect'
                    : '팝업이 차단된 경우: 브라우저 리다이렉트로 Google 로그인'
                  : isEn
                    ? 'Continue with Google'
                    : 'Google 계정으로 1초 만에 계속하기'}
              </span>
            </button>

            <div className="auth-divider">
              <span>{isEn ? 'Or continue with email' : '또는 일반 이메일로 계속하기'}</span>
            </div>

            {/* 로그인 / 회원가입 탭 전환 */}
            <div className="auth-mode-tabs">
              <button
                type="button"
                className={`auth-mode-tab ${mode === 'login' ? 'active' : ''}`}
                onClick={() => {
                  setMode('login');
                  setConfirmPassword('');
                  setErrorMsg('');
                  setNoticeMsg('');
                  setPendingConfirmEmail('');
                }}
              >
                {isEn ? 'Email Sign In' : '이메일 로그인'}
              </button>
              <button
                type="button"
                className={`auth-mode-tab ${mode === 'signup' ? 'active' : ''}`}
                onClick={() => {
                  setMode('signup');
                  setConfirmPassword('');
                  setErrorMsg('');
                  setNoticeMsg('');
                  setPendingConfirmEmail('');
                }}
              >
                {isEn ? 'Email Sign Up' : '이메일 회원가입'}
              </button>
            </div>
          </>
        )}

        <form onSubmit={handleEmailAuth} className="auth-form">
          {mode === 'signup' && (
            <div>
              <label className="auth-input-label">{isEn ? 'Display Name (optional)' : '활동명 (선택)'}</label>
              <input
                type="text"
                className="auth-input"
                placeholder={isEn ? 'Default: KKIRI' : '기본값: KKIRI'}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
          )}

          {mode !== 'recovery' && (
            <div>
              <label className="auth-input-label">{isEn ? 'Email address' : '이메일 주소'}</label>
              <input
                type="email"
                autoComplete="email"
                className="auth-input"
                placeholder="producer@example.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (pendingConfirmEmail) setPendingConfirmEmail('');
                }}
                required
              />
              {mode === 'forgot' && (
                <p style={{ margin: '6px 0 0', fontSize: '11px', color: '#71717a', lineHeight: 1.45 }}>
                  {isEn
                    ? 'If you signed up with Google, please use Google sign-in instead.'
                    : 'Google로 가입한 계정은 Google 로그인을 이용해 주세요.'}
                </p>
              )}
            </div>
          )}

          {mode !== 'forgot' && (
            <div>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '6px' }}>
                <label className="auth-input-label" style={{ margin: 0 }}>
                  {mode === 'recovery'
                    ? isEn
                      ? 'New password (8+ chars · letters & numbers)'
                      : '새 비밀번호 (8자 이상 · 영문+숫자)'
                    : mode === 'signup'
                      ? isEn
                        ? 'Password (8+ chars · letters & numbers)'
                        : '비밀번호 (8자 이상 · 영문+숫자)'
                      : isEn
                        ? 'Password'
                        : '비밀번호'}
                </label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setPassword('');
                      setConfirmPassword('');
                      setErrorMsg('');
                      setNoticeMsg('');
                      setPendingConfirmEmail('');
                    }}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      fontSize: '11px',
                      color: '#a1a1aa',
                      cursor: 'pointer',
                      textDecoration: 'underline',
                    }}
                  >
                    {isEn ? 'Forgot password?' : '비밀번호를 잊으셨나요?'}
                  </button>
                )}
              </div>
              <input
                type="password"
                autoComplete={isNewPasswordMode ? 'new-password' : 'current-password'}
                className="auth-input"
                placeholder={
                  isNewPasswordMode
                    ? isEn
                      ? '8+ chars with letters & numbers'
                      : '8자 이상 영문+숫자 조합'
                    : '••••••••'
                }
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              {pwStrength && password.length > 0 && (
                <div style={{ marginTop: '8px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {[1, 2, 3].map((step) => {
                      const active = pwStrength.score >= step;
                      const barColor =
                        pwStrength.score === 1
                          ? '#ef4444'
                          : pwStrength.score === 2
                            ? '#fbbf24'
                            : '#1ed760';
                      return (
                        <span
                          key={step}
                          style={{
                            flex: 1,
                            height: '4px',
                            borderRadius: '999px',
                            background: active ? barColor : 'rgba(255,255,255,0.1)',
                          }}
                        />
                      );
                    })}
                    <span
                      style={{
                        fontSize: '10.5px',
                        fontWeight: 600,
                        marginLeft: '4px',
                        color:
                          pwStrength.score === 1
                            ? '#f87171'
                            : pwStrength.score === 2
                              ? '#fcd34d'
                              : '#1ed760',
                      }}
                    >
                      {isEn ? pwStrength.labelEn : pwStrength.labelKo}
                    </span>
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', fontSize: '10.5px' }}>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: '999px',
                        border: pwStrength.checks.lengthOk
                          ? '1px solid rgba(30,215,96,0.4)'
                          : '1px solid rgba(255,255,255,0.08)',
                        background: pwStrength.checks.lengthOk
                          ? 'rgba(30,215,96,0.1)'
                          : 'rgba(255,255,255,0.03)',
                        color: pwStrength.checks.lengthOk ? '#86efac' : '#71717a',
                      }}
                    >
                      {pwStrength.checks.lengthOk ? '✓ ' : ''}
                      {isEn ? '8+ chars' : '8자 이상'}
                    </span>
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: '999px',
                        border:
                          pwStrength.checks.letterOk && pwStrength.checks.numberOk
                            ? '1px solid rgba(30,215,96,0.4)'
                            : '1px solid rgba(255,255,255,0.08)',
                        background:
                          pwStrength.checks.letterOk && pwStrength.checks.numberOk
                            ? 'rgba(30,215,96,0.1)'
                            : 'rgba(255,255,255,0.03)',
                        color:
                          pwStrength.checks.letterOk && pwStrength.checks.numberOk
                            ? '#86efac'
                            : '#71717a',
                      }}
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
              <label className="auth-input-label">{isEn ? 'Confirm password' : '비밀번호 확인'}</label>
              <input
                type="password"
                autoComplete="new-password"
                className="auth-input"
                placeholder={isEn ? 'Re-enter your password' : '비밀번호 다시 입력'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
              />
              {confirmPassword.length > 0 && confirmPassword !== password && (
                <p style={{ margin: '4px 0 0', fontSize: '11px', color: '#f87171' }}>
                  {isEn ? 'Passwords do not match.' : '비밀번호가 일치하지 않습니다.'}
                </p>
              )}
            </div>
          )}

          {noticeMsg && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: '10px',
                background: 'rgba(30, 215, 96, 0.12)',
                border: '1px solid rgba(30, 215, 96, 0.42)',
                color: '#86efac',
                fontSize: '12px',
                fontWeight: 700,
                lineHeight: 1.45,
              }}
            >
              {noticeMsg}
            </div>
          )}
          {errorMsg && <div className="auth-error-box">{errorMsg}</div>}

          {pendingConfirmEmail && showGoogleSection && (
            <button
              type="button"
              onClick={handleResendVerification}
              disabled={resendingEmail || resendCooldownSec > 0}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: '10px',
                border: '1px solid rgba(255,255,255,0.14)',
                background: '#18181b',
                color: '#e4e4e7',
                fontSize: '12px',
                fontWeight: 600,
                cursor: resendingEmail || resendCooldownSec > 0 ? 'not-allowed' : 'pointer',
                opacity: resendingEmail || resendCooldownSec > 0 ? 0.55 : 1,
              }}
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
            className="auth-submit-btn"
            disabled={loading || isLoginLocked || (mode === 'forgot' && resendCooldownSec > 0)}
            style={
              isLoginLocked || (mode === 'forgot' && resendCooldownSec > 0)
                ? { opacity: 0.55, cursor: 'not-allowed' }
                : undefined
            }
          >
            {loading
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
                    : mode === 'signup'
                      ? isEn
                        ? 'Create Account'
                        : '가입하고 바로 시작하기'
                      : isEn
                        ? 'Sign In'
                        : '스튜디오 로그인'}
          </button>

          {mode === 'forgot' || mode === 'recovery' ? (
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setPassword('');
                setConfirmPassword('');
                setErrorMsg('');
                setNoticeMsg('');
                setPendingConfirmEmail('');
              }}
              style={{
                background: 'none',
                border: 'none',
                padding: '6px 0 0',
                fontSize: '12px',
                fontWeight: 600,
                color: '#1ed760',
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              {isEn ? '← Back to Sign In' : '← 로그인으로 돌아가기'}
            </button>
          ) : (
            <p style={{ fontSize: '11px', color: '#a1a1aa', textAlign: 'center', lineHeight: 1.5, margin: '6px 0 0' }}>
              {isEn ? 'By continuing, you agree to our ' : '계속 진행하면 '}
              <a href="/terms.html" target="_blank" rel="noreferrer" style={{ color: '#1ed760', textDecoration: 'underline' }}>
                {isEn ? 'Terms of Service' : '이용약관'}
              </a>
              {isEn ? ' and ' : ' 및 '}
              <a href="/privacy.html" target="_blank" rel="noreferrer" style={{ color: '#1ed760', textDecoration: 'underline' }}>
                {isEn ? 'Privacy Policy' : '개인정보처리방침'}
              </a>
              {isEn ? '.' : '에 동의하는 것으로 간주됩니다.'}
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
