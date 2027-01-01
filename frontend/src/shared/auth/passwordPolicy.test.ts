import { describe, expect, it } from 'vitest';
import {
  EMAIL_RESEND_COOLDOWN_MS,
  evaluatePasswordStrength,
  localizeAuthError,
  validateNewPassword,
} from './passwordPolicy';

describe('passwordPolicy', () => {
  it('exposes a 60s email resend cooldown', () => {
    expect(EMAIL_RESEND_COOLDOWN_MS).toBe(60_000);
  });

  it('rejects passwords shorter than 8 characters', () => {
    const ko = validateNewPassword('Abc1234', 'Abc1234');
    expect(ko.valid).toBe(false);
    expect(ko.error).toContain('8자');

    const en = validateNewPassword('Abc1234', 'Abc1234', { isEn: true });
    expect(en.valid).toBe(false);
    expect(en.error).toContain('8 characters');
  });

  it('rejects passwords over 128 characters', () => {
    const tooLong = `A1${'x'.repeat(127)}`;
    const res = validateNewPassword(tooLong, tooLong);
    expect(res.valid).toBe(false);
    expect(res.error).toContain('128자');
  });

  it('rejects letters-only and numbers-only passwords', () => {
    expect(validateNewPassword('abcdefgh', 'abcdefgh').valid).toBe(false);
    expect(validateNewPassword('12345678', '12345678').valid).toBe(false);
    expect(validateNewPassword('OnlyLettersHere', 'OnlyLettersHere').error).toContain('영문과 숫자');
  });

  it('rejects common weak passwords (case-insensitive)', () => {
    for (const weak of ['password123', 'Password123', '1q2w3e4r', 'kkiri1234', 'qwer1234']) {
      const res = validateNewPassword(weak, weak);
      expect(res.valid).toBe(false);
      expect(res.error).toContain('흔하거나');
    }
  });

  it('rejects password equal to email local part (when local part >= 4 chars)', () => {
    const res = validateNewPassword('producer99', 'producer99', {
      email: 'Producer99@example.com',
    });
    expect(res.valid).toBe(false);
    expect(res.error).toContain('이메일 아이디');

    // Short local part (< 4 chars) is not blocked by this rule
    const valid = validateNewPassword('StudioMix9', 'StudioMix9', { email: 'ab1@example.com' });
    expect(valid.valid).toBe(true);
  });

  it('rejects mismatching confirm password', () => {
    const res = validateNewPassword('StudioMix9', 'StudioMix8');
    expect(res.valid).toBe(false);
    expect(res.error).toContain('일치하지 않습니다');
  });

  it('accepts strong valid passwords with matching confirmation', () => {
    expect(validateNewPassword('StudioMix9', 'StudioMix9')).toEqual({ valid: true, error: '' });
    expect(validateNewPassword('MyTrack#2027', 'MyTrack#2027')).toEqual({ valid: true, error: '' });
  });

  it('evaluates password strength scores 0, 1, 2, 3 accurately', () => {
    expect(evaluatePasswordStrength('').score).toBe(0);
    expect(evaluatePasswordStrength('abc123').score).toBe(1);
    expect(evaluatePasswordStrength('password123').score).toBe(1);
    expect(evaluatePasswordStrength('onlyletters').score).toBe(1);

    const fair = evaluatePasswordStrength('StudioMix9');
    expect(fair.score).toBe(2);
    expect(fair.labelKo).toBe('보통');
    expect(fair.checks).toEqual({
      lengthOk: true,
      letterOk: true,
      numberOk: true,
      specialOk: false,
    });

    const strongBySpecial = evaluatePasswordStrength('MyTrack#9');
    expect(strongBySpecial.score).toBe(3);
    expect(strongBySpecial.labelKo).toBe('안전');

    const strongByLength = evaluatePasswordStrength('StudioMix2027');
    expect(strongByLength.score).toBe(3);
    expect(strongByLength.labelEn).toBe('Strong');
  });

  describe('localizeAuthError', () => {
    it('localizes common Supabase Auth error messages into Korean', () => {
      expect(localizeAuthError(new Error('User already registered'))).toBe(
        '이미 가입된 이메일입니다. 로그인하거나 비밀번호 찾기를 이용해 주세요.',
      );
      expect(localizeAuthError(new Error('New password should be different from the old password.'))).toBe(
        '기존 비밀번호와 다른 새 비밀번호를 입력해 주세요.',
      );
      expect(
        localizeAuthError(
          new Error('For security purposes, you can only request this after 55 seconds.'),
        ),
      ).toBe('요청이 너무 빠릅니다. 잠시 후 다시 시도해 주세요.');
      expect(localizeAuthError(new Error('Error sending recovery email'))).toBe(
        '메일 발송 서버 응답 오류로 메일을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.',
      );
    });

    it('passes through already-Korean error messages', () => {
      expect(localizeAuthError(new Error('커스텀 한국어 안내입니다.'))).toBe(
        '커스텀 한국어 안내입니다.',
      );
    });

    it('returns English messages when isEn is true and sanitizes 5xx/SMTP errors', () => {
      expect(localizeAuthError(new Error('User already registered'), true)).toBe(
        'User already registered',
      );
      expect(localizeAuthError({ message: 'Error sending recovery email', status: 500 }, true)).toBe(
        'Failed to send email due to a mail server error. Please try again shortly.',
      );
    });
  });
});
