import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from './SingleAnalyzer';
import { getFreshAccessToken } from '../supabaseClient';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { validateAudioFileClient } from '../utils/audioValidation';
import {
  KkiriBusyBanner,
  KKIRI_BUSY_MSG,
  isKkiriBusyError,
} from '../../../shared/components/KkiriBusyBanner';
import {
  TWO_TRACK_PRESETS,
  decodeAudioFileToPcm,
  prepareTwoTrackPair,
  renderTwoTrackMix,
} from '../utils/twoTrackMixEngine';
import { toast } from 'sonner';

const INTENSITY_OPTIONS = [
  {
    id: 'gentle',
    ko: '원곡 보존',
    en: 'Preserve Tone',
    desc: '원래 톤을 최대한 지키며 거슬리는 부분만 최소 정리',
  },
  {
    id: 'standard',
    ko: '표준 보정 (추천)',
    en: 'Balanced',
    desc: '보컬이 또렷하게 들리도록 먹먹함과 밸런스를 균형 정리',
  },
  {
    id: 'strong',
    ko: '적극 보정',
    en: 'Rescue',
    desc: '답답한 데모·AI 음원의 저역 정리와 선명도를 확실하게 개선',
  },
];

const TWO_TRACK_SLIDER_DEFS = [
  {
    key: 'vocalBalanceDb',
    label: '보컬 볼륨 밸런스',
    min: -6,
    max: 6,
    step: 0.5,
    unit: 'dB',
    signed: true,
    hint: '보컬이 반주에 묻히면 +, 너무 튀어나오면 -',
  },
  {
    key: 'clarity',
    label: '보컬 선명도',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    signed: false,
    hint: '저중역 먹먹함 컷 + 고역 보컬 존재감',
  },
  {
    key: 'beatPocket',
    label: '비트 보컬 자리 비우기',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    signed: false,
    hint: '반주 중앙 대역을 살짝 낮춰 보컬 공간을 확보',
  },
  {
    key: 'reverb',
    label: '보컬 공간감 (리버브)',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    signed: false,
    hint: '프리딜레이가 적용된 자연스러운 보컬 잔향',
  },
  {
    key: 'compression',
    label: '보컬 안정감 (컴프레션)',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    signed: false,
    hint: '들쭉날쭉한 보컬 음량 기복을 일정하게 정리',
  },
  {
    key: 'deEss',
    label: '치찰음 억제 (디에서)',
    min: 0,
    max: 100,
    step: 5,
    unit: '%',
    signed: false,
    hint: '한국어 ㅅ/ㅆ/ㅊ 거친 치찰음만 모음 손상 없이 자동 억제',
  },
  {
    key: 'syncOffsetMs',
    label: '보컬 싱크 미세 조절',
    min: -200,
    max: 200,
    step: 5,
    unit: 'ms',
    signed: true,
    hint: '보컬이 박자보다 빠르면 +, 늦으면 -로 미세 이동',
  },
];

