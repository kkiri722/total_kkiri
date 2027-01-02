/**
 * Commercial-grade 48 kHz Float32Array 2-Track (Vocal + Beat/MR) DSP Core.
 * Runs identically inside a dedicated Web Worker and Vitest Node test suites.
 * Zero external runtime dependencies, BSD/MIT-compatible pure DSP, zero server cost ($0).
 */

export const TARGET_SR = 48000;
export const CHUNK_FRAMES = 2048 * 116; // ~4.95s (237,568 samples; exact integer multiple of 2048 & 64)
export const CTRL_HOP = 64; // 1.333 ms @ 48kHz

export const TWO_TRACK_PRESETS = {
  clean: {
    id: 'clean',
    ko: '보컬 선명',
    en: 'Clear Vocal',
    subtitle: '깔끔하고 자연스러운 보컬 중심 밸런스',
    dspProfile: {
      vocalTargetLu: 0.5,
      fetRatio: 4.5,
      optoRatio: 2.8,
      preDelayMs: 28,
      slapGainDb: -21,
    },
    settings: {
      vocalBalanceDb: 0,
      clarity: 55,
      beatPocket: 50,
      reverb: 28,
      compression: 45,
      deEss: 45,
      hpfHz: 90,
      syncOffsetMs: 0,
    },
  },
  hiphop: {
    id: 'hiphop',
    ko: '단단한 펀치',
    en: 'Tight Punch',
    subtitle: '타이트한 보컬 어택 · 비트 중앙 포켓 강하게 확보',
    dspProfile: {
      vocalTargetLu: 1.0,
      fetRatio: 6.0,
      optoRatio: 3.2,
      preDelayMs: 18,
      slapGainDb: -19,
    },
    settings: {
      vocalBalanceDb: 0.5,
      clarity: 70,
      beatPocket: 70,
      reverb: 16,
      compression: 68,
      deEss: 55,
      hpfHz: 100,
      syncOffsetMs: 0,
    },
  },
  ambient: {
    id: 'ambient',
    ko: '몽환 공간감',
    en: 'Wide Space',
    subtitle: '부드러운 고역 에어 · 넓고 깊은 덕킹 잔향',
    dspProfile: {
      vocalTargetLu: -0.5,
      fetRatio: 4.2,
      optoRatio: 2.6,
      preDelayMs: 35,
      slapGainDb: -24,
    },
    settings: {
      vocalBalanceDb: 0,
      clarity: 50,
      beatPocket: 55,
      reverb: 58,
      compression: 40,
      deEss: 48,
      hpfHz: 85,
      syncOffsetMs: 0,
    },
  },
  warm: {
    id: 'warm',
    ko: '따뜻한 질감',
    en: 'Warm Analog',
    subtitle: '부드러운 중저역 밀도 · 귀가 편안한 아날로그 톤',
    dspProfile: {
      vocalTargetLu: 0.2,
      fetRatio: 3.8,
      optoRatio: 3.0,
      preDelayMs: 24,
      slapGainDb: -20,
    },
    settings: {
      vocalBalanceDb: 0,
      clarity: 38,
      beatPocket: 45,
      reverb: 24,
      compression: 52,
      deEss: 58,
      hpfHz: 75,
      syncOffsetMs: 0,
    },
  },
  dry: {
    id: 'dry',
    ko: '드라이 밀착',
    en: 'Close & Dry',
    subtitle: '잔향 최소화 · 바로 귀 앞에서 들리는 초근접 보컬',
    dspProfile: {
      vocalTargetLu: 0.8,
      fetRatio: 5.2,
      optoRatio: 2.9,
      preDelayMs: 14,
      slapGainDb: -26,
    },
    settings: {
      vocalBalanceDb: 0.5,
      clarity: 64,
      beatPocket: 62,
      reverb: 8,
      compression: 60,
      deEss: 52,
      hpfHz: 95,
      syncOffsetMs: 0,
    },
  },
};

export function clamp(val, min, max) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return n < min ? min : n > max ? max : n;
}

export function dbToLinear(db) {
  return Math.pow(10, Number(db || 0) / 20);
}

export function linearToDb(lin) {
  return 20 * Math.log10(Math.max(1e-12, Math.abs(Number(lin || 0))));
}

// ---------------------------------------------------------------------------
// ITU-R BS.1770-4 Exact K-Weighting (48 kHz & 44.1 kHz)
// ---------------------------------------------------------------------------
export function getKWeightingCoeffs(sr = TARGET_SR) {
  if (Number(sr) === 44100) {
    return {
      s1: {
        b0: 1.53084123005035,
        b1: -2.65097999515473,
        b2: 1.16907907992159,
        a1: -1.66365511325602,
        a2: 0.71259542807323,
      },
      s2: {
        b0: 1.0,
        b1: -2.0,
        b2: 1.0,
        a1: -1.9891696736298,
        a2: 0.98919903578704,
      },
    };
  }
  // Default 48000 Hz (identical to ai_backend/mix_dsp_engine.py _K_TOTAL_SOS)
  return {
    s1: {
      b0: 1.53512485958697,
      b1: -2.69169618940638,
      b2: 1.19839281085285,
      a1: -1.69065929318241,
      a2: 0.73248077421585,
    },
    s2: {
      b0: 1.0,
      b1: -2.0,
      b2: 1.0,
      a1: -1.99004745483398,
      a2: 0.99007225036621,
    },
  };
}

// ---------------------------------------------------------------------------
// Stateful Biquad (Direct Form II Transposed) & Filter Designers
// ---------------------------------------------------------------------------
export class BiquadState {
  constructor(coeffs = { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 }) {
    this.b0 = coeffs.b0;
    this.b1 = coeffs.b1;
    this.b2 = coeffs.b2;
    this.a1 = coeffs.a1;
    this.a2 = coeffs.a2;
    this.z1 = 0;
    this.z2 = 0;
  }

  reset() {
    this.z1 = 0;
    this.z2 = 0;
  }

  processSample(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }

  processInto(src, dst, len = src.length) {
    const b0 = this.b0;
    const b1 = this.b1;
    const b2 = this.b2;
    const a1 = this.a1;
    const a2 = this.a2;
    let z1 = this.z1;
    let z2 = this.z2;
    for (let i = 0; i < len; i += 1) {
      const x = src[i];
      const y = b0 * x + z1;
      z1 = b1 * x - a1 * y + z2;
      z2 = b2 * x - a2 * y;
      dst[i] = y;
    }
    this.z1 = z1;
    this.z2 = z2;
  }
}

export function designHighpass(fc, sr = TARGET_SR, q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * clamp(fc, 15, 0.45 * sr)) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const alpha = sw / (2 * Math.max(0.2, q));
  const a0 = 1 + alpha;
  return {
    b0: (1 + cw) / 2 / a0,
    b1: -(1 + cw) / a0,
    b2: (1 + cw) / 2 / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function designLowpass(fc, sr = TARGET_SR, q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * clamp(fc, 100, 0.48 * sr)) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const alpha = sw / (2 * Math.max(0.2, q));
  const a0 = 1 + alpha;
  return {
    b0: (1 - cw) / 2 / a0,
    b1: (1 - cw) / a0,
    b2: (1 - cw) / 2 / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - alpha) / a0,
  };
}

export function designPeaking(fc, gainDb, q = 1.0, sr = TARGET_SR) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * clamp(fc, 20, 0.46 * sr)) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const alpha = sw / (2 * Math.max(0.2, q));
  const a0 = 1 + alpha / A;
  return {
    b0: (1 + alpha * A) / a0,
    b1: (-2 * cw) / a0,
    b2: (1 - alpha * A) / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - alpha / A) / a0,
  };
}

export function designHighshelf(fc, gainDb, slope = 0.7, sr = TARGET_SR) {
  const A = Math.pow(10, gainDb / 40);
  const w0 = (2 * Math.PI * clamp(fc, 100, 0.46 * sr)) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const sqA = Math.sqrt(A);
  const alpha = (sw / 2) * Math.sqrt((A + 1 / A) * (1 / clamp(slope, 0.2, 1.5) - 1) + 2);
  const a0 = A + 1 - (A - 1) * cw + 2 * sqA * alpha;
  return {
    b0: (A * (A + 1 + (A - 1) * cw + 2 * sqA * alpha)) / a0,
    b1: (-2 * A * (A - 1 + (A + 1) * cw)) / a0,
    b2: (A * (A + 1 + (A - 1) * cw - 2 * sqA * alpha)) / a0,
    a1: (2 * (A - 1 - (A + 1) * cw)) / a0,
    a2: (A + 1 - (A - 1) * cw - 2 * sqA * alpha) / a0,
  };
}

export function designBpf0Peak(fc, q, maxGainDb, sr = TARGET_SR) {
  const w0 = (2 * Math.PI * clamp(fc, 20, 0.46 * sr)) / sr;
  const cw = Math.cos(w0);
  const sw = Math.sin(w0);
  const aNom = Math.pow(10, maxGainDb / 80);
  const qEff = Math.max(0.2, q * aNom);
  const alpha = sw / (2 * qEff);
  const a0 = 1 + alpha;
  return {
    b0: alpha / a0,
    b1: 0,
    b2: -alpha / a0,
    a1: (-2 * cw) / a0,
    a2: (1 - alpha) / a0,
  };
}

