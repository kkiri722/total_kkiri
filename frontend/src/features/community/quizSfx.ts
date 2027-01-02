export const QUIZ_SFX_STORAGE_KEY = 'kkiri_quiz_sfx_v1';

export type QuizSfxKind = 'correct' | 'wrong' | 'pass' | 'perfect' | 'hint';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

export function loadQuizSfxEnabled(): boolean {
  try {
    const raw = localStorage.getItem(QUIZ_SFX_STORAGE_KEY);
    if (raw === null) return true;
    return raw !== '0';
  } catch {
    return true;
  }
}

export function saveQuizSfxEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(QUIZ_SFX_STORAGE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage errors (private mode / quota)
  }
}

function playTone(
  ctx: AudioContext,
  freq: number,
  startOffset: number,
  duration: number,
  peakGain: number,
  type: OscillatorType = 'sine',
): void {
  const now = ctx.currentTime + startOffset;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, now);

  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + duration + 0.02);
}

export function playQuizSfx(kind: QuizSfxKind, enabled = true): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    if (kind === 'correct') {
      playTone(ctx, 523.25, 0, 0.14, 0.08, 'triangle'); // C5
      playTone(ctx, 659.25, 0.085, 0.2, 0.09, 'sine'); // E5
      return;
    }

    if (kind === 'wrong') {
      playTone(ctx, 164.81, 0, 0.16, 0.075, 'triangle'); // E3
      playTone(ctx, 130.81, 0.11, 0.22, 0.075, 'sine'); // C3
      return;
    }

    if (kind === 'hint') {
      playTone(ctx, 783.99, 0, 0.085, 0.055, 'sine'); // G5
      playTone(ctx, 1046.5, 0.06, 0.14, 0.06, 'triangle'); // C6
      return;
    }

    if (kind === 'pass') {
      playTone(ctx, 523.25, 0, 0.16, 0.075, 'triangle'); // C5
      playTone(ctx, 659.25, 0.09, 0.18, 0.08, 'triangle'); // E5
      playTone(ctx, 783.99, 0.18, 0.28, 0.09, 'sine'); // G5
      return;
    }

    // perfect
    playTone(ctx, 523.25, 0, 0.16, 0.075, 'triangle'); // C5
    playTone(ctx, 659.25, 0.085, 0.18, 0.08, 'triangle'); // E5
    playTone(ctx, 783.99, 0.17, 0.2, 0.085, 'triangle'); // G5
    playTone(ctx, 1046.5, 0.26, 0.36, 0.095, 'sine'); // C6
  } catch {
    // Safe no-op on restricted audio environments
  }
}
