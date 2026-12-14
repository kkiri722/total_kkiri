import {
  TARGET_SR,
  detectBeatLossyCutoff48k,
  estimateVocalSyncMs,
  normalizeVocalChannels,
  renderTwoTrackMixCore,
  resampleChannelTo48k,
} from './twoTrackDspCore';

self.onmessage = (event) => {
  const { taskId, action, payload } = event.data || {};
  try {
    if (action === 'prepare') {
      const { vocalChannels, vocalSr, beatChannels, beatSr } = payload;
      self.postMessage({ taskId, type: 'progress', pct: 20, stage: '48kHz 고해상도 리샘플링 중...' });

      const v48 = vocalChannels.map((ch) => resampleChannelTo48k(ch, vocalSr));
      const vNorm = normalizeVocalChannels(v48);
      const b48 = beatChannels.map((ch) => resampleChannelTo48k(ch, beatSr));

      self.postMessage({ taskId, type: 'progress', pct: 65, stage: '보컬·비트 싱크 및 대역폭 검사 중...' });
      const bMono =
        b48.length > 1
          ? b48[0].map((val, idx) => 0.5 * (val + b48[1][idx]))
          : b48[0];
      const syncSuggestion = estimateVocalSyncMs(vNorm.channels[0], bMono, TARGET_SR);
      const { beatSpectralLossy, beatOnsetHz } = detectBeatLossyCutoff48k(
        b48[0],
        b48.length > 1 ? b48[1] : null,
        TARGET_SR
      );

      const transfer = [...vNorm.channels.map((c) => c.buffer), ...b48.map((c) => c.buffer)];
      self.postMessage(
        {
          taskId,
          type: 'done',
          result: {
            vocalChannels: vNorm.channels,
            beatChannels: b48,
            sampleRate: TARGET_SR,
            oneSidedFixed: vNorm.oneSidedFixed,
            polarityFixed: vNorm.polarityFixed,
            monoCollapsed: vNorm.monoCollapsed,
            syncSuggestion,
            beatSpectralLossy,
            beatOnsetHz,
          },
        },
        transfer
      );
      return;
    }

    if (action === 'render') {
      const res = renderTwoTrackMixCore({
        ...payload,
        onProgress: (info) => {
          self.postMessage({ taskId, type: 'progress', ...info });
        },
      });
      self.postMessage({ taskId, type: 'done', result: res });
      return;
    }

    throw new Error(`알 수 없는 2트랙 워커 작업: ${action}`);
  } catch (err) {
    self.postMessage({
      taskId,
      type: 'error',
      error: err?.message || '2트랙 DSP 처리 중 오류가 발생했습니다.',
    });
  }
};
