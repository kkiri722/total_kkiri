/**
 * In-browser 2-track (Vocal + Beat/MR) Web Audio mixing engine.
 * Zero backend cost & zero audio upload — runs completely client-side via OfflineAudioContext.
 */

export const TWO_TRACK_PRESETS = {
  clean: {
    id: 'clean',
    ko: '팝 · 발라드',
    en: 'Pop · Ballad',
    subtitle: '자연스럽고 깔끔한 보컬 중심',
    settings: {
      vocalBalanceDb: 0,
      clarity: 55,
      beatPocket: 50,
      reverb: 28,
      compression: 45,
      deEss: 40,
      hpfHz: 90,
      syncOffsetMs: 0,
    },
  },
  hiphop: {
    id: 'hiphop',
    ko: '힙합 · R&B',
    en: 'Hip-Hop · R&B',
    subtitle: '단단한 보컬 펀치 & 비트 공간 확보',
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
    ko: '감성 · 몽환',
    en: 'Dreamy · Ambient',
    subtitle: '부드러운 에어 & 넓은 리버브 공간감',
    settings: {
      vocalBalanceDb: 0,
      clarity: 50,
      beatPocket: 55,
      reverb: 56,
      compression: 40,
      deEss: 45,
      hpfHz: 85,
      syncOffsetMs: 0,
    },
  },
};

function dbToLinear(db) {
  return Math.pow(10, Number(db || 0) / 20);
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, Number(val)));
}

/**
 * Compute gated active RMS in dBFS across channels using 100ms frames.
 */
export function computeActiveRmsDb(audioBuffer, gateDb = -42) {
  if (!audioBuffer || !audioBuffer.length || !audioBuffer.sampleRate) {
    return -60;
  }
  const numChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const length = audioBuffer.length;
  const sampleRate = audioBuffer.sampleRate;
  const frameSize = Math.max(1, Math.floor(sampleRate * 0.1));
  const gateThresholdSq = Math.pow(10, gateDb / 10);

  const channels = [];
  for (let c = 0; c < numChannels; c += 1) {
    channels.push(audioBuffer.getChannelData(c));
  }

  let activeEnergySum = 0;
  let activeFrames = 0;
  let totalEnergySum = 0;
  let totalSamples = 0;

  for (let start = 0; start < length; start += frameSize) {
    const end = Math.min(length, start + frameSize);
    const count = end - start;
    if (count <= 0) continue;

    let frameEnergy = 0;
    for (let c = 0; c < numChannels; c += 1) {
      const chData = channels[c];
      for (let i = start; i < end; i += 1) {
        const s = chData[i];
        frameEnergy += s * s;
      }
    }
    const meanSq = frameEnergy / (count * numChannels);
    totalEnergySum += meanSq * count;
    totalSamples += count;

    if (meanSq >= gateThresholdSq) {
      activeEnergySum += meanSq;
      activeFrames += 1;
    }
  }

  let targetMeanSq = 0;
  if (activeFrames > 0) {
    targetMeanSq = activeEnergySum / activeFrames;
  } else if (totalSamples > 0) {
    targetMeanSq = totalEnergySum / totalSamples;
  }

  if (targetMeanSq <= 1e-12) return -60;
  const rmsDb = 10 * Math.log10(targetMeanSq);
  return Math.round(clamp(rmsDb, -60, 0) * 10) / 10;
}

/**
 * Compute baseline gain to sit vocals cleanly above the beat (+1.5 dB target).
 */
export function computeAutoVocalGainDb(vocalRmsDb, beatRmsDb) {
  const raw = (Number(beatRmsDb) + 1.5) - Number(vocalRmsDb);
  const clamped = clamp(raw, -12, 14);
  return Math.round(clamped * 10) / 10;
}

/**
 * Find the clipDurSec window with highest vocal RMS energy so previews start on active vocals.
 */
