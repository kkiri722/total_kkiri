/**
 * In-browser 2-track (Vocal + Beat/MR) Web Audio wrapper + Web Worker orchestrator.
 * Re-exports pure DSP helpers/presets from twoTrackDspCore.js and manages
 * singleton AudioContext decoding + transferable Web Worker lifecycle.
 */

import {
  TARGET_SR,
  TWO_TRACK_PRESETS,
  computeActiveRmsDb,
  computeAutoVocalGainDb,
  detectBeatLossyCutoff48k,
  encodeStereoWav16,
  estimateVocalSyncMs,
  findVocalActiveStartSec,
  normalizeVocalChannels,
  renderTwoTrackMixCore,
  resampleChannelTo48k,
} from './twoTrackDspCore';

export {
  TWO_TRACK_PRESETS,
  computeActiveRmsDb,
  computeAutoVocalGainDb,
  encodeStereoWav16,
  estimateVocalSyncMs,
  findVocalActiveStartSec,
};

let sharedAudioCtx = null;

function getSharedAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('이 브라우저는 Web Audio API를 지원하지 않습니다.');
  }
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

/**
 * Decode an uploaded audio File into lightweight PCM Float32Array channels
 * using a single shared AudioContext (respects iOS Safari's 4-AudioContext cap).
 * Releases the encoded ArrayBuffer & AudioBuffer immediately to minimize RAM.
 */
export async function decodeAudioFileToPcm(file, { isVocal = false } = {}) {
  const ctx = getSharedAudioContext();
  let arrayBuffer = await file.arrayBuffer();
  let decoded = await ctx.decodeAudioData(arrayBuffer);
  arrayBuffer = null; // allow immediate GC of compressed container bytes

  const srcSr = decoded.sampleRate || TARGET_SR;
  const duration = decoded.duration || (decoded.length / srcSr);
  const rawChannels = [];
  const chCount = Math.min(2, Math.max(1, decoded.numberOfChannels || 1));
  for (let c = 0; c < chCount; c += 1) {
    // Copy slice so decoded AudioBuffer can be GC'd independently
    rawChannels.push(new Float32Array(decoded.getChannelData(c)));
  }
  decoded = null;

  if (isVocal) {
    const norm = normalizeVocalChannels(rawChannels);
    return {
      channels: norm.channels,
      sampleRate: srcSr,
      duration,
      oneSidedFixed: norm.oneSidedFixed,
      polarityFixed: norm.polarityFixed,
      monoCollapsed: norm.monoCollapsed,
    };
  }

  return {
    channels: rawChannels,
    sampleRate: srcSr,
    duration,
    oneSidedFixed: false,
    polarityFixed: false,
    monoCollapsed: rawChannels.length === 1,
  };
}

// Keep legacy decodeAudioFile export for compatibility if any caller expects AudioBuffer
export async function decodeAudioFile(file) {
  const ctx = getSharedAudioContext();
  const arrayBuffer = await file.arrayBuffer();
  return ctx.decodeAudioData(arrayBuffer);
}

function createAbortError() {
  if (typeof DOMException !== 'undefined') {
    return new DOMException('Aborted', 'AbortError');
  }
  const err = new Error('Aborted');
  err.name = 'AbortError';
  return err;
}

function runWorkerTask(action, payload, { transfer = [], onProgress = null, signal = null } = {}) {
  if (signal?.aborted) {
    return Promise.reject(createAbortError());
  }

  if (typeof Worker === 'undefined') {
    // Fallback when running in headless Node / environments without Worker
    if (action === 'prepare') {
      const { vocalChannels, vocalSr, beatChannels, beatSr } = payload;
      const v48 = vocalChannels.map((ch) => resampleChannelTo48k(ch, vocalSr));
      const vNorm = normalizeVocalChannels(v48);
      const b48 = beatChannels.map((ch) => resampleChannelTo48k(ch, beatSr));
      const bMono = b48.length > 1 ? b48[0].map((v, i) => 0.5 * (v + b48[1][i])) : b48[0];
      const syncSuggestion = estimateVocalSyncMs(vNorm.channels[0], bMono, TARGET_SR);
      const { beatSpectralLossy, beatOnsetHz } = detectBeatLossyCutoff48k(
        b48[0],
        b48.length > 1 ? b48[1] : null,
        TARGET_SR
      );
      return Promise.resolve({
        vocalChannels: vNorm.channels,
        beatChannels: b48,
        sampleRate: TARGET_SR,
        oneSidedFixed: vNorm.oneSidedFixed,
        polarityFixed: vNorm.polarityFixed,
        monoCollapsed: vNorm.monoCollapsed,
        syncSuggestion,
        beatSpectralLossy,
        beatOnsetHz,
      });
    }
    return Promise.resolve(renderTwoTrackMixCore({ ...payload, onProgress }));
  }

  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./twoTrackDsp.worker.js', import.meta.url), {
      type: 'module',
    });
    const taskId = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    let settled = false;

    const cleanup = () => {
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort);
      }
      try {
        worker.terminate();
      } catch {
        // Worker may already be terminated
      }
    };

    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(createAbortError());
    };

    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }

    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.taskId !== taskId || settled) return;
      if (msg.type === 'progress') {
        onProgress?.({ pct: msg.pct, stage: msg.stage });
        return;
      }
      if (msg.type === 'done') {
        settled = true;
        cleanup();
        resolve(msg.result);
        return;
      }
      if (msg.type === 'error') {
        settled = true;
        cleanup();
        reject(new Error(msg.error || '2트랙 믹싱 워커 오류가 발생했습니다.'));
      }
    };

    worker.onerror = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error(err?.message || '2트랙 Web Worker 실행 중 오류가 발생했습니다.'));
    };

    worker.postMessage({ taskId, action, payload }, transfer);
  });
}

