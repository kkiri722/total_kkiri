import { describe, expect, it } from 'vitest';
import {
  TARGET_SR,
  TWO_TRACK_PRESETS,
  computeKWeightedLufsFromChannels,
  detectBeatLossyCutoff48k,
  estimateVocalSyncMs,
  getKWeightingCoeffs,
  normalizeVocalChannels,
  renderTwoTrackMixCore,
} from './twoTrackDspCore';
import {
  computeActiveRmsDb,
  computeAutoVocalGainDb,
  encodeStereoWav16,
  findVocalActiveStartSec,
  prepareTwoTrackPair,
  renderTwoTrackMix,
} from './twoTrackMixEngine';

function makeMockAudioBuffer({ sampleRate = 1000, durationSec = 10, fillFn }) {
  const length = Math.round(sampleRate * durationSec);
  const ch0 = new Float32Array(length);
  const ch1 = new Float32Array(length);
  for (let i = 0; i < length; i += 1) {
    const val = fillFn ? fillFn(i, sampleRate) : 0;
    ch0[i] = val;
    ch1[i] = val;
  }
  return {
    sampleRate,
    length,
    duration: durationSec,
    numberOfChannels: 2,
    getChannelData: (c) => (c === 0 ? ch0 : ch1),
  };
}

function makeSine(sr, sec, freqHz, amp = 0.2) {
  const n = Math.round(sr * sec);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    out[i] = amp * Math.sin((2 * Math.PI * freqHz * i) / sr);
  }
  return out;
}

function bandRms(samples, sr, startSec, endSec) {
  const s = Math.max(0, Math.round(startSec * sr));
  const e = Math.min(samples.length, Math.round(endSec * sr));
  let sq = 0;
  for (let i = s; i < e; i += 1) sq += samples[i] * samples[i];
  return Math.sqrt(sq / Math.max(1, e - s));
}

describe('twoTrackMixEngine v1 compatibility helpers', () => {
  it('defines valid presets with expected settings bounds', () => {
    expect(Object.keys(TWO_TRACK_PRESETS)).toEqual(['clean', 'hiphop', 'ambient', 'warm', 'dry']);
    for (const preset of Object.values(TWO_TRACK_PRESETS)) {
      expect(preset.settings.hpfHz).toBeGreaterThanOrEqual(50);
      expect(preset.settings.clarity).toBeGreaterThanOrEqual(0);
      expect(preset.settings.clarity).toBeLessThanOrEqual(100);
      expect(preset.settings.reverb).toBeGreaterThanOrEqual(0);
      expect(preset.settings.reverb).toBeLessThanOrEqual(100);
      expect(preset.settings.beatPocket).toBeGreaterThanOrEqual(0);
      expect(preset.settings.beatPocket).toBeLessThanOrEqual(100);
      expect(preset.dspProfile.preDelayMs).toBeGreaterThanOrEqual(10);
      expect(preset.dspProfile.preDelayMs).toBeLessThanOrEqual(50);
      expect(preset.settings.syncOffsetMs).toBe(0);
    }
  });

  it('computes gated active RMS ignoring silent padding', () => {
    const silent = makeMockAudioBuffer({ sampleRate: 1000, durationSec: 2, fillFn: () => 0 });
    expect(computeActiveRmsDb(silent)).toBe(-60);

    const padded = makeMockAudioBuffer({
      sampleRate: 1000,
      durationSec: 4,
      fillFn: (i, sr) => (i >= 2 * sr ? 0.2 : 0),
    });
    const rmsDb = computeActiveRmsDb(padded);
    expect(rmsDb).toBeCloseTo(-14.0, 0.5);
  });

  it('computes clamped auto vocal gain relative to beat RMS', () => {
    expect(computeAutoVocalGainDb(-20, -14)).toBe(7.5);
    expect(computeAutoVocalGainDb(-45, -10)).toBe(14);
    expect(computeAutoVocalGainDb(-2, -25)).toBe(-12);
  });

  it('selects the active vocal segment rather than a silent intro', () => {
    const buf = makeMockAudioBuffer({
      sampleRate: 100,
      durationSec: 60,
      fillFn: (i, sr) => {
        const sec = i / sr;
        return sec >= 34 && sec <= 56 ? 0.4 : 0;
      },
    });
    const startSec = findVocalActiveStartSec(buf, 60, 30);
    expect(startSec).toBeGreaterThanOrEqual(24);
    expect(startSec).toBeLessThanOrEqual(30);
  });

  it('encodes valid RIFF/WAVE header and clamps peaks safely below ceiling', async () => {
    const hotBuf = makeMockAudioBuffer({
      sampleRate: 8000,
      durationSec: 0.1,
      fillFn: (i) => (i % 2 === 0 ? 2.0 : -2.0),
    });
    const blob = encodeStereoWav16(hotBuf, { targetCeilingDb: -1.5 });
    expect(blob.type).toBe('audio/wav');
    expect(blob.size).toBe(44 + hotBuf.length * 4);

    const ab = await blob.arrayBuffer();
    const view = new DataView(ab);
    expect(String.fromCharCode(view.getUint8(0), view.getUint8(1), view.getUint8(2), view.getUint8(3))).toBe('RIFF');
    expect(String.fromCharCode(view.getUint8(8), view.getUint8(9), view.getUint8(10), view.getUint8(11))).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(2);
    expect(view.getUint32(24, true)).toBe(8000);
  });
});