export function findVocalActiveStartSec(vocalBuffer, totalDurSec, clipDurSec = 30) {
  const total = Number(totalDurSec || vocalBuffer?.duration || 0);
  if (!vocalBuffer || total <= clipDurSec + 0.5) return 0;

  const length = vocalBuffer.length || 0;
  const sr = vocalBuffer.sampleRate || 44100;
  if (!length || !sr) return 0;

  const numChannels = Math.max(1, vocalBuffer.numberOfChannels || 1);
  const ch0 = vocalBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? vocalBuffer.getChannelData(1) : ch0;

  const vocalDurSec = length / sr;
  if (vocalDurSec <= clipDurSec) return 0;

  // Build 1-second RMS energy bins for fast sliding window scan
  const totalBins = Math.max(1, Math.ceil(vocalDurSec));
  const binEnergy = new Float64Array(totalBins);
  for (let b = 0; b < totalBins; b += 1) {
    const start = b * sr;
    const end = Math.min(length, (b + 1) * sr);
    const n = end - start;
    if (n <= 0) continue;
    let sumSq = 0;
    for (let i = start; i < end; i += 1) {
      const s0 = ch0[i];
      const s1 = ch1[i];
      sumSq += (s0 * s0 + s1 * s1) * 0.5;
    }
    binEnergy[b] = sumSq / n;
  }

  const maxStart = Math.max(0, Math.floor(vocalDurSec - clipDurSec));
  const winBins = Math.max(1, Math.min(totalBins, Math.round(clipDurSec)));
  let bestStart = 0;
  let bestEnergy = -1;

  for (let s = 0; s <= maxStart; s += 2) {
    let winSum = 0;
    const endBin = Math.min(totalBins, s + winBins);
    for (let b = s; b < endBin; b += 1) {
      winSum += binEnergy[b];
    }
    if (winSum > bestEnergy) {
      bestEnergy = winSum;
      bestStart = s;
    }
  }

  return bestStart;
}

/**
 * Encode an AudioBuffer (or mock) to a 16-bit PCM stereo WAV Blob with peak safety ceiling.
 */
export function encodeStereoWav16(audioBuffer, { targetCeilingDb = -1.5, gainAdjustDb = 0 } = {}) {
  const sampleRate = audioBuffer.sampleRate || 44100;
  const length = audioBuffer.length || 0;
  const numChannels = Math.max(1, audioBuffer.numberOfChannels || 1);
  const ch0 = audioBuffer.getChannelData(0);
  const ch1 = numChannels > 1 ? audioBuffer.getChannelData(1) : ch0;

  let linearScale = dbToLinear(gainAdjustDb);
  let maxPeak = 0;
  for (let i = 0; i < length; i += 1) {
    const a0 = Math.abs(ch0[i]);
    const a1 = Math.abs(ch1[i]);
    if (a0 > maxPeak) maxPeak = a0;
    if (a1 > maxPeak) maxPeak = a1;
  }

  const ceilingLinear = dbToLinear(targetCeilingDb);
  if (maxPeak * linearScale > ceilingLinear && maxPeak > 1e-9) {
    linearScale = ceilingLinear / maxPeak;
  }

  const dataByteLength = length * 4;
  const buffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i += 1) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  // RIFF chunk descriptor
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeStr(8, 'WAVE');
  // fmt sub-chunk
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 2, true); // stereo
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true); // byte rate = sampleRate * 2ch * 2bytes
  view.setUint16(32, 4, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  // data sub-chunk
  writeStr(36, 'data');
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < length; i += 1) {
    const l = clamp(ch0[i] * linearScale, -1, 1);
    const r = clamp(ch1[i] * linearScale, -1, 1);
    view.setInt16(offset, l < 0 ? Math.round(l * 0x8000) : Math.round(l * 0x7fff), true);
    view.setInt16(offset + 2, r < 0 ? Math.round(r * 0x8000) : Math.round(r * 0x7fff), true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

export async function decodeAudioFile(file) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('이 브라우저는 Web Audio API를 지원하지 않습니다.');
  }
  const arrayBuffer = await file.arrayBuffer();
  const ctx = new AudioCtx();
  try {
    return await ctx.decodeAudioData(arrayBuffer);
  } finally {
    try {
      await ctx.close();
    } catch {
      /* ignore close errors */
    }
  }
}