/**
 * Prepare both vocal & beat tracks in Web Worker (48 kHz resampling + sync + cutoff scan).
 * Uses transferable buffers cleanly so source tracks stay lightweight on main thread.
 */
export async function prepareTwoTrackPair({ vocalTrack, beatTrack, onProgress = null, signal = null }) {
  if (signal?.aborted) {
    throw createAbortError();
  }
  const vCopies = vocalTrack.channels.map((ch) => new Float32Array(ch));
  const bCopies = beatTrack.channels.map((ch) => new Float32Array(ch));
  const transfer = [...vCopies.map((c) => c.buffer), ...bCopies.map((c) => c.buffer)];
  return runWorkerTask(
    'prepare',
    {
      vocalChannels: vCopies,
      vocalSr: vocalTrack.sampleRate,
      beatChannels: bCopies,
      beatSr: beatTrack.sampleRate,
    },
    { transfer, onProgress, signal }
  );
}

/**
 * Render either 30s loudness-matched preview or full 2-track mixdown inside Web Worker.
 * Automatically terminates worker on completion so WASM/working RAM is immediately reclaimed.
 */
export async function renderTwoTrackMix({
  vocalTrack,
  beatTrack,
  vocalBuffer, // backward-compatible fallback if an AudioBuffer was passed
  beatBuffer,
  presetId = 'clean',
  settings = {},
  mode = 'preview',
  previewStartSec = null,
  clipDurationSec = 30,
  onProgress = null,
  signal = null,
}) {
  if (signal?.aborted) {
    throw createAbortError();
  }

  const vCh = vocalTrack?.channels
    ? vocalTrack.channels.map((c) => new Float32Array(c))
    : vocalBuffer
      ? Array.from({ length: Math.min(2, vocalBuffer.numberOfChannels || 1) }, (_, c) =>
          new Float32Array(vocalBuffer.getChannelData(c))
        )
      : null;

  const bCh = beatTrack?.channels
    ? beatTrack.channels.map((c) => new Float32Array(c))
    : beatBuffer
      ? Array.from({ length: Math.min(2, beatBuffer.numberOfChannels || 1) }, (_, c) =>
          new Float32Array(beatBuffer.getChannelData(c))
        )
      : null;

  if (!vCh || !bCh) {
    throw new Error('보컬과 비트 파일이 모두 필요합니다.');
  }

  const vocalSampleRate = vocalTrack?.sampleRate || vocalBuffer?.sampleRate || TARGET_SR;
  const beatSampleRate = beatTrack?.sampleRate || beatBuffer?.sampleRate || TARGET_SR;
  const transfer = [...vCh.map((c) => c.buffer), ...bCh.map((c) => c.buffer)];

  const res = await runWorkerTask(
    'render',
    {
      vocalChannels: vCh,
      beatChannels: bCh,
      sampleRate: vocalSampleRate,
      vocalSampleRate,
      beatSampleRate,
      presetId,
      settings,
      mode,
      previewStartSec,
      clipDurationSec,
    },
    { transfer, onProgress, signal }
  );

  if (mode === 'preview' && res.beforeBlob && res.afterBlob) {
    return {
      ...res,
      beforeUrl: URL.createObjectURL(res.beforeBlob),
      afterUrl: URL.createObjectURL(res.afterBlob),
    };
  }
  return res;
}