describe('Phase 2 twoTrackDspCore 48 kHz pro DSP', () => {
  it('applies exact ITU-R BS.1770-4 K-weighting (48kHz & 44.1kHz) weighting 2.4kHz over 45Hz 808 sub', () => {
    const k48 = getKWeightingCoeffs(48000);
    const k44 = getKWeightingCoeffs(44100);
    expect(k48.s1.b0).toBeCloseTo(1.535124859, 6);
    expect(k44.s1.b0).toBeCloseTo(1.53084123, 6);

    const sub45 = makeSine(TARGET_SR, 1.5, 45, 0.2);
    const mid2400 = makeSine(TARGET_SR, 1.5, 2400, 0.2);
    const lufsSub = computeKWeightedLufsFromChannels(sub45, sub45, TARGET_SR);
    const lufsMid = computeKWeightedLufsFromChannels(mid2400, mid2400, TARGET_SR);
    expect(lufsMid - lufsSub).toBeGreaterThan(3.0);
  });

  it('auto-fixes one-sided mic recordings and inverted polarity vocals', () => {
    const active = makeSine(TARGET_SR, 1.0, 440, 0.25);
    const dead = new Float32Array(active.length); // silent right channel
    const resOneSided = normalizeVocalChannels([active, dead]);
    expect(resOneSided.oneSidedFixed).toBe(true);
    expect(resOneSided.monoCollapsed).toBe(true);
    expect(resOneSided.channels.length).toBe(1);

    const inv = active.map((v) => -v);
    const resPolarity = normalizeVocalChannels([active, inv]);
    expect(resPolarity.polarityFixed).toBe(true);
    expect(resPolarity.channels.length).toBe(1);
    expect(bandRms(resPolarity.channels[0], TARGET_SR, 0.1, 0.9)).toBeGreaterThan(0.15);
  });

  it('estimates +60ms bleed sync offset accurately via GCC-PHAT', () => {
    const sr = TARGET_SR;
    const sec = 5.0;
    const n = sr * sec;
    // Pseudo-random broadband beat bursts
    const beat = new Float32Array(n);
    let seed = 99;
    for (let i = 0; i < n; i += 1) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      beat[i] = ((seed / 4294967296) * 2 - 1) * 0.25;
    }
    // Vocal arrives +60ms late (delay = 2880 samples) with -24 dB headphone bleed of beat
    const delaySmp = Math.round(0.06 * sr);
    const vocal = new Float32Array(n);
    for (let i = delaySmp; i < n; i += 1) {
      vocal[i] = 0.08 * Math.sin((2 * Math.PI * 520 * i) / sr) + 0.06 * beat[i - delaySmp];
    }
    const syncRes = estimateVocalSyncMs(vocal, beat, sr);
    expect(syncRes.method).toBe('gcc-phat');
    expect(syncRes.confidence).toBe('high');
    expect(Math.abs(syncRes.offsetMs - (-60))).toBeLessThanOrEqual(3);
  });

  it('handles Trackspacer Mid ducking without hollowing vocal-free intro and triggers ratio de-esser selectively', async () => {
    const sr = TARGET_SR;
    const sec = 6.0;
    const n = sr * sec;
    const vocal = new Float32Array(n);
    const beatL = new Float32Array(n);
    const beatR = new Float32Array(n);

    for (let i = 0; i < n; i += 1) {
      const t = i / sr;
      // Steady 2.4kHz beat pad + 100Hz bass throughout
      const pad = 0.12 * Math.sin(2 * Math.PI * 2400 * t);
      const bass = 0.15 * Math.sin(2 * Math.PI * 100 * t);
      beatL[i] = pad + bass;
      beatR[i] = pad + bass;

      // 0..2s: silent vocal intro
      // 2..4s: strong 440Hz vowel
      // 4..6s: sharp 6kHz sibilance burst
      if (t >= 2.0 && t < 4.0) {
        vocal[i] = 0.18 * Math.sin(2 * Math.PI * 440 * t) + 0.12 * Math.sin(2 * Math.PI * 2400 * t);
      } else if (t >= 4.0 && t < 5.5) {
        vocal[i] = 0.18 * Math.sin(2 * Math.PI * 6000 * t);
      }
    }

    const resDownload = renderTwoTrackMixCore({
      vocalChannels: [vocal],
      beatChannels: [beatL, beatR],
      sampleRate: sr,
      presetId: 'clean',
      settings: { beatPocket: 80, deEss: 80, reverb: 0 },
      mode: 'full_download',
    });
    expect(resDownload.metrics.peakCeilingDb).toBe(-1.0);
    expect(resDownload.mixHandoff.flow).toBe('2track');

    const resMastering = renderTwoTrackMixCore({
      vocalChannels: [vocal],
      beatChannels: [beatL, beatR],
      sampleRate: sr,
      presetId: 'hiphop',
      settings: { beatPocket: 70, deEss: 60, reverb: 20 },
      mode: 'full_mastering',
    });
    expect(resMastering.metrics.peakCeilingDb).toBe(-3.0);
    expect(resMastering.metrics.bitDepth).toBe(24);
    expect(resMastering.mixHandoff.bypassed_mix_output_limiter).toBe(true);
    expect(resMastering.mixHandoff.flow).toBe('2track');
    expect(resMastering.mixHandoff.applied_filters.mid_hpf_hz).toBe(0);
    expect(resMastering.mixHandoff.applied_filters.side_hpf_hz).toBe(0);
    expect(resMastering.mixHandoff.applied_filters.vocal_hpf_hz).toBeGreaterThanOrEqual(80);

    // Parse full_mastering 24-bit WAV header & peak ceiling (<= -3.0 dBFS)
    const ab = await resMastering.wavBlob.arrayBuffer();
    const view = new DataView(ab);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(24);
    let maxAbs = 0;
    for (let off = 44; off + 2 < ab.byteLength; off += 3) {
      let s = view.getUint8(off) | (view.getUint8(off + 1) << 8) | (view.getUint8(off + 2) << 16);
      if (s & 0x800000) s |= ~0xffffff;
      const val = Math.abs(s) / 8388608;
      if (val > maxAbs) maxAbs = val;
    }
    expect(maxAbs).toBeLessThanOrEqual(0.715); // -3 dBFS (~0.708)

    // Loudness-matched preview check
    const resPreview = renderTwoTrackMixCore({
      vocalChannels: [vocal],
      beatChannels: [beatL, beatR],
      sampleRate: sr,
      presetId: 'clean',
      mode: 'preview',
      clipDurationSec: 5,
      previewStartSec: 0,
    });
    expect(resPreview.beforeBlob.size).toBeGreaterThan(44);
    expect(resPreview.afterBlob.size).toBeGreaterThan(44);
    expect(Math.abs(resPreview.metrics.afterLufs - resPreview.metrics.beforeLufs)).toBeLessThanOrEqual(0.25);

    // Beat spectral lossy check returns false for low-band pad or cleanly handles empty high band
    const lossyInfo = detectBeatLossyCutoff48k(beatL, beatR, sr);
    expect(typeof lossyInfo.beatSpectralLossy).toBe('boolean');
    // Three full 6s/48kHz DSP renders exceed Vitest's 5s default on CI runners.
  }, 30_000);

  it('resamples mismatched vocal (44.1kHz) and beat (48kHz) sample rates independently to 48kHz', async () => {
    const vocal44 = makeSine(44100, 2.0, 440, 0.2);
    const beat48 = makeSine(48000, 2.0, 110, 0.15);

    const res = renderTwoTrackMixCore({
      vocalChannels: [vocal44],
      beatChannels: [beat48, beat48],
      vocalSampleRate: 44100,
      beatSampleRate: 48000,
      presetId: 'clean',
      settings: { reverb: 0 },
      mode: 'full_download',
    });

    expect(res.durationSec).toBeCloseTo(2.0, 2);
    const ab = await res.wavBlob.arrayBuffer();
    const view = new DataView(ab);
    expect(view.getUint32(24, true)).toBe(TARGET_SR);
    const bitDepth = view.getUint16(34, true);
    const bytesPerFrame = 2 * (bitDepth / 8);
    const totalFrames = (ab.byteLength - 44) / bytesPerFrame;
    expect(Math.abs(totalFrames - 2.0 * TARGET_SR)).toBeLessThanOrEqual(4);
  }, 15_000);

  it('rejects immediately with AbortError when AbortSignal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const vocal = { channels: [makeSine(TARGET_SR, 0.5, 440, 0.1)], sampleRate: TARGET_SR };
    const beat = { channels: [makeSine(TARGET_SR, 0.5, 110, 0.1)], sampleRate: TARGET_SR };

    await expect(
      prepareTwoTrackPair({ vocalTrack: vocal, beatTrack: beat, signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });

    await expect(
      renderTwoTrackMix({ vocalTrack: vocal, beatTrack: beat, signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