export function createSyntheticReverbIR(ctx, durationSec = 1.6, decay = 2.6) {
  const sr = ctx.sampleRate || 44100;
  const length = Math.max(1, Math.floor(sr * durationSec));
  const preDelaySamples = Math.floor(sr * 0.022); // ~22ms pre-delay
  const ir = ctx.createBuffer(2, length, sr);

  for (let c = 0; c < 2; c += 1) {
    const data = ir.getChannelData(c);
    let prev = 0;
    for (let i = preDelaySamples; i < length; i += 1) {
      const progress = (i - preDelaySamples) / Math.max(1, length - preDelaySamples);
      const env = Math.pow(1 - progress, decay);
      const white = Math.random() * 2 - 1;
      // Gentle one-pole low-pass smoothing so the tail stays warm
      const smoothed = prev * 0.45 + white * 0.55;
      prev = smoothed;
      data[i] = smoothed * env * 0.55;
    }
  }
  return ir;
}

function buildSummaryActions({ settings, autoVocalGainDb }) {
  const actions = [];
  const totalVocalMove = Math.round((autoVocalGainDb + Number(settings.vocalBalanceDb || 0)) * 10) / 10;
  actions.push(
    `보컬·비트 기초 밸런스 자동 정렬 (보컬 기준 ${totalVocalMove >= 0 ? '+' : ''}${totalVocalMove} dB)`
  );
  actions.push(
    `보컬 ${Math.round(settings.hpfHz || 90)}Hz↓ 초저역 컷 및 저중역 먹먹함 정리 · 선명도 ${Math.round(
      settings.clarity ?? 55
    )}% 적용`
  );
  if (Number(settings.deEss ?? 0) > 0) {
    actions.push(`치찰음(ㅅ/ㅆ) 6.8kHz 완화 ${Math.round(settings.deEss)}% 적용`);
  }
  if (Number(settings.beatPocket ?? 0) > 0) {
    actions.push(`비트 중앙 보컬 자리 비우기(2.4kHz 포켓) ${Math.round(settings.beatPocket)}% 적용`);
  }
  if (Number(settings.reverb ?? 0) > 0) {
    actions.push(`보컬 공간감(프리딜레이 리버브) ${Math.round(settings.reverb)}% 블렌딩`);
  }
  if (Number(settings.syncOffsetMs || 0) !== 0) {
    const ms = Math.round(settings.syncOffsetMs);
    actions.push(`보컬 싱크 ${ms > 0 ? `+${ms}` : ms}ms 미세 정렬 반영`);
  }
  return actions;
}

/**
 * Render either a 30s Before/After loudness-matched preview or the full 2-track mix WAV.
 */