function decodeBase64JsonHeader(rawB64) {
  if (!rawB64) return null;
  try {
    const bin = atob(rawB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function fmtSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function revokeUrlSafe(url) {
  if (!url) return;
  try {
    URL.revokeObjectURL(url);
  } catch {
    /* ignore */
  }
}

function waitWithSignal(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      const abortErr = new Error('Aborted');
      abortErr.name = 'AbortError';
      reject(abortErr);
      return;
    }
    let onAbort = null;
    const timer = setTimeout(() => {
      if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error('Aborted'), { name: 'AbortError' }));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

async function fetchWith503Retry(fn, { maxRetries = 2, baseDelayMs = 4500, signal, onRetry } = {}) {
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    const res = await fn();
    if (res.status !== 503 || attempt >= maxRetries) {
      return res;
    }
    onRetry?.(attempt + 1, maxRetries);
    await waitWithSignal(baseDelayMs, signal);
  }
  return fn();
}

export default function AiMixingStudio({
  user = null,
  hubEmbedded = false,
  shellTokens = 0,
  lang = 'ko',
  incomingTrack = null,
  onConsumeIncomingTrack = null,
  onOpenMasterWithTrack = null,
  onGoSingle = null,
  onOpenAuth = null,
}) {
  const isEn = lang === 'en';
  const {
    isHubEconomyActive,
    economy: hubEconomy,
    consumeFeature,
    refundFeature,
    openMissionsModal,
  } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const isHubAdmin = Boolean(useUnifiedEconomy && hubEconomy?.is_admin);
  const mixFreeRemaining = hubEconomy?.daily_pass?.mix_free_remaining ?? 1;
  const mixFreeLimit = hubEconomy?.daily_pass?.mix_free_limit ?? 1;
  const mixExtraCost = hubEconomy?.daily_pass?.mix_extra_shell_cost ?? 2;
  const activeMixCost = useUnifiedEconomy
    ? isHubAdmin || mixFreeRemaining > 0
      ? 0
      : mixExtraCost
    : 0;
  const fileInputRef = useRef(null);
  const vocalInputRef = useRef(null);
  const beatInputRef = useRef(null);
  const audioRef = useRef(null);
  const abortRef = useRef(null);
  const twoTrackRunIdRef = useRef(0);
  const forcePreviewRef = useRef(false);
  const previewCacheRef = useRef(new Map());
  const beforeUrlCacheRef = useRef({ file: null, previewId: '', beforeUrl: '' });
  const twoTrackPreviewUrlsRef = useRef({ beforeUrl: '', afterUrl: '' });
  const lastDownloadUrlRef = useRef('');
  const twoTrackDownloadUrlRef = useRef('');

  // Top-level workflow mode ('polish' | 'twotrack')
  const [mixMode, setMixMode] = useState('polish');

  // Mode 1: 1-Track Polish state
  const [file, setFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [analysisPayload, setAnalysisPayload] = useState(null);
  const [highlightOffset, setHighlightOffset] = useState(null);
  const [intensity, setIntensity] = useState('standard');

  const [previewLoading, setPreviewLoading] = useState(false);
  const [queueRetryMsg, setQueueRetryMsg] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [previewData, setPreviewData] = useState(null);

  const [abMode, setAbMode] = useState('after');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTime, setPlayTime] = useState(0);
  const [playDur, setPlayDur] = useState(30);

  const [renderLoading, setRenderLoading] = useState(''); // '' | 'wav' | 'master'
  const [renderError, setRenderError] = useState('');
  const [lastDownload, setLastDownload] = useState(null);

  // Mode 2: 2-Track (Vocal + Beat) browser mix state
  const [vocalFile, setVocalFile] = useState(null);
  const [vocalBuffer, setVocalBuffer] = useState(null);
  const [vocalDecoding, setVocalDecoding] = useState(false);
  const [vocalDragActive, setVocalDragActive] = useState(false);

  const [beatFile, setBeatFile] = useState(null);
  const [beatBuffer, setBeatBuffer] = useState(null);
  const [beatDecoding, setBeatDecoding] = useState(false);
  const [beatDragActive, setBeatDragActive] = useState(false);

  const [twoTrackPresetId, setTwoTrackPresetId] = useState('clean');
  const [twoTrackSettings, setTwoTrackSettings] = useState(() => ({
    ...TWO_TRACK_PRESETS.clean.settings,
  }));
  const [twoTrackDirty, setTwoTrackDirty] = useState(false);
  const [twoTrackDiagnostics, setTwoTrackDiagnostics] = useState(null);
  const [twoTrackProgress, setTwoTrackProgress] = useState(null);
  const [twoTrackPreviewLoading, setTwoTrackPreviewLoading] = useState(false);
  const [twoTrackPreviewError, setTwoTrackPreviewError] = useState('');
  const [twoTrackPreview, setTwoTrackPreview] = useState(null);
  const [twoTrackRenderLoading, setTwoTrackRenderLoading] = useState(''); // '' | 'wav' | 'master'
  const [twoTrackRenderError, setTwoTrackRenderError] = useState('');
  const [twoTrackDownload, setTwoTrackDownload] = useState(null);

  // Unmount cleanup
  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      revokeUrlSafe(lastDownloadUrlRef.current);
      revokeUrlSafe(twoTrackDownloadUrlRef.current);
      revokeUrlSafe(twoTrackPreviewUrlsRef.current.beforeUrl);
      revokeUrlSafe(twoTrackPreviewUrlsRef.current.afterUrl);
    };
  }, []);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsPlaying(false);
    setPlayTime(0);
  };

  const handleSwitchWorkflow = (nextMode) => {
    if (nextMode === mixMode) return;
    stopAudio();
    setMixMode(nextMode);
  };

  // Mode 1 preview runner
  const runMixPreview = async (
    targetFile,
    targetAnalysis,
    targetIntensity,
    targetOffset = null,
    { forcePreview: forceOpt = null } = {}
  ) => {
    if (!(targetFile instanceof File)) return;
    const effectiveForce = forceOpt !== null ? Boolean(forceOpt) : Boolean(forcePreviewRef.current);
    const cacheKey = `${targetIntensity}::${effectiveForce ? 'force' : 'auto'}`;
    const cached = previewCacheRef.current.get(cacheKey);
    if (cached) {
      stopAudio();
      setQueueRetryMsg('');
      setPreviewData(cached);
      setPreviewError('');
      setAbMode('after');
      setPlayDur(Number(cached.clip_duration || 30));
      return;
    }

    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    stopAudio();
    setPreviewLoading(true);
    setQueueRetryMsg('');
    setPreviewError('');

    const sendReq = async (usePid) => {
      const fd = new FormData();
      fd.append('intensity', targetIntensity);
      fd.append('force_preview', effectiveForce ? '1' : '0');
      if (targetAnalysis && typeof targetAnalysis === 'object') {
        fd.append('analysis_json', JSON.stringify(targetAnalysis));
      }
      fd.append('file_name', targetFile.name || 'track.wav');

      if (usePid && beforeUrlCacheRef.current.previewId) {
        fd.append('preview_id', beforeUrlCacheRef.current.previewId);
        if (beforeUrlCacheRef.current.beforeUrl && !effectiveForce) {
          fd.append('skip_before', '1');
        }
      } else {
        fd.append('file', targetFile);
        if (targetOffset !== null && targetOffset !== undefined && Number.isFinite(Number(targetOffset))) {
          fd.append('highlight_offset', String(targetOffset));
        }
      }

      return fetch(`${API_BASE_URL}/api/mix/preview`, {
        method: 'POST',
        body: fd,
        signal: ctrl.signal,
      });
    };

    try {
      const canUsePid = Boolean(
        beforeUrlCacheRef.current.file === targetFile && beforeUrlCacheRef.current.previewId
      );
      let res = await fetchWith503Retry(() => sendReq(canUsePid), {
        signal: ctrl.signal,
        onRetry: (attempt, maxRetries) => {
          setQueueRetryMsg(
            `서버 요청이 몰려 대기 중이에요 (잠시 후 자동 재시도 ${attempt}/${maxRetries})...`
          );
        },
      });
      if (canUsePid && res.status === 404) {
        beforeUrlCacheRef.current.previewId = '';
        res = await fetchWith503Retry(() => sendReq(false), {
          signal: ctrl.signal,
          onRetry: (attempt, maxRetries) => {
            setQueueRetryMsg(
              `서버 요청이 몰려 대기 중이에요 (잠시 후 자동 재시도 ${attempt}/${maxRetries})...`
            );
          },
        });
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        if (res.status === 503) {
          throw new Error(data.detail || KKIRI_BUSY_MSG);
        }
        throw new Error(data.detail || '1트랙 보정 미리듣기 생성에 실패했습니다.');
      }

      if (data.preview_id) {
        beforeUrlCacheRef.current.file = targetFile;
        beforeUrlCacheRef.current.previewId = data.preview_id;
      }
      if (data.before_audio_url) {
        beforeUrlCacheRef.current.beforeUrl = data.before_audio_url;
      }
      const merged =
        !data.skipped_dsp && !data.before_audio_url && beforeUrlCacheRef.current.beforeUrl
          ? { ...data, before_audio_url: beforeUrlCacheRef.current.beforeUrl }
          : data;

      previewCacheRef.current.set(cacheKey, merged);
      if (!merged.skipped_dsp) {
        previewCacheRef.current.set(`${targetIntensity}::force`, merged);
      }
      setQueueRetryMsg('');
      setPreviewData(merged);
      setAbMode('after');
      setPlayDur(Number(merged.clip_duration || 30));
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setQueueRetryMsg('');
      setPreviewError(err?.message || '1트랙 보정 미리듣기 처리 중 오류가 발생했습니다.');
    } finally {
      if (abortRef.current === ctrl) {
        setPreviewLoading(false);
      }
    }
  };

  // Mode 2 preview runner
  const runTwoTrackPreview = async (
    vTrack,
    bTrack,
    targetSettings,
    startSecOverride = null,
    presetOverride = null
  ) => {
    if (!vTrack || !bTrack) return;
    const runId = ++twoTrackRunIdRef.current;
    stopAudio();
    setTwoTrackPreviewLoading(true);
    setTwoTrackPreviewError('');
    setTwoTrackProgress({ pct: 12, stage: '2트랙 믹스 워커 시작 중...' });

    try {
      const res = await renderTwoTrackMix({
        vocalTrack: vTrack,
        beatTrack: bTrack,
        presetId: presetOverride || twoTrackPresetId,
        settings: targetSettings,
        mode: 'preview',
        previewStartSec: startSecOverride,
        clipDurationSec: 30,
        onProgress: (info) => {
          if (twoTrackRunIdRef.current === runId) {
            setTwoTrackProgress(info);
          }
        },
      });

      if (twoTrackRunIdRef.current !== runId) {
        revokeUrlSafe(res.beforeUrl);
        revokeUrlSafe(res.afterUrl);
        return;
      }

      revokeUrlSafe(twoTrackPreviewUrlsRef.current.beforeUrl);
      revokeUrlSafe(twoTrackPreviewUrlsRef.current.afterUrl);
      twoTrackPreviewUrlsRef.current = {
        beforeUrl: res.beforeUrl,
        afterUrl: res.afterUrl,
      };

      setTwoTrackPreview(res);
      setTwoTrackDirty(false);
      setAbMode('after');
      setPlayDur(Number(res.clipDurationSec || 30));
    } catch (err) {
      if (twoTrackRunIdRef.current === runId) {
        setTwoTrackPreviewError(err?.message || '2트랙 AI 믹스 미리듣기 생성 중 오류가 발생했습니다.');
      }
    } finally {
      if (twoTrackRunIdRef.current === runId) {
        setTwoTrackPreviewLoading(false);
        setTwoTrackProgress(null);
      }
    }
  };

  // Handoff from SingleAnalyzer ("처방대로 1트랙 보정 →")
  useEffect(() => {
    if (!incomingTrack?.file) return;
    const f = incomingTrack.file;
    const hl = incomingTrack.highlightOffset ?? null;
    const pid = incomingTrack.masterPreviewId || '';
    const anal = incomingTrack.analysisResult || null;

    setMixMode(incomingTrack.mode === 'twotrack' ? 'twotrack' : 'polish');
    forcePreviewRef.current = false;
    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: f, previewId: pid, beforeUrl: '' };

    setFile(f);
    setAnalysisPayload(anal);
    setHighlightOffset(hl);
    setIntensity('standard');
    revokeUrlSafe(lastDownloadUrlRef.current);
    lastDownloadUrlRef.current = '';
    setLastDownload(null);
    setRenderError('');
    runMixPreview(f, anal, 'standard', hl, { forcePreview: false });
    onConsumeIncomingTrack?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingTrack]);

  // Mode 1 file pick
  const handleSelectFile = async (rawFile) => {
    if (!rawFile) return;
    const check = await validateAudioFileClient(rawFile, { isEn, maxMb: 105 });
    if (!check.ok) {
      toast.error(check.message || '지원하지 않는 오디오 파일입니다.');
      return;
    }
    forcePreviewRef.current = false;
    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: rawFile, previewId: '', beforeUrl: '' };
    setFile(rawFile);
    setAnalysisPayload(null);
    setHighlightOffset(null);
    revokeUrlSafe(lastDownloadUrlRef.current);
    lastDownloadUrlRef.current = '';
    setLastDownload(null);
    setRenderError('');
    runMixPreview(rawFile, null, intensity, null, { forcePreview: false });
  };

  // Mode 2 file picks (shared AudioContext PCM decode + Web Worker 48kHz prepare)
  const prepareAndPreviewTwoTrack = async (vPcm, bPcm) => {
    setTwoTrackPreviewLoading(true);
    setTwoTrackPreviewError('');
    setTwoTrackProgress({ pct: 10, stage: '48kHz 변환 및 싱크·대역폭 분석 중...' });
    try {
      const prep = await prepareTwoTrackPair({
        vocalTrack: vPcm,
        beatTrack: bPcm,
        onProgress: setTwoTrackProgress,
      });
      const vReady = {
        ...vPcm,
        channels: prep.vocalChannels,
        sampleRate: prep.sampleRate,
        oneSidedFixed: prep.oneSidedFixed,
        polarityFixed: prep.polarityFixed,
        monoCollapsed: prep.monoCollapsed,
      };
      const bReady = {
        ...bPcm,
        channels: prep.beatChannels,
        sampleRate: prep.sampleRate,
      };
      setVocalBuffer(vReady);
      setBeatBuffer(bReady);
      setTwoTrackDiagnostics({
        oneSidedFixed: prep.oneSidedFixed,
        polarityFixed: prep.polarityFixed,
        beatSpectralLossy: prep.beatSpectralLossy,
        beatOnsetHz: prep.beatOnsetHz,
        syncSuggestion: prep.syncSuggestion,
      });
      await runTwoTrackPreview(vReady, bReady, twoTrackSettings, null, twoTrackPresetId);
    } catch (err) {
      setTwoTrackPreviewError(err?.message || '2트랙 사전 분석 중 오류가 발생했습니다.');
      setTwoTrackPreviewLoading(false);
      setTwoTrackProgress(null);
    }
  };

  const handleSelectTwoTrackFile = async (kind, rawFile) => {
    if (!rawFile) return;
    const check = await validateAudioFileClient(rawFile, { isEn, maxMb: 150 });
    if (!check.ok) {
      toast.error(check.message || '지원하지 않는 오디오 파일입니다.');
      return;
    }

    setTwoTrackPreviewError('');
    setTwoTrackRenderError('');
    revokeUrlSafe(twoTrackDownloadUrlRef.current);
    twoTrackDownloadUrlRef.current = '';
    setTwoTrackDownload(null);

    if (kind === 'vocal') {
      setVocalFile(rawFile);
      setVocalDecoding(true);
      try {
        const decoded = await decodeAudioFileToPcm(rawFile, { isVocal: true });
        setVocalBuffer(decoded);
        if (beatBuffer) {
          await prepareAndPreviewTwoTrack(decoded, beatBuffer);
        }
      } catch (err) {
        setVocalFile(null);
        setVocalBuffer(null);
        toast.error(err?.message || '보컬 파일을 디코딩할 수 없습니다.');
      } finally {
        setVocalDecoding(false);
      }
      return;
    }

    setBeatFile(rawFile);
    setBeatDecoding(true);
    try {
      const decoded = await decodeAudioFileToPcm(rawFile, { isVocal: false });
      setBeatBuffer(decoded);
      if (vocalBuffer) {
        await prepareAndPreviewTwoTrack(vocalBuffer, decoded);
      }
    } catch (err) {
      setBeatFile(null);
      setBeatBuffer(null);
      toast.error(err?.message || '비트(MR) 파일을 디코딩할 수 없습니다.');
    } finally {
      setBeatDecoding(false);
    }
  };

  const handleIntensityChange = (nextInt) => {
    setIntensity(nextInt);
    if (file instanceof File) {
      runMixPreview(file, analysisPayload, nextInt, highlightOffset, {
        forcePreview: forcePreviewRef.current,
      });
    }
  };

  const handleSelectPreset = (presetId) => {
    const preset = TWO_TRACK_PRESETS[presetId];
    if (!preset) return;
    const nextSettings = {
      ...preset.settings,
      syncOffsetMs: twoTrackSettings.syncOffsetMs || 0,
    };
    setTwoTrackPresetId(presetId);
    setTwoTrackSettings(nextSettings);
    setTwoTrackDirty(false);
    if (vocalBuffer && beatBuffer) {
      void runTwoTrackPreview(
        vocalBuffer,
        beatBuffer,
        nextSettings,
        twoTrackPreview?.previewStartSec ?? null,
        presetId
      );
    }
  };

  const handleApplySuggestedSync = () => {
    const off = Number(twoTrackDiagnostics?.syncSuggestion?.offsetMs || 0);
    if (!Number.isFinite(off) || Math.abs(off) < 10) return;
    const nextSettings = { ...twoTrackSettings, syncOffsetMs: off };
    setTwoTrackSettings(nextSettings);
    setTwoTrackDirty(false);
    toast.success(`보컬 싱크 추천값(${off > 0 ? `+${off}` : off}ms)을 반영합니다.`);
    if (vocalBuffer && beatBuffer) {
      void runTwoTrackPreview(
        vocalBuffer,
        beatBuffer,
        nextSettings,
        twoTrackPreview?.previewStartSec ?? null,
        twoTrackPresetId
      );
    }
  };

  const handleSliderChange = (key, rawVal) => {
    const val = Number(rawVal);
    setTwoTrackSettings((prev) => ({ ...prev, [key]: val }));
    setTwoTrackDirty(true);
  };

  const handleResetTwoTrackPreset = () => {
    const preset = TWO_TRACK_PRESETS[twoTrackPresetId] || TWO_TRACK_PRESETS.clean;
    const nextSettings = { ...preset.settings };
    setTwoTrackSettings(nextSettings);
    setTwoTrackDirty(false);
    if (vocalBuffer && beatBuffer) {
      void runTwoTrackPreview(
        vocalBuffer,
        beatBuffer,
        nextSettings,
        twoTrackPreview?.previewStartSec ?? null
      );
    }
  };

  // Shared audio preview player
  const startAudioUrl = (url, seekSec = 0) => {
    if (!url) return;
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(url);
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setPlayDur(audio.duration);
        if (seekSec > 0 && seekSec < audio.duration - 0.1) {
          audio.currentTime = seekSec;
        }
      }
    };
    audio.ontimeupdate = () => setPlayTime(audio.currentTime || 0);
    audio.onended = () => {
      setIsPlaying(false);
      setPlayTime(0);
    };
    audioRef.current = audio;
    audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  const getActiveUrls = () => {
    if (mixMode === 'twotrack') {
      return {
        before: twoTrackPreview?.beforeUrl || '',
        after: twoTrackPreview?.afterUrl || '',
      };
    }
    return {
      before: previewData?.before_audio_url || '',
      after: previewData?.after_audio_url || '',
    };
  };

  const togglePlay = () => {
    const urls = getActiveUrls();
    const url = abMode === 'before' ? urls.before : urls.after;
    if (!url) return;
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else if (audioRef.current && audioRef.current.src === url) {
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      startAudioUrl(url, playTime);
    }
  };

  const handleSwitchAb = (nextMode) => {
    const urls = getActiveUrls();
    if (nextMode === abMode || (!urls.before && !urls.after)) return;
    const curSec = audioRef.current ? audioRef.current.currentTime : playTime;
    const wasPlaying = isPlaying;
    setAbMode(nextMode);
    if (wasPlaying) {
      const nextUrl = nextMode === 'before' ? urls.before : urls.after;
      startAudioUrl(nextUrl, curSec);
    }
  };

  // Mode 1 Full Render
  const handleRenderFull = async (forMastering) => {
    if (!(file instanceof File)) return;
    if (!user) {
      onOpenAuth?.();
      return;
    }
    if (useUnifiedEconomy && !isHubAdmin && activeMixCost > 0 && Number(shellTokens ?? 0) < activeMixCost) {
      setRenderError(
        `오늘 1트랙 무료 보정 횟수를 모두 사용했습니다. 추가 저장에는 미션 조개 ${activeMixCost}개가 필요합니다. (현재 ${shellTokens}개)`
      );
      openMissionsModal();
      return;
    }
    setRenderLoading(forMastering ? 'master' : 'wav');
    setRenderError('');
    let hubConsumed = null;
    try {
      const token = await getFreshAccessToken();
      if (!token) {
        onOpenAuth?.();
        setRenderError('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }

      if (useUnifiedEconomy) {
        try {
          hubConsumed = await consumeFeature('ai_mixing');
        } catch (econErr) {
          setRenderError(
            econErr?.message || '오늘 1트랙 AI 보정 이용 한도 또는 미션 조개를 확인해 주세요.'
          );
          return;
        }
      }

      const fd = new FormData();
      fd.append('file', file);
      fd.append('intensity', intensity);
      fd.append('output_format', 'wav');
      fd.append('for_mastering', forMastering ? '1' : '0');
      if (beforeUrlCacheRef.current.file === file && beforeUrlCacheRef.current.previewId) {
        fd.append('preview_id', beforeUrlCacheRef.current.previewId);
      }
      if (analysisPayload && typeof analysisPayload === 'object') {
        fd.append('analysis_json', JSON.stringify(analysisPayload));
      }

      const res = await fetchWith503Retry(
        () =>
          fetch(`${API_BASE_URL}/api/mix/render`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
            body: fd,
          }),
        {
          onRetry: (attempt, maxRetries) => {
            setQueueRetryMsg(
              `풀트랙 렌더링 대기 중이에요 (잠시 후 자동 재시도 ${attempt}/${maxRetries})...`
            );
          },
        }
      );
      setQueueRetryMsg('');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (res.status === 503) {
          throw new Error(err.detail || KKIRI_BUSY_MSG);
        }
        throw new Error(err.detail || '풀트랙 1트랙 보정 렌더링에 실패했습니다.');
      }

      const blob = await res.blob();
      const metricsObj = decodeBase64JsonHeader(res.headers.get('X-KKIRI-Mix-Metrics'));
      const handoffObj = decodeBase64JsonHeader(res.headers.get('X-KKIRI-Mix-Handoff'));
      const stem = (file.name || 'track').replace(/\.[^.]+$/, '');
      const outName = `${stem}_KKIRI_POLISH_${intensity}.wav`;

      if (forMastering) {
        const mixedFile = new File([blob], outName, { type: 'audio/wav' });
        toast.success('1트랙 보정 완료! 보호 모드로 AI 마스터링에 연결합니다.');
        onOpenMasterWithTrack?.({
          file: mixedFile,
          fileName: outName,
          highlightOffset,
          mixHandoff: handoffObj,
        });
        return;
      }

      revokeUrlSafe(lastDownloadUrlRef.current);
      const dlUrl = URL.createObjectURL(blob);
      lastDownloadUrlRef.current = dlUrl;
      setLastDownload({ url: dlUrl, name: outName, metrics: metricsObj });
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success('24-bit WAV 풀트랙 1트랙 보정 파일 저장이 시작되었습니다.');
    } catch (err) {
      setQueueRetryMsg('');
      let baseMsg = err?.message || '풀트랙 렌더링 중 오류가 발생했습니다.';
      if (hubConsumed) {
        try {
          await refundFeature('ai_mixing', hubConsumed.shells_spent ?? 0);
          if (!isHubAdmin) {
            baseMsg +=
              (hubConsumed.shells_spent ?? 0) > 0
                ? ` (사용한 미션 조개 ${hubConsumed.shells_spent}개가 즉시 환불되었습니다.)`
                : ' (오늘 무료 보정 횟수가 즉시 복구되었습니다.)';
          }
        } catch {
          // ignore refund error so original message stays visible
        }
      }
      setRenderError(baseMsg);
    } finally {
      setRenderLoading('');
    }
  };

  // Mode 2 Full Render
  const handleRenderTwoTrackFull = async (forMastering) => {
    if (!vocalBuffer || !beatBuffer) return;
    if (forMastering && !user) {
      onOpenAuth?.();
      return;
    }

    setTwoTrackRenderLoading(forMastering ? 'master' : 'wav');
    setTwoTrackRenderError('');
    setTwoTrackProgress({ pct: 8, stage: '풀트랙 2트랙 AI 믹스 워커 준비 중...' });
    try {
      const fullRes = await renderTwoTrackMix({
        vocalTrack: vocalBuffer,
        beatTrack: beatBuffer,
        presetId: twoTrackPresetId,
        settings: twoTrackSettings,
        mode: forMastering ? 'full_mastering' : 'full_download',
        onProgress: setTwoTrackProgress,
      });

      const stem = (vocalFile?.name || beatFile?.name || 'kkiri_mix').replace(/\.[^.]+$/, '');
      const outName = `${stem}_KKIRI_2TRACK_MIX.wav`;

      if (forMastering) {
        const mixedFile = new File([fullRes.wavBlob], outName, { type: 'audio/wav' });
        toast.success('보컬+비트 2트랙 AI 믹스 완료! 2트랙 보호 모드로 AI 마스터링에 연결합니다.');
        onOpenMasterWithTrack?.({
          file: mixedFile,
          fileName: outName,
          highlightOffset: twoTrackPreview?.previewStartSec ?? null,
          mixHandoff: fullRes.mixHandoff || { already_mixed: true, flow: '2track' },
        });
        return;
      }

      revokeUrlSafe(twoTrackDownloadUrlRef.current);
      const dlUrl = URL.createObjectURL(fullRes.wavBlob);
      twoTrackDownloadUrlRef.current = dlUrl;
      setTwoTrackDownload({ url: dlUrl, name: outName, metrics: fullRes.metrics });
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success('보컬+비트 2트랙 믹스 WAV 저장이 시작되었습니다.');
    } catch (err) {
      setTwoTrackRenderError(err?.message || '2트랙 풀트랙 렌더링 중 오류가 발생했습니다.');
    } finally {
      setTwoTrackRenderLoading('');
      setTwoTrackProgress(null);
    }
  };

  const m = previewData?.metrics;
  const beforeM = m?.before || {};
  const afterM = m?.after || {};
  const recipe = previewData?.recipe || {};
  const readiness = previewData?.mix_readiness || recipe?.mix_readiness || null;
  const beforeSubSide = Number(beforeM.sub_120hz_side_pct);
  const afterSubSide = Number(afterM.sub_120hz_side_pct);
  const subTightened =
    Number.isFinite(beforeSubSide) && Number.isFinite(afterSubSide) && beforeSubSide - afterSubSide >= 2;
  const beforeVocalMud = Number(beforeM.vocal_vs_mud_db);
  const afterVocalMud = Number(afterM.vocal_vs_mud_db);
  const vocalLiftDelta =
    Number.isFinite(beforeVocalMud) && Number.isFinite(afterVocalMud)
      ? afterVocalMud - beforeVocalMud
      : 0;

  return (
    <div className="app-stage-container" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Unified Studio Header (aligned with SingleAnalyzer & MasteringStudio) */}
      <div className="lounge-header" style={{ marginBottom: 0 }}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="lounge-title">믹싱할 음원을 올려주세요</h2>
          {mixMode === 'polish' && analysisPayload && (
            <span className="rounded-md border border-sky-400/35 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
              1곡 분석 진단 연동됨
            </span>
          )}
        </div>
        <p className="lounge-subtitle">
          1트랙 빠른 보정 또는 보컬+비트 2트랙 AI 믹스 후 동일 음량으로 비교합니다.
        </p>
      </div>

      {/* Compact 2-Mode Segmented Switcher */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => handleSwitchWorkflow('polish')}
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
            mixMode === 'polish'
              ? 'border-[#1ed760]/60 bg-[#1ed760]/12 text-zinc-100'
              : 'border-white/[0.08] bg-[#141419] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
          }`}
        >
          <span className="text-[13px] font-bold">1트랙 빠른 보정</span>
          <span className="rounded-full border border-sky-400/35 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
            분석 연동 추천
          </span>
        </button>

        <button
          type="button"
          onClick={() => handleSwitchWorkflow('twotrack')}
          className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
            mixMode === 'twotrack'
              ? 'border-[#1ed760]/60 bg-[#1ed760]/12 text-zinc-100'
              : 'border-white/[0.08] bg-[#141419] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
          }`}
        >
          <span className="text-[13px] font-bold">2트랙 AI 믹스 (보컬 + 비트)</span>
          <span className="rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2 py-0.5 text-[10px] font-semibold text-[#4ade80]">
            브라우저 로컬 무료
          </span>
        </button>
      </div>

      {/* Hidden Inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleSelectFile(f);
        }}
      />
      <input
        ref={vocalInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleSelectTwoTrackFile('vocal', f);
        }}
      />
      <input
        ref={beatInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void handleSelectTwoTrackFile('beat', f);
        }}
      />

      {/* ==================== MODE 1: 1-TRACK POLISH ==================== */}
      {mixMode === 'polish' && (
        <>
          {!file ? (
            <div
              className={`lounge-dropzone master-lounge-dropzone ${dragActive ? 'drag-active' : ''}`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const f = e.dataTransfer.files?.[0];
                if (f) void handleSelectFile(f);
              }}
            >
              <div className="bounce-pulse-ring master-pulse-ring" aria-hidden="true">
                <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                  <line x1="4" y1="21" x2="4" y2="14" />
                  <line x1="4" y1="10" x2="4" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="12" />
                  <line x1="12" y1="8" x2="12" y2="3" />
                  <line x1="20" y1="21" x2="20" y2="16" />
                  <line x1="20" y1="12" x2="20" y2="3" />
                  <line x1="2" y1="14" x2="6" y2="14" />
                  <line x1="10" y1="8" x2="14" y2="8" />
                  <line x1="18" y1="16" x2="22" y2="16" />
                </svg>
              </div>
              <div className="dropzone-main-text">
                터치하여 보정할 음원 선택 또는 끌어다 놓기
              </div>
              <div className="dropzone-sub-text">
                1곡 (.mp3 / .wav / .m4a / .flac · 최대 6분) · 30초 무료 A/B 미리듣기
              </div>
            </div>
          ) : (
            <div className="master-file-bar">
              <div style={{ minWidth: 0, flex: 1 }}>
                <div className="master-file-label">
                  선택된 음원
                  {analysisPayload && (
                    <span style={{ marginLeft: '8px', padding: '2px 7px', borderRadius: '6px', background: 'rgba(56, 189, 248, 0.14)', border: '1px solid rgba(56, 189, 248, 0.35)', color: '#7dd3fc', fontSize: '10.5px', fontWeight: 700 }}>
                      1곡 분석 진단 연동
                    </span>
                  )}
                </div>
                <div className="master-file-name">{file.name}</div>
              </div>
              <button
                type="button"
                className="master-change-btn"
                onClick={() => fileInputRef.current?.click()}
                disabled={previewLoading || Boolean(renderLoading)}
              >
                다른 곡 선택
              </button>
            </div>
          )}

          {/* Honest 1-Track Expectation Notice */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/20 bg-amber-500/[0.05] px-3.5 py-2.5 text-[12px] text-zinc-300">
            <div className="leading-relaxed">
              <strong className="text-amber-300">안내:</strong> 이미 믹싱이 끝났거나 음압만 키워 뽑은(셀프 마스터링) 음원은 1트랙 보정 효과가 제한적일 수 있어요. 보컬·비트가 따로 있다면{' '}
              <strong className="text-[#4ade80]">2트랙 AI 믹스</strong>를, 완성된 믹스라면 <strong className="text-white">AI 마스터링</strong>을 추천합니다.
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {!analysisPayload && onGoSingle && (
                <button
                  type="button"
                  onClick={onGoSingle}
                  className="rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1 text-[11px] font-semibold text-sky-200 transition hover:bg-sky-500/20"
                >
                  1곡 분석 먼저 하기
                </button>
              )}
              <button
                type="button"
                onClick={() => handleSwitchWorkflow('twotrack')}
                className="rounded-lg border border-[#1ed760]/35 bg-[#1ed760]/10 px-2.5 py-1 text-[11px] font-semibold text-[#4ade80] transition hover:bg-[#1ed760]/20"
              >
                2트랙으로 전환 →
              </button>
            </div>
          </div>

          {file && (
            <div className="space-y-4">
              {/* Intensity Selector */}
              <div className="glass-panel master-controls-card">
                <div className="master-section-head">
                  <span>보정 강도</span>
                  {recipe.is_instrumental && (
                    <span className="text-[11.5px] text-sky-300">인스트루멘탈 분기 적용</span>
                  )}
                </div>
                <div className="master-style-grid">
                  {INTENSITY_OPTIONS.map((opt) => {
                    const active = intensity === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={previewLoading}
                        onClick={() => handleIntensityChange(opt.id)}
                        className={`master-style-btn ${active ? 'active' : ''}`}
                      >
                        <div className="master-style-top">
                          <span>{opt.ko}</span>
                        </div>
                        <div className="master-style-desc">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Loading / Retry / Error */}
              {previewLoading && (
                queueRetryMsg ? (
                  <KkiriBusyBanner
                    context="mixing"
                    retryStatus={queueRetryMsg}
                    actionLabel="2트랙 AI 믹스 바로 쓰기 →"
                    onAction={() => handleSwitchWorkflow('twotrack')}
                  />
                ) : (
                  <div className="rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.06] px-4 py-5 text-center text-[13px] text-zinc-200">
                    30초 하이라이트 구간을 정밀 진단하고 7단계 M/S 다이나믹 보정·음량 매칭을 준비하는 중...
                  </div>
                )
              )}
              {!previewLoading && queueRetryMsg && (
                <KkiriBusyBanner
                  context="mixing"
                  retryStatus={queueRetryMsg}
                  actionLabel="2트랙 AI 믹스 바로 쓰기 →"
                  onAction={() => handleSwitchWorkflow('twotrack')}
                />
              )}
              {previewError && (
                isKkiriBusyError(previewError) ? (
                  <KkiriBusyBanner
                    context="mixing"
                    actionLabel="2트랙 AI 믹스 바로 쓰기 →"
                    onAction={() => handleSwitchWorkflow('twotrack')}
                    secondaryLabel="다시 시도"
                    onSecondary={() =>
                      void runMixPreview(file, analysisPayload, intensity, highlightOffset, {
                        forcePreview: forcePreviewRef.current,
                      })
                    }
                  />
                ) : (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                    {previewError}
                  </div>
                )
              )}

              {/* Soft Early-Return Verdict Cards (when DSP skipped cleanly) */}
              {previewData && !previewLoading && previewData.skipped_dsp && (
                <div
                  className={`rounded-2xl border p-5 ${
                    readiness?.status === 'already_mastered_clean'
                      ? 'border-[#1ed760]/35 bg-[#1ed760]/[0.07]'
                      : 'border-sky-400/35 bg-sky-500/[0.07]'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`rounded-md border px-2.5 py-0.5 text-[11px] font-bold ${
                        readiness?.status === 'already_mastered_clean'
                          ? 'border-[#1ed760]/40 bg-[#1ed760]/15 text-[#4ade80]'
                          : 'border-sky-400/40 bg-sky-500/15 text-sky-300'
                      }`}
                    >
                      {readiness?.status === 'already_mastered_clean'
                        ? '사전 진단 · 이미 완성된 음원'
                        : '사전 진단 · 깔끔한 믹스 본'}
                    </span>
                    <span className="font-mono-code text-[11.5px] text-zinc-400">
                      측정 음압 {readiness?.input_lufs ?? '-'} LUFS · 다이나믹 여유(PLR) {readiness?.plr_lu ?? '-'} LU
                    </span>
                  </div>

                  <h3 className="mt-3 text-[16px] font-bold text-zinc-100">
                    {readiness?.status === 'already_mastered_clean'
                      ? '이미 음압과 밸런스 완성도가 아주 높은 음원이에요!'
                      : '믹싱 밸런스가 이미 매우 깔끔해요! 바로 AI 마스터링을 추천합니다.'}
                  </h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-zinc-300">
                    {readiness?.status === 'already_mastered_clean'
                      ? '먹먹함이나 보컬 묻힘 같은 믹싱 결함이 거의 없고 음압도 충분히 확보되어 있어, 여기서 1트랙 보정을 더하면 오히려 원곡의 밸런스가 흐트러질 수 있습니다.'
                      : '먹먹함·거침·보컬 밸런스가 이미 잘 정리된 상태입니다. 1트랙 보정을 한 번 더 거치기보다 바로 AI 마스터링으로 최종 음압과 질감만 완성하는 편이 가장 좋습니다.'}
                  </p>

                  <div className="mt-4 flex flex-col gap-2.5 sm:flex-row">
                    {readiness?.status === 'clean_mix_needs_master' && onOpenMasterWithTrack && (
                      <button
                        type="button"
                        onClick={() =>
                          onOpenMasterWithTrack({
                            file,
                            fileName: file.name,
                            highlightOffset,
                            mixHandoff: null,
                          })
                        }
                        className="analyze-btn flex-1"
                        style={{ marginTop: 0, marginBottom: 0 }}
                      >
                        AI 마스터링으로 바로 넘기기 →
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        forcePreviewRef.current = true;
                        void runMixPreview(file, analysisPayload, intensity, highlightOffset, {
                          forcePreview: true,
                        });
                      }}
                      className="flex-1 rounded-xl border border-white/15 bg-[#18181f] px-4 py-3 text-[13px] font-semibold text-zinc-100 transition hover:bg-[#22222c]"
                    >
                      그래도 미세 보정 미리듣기
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="rounded-xl border border-white/10 bg-[#141419] px-4 py-3 text-[13px] font-medium text-zinc-300 transition hover:border-white/25 hover:text-white"
                    >
                      다른 곡 선택
                    </button>
                  </div>
                </div>
              )}

              {/* A/B Player & Delta Metrics (when DSP ran) */}
              {previewData && !previewLoading && !previewData.skipped_dsp && (
                <>
                  {readiness?.status === 'loud_but_unmixed' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-4 py-3 text-[12.5px] text-amber-100">
                      <div className="leading-relaxed">
                        <strong className="text-amber-300">셀프 마스터링/고음압 음원 감지:</strong>{' '}
                        음압은 이미 높지만{' '}
                        <strong className="text-white">
                          {(readiness.detected_issues?.length
                            ? readiness.detected_issues
                            : ['밸런스 정리']
                          ).join(' · ')}
                        </strong>{' '}
                        포인트가 감지됐어요. 리미터로 눌린 파일이라 안전 범위에서만 보정됩니다. 최상의 결과를 원하시면 DAW 마스터 리미터를 끄고 다시 뽑거나{' '}
                        <strong className="text-[#4ade80]">2트랙 AI 믹스</strong>를 추천해요.
                      </div>
                      <button
                        type="button"
                        onClick={() => handleSwitchWorkflow('twotrack')}
                        className="shrink-0 rounded-lg border border-[#1ed760]/40 bg-[#1ed760]/15 px-3 py-1.5 text-[11.5px] font-semibold text-[#4ade80] transition hover:bg-[#1ed760]/25"
                      >
                        2트랙 AI 믹스 써보기 →
                      </button>
                    </div>
                  )}

                  {(Number(recipe.intentional_warm || 0) >= 0.55 || Boolean(recipe.spectral_lossy)) && (
                    <div className="flex flex-wrap items-center gap-2 text-[11.5px]">
                      {Number(recipe.intentional_warm || 0) >= 0.55 && (
                        <span className="rounded-md border border-[#1ed760]/35 bg-[#1ed760]/10 px-2.5 py-1 font-semibold text-[#4ade80]">
                          따뜻한 원곡 톤 보호됨
                        </span>
                      )}
                      {Boolean(recipe.spectral_lossy) && (
                        <span className="rounded-md border border-amber-400/35 bg-amber-500/10 px-2.5 py-1 font-semibold text-amber-200">
                          압축 음원 고역 보호 적용
                        </span>
                      )}
                    </div>
                  )}

                    <div className="rounded-xl border border-white/[0.08] bg-[#15151b] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSwitchAb('before')}
                            className={`rounded-lg px-3.5 py-2 text-[12.5px] font-bold transition ${
                              abMode === 'before'
                                ? 'bg-zinc-200 text-zinc-950'
                                : 'bg-[#1f1f27] text-zinc-300 hover:bg-[#272731]'
                            }`}
                          >
                            원본 (Before)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwitchAb('after')}
                            className={`rounded-lg px-3.5 py-2 text-[12.5px] font-bold transition ${
                              abMode === 'after'
                                ? 'bg-[#1ed760] text-[#09090b]'
                                : 'bg-[#1f1f27] text-zinc-300 hover:bg-[#272731]'
                            }`}
                          >
                            1트랙 보정 (After)
                          </button>
                          <button
                            type="button"
                            onClick={togglePlay}
                            className="ml-1 rounded-lg border border-white/15 bg-[#1d1d24] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#282832]"
                          >
                            {isPlaying ? '일시정지' : '재생'}
                          </button>
                        </div>
                        <div className="font-mono-code text-[12px] text-zinc-400">
                          {fmtSec(playTime)} / {fmtSec(playDur)} · 동일 음량 비교
                          {Number(m?.ab_ref_trim_db || 0) < -0.1 && (
                            <span className="ml-1.5 text-amber-300">
                              (과음압 대칭 트림 {m.ab_ref_trim_db}dB)
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Summary Actions */}
                    {Array.isArray(m?.summary_actions) && m.summary_actions.length > 0 && (
                      <div className="rounded-xl border border-white/[0.08] bg-[#141419] p-4">
                        <div className="mb-2 text-[12px] font-semibold text-zinc-300">
                          실제 적용된 1트랙 보정 내역 ({m.elapsed_sec}초 처리)
                        </div>
                        <ul className="space-y-1.5 text-[12.5px] text-zinc-200">
                          {m.summary_actions.map((act, idx) => (
                            <li key={idx} className="flex items-start gap-2">
                              <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]" />
                              <span>{act}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {/* Before / After Comparison Grid (Plain-Korean Verdict + Technical Sub) */}
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">음량 공정 비교</div>
                        <div className="mt-1 text-[13px] font-bold text-zinc-100">동일 볼륨 맞춤</div>
                        <div className="font-mono-code mt-0.5 text-[11px] text-zinc-400">
                          {beforeM.lufs ?? '-'} → {afterM.lufs ?? '-'} LUFS
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">소리 깨짐 방지</div>
                        <div className="mt-1 text-[13px] font-bold text-[#4ade80]">클리핑 안전 확보</div>
                        <div className="font-mono-code mt-0.5 text-[11px] text-zinc-400">
                          피크 {beforeM.true_peak_dbtp ?? '-'} → {afterM.true_peak_dbtp ?? '-'} dBTP
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">저음 퍼짐 정리</div>
                        <div className="mt-1 text-[13px] font-bold text-zinc-100">
                          {subTightened ? '저음이 중앙으로 단단해짐' : '원곡 저음 밸런스 유지'}
                        </div>
                        <div className="font-mono-code mt-0.5 text-[11px] text-zinc-400">
                          저음 퍼짐 {beforeM.sub_120hz_side_pct ?? '-'}% →{' '}
                          {afterM.sub_120hz_side_pct ?? '-'}%
                        </div>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">보컬 또렷함</div>
                        <div className="mt-1 text-[13px] font-bold text-sky-300">
                          {vocalLiftDelta >= 0.25
                            ? `보컬이 한결 앞으로 나옴 (+${vocalLiftDelta.toFixed(1)} dB)`
                            : '원곡 톤 자연스럽게 유지'}
                        </div>
                        <div className="font-mono-code mt-0.5 text-[11px] text-zinc-400">
                          명료도 {beforeM.vocal_vs_mud_db ?? '-'} → {afterM.vocal_vs_mud_db ?? '-'} dB
                        </div>
                      </div>
                    </div>

                    {renderError && (
                      isKkiriBusyError(renderError) ? (
                        <KkiriBusyBanner
                          context="mixing"
                          actionLabel="2트랙 AI 믹스 바로 쓰기 →"
                          onAction={() => handleSwitchWorkflow('twotrack')}
                        />
                      ) : (
                        <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                          {renderError}
                        </div>
                      )
                    )}

                    {/* Daily Pass / Shell Cost Status Banner */}
                    {useUnifiedEconomy && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#141419] px-3.5 py-2 text-[12px] text-zinc-300">
                        {isHubAdmin ? (
                          <span>
                            <strong className="text-[#4ade80]">ADMIN 무제한</strong> · 조개 차감 없이
                            1트랙 24-bit WAV 풀트랙 보정 가능
                          </span>
                        ) : mixFreeRemaining > 0 ? (
                          <span>
                            오늘 1트랙 무료 보정{' '}
                            <strong className="text-[#4ade80]">
                              {mixFreeRemaining}/{mixFreeLimit}회 남음
                            </strong>{' '}
                            · 추가 시 미션 조개 {mixExtraCost}개
                          </span>
                        ) : (
                          <span>
                            오늘 무료 보정 소진 · 추가 풀트랙 저장 시{' '}
                            <strong className="text-amber-300">미션 조개 {mixExtraCost}개</strong>{' '}
                            사용 (보유 {shellTokens}개)
                          </span>
                        )}
                        <span className="text-[11px] text-zinc-400">30초 A/B 미리듣기는 무료</span>
                      </div>
                    )}

                    {/* Export / Send to Mastering CTAs */}
                    <div className="flex flex-col gap-3 sm:flex-row">
                      <button
                        type="button"
                        disabled={Boolean(renderLoading)}
                        onClick={() => handleRenderFull(false)}
                        className="flex-1 rounded-xl border border-white/15 bg-[#18181f] px-4 py-3 text-[13.5px] font-semibold text-zinc-100 transition hover:bg-[#22222c] disabled:opacity-50"
                      >
                        {renderLoading === 'wav' ? '풀트랙 24-bit WAV 렌더링 중...' : '풀트랙 24-bit WAV 저장'}
                      </button>
                      {onOpenMasterWithTrack && (
                        <button
                          type="button"
                          disabled={Boolean(renderLoading)}
                          onClick={() => handleRenderFull(true)}
                          className="analyze-btn flex-1"
                          style={{ marginTop: 0, marginBottom: 0 }}
                        >
                          {renderLoading === 'master'
                            ? 'AI 마스터링 핸드오프 렌더링 중...'
                            : '이 상태로 AI 마스터링 넘기기 →'}
                        </button>
                      )}
                    </div>

                    {lastDownload?.url && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.06] px-3.5 py-2.5 text-[12px] text-zinc-200">
                        <span className="truncate">생성 완료: {lastDownload.name}</span>
                        <a
                          href={lastDownload.url}
                          download={lastDownload.name}
                          className="font-semibold text-[#4ade80] underline underline-offset-2"
                        >
                          다시 다운로드
                        </a>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </>
        )}

        {/* ==================== MODE 2: 2-TRACK (VOCAL + BEAT) ==================== */}
        {mixMode === 'twotrack' && (
          <div className="space-y-4">
            <div className="rounded-xl border border-white/[0.07] bg-[#141419] px-3.5 py-2.5 text-[12px] text-zinc-300">
              DAW에서 같은 시작점(0:00)으로 뽑은 <strong className="text-white">보컬(아카펠라)</strong>과{' '}
              <strong className="text-white">비트(MR)</strong> 파일을 올리면 가장 정확합니다. 모든 2트랙 믹싱은 브라우저 안에서 안전하게 처리됩니다.
            </div>

            {/* Dual File Upload Dropzones */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div
                role="button"
                tabIndex={0}
                onClick={() => !vocalDecoding && vocalInputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !vocalDecoding) {
                    e.preventDefault();
                    vocalInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setVocalDragActive(true);
                }}
                onDragLeave={() => setVocalDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setVocalDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !vocalDecoding) void handleSelectTwoTrackFile('vocal', f);
                }}
                className={`flex cursor-pointer flex-col items-start justify-between rounded-xl border px-4 py-4 text-left transition ${
                  vocalDragActive
                    ? 'border-[#1ed760] bg-[#1ed760]/12'
                    : vocalBuffer
                      ? 'border-[#1ed760]/45 bg-[#1ed760]/[0.07] hover:border-[#1ed760]/70'
                      : 'border-dashed border-white/20 bg-[#141419] hover:border-[#1ed760]/50 hover:bg-[#17171e]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[#4ade80]">TRACK 1 · 보컬 (아카펠라)</span>
                  <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-zinc-300">
                    {vocalDecoding ? '불러오는 중...' : vocalBuffer ? '변경' : '파일 선택 / 드롭'}
                  </span>
                </div>
                <div className="mt-2 w-full truncate text-[13.5px] font-semibold text-zinc-100">
                  {vocalFile ? vocalFile.name : '보컬 트랙 (.wav / .mp3 / .flac)'}
                </div>
                <div className="mt-1 text-[11.5px] text-zinc-400">
                  {vocalBuffer
                    ? `길이 ${fmtSec(vocalBuffer.duration)} · 준비 완료`
                    : '반주가 없는 드라이·싱글 보컬 트랙'}
                </div>
              </div>

              <div
                role="button"
                tabIndex={0}
                onClick={() => !beatDecoding && beatInputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !beatDecoding) {
                    e.preventDefault();
                    beatInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setBeatDragActive(true);
                }}
                onDragLeave={() => setBeatDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setBeatDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !beatDecoding) void handleSelectTwoTrackFile('beat', f);
                }}
                className={`flex cursor-pointer flex-col items-start justify-between rounded-xl border px-4 py-4 text-left transition ${
                  beatDragActive
                    ? 'border-sky-400 bg-sky-500/12'
                    : beatBuffer
                      ? 'border-sky-400/45 bg-sky-500/[0.07] hover:border-sky-400/70'
                      : 'border-dashed border-white/20 bg-[#141419] hover:border-sky-400/50 hover:bg-[#17171e]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-sky-300">TRACK 2 · 비트 (MR / 반주)</span>
                  <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-zinc-300">
                    {beatDecoding ? '불러오는 중...' : beatBuffer ? '변경' : '파일 선택 / 드롭'}
                  </span>
                </div>
                <div className="mt-2 w-full truncate text-[13.5px] font-semibold text-zinc-100">
                  {beatFile ? beatFile.name : '비트/MR 트랙 (.wav / .mp3 / .flac)'}
                </div>
                <div className="mt-1 text-[11.5px] text-zinc-400">
                  {beatBuffer
                    ? `길이 ${fmtSec(beatBuffer.duration)} · 준비 완료`
                    : '보컬이 들어갈 스테레오 인스트루멘탈'}
                </div>
              </div>
            </div>

            {/* Diagnostics & 1-Click Sync Recommendation */}
            {vocalBuffer && beatBuffer && twoTrackDiagnostics && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.08] bg-[#141419] px-3.5 py-2.5 text-[11.5px]">
                <div className="flex flex-wrap items-center gap-1.5">
                  {twoTrackDiagnostics.oneSidedFixed && (
                    <span className="rounded-md border border-[#1ed760]/35 bg-[#1ed760]/10 px-2 py-0.5 font-semibold text-[#4ade80]">
                      편측 마이크 자동 모노 교정됨
                    </span>
                  )}
                  {twoTrackDiagnostics.polarityFixed && (
                    <span className="rounded-md border border-[#1ed760]/35 bg-[#1ed760]/10 px-2 py-0.5 font-semibold text-[#4ade80]">
                      보컬 역위상 자동 복원됨
                    </span>
                  )}
                  {twoTrackDiagnostics.beatSpectralLossy && (
                    <span className="rounded-md border border-amber-400/35 bg-amber-500/10 px-2 py-0.5 font-semibold text-amber-200">
                      대역 제한 비트({twoTrackDiagnostics.beatOnsetHz}Hz 컷오프) · 에어 보호
                    </span>
                  )}
                  {!twoTrackDiagnostics.oneSidedFixed &&
                    !twoTrackDiagnostics.polarityFixed &&
                    !twoTrackDiagnostics.beatSpectralLossy && (
                      <span className="text-zinc-400">
                        48kHz 정규화 · 보컬/비트 파일 무결성 확인 완료
                      </span>
                    )}
                </div>

                {twoTrackDiagnostics.syncSuggestion &&
                  twoTrackDiagnostics.syncSuggestion.confidence !== 'low' &&
                  Math.abs(twoTrackDiagnostics.syncSuggestion.offsetMs) >= 10 &&
                  twoTrackSettings.syncOffsetMs !== twoTrackDiagnostics.syncSuggestion.offsetMs && (
                    <div className="flex items-center gap-2">
                      <span className="text-sky-300">
                        추천 싱크:{' '}
                        <strong>
                          {twoTrackDiagnostics.syncSuggestion.offsetMs > 0
                            ? `+${twoTrackDiagnostics.syncSuggestion.offsetMs}`
                            : twoTrackDiagnostics.syncSuggestion.offsetMs}
                          ms
                        </strong>
                      </span>
                      <button
                        type="button"
                        disabled={twoTrackPreviewLoading}
                        onClick={handleApplySuggestedSync}
                        className="rounded-md border border-sky-400/45 bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-200 transition hover:bg-sky-500/25"
                      >
                        추천 싱크 적용
                      </button>
                    </div>
                  )}
              </div>
            )}

            {/* Presets + Fine Tuning */}
            {vocalBuffer && beatBuffer && (
              <>
                {/* Style Presets */}
                <div>
                  <div className="mb-2 text-[12px] font-semibold text-zinc-300">
                    믹스 스타일 프리셋
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {Object.values(TWO_TRACK_PRESETS).map((preset) => {
                      const active = twoTrackPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={twoTrackPreviewLoading}
                          onClick={() => handleSelectPreset(preset.id)}
                          className={`rounded-xl border px-4 py-3 text-left transition ${
                            active
                              ? 'border-[#1ed760]/60 bg-[#1ed760]/12 text-zinc-100'
                              : 'border-white/[0.08] bg-[#16161c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          <div className="text-[13.5px] font-bold">{preset.ko}</div>
                          <div className="mt-0.5 text-[11.5px] opacity-80">{preset.subtitle}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Fine-Tuning Detail Sliders */}
                <div className="rounded-xl border border-white/[0.08] bg-[#141419] p-4">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-zinc-200">
                      세부 설정 (보컬 · 비트 밸런스 및 싱크)
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={twoTrackPreviewLoading}
                        onClick={handleResetTwoTrackPreset}
                        className="rounded-lg border border-white/10 bg-[#1b1b22] px-2.5 py-1 text-[11.5px] text-zinc-300 transition hover:border-white/25"
                      >
                        프리셋 기본값 복원
                      </button>
                      {twoTrackDirty && (
                        <button
                          type="button"
                          disabled={twoTrackPreviewLoading}
                          onClick={() =>
                            void runTwoTrackPreview(
                              vocalBuffer,
                              beatBuffer,
                              twoTrackSettings,
                              twoTrackPreview?.previewStartSec ?? null
                            )
                          }
                          className="rounded-lg bg-[#1ed760] px-3 py-1 text-[11.5px] font-bold text-[#09090b] transition hover:bg-[#32e572] disabled:opacity-50"
                        >
                          세부 설정 반영해 미리듣기 갱신
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {TWO_TRACK_SLIDER_DEFS.map((slider) => {
                      const val = Number(twoTrackSettings[slider.key] ?? 0);
                      const formatted =
                        slider.signed && val > 0 ? `+${val}${slider.unit}` : `${val}${slider.unit}`;
                      return (
                        <label key={slider.key} className="block space-y-1.5">
                          <div className="flex items-center justify-between text-[12px]">
                            <span className="font-medium text-zinc-200">{slider.label}</span>
                            <span className="font-mono-code rounded bg-white/[0.06] px-2 py-0.5 text-[11px] font-semibold text-[#4ade80]">
                              {formatted}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={slider.min}
                            max={slider.max}
                            step={slider.step}
                            value={val}
                            onChange={(e) => handleSliderChange(slider.key, e.target.value)}
                            className="w-full accent-[#1ed760]"
                          />
                          <div className="text-[11px] text-zinc-400">{slider.hint}</div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Preview Loading / Progress / Error */}
                {(twoTrackPreviewLoading || twoTrackRenderLoading) && (
                  <div className="rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.06] px-4 py-4 text-[12.5px] text-zinc-200">
                    <div className="flex items-center justify-between gap-2">
                      <span>
                        {twoTrackProgress?.stage ||
                          '보컬 활성 구간을 찾아 2트랙 7단계 AI 믹스 30초 A/B를 렌더링하는 중...'}
                      </span>
                      <span className="font-mono-code font-bold text-[#4ade80]">
                        {twoTrackProgress?.pct ?? 40}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                      <div
                        className="h-full rounded-full bg-[#1ed760] transition-all duration-300"
                        style={{ width: `${Math.max(8, Math.min(100, twoTrackProgress?.pct ?? 40))}%` }}
                      />
                    </div>
                  </div>
                )}
                {twoTrackPreviewError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                    {twoTrackPreviewError}
                  </div>
                )}

                {/* 2-Track A/B Player & Metrics */}
                {twoTrackPreview && !twoTrackPreviewLoading && (
                  <>
                    <div className="rounded-xl border border-white/[0.08] bg-[#15151b] p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleSwitchAb('before')}
                            className={`rounded-lg px-3.5 py-2 text-[12.5px] font-bold transition ${
                              abMode === 'before'
                                ? 'bg-zinc-200 text-zinc-950'
                                : 'bg-[#1f1f27] text-zinc-300 hover:bg-[#272731]'
                            }`}
                          >
                            원본 합본 (Before)
                          </button>
                          <button
                            type="button"
                            onClick={() => handleSwitchAb('after')}
                            className={`rounded-lg px-3.5 py-2 text-[12.5px] font-bold transition ${
                              abMode === 'after'
                                ? 'bg-[#1ed760] text-[#09090b]'
                                : 'bg-[#1f1f27] text-zinc-300 hover:bg-[#272731]'
                            }`}
                          >
                            2트랙 AI 믹스 (After)
                          </button>
                          <button
                            type="button"
                            onClick={togglePlay}
                            className="ml-1 rounded-lg border border-white/15 bg-[#1d1d24] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#282832]"
                          >
                            {isPlaying ? '일시정지' : '재생'}
                          </button>
                        </div>
                        <div className="font-mono-code text-[12px] text-zinc-400">
                          {fmtSec(playTime)} / {fmtSec(playDur)} ·{' '}
                          {fmtSec(twoTrackPreview.previewStartSec)}~
                          {fmtSec(twoTrackPreview.previewStartSec + twoTrackPreview.clipDurationSec)} · 동일 음량 비교
                        </div>
                      </div>
                    </div>

                    {Array.isArray(twoTrackPreview.summaryActions) &&
                      twoTrackPreview.summaryActions.length > 0 && (
                        <div className="rounded-xl border border-white/[0.08] bg-[#141419] p-4">
                          <div className="mb-2 text-[12px] font-semibold text-zinc-300">
                            적용된 2트랙 믹스 내역
                          </div>
                          <ul className="space-y-1.5 text-[12.5px] text-zinc-200">
                            {twoTrackPreview.summaryActions.map((act, idx) => (
                              <li key={idx} className="flex items-start gap-2">
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]" />
                                <span>{act}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">자동 보컬 밸런스</div>
                        <div className="font-mono-code mt-1 text-[13.5px] font-bold text-zinc-100">
                          {twoTrackPreview.metrics.autoVocalGainDb >= 0 ? '+' : ''}
                          {twoTrackPreview.metrics.autoVocalGainDb} dB
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">자동 볼륨 매칭 완료</div>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">출력 피크 안전선</div>
                        <div className="font-mono-code mt-1 text-[13.5px] font-bold text-[#4ade80]">
                          {twoTrackPreview.metrics.peakCeilingDb} dBFS
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">클리핑 안전선 적용</div>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">미리듣기 구간</div>
                        <div className="font-mono-code mt-1 text-[13.5px] font-bold text-sky-300">
                          {fmtSec(twoTrackPreview.previewStartSec)} ~{' '}
                          {fmtSec(twoTrackPreview.previewStartSec + twoTrackPreview.clipDurationSec)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">보컬이 가장 뚜렷한 30초</div>
                      </div>
                      <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                        <div className="text-[11px] text-zinc-400">전체 길이</div>
                        <div className="font-mono-code mt-1 text-[13.5px] font-bold text-zinc-100">
                          {fmtSec(twoTrackPreview.metrics.totalDurationSec)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-zinc-400">48kHz 브라우저 로컬 믹스</div>
                      </div>
                    </div>

                    {twoTrackRenderError && (
                      <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                        {twoTrackRenderError}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#141419] px-3.5 py-2 text-[12px] text-zinc-300">
                      <span>
                        <strong className="text-[#4ade80]">2트랙 AI 믹스 WAV 저장</strong>은 브라우저
                        로컬 무료 · 마스터링 연결 시 마스터링 패스 적용
                      </span>
                      <span className="text-[11px] text-zinc-400">서버 전송 없음 (Zero-Upload)</span>
                    </div>

                    <div className="flex flex-col gap-3 sm:flex-row">
                      <button
                        type="button"
                        disabled={Boolean(twoTrackRenderLoading)}
                        onClick={() => handleRenderTwoTrackFull(false)}
                        className="flex-1 rounded-xl border border-white/15 bg-[#18181f] px-4 py-3 text-[13.5px] font-semibold text-zinc-100 transition hover:bg-[#22222c] disabled:opacity-50"
                      >
                        {twoTrackRenderLoading === 'wav'
                          ? '풀트랙 2트랙 믹스 WAV 렌더링 중...'
                          : '풀트랙 2트랙 믹스 WAV 저장'}
                      </button>
                      {onOpenMasterWithTrack && (
                        <button
                          type="button"
                          disabled={Boolean(twoTrackRenderLoading)}
                          onClick={() => handleRenderTwoTrackFull(true)}
                          className="analyze-btn flex-1"
                          style={{ marginTop: 0, marginBottom: 0 }}
                        >
                          {twoTrackRenderLoading === 'master'
                            ? 'AI 마스터링 핸드오프 준비 중...'
                            : '이 상태로 AI 마스터링 넘기기 →'}
                        </button>
                      )}
                    </div>

                    {twoTrackDownload?.url && (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.06] px-3.5 py-2.5 text-[12px] text-zinc-200">
                        <span className="truncate">생성 완료: {twoTrackDownload.name}</span>
                        <a
                          href={twoTrackDownload.url}
                          download={twoTrackDownload.name}
                          className="font-semibold text-[#4ade80] underline underline-offset-2"
                        >
                          다시 다운로드
                        </a>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        )}
    </div>
  );
}