// ---------------------------------------------------------------------------
// BS.1770-4 K-Weighted Active & Integrated LUFS Measurement
// ---------------------------------------------------------------------------
export function computeKWeightedLufsFromChannels(ch0, ch1 = null, sr = TARGET_SR, { activeOnly = false, gateDbfs = -42 } = {}) {
  const n = ch0?.length || 0;
  if (n < 480) return -70;

  const kc = getKWeightingCoeffs(sr);
  const k0a = new BiquadState(kc.s1);
  const k0b = new BiquadState(kc.s2);
  const k1a = ch1 ? new BiquadState(kc.s1) : null;
  const k1b = ch1 ? new BiquadState(kc.s2) : null;

  const hop100 = Math.max(1, Math.round(sr * 0.1));
  const hopPowers = [];
  const rawPowers = [];

  for (let s = 0; s < n; s += hop100) {
    const e = Math.min(n, s + hop100);
    const len = e - s;
    if (len < hop100 / 4) break;
    let sumK = 0;
    let sumRaw = 0;
    for (let i = s; i < e; i += 1) {
      const x0 = ch0[i];
      const y0 = k0b.processSample(k0a.processSample(x0));
      if (ch1) {
        const x1 = ch1[i];
        const y1 = k1b.processSample(k1a.processSample(x1));
        sumK += y0 * y0 + y1 * y1;
        sumRaw += 0.5 * (x0 * x0 + x1 * x1);
      } else {
        // Mono track doubles power in 2-ch stereo LUFS convention: M_k^2 + M_k^2
        sumK += 2 * y0 * y0;
        sumRaw += x0 * x0;
      }
    }
    hopPowers.push(sumK / len);
    rawPowers.push(sumRaw / len);
  }

  if (hopPowers.length === 0) return -70;

  if (activeOnly) {
    const gateTh = Math.pow(10, gateDbfs / 10);
    let activeSum = 0;
    let activeCnt = 0;
    for (let i = 0; i < hopPowers.length; i += 1) {
      if (rawPowers[i] >= gateTh) {
        activeSum += hopPowers[i];
        activeCnt += 1;
      }
    }
    if (activeCnt > 0) {
      return Math.round(clamp(-0.691 + 10 * Math.log10(Math.max(1e-18, activeSum / activeCnt)), -70, 0) * 10) / 10;
    }
  }

  // ITU-R BS.1770-4 400 ms gating (4 consecutive 100 ms blocks)
  const blkP = [];
  if (hopPowers.length >= 4) {
    let win = hopPowers[0] + hopPowers[1] + hopPowers[2];
    for (let i = 3; i < hopPowers.length; i += 1) {
      win += hopPowers[i];
      blkP.push(win / 4);
      win -= hopPowers[i - 3];
    }
  } else {
    blkP.push(hopPowers.reduce((a, b) => a + b, 0) / hopPowers.length);
  }

  let absSum = 0;
  let absCnt = 0;
  const blkLufs = blkP.map((p) => -0.691 + 10 * Math.log10(Math.max(1e-18, p)));
  for (let i = 0; i < blkP.length; i += 1) {
    if (blkLufs[i] >= -70) {
      absSum += blkP[i];
      absCnt += 1;
    }
  }
  if (absCnt === 0) return -70;
  const gammaAbs = -0.691 + 10 * Math.log10(Math.max(1e-18, absSum / absCnt));

  let relSum = 0;
  let relCnt = 0;
  for (let i = 0; i < blkP.length; i += 1) {
    if (blkLufs[i] >= -70 && blkLufs[i] >= gammaAbs - 10) {
      relSum += blkP[i];
      relCnt += 1;
    }
  }
  const finalP = relCnt > 0 ? relSum / relCnt : absSum / absCnt;
  return Math.round(clamp(-0.691 + 10 * Math.log10(Math.max(1e-18, finalP)), -70, 0) * 10) / 10;
}

// Legacy helper compatibility
export function computeActiveRmsDb(audioBuffer, gateDb = -42) {
  if (!audioBuffer || !audioBuffer.length || !audioBuffer.sampleRate) return -60;
  const ch0 = audioBuffer.getChannelData ? audioBuffer.getChannelData(0) : audioBuffer.channels?.[0];
  const nCh = audioBuffer.numberOfChannels || audioBuffer.channels?.length || 1;
  const ch1 =
    nCh > 1
      ? audioBuffer.getChannelData
        ? audioBuffer.getChannelData(1)
        : audioBuffer.channels?.[1]
      : null;
  if (!ch0) return -60;

  const sr = audioBuffer.sampleRate;
  const len = ch0.length;
  const frameSize = Math.max(1, Math.floor(sr * 0.1));
  const gateTh = Math.pow(10, gateDb / 10);
  let actSum = 0;
  let actFrames = 0;
  let totSum = 0;
  let totSmp = 0;

  for (let s = 0; s < len; s += frameSize) {
    const e = Math.min(len, s + frameSize);
    const cnt = e - s;
    let fSq = 0;
    for (let i = s; i < e; i += 1) {
      const a = ch0[i];
      const b = ch1 ? ch1[i] : a;
      fSq += 0.5 * (a * a + b * b);
    }
    const meanSq = fSq / cnt;
    totSum += meanSq * cnt;
    totSmp += cnt;
    if (meanSq >= gateTh) {
      actSum += meanSq;
      actFrames += 1;
    }
  }
  const target = actFrames > 0 ? actSum / actFrames : totSmp > 0 ? totSum / totSmp : 0;
  if (target <= 1e-12) return -60;
  return Math.round(clamp(10 * Math.log10(target), -60, 0) * 10) / 10;
}

export function computeAutoVocalGainDb(vocalRmsDb, beatRmsDb) {
  const raw = Number(beatRmsDb) + 1.5 - Number(vocalRmsDb);
  return Math.round(clamp(raw, -12, 14) * 10) / 10;
}

// ---------------------------------------------------------------------------
// High-Quality 16-Tap Kaiser-Sinc Resampler -> 48 kHz + Channel Normalization
// ---------------------------------------------------------------------------
function besselI0(x) {
  let sum = 1;
  let term = 1;
  const xHalf = x / 2;
  for (let k = 1; k <= 12; k += 1) {
    term *= (xHalf / k) * (xHalf / k);
    sum += term;
  }
  return sum;
}

export function resampleChannelTo48k(src, srcSr) {
  if (!src || Number(srcSr) === TARGET_SR) {
    return src instanceof Float32Array ? src : new Float32Array(src || []);
  }
  const srIn = Number(srcSr);
  const ratio = srIn / TARGET_SR;
  const nIn = src.length;
  const nOut = Math.max(1, Math.round((nIn * TARGET_SR) / srIn));
  const out = new Float32Array(nOut);
  const halfTaps = 8; // 16-tap Kaiser-sinc kernel
  const beta = 5.0;
  const denomI0 = besselI0(beta);
  const bwScale = srIn < TARGET_SR ? 1.0 : TARGET_SR / srIn;

  for (let i = 0; i < nOut; i += 1) {
    const pos = i * ratio;
    const center = Math.floor(pos);
    let acc = 0;
    let wSum = 0;
    for (let k = -halfTaps + 1; k <= halfTaps; k += 1) {
      const idx = center + k;
      if (idx < 0 || idx >= nIn) continue;
      const dist = pos - idx;
      const normD = dist / halfTaps;
      if (Math.abs(normD) > 1.0) continue;
      const kaiser = besselI0(beta * Math.sqrt(Math.max(0, 1 - normD * normD))) / denomI0;
      const sx = Math.PI * dist * bwScale;
      const sinc = Math.abs(sx) < 1e-6 ? bwScale : (Math.sin(sx) / sx) * bwScale;
      const w = sinc * kaiser;
      acc += src[idx] * w;
      wSum += w;
    }
    out[i] = wSum > 1e-9 ? acc / wSum : 0;
  }
  return out;
}

/**
 * Fix one-sided stereo mic recordings (|RMS_L - RMS_R| > 18 dB),
 * reverse polarity (< -0.5), and collapse identical stereo vocals to mono to save RAM.
 */
export function normalizeVocalChannels(channels) {
  if (!Array.isArray(channels) || channels.length === 0) {
    return { channels: [new Float32Array(0)], monoCollapsed: true, polarityFixed: false, oneSidedFixed: false };
  }
  if (channels.length === 1) {
    return { channels: [channels[0]], monoCollapsed: true, polarityFixed: false, oneSidedFixed: false };
  }

  const l = channels[0];
  const r = channels[1];
  const n = Math.min(l.length, r.length);
  let sumL = 0;
  let sumR = 0;
  let sumLR = 0;
  let sumDiff = 0;
  const step = n > 240000 ? 4 : 1;
  let cnt = 0;
  for (let i = 0; i < n; i += step) {
    const a = l[i];
    const b = r[i];
    sumL += a * a;
    sumR += b * b;
    sumLR += a * b;
    const d = a - b;
    sumDiff += d * d;
    cnt += 1;
  }

  const rmsL = 10 * Math.log10(sumL / Math.max(1, cnt) + 1e-18);
  const rmsR = 10 * Math.log10(sumR / Math.max(1, cnt) + 1e-18);
  const corr = sumLR / (Math.sqrt(sumL * sumR) + 1e-18);
  const diffDb = 10 * Math.log10(sumDiff / Math.max(1, cnt) + 1e-18) - Math.max(rmsL, rmsR);

  // One-sided microphone recorded onto stereo track -> pick active channel as center mono
  if (Math.abs(rmsL - rmsR) > 18.0) {
    const mono = rmsL >= rmsR ? l : r;
    return { channels: [mono], monoCollapsed: true, polarityFixed: false, oneSidedFixed: true };
  }

  // Inverted polarity stereo recording -> flip right channel and sum cleanly to mono
  if (corr < -0.5) {
    const mono = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      mono[i] = 0.5 * (l[i] - r[i]);
    }
    return { channels: [mono], monoCollapsed: true, polarityFixed: true, oneSidedFixed: false };
  }

  // Identical dual-mono vocal -> store 1 Float32Array (50% RAM savings)
  if (diffDb < -42.0) {
    return { channels: [l], monoCollapsed: true, polarityFixed: false, oneSidedFixed: false };
  }

  return { channels: [l, r], monoCollapsed: false, polarityFixed: false, oneSidedFixed: false };
}

// ---------------------------------------------------------------------------
// Radix-2 FFT + Spectral Lossy Cutoff + Room Resonance + GCC-PHAT Sync
// ---------------------------------------------------------------------------
export function radix2Fft(re, im, invert = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) {
      j ^= bit;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((2 * Math.PI) / len) * (invert ? 1 : -1);
    const wlenRe = Math.cos(ang);
    const wlenIm = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      const half = len >> 1;
      for (let j = 0; j < half; j += 1) {
        const idx1 = i + j;
        const idx2 = idx1 + half;
        const uRe = re[idx1];
        const uIm = im[idx1];
        const vRe = re[idx2] * wRe - im[idx2] * wIm;
        const vIm = re[idx2] * wIm + im[idx2] * wRe;
        re[idx1] = uRe + vRe;
        im[idx1] = uIm + vIm;
        re[idx2] = uRe - vRe;
        im[idx2] = uIm - vIm;
        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }
  if (invert) {
    const invN = 1 / n;
    for (let i = 0; i < n; i += 1) {
      re[i] *= invN;
      im[i] *= invN;
    }
  }
}