export async function renderTwoTrackMix({
  vocalBuffer,
  beatBuffer,
  settings: rawSettings = {},
  mode = 'preview',
  previewStartSec = null,
  clipDurationSec = 30,
}) {
  if (!vocalBuffer || !beatBuffer) {
    throw new Error('보컬과 비트 파일이 모두 필요합니다.');
  }

  const defaults = TWO_TRACK_PRESETS.clean.settings;
  const settings = {
    ...defaults,
    ...rawSettings,
  };

  const vocalRmsDb = computeActiveRmsDb(vocalBuffer);
  const beatRmsDb = computeActiveRmsDb(beatBuffer);
  const autoVocalGainDb = computeAutoVocalGainDb(vocalRmsDb, beatRmsDb);

  const syncOffsetSec = Number(settings.syncOffsetMs || 0) / 1000;
  const totalDur = Math.max(
    beatBuffer.duration || 0,
    (vocalBuffer.duration || 0) + Math.max(0, syncOffsetSec),
    1
  );
  const sampleRate = 44100;

  const renderUnifiedSegment = async ({ startSec, durationSec, applyProcessing }) => {
    const durClamped = Math.max(0.1, durationSec);
    const frameCount = Math.max(1, Math.ceil(durClamped * sampleRate));
    const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    if (!OfflineCtx) {
      throw new Error('이 브라우저는 OfflineAudioContext를 지원하지 않습니다.');
    }
    const ctx = new OfflineCtx(2, frameCount, sampleRate);

    let masterTarget = ctx.destination;
    if (applyProcessing) {
      const masterGlue = ctx.createDynamicsCompressor();
      masterGlue.threshold.value = -8;
      masterGlue.ratio.value = 2.0;
      masterGlue.attack.value = 0.015;
      masterGlue.release.value = 0.2;
      masterGlue.knee.value = 10;
      masterGlue.connect(ctx.destination);
      masterTarget = masterGlue;
    }

    if (startSec < (beatBuffer.duration || 0) - 0.01) {
      const beatSource = ctx.createBufferSource();
      beatSource.buffer = beatBuffer;
      const beatPlayDur = Math.min(durClamped, beatBuffer.duration - Math.max(0, startSec));

      if (!applyProcessing) {
        const beatRawGain = ctx.createGain();
        beatRawGain.gain.value = 0.85;
        beatSource.connect(beatRawGain);
        beatRawGain.connect(masterTarget);
      } else {
        const pocketEq = ctx.createBiquadFilter();
        pocketEq.type = 'peaking';
        pocketEq.frequency.value = 2400;
        pocketEq.Q.value = 1.05;
        pocketEq.gain.value = -(clamp(settings.beatPocket, 0, 100) / 100) * 3.8;

        const beatBus = ctx.createGain();
        beatBus.gain.value = 0.94;
        beatSource.connect(pocketEq);
        pocketEq.connect(beatBus);
        beatBus.connect(masterTarget);
      }

      if (beatPlayDur > 0.01) {
        beatSource.start(0, Math.max(0, startSec), beatPlayDur);
      }
    }

    const vocalOffset = startSec - syncOffsetSec;
    let vWhen = 0;
    let vOffset = 0;
    let vDur = 0;
    if (vocalOffset >= 0) {
      vWhen = 0;
      vOffset = vocalOffset;
      vDur = Math.max(0, Math.min(durClamped, vocalBuffer.duration - vOffset));
    } else {
      vWhen = -vocalOffset;
      vOffset = 0;
      vDur = Math.max(0, Math.min(durClamped - vWhen, vocalBuffer.duration));
    }

    if (vDur > 0.01 && vOffset < vocalBuffer.duration) {
      const vocalSource = ctx.createBufferSource();
      vocalSource.buffer = vocalBuffer;

      if (!applyProcessing) {
        const refGain = ctx.createGain();
        refGain.gain.value = dbToLinear(autoVocalGainDb) * 0.85;
        vocalSource.connect(refGain);
        refGain.connect(masterTarget);
      } else {
        const clarityNorm = clamp(settings.clarity, 0, 100) / 100;
        const deEssNorm = clamp(settings.deEss, 0, 100) / 100;
        const compNorm = clamp(settings.compression, 0, 100) / 100;
        const revNorm = clamp(settings.reverb, 0, 100) / 100;

        const hpf = ctx.createBiquadFilter();
        hpf.type = 'highpass';
        hpf.frequency.value = clamp(settings.hpfHz || 90, 50, 160);

        const mudCut = ctx.createBiquadFilter();
        mudCut.type = 'peaking';
        mudCut.frequency.value = 260;
        mudCut.Q.value = 1.1;
        mudCut.gain.value = -0.8 - clarityNorm * 2.4;

        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.value = 3400;
        presence.Q.value = 1.2;
        presence.gain.value = clarityNorm * 3.2;

        const air = ctx.createBiquadFilter();
        air.type = 'highshelf';
        air.frequency.value = 10500;
        air.gain.value = clarityNorm * 2.0;

        const deEss = ctx.createBiquadFilter();
        deEss.type = 'peaking';
        deEss.frequency.value = 6800;
        deEss.Q.value = 2.4;
        deEss.gain.value = -deEssNorm * 3.4;

        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -16 - compNorm * 10;
        comp.ratio.value = 2.0 + compNorm * 2.5;
        comp.attack.value = 0.008;
        comp.release.value = 0.16;
        comp.knee.value = 8;

        const vocalLevel = ctx.createGain();
        const makeupDb = compNorm * 1.8;
        vocalLevel.gain.value =
          dbToLinear(autoVocalGainDb + Number(settings.vocalBalanceDb || 0) + makeupDb) * 0.94;

        vocalSource.connect(hpf);
        hpf.connect(mudCut);
        mudCut.connect(presence);
        presence.connect(air);
        air.connect(deEss);
        deEss.connect(comp);
        comp.connect(vocalLevel);
        vocalLevel.connect(masterTarget);

        if (revNorm > 0.01) {
          const convolver = ctx.createConvolver();
          convolver.buffer = createSyntheticReverbIR(ctx, 1.6, 2.6);
          const wetGain = ctx.createGain();
          wetGain.gain.value = revNorm * 0.34;
          vocalLevel.connect(convolver);
          convolver.connect(wetGain);
          wetGain.connect(masterTarget);
        }
      }

      vocalSource.start(vWhen, vOffset, vDur);
    }

    return ctx.startRendering();
  };

  const summaryActions = buildSummaryActions({ settings, autoVocalGainDb });

  if (mode === 'full') {
    const fullBuf = await renderUnifiedSegment({
      startSec: 0,
      durationSec: totalDur,
      applyProcessing: true,
    });
    const wavBlob = encodeStereoWav16(fullBuf, { targetCeilingDb: -1.5 });
    return {
      wavBlob,
      durationSec: totalDur,
      metrics: {
        autoVocalGainDb,
        vocalBalanceDb: Number(settings.vocalBalanceDb || 0),
        syncOffsetMs: Math.round(settings.syncOffsetMs || 0),
        peakCeilingDb: -1.5,
        totalDurationSec: totalDur,
        summaryActions,
      },
    };
  }

  const chosenStart =
    previewStartSec !== null && Number.isFinite(Number(previewStartSec))
      ? clamp(previewStartSec, 0, Math.max(0, totalDur - 5))
      : findVocalActiveStartSec(vocalBuffer, totalDur, clipDurationSec);
  const actualClipDur = Math.min(clipDurationSec, Math.max(1, totalDur - chosenStart));

  const [beforeBuf, afterBuf] = await Promise.all([
    renderUnifiedSegment({ startSec: chosenStart, durationSec: actualClipDur, applyProcessing: false }),
    renderUnifiedSegment({ startSec: chosenStart, durationSec: actualClipDur, applyProcessing: true }),
  ]);

  const beforeRms = computeActiveRmsDb(beforeBuf);
  const afterRms = computeActiveRmsDb(afterBuf);
  const matchGainDb = clamp(beforeRms - afterRms, -6, 6);

  const beforeBlob = encodeStereoWav16(beforeBuf, { targetCeilingDb: -1.0 });
  const afterBlob = encodeStereoWav16(afterBuf, {
    targetCeilingDb: -1.0,
    gainAdjustDb: matchGainDb,
  });

  const beforeUrl = URL.createObjectURL(beforeBlob);
  const afterUrl = URL.createObjectURL(afterBlob);

  return {
    beforeUrl,
    afterUrl,
    clipDurationSec: actualClipDur,
    previewStartSec: chosenStart,
    summaryActions,
    metrics: {
      autoVocalGainDb,
      vocalBalanceDb: Number(settings.vocalBalanceDb || 0),
      syncOffsetMs: Math.round(settings.syncOffsetMs || 0),
      peakCeilingDb: -1.5,
      totalDurationSec: totalDur,
      previewStartSec: chosenStart,
      clipDurationSec: actualClipDur,
      beforeRmsDb: beforeRms,
      afterRmsDb: afterRms,
    },
  };
}
