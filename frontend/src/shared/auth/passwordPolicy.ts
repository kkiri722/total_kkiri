export const MIN_NEW_PASSWORD_LENGTH = 8;
export const MAX_NEW_PASSWORD_LENGTH = 128;
export const EMAIL_RESEND_COOLDOWN_MS = 60_000;

export const COMMON_WEAK_PASSWORDS: ReadonlySet<string> = new Set([
  'password',
  'password1',
  'password12',
  'password123',
  'password1234',
  'passw0rd',
  'p@ssw0rd',
  'p@ssword1',
  '12345678',
  '123456789',
  '1234567890',
  '00000000',
  '11111111',
  '22222222',
  'qwerty12',
  'qwerty123',
  'qwerty1234',
  'qwertyui',
  'qwer1234',
  'qwer12345',
  'asdf1234',
  'asdf12345',
  'zxcv1234',
  'abc12345',
  'abcd1234',
  'a1234567',
  'a12345678',
  '1q2w3e4r',
  '1qaz2wsx',
  'iloveyou1',
  'admin123',
  'admin1234',
  'welcome1',
  'letmein1',
  'monkey123',
  'dragon123',
  'baseball1',
  'football1',
  'sunshine1',
  'princess1',
  'test1234',
  'test12345',
  'kkiri123',
  'kkiri1234',
  'music123',
  'music1234',
]);

export interface PasswordStrengthChecks {
  lengthOk: boolean;
  letterOk: boolean;
  numberOk: boolean;
  specialOk: boolean;
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3;
  labelKo: string;
  labelEn: string;
  checks: PasswordStrengthChecks;
}

export interface ValidateNewPasswordOptions {
  email?: string;
  isEn?: boolean;
}

export interface ValidateNewPasswordResult {
  valid: boolean;
  error: string;
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const value = String(password || '');
  const checks: PasswordStrengthChecks = {
    lengthOk: value.length >= MIN_NEW_PASSWORD_LENGTH,
    letterOk: /[A-Za-z]/.test(value),
    numberOk: /\d/.test(value),
    specialOk: /[^A-Za-z0-9]/.test(value),
  };

  if (!value) {
    return { score: 0, labelKo: '', labelEn: '', checks };
  }

  const isCommon = COMMON_WEAK_PASSWORDS.has(value.trim().toLowerCase());
  const meetsBase = checks.lengthOk && checks.letterOk && checks.numberOk && !isCommon;

  if (!meetsBase) {
    return { score: 1, labelKo: '약함', labelEn: 'Weak', checks };
  }

  if (value.length >= 12 || checks.specialOk) {
    return { score: 3, labelKo: '안전', labelEn: 'Strong', checks };
  }

  return { score: 2, labelKo: '보통', labelEn: 'Fair', checks };
}

/**
 * Validate a NEW password (signup / password reset / password change only).
 * Never apply this to sign-in so legacy 6-7 character accounts continue working.
 */
export function validateNewPassword(
  password: string,
  confirmPassword: string,
  opts?: ValidateNewPasswordOptions,
): ValidateNewPasswordResult {
  const isEn = Boolean(opts?.isEn);
  const value = String(password || '');
  const confirm = String(confirmPassword || '');

  if (value.length < MIN_NEW_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: isEn
        ? 'Password must be at least 8 characters.'
        : '비밀번호는 최소 8자 이상이어야 합니다.',
    };
  }

  if (value.length > MAX_NEW_PASSWORD_LENGTH) {
    return {
      valid: false,
      error: isEn
        ? 'Password must be 128 characters or fewer.'
        : '비밀번호는 128자 이하로 입력해 주세요.',
    };
  }

  if (!/[A-Za-z]/.test(value) || !/\d/.test(value)) {
    return {
      valid: false,
      error: isEn
        ? 'Password must include both letters and numbers.'
        : '비밀번호는 영문과 숫자를 모두 포함해야 합니다.',
    };
  }

  if (COMMON_WEAK_PASSWORDS.has(value.trim().toLowerCase())) {
    return {
      valid: false,
      error: isEn
        ? 'This password is too common. Please choose a stronger password.'
        : '너무 흔하거나 유추하기 쉬운 비밀번호입니다. 다른 비밀번호를 사용해 주세요.',
    };
  }

  const emailRaw = String(opts?.email || '').trim();
  if (emailRaw.includes('@')) {
    const localPart = emailRaw.split('@')[0].trim().toLowerCase();
    if (localPart.length >= 4 && value.toLowerCase() === localPart) {
      return {
        valid: false,
        error: isEn
          ? 'Password cannot be the same as your email username.'
          : '이메일 아이디와 동일한 비밀번호는 사용할 수 없습니다.',
      };
    }
  }

  if (value !== confirm) {
    return {
      valid: false,
      error: isEn
        ? 'Passwords do not match.'
        : '비밀번호와 비밀번호 확인이 일치하지 않습니다.',
    };
  }

  return { valid: true, error: '' };
}