export function detectBeatLossyCutoff48k(beatL, beatR = null, sr = TARGET_SR) {
  const n = beatL?.length || 0;
  const fftN = 4096;
  if (n < fftN || sr < 40000) {
    return { beatSpectralLossy: false, beatOnsetHz: 24000 };
  }
  const win = new Float64Array(fftN);
  for (let i = 0; i < fftN; i += 1) {
    win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
  }

  const numFrames = Math.min(9, Math.max(1, Math.floor(n / fftN)));
  const stride = Math.max(fftN, Math.floor((n - fftN) / Math.max(1, numFrames - 1)));
  const bins = fftN >> 1;
  const frameSpecs = Array.from({ length: bins }, () => []);
  const re = new Float64Array(fftN);
  const im = new Float64Array(fftN);

  for (let f = 0; f < numFrames; f += 1) {
    const start = Math.min(n - fftN, f * stride);
    let eCheck = 0;
    for (let i = 0; i < fftN; i += 1) {
      const m = beatR ? 0.5 * (beatL[start + i] + beatR[start + i]) : beatL[start + i];
      re[i] = m * win[i];
      im[i] = 0;
      eCheck += m * m;
    }
    if (eCheck / fftN < 1e-6) continue;
    radix2Fft(re, im, false);
    for (let k = 0; k < bins; k += 1) {
      frameSpecs[k].push(re[k] * re[k] + im[k] * im[k] + 1e-18);
    }
  }

  if (frameSpecs[0].length === 0) {
    return { beatSpectralLossy: false, beatOnsetHz: 24000 };
  }

  const pMed = new Float64Array(bins);
  for (let k = 0; k < bins; k += 1) {
    const arr = frameSpecs[k].sort((a, b) => a - b);
    pMed[k] = arr[arr.length >> 1];
  }

  const df = sr / fftN;
  const bandEdges = [];
  for (let hz = 8000; hz < 22000; hz += 500) {
    const k0 = Math.max(0, Math.floor(hz / df));
    const k1 = Math.min(bins, Math.ceil((hz + 500) / df));
    const vals = [];
    for (let k = k0; k < k1; k += 1) vals.push(pMed[k]);
    vals.sort((a, b) => a - b);
    const med = vals.length ? vals[vals.length >> 1] : 1e-18;
    bandEdges.push({ hz, db: 10 * Math.log10(med + 1e-18) });
  }

  const refVals = bandEdges.filter((b) => b.hz >= 10000 && b.hz < 13000).map((b) => b.db).sort((a, b) => a - b);
  const lRef = refVals.length ? refVals[refVals.length >> 1] : -60;

  let maxCliffDb = 0;
  let cliffHz = 24000;
  for (let i = 0; i < bandEdges.length - 3; i += 1) {
    const fc = bandEdges[i].hz;
    if (fc >= 13000 && fc <= 21000) {
      const drop1500 = bandEdges[i].db - bandEdges[i + 3].db;
      const upper = bandEdges.slice(i + 3).map((b) => b.db).sort((a, b) => a - b);
      const upperMed = upper.length ? upper[upper.length >> 1] : lRef;
      if (lRef - upperMed >= 18.0 && drop1500 > maxCliffDb) {
        maxCliffDb = drop1500;
        cliffHz = fc;
      }
    }
  }

  const ultra = bandEdges.filter((b) => b.hz >= 19500).map((b) => b.db).sort((a, b) => a - b);
  const ultraDrop = ultra.length ? lRef - ultra[ultra.length >> 1] : 0;
  const beatSpectralLossy = Boolean(
    (maxCliffDb >= 14.0 && cliffHz <= 20500) || (ultraDrop >= 32.0 && maxCliffDb >= 10.0)
  );
  let beatOnsetHz = 24000;
  if (beatSpectralLossy) {
    const found = bandEdges.find((b) => b.hz >= 13000 && b.db < lRef - 12.0);
    beatOnsetHz = found ? found.hz : cliffHz;
  }
  return { beatSpectralLossy, beatOnsetHz };
}

/**
 * 2-stage vocal-to-beat sync offset estimator within +/-200ms:
 *  1) 8 kHz FFT GCC-PHAT (detects headphone bleed lock accurately down to sub-ms)
 *  2) 10 ms hop log-energy onset cross-correlation fallback
 */
export function estimateVocalSyncMs(vocalMono, beatMono, sr = TARGET_SR) {
  const nMin = Math.min(vocalMono?.length || 0, beatMono?.length || 0);
  if (nMin < sr * 2) {
    return { offsetMs: 0, psr: 0, method: 'none', confidence: 'low' };
  }

  // Pick up to 8s active vocal window
  const segLen = Math.min(nMin, sr * 8);
  const stepSec = Math.max(0, Math.floor(nMin / 2 - segLen / 2));
  const targetSr = 8000;
  const dsFactor = Math.max(1, Math.round(sr / targetSr));
  const effSr = sr / dsFactor;
  const mLen = Math.floor(segLen / dsFactor);
  let fftN = 1;
  while (fftN < mLen * 2) fftN <<= 1;
  if (fftN > 131072) fftN = 131072;

  const vRe = new Float64Array(fftN);
  const vIm = new Float64Array(fftN);
  const bRe = new Float64Array(fftN);
  const bIm = new Float64Array(fftN);
  const usable = Math.min(mLen, fftN >> 1);
  for (let i = 0; i < usable; i += 1) {
    const srcIdx = stepSec + i * dsFactor;
    vRe[i] = vocalMono[srcIdx] || 0;
    bRe[i] = beatMono[srcIdx] || 0;
  }

  radix2Fft(vRe, vIm, false);
  radix2Fft(bRe, bIm, false);

  const gRe = new Float64Array(fftN);
  const gIm = new Float64Array(fftN);
  for (let k = 0; k < fftN; k += 1) {
    const pRe = vRe[k] * bRe[k] + vIm[k] * bIm[k];
    const pIm = vIm[k] * bRe[k] - vRe[k] * bIm[k];
    const mag = Math.hypot(pRe, pIm) + 1e-12;
    gRe[k] = pRe / mag;
    gIm[k] = pIm / mag;
  }
  radix2Fft(gRe, gIm, true);

  const maxLagSmp = Math.min((fftN >> 1) - 1, Math.round(0.2 * effSr));
  let bestLag = 0;
  let bestVal = -Infinity;
  const lagVals = [];
  for (let lag = -maxLagSmp; lag <= maxLagSmp; lag += 1) {
    const idx = lag >= 0 ? lag : fftN + lag;
    const val = gRe[idx];
    lagVals.push(val);
    if (val > bestVal) {
      bestVal = val;
      bestLag = lag;
    }
  }

  const mean = lagVals.reduce((a, b) => a + b, 0) / Math.max(1, lagVals.length);
  const variance =
    lagVals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / Math.max(1, lagVals.length);
  const psrPhat = (bestVal - mean) / Math.sqrt(Math.max(1e-18, variance));
  if (psrPhat >= 12.0) {
    // Convention: positive bestLag means vocal arrives `lag` after beat, so user needs `-offsetMs` to pull back.
    const offsetMs = Math.round(clamp((-bestLag / effSr) * 1000, -200, 200));
    return { offsetMs, psr: Math.round(psrPhat * 10) / 10, method: 'gcc-phat', confidence: 'high' };
  }

  // Stage 2: 10 ms hop log-energy onset cross-correlation fallback
  const hop = Math.max(1, Math.round(sr * 0.01));
  const winLen = Math.min(nMin, sr * 16);
  const nF = Math.floor(winLen / hop);
  if (nF >= 40) {
    const vOn = new Float64Array(nF - 1);
    const bOn = new Float64Array(nF - 1);
    let prevV = 0;
    let prevB = 0;
    for (let f = 0; f < nF; f += 1) {
      let ev = 1e-9;
      let eb = 1e-9;
      const base = f * hop;
      for (let i = 0; i < hop; i += 1) {
        const vs = vocalMono[base + i] || 0;
        const bs = beatMono[base + i] || 0;
        ev += vs * vs;
        eb += bs * bs;
      }
      const lv = Math.log10(ev / hop);
      const lb = Math.log10(eb / hop);
      if (f > 0) {
        vOn[f - 1] = Math.max(0, lv - prevV);
        bOn[f - 1] = Math.max(0, lb - prevB);
      }
      prevV = lv;
      prevB = lb;
    }

    const maxF = 20; // +/-200ms at 10ms hop
    let bestF = 0;
    let bestOn = -Infinity;
    const onVals = [];
    for (let lag = -maxF; lag <= maxF; lag += 1) {
      let s = 0;
      let cnt = 0;
      for (let i = maxF; i < vOn.length - maxF; i += 1) {
        s += vOn[i] * bOn[i - lag];
        cnt += 1;
      }
      const score = cnt ? s / cnt : 0;
      onVals.push(score);
      if (score > bestOn) {
        bestOn = score;
        bestF = lag;
      }
    }
    const mOn = onVals.reduce((a, b) => a + b, 0) / Math.max(1, onVals.length);
    const varOn = onVals.reduce((a, b) => a + (b - mOn) * (b - mOn), 0) / Math.max(1, onVals.length);
    const psrOn = (bestOn - mOn) / Math.sqrt(Math.max(1e-18, varOn));
    if (psrOn >= 3.2) {
      return {
        offsetMs: clamp(-bestF * 10, -200, 200),
        psr: Math.round(psrOn * 10) / 10,
        method: 'onset',
        confidence: 'medium',
      };
    }
  }

  return { offsetMs: 0, psr: Math.round(psrPhat * 10) / 10, method: 'none', confidence: 'low' };
}

// ---------------------------------------------------------------------------
// Dark Velvet Noise (DVN) Stereo Plate IR + Partitioned Overlap-Add Convolver
// ---------------------------------------------------------------------------
function seededPrng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function generateDarkVelvetPlateIr(sr = TARGET_SR, preDelayMs = 28, durationSec = 1.45) {
  const len = Math.max(1024, Math.floor(sr * durationSec));
  const preSamples = Math.max(0, Math.floor((preDelayMs / 1000) * sr));
  const density = 2200; // > 2000 pulses/s perceptual smoothness criterion
  const grid = Math.max(1, Math.round(sr / density));
  const irL = new Float32Array(len);
  const irR = new Float32Array(len);

  [
    { buf: irL, rand: seededPrng(1337) },
    { buf: irR, rand: seededPrng(7331) },
  ].forEach(({ buf, rand }) => {
    for (let m = preSamples; m < len; m += grid) {
      const k = m + Math.floor(rand() * grid);
      if (k >= len) continue;
      const tNorm = (k - preSamples) / Math.max(1, len - preSamples);
      const env = Math.pow(1 - tNorm, 2.65);
      const sign = rand() < 0.5 ? -1 : 1;
      const width = 1 + Math.floor(4 * tNorm);
      for (let w = 0; w < width && k + w < len; w += 1) {
        buf[k + w] += sign * env * 0.22;
      }
    }
    // Abbey Road band-limit: 2nd-order 280 Hz HPF + 5.8 kHz LPF
    const hpf = new BiquadState(designHighpass(280, sr));
    const lpf = new BiquadState(designLowpass(5800, sr));
    for (let i = 0; i < len; i += 1) {
      buf[i] = lpf.processSample(hpf.processSample(buf[i]));
    }
  });

  // Normalize stereo plate gain
  let energy = 0;
  for (let i = 0; i < len; i += 1) {
    energy += 0.5 * (irL[i] * irL[i] + irR[i] * irR[i]);
  }
  const norm = energy > 1e-9 ? 0.45 / Math.sqrt(energy) : 1.0;
  for (let i = 0; i < len; i += 1) {
    irL[i] *= norm;
    irR[i] *= norm;
  }
  return { irL, irR };
}

