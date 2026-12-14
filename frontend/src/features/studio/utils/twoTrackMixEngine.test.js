import { describe, expect, it } from 'vitest';
import {
  TWO_TRACK_PRESETS,
  computeActiveRmsDb,
  computeAutoVocalGainDb,
  encodeStereoWav16,
  findVocalActiveStartSec,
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

describe('twoTrackMixEngine helpers', () => {
  it('defines valid presets with expected settings bounds', () => {
    expect(Object.keys(TWO_TRACK_PRESETS)).toEqual(['clean', 'hiphop', 'ambient']);
    for (const preset of Object.values(TWO_TRACK_PRESETS)) {
      expect(preset.settings.hpfHz).toBeGreaterThanOrEqual(50);
      expect(preset.settings.clarity).toBeGreaterThanOrEqual(0);
      expect(preset.settings.clarity).toBeLessThanOrEqual(100);
      expect(preset.settings.syncOffsetMs).toBe(0);
    }
  });

  it('computes gated active RMS ignoring silent padding', () => {
    const silent = makeMockAudioBuffer({ sampleRate: 1000, durationSec: 2, fillFn: () => 0 });
    expect(computeActiveRmsDb(silent)).toBe(-60);

    // 2s silent intro + 2s active tone at amplitude 0.2 (-14 dBFS RMS for square wave)
    const padded = makeMockAudioBuffer({
      sampleRate: 1000,
      durationSec: 4,
      fillFn: (i, sr) => (i >= 2 * sr ? 0.2 : 0),
    });
    const rmsDb = computeActiveRmsDb(padded);
    expect(rmsDb).toBeCloseTo(-14.0, 0.5);
  });

  it('computes clamped auto vocal gain relative to beat RMS', () => {
    // Beat -14 dB, Vocal -20 dB -> target (-14 + 1.5) - (-20) = +7.5 dB
    expect(computeAutoVocalGainDb(-20, -14)).toBe(7.5);
    // Extreme quiet vocal clamped at +14 dB
    expect(computeAutoVocalGainDb(-45, -10)).toBe(14);
    // Extreme loud vocal clamped at -12 dB
    expect(computeAutoVocalGainDb(-2, -25)).toBe(-12);
  });

  it('selects the active vocal segment rather than a silent intro', () => {
    // 60s track where vocals only appear between 34s and 56s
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

    const shortBuf = makeMockAudioBuffer({ sampleRate: 100, durationSec: 20, fillFn: () => 0.2 });
    expect(findVocalActiveStartSec(shortBuf, 20, 30)).toBe(0);
  });

  it('encodes valid RIFF/WAVE header and clamps peaks safely below ceiling', async () => {
    // Signal peaking at 2.0 (above 0 dBFS) should be scaled cleanly to -1.5 dBFS (~0.841)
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
    const header = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3)
    );
    const wave = String.fromCharCode(
      view.getUint8(8),
      view.getUint8(9),
      view.getUint8(10),
      view.getUint8(11)
    );
    expect(header).toBe('RIFF');
    expect(wave).toBe('WAVE');
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(8000);

    const firstSample = view.getInt16(44, true);
    const expectedCeilingInt = Math.round(Math.pow(10, -1.5 / 20) * 0x7fff);
    expect(Math.abs(firstSample - expectedCeilingInt)).toBeLessThanOrEqual(2);
  });
});