class PartitionedStereoConvolver {
  constructor(irL, irR, blockSize = 2048) {
    this.B = blockSize;
    this.F = blockSize * 2;
    this.numParts = Math.max(1, Math.ceil(irL.length / blockSize));
    this.irReL = [];
    this.irImL = [];
    this.irReR = [];
    this.irImR = [];

    for (let p = 0; p < this.numParts; p += 1) {
      const s = p * blockSize;
      const reL = new Float64Array(this.F);
      const imL = new Float64Array(this.F);
      const reR = new Float64Array(this.F);
      const imR = new Float64Array(this.F);
      for (let i = 0; i < blockSize && s + i < irL.length; i += 1) {
        reL[i] = irL[s + i];
        reR[i] = irR[s + i];
      }
      radix2Fft(reL, imL, false);
      radix2Fft(reR, imR, false);
      this.irReL.push(reL);
      this.irImL.push(imL);
      this.irReR.push(reR);
      this.irImR.push(imR);
    }

    this.fdlRe = Array.from({ length: this.numParts }, () => new Float64Array(this.F));
    this.fdlIm = Array.from({ length: this.numParts }, () => new Float64Array(this.F));
    this.fdlPtr = 0;
    this.olaL = new Float32Array(blockSize);
    this.olaR = new Float32Array(blockSize);
    this.inQueue = new Float32Array(blockSize);
    this.inPos = 0;
    this.accRe = new Float64Array(this.F);
    this.accIm = new Float64Array(this.F);
  }

  _processBlock(inBlock, outBlockL, outBlockR) {
    const F = this.F;
    const B = this.B;
    const curRe = this.fdlRe[this.fdlPtr];
    const curIm = this.fdlIm[this.fdlPtr];
    curIm.fill(0);
    for (let i = 0; i < B; i += 1) curRe[i] = inBlock[i];
    for (let i = B; i < F; i += 1) curRe[i] = 0;
    radix2Fft(curRe, curIm, false);

    // Convolve Left
    this.accRe.fill(0);
    this.accIm.fill(0);
    for (let p = 0; p < this.numParts; p += 1) {
      const idx = (this.fdlPtr - p + this.numParts) % this.numParts;
      const xRe = this.fdlRe[idx];
      const xIm = this.fdlIm[idx];
      const hRe = this.irReL[p];
      const hIm = this.irImL[p];
      for (let k = 0; k < F; k += 1) {
        this.accRe[k] += xRe[k] * hRe[k] - xIm[k] * hIm[k];
        this.accIm[k] += xRe[k] * hIm[k] + xIm[k] * hRe[k];
      }
    }
    radix2Fft(this.accRe, this.accIm, true);
    for (let i = 0; i < B; i += 1) {
      outBlockL[i] = this.accRe[i] + this.olaL[i];
      this.olaL[i] = this.accRe[B + i];
    }

    // Convolve Right
    this.accRe.fill(0);
    this.accIm.fill(0);
    for (let p = 0; p < this.numParts; p += 1) {
      const idx = (this.fdlPtr - p + this.numParts) % this.numParts;
      const xRe = this.fdlRe[idx];
      const xIm = this.fdlIm[idx];
      const hRe = this.irReR[p];
      const hIm = this.irImR[p];
      for (let k = 0; k < F; k += 1) {
        this.accRe[k] += xRe[k] * hRe[k] - xIm[k] * hIm[k];
        this.accIm[k] += xRe[k] * hIm[k] + xIm[k] * hRe[k];
      }
    }
    radix2Fft(this.accRe, this.accIm, true);
    for (let i = 0; i < B; i += 1) {
      outBlockR[i] = this.accRe[i] + this.olaR[i];
      this.olaR[i] = this.accRe[B + i];
    }

    this.fdlPtr = (this.fdlPtr + 1) % this.numParts;
  }

  processChunk(srcMono, outL, outR, len) {
    const B = this.B;
    const tmpOutL = new Float32Array(B);
    const tmpOutR = new Float32Array(B);
    for (let i = 0; i < len; i += 1) {
      // We process in exact B-sample frames aligned to chunk boundary (240000 is not integer multiple of 2048? 240000 % 2048 = 384, so simple ring/queue handles any len!)
      this.inQueue[this.inPos++] = srcMono[i];
      if (this.inPos === B) {
        this._processBlock(this.inQueue, tmpOutL, tmpOutR);
        const startOut = i - B + 1;
        for (let j = 0; j < B; j += 1) {
          if (startOut + j >= 0) {
            outL[startOut + j] = tmpOutL[j];
            outR[startOut + j] = tmpOutR[j];
          }
        }
        this.inPos = 0;
      }
    }
    // Note: trailing < B samples remain in inQueue for next chunk; zero-latency dry dominates and tail catches up.
  }
}

// ---------------------------------------------------------------------------
// Active Segment Selection & WAV Encoding (TPDF Dither + Chunked Blob Assembly)
// ---------------------------------------------------------------------------
export function findVocalActiveStartSec(vocalBuffer, totalDurSec, clipDurSec = 30) {
  const total = Number(totalDurSec || vocalBuffer?.duration || 0);
  if (!vocalBuffer || total <= clipDurSec + 0.5) return 0;

  const ch0 = vocalBuffer.getChannelData ? vocalBuffer.getChannelData(0) : vocalBuffer.channels?.[0];
  if (!ch0) return 0;
  const sr = vocalBuffer.sampleRate || TARGET_SR;
  const length = vocalBuffer.length || ch0.length;
  const vocalDurSec = length / sr;
  if (vocalDurSec <= clipDurSec) return 0;

  const totalBins = Math.max(1, Math.ceil(vocalDurSec));
  const binEnergy = new Float64Array(totalBins);
  for (let b = 0; b < totalBins; b += 1) {
    const s = b * sr;
    const e = Math.min(length, (b + 1) * sr);
    const n = e - s;
    if (n <= 0) continue;
    let sumSq = 0;
    for (let i = s; i < e; i += 1) sumSq += ch0[i] * ch0[i];
    binEnergy[b] = sumSq / n;
  }

  const maxStart = Math.max(0, Math.floor(vocalDurSec - clipDurSec));
  const winBins = Math.max(1, Math.min(totalBins, Math.round(clipDurSec)));
  let bestStart = 0;
  let bestEnergy = -1;
  for (let s = 0; s <= maxStart; s += 2) {
    let winSum = 0;
    for (let b = s; b < Math.min(totalBins, s + winBins); b += 1) winSum += binEnergy[b];
    if (winSum > bestEnergy) {
      bestEnergy = winSum;
      bestStart = s;
    }
  }
  return bestStart;
}

export function buildWavHeader(totalFrames, sampleRate = TARGET_SR, numChannels = 2, bitsPerSample = 16) {
  const blockAlign = numChannels * (bitsPerSample >> 3);
  const dataBytes = totalFrames * blockAlign;
  const buf = new ArrayBuffer(44);
  const v = new DataView(buf);
  const w = (off, str) => {
    for (let i = 0; i < str.length; i += 1) v.setUint8(off + i, str.charCodeAt(i));
  };
  w(0, 'RIFF');
  v.setUint32(4, 36 + dataBytes, true);
  w(8, 'WAVE');
  w(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, numChannels, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * blockAlign, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bitsPerSample, true);
  w(36, 'data');
  v.setUint32(40, dataBytes, true);
  return new Uint8Array(buf);
}

export function appendPcm24Chunk(chunkL, chunkR, len, scale = 1.0) {
  const bytes = new Uint8Array(len * 6);
  let off = 0;
  for (let i = 0; i < len; i += 1) {
    const l = clamp(chunkL[i] * scale, -1, 1);
    const r = clamp(chunkR[i] * scale, -1, 1);
    const il = clamp(Math.round(l < 0 ? l * 0x800000 : l * 0x7fffff), -8388608, 8388607) | 0;
    const ir = clamp(Math.round(r < 0 ? r * 0x800000 : r * 0x7fffff), -8388608, 8388607) | 0;
    bytes[off] = il & 0xff;
    bytes[off + 1] = (il >> 8) & 0xff;
    bytes[off + 2] = (il >> 16) & 0xff;
    bytes[off + 3] = ir & 0xff;
    bytes[off + 4] = (ir >> 8) & 0xff;
    bytes[off + 5] = (ir >> 16) & 0xff;
    off += 6;
  }
  return bytes;
}

export function appendPcm16ChunkWithTpdf(chunkL, chunkR, len, scale = 1.0) {
  const bytes = new Uint8Array(len * 4);
  const view = new DataView(bytes.buffer);
  let off = 0;
  for (let i = 0; i < len; i += 1) {
    const ditherL = (Math.random() - Math.random()) / 32768;
    const ditherR = (Math.random() - Math.random()) / 32768;
    const l = clamp(chunkL[i] * scale + ditherL, -1, 1);
    const r = clamp(chunkR[i] * scale + ditherR, -1, 1);
    view.setInt16(off, l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff), true);
    view.setInt16(off + 2, r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff), true);
    off += 4;
  }
  return bytes;
}

export function encodeStereoWav16(audioBuffer, { targetCeilingDb = -1.5, gainAdjustDb = 0 } = {}) {
  const sr = audioBuffer.sampleRate || TARGET_SR;
  const ch0 = audioBuffer.getChannelData ? audioBuffer.getChannelData(0) : audioBuffer.channels?.[0];
  const nCh = audioBuffer.numberOfChannels || audioBuffer.channels?.length || 1;
  const ch1 =
    nCh > 1
      ? audioBuffer.getChannelData
        ? audioBuffer.getChannelData(1)
        : audioBuffer.channels?.[1]
      : ch0;
  const len = audioBuffer.length || ch0.length || 0;

  let linScale = dbToLinear(gainAdjustDb);
  let peak = 0;
  for (let i = 0; i < len; i += 1) {
    const a = Math.abs(ch0[i]);
    const b = Math.abs(ch1[i]);
    if (a > peak) peak = a;
    if (b > peak) peak = b;
  }
  const ceilingLin = dbToLinear(targetCeilingDb);
  if (peak * linScale > ceilingLin && peak > 1e-9) {
    linScale = ceilingLin / peak;
  }

  const header = buildWavHeader(len, sr, 2, 16);
  const pcmChunks = [];
  for (let s = 0; s < len; s += CHUNK_FRAMES) {
    const e = Math.min(len, s + CHUNK_FRAMES);
    const subL = ch0.subarray(s, e);
    const subR = ch1.subarray(s, e);
    pcmChunks.push(appendPcm16ChunkWithTpdf(subL, subR, e - s, linScale));
  }
  return new Blob([header, ...pcmChunks], { type: 'audio/wav' });
}

// ---------------------------------------------------------------------------
// Pre-Scan Metrics: Noise Floor, Vocal Percentile Thresholds, Room Resonance
// ---------------------------------------------------------------------------
function preScanVocalStats(vL, vR = null, sr = TARGET_SR) {
  const n = vL.length;
  const hop50 = Math.max(1, Math.round(sr * 0.05));
  const rms50 = [];
  for (let s = 0; s + hop50 <= n; s += hop50) {
    let sq = 0;
    for (let i = s; i < s + hop50; i += 1) {
      const m = vR ? 0.5 * (vL[i] + vR[i]) : vL[i];
      sq += m * m;
    }
    rms50.push(10 * Math.log10(sq / hop50 + 1e-18));
  }
  const sorted = [...rms50].sort((a, b) => a - b);
  const p15 = sorted.length ? sorted[Math.floor(0.15 * (sorted.length - 1))] : -60;
  const gateDb = Math.min(-30.0, p15 + 11.0);
  const freezeDb = gateDb + 6.0;

  const active50 = sorted.filter((v) => v > freezeDb);
  const lTarget = active50.length ? active50[Math.floor(0.5 * (active50.length - 1))] : -20.0;
  const tFet = active50.length ? active50[Math.floor(0.78 * (active50.length - 1))] : -14.0;
  const tOpto = active50.length ? active50[Math.floor(0.45 * (active50.length - 1))] : -20.0;

  // Persistent room resonance detector (150-450 Hz) + adaptive male low HPF check
  const roomNotches = [];
  let adaptHpfLow = false;
  const fftN = 4096;
  if (n >= fftN) {
    const win = new Float64Array(fftN);
    for (let i = 0; i < fftN; i += 1) win[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (fftN - 1)));
    const bins = fftN >> 1;
    const frameFloor = Array.from({ length: bins }, () => []);
    const re = new Float64Array(fftN);
    const im = new Float64Array(fftN);
    const maxFrames = 8;
    const stepF = Math.max(fftN, Math.floor((n - fftN) / Math.max(1, maxFrames - 1)));
    for (let s = 0; s + fftN <= n && frameFloor[0].length < maxFrames; s += stepF) {
      let sq = 0;
      for (let i = 0; i < fftN; i += 1) {
        const m = vR ? 0.5 * (vL[s + i] + vR[s + i]) : vL[s + i];
        re[i] = m * win[i];
        im[i] = 0;
        sq += m * m;
      }
      if (10 * Math.log10(sq / fftN + 1e-18) <= freezeDb) continue;
      radix2Fft(re, im, false);
      for (let k = 0; k < bins; k += 1) frameFloor[k].push(re[k] * re[k] + im[k] * im[k] + 1e-18);
    }
    if (frameFloor[0].length >= 2) {
      const df = sr / fftN;
      const p25Db = new Float64Array(bins);
      let low80_115 = 0;
      let hi120_240 = 0;
      for (let k = 0; k < bins; k += 1) {
        const arr = frameFloor[k].sort((a, b) => a - b);
        const val = arr[Math.floor(0.25 * (arr.length - 1))];
        p25Db[k] = 10 * Math.log10(val);
        const hz = k * df;
        if (hz >= 80 && hz <= 115) low80_115 += val;
        if (hz >= 120 && hz <= 240) hi120_240 += val;
      }
      if (low80_115 > hi120_240 * 0.45) adaptHpfLow = true;

      const kLo = Math.ceil(150 / df);
      const kHi = Math.floor(450 / df);
      const cands = [];
      for (let k = kLo + 2; k <= kHi - 2; k += 1) {
        if (p25Db[k] > p25Db[k - 1] && p25Db[k] > p25Db[k + 1]) {
          const hood = [];
          for (let j = Math.max(4, k - 6); j <= Math.min(bins - 1, k + 6); j += 1) hood.push(p25Db[j]);
          hood.sort((a, b) => a - b);
          const prom = p25Db[k] - hood[hood.length >> 1];
          if (prom >= 4.0) cands.push({ hz: Math.round(k * df), prom });
        }
      }
      cands.sort((a, b) => b.prom - a.prom);
      for (const c of cands) {
        if (roomNotches.length >= 2) break;
        if (roomNotches.every((prev) => Math.abs(prev - c.hz) >= 45)) {
          roomNotches.push(c.hz);
        }
      }
    }
  }

  return { noiseDb: p15, gateDb, freezeDb, lTarget, tFet, tOpto, roomNotches, adaptHpfLow };
}

// ---------------------------------------------------------------------------
// 5-Second Chunked 7-Stage Vocal + 6-Band Beat DSP Core
// ---------------------------------------------------------------------------
export function renderTwoTrackMixCore({
  vocalChannels,
  beatChannels,
  sampleRate = TARGET_SR,
  vocalSampleRate = null,
  beatSampleRate = null,
  presetId = 'clean',
  settings: rawSettings = {},
  mode = 'preview', // 'preview' | 'full_download' | 'full_mastering'
  previewStartSec = null,
  clipDurationSec = 30,
  onProgress = null,
}) {
  if (!vocalChannels?.length || !beatChannels?.length) {
    throw new Error('보컬과 비트 데이터가 모두 필요합니다.');
  }

  const preset = TWO_TRACK_PRESETS[presetId] || TWO_TRACK_PRESETS.clean;
  const settings = { ...preset.settings, ...rawSettings };
  const vSr = Number(vocalSampleRate) || Number(sampleRate) || TARGET_SR;
  const bSr = Number(beatSampleRate) || Number(sampleRate) || TARGET_SR;
  const profile = preset.dspProfile || TWO_TRACK_PRESETS.clean.dspProfile;

  // Resample if needed to 48 kHz & normalize one-sided vocal mic
  const resampledV = vocalChannels.map((ch) =>
    vSr === TARGET_SR ? ch : resampleChannelTo48k(ch, vSr)
  );
  const vNorm = normalizeVocalChannels(resampledV);
  const vL = vNorm.channels[0];
  const vR = vNorm.channels.length > 1 ? vNorm.channels[1] : null;

  const bResL = bSr === TARGET_SR ? beatChannels[0] : resampleChannelTo48k(beatChannels[0], bSr);
  const bResR =
    beatChannels.length > 1
      ? bSr === TARGET_SR
        ? beatChannels[1]
        : resampleChannelTo48k(beatChannels[1], bSr)
      : bResL;

  onProgress?.({ pct: 10, stage: '음량 · 공명 · 대역폭 정밀 분석 중...' });

  // 1. Pre-scans: BS.1770-4 active LUFS, noise floor, room resonances, beat lossy cutoff
  const vocalActiveLufs = computeKWeightedLufsFromChannels(vL, vR, TARGET_SR, { activeOnly: true, gateDbfs: -42 });
  const beatIntLufs = computeKWeightedLufsFromChannels(bResL, bResR, TARGET_SR, { activeOnly: true, gateDbfs: -48 });
  const beatPreTrimDb = beatIntLufs > -14.0 ? Math.round((-14.0 - beatIntLufs) * 10) / 10 : 0.0;
  const beatPreTrimLin = dbToLinear(beatPreTrimDb);
  const effectiveBeatLufs = beatIntLufs + beatPreTrimDb;

  const autoVocalGainDb = Math.round(
    clamp(effectiveBeatLufs + profile.vocalTargetLu - vocalActiveLufs, -14, 16) * 10
  ) / 10;

  const vStats = preScanVocalStats(vL, vR, TARGET_SR);
  const { beatSpectralLossy, beatOnsetHz } = detectBeatLossyCutoff48k(bResL, bResR, TARGET_SR);

  const syncOffsetSec = Number(settings.syncOffsetMs || 0) / 1000;
  const vDurSec = vL.length / TARGET_SR;
  const bDurSec = bResL.length / TARGET_SR;
  const totalDurSec = Math.max(bDurSec, vDurSec + Math.max(0, syncOffsetSec), 1);

  // Core segment renderer (5-second chunks, single reusable working buffer set)
  const MAX_24BIT_WAV_BYTES = 44 + 270 * 48000 * 6;

  const runChunkedMix = ({ startSec, durationSec, applyProcessing, targetMode }) => {
    const startSample = Math.max(0, Math.round(startSec * TARGET_SR));
    const totalSamples = Math.max(1, Math.round(durationSec * TARGET_SR));
    const outputBitDepth = 44 + totalSamples * 6 <= MAX_24BIT_WAV_BYTES ? 24 : 16;
    const syncSamples = Math.round(syncOffsetSec * TARGET_SR);

    // Working 5s buffers
    const wSize = Math.min(CHUNK_FRAMES, totalSamples);
    const bufV = new Float32Array(wSize);
    const bufV_R = vR ? new Float32Array(wSize) : null;
    const bufVMid = new Float32Array(wSize);
    const bufVSat = new Float32Array(wSize);
    const bufRevL = new Float32Array(wSize);
    const bufRevR = new Float32Array(wSize);
    const bufBL = new Float32Array(wSize);
    const bufBR = new Float32Array(wSize);
    const bufBMid = new Float32Array(wSize);
    const bufBSide = new Float32Array(wSize);
    const bufDryMid = new Float32Array(wSize);
    const bufScratch = new Float32Array(wSize);

    // Vocal filter & dynamic states
    const clarityNorm = clamp(settings.clarity, 0, 100) / 100;
    const deEssNorm = clamp(settings.deEss ?? 45, 0, 100) / 100;
    const compNorm = clamp(settings.compression, 0, 100) / 100;
    const revNorm = clamp(settings.reverb, 0, 100) / 100;
    const pocketNorm = clamp(settings.beatPocket, 0, 100) / 100;

    const effHpfHz = vStats.adaptHpfLow ? Math.min(75, Number(settings.hpfHz || 90)) : Number(settings.hpfHz || 90);
    const vHpfL = new BiquadState(designHighpass(effHpfHz, TARGET_SR));
    const vHpfR = vR ? new BiquadState(designHighpass(effHpfHz, TARGET_SR)) : null;

    const mudMaxCutDb = -(0.6 + clarityNorm * 1.9);
    const vMudL = new BiquadState(designBpf0Peak(260, 1.4, mudMaxCutDb, TARGET_SR));
    const vMudR = vR ? new BiquadState(designBpf0Peak(260, 1.4, mudMaxCutDb, TARGET_SR)) : null;

    const notchFilters = vStats.roomNotches.map((hz) => ({
      hz,
      stL: new BiquadState(designBpf0Peak(hz, 4.5, -3.5, TARGET_SR)),
      stR: vR ? new BiquadState(designBpf0Peak(hz, 4.5, -3.5, TARGET_SR)) : null,
      env: 0,
    }));

    // V5 De-Esser (Korean-calibrated 6 kHz BPF0 vs 200-3500 Hz vowel body)
    const deEssMaxCut = -deEssNorm * 6.5;
    const deEssThreshRatio = -3.0 - deEssNorm * 6.0; // -3 .. -9 dB
    const sibBpfL = new BiquadState(designBpf0Peak(6000, 0.9, Math.min(-1.0, deEssMaxCut), TARGET_SR));
    const sibBpfR = vR ? new BiquadState(designBpf0Peak(6000, 0.9, Math.min(-1.0, deEssMaxCut), TARGET_SR)) : null;
    const bodyHpf = new BiquadState(designHighpass(200, TARGET_SR));
    const bodyLpf = new BiquadState(designLowpass(3500, TARGET_SR));

    // V6 Tone Match EQ (capped if lossy MR) + 1st-order ADAA state
    const presDb = clamp((clarityNorm - 0.15) * 2.8, 0, 2.5);
    const airDb = beatSpectralLossy ? 0.0 : clamp(clarityNorm * 1.8, 0, 1.8);
    const presEqL = new BiquadState(designPeaking(3400, presDb, 1.2, TARGET_SR));
    const presEqR = vR ? new BiquadState(designPeaking(3400, presDb, 1.2, TARGET_SR)) : null;
    const airEqL = new BiquadState(designHighshelf(10500, airDb, 0.7, TARGET_SR));
    const airEqR = vR ? new BiquadState(designHighshelf(10500, airDb, 0.7, TARGET_SR)) : null;

    let adaaPrevL = 0;
    let adaaPrevR = 0;
    const adaaBias = 0.08;
    const adaaDrive = 1.2 + compNorm * 0.45;
    const tanhBias = Math.tanh(adaaBias);
    const evalTanhAntideriv = (x) => {
      const xb = x + adaaBias;
      return Math.abs(xb) + Math.log(1 + Math.exp(-2 * Math.abs(xb))) - Math.LN2 - x * tanhBias;
    };
    const evalTanh = (x) => Math.tanh(x + adaaBias) - tanhBias;

    // V7 DVN Stereo Plate + Slapback Delay
    const { irL, irR } = generateDarkVelvetPlateIr(TARGET_SR, profile.preDelayMs, 1.45);
    const convolver = revNorm > 0.01 ? new PartitionedStereoConvolver(irL, irR, 2048) : null;
    const slapMaxL = Math.round(0.075 * TARGET_SR);
    const slapMaxR = Math.round(0.105 * TARGET_SR);
    const slapRingL = new Float32Array(slapMaxL + 1);
    const slapRingR = new Float32Array(slapMaxR + 1);
    let slapPtrL = 0;
    let slapPtrR = 0;
    const slapHpfL = new BiquadState(designHighpass(400, TARGET_SR));
    const slapLpfL = new BiquadState(designLowpass(3500, TARGET_SR));
    const slapHpfR = new BiquadState(designHighpass(400, TARGET_SR));
    const slapLpfR = new BiquadState(designLowpass(3500, TARGET_SR));
    const slapMixLin = dbToLinear(profile.slapGainDb) * (0.4 + 0.6 * revNorm);

    // B2 6-band Trackspacer Mid-only dynamic filterbank [500, 900, 1500, 2400, 3600, 5200 Hz]
    const pocketBandFreqs = [500, 900, 1500, 2400, 3600, 5200];
    const pocketDMax = pocketNorm * 4.0;
    const pocketBands = pocketBandFreqs.map((fc) => ({
      fc,
      vBpf: new BiquadState(designBpf0Peak(fc, 1.6, -Math.max(1.0, pocketDMax), TARGET_SR)),
      bBpf: new BiquadState(designBpf0Peak(fc, 1.6, -Math.max(1.0, pocketDMax), TARGET_SR)),
      vEnv: 0,
      bEnv: 0,
      tailG: 1,
    }));

    // M2 Glue sidechain HPF 120 Hz + envelope
    const glueScHpf = new BiquadState(designHighpass(120, TARGET_SR));

    // Envelope states preserved across 5s chunks
    let envExp = 0;
    let holdExp = 0;
    let envMud = 0;
    let envRider = 0;
    let envRiderGain = 0;
    let envFet = 0;
    let envOptoFast = 0;
    let envOptoSlow = 0;
    let envSib = 0;
    let envBody = 0;
    let envRevDuck = 0;
    let envGlue = 0;

    // Accumulators for metrics & handoff
    const fetGrSum = { val: 0, cnt: 0 };
    const optoGrSum = { val: 0, cnt: 0 };
    const deEssP10 = [];
    const glueGrSum = { val: 0, cnt: 0 };

    // 1-pole block coefficient builder
    const coef = (ms) => Math.exp(-CTRL_HOP / Math.max(1e-6, (ms * 1e-3) * TARGET_SR));
    const aExpAtt = coef(5), aExpRel = coef(110);
    const aMudAtt = coef(10), aMudRel = coef(75);
    const aRideFol = coef(300), aRideAtt = coef(180), aRideRel = coef(320);
    const aFetAtt = coef(1.5), aFetRel = coef(45);
    const aOptoAtt = coef(12), aOptoFast = coef(60), aOptoSlow = coef(650);
    const aSibAtt = coef(1.5), aSibRel = coef(35);
    const aBodyAtt = coef(5), aBodyRel = coef(60);
    const aRevDuckAtt = coef(8), aRevDuckRel = coef(180);
    const aPocketAtt = coef(8), aPocketRel = coef(95);
    const aGlueAtt = coef(28), aGlueRel = coef(120);

    // Pre-pass dry auto gain + user vocal balance
    const userBalDb = Number(settings.vocalBalanceDb || 0);
    const rawAutoVocalLin = dbToLinear(autoVocalGainDb);
    // Estimate makeup gain cleanly from compNorm + preset
    const estCompMakeupDb = applyProcessing ? compNorm * 2.2 : 0;
    const totalVocalGainLin = dbToLinear(autoVocalGainDb + userBalDb + estCompMakeupDb);

    // Keep chunk PCM outputs (in preview mode, also keep Float32 arrays for exact LUFS matching)
    const pcmChunks = [];
    const previewL = targetMode === 'preview' ? new Float32Array(totalSamples) : null;
    const previewR = targetMode === 'preview' ? new Float32Array(totalSamples) : null;

    const targetCeilingLin = dbToLinear(targetMode === 'full_mastering' ? -3.0 : -1.0);
    const revWetScale = revNorm * 0.34;
    const makeupActiveThreshold = vStats.freezeDb;

    for (let offset = 0; offset < totalSamples; offset += CHUNK_FRAMES) {
      const len = Math.min(CHUNK_FRAMES, totalSamples - offset);
      const absStart = startSample + offset;

      // Populate vocal + beat chunk slices
      for (let i = 0; i < len; i += 1) {
        const gIdx = absStart + i;
        const bValL = gIdx < bResL.length ? bResL[gIdx] : 0;
        const bValR = gIdx < bResR.length ? bResR[gIdx] : 0;
        bufBL[i] = bValL * (applyProcessing ? beatPreTrimLin : beatPreTrimLin);
        bufBR[i] = bValR * (applyProcessing ? beatPreTrimLin : beatPreTrimLin);

        const vIdx = gIdx - syncSamples;
        if (vIdx >= 0 && vIdx < vL.length) {
          bufV[i] = vL[vIdx];
          if (bufV_R && vR) bufV_R[i] = vR[vIdx];
        } else {
          bufV[i] = 0;
          if (bufV_R) bufV_R[i] = 0;
        }
      }

      if (!applyProcessing) {
        // Before Reference: beat trimmed to <= -14 LUFS + auto gain matched vocal (0 DSP tricks)
        for (let i = 0; i < len; i += 1) {
          const vl = bufV[i] * rawAutoVocalLin;
          const vr = (bufV_R ? bufV_R[i] : bufV[i]) * rawAutoVocalLin;
          let outL = (bufBL[i] + vl) * 0.85;
          let outR = (bufBR[i] + vr) * 0.85;
          const pk = Math.max(Math.abs(outL), Math.abs(outR));
          if (pk > targetCeilingLin) {
            const sc = targetCeilingLin / pk;
            outL *= sc;
            outR *= sc;
          }
          bufBL[i] = outL;
          bufBR[i] = outR;
        }
      } else {
        // ---- FULL 7-STAGE VOCAL DSP ----
        // V2 pre-filter: HPF + Mud split + Room resonance
        vHpfL.processInto(bufV, bufV, len);
        if (vHpfR && bufV_R) vHpfR.processInto(bufV_R, bufV_R, len);

        // Build vocal Mid reference before dynamic processing
        for (let i = 0; i < len; i += 1) {
          bufVMid[i] = bufV_R ? 0.5 * (bufV[i] + bufV_R[i]) : bufV[i];
        }

        // Control-rate blocks (hop = 64) for V1, V2-mud/room, V3 rider, V4 2-stage comp, V5 de-esser
        for (let bStart = 0; bStart < len; bStart += CTRL_HOP) {
          const bEnd = Math.min(len, bStart + CTRL_HOP);
          const bLen = bEnd - bStart;
          let sq = 0;
          let pk = 0;
          for (let i = bStart; i < bEnd; i += 1) {
            const s = bufVMid[i];
            sq += s * s;
            const a = Math.abs(s);
            if (a > pk) pk = a;
          }
          const rms = Math.sqrt(sq / bLen + 1e-18);

          // V1: Soft Expander (2.2:1, max -12 dB)
          envExp = rms > envExp ? aExpAtt * envExp + (1 - aExpAtt) * rms : aExpRel * envExp + (1 - aExpRel) * rms;
          const expDb = linearToDb(envExp);
          let expGainDb = 0;
          if (expDb < vStats.gateDb) {
            if (holdExp > 0) {
              holdExp -= bLen;
            } else {
              expGainDb = Math.max(-12.0, 0.55 * (expDb - vStats.gateDb));
            }
          } else {
            holdExp = Math.round(0.035 * TARGET_SR);
          }

          // V3: Freeze Vocal Rider (frozen to 0 dB in noise/breath gap)
          envRider = aRideFol * envRider + (1 - aRideFol) * rms;
          const rideLvlDb = linearToDb(envRider);
          const rideTargetDb =
            rideLvlDb > vStats.freezeDb
              ? clamp(0.65 * (vStats.lTarget - rideLvlDb), -7.0, 6.0)
              : 0.0;
          const rideCoef = rideTargetDb > envRiderGain ? aRideAtt : aRideRel;
          envRiderGain = rideCoef * envRiderGain + (1 - rideCoef) * rideTargetDb;

          // V4 Stage 1: Fast 1176 FET Peak Catcher
          const detFet = 0.65 * pk + 0.35 * rms;
          envFet = detFet > envFet ? aFetAtt * envFet + (1 - aFetAtt) * detFet : aFetRel * envFet + (1 - aFetRel) * detFet;
          const fetInDb = linearToDb(envFet) + expGainDb + envRiderGain;
          const fetEffRatio = 1 + (profile.fetRatio - 1) * (0.5 + 0.5 * compNorm);
          let grFet = 0;
          const overF = fetInDb - vStats.tFet;
          if (overF > -2.0) {
            const slopeF = 1 - 1 / fetEffRatio;
            grFet = overF < 2.0 ? -slopeF * ((overF + 2.0) * (overF + 2.0)) / 8.0 : -slopeF * overF;
            grFet = Math.max(-6.0, grFet);
          }
          if (rideLvlDb > makeupActiveThreshold) {
            fetGrSum.val += grFet;
            fetGrSum.cnt += 1;
          }

          // V4 Stage 2: LA-2A Dual-Release Opto Leveler
          envOptoFast =
            rms > envOptoFast ? aOptoAtt * envOptoFast + (1 - aOptoAtt) * rms : aOptoFast * envOptoFast + (1 - aOptoFast) * rms;
          envOptoSlow =
            rms > envOptoSlow ? aOptoAtt * envOptoSlow + (1 - aOptoAtt) * rms : aOptoSlow * envOptoSlow + (1 - aOptoSlow) * rms;
          const optoInDb = linearToDb(0.55 * envOptoFast + 0.45 * envOptoSlow) + expGainDb + envRiderGain + grFet;
          const optoEffRatio = 1 + (profile.optoRatio - 1) * (0.5 + 0.5 * compNorm);
          let grOpto = 0;
          const overO = optoInDb - vStats.tOpto;
          if (overO > -3.0) {
            const slopeO = 1 - 1 / optoEffRatio;
            grOpto = overO < 3.0 ? -slopeO * ((overO + 3.0) * (overO + 3.0)) / 12.0 : -slopeO * overO;
            grOpto = Math.max(-5.5, grOpto);
          }
          if (rideLvlDb > makeupActiveThreshold) {
            optoGrSum.val += grOpto;
            optoGrSum.cnt += 1;
          }

          const totalBlockGainLin = dbToLinear(expGainDb + envRiderGain + grFet + grOpto) * totalVocalGainLin;

          // Apply V1+V3+V4 gain & V2 mud/room cuts sample-by-sample cleanly
          for (let i = bStart; i < bEnd; i += 1) {
            // Dynamic 260Hz mud suppression proportional to mud detector
            const mudS = vMudL.processSample(bufV[i]);
            envMud = Math.abs(mudS) > envMud ? aMudAtt * envMud + (1 - aMudAtt) * Math.abs(mudS) : aMudRel * envMud + (1 - aMudRel) * Math.abs(mudS);
            const mudRatio = envMud > 1e-4 ? clamp((linearToDb(envMud) + 32) / 14, 0, 1) : 0;
            const mudScale = dbToLinear(mudMaxCutDb * mudRatio) - 1;
            let sL = bufV[i] + mudScale * mudS;
            for (const nf of notchFilters) {
              const nS = nf.stL.processSample(sL);
              nf.env = 0.992 * nf.env + 0.008 * Math.abs(nS);
              const nRat = clamp((linearToDb(nf.env) + 34) / 14, 0, 1);
              sL += (dbToLinear(-3.5 * nRat) - 1) * nS;
            }
            bufV[i] = sL * totalBlockGainLin;

            if (bufV_R && vMudR) {
              const mudSR = vMudR.processSample(bufV_R[i]);
              let sR = bufV_R[i] + mudScale * mudSR;
              for (const nf of notchFilters) {
                if (nf.stR) {
                  const nSR = nf.stR.processSample(sR);
                  const nRat = clamp((linearToDb(nf.env) + 34) / 14, 0, 1);
                  sR += (dbToLinear(-3.5 * nRat) - 1) * nSR;
                }
              }
              bufV_R[i] = sR * totalBlockGainLin;
            }
          }
        }

        // V5: Broadband-to-Sibilance Ratio De-Esser (6 kHz BPF0 vs 200-3500 Hz vowel body)
        for (let bStart = 0; bStart < len; bStart += CTRL_HOP) {
          const bEnd = Math.min(len, bStart + CTRL_HOP);
          const bLen = bEnd - bStart;
          let sibSq = 0;
          let bodySq = 0;
          for (let i = bStart; i < bEnd; i += 1) {
            const vm = bufV_R ? 0.5 * (bufV[i] + bufV_R[i]) : bufV[i];
            const sibVal = sibBpfL.processSample(bufV[i]);
            bufScratch[i] = sibVal;
            const bodyVal = bodyLpf.processSample(bodyHpf.processSample(vm));
            sibSq += sibVal * sibVal;
            bodySq += bodyVal * bodyVal;
          }
          const sibRms = Math.sqrt(sibSq / bLen + 1e-18);
          const bodyRms = Math.sqrt(bodySq / bLen + 1e-18);
          envSib = sibRms > envSib ? aSibAtt * envSib + (1 - aSibAtt) * sibRms : aSibRel * envSib + (1 - aSibRel) * sibRms;
          envBody = bodyRms > envBody ? aBodyAtt * envBody + (1 - aBodyAtt) * bodyRms : aBodyRel * envBody + (1 - aBodyRel) * bodyRms;

          const sibDb = linearToDb(envSib);
          const bodyDb = linearToDb(envBody);
          const rSibDb = sibDb - bodyDb;
          let grDsDb = 0;
          if (sibDb > -45.0 && deEssNorm > 0.01 && rSibDb > deEssThreshRatio) {
            grDsDb = Math.max(deEssMaxCut, -0.75 * (rSibDb - deEssThreshRatio));
          }
          if (sibDb > -45.0) deEssP10.push(grDsDb);

          const dsScale = dbToLinear(grDsDb) - 1;
          for (let i = bStart; i < bEnd; i += 1) {
            bufV[i] += dsScale * bufScratch[i];
            if (bufV_R && sibBpfR) {
              const sibR = sibBpfR.processSample(bufV_R[i]);
              bufV_R[i] += dsScale * sibR;
            }
          }
        }

        // V6: Tone match EQ + 1st-order ADAA asymmetric saturation (14% parallel blend)
        presEqL.processInto(bufV, bufV, len);
        airEqL.processInto(bufV, bufV, len);
        for (let i = 0; i < len; i += 1) {
          const x = bufV[i] * adaaDrive;
          const dx = x - adaaPrevL;
          const sat =
            Math.abs(dx) > 1e-5
              ? (evalTanhAntideriv(x) - evalTanhAntideriv(adaaPrevL)) / dx
              : evalTanh(0.5 * (x + adaaPrevL));
          adaaPrevL = x;
          bufVSat[i] = 0.86 * bufV[i] + 0.14 * (sat / adaaDrive);
          bufV[i] = bufVSat[i];
        }
        if (bufV_R && presEqR && airEqR) {
          presEqR.processInto(bufV_R, bufV_R, len);
          airEqR.processInto(bufV_R, bufV_R, len);
          for (let i = 0; i < len; i += 1) {
            const x = bufV_R[i] * adaaDrive;
            const dx = x - adaaPrevR;
            const sat =
              Math.abs(dx) > 1e-5
                ? (evalTanhAntideriv(x) - evalTanhAntideriv(adaaPrevR)) / dx
                : evalTanh(0.5 * (x + adaaPrevR));
            adaaPrevR = x;
            bufV_R[i] = 0.86 * bufV_R[i] + 0.14 * (sat / adaaDrive);
          }
        }

        // Prepare dry Mid signal for sidechain (B2 Beat Ducking + V7 Reverb Ducking)
        for (let i = 0; i < len; i += 1) {
          bufDryMid[i] = bufV_R ? 0.5 * (bufV[i] + bufV_R[i]) : bufV[i];
        }

        // V7: DVN Stereo Plate Convolver (fed post-de-esser dry Mid) + Vocal Ducking
        if (convolver) {
          bufRevL.fill(0);
          bufRevR.fill(0);
          convolver.processChunk(bufDryMid, bufRevL, bufRevR, len);
        } else {
          bufRevL.fill(0);
          bufRevR.fill(0);
        }

        // ---- B2: 6-BAND TRACKSPACER MID-ONLY DYNAMIC SIDECHAIN DUCKING ----
        for (let i = 0; i < len; i += 1) {
          bufBMid[i] = 0.5 * (bufBL[i] + bufBR[i]);
          bufBSide[i] = 0.5 * (bufBL[i] - bufBR[i]);
        }

        if (pocketDMax > 0.05) {
          for (const band of pocketBands) {
            band.vBpf.processInto(bufDryMid, bufScratch, len);
            band.bBpf.processInto(bufBMid, bufVMid, len); // reuse bufVMid as beat band temp buffer
            for (let bStart = 0; bStart < len; bStart += CTRL_HOP) {
              const bEnd = Math.min(len, bStart + CTRL_HOP);
              const bLen = bEnd - bStart;
              let vSq = 0;
              let bSq = 0;
              for (let i = bStart; i < bEnd; i += 1) {
                vSq += bufScratch[i] * bufScratch[i];
                bSq += bufVMid[i] * bufVMid[i];
              }
              const vR = Math.sqrt(vSq / bLen + 1e-18);
              const bR = Math.sqrt(bSq / bLen + 1e-18);
              band.vEnv = vR > band.vEnv ? aPocketAtt * band.vEnv + (1 - aPocketAtt) * vR : aPocketRel * band.vEnv + (1 - aPocketRel) * vR;
              band.bEnv = bR > band.bEnv ? aPocketAtt * band.bEnv + (1 - aPocketAtt) * bR : aPocketRel * band.bEnv + (1 - aPocketRel) * bR;

              const evDb = linearToDb(band.vEnv);
              const ebDb = linearToDb(band.bEnv);
              // Cross-adaptive: only ducks when vocal is present (> -42 dBFS) and beat overlaps
              const u = clamp((evDb + 42.0) / 18.0, 0, 1) * clamp((ebDb - (evDb - 18.0)) / 15.0, 0, 1);
              const targetG = dbToLinear(-pocketDMax * u);
              const prevG = band.tailG;
              const invB = 1 / bLen;
              for (let i = bStart; i < bEnd; i += 1) {
                const g = prevG + (targetG - prevG) * ((i - bStart + 1) * invB);
                bufBMid[i] += (g - 1) * bufVMid[i];
              }
              band.tailG = targetG;
            }
          }
        }

        // ---- M2: SUM VOCAL (DRY + DUCKED PLATE + SLAPBACK) + DUCKED BEAT -> SC-HPF BUS GLUE ----
        for (let bStart = 0; bStart < len; bStart += CTRL_HOP) {
          const bEnd = Math.min(len, bStart + CTRL_HOP);
          const bLen = bEnd - bStart;
          let drySq = 0;
          for (let i = bStart; i < bEnd; i += 1) drySq += bufDryMid[i] * bufDryMid[i];
          const dryRms = Math.sqrt(drySq / bLen + 1e-18);
          envRevDuck =
            dryRms > envRevDuck
              ? aRevDuckAtt * envRevDuck + (1 - aRevDuckAtt) * dryRms
              : aRevDuckRel * envRevDuck + (1 - aRevDuckRel) * dryRms;
          const revDuckLin = dbToLinear(-4.5 * clamp((linearToDb(envRevDuck) + 32) / 16, 0, 1));

          // Sum Beat + Vocal into bufBL / bufBR
          let scGlueSq = 0;
          for (let i = bStart; i < bEnd; i += 1) {
            const bm = bufBMid[i];
            const bs = bufBSide[i];
            const dryL = bufV[i];
            const dryR = bufV_R ? bufV_R[i] : dryL;

            // Stereo slapback delay (400 Hz HPF + 3.5 kHz LPF)
            const slapLOut = slapLpfL.processSample(slapHpfL.processSample(slapRingL[slapPtrL]));
            const slapROut = slapLpfR.processSample(slapHpfR.processSample(slapRingR[slapPtrR]));
            slapRingL[slapPtrL] = dryL;
            slapRingR[slapPtrR] = dryR;
            slapPtrL = (slapPtrL + 1) % slapRingL.length;
            slapPtrR = (slapPtrR + 1) % slapRingR.length;

            const sL = bm + bs + dryL + bufRevL[i] * revWetScale * revDuckLin + slapLOut * slapMixLin;
            const sR = bm - bs + dryR + bufRevR[i] * revWetScale * revDuckLin + slapROut * slapMixLin;
            bufBL[i] = sL;
            bufBR[i] = sR;

            const scVal = glueScHpf.processSample(0.5 * (sL + sR));
            scGlueSq += scVal * scVal;
          }

          // Gentle Bus Glue Compressor (1.6:1, thresh -15 dBFS, max GR -1.5 dB)
          const glueRms = Math.sqrt(scGlueSq / bLen + 1e-18);
          envGlue =
            glueRms > envGlue
              ? aGlueAtt * envGlue + (1 - aGlueAtt) * glueRms
              : aGlueRel * envGlue + (1 - aGlueRel) * glueRms;
          const glueDb = linearToDb(envGlue);
          let grGlue = 0;
          const overG = glueDb - (-15.0);
          if (overG > -3.0) {
            const sl = 1 - 1 / 1.6;
            grGlue = overG < 3.0 ? -sl * ((overG + 3.0) * (overG + 3.0)) / 12.0 : -sl * overG;
            grGlue = Math.max(-1.5, grGlue);
          }
          glueGrSum.val += grGlue;
          glueGrSum.cnt += 1;
          const glueGain = dbToLinear(grGlue);

          for (let i = bStart; i < bEnd; i += 1) {
            let outL = bufBL[i] * glueGain;
            let outR = bufBR[i] * glueGain;
            // Transparent soft safety ceiling (-1.0 dBFS download, -3.0 dBFS pre-master)
            const pk = Math.max(Math.abs(outL), Math.abs(outR));
            if (pk > targetCeilingLin) {
              const sc = targetCeilingLin / pk;
              outL *= sc;
              outR *= sc;
            }
            bufBL[i] = outL;
            bufBR[i] = outR;
          }
        }
      }

      if (previewL && previewR) {
        previewL.set(bufBL.subarray(0, len), offset);
        previewR.set(bufBR.subarray(0, len), offset);
      } else {
        pcmChunks.push(
          outputBitDepth === 24
            ? appendPcm24Chunk(bufBL, bufBR, len, 1.0)
            : appendPcm16ChunkWithTpdf(bufBL, bufBR, len, 1.0),
        );
      }

      if (targetMode !== 'preview') {
        const pct = 20 + Math.round(((offset + len) / totalSamples) * 70);
        onProgress?.({ pct, stage: '5초 청크 정밀 2트랙 믹싱 렌더링 중...' });
      }
    }

    const deEssSorted = [...deEssP10].sort((a, b) => a - b);
    const deEssP10Val = deEssSorted.length ? deEssSorted[Math.floor(0.1 * (deEssSorted.length - 1))] : 0;
    const meanFetGr = fetGrSum.cnt ? fetGrSum.val / fetGrSum.cnt : 0;
    const meanOptoGr = optoGrSum.cnt ? optoGrSum.val / optoGrSum.cnt : 0;
    const meanGlueGr = glueGrSum.cnt ? glueGrSum.val / glueGrSum.cnt : 0;

    if (previewL && previewR) {
      return {
        previewL,
        previewR,
        totalSamples,
        stats: { meanFetGr, meanOptoGr, deEssP10Val, meanGlueGr },
      };
    }

    const header = buildWavHeader(totalSamples, TARGET_SR, 2, outputBitDepth);
    const wavBlob = new Blob([header, ...pcmChunks], { type: 'audio/wav' });
    return {
      wavBlob,
      totalSamples,
      bitDepth: outputBitDepth,
      stats: { meanFetGr, meanOptoGr, deEssP10Val, meanGlueGr },
    };
  };

  // Build readable Korean summary of DSP actions applied
  const totalVocalMove = Math.round((autoVocalGainDb + Number(settings.vocalBalanceDb || 0)) * 10) / 10;
  const summaryActions = [
    `K-가중(BS.1770-4) 자동 보컬·비트 밸런스 정렬 (보컬 ${totalVocalMove >= 0 ? '+' : ''}${totalVocalMove} dB${beatPreTrimDb < -0.1 ? ` · 비트 헤드룸 ${beatPreTrimDb} dB 프리트림` : ''})`,
    `홈레코딩 보컬 클린업: 소프트 익스팬더 · 프리즈 보컬 라이더 · 1176 FET+LA-2A 2단 컴프`,
    `한국어 특화 6 kHz/모음 비율 디에서 (${Math.round(settings.deEss ?? 45)}%) + 1차 ADAA 아날로그 밀도 보정`,
    `Trackspacer 스타일 6밴드(500~5.2kHz) 보컬 연동 비트 Mid 동적 사이드체인 포켓 (${Math.round(settings.beatPocket)}%)`,
    `DVN 애비로드 덕킹 플레이트 리버브(${Math.round(settings.reverb)}%) & 미세 스테레오 슬랩백 블렌딩`,
  ];
  if (vNorm.oneSidedFixed) summaryActions.unshift('편측 스테레오 마이크 자동 감지 → 정중앙 모노 보컬 복원');
  if (vNorm.polarityFixed) summaryActions.unshift('보컬 역위상 자동 감지 → 위상 반전 교정 완료');
  if (vStats.roomNotches.length > 0) {
    summaryActions.push(`방 공명 지속 피크(${vStats.roomNotches.map((h) => `${h}Hz`).join('·')}) 동적 노치 억제`);
  }
  if (beatSpectralLossy) {
    summaryActions.push(`손실/대역폭 제한 비트(${Math.round(beatOnsetHz)}Hz 컷오프) 감지 → 고역 에어 부스트 자동 잠금`);
  }

  // ---- FULL MODES ('full_download' | 'full_mastering') ----
  if (mode === 'full' || mode === 'full_download' || mode === 'full_mastering') {
    const targetMode = mode === 'full_mastering' ? 'full_mastering' : 'full_download';
    const res = runChunkedMix({
      startSec: 0,
      durationSec: totalDurSec,
      applyProcessing: true,
      targetMode,
    });
    onProgress?.({ pct: 100, stage: `${res.bitDepth}-bit WAV 조립 완료` });

    const clarityNorm = clamp(settings.clarity, 0, 100) / 100;
    const mixHandoff = {
      already_mixed: true,
      flow: '2track',
      source_is_lossy: beatSpectralLossy,
      beat_cutoff_hz: beatOnsetHz,
      bypassed_mix_output_limiter: targetMode === 'full_mastering',
      applied_filters: {
        // HPF was only applied to the vocal stem; leave mid/side master HPF open so mastering can clean beat subsonic/sub-mono
        mid_hpf_hz: 0.0,
        side_hpf_hz: 0.0,
        vocal_hpf_hz: Number(settings.hpfHz || 90),
      },
      realized_spectral_deltas_db: {
        mud_200_360_mean_db: Math.round(-(0.6 + clarityNorm * 1.9) * 0.5 * 100) / 100,
        presence_mid_static_db: Math.round(clamp((clarityNorm - 0.15) * 2.8, 0, 2.5) * 0.6 * 100) / 100,
        harsh_cut_p10_db: Math.round(res.stats.deEssP10Val * 0.5 * 100) / 100,
        air_mid_db: beatSpectralLossy ? 0.0 : Math.round(clamp(clarityNorm * 1.8, 0, 1.8) * 0.5 * 100) / 100,
        air_side_db: 0.0,
      },
      realized_dynamics: {
        bus_glue_gr_db: Math.round(res.stats.meanGlueGr * 100) / 100,
        transient_attack_boost_db: 0.0,
      },
    };

    return {
      wavBlob: res.wavBlob,
      durationSec: totalDurSec,
      mixHandoff,
      metrics: {
        autoVocalGainDb,
        vocalBalanceDb: Number(settings.vocalBalanceDb || 0),
        beatPreTrimDb,
        syncOffsetMs: Math.round(settings.syncOffsetMs || 0),
        peakCeilingDb: targetMode === 'full_mastering' ? -3.0 : -1.0,
        totalDurationSec: totalDurSec,
        bitDepth: res.bitDepth,
        oneSidedFixed: vNorm.oneSidedFixed,
        polarityFixed: vNorm.polarityFixed,
        beatSpectralLossy,
        beatOnsetHz,
        roomNotches: vStats.roomNotches,
        summaryActions,
      },
    };
  }

  // ---- SEQUENTIAL 30s LOUDNESS-MATCHED PREVIEW ----
  const chosenStart =
    previewStartSec !== null && Number.isFinite(Number(previewStartSec))
      ? clamp(previewStartSec, 0, Math.max(0, totalDurSec - 5))
      : findVocalActiveStartSec(
          { length: vL.length, sampleRate: TARGET_SR, channels: [vL] },
          totalDurSec,
          clipDurationSec
        );
  const actualClipDur = Math.min(clipDurationSec, Math.max(1, totalDurSec - chosenStart));

  onProgress?.({ pct: 35, stage: '원본 합본(Before) 30초 렌더링 중...' });
  const beforeRes = runChunkedMix({
    startSec: chosenStart,
    durationSec: actualClipDur,
    applyProcessing: false,
    targetMode: 'preview',
  });

  onProgress?.({ pct: 68, stage: '2트랙 7단계 AI 믹스(After) 30초 렌더링 중...' });
  const afterRes = runChunkedMix({
    startSec: chosenStart,
    durationSec: actualClipDur,
    applyProcessing: true,
    targetMode: 'preview',
  });

  const beforeLufs = computeKWeightedLufsFromChannels(beforeRes.previewL, beforeRes.previewR, TARGET_SR, {
    activeOnly: true,
    gateDbfs: -42,
  });
  const afterLufs = computeKWeightedLufsFromChannels(afterRes.previewL, afterRes.previewR, TARGET_SR, {
    activeOnly: true,
    gateDbfs: -42,
  });
  const matchGainDb = clamp(beforeLufs - afterLufs, -6, 6);

  const beforeBlob = encodeStereoWav16(
    { sampleRate: TARGET_SR, length: beforeRes.totalSamples, numberOfChannels: 2, channels: [beforeRes.previewL, beforeRes.previewR] },
    { targetCeilingDb: -1.0, gainAdjustDb: 0 }
  );
  const afterBlob = encodeStereoWav16(
    { sampleRate: TARGET_SR, length: afterRes.totalSamples, numberOfChannels: 2, channels: [afterRes.previewL, afterRes.previewR] },
    { targetCeilingDb: -1.0, gainAdjustDb: matchGainDb }
  );

  onProgress?.({ pct: 100, stage: '동일 음량 A/B 비교 준비 완료' });

  return {
    beforeBlob,
    afterBlob,
    clipDurationSec: actualClipDur,
    previewStartSec: chosenStart,
    summaryActions,
    metrics: {
      autoVocalGainDb,
      vocalBalanceDb: Number(settings.vocalBalanceDb || 0),
      beatPreTrimDb,
      syncOffsetMs: Math.round(settings.syncOffsetMs || 0),
      peakCeilingDb: -1.0,
      totalDurationSec: totalDurSec,
      previewStartSec: chosenStart,
      clipDurationSec: actualClipDur,
      beforeLufs,
      afterLufs: Math.round((afterLufs + matchGainDb) * 10) / 10,
      oneSidedFixed: vNorm.oneSidedFixed,
      polarityFixed: vNorm.polarityFixed,
      beatSpectralLossy,
      beatOnsetHz,
      roomNotches: vStats.roomNotches,
    },
  };
}
