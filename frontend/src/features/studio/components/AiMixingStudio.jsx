import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Disc3, Mic, SlidersHorizontal } from 'lucide-react';
import { API_BASE_URL } from '../utils/studioConstants';
import { getFreshAccessToken } from '../supabaseClient';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { useGlobalPlayer } from '../../../shared/player/GlobalPlayerContext';
import { useStudioPipeline } from '../../../shared/pipeline/StudioPipelineContext';
import { trackFunnel } from '../../../shared/analytics/ga4';
import { StudioAbPlayer } from './StudioAbPlayer';
import { KkiriShellIcon } from '../../../shared/components/KkiriShellIcon';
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
  polishOnly = false,
  shellTokens = 0,
  lang = 'ko',
  isActive = true,
  incomingTrack = null,
  latestAnalyzedTrack = null,
  onConsumeIncomingTrack = null,
  onOpenMasterWithTrack = null,
  onGoSingle = null,
  onOpenAuth = null,
}) {
  const isEn = lang === 'en';
  const navigate = useNavigate();
  const { enqueueFile } = useStudioPipeline();
  const {
    isHubEconomyActive,
    economy: hubEconomy,
    consumeFeature,
    refundFeature,
    openMissionsModal,
  } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const isHubAdmin = Boolean(useUnifiedEconomy && hubEconomy?.is_admin);
  const mixFreeRemaining = hubEconomy?.daily_pass?.mix_free_remaining ?? 0;
  const mixFreeLimit = hubEconomy?.daily_pass?.mix_free_limit ?? 0;
  const mixExtraCost = hubEconomy?.daily_pass?.mix_extra_shell_cost ?? 2;
  const activeMixCost = useUnifiedEconomy
    ? isHubAdmin || mixFreeRemaining > 0
      ? 0
      : mixExtraCost
    : 0;
  const {
    current: gpCurrent,
    isPlaying: gpIsPlaying,
    currentTime: gpCurrentTime,
    duration: gpDuration,
    playTrack,
    loadTrack,
    retireBlobUrl,
    seekToTime,
  } = useGlobalPlayer();
  const mountedRef = useRef(true);
  const retireBlobUrlRef = useRef(retireBlobUrl);
  const gpCurrentRef = useRef(gpCurrent);
  const gpIsPlayingRef = useRef(gpIsPlaying);
  const abModeRef = useRef('after');
  const lastAppliedAnalyzedTsRef = useRef(0);
  const lastManualFileTsRef = useRef(0);
  const fileInputRef = useRef(null);
  const vocalInputRef = useRef(null);
  const beatInputRef = useRef(null);
  const audioRef = useRef(null);
  const abortRef = useRef(null);
  const fullRenderAbortRef = useRef(null);
  const selectSeqRef = useRef(0);
  const twoTrackSelectSeqRef = useRef({ vocal: 0, beat: 0 });
  const twoTrackPrepareRunIdRef = useRef(0);
  const twoTrackRunIdRef = useRef(0);
  const twoTrackWorkerAbortRef = useRef(null);
  const vocalBufferRef = useRef(null);
  const beatBufferRef = useRef(null);
  const forcePreviewRef = useRef(false);
  const previewCacheRef = useRef(new Map());
  const beforeUrlCacheRef = useRef({ file: null, previewId: '', beforeUrl: '' });
  const twoTrackPreviewUrlsRef = useRef({ beforeUrl: '', afterUrl: '' });
  const lastDownloadUrlRef = useRef('');
  const twoTrackDownloadUrlRef = useRef('');

  useEffect(() => {
    retireBlobUrlRef.current = retireBlobUrl;
  }, [retireBlobUrl]);

  useEffect(() => {
    gpCurrentRef.current = gpCurrent;
    gpIsPlayingRef.current = gpIsPlaying;
  }, [gpCurrent, gpIsPlaying]);

  const safeRetireUrl = useCallback((url) => {
    if (!url) return;
    if (retireBlobUrlRef.current) {
      retireBlobUrlRef.current(url);
    } else {
      revokeUrlSafe(url);
    }
  }, []);

  // Top-level workflow mode ('polish' | 'twotrack')
  const [mixMode, setMixMode] = useState('polish');
  const effectiveMixMode = polishOnly ? 'polish' : mixMode;

  // Mode 1: 1-Track Polish state
  const [file, setFile] = useState(null);
  const [analysisPayload, setAnalysisPayload] = useState(null);
  const [highlightOffset, setHighlightOffset] = useState(null);
  const [intensity, setIntensity] = useState('standard');
  const [showPolishDetails, setShowPolishDetails] = useState(false);

  const [previewLoading, setPreviewLoading] = useState(false);
  const [queueRetryMsg, setQueueRetryMsg] = useState('');
  const [previewError, setPreviewError] = useState('');
  const [previewData, setPreviewData] = useState(null);
  const [dailyPreviewRemaining, setDailyPreviewRemaining] = useState(null);

  useEffect(() => {
    if (!user) setDailyPreviewRemaining(null);
  }, [user]);

  // Auto-retry 1-track preview once a guest logs in from the preview login prompt
  useEffect(() => {
    if (
      user?.id &&
      effectiveMixMode === 'polish' &&
      file instanceof File &&
      !previewData &&
      !previewLoading &&
      previewError &&
      previewError.includes('로그인')
    ) {
      setPreviewError('');
      void runMixPreview(file, analysisPayload, intensity, highlightOffset, {
        forcePreview: forcePreviewRef.current,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  const [abMode, setAbMode] = useState('after');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTime, setPlayTime] = useState(0);
  const [playDur, setPlayDur] = useState(30);

  const [renderLoading, setRenderLoading] = useState(''); // '' | 'wav' | 'master'
  const [renderElapsedSec, setRenderElapsedSec] = useState(0);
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

  const isMixProcessing = Boolean(
    previewLoading ||
      renderLoading ||
      vocalDecoding ||
      beatDecoding ||
      twoTrackPreviewLoading ||
      twoTrackRenderLoading,
  );
  const hasMixWork = Boolean(
    isMixProcessing ||
      previewData ||
      lastDownload ||
      vocalFile ||
      beatFile ||
      twoTrackPreview ||
      twoTrackDownload,
  );
  useRegisterWorkGuard('studio-mixing', {
    active: hasMixWork,
    processing: isMixProcessing,
    labelKo: '믹스 · 보정',
    labelEn: 'AI Mix & Polish',
  });

  useEffect(() => {
    abModeRef.current = abMode;
  }, [abMode]);

  useEffect(() => {
    if (!renderLoading) {
      setRenderElapsedSec(0);
      return undefined;
    }
    setRenderElapsedSec(0);
    const id = setInterval(() => {
      setRenderElapsedSec((s) => s + 1);
    }, 1000);
    return () => clearInterval(id);
  }, [renderLoading]);

  const getAbTrack = useCallback(
    (mode) => {
      if (effectiveMixMode === 'twotrack') {
        if (!twoTrackPreview) return null;
        const src = mode === 'after' ? twoTrackPreview.afterUrl : twoTrackPreview.beforeUrl;
        if (!src) return null;
        return {
          id: `mix2:${mode}:${src.slice(-12)}`,
          title: `[${mode === 'after' ? 'After 2트랙 믹스' : 'Before 원본 합본'}] ${vocalFile?.name || '보컬'} + ${beatFile?.name || '비트'}`,
          artist: '스튜디오 · 2트랙 AI 믹스',
          src,
          source: 'studio',
        };
      }
      if (!previewData || previewData.skipped_dsp) return null;
      const src = mode === 'after' ? previewData.after_audio_url : previewData.before_audio_url;
      if (!src) return null;
      const pid = previewData.preview_id || file?.name || 'clip';
      return {
        id: `mix1:${mode}:${pid}:${intensity}`,
        title: `[${mode === 'after' ? 'After 1트랙 보정' : 'Before 원본'}] ${file?.name || '1트랙 보정 30초 비교'}`,
        artist: '스튜디오 · 1트랙 보정',
        src,
        source: 'studio',
      };
    },
    [
      effectiveMixMode,
      twoTrackPreview,
      vocalFile?.name,
      beatFile?.name,
      previewData,
      file?.name,
      intensity,
    ],
  );

  const abAfterTrack = getAbTrack('after');
  const abBeforeTrack = getAbTrack('before');
  const isPreviewInPlayer = Boolean(
    hubEmbedded &&
      gpCurrent &&
      ((abAfterTrack && gpCurrent.id === abAfterTrack.id) ||
        (abBeforeTrack && gpCurrent.id === abBeforeTrack.id)),
  );
  const fallbackClipDur =
    effectiveMixMode === 'twotrack'
      ? twoTrackPreview?.clipDurationSec || playDur || 30
      : previewData?.clip_duration || playDur || 30;
  const effectiveIsPlaying = isPreviewInPlayer ? gpIsPlaying : isPlaying;
  const effectivePlayTime = isPreviewInPlayer ? gpCurrentTime : playTime;
  const effectivePlayDur = isPreviewInPlayer
    ? gpDuration || fallbackClipDur
    : fallbackClipDur;

  useEffect(() => {
    vocalBufferRef.current = vocalBuffer;
  }, [vocalBuffer]);

  useEffect(() => {
    beatBufferRef.current = beatBuffer;
  }, [beatBuffer]);

  useEffect(() => {
    if (!hubEmbedded || !isActive) return;
    if (effectiveMixMode === 'twotrack' && !twoTrackPreview) return;
    if (effectiveMixMode === 'polish' && (!previewData || previewData.skipped_dsp)) return;
    const t = getAbTrack(abModeRef.current);
    if (!t) return;
    if (gpIsPlayingRef.current && gpCurrentRef.current && gpCurrentRef.current.id !== t.id) return;
    loadTrack(t);
  }, [hubEmbedded, isActive, effectiveMixMode, previewData, twoTrackPreview, getAbTrack, loadTrack]);

  useEffect(() => {
    if (!hubEmbedded || !isActive || !lastDownload?.url) return;
    const targetId = `mix1:full:${lastDownload.name}`;
    if (gpIsPlayingRef.current && gpCurrentRef.current && gpCurrentRef.current.id !== targetId) return;
    loadTrack({
      id: targetId,
      title: lastDownload.name,
      artist: 'KKIRI 1트랙 보정 (풀버전)',
      src: lastDownload.url,
      source: 'studio',
    });
  }, [hubEmbedded, isActive, lastDownload, loadTrack]);

  useEffect(() => {
    if (!hubEmbedded || !isActive || !twoTrackDownload?.url) return;
    const targetId = `mix2:full:${twoTrackDownload.name}`;
    if (gpIsPlayingRef.current && gpCurrentRef.current && gpCurrentRef.current.id !== targetId) return;
    loadTrack({
      id: targetId,
      title: twoTrackDownload.name,
      artist: 'KKIRI 2트랙 AI 믹스 (풀버전)',
      src: twoTrackDownload.url,
      source: 'studio',
    });
  }, [hubEmbedded, isActive, twoTrackDownload, loadTrack]);

  // Unmount cleanup
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (abortRef.current) abortRef.current.abort();
      if (fullRenderAbortRef.current) fullRenderAbortRef.current.abort();
      twoTrackRunIdRef.current += 1;
      twoTrackPrepareRunIdRef.current += 1;
      if (twoTrackWorkerAbortRef.current) twoTrackWorkerAbortRef.current.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      safeRetireUrl(lastDownloadUrlRef.current);
      safeRetireUrl(twoTrackDownloadUrlRef.current);
      safeRetireUrl(twoTrackPreviewUrlsRef.current.beforeUrl);
      safeRetireUrl(twoTrackPreviewUrlsRef.current.afterUrl);
    };
  }, [safeRetireUrl]);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsPlaying(false);
    setPlayTime(0);
  };

  const handleSwitchWorkflow = (nextMode) => {
    if (polishOnly || nextMode === mixMode) return;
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
    if (!user) {
      stopAudio();
      setPreviewLoading(false);
      setQueueRetryMsg('');
      setPreviewData(null);
      setPreviewError(
        '1트랙 빠른 보정 30초 무료 비교는 로그인 후 매일 6회 이용할 수 있습니다. (보컬+비트 2트랙 믹스는 로그인 없이도 무제한 무료!)',
      );
      return;
    }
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
    trackFunnel('mix', 'start');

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

      const accessToken = await getFreshAccessToken().catch(() => '');
      return fetch(`${API_BASE_URL}/api/mix/preview`, {
        method: 'POST',
        headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {},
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
      if (ctrl.signal.aborted || abortRef.current !== ctrl || !mountedRef.current) {
        return;
      }
      if (!res.ok) {
        if (res.status === 429) {
          setDailyPreviewRemaining(0);
        }
        if (res.status === 503) {
          throw new Error(data.detail || KKIRI_BUSY_MSG);
        }
        throw new Error(data.detail || '1트랙 보정 미리듣기 생성에 실패했습니다.');
      }
      if (typeof data.daily_preview_remaining === 'number') {
        setDailyPreviewRemaining(data.daily_preview_remaining);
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
      trackFunnel('mix', 'success');
    } catch (err) {
      if (err?.name === 'AbortError' || ctrl.signal.aborted || abortRef.current !== ctrl || !mountedRef.current) {
        return;
      }
      trackFunnel('mix', 'fail');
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
    if (twoTrackWorkerAbortRef.current) twoTrackWorkerAbortRef.current.abort();
    const workerCtrl = new AbortController();
    twoTrackWorkerAbortRef.current = workerCtrl;

    stopAudio();
    setTwoTrackPreviewLoading(true);
    setTwoTrackPreviewError('');
    setTwoTrackProgress({ pct: 12, stage: '2트랙 믹스 워커 시작 중...' });
    trackFunnel('mix', 'start');

    try {
      const res = await renderTwoTrackMix({
        vocalTrack: vTrack,
        beatTrack: bTrack,
        presetId: presetOverride || twoTrackPresetId,
        settings: targetSettings,
        mode: 'preview',
        previewStartSec: startSecOverride,
        clipDurationSec: 30,
        signal: workerCtrl.signal,
        onProgress: (info) => {
          if (twoTrackRunIdRef.current === runId && mountedRef.current) {
            setTwoTrackProgress(info);
          }
        },
      });

      if (twoTrackRunIdRef.current !== runId || workerCtrl.signal.aborted || !mountedRef.current) {
        revokeUrlSafe(res.beforeUrl);
        revokeUrlSafe(res.afterUrl);
        return;
      }

      safeRetireUrl(twoTrackPreviewUrlsRef.current.beforeUrl);
      safeRetireUrl(twoTrackPreviewUrlsRef.current.afterUrl);
      twoTrackPreviewUrlsRef.current = {
        beforeUrl: res.beforeUrl,
        afterUrl: res.afterUrl,
      };

      setTwoTrackPreview(res);
      setTwoTrackDirty(false);
      setAbMode('after');
      setPlayDur(Number(res.clipDurationSec || 30));
      trackFunnel('mix', 'success');
    } catch (err) {
      if (err?.name === 'AbortError' || workerCtrl.signal.aborted || !mountedRef.current) {
        return;
      }
      if (twoTrackRunIdRef.current === runId) {
        trackFunnel('mix', 'fail');
        setTwoTrackPreviewError(err?.message || '2트랙 AI 믹스 미리듣기 생성 중 오류가 발생했습니다.');
      }
    } finally {
      if (twoTrackRunIdRef.current === runId && mountedRef.current) {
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

    const nowTs = Date.now();
    lastAppliedAnalyzedTsRef.current = Math.max(
      lastAppliedAnalyzedTsRef.current,
      latestAnalyzedTrack?.ts || 0,
      nowTs,
    );
    lastManualFileTsRef.current = nowTs;

    setMixMode(polishOnly ? 'polish' : incomingTrack.mode === 'twotrack' ? 'twotrack' : 'polish');
    forcePreviewRef.current = false;
    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: f, previewId: pid, beforeUrl: '' };

    setFile(f);
    setAnalysisPayload(anal);
    setHighlightOffset(hl);
    setIntensity('standard');
    setShowPolishDetails(false);
    safeRetireUrl(lastDownloadUrlRef.current);
    lastDownloadUrlRef.current = '';
    setLastDownload(null);
    setRenderError('');
    runMixPreview(f, anal, 'standard', hl, { forcePreview: false });
    onConsumeIncomingTrack?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingTrack, polishOnly]);

  // Auto-sync newly analyzed track when user switches to the AI Mix+Polish tab
  useEffect(() => {
    if (!isActive || effectiveMixMode !== 'polish' || incomingTrack?.file) return;
    const f = latestAnalyzedTrack?.file;
    if (!(f instanceof File)) return;
    const analyzedTs = Number(latestAnalyzedTrack.ts || 0);
    if (
      analyzedTs <= lastAppliedAnalyzedTsRef.current ||
      analyzedTs <= lastManualFileTsRef.current
    ) {
      return;
    }

    lastAppliedAnalyzedTsRef.current = analyzedTs;
    const hl = latestAnalyzedTrack.highlightOffset ?? null;
    const pid = latestAnalyzedTrack.masterPreviewId || '';
    const anal = latestAnalyzedTrack.analysisResult || null;

    forcePreviewRef.current = false;
    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: f, previewId: pid, beforeUrl: '' };

    setFile(f);
    setAnalysisPayload(anal);
    setHighlightOffset(hl);
    setIntensity('standard');
    setShowPolishDetails(false);
    safeRetireUrl(lastDownloadUrlRef.current);
    lastDownloadUrlRef.current = '';
    setLastDownload(null);
    setRenderError('');
    runMixPreview(f, anal, 'standard', hl, { forcePreview: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, effectiveMixMode, latestAnalyzedTrack, incomingTrack]);

  // Mode 1 file pick
  const handleSelectFile = async (rawFile) => {
    if (!rawFile) return;
    const seq = ++selectSeqRef.current;
    const check = await validateAudioFileClient(rawFile, { isEn, maxMb: 80 });
    if (seq !== selectSeqRef.current || !mountedRef.current) return;
    if (!check.ok) {
      toast.error(check.message || '지원하지 않는 오디오 파일입니다.');
      return;
    }
    lastManualFileTsRef.current = Date.now();
    forcePreviewRef.current = false;
    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: rawFile, previewId: '', beforeUrl: '' };
    setFile(rawFile);
    setAnalysisPayload(null);
    setHighlightOffset(null);
    safeRetireUrl(lastDownloadUrlRef.current);
    lastDownloadUrlRef.current = '';
    setLastDownload(null);
    setRenderError('');
    runMixPreview(rawFile, null, intensity, null, { forcePreview: false });
  };

  // Mode 2 file picks (shared AudioContext PCM decode + Web Worker 48kHz prepare)
  const prepareAndPreviewTwoTrack = async (vPcm, bPcm) => {
    const prepId = ++twoTrackPrepareRunIdRef.current;
    twoTrackRunIdRef.current += 1;
    if (twoTrackWorkerAbortRef.current) twoTrackWorkerAbortRef.current.abort();
    const workerCtrl = new AbortController();
    twoTrackWorkerAbortRef.current = workerCtrl;

    safeRetireUrl(twoTrackPreviewUrlsRef.current.beforeUrl);
    safeRetireUrl(twoTrackPreviewUrlsRef.current.afterUrl);
    twoTrackPreviewUrlsRef.current = { beforeUrl: '', afterUrl: '' };
    setTwoTrackDiagnostics(null);
    setTwoTrackPreview(null);
    setTwoTrackPreviewLoading(true);
    setTwoTrackPreviewError('');
    setTwoTrackProgress({ pct: 10, stage: '48kHz 변환 및 싱크·대역폭 분석 중...' });
    try {
      const prep = await prepareTwoTrackPair({
        vocalTrack: vPcm,
        beatTrack: bPcm,
        signal: workerCtrl.signal,
        onProgress: (info) => {
          if (twoTrackPrepareRunIdRef.current === prepId && mountedRef.current) {
            setTwoTrackProgress(info);
          }
        },
      });
      if (twoTrackPrepareRunIdRef.current !== prepId || workerCtrl.signal.aborted || !mountedRef.current) {
        return;
      }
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
      vocalBufferRef.current = vReady;
      beatBufferRef.current = bReady;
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
      if (err?.name === 'AbortError' || workerCtrl.signal.aborted || !mountedRef.current) {
        return;
      }
      if (twoTrackPrepareRunIdRef.current === prepId) {
        setTwoTrackPreviewError(err?.message || '2트랙 사전 분석 중 오류가 발생했습니다.');
        setTwoTrackPreviewLoading(false);
        setTwoTrackProgress(null);
      }
    }
  };

  const handleSelectTwoTrackFile = async (kind, rawFile) => {
    if (!rawFile || twoTrackRenderLoading) return;
    const seq = ++twoTrackSelectSeqRef.current[kind];
    const check = await validateAudioFileClient(rawFile, { isEn, maxMb: 150 });
    if (seq !== twoTrackSelectSeqRef.current[kind] || !mountedRef.current) return;
    if (!check.ok) {
      toast.error(check.message || '지원하지 않는 오디오 파일입니다.');
      return;
    }

    twoTrackPrepareRunIdRef.current += 1;
    twoTrackRunIdRef.current += 1;
    if (twoTrackWorkerAbortRef.current) twoTrackWorkerAbortRef.current.abort();

    safeRetireUrl(twoTrackPreviewUrlsRef.current.beforeUrl);
    safeRetireUrl(twoTrackPreviewUrlsRef.current.afterUrl);
    twoTrackPreviewUrlsRef.current = { beforeUrl: '', afterUrl: '' };
    setTwoTrackPreview(null);
    setTwoTrackDiagnostics(null);
    setTwoTrackPreviewError('');
    setTwoTrackRenderError('');
    safeRetireUrl(twoTrackDownloadUrlRef.current);
    twoTrackDownloadUrlRef.current = '';
    setTwoTrackDownload(null);

    if (kind === 'vocal') {
      setVocalFile(rawFile);
      setVocalDecoding(true);
      try {
        const decoded = await decodeAudioFileToPcm(rawFile, { isVocal: true });
        if (seq !== twoTrackSelectSeqRef.current.vocal || !mountedRef.current) return;
        vocalBufferRef.current = decoded;
        setVocalBuffer(decoded);
        if (beatBufferRef.current) {
          await prepareAndPreviewTwoTrack(decoded, beatBufferRef.current);
        }
      } catch (err) {
        if (seq !== twoTrackSelectSeqRef.current.vocal || !mountedRef.current) return;
        vocalBufferRef.current = null;
        setVocalFile(null);
        setVocalBuffer(null);
        toast.error(err?.message || '보컬 파일을 디코딩할 수 없습니다.');
      } finally {
        if (seq === twoTrackSelectSeqRef.current.vocal && mountedRef.current) {
          setVocalDecoding(false);
        }
      }
      return;
    }

    setBeatFile(rawFile);
    setBeatDecoding(true);
    try {
      const decoded = await decodeAudioFileToPcm(rawFile, { isVocal: false });
      if (seq !== twoTrackSelectSeqRef.current.beat || !mountedRef.current) return;
      beatBufferRef.current = decoded;
      setBeatBuffer(decoded);
      if (vocalBufferRef.current) {
        await prepareAndPreviewTwoTrack(vocalBufferRef.current, decoded);
      }
    } catch (err) {
      if (seq !== twoTrackSelectSeqRef.current.beat || !mountedRef.current) return;
      beatBufferRef.current = null;
      setBeatFile(null);
      setBeatBuffer(null);
      toast.error(err?.message || '비트(MR) 파일을 디코딩할 수 없습니다.');
    } finally {
      if (seq === twoTrackSelectSeqRef.current.beat && mountedRef.current) {
        setBeatDecoding(false);
      }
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
    if (twoTrackRenderLoading) return;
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
    if (effectiveMixMode === 'twotrack') {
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
    if (hubEmbedded) {
      const activeTrack = getAbTrack(abModeRef.current);
      if (activeTrack) {
        playTrack(activeTrack);
      }
      return;
    }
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
    if (nextMode === abMode) return;
    if (hubEmbedded) {
      const t = isPreviewInPlayer ? gpCurrentTime : playTime;
      const wasPlaying = isPreviewInPlayer && gpIsPlaying;
      setAbMode(nextMode);
      const nextTrack = getAbTrack(nextMode);
      if (nextTrack) {
        if (wasPlaying) {
          playTrack(nextTrack, undefined, { startAt: t, forcePlay: true });
        } else {
          loadTrack(nextTrack);
          if (t > 0) seekToTime(t);
        }
      }
      return;
    }
    const urls = getActiveUrls();
    if (!urls.before && !urls.after) return;
    const curSec = audioRef.current ? audioRef.current.currentTime : playTime;
    const wasPlaying = isPlaying;
    setAbMode(nextMode);
    if (wasPlaying) {
      const nextUrl = nextMode === 'before' ? urls.before : urls.after;
      startAudioUrl(nextUrl, curSec);
    }
  };

  const handleSeek = (val) => {
    if (hubEmbedded) {
      const dur = (isPreviewInPlayer && gpDuration > 0 ? gpDuration : fallbackClipDur) || 30;
      const nextTime = (Number(val) / 1000) * dur;
      const activeTrack = getAbTrack(abModeRef.current);
      if (isPreviewInPlayer) {
        seekToTime(nextTime);
      } else if (activeTrack) {
        loadTrack(activeTrack);
        seekToTime(nextTime);
      }
      setPlayTime(nextTime);
      return;
    }
    const dur = audioRef.current?.duration || fallbackClipDur || 30;
    const nextTime = (Number(val) / 1000) * dur;
    if (audioRef.current && Number.isFinite(nextTime)) {
      audioRef.current.currentTime = nextTime;
    }
    setPlayTime(nextTime);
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
        mixFreeLimit <= 0
          ? polishOnly
            ? `1트랙 풀트랙 저장·마스터링 전달에는 조개 ${activeMixCost}개가 필요합니다. (현재 ${shellTokens}개)`
            : `1트랙 풀트랙 저장·마스터링 전달에는 조개 ${activeMixCost}개가 필요합니다. (현재 ${shellTokens}개) · 보컬+비트가 있다면 2트랙 AI 믹스는 무제한 무료예요!`
          : `오늘 1트랙 무료 보정 횟수를 모두 사용했습니다. 추가 저장·마스터링 전달에는 조개 ${activeMixCost}개가 필요합니다. (현재 ${shellTokens}개)`
      );
      openMissionsModal();
      return;
    }
    if (fullRenderAbortRef.current) fullRenderAbortRef.current.abort();
    const renderCtrl = new AbortController();
    fullRenderAbortRef.current = renderCtrl;

    setRenderLoading(forMastering ? 'master' : 'wav');
    setRenderError('');
    trackFunnel('mix', 'start');
    let hubConsumed = null;
    let refunded = false;
    const refundOnce = async () => {
      if (!hubConsumed || refunded) return false;
      refunded = true;
      await refundFeature('ai_mixing', hubConsumed.shells_spent ?? 0);
      return true;
    };
    try {
      const token = await getFreshAccessToken();
      if (renderCtrl.signal.aborted || !mountedRef.current) return;
      if (!token) {
        onOpenAuth?.();
        setRenderError('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }

      if (useUnifiedEconomy) {
        try {
          hubConsumed = await consumeFeature('ai_mixing');
        } catch (econErr) {
          if (mountedRef.current) {
            setRenderError(
              econErr?.message || '오늘 1트랙 AI 보정 이용 한도 또는 조개를 확인해 주세요.'
            );
          }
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
            headers: {
              Authorization: `Bearer ${token}`,
              ...(useUnifiedEconomy && hubConsumed
                ? {
                    'X-KKIRI-Hub-Consumed': '1',
                    ...(hubConsumed.delegation_token
                      ? { 'X-KKIRI-Hub-Token': hubConsumed.delegation_token }
                      : {}),
                  }
                : {}),
            },
            body: fd,
            signal: renderCtrl.signal,
          }),
        {
          signal: renderCtrl.signal,
          onRetry: (attempt, maxRetries) => {
            if (mountedRef.current) {
              setQueueRetryMsg(
                `풀트랙 렌더링 대기 중이에요 (잠시 후 자동 재시도 ${attempt}/${maxRetries})...`
              );
            }
          },
        }
      );
      if (renderCtrl.signal.aborted || !mountedRef.current) {
        await refundOnce().catch(() => {
          // ignore refund error during abort
        });
        return;
      }
      setQueueRetryMsg('');
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        if (res.status === 503) {
          throw new Error(err.detail || KKIRI_BUSY_MSG);
        }
        throw new Error(err.detail || '풀트랙 1트랙 보정 렌더링에 실패했습니다.');
      }

      const blob = await res.blob();
      if (renderCtrl.signal.aborted || !mountedRef.current) {
        await refundOnce().catch(() => {
          // ignore refund error during abort
        });
        return;
      }
      const metricsObj = decodeBase64JsonHeader(res.headers.get('X-KKIRI-Mix-Metrics'));
      const handoffObj = decodeBase64JsonHeader(res.headers.get('X-KKIRI-Mix-Handoff'));
      const stem = (file.name || 'track').replace(/\.[^.]+$/, '');
      const outName = `${stem}_KKIRI_POLISH_${intensity}.wav`;

      if (forMastering) {
        trackFunnel('mix', 'success');
        const mixedFile = new File([blob], outName, { type: 'audio/wav' });
        toast.success('1트랙 보정 완료! 보호 모드로 AI 마스터링에 연결합니다.');
        onOpenMasterWithTrack?.({
          file: mixedFile,
          fileName: outName,
          originalFileName: analysisPayload?.file_name || file.name,
          highlightOffset,
          mixHandoff: handoffObj,
        });
        return;
      }

      const dlUrl = URL.createObjectURL(blob);
      if (renderCtrl.signal.aborted || !mountedRef.current) {
        revokeUrlSafe(dlUrl);
        await refundOnce().catch(() => {
          // ignore refund error during abort
        });
        return;
      }
      safeRetireUrl(lastDownloadUrlRef.current);
      const outFile = new File([blob], outName, { type: 'audio/wav' });
      lastDownloadUrlRef.current = dlUrl;
      setLastDownload({ url: dlUrl, name: outName, metrics: metricsObj, file: outFile });
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      trackFunnel('mix', 'success');
      toast.success('24-bit WAV 풀트랙 1트랙 보정 파일 저장이 시작되었습니다.');
    } catch (err) {
      if (err?.name === 'AbortError' || renderCtrl.signal.aborted) {
        await refundOnce().catch(() => {
          // ignore refund error during abort
        });
        return;
      }
      trackFunnel('mix', 'fail');
      if (mountedRef.current) setQueueRetryMsg('');
      let baseMsg = err?.message || '풀트랙 렌더링 중 오류가 발생했습니다.';
      if (hubConsumed && !refunded) {
        try {
          await refundOnce();
          if (!isHubAdmin) {
            baseMsg +=
              (hubConsumed.shells_spent ?? 0) > 0
                ? ` (사용한 조개 ${hubConsumed.shells_spent}개가 즉시 환불되었습니다.)`
                : ' (오늘 무료 보정 횟수가 즉시 복구되었습니다.)';
          }
        } catch {
          // ignore refund error so original message stays visible
        }
      }
      if (mountedRef.current) setRenderError(baseMsg);
    } finally {
      if (fullRenderAbortRef.current === renderCtrl) {
        fullRenderAbortRef.current = null;
      }
      if (mountedRef.current) setRenderLoading('');
    }
  };

  // Mode 2 Full Render
  const handleRenderTwoTrackFull = async (forMastering) => {
    if (!vocalBuffer || !beatBuffer) return;
    if (forMastering && !user) {
      onOpenAuth?.();
      return;
    }

    if (twoTrackWorkerAbortRef.current) twoTrackWorkerAbortRef.current.abort();
    const workerCtrl = new AbortController();
    twoTrackWorkerAbortRef.current = workerCtrl;

    setTwoTrackRenderLoading(forMastering ? 'master' : 'wav');
    setTwoTrackRenderError('');
    setTwoTrackProgress({ pct: 8, stage: '풀트랙 2트랙 AI 믹스 워커 준비 중...' });
    trackFunnel('mix', 'start');
    try {
      const fullRes = await renderTwoTrackMix({
        vocalTrack: vocalBuffer,
        beatTrack: beatBuffer,
        presetId: twoTrackPresetId,
        settings: twoTrackSettings,
        mode: forMastering ? 'full_mastering' : 'full_download',
        signal: workerCtrl.signal,
        onProgress: (info) => {
          if (!workerCtrl.signal.aborted && mountedRef.current) {
            setTwoTrackProgress(info);
          }
        },
      });

      if (workerCtrl.signal.aborted || !mountedRef.current) return;

      const stem = (vocalFile?.name || beatFile?.name || 'kkiri_mix').replace(/\.[^.]+$/, '');
      const outName = `${stem}_KKIRI_2TRACK_MIX.wav`;
      const outBitDepth = fullRes.metrics?.bitDepth ?? 24;

      if (forMastering) {
        trackFunnel('mix', 'success');
        const mixedFile = new File([fullRes.wavBlob], outName, { type: 'audio/wav' });
        toast.success(
          outBitDepth === 16
            ? '보컬+비트 2트랙 믹스 완료! 4분 30초 이상 대용량 곡이라 80MB 업로드 제한에 맞춰 16-bit WAV(TPDF 디더링)로 AI 마스터링에 연결합니다.'
            : '보컬+비트 2트랙 AI 믹스 완료! 2트랙 보호 모드로 AI 마스터링에 연결합니다.'
        );
        onOpenMasterWithTrack?.({
          file: mixedFile,
          fileName: outName,
          originalFileName: vocalFile?.name || beatFile?.name || outName,
          highlightOffset: twoTrackPreview?.previewStartSec ?? null,
          mixHandoff: fullRes.mixHandoff || { already_mixed: true, flow: '2track' },
        });
        return;
      }

      const dlUrl = URL.createObjectURL(fullRes.wavBlob);
      if (workerCtrl.signal.aborted || !mountedRef.current) {
        revokeUrlSafe(dlUrl);
        return;
      }
      safeRetireUrl(twoTrackDownloadUrlRef.current);
      const outFile = new File([fullRes.wavBlob], outName, { type: 'audio/wav' });
      twoTrackDownloadUrlRef.current = dlUrl;
      setTwoTrackDownload({ url: dlUrl, name: outName, metrics: fullRes.metrics, file: outFile });
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      trackFunnel('mix', 'success');
      toast.success(
        outBitDepth === 16
          ? '4분 30초 이상 대용량 곡이라 16-bit WAV(TPDF 디더링)로 자동 저장이 시작되었습니다.'
          : '24-bit WAV 2트랙 믹스 저장이 시작되었습니다.'
      );
    } catch (err) {
      if (err?.name === 'AbortError' || workerCtrl.signal.aborted || !mountedRef.current) {
        return;
      }
      trackFunnel('mix', 'fail');
      setTwoTrackRenderError(err?.message || '2트랙 풀트랙 렌더링 중 오류가 발생했습니다.');
    } finally {
      if (twoTrackWorkerAbortRef.current === workerCtrl) {
        twoTrackWorkerAbortRef.current = null;
        if (mountedRef.current) {
          setTwoTrackRenderLoading('');
          setTwoTrackProgress(null);
        }
      }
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
  const isSessionLoaded =
    effectiveMixMode === 'polish' ? Boolean(file && analysisPayload) : Boolean(vocalBuffer && beatBuffer);
  const activePolishIntensityOpt =
    INTENSITY_OPTIONS.find((opt) => opt.id === intensity) || INTENSITY_OPTIONS[1];
  const activeTwoTrackPresetObj =
    TWO_TRACK_PRESETS[twoTrackPresetId] || TWO_TRACK_PRESETS.clean;
  const activeTwoTrackSettings = activeTwoTrackPresetObj.settings || {};
  const activeTwoTrackProfile = activeTwoTrackPresetObj.dspProfile || {};
  const activeVocalTargetLu = activeTwoTrackProfile.vocalTargetLu ?? 0;
  const twoTrackProfileMeters = [
    {
      label: '보컬 선명도',
      pct: activeTwoTrackSettings.clarity ?? 55,
      value: `${activeTwoTrackSettings.clarity ?? 55}%`,
    },
    {
      label: '압축 · 펀치감',
      pct: activeTwoTrackSettings.compression ?? 45,
      value: `${activeTwoTrackSettings.compression ?? 45}% · FET ${activeTwoTrackProfile.fetRatio ?? 4.5}:1 / Opto ${activeTwoTrackProfile.optoRatio ?? 2.8}:1`,
    },
    {
      label: '공간감 (리버브)',
      pct: activeTwoTrackSettings.reverb ?? 28,
      value: `${activeTwoTrackSettings.reverb ?? 28}% · 프리딜레이 ${activeTwoTrackProfile.preDelayMs ?? 28}ms`,
    },
    {
      label: '비트 포켓',
      pct: activeTwoTrackSettings.beatPocket ?? 50,
      value: `${activeTwoTrackSettings.beatPocket ?? 50}% · 타깃 ${activeVocalTargetLu > 0 ? `+${activeVocalTargetLu}` : activeVocalTargetLu}LU`,
    },
  ];
  const twoTrackProfileChips = [
    { label: 'HPF 로우컷', value: `${activeTwoTrackSettings.hpfHz ?? 90}Hz` },
    { label: '치찰음 디에서', value: `${activeTwoTrackSettings.deEss ?? 45}%` },
    { label: '슬랩백 딜레이', value: `${activeTwoTrackProfile.slapGainDb ?? -21}dB` },
  ];
  const twoTrackEngineCompact = [
    { num: '01', name: '싱크 정렬 · 노이즈·공명 정리', spec: '±200ms · HPF · 머드 컷' },
    { num: '02', name: '보컬 라이더 · 2단 컴프 · 디에서', spec: '1176 FET → LA-2A · 6kHz' },
    { num: '03', name: '덕킹 리버브 · 6밴드 비트 포켓', spec: '슬랩백 · 120Hz SC · 글루' },
  ];
  const polishProfileMap = {
    gentle: [
      { label: '저역 · 먹먹함 정리', pct: 32, value: '32%' },
      { label: '보컬 포켓 선명도', pct: 38, value: '38%' },
      { label: '치찰음 · 고역 가드', pct: 42, value: '42%' },
      { label: '원곡 톤 보존율', pct: 92, value: '92%' },
    ],
    standard: [
      { label: '저역 · 먹먹함 정리', pct: 62, value: '62%' },
      { label: '보컬 포켓 선명도', pct: 65, value: '65%' },
      { label: '치찰음 · 고역 가드', pct: 64, value: '64%' },
      { label: '원곡 톤 보존율', pct: 74, value: '74%' },
    ],
    strong: [
      { label: '저역 · 먹먹함 정리', pct: 86, value: '86%' },
      { label: '보컬 포켓 선명도', pct: 84, value: '84%' },
      { label: '치찰음 · 고역 가드', pct: 82, value: '82%' },
      { label: '원곡 톤 보존율', pct: 52, value: '52%' },
    ],
  };
  const polishProfileMeters = polishProfileMap[intensity] || polishProfileMap.standard;
  const polishProfileChips = [
    { label: 'True-Peak', value: '-1.0 dBTP' },
    { label: '음압 변화', value: '동일 유지' },
    { label: '처리 방식', value: 'M/S 안전 한도' },
  ];
  const polishEngineCompact = [
    { num: '01', name: 'M/S 저역 로우컷 · 먹먹함 정리', spec: 'Mid/Side · 170~400Hz' },
    { num: '02', name: '거친 중고역 · 보컬 포켓 · 디에서', spec: '2~4.8k · 4.5~8kHz' },
    { num: '03', name: '공기감 가드 · True-Peak 마감', spec: '9.2/11.5k · -1.0 dBTP' },
  ];

  return (
    <div className="app-stage-container" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {/* Hidden Inputs (always mounted once) */}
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

      {hubEmbedded && !polishOnly && !isSessionLoaded ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
          {/* Left 7 Cols: Main Mix & Polish Workbench */}
          <section className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-6 lg:col-span-7">
            <div className="border-b border-white/[0.07] pb-4">
              <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-white sm:text-[18px]">
                사운드 믹스 · 보정
              </h2>
              <p className="mt-1 text-[12.5px] leading-snug text-zinc-400">
                2트랙(보컬+비트) 정밀 믹싱 또는 1트랙 빠른 보정을 선택하세요.
              </p>
            </div>

            {/* Compact 2-Mode Switch Bar */}
            <div className="mt-4 grid grid-cols-1 gap-2 rounded-xl border border-white/[0.08] bg-[#0d0d11] p-1.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleSwitchWorkflow('polish')}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition ${
                  effectiveMixMode === 'polish'
                    ? 'border-[#1ed760]/55 bg-[#0d2918] text-white'
                    : 'border-transparent text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200'
                }`}
              >
                <span className="text-[13px] font-bold">1트랙 빠른 보정</span>
                <span
                  className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                    effectiveMixMode === 'polish'
                      ? 'border-[#1ed760]/35 bg-[#123820] text-[#4ade80]'
                      : 'border-white/[0.08] bg-[#16161d] text-zinc-400'
                  }`}
                >
                  합본 · 분석 연동
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleSwitchWorkflow('twotrack')}
                className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 text-left transition ${
                  effectiveMixMode === 'twotrack'
                    ? 'border-[#1ed760]/55 bg-[#0d2918] text-white'
                    : 'border-transparent text-zinc-400 hover:bg-white/[0.03] hover:text-zinc-200'
                }`}
              >
                <span className="text-[13px] font-bold">2트랙 AI 믹스</span>
                <span
                  className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                    effectiveMixMode === 'twotrack'
                      ? 'border-[#1ed760]/35 bg-[#123820] text-[#4ade80]'
                      : 'border-white/[0.08] bg-[#16161d] text-zinc-400'
                  }`}
                >
                  보컬 + 비트
                </span>
              </button>
            </div>

            {effectiveMixMode === 'polish' ? (
              <>
                {/* 1-Track Polish Ready Dot-Grid Panel */}
                <div className="relative mt-4 flex flex-1 flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-[#1ed760]/35 bg-[#0d0d11] px-5 py-9 text-center">
                  <div
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:20px_20px]"
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_at_top,rgba(30,215,96,0.14),transparent_70%)]"
                    aria-hidden="true"
                  />
                  <div className="relative z-10 flex flex-col items-center">
                    <div
                      className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl border border-[#1ed760]/35 bg-[#0d2918] text-[#1ed760] shadow-[0_0_24px_rgba(30,215,96,0.18)]"
                      aria-hidden="true"
                    >
                      <SlidersHorizontal className="h-5 w-5" strokeWidth={2.2} />
                    </div>
                    <h3 className="text-[15.5px] font-extrabold tracking-[-0.01em] text-white">
                      곡 분석 후 맞춤 보정이 열려요
                    </h3>
                    <p className="mt-1.5 max-w-sm text-[12px] text-zinc-400">
                      진단 수치 기준으로 먹먹함·보컬 묻힘·치찰음만 정리합니다.
                    </p>
                    <button
                      type="button"
                      onClick={() => handleSwitchWorkflow('twotrack')}
                      className="mt-3.5 cursor-pointer text-[12px] font-semibold text-[#4ade80] underline underline-offset-4 transition hover:text-[#86efac]"
                    >
                      2트랙 AI 믹스 바로 쓰기 →
                    </button>
                  </div>
                </div>

                {/* Pre-Set Polish Intensity Rack */}
                <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#0e0e13] p-4">
                  <div className="mb-2 text-[11.5px] font-bold text-zinc-300">보정 강도 미리 선택</div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {INTENSITY_OPTIONS.map((opt) => {
                      const active = intensity === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setIntensity(opt.id)}
                          className={`cursor-pointer rounded-lg border px-2 py-2 text-center text-[12px] font-bold transition ${
                            active
                              ? 'border-[#1ed760]/60 bg-[#0d2918] text-white'
                              : 'border-white/[0.08] bg-[#15151c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          {opt.ko.replace(' (추천)', '')}
                          {opt.id === 'standard' && (
                            <span className="ml-1 text-[9.5px] font-bold text-[#4ade80]">추천</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[11px] leading-snug text-zinc-400">
                    {activePolishIntensityOpt.desc}
                  </p>
                </div>
              </>
            ) : (
              <>
                {/* 2-Track Stem Dot-Grid Dropzones */}
                <div className="mt-4 grid flex-1 grid-cols-1 gap-3 sm:grid-cols-2">
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => !vocalDecoding && !twoTrackRenderLoading && vocalInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !vocalDecoding && !twoTrackRenderLoading) {
                        e.preventDefault();
                        vocalInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!twoTrackRenderLoading) setVocalDragActive(true);
                    }}
                    onDragLeave={() => setVocalDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setVocalDragActive(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f && !vocalDecoding && !twoTrackRenderLoading) void handleSelectTwoTrackFile('vocal', f);
                    }}
                    className={`relative flex min-h-[192px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-4 py-6 text-center transition ${
                      vocalDragActive || vocalBuffer
                        ? 'border-[#1ed760]/70 bg-[#0f1612]'
                        : 'border-[#1ed760]/35 bg-[#0d0d11] hover:border-[#1ed760]/70 hover:bg-[#0f1310]'
                    }`}
                  >
                    <div
                      className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:18px_18px]"
                      aria-hidden="true"
                    />
                    <div className="relative z-10 flex w-full flex-col items-center">
                      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-[#1ed760]/35 bg-[#0d2918] text-[#1ed760]">
                        {vocalBuffer ? (
                          <CheckCircle2 className="h-5 w-5" strokeWidth={2.2} />
                        ) : (
                          <Mic className="h-5 w-5" strokeWidth={2.2} />
                        )}
                      </div>
                      <span className="font-mono-code rounded-md border border-white/[0.09] bg-[#16161d] px-2 py-0.5 text-[10px] font-bold text-[#4ade80]">
                        TRACK 1 · 보컬
                      </span>
                      <div className="mt-2 w-full truncate text-[13.5px] font-extrabold text-white">
                        {vocalDecoding
                          ? '보컬 불러오는 중...'
                          : vocalFile
                            ? vocalFile.name
                            : '보컬(아카펠라) 선택'}
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-400">
                        {vocalBuffer
                          ? `${fmtSec(vocalBuffer.duration)} · 준비 완료`
                          : '드라이 보컬 · WAV · MP3 · FLAC'}
                      </div>
                    </div>
                  </div>

                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => !beatDecoding && !twoTrackRenderLoading && beatInputRef.current?.click()}
                    onKeyDown={(e) => {
                      if ((e.key === 'Enter' || e.key === ' ') && !beatDecoding && !twoTrackRenderLoading) {
                        e.preventDefault();
                        beatInputRef.current?.click();
                      }
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!twoTrackRenderLoading) setBeatDragActive(true);
                    }}
                    onDragLeave={() => setBeatDragActive(false)}
                    onDrop={(e) => {
                      e.preventDefault();
                      setBeatDragActive(false);
                      const f = e.dataTransfer.files?.[0];
                      if (f && !beatDecoding && !twoTrackRenderLoading) void handleSelectTwoTrackFile('beat', f);
                    }}
                    className={`relative flex min-h-[192px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-4 py-6 text-center transition ${
                      beatDragActive || beatBuffer
                        ? 'border-[#1ed760]/70 bg-[#0f1612]'
                        : 'border-white/[0.18] bg-[#0d0d11] hover:border-[#1ed760]/60 hover:bg-[#101211]'
                    }`}
                  >
                    <div
                      className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.05)_1px,transparent_1px)] [background-size:18px_18px]"
                      aria-hidden="true"
                    />
                    <div className="relative z-10 flex w-full flex-col items-center">
                      <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.12] bg-[#16161d] text-zinc-200">
                        {beatBuffer ? (
                          <CheckCircle2 className="h-5 w-5 text-[#1ed760]" strokeWidth={2.2} />
                        ) : (
                          <Disc3 className="h-5 w-5 text-[#4ade80]" strokeWidth={2.2} />
                        )}
                      </div>
                      <span className="font-mono-code rounded-md border border-white/[0.09] bg-[#16161d] px-2 py-0.5 text-[10px] font-bold text-zinc-300">
                        TRACK 2 · 비트 (MR)
                      </span>
                      <div className="mt-2 w-full truncate text-[13.5px] font-extrabold text-white">
                        {beatDecoding
                          ? '비트 불러오는 중...'
                          : beatFile
                            ? beatFile.name
                            : '비트(MR) 파일 선택'}
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-400">
                        {beatBuffer
                          ? `${fmtSec(beatBuffer.duration)} · 준비 완료`
                          : '반주 · 인스트루멘탈 · WAV · MP3 · FLAC'}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Pre-Upload 2-Track Style Preset Rack */}
                <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#0e0e13] p-4">
                  <div className="mb-2 text-[11.5px] font-bold text-zinc-300">2트랙 믹스 스타일 프리셋</div>
                  <div className="flex flex-wrap gap-1.5">
                    {Object.values(TWO_TRACK_PRESETS).map((preset) => {
                      const active = twoTrackPresetId === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          disabled={Boolean(twoTrackPreviewLoading || twoTrackRenderLoading)}
                          onClick={() => handleSelectPreset(preset.id)}
                          className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[12px] font-bold transition disabled:opacity-50 ${
                            active
                              ? 'border-[#1ed760]/60 bg-[#0d2918] text-white'
                              : 'border-white/[0.08] bg-[#15151c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          {preset.ko}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-2 text-[11px] leading-snug text-zinc-400">
                    {activeTwoTrackPresetObj.subtitle}
                  </p>
                </div>
              </>
            )}

            {/* Bottom Action Bar */}
            <div className="mt-5 flex flex-col gap-3 border-t border-white/[0.07] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => {
                  if (effectiveMixMode === 'polish') {
                    if (onGoSingle) onGoSingle();
                    else fileInputRef.current?.click();
                  } else if (!vocalFile) {
                    vocalInputRef.current?.click();
                  } else {
                    beatInputRef.current?.click();
                  }
                }}
                className="order-1 inline-flex w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#1ed760] px-5 py-3 text-[13.5px] font-extrabold text-[#04150a] shadow-[0_0_24px_rgba(30,215,96,0.22)] transition hover:bg-[#34e272] sm:order-2 sm:w-auto sm:py-2.5"
              >
                <span>
                  {effectiveMixMode === 'polish'
                    ? onGoSingle
                      ? '곡 분석하러 가기 →'
                      : '음원 선택하기 →'
                    : !vocalFile
                      ? '보컬 파일 선택 →'
                      : '비트(MR) 파일 선택 →'}
                </span>
              </button>
              <div className="order-2 min-w-0 text-center text-[11.5px] text-zinc-400 sm:order-1 sm:text-left">
                {effectiveMixMode === 'polish' ? (
                  <>
                    <span className="font-semibold text-[#4ade80]">Zero-Retention</span> · 작업 직후 음원 즉시 파기
                  </>
                ) : (
                  <>
                    <span className="font-semibold text-[#4ade80]">Zero-Upload</span> · 브라우저 로컬 처리
                  </>
                )}
              </div>
            </div>
          </section>

          {/* Right 5 Cols (Desktop Only): Live Preset Sound Profile + Compact Engine Summary */}
          <aside className="hidden flex-col gap-4 lg:col-span-5 lg:flex">
            {effectiveMixMode === 'polish' ? (
              <>
                <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-extrabold text-white">
                      보정 강도 프로필
                    </span>
                    <span className="text-[11.5px] font-bold text-[#4ade80]">
                      {activePolishIntensityOpt.ko.replace(' (추천)', '')}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-zinc-400">
                    {activePolishIntensityOpt.desc}
                  </p>
                  <div className="mt-4 space-y-3">
                    {polishProfileMeters.map((m) => (
                      <div key={m.label}>
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="font-semibold text-zinc-200">{m.label}</span>
                          <span className="font-mono-code shrink-0 text-[10.5px] text-zinc-400">
                            {m.value}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#1ed760] to-[#4ade80] transition-all duration-300 ease-out"
                            style={{ width: `${m.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {polishProfileChips.map((chip) => (
                      <div
                        key={chip.label}
                        className="rounded-xl border border-white/[0.06] bg-[#0d0d11] px-2.5 py-2 text-center"
                      >
                        <div className="text-[10px] text-zinc-500">{chip.label}</div>
                        <div className="font-mono-code mt-0.5 text-[11px] font-bold text-zinc-100">
                          {chip.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-extrabold text-white">
                        M/S 스마트 보정 엔진
                      </span>
                      <span className="font-mono-code text-[10.5px] font-semibold text-zinc-400">
                        7-Stage M/S
                      </span>
                    </div>
                    <div className="mt-3 divide-y divide-white/[0.05] rounded-xl border border-white/[0.07] bg-[#0d0d11]">
                      {polishEngineCompact.map((st) => (
                        <div
                          key={st.num}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono-code text-[10.5px] font-bold text-[#1ed760]">
                              {st.num}
                            </span>
                            <span className="truncate font-semibold text-zinc-100">
                              {st.name}
                            </span>
                          </div>
                          <span className="font-mono-code shrink-0 text-[10.5px] text-zinc-400">
                            {st.spec}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2 text-[11.5px]">
                    <span className="text-zinc-400">출력 · 패스</span>
                    <span className="font-bold text-zinc-100">
                      일 6회 무료 패스 · 풀버전 WAV 2조개
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] font-extrabold text-white">
                      프리셋 사운드 프로필
                    </span>
                    <span className="text-[11.5px] font-bold text-[#4ade80]">
                      {activeTwoTrackPresetObj.ko}
                    </span>
                  </div>
                  <p className="mt-1.5 text-[11.5px] leading-relaxed text-zinc-400">
                    {activeTwoTrackPresetObj.subtitle}
                  </p>
                  <div className="mt-4 space-y-3">
                    {twoTrackProfileMeters.map((m) => (
                      <div key={m.label}>
                        <div className="mb-1.5 flex items-center justify-between gap-2 text-[11.5px]">
                          <span className="font-semibold text-zinc-200">{m.label}</span>
                          <span className="font-mono-code shrink-0 text-[10.5px] text-zinc-400">
                            {m.value}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-[#1ed760] to-[#4ade80] transition-all duration-300 ease-out"
                            style={{ width: `${m.pct}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 grid grid-cols-3 gap-2">
                    {twoTrackProfileChips.map((chip) => (
                      <div
                        key={chip.label}
                        className="rounded-xl border border-white/[0.06] bg-[#0d0d11] px-2.5 py-2 text-center"
                      >
                        <div className="text-[10px] text-zinc-500">{chip.label}</div>
                        <div className="font-mono-code mt-0.5 text-[11px] font-bold text-zinc-100">
                          {chip.value}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex flex-1 flex-col justify-between rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-extrabold text-white">
                        48kHz 로컬 믹싱 엔진
                      </span>
                      <span className="font-mono-code text-[10.5px] font-semibold text-zinc-400">
                        7-Stage DSP
                      </span>
                    </div>
                    <div className="mt-3 divide-y divide-white/[0.05] rounded-xl border border-white/[0.07] bg-[#0d0d11]">
                      {twoTrackEngineCompact.map((st) => (
                        <div
                          key={st.num}
                          className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="font-mono-code text-[10.5px] font-bold text-[#1ed760]">
                              {st.num}
                            </span>
                            <span className="truncate font-semibold text-zinc-100">
                              {st.name}
                            </span>
                          </div>
                          <span className="font-mono-code shrink-0 text-[10.5px] text-zinc-400">
                            {st.spec}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="mt-3 flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2 text-[11.5px]">
                    <span className="text-zinc-400">출력 규격</span>
                    <span className="font-bold text-[#4ade80]">
                      24-bit WAV · 브라우저 로컬 무료
                    </span>
                  </div>
                </div>
              </>
            )}
          </aside>
        </div>
      ) : (
        <div
          className={
            hubEmbedded
              ? 'flex flex-col gap-4 rounded-2xl border border-white/[0.08] bg-[#121216] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-6'
              : 'flex flex-col gap-3'
          }
        >
          {/* Unified Studio Header (loaded console or standalone polishOnly) */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] pb-3.5">
            <div className="min-w-0">
              <h2 className="lounge-title" style={{ margin: 0 }}>
                {polishOnly
                  ? file && analysisPayload
                    ? isEn
                      ? 'AI Sound Polish Console'
                      : 'AI 사운드 보정 콘솔'
                    : isEn
                      ? 'Analyze your track first'
                      : '1곡 분석 후 사운드 보정을 시작하세요'
                  : effectiveMixMode === 'polish' && file && analysisPayload
                    ? '1트랙 빠른 보정 콘솔'
                    : effectiveMixMode === 'twotrack' && vocalBuffer && beatBuffer
                      ? '2트랙 AI 믹스 콘솔'
                      : '믹싱할 작업 방식을 선택하세요'}
              </h2>
              {effectiveMixMode === 'polish' && file && analysisPayload ? (
                <p className="lounge-subtitle" style={{ marginTop: '4px' }}>
                  {polishOnly
                    ? isEn
                      ? 'Quickly polishes core balance on a summed track · Use Deep Coach DAW guides for per-stem edits.'
                      : '합쳐진 음원의 핵심 밸런스를 빠르게 정리해요 · 편곡이나 개별 트랙 수정은 Deep Coach DAW 가이드로 마무리하세요.'
                    : '합쳐진 음원의 핵심 밸런스를 빠르게 정리해요 · 편곡이나 개별 트랙 수정은 DAW·2트랙 믹스에서 마무리하세요.'}
                </p>
              ) : (
                !isSessionLoaded && (
                  <p className="lounge-subtitle" style={{ marginTop: '4px' }}>
                    {polishOnly
                      ? isEn
                        ? 'Fixes mud, vocal masking, and harshness without changing loudness — run before Mastering.'
                        : '음량은 그대로 두고 먹먹함·보컬 묻힘·치찰음만 정리하는 마스터링 전 단계입니다.'
                      : '합본 1트랙 빠른 보정 또는 보컬+비트 2트랙 믹스를 선택하세요.'}
                  </p>
                )
              )}
            </div>

            {!polishOnly && (
              <div className="inline-flex shrink-0 flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0d0d11] p-1">
                <button
                  type="button"
                  onClick={() => handleSwitchWorkflow('polish')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-bold transition ${
                    mixMode === 'polish'
                      ? 'border-[#1ed760]/50 bg-[#0d2918] text-white'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span>1트랙 빠른 보정</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchWorkflow('twotrack')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-bold transition ${
                    mixMode === 'twotrack'
                      ? 'border-[#1ed760]/50 bg-[#0d2918] text-white'
                      : 'border-transparent text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  <span>2트랙 AI 믹스</span>
                </button>
              </div>
            )}
          </div>

      {/* ==================== MODE 1: 1-TRACK POLISH ==================== */}
      {effectiveMixMode === 'polish' && (
        <>
          {!(file && analysisPayload) ? (
            <div className="rounded-2xl border-2 border-dashed border-sky-400/25 bg-gradient-to-b from-sky-500/[0.06] via-[#121218] to-[#111115] px-6 py-11 text-center">
              <div
                className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full border-2 border-sky-400/45 bg-sky-500/12 text-sky-300 shadow-[0_0_28px_rgba(56,189,248,0.22)]"
                aria-hidden="true"
              >
                <SlidersHorizontal className="h-6 w-6" strokeWidth={2.1} />
              </div>
              <span className="inline-flex items-center rounded-full border border-sky-400/35 bg-sky-500/10 px-3 py-1 text-[11px] font-bold text-sky-300">
                {polishOnly && isEn ? 'STEP 1 · TRACK SCAN REQUIRED' : 'STEP 1 · 곡 분석 연동'}
              </span>
              <h3 className="mt-3 text-[17px] font-extrabold text-white">
                {polishOnly && isEn
                  ? 'Analyze a track first to unlock Sound Polish'
                  : '곡 분석 후 맞춤 1트랙 보정이 열려요'}
              </h3>
              <p className="mx-auto mt-1.5 max-w-md text-[12.5px] leading-relaxed text-zinc-400">
                {polishOnly && isEn
                  ? 'Uses your track diagnosis so only needed spots get cleaned while finished masters stay untouched.'
                  : '진단 수치를 바탕으로 필요한 구간만 다듬고, 이미 완성된 곡은 과보정을 막아줘요.'}
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                {onGoSingle ? (
                  <button
                    type="button"
                    onClick={onGoSingle}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1ed760] px-6 py-3 text-[13.5px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.22)] transition hover:brightness-105"
                  >
                    <span>{polishOnly && isEn ? 'Go to Track Scan' : '곡 분석하러 가기'}</span>
                    <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1ed760] px-6 py-3 text-[13.5px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.22)] transition hover:brightness-105"
                  >
                    <span>음원 선택하기</span>
                    <ArrowRight className="h-4 w-4" strokeWidth={2.4} />
                  </button>
                )}
                {!polishOnly && (
                  <button
                    type="button"
                    onClick={() => handleSwitchWorkflow('twotrack')}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/[0.04] px-5 py-3 text-[13px] font-bold text-zinc-200 transition hover:border-[#1ed760]/45 hover:bg-[#1ed760]/10 hover:text-[#4ade80]"
                  >
                    <span>2트랙 AI 믹스 바로 쓰기</span>
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Top Selected Track Strip */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#131319] px-4 py-2.5">
                <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                  <span className="truncate py-0.5 text-[14px] font-bold leading-[1.45] text-zinc-100" title={file.name}>
                    {file.name}
                  </span>
                  <span className="shrink-0 rounded-md border border-[#1ed760]/35 bg-[#0d2918] px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                    1곡 분석 연동
                  </span>
                  {user && !isHubAdmin && dailyPreviewRemaining !== null && (
                    <span className="shrink-0 rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[10.5px] font-semibold text-zinc-300">
                      오늘 비교 {dailyPreviewRemaining}/6회
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  className="shrink-0 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-1.5 text-[12px] font-semibold text-zinc-300 transition hover:border-white/25 hover:text-white disabled:opacity-50"
                  onClick={() => (onGoSingle ? onGoSingle() : fileInputRef.current?.click())}
                  disabled={previewLoading || Boolean(renderLoading)}
                >
                  {onGoSingle ? '다른 곡 분석하기 →' : '다른 곡 선택'}
                </button>
              </div>

              {/* Case A: Initial scan / error / skipped_dsp verdict (full-width cleanly without empty sidebar) */}
              {(!previewData || (previewData.skipped_dsp && !previewLoading)) ? (
                <div className="space-y-3">
                  {previewLoading && (
                    queueRetryMsg ? (
                      <KkiriBusyBanner
                        context="mixing"
                        retryStatus={queueRetryMsg}
                        actionLabel={polishOnly ? undefined : '2트랙 AI 믹스 바로 쓰기 →'}
                        onAction={polishOnly ? undefined : () => handleSwitchWorkflow('twotrack')}
                      />
                    ) : (
                      <div className="rounded-2xl border border-[#1ed760]/25 bg-[#131319] px-5 py-7 text-center text-[13px] text-zinc-200">
                        <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#1ed760]/15">
                          <span className="deep-coach-live-spinner" aria-hidden="true" />
                        </div>
                        <div className="font-semibold text-zinc-100">
                          30초 하이라이트 구간을 정밀 진단하고 7단계 M/S 보정을 준비하는 중...
                        </div>
                        <div className="mt-1 text-[11.5px] text-zinc-400">
                          잠시만 기다려 주시면 동일 음량 A/B 비교 콘솔이 바로 열립니다.
                        </div>
                      </div>
                    )
                  )}
                  {!previewLoading && queueRetryMsg && (
                    <KkiriBusyBanner
                      context="mixing"
                      retryStatus={queueRetryMsg}
                      actionLabel={polishOnly ? undefined : '2트랙 AI 믹스 바로 쓰기 →'}
                      onAction={polishOnly ? undefined : () => handleSwitchWorkflow('twotrack')}
                    />
                  )}
                  {previewError && (
                    isKkiriBusyError(previewError) ? (
                      <KkiriBusyBanner
                        context="mixing"
                        actionLabel={polishOnly ? undefined : '2트랙 AI 믹스 바로 쓰기 →'}
                        onAction={polishOnly ? undefined : () => handleSwitchWorkflow('twotrack')}
                        secondaryLabel="다시 시도"
                        onSecondary={() =>
                          void runMixPreview(file, analysisPayload, intensity, highlightOffset, {
                            forcePreview: forcePreviewRef.current,
                          })
                        }
                      />
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                        <span>{previewError}</span>
                        {!user && onOpenAuth ? (
                          <button
                            type="button"
                            onClick={onOpenAuth}
                            className="shrink-0 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[11.5px] font-bold text-[#09090b] transition hover:brightness-105"
                          >
                            로그인하고 30초 무료 비교 →
                          </button>
                        ) : (
                          user && file instanceof File && (
                            <button
                              type="button"
                              onClick={() =>
                                void runMixPreview(file, analysisPayload, intensity, highlightOffset, {
                                  forcePreview: forcePreviewRef.current,
                                })
                              }
                              className="shrink-0 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11.5px] font-bold text-zinc-100 transition hover:bg-white/12"
                            >
                              다시 시도
                            </button>
                          )
                        )}
                      </div>
                    )
                  )}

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
                        {onOpenMasterWithTrack && (
                          <button
                            type="button"
                            onClick={() =>
                              onOpenMasterWithTrack({
                                file,
                                fileName: file.name,
                                highlightOffset,
                                masterPreviewId:
                                  beforeUrlCacheRef.current.file === file
                                    ? beforeUrlCacheRef.current.previewId || ''
                                    : '',
                                detectedGenre: analysisPayload?.detected_genre || undefined,
                                mixHandoff: null,
                              })
                            }
                            className={
                              readiness?.status === 'clean_mix_needs_master'
                                ? 'analyze-btn flex-1'
                                : 'flex-1 rounded-xl border border-[#1ed760]/40 bg-[#1ed760]/15 px-4 py-3 text-[13px] font-semibold text-[#4ade80] transition hover:bg-[#1ed760]/25'
                            }
                            style={
                              readiness?.status === 'clean_mix_needs_master'
                                ? { marginTop: 0, marginBottom: 0 }
                                : undefined
                            }
                          >
                            {readiness?.status === 'clean_mix_needs_master'
                              ? 'AI 마스터링으로 바로 넘기기 →'
                              : 'AI 마스터링으로 바로가기 →'}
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
                          onClick={() => (onGoSingle ? onGoSingle() : fileInputRef.current?.click())}
                          className="rounded-xl border border-white/10 bg-[#141419] px-4 py-3 text-[13px] font-medium text-zinc-300 transition hover:border-white/25 hover:text-white"
                        >
                          {onGoSingle ? '다른 곡 분석하기 →' : '다른 곡 선택'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                /* Case B: Unified 4:8 Studio Console (matches MasteringStudio) */
                <div className={hubEmbedded ? 'grid grid-cols-1 items-start gap-4 lg:grid-cols-12' : 'space-y-3'}>
                  {/* Left Console (4 cols on desktop): Intensity Selector + Summary Log */}
                  <div className={hubEmbedded ? 'space-y-3 lg:col-span-4' : 'space-y-3'}>
                    <div className="rounded-2xl border border-white/[0.08] bg-[#0e0e13] p-4">
                      <div className="mb-2.5 flex items-center justify-between">
                        <span className="text-[12.5px] font-bold text-zinc-200">보정 강도</span>
                        <span className="text-[10.5px] font-semibold text-zinc-500">M/S Smart</span>
                      </div>
                      <div className="space-y-2">
                        {INTENSITY_OPTIONS.map((opt) => {
                          const active = intensity === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              disabled={previewLoading || Boolean(renderLoading)}
                              onClick={() => handleIntensityChange(opt.id)}
                              className={`w-full cursor-pointer rounded-xl border px-3.5 py-2.5 text-left transition ${
                                active
                                  ? 'border-[#1ed760]/60 bg-[#0d2918] text-white'
                                  : 'border-white/[0.07] bg-[#131319] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-[13px] font-bold">
                                <span>{opt.ko}</span>
                                {active && (
                                  <span className="h-2 w-2 rounded-full bg-[#1ed760]" aria-hidden="true" />
                                )}
                              </div>
                              <div className="mt-0.5 text-[11px] leading-snug opacity-80">
                                {opt.desc}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Technical Detail Log (Desktop Left Rail) */}
                    {previewData && !previewLoading && !previewData.skipped_dsp && Array.isArray(m?.summary_actions) && m.summary_actions.length > 0 && (
                      <div className="hidden rounded-2xl border border-white/[0.08] bg-[#0e0e13] lg:block">
                        <button
                          type="button"
                          onClick={() => setShowPolishDetails((v) => !v)}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-3 text-left text-[12px] font-bold text-zinc-200 transition hover:text-white"
                        >
                          <span>적용된 보정 내역 ({m.summary_actions.length})</span>
                          <span className="font-mono-code text-[11px] text-zinc-400">
                            {m.elapsed_sec}s {showPolishDetails ? '▴' : '▾'}
                          </span>
                        </button>
                        {showPolishDetails && (
                          <div className="space-y-2 border-t border-white/[0.06] px-4 py-3">
                            <ul className="space-y-1.5 text-[11.5px] leading-relaxed text-zinc-300">
                              {m.summary_actions.map((act, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]" />
                                  <span>{act}</span>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right Console (8 cols on desktop): Player + Metrics + Export */}
                  <div className={hubEmbedded ? 'space-y-3 lg:col-span-8' : 'space-y-3'}>

                  {previewLoading && (
                    queueRetryMsg ? (
                      <KkiriBusyBanner
                        context="mixing"
                        retryStatus={queueRetryMsg}
                        actionLabel={polishOnly ? undefined : '2트랙 AI 믹스 바로 쓰기 →'}
                        onAction={polishOnly ? undefined : () => handleSwitchWorkflow('twotrack')}
                      />
                    ) : (
                      <div className="rounded-2xl border border-[#1ed760]/25 bg-[#131319] px-5 py-7 text-center text-[13px] text-zinc-200">
                        <div className="mx-auto mb-2.5 flex h-9 w-9 items-center justify-center rounded-full bg-[#1ed760]/15">
                          <span className="deep-coach-live-spinner" aria-hidden="true" />
                        </div>
                        <div className="font-semibold text-zinc-100">
                          선택한 보정 강도로 30초 A/B 프리뷰를 다시 생성하고 있어요...
                        </div>
                      </div>
                    )
                  )}
                  {!previewLoading && queueRetryMsg && (
                    <KkiriBusyBanner
                      context="mixing"
                      retryStatus={queueRetryMsg}
                      actionLabel={polishOnly ? undefined : '2트랙 AI 믹스 바로 쓰기 →'}
                      onAction={polishOnly ? undefined : () => handleSwitchWorkflow('twotrack')}
                    />
                  )}
                  {previewError && (
                    isKkiriBusyError(previewError) ? (
                      <KkiriBusyBanner
                        context="mixing"
                        actionLabel={polishOnly ? undefined : '2트랙 AI 믹스 바로 쓰기 →'}
                        onAction={polishOnly ? undefined : () => handleSwitchWorkflow('twotrack')}
                        secondaryLabel="다시 시도"
                        onSecondary={() =>
                          void runMixPreview(file, analysisPayload, intensity, highlightOffset, {
                            forcePreview: forcePreviewRef.current,
                          })
                        }
                      />
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                        <span>{previewError}</span>
                        {!user && onOpenAuth ? (
                          <button
                            type="button"
                            onClick={onOpenAuth}
                            className="shrink-0 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[11.5px] font-bold text-[#09090b] transition hover:brightness-105"
                          >
                            로그인하고 30초 무료 비교 →
                          </button>
                        ) : (
                          user && file instanceof File && (
                            <button
                              type="button"
                              onClick={() =>
                                void runMixPreview(file, analysisPayload, intensity, highlightOffset, {
                                  forcePreview: forcePreviewRef.current,
                                })
                              }
                              className="shrink-0 rounded-lg border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11.5px] font-bold text-zinc-100 transition hover:bg-white/12"
                            >
                              다시 시도
                            </button>
                          )
                        )}
                      </div>
                    )
                  )}

                  {previewData && !previewLoading && !previewData.skipped_dsp && (() => {
                    const abBadges = [];
                    if (Number(recipe.intentional_warm || 0) >= 0.55) {
                      abBadges.push('따뜻한 톤 보호');
                    }
                    if (Boolean(recipe.spectral_lossy)) {
                      abBadges.push('압축 음원 고역 보호');
                    }
                    if (Number(m?.ab_ref_trim_db || 0) < -0.1) {
                      abBadges.push(`과음압 대칭 트림 ${m.ab_ref_trim_db}dB`);
                    }
                    const exportStage =
                      renderElapsedSec < 5 ? 0 : renderElapsedSec < 14 ? 1 : 2;
                    const exportPct = Math.min(
                      93,
                      Math.round(16 + 77 * (1 - Math.exp(-renderElapsedSec / 11))),
                    );
                    const exportStageLabels = [
                      '곡 전체 7단계 M/S 정밀 보정',
                      '48kHz 24-bit 무손실 WAV 인코딩',
                      renderLoading === 'master'
                        ? 'AI 마스터링 스튜디오로 자동 전달'
                        : '다운로드 파일 준비',
                    ];
                    const summaryActions = Array.isArray(m?.summary_actions) ? m.summary_actions : [];

                    return (
                      <>
                        {readiness?.status === 'loud_but_unmixed' && (
                          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3.5 py-2 text-[12px] text-amber-100">
                            <div className="min-w-0 flex-1 leading-snug">
                              <strong className="text-amber-300">고음압 음원 안전 보정:</strong>{' '}
                              {(readiness.detected_issues?.length
                                ? readiness.detected_issues
                                : ['밸런스 정리']
                              ).join(' · ')}
                              {!polishOnly && (
                                <>
                                  {' '}· 더 깊은 분리는 <strong className="text-[#4ade80]">2트랙 AI 믹스</strong> 추천
                                </>
                              )}
                            </div>
                            {!polishOnly && (
                              <button
                                type="button"
                                onClick={() => handleSwitchWorkflow('twotrack')}
                                className="shrink-0 rounded-lg border border-[#1ed760]/40 bg-[#1ed760]/15 px-2.5 py-1 text-[11px] font-semibold text-[#4ade80] transition hover:bg-[#1ed760]/25"
                              >
                                2트랙 AI 믹스 →
                              </button>
                            )}
                          </div>
                        )}

                        <StudioAbPlayer
                          title="실시간 A/B 청음 비교"
                          subtitle="동일 음량 매칭"
                          badges={[]}
                          abMode={abMode}
                          beforeLabel="원본 (Before)"
                          afterLabel={polishOnly ? (isEn ? 'Polished (After)' : '보정 (After)') : '1트랙 보정 (After)'}
                          isPlaying={effectiveIsPlaying}
                          currentTime={effectivePlayTime}
                          duration={effectivePlayDur}
                          showScrubber={!hubEmbedded}
                          onTogglePlay={togglePlay}
                          onSwitchAb={handleSwitchAb}
                          onSeek={handleSeek}
                        />

                        {/* Slim 3-Metric Summary Bar */}
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0e0e13] px-3.5 py-2.5">
                            <span className="text-[11.5px] font-semibold text-zinc-400">음량 공정 비교</span>
                            <span className="font-mono-code text-[11.5px] font-bold text-zinc-100">
                              {beforeM.lufs ?? '-'} → {afterM.lufs ?? '-'} LUFS
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0e0e13] px-3.5 py-2.5">
                            <span className="text-[11.5px] font-semibold text-zinc-400">클리핑 안전</span>
                            <span className="font-mono-code text-[11.5px] font-bold text-[#4ade80]">
                              {beforeM.true_peak_dbtp ?? '-'} → {afterM.true_peak_dbtp ?? '-'} dBTP
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.07] bg-[#0e0e13] px-3.5 py-2.5">
                            <span className="text-[11.5px] font-semibold text-zinc-400">보컬·리드 선명도</span>
                            <span className="text-[12px] font-bold text-[#4ade80]">
                              {vocalLiftDelta >= 0.25
                                ? `+${vocalLiftDelta.toFixed(1)} dB 향상`
                                : '원곡 톤 자연 유지'}
                            </span>
                          </div>
                        </div>

                        {/* Collapsible Technical Detail Log (Mobile / standalone) */}
                        {summaryActions.length > 0 && (
                          <div className={`rounded-xl border border-white/[0.07] bg-[#0e0e13] ${hubEmbedded ? 'lg:hidden' : ''}`}>
                            <button
                              type="button"
                              onClick={() => setShowPolishDetails((v) => !v)}
                              className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[12px] font-semibold text-zinc-300 transition hover:text-white"
                            >
                              <span>적용된 보정 내역 ({summaryActions.length})</span>
                              <span className="flex items-center gap-2 font-mono-code text-[11px] text-zinc-400">
                                <span>{m.elapsed_sec}초 처리</span>
                                <span>{showPolishDetails ? '▴' : '▾'}</span>
                              </span>
                            </button>
                            {showPolishDetails && (
                              <div className="border-t border-white/[0.06] px-3.5 py-2.5 space-y-2">
                                {(abBadges.length > 0 || Number.isFinite(beforeSubSide)) && (
                                  <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-400">
                                    {abBadges.map((b) => (
                                      <span key={b} className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-300">
                                        {b}
                                      </span>
                                    ))}
                                    {Number.isFinite(beforeSubSide) && Number.isFinite(afterSubSide) && (
                                      <span className="font-mono-code rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5">
                                        저음 퍼짐 {beforeSubSide}% → {afterSubSide}% ({subTightened ? '중앙 정돈' : '원곡 유지'})
                                      </span>
                                    )}
                                  </div>
                                )}
                                <ul className="space-y-1 text-[11.5px] leading-relaxed text-zinc-300">
                                  {summaryActions.map((act, idx) => (
                                    <li key={idx} className="flex items-start gap-2">
                                      <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]" />
                                      <span>{act}</span>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        )}

                          {/* Export & Mastering Handoff Dock */}
                          <div className="space-y-3 rounded-2xl border border-white/[0.09] bg-[#0e0e13] p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                              <div className="text-zinc-300">
                                {useUnifiedEconomy ? (
                                  mixFreeRemaining > 0 ? (
                                    <span>
                                      오늘 1트랙 무료 보정{' '}
                                      <strong className="text-[#4ade80]">
                                        {mixFreeRemaining}/{mixFreeLimit}회 남음
                                      </strong>{' '}
                                      · 추가 시 조개 {mixExtraCost}개
                                    </span>
                                  ) : mixFreeLimit <= 0 ? (
                                    <span>
                                      풀트랙 저장 및 AI 마스터링 넘기기 시{' '}
                                      <strong className="text-amber-300">조개 {mixExtraCost}개 차감</strong> (보유 {shellTokens}개) · 30초 비교 무료
                                    </span>
                                  ) : (
                                    <span>
                                      추가 풀트랙 저장 및 AI 마스터링 넘기기 시{' '}
                                      <strong className="text-amber-300">조개 {mixExtraCost}개 차감</strong> (보유 {shellTokens}개)
                                    </span>
                                  )
                                ) : (
                                  <span>풀트랙 무손실 24-bit WAV 추출 · AI 마스터링 직결 지원</span>
                                )}
                              </div>
                              <span className="rounded-md border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                                24-bit WAV · 약 15~30초
                              </span>
                            </div>

                            {renderError && (
                              isKkiriBusyError(renderError) ? (
                                <KkiriBusyBanner
                                  context="mixing"
                                  actionLabel={polishOnly ? undefined : '2트랙 AI 믹스 바로 쓰기 →'}
                                  onAction={polishOnly ? undefined : () => handleSwitchWorkflow('twotrack')}
                                />
                              ) : (
                                <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                                  {renderError}
                                </div>
                              )
                            )}

                            {renderLoading ? (
                              <div className="space-y-3 rounded-xl border border-[#1ed760]/30 bg-[#0d0f13] p-4">
                                <div className="flex items-center gap-3">
                                  <div className="kkiri-loading-stage sm shrink-0">
                                    <img src="/kkiri-loading.webp" alt="KKIRI" />
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="text-[13px] font-extrabold text-[#4ade80]">
                                        {renderLoading === 'master'
                                          ? 'AI 마스터링으로 넘길 풀버전을 생성하고 있어요!'
                                          : '풀트랙 24-bit 무손실 WAV를 렌더링하고 있어요!'}
                                      </span>
                                      <span className="font-mono-code shrink-0 text-[11.5px] font-bold text-zinc-300">
                                        {exportPct}% · {fmtSec(renderElapsedSec)}
                                      </span>
                                    </div>
                                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                                      <div
                                        className="h-full rounded-full bg-[#1ed760] transition-all duration-700"
                                        style={{ width: `${exportPct}%` }}
                                      />
                                    </div>
                                  </div>
                                </div>

                                <div className="space-y-1.5">
                                  {exportStageLabels.map((label, idx) => {
                                    const isDone = exportStage > idx;
                                    const isActive = exportStage === idx;
                                    return (
                                      <div
                                        key={label}
                                        className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[11.5px] font-semibold ${
                                          isActive
                                            ? 'bg-[#1ed760]/12 text-[#4ade80]'
                                            : isDone
                                              ? 'bg-white/[0.03] text-zinc-300'
                                              : 'text-zinc-500'
                                        }`}
                                      >
                                        {isDone ? (
                                          <span aria-hidden="true">✓</span>
                                        ) : isActive ? (
                                          <span className="deep-coach-live-spinner" style={{ width: '11px', height: '11px', borderWidth: '1.8px' }} aria-hidden="true" />
                                        ) : (
                                          <span aria-hidden="true">•</span>
                                        )}
                                        <span>{label}</span>
                                      </div>
                                    );
                                  })}
                                </div>

                                <div className="rounded-lg border border-white/[0.08] bg-[#14141a] px-3 py-2 text-[11.5px] leading-relaxed text-zinc-400">
                                  30초 미리듣기와 달리 곡 전체를 무손실 24-bit WAV로 다시 렌더링해 약 15~30초 정도 소요돼요. 멈춘 것이 아니니 잠시만 기다려 주세요!
                                </div>
                              </div>
                            ) : (
                              <>
                                <div className="flex flex-col gap-2.5 sm:flex-row">
                                  <button
                                    type="button"
                                    disabled={Boolean(renderLoading)}
                                    onClick={() => handleRenderFull(false)}
                                    className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl border border-white/15 bg-[#18181f] px-4 py-3 text-[13px] font-semibold text-zinc-100 transition hover:bg-[#22222c] disabled:opacity-50"
                                  >
                                    <span>풀트랙 24-bit WAV 저장</span>
                                    {useUnifiedEconomy && !isHubAdmin && activeMixCost > 0 && (
                                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-400/35 bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-200">
                                        <KkiriShellIcon className="h-3 w-3 shrink-0" strokeWidth={2} />
                                        <span>{activeMixCost}개</span>
                                      </span>
                                    )}
                                  </button>
                                  {onOpenMasterWithTrack && (
                                    <button
                                      type="button"
                                      disabled={Boolean(renderLoading)}
                                      onClick={() => handleRenderFull(true)}
                                      className="analyze-btn inline-flex flex-1 items-center justify-center gap-2"
                                      style={{ marginTop: 0, marginBottom: 0 }}
                                    >
                                      <span>이 상태로 AI 마스터링 넘기기 →</span>
                                      {useUnifiedEconomy && !isHubAdmin && activeMixCost > 0 && (
                                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#09090b]/18 px-2 py-0.5 text-[11px] font-extrabold text-[#09090b]">
                                          <KkiriShellIcon className="h-3 w-3 shrink-0" strokeWidth={2.2} />
                                          <span>{activeMixCost}개</span>
                                        </span>
                                      )}
                                    </button>
                                  )}
                                </div>
                              </>
                            )}

                            {lastDownload?.url && !renderLoading && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.06] px-3.5 py-2.5 text-[12px] text-zinc-200">
                                <span className="truncate py-0.5 font-medium leading-[1.55]">생성 완료: {lastDownload.name}</span>
                                <div className="flex items-center gap-3">
                                  {hubEmbedded && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        playTrack({
                                          id: `mix1:full:${lastDownload.name}`,
                                          title: lastDownload.name,
                                          artist: 'KKIRI 1트랙 보정',
                                          src: lastDownload.url,
                                          source: 'studio',
                                        })
                                      }
                                      className="font-semibold text-[#4ade80] hover:underline"
                                    >
                                      ▶ 플레이어로 듣기
                                    </button>
                                  )}
                                  <a
                                    href={lastDownload.url}
                                    download={lastDownload.name}
                                    className="font-semibold text-zinc-200 underline underline-offset-2 hover:text-white"
                                  >
                                    다시 저장
                                  </a>
                                  {hubEmbedded && lastDownload.file && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        enqueueFile('audio', lastDownload.file, lastDownload.name);
                                        toast.success('보정 음원을 릴리즈 대기열에 담았습니다.', {
                                          action: {
                                            label: '릴리즈로 이동',
                                            onClick: () => navigate('/release'),
                                          },
                                        });
                                      }}
                                      className="rounded-lg border border-[#1ed760]/45 bg-[#1ed760]/15 px-2.5 py-1 text-[11px] font-bold text-[#4ade80] hover:bg-[#1ed760]/25"
                                    >
                                      릴리즈로 보내기 →
                                    </button>
                                  )}
                                </div>
                              </div>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>
              )}
            </div>
          )}
        </>
      )}

        {/* ==================== MODE 2: 2-TRACK (VOCAL + BEAT) ==================== */}
        {!polishOnly && effectiveMixMode === 'twotrack' && (
          <div className="space-y-3.5">
            {/* Dual File Upload Dropzones */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div
                role="button"
                tabIndex={0}
                onClick={() => !vocalDecoding && !twoTrackRenderLoading && vocalInputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !vocalDecoding && !twoTrackRenderLoading) {
                    e.preventDefault();
                    vocalInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!twoTrackRenderLoading) setVocalDragActive(true);
                }}
                onDragLeave={() => setVocalDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setVocalDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !vocalDecoding && !twoTrackRenderLoading) void handleSelectTwoTrackFile('vocal', f);
                }}
                className={
                  vocalBuffer && beatBuffer
                    ? `flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition ${
                        vocalDragActive
                          ? 'border-[#1ed760] bg-[#1ed760]/14'
                          : 'border-[#1ed760]/45 bg-[#1ed760]/[0.07] hover:border-[#1ed760]/70'
                      }`
                    : `flex min-h-[215px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
                        vocalDragActive
                          ? 'border-[#1ed760] bg-[#1ed760]/12'
                          : vocalBuffer
                            ? 'border-[#1ed760]/55 bg-gradient-to-b from-[#1ed760]/[0.10] to-[#121218] hover:border-[#1ed760]/80'
                            : 'border-[#1ed760]/28 bg-gradient-to-b from-[#1ed760]/[0.05] via-[#121218] to-[#111115] hover:border-[#1ed760]/60 hover:from-[#1ed760]/[0.09]'
                      }`
                }
              >
                {vocalBuffer && beatBuffer ? (
                  <>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#1ed760]/45 bg-[#1ed760]/14 text-[#4ade80]">
                      <CheckCircle2 className="h-5 w-5" strokeWidth={2.2} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-extrabold tracking-wide text-[#4ade80]">
                        TRACK 1 · 보컬
                      </div>
                      <div className="truncate text-[13px] font-bold text-zinc-100">
                        {vocalFile ? vocalFile.name : '보컬 트랙'}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        길이 {fmtSec(vocalBuffer.duration)} · 준비 완료
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-semibold text-zinc-200">
                      {vocalDecoding ? '로딩...' : '교체'}
                    </span>
                  </>
                ) : (
                  <>
                    <div className="mb-3.5 flex h-14 w-14 items-center justify-center rounded-full border-2 border-[#1ed760]/45 bg-[#1ed760]/12 text-[#4ade80] shadow-[0_0_26px_rgba(30,215,96,0.22)]">
                      {vocalBuffer ? (
                        <CheckCircle2 className="h-7 w-7" strokeWidth={2.1} />
                      ) : (
                        <Mic className="h-6 w-6" strokeWidth={2.1} />
                      )}
                    </div>
                    <span className="rounded-full border border-[#1ed760]/35 bg-[#1ed760]/10 px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide text-[#4ade80]">
                      TRACK 1 · 보컬
                    </span>
                    <div className="mt-2.5 w-full max-w-xs truncate text-[14.5px] font-extrabold text-white">
                      {vocalDecoding ? (
                        '보컬 트랙 불러오는 중...'
                      ) : vocalFile ? (
                        vocalFile.name
                      ) : (
                        <>
                          <span className="sm:hidden">보컬(아카펠라) 파일 선택</span>
                          <span className="hidden sm:inline">보컬(아카펠라) 선택 또는 끌어다 놓기</span>
                        </>
                      )}
                    </div>
                    <div className="mt-1.5 text-[11.5px] text-zinc-400">
                      {vocalBuffer
                        ? `길이 ${fmtSec(vocalBuffer.duration)} · 준비 완료 (클릭해 교체)`
                        : '드라이 보컬 · .wav, .mp3, .flac'}
                    </div>
                  </>
                )}
              </div>

              <div
                role="button"
                tabIndex={0}
                onClick={() => !beatDecoding && !twoTrackRenderLoading && beatInputRef.current?.click()}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !beatDecoding && !twoTrackRenderLoading) {
                    e.preventDefault();
                    beatInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (!twoTrackRenderLoading) setBeatDragActive(true);
                }}
                onDragLeave={() => setBeatDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setBeatDragActive(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f && !beatDecoding && !twoTrackRenderLoading) void handleSelectTwoTrackFile('beat', f);
                }}
                className={
                  vocalBuffer && beatBuffer
                    ? `flex cursor-pointer items-center gap-3 rounded-xl border px-4 py-3.5 text-left transition ${
                        beatDragActive
                          ? 'border-[#1ed760] bg-[#0f1612]'
                          : 'border-white/[0.15] bg-[#0e0e13] hover:border-[#1ed760]/55'
                      }`
                    : `flex min-h-[215px] cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition ${
                        beatDragActive
                          ? 'border-sky-400 bg-sky-500/12'
                          : beatBuffer
                            ? 'border-sky-400/55 bg-gradient-to-b from-sky-500/[0.10] to-[#121218] hover:border-sky-400/80'
                            : 'border-sky-400/28 bg-gradient-to-b from-sky-500/[0.05] via-[#121218] to-[#111115] hover:border-sky-400/60 hover:from-sky-500/[0.09]'
                      }`
                }
              >
                {vocalBuffer && beatBuffer ? (
                  <>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/[0.14] bg-[#16161d] text-zinc-200">
                      <CheckCircle2 className="h-5 w-5 text-[#4ade80]" strokeWidth={2.2} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-extrabold tracking-wide text-zinc-300">
                        TRACK 2 · 비트 (MR)
                      </div>
                      <div className="truncate text-[13px] font-bold text-zinc-100">
                        {beatFile ? beatFile.name : '비트 트랙'}
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        길이 {fmtSec(beatBuffer.duration)} · 준비 완료
                      </div>
                    </div>
                    <span className="shrink-0 rounded-lg border border-white/12 bg-white/[0.05] px-2.5 py-1 text-[11px] font-semibold text-zinc-200">
                      {beatDecoding ? '로딩...' : '교체'}
                    </span>
                  </>
                ) : (
                  <>
                    <div className="mb-3.5 flex h-14 w-14 items-center justify-center rounded-full border-2 border-sky-400/45 bg-sky-500/12 text-sky-300 shadow-[0_0_26px_rgba(56,189,248,0.22)]">
                      {beatBuffer ? (
                        <CheckCircle2 className="h-7 w-7" strokeWidth={2.1} />
                      ) : (
                        <Disc3 className="h-6 w-6" strokeWidth={2.1} />
                      )}
                    </div>
                    <span className="rounded-full border border-sky-400/35 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-extrabold tracking-wide text-sky-300">
                      TRACK 2 · 비트 (MR)
                    </span>
                    <div className="mt-2.5 w-full max-w-xs truncate text-[14.5px] font-extrabold text-white">
                      {beatDecoding ? (
                        '비트 트랙 불러오는 중...'
                      ) : beatFile ? (
                        beatFile.name
                      ) : (
                        <>
                          <span className="sm:hidden">비트(MR) 파일 선택</span>
                          <span className="hidden sm:inline">비트(MR) 선택 또는 끌어다 놓기</span>
                        </>
                      )}
                    </div>
                    <div className="mt-1.5 text-[11.5px] text-zinc-400">
                      {beatBuffer
                        ? `길이 ${fmtSec(beatBuffer.duration)} · 준비 완료 (클릭해 교체)`
                        : '반주 · 인스트루멘탈 · .wav, .mp3, .flac'}
                    </div>
                  </>
                )}
              </div>
            </div>

            {!(vocalBuffer && beatBuffer) && (
              <p className="text-center text-xs text-zinc-400">
                DAW에서 같은 시작점(0:00)으로 뽑은 보컬·비트를 올리면 싱크가 정확해요 · 100% 브라우저 로컬 처리
              </p>
            )}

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
                        disabled={Boolean(twoTrackPreviewLoading || twoTrackRenderLoading)}
                        onClick={handleApplySuggestedSync}
                        className="rounded-md border border-sky-400/45 bg-sky-500/15 px-2 py-0.5 font-semibold text-sky-200 transition hover:bg-sky-500/25"
                      >
                        추천 싱크 적용
                      </button>
                    </div>
                  )}
              </div>
            )}

            {/* 2-Column Studio Console: Presets+Sliders (Left) | Player+Metrics+Export (Right) */}
            {vocalBuffer && beatBuffer && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
                {/* Left Column: Presets + Fine Tuning */}
                <div className="space-y-3 lg:col-span-5">
                  <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-4">
                    <div className="mb-2.5 text-[12.5px] font-bold text-zinc-200">
                      믹스 스타일 프리셋
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.values(TWO_TRACK_PRESETS).map((preset) => {
                        const active = twoTrackPresetId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            disabled={Boolean(twoTrackPreviewLoading || twoTrackRenderLoading)}
                            onClick={() => handleSelectPreset(preset.id)}
                            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-lg border px-3 py-1.5 text-[12px] font-bold transition disabled:opacity-50 ${
                              active
                                ? 'border-[#1ed760]/60 bg-[#0d2918] text-white shadow-[0_0_16px_rgba(30,215,96,0.1)]'
                                : 'border-white/[0.08] bg-[#0e0e13] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                            }`}
                          >
                            {active && (
                              <span className="h-1.5 w-1.5 rounded-full bg-[#1ed760]" aria-hidden="true" />
                            )}
                            <span>{preset.ko}</span>
                          </button>
                        );
                      })}
                    </div>
                    <p className="mt-2.5 text-[11.5px] leading-snug text-zinc-400">
                      {activeTwoTrackPresetObj.subtitle}
                    </p>
                  </div>

                  {/* Fine-Tuning Detail Sliders */}
                  <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[12.5px] font-bold text-zinc-200">
                        세부 설정 (밸런스 · 싱크)
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={Boolean(twoTrackPreviewLoading || twoTrackRenderLoading)}
                          onClick={handleResetTwoTrackPreset}
                          className="rounded-lg border border-white/10 bg-[#1b1b22] px-2.5 py-1 text-[11px] text-zinc-300 transition hover:border-white/25"
                        >
                          기본값 초기화
                        </button>
                        {twoTrackDirty && (
                          <button
                            type="button"
                            disabled={Boolean(twoTrackPreviewLoading || twoTrackRenderLoading)}
                            onClick={() =>
                              void runTwoTrackPreview(
                                vocalBuffer,
                                beatBuffer,
                                twoTrackSettings,
                                twoTrackPreview?.previewStartSec ?? null
                              )
                            }
                            className="rounded-lg bg-[#1ed760] px-2.5 py-1 text-[11px] font-bold text-[#09090b] transition hover:bg-[#32e572] disabled:opacity-50"
                          >
                            미리듣기 갱신
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="space-y-3.5">
                      {TWO_TRACK_SLIDER_DEFS.map((slider) => {
                        const val = Number(twoTrackSettings[slider.key] ?? 0);
                        const formatted =
                          slider.signed && val > 0 ? `+${val}${slider.unit}` : `${val}${slider.unit}`;
                        return (
                          <label key={slider.key} className="block space-y-1">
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
                              disabled={Boolean(twoTrackRenderLoading)}
                              onChange={(e) => handleSliderChange(slider.key, e.target.value)}
                              className="w-full accent-[#1ed760] disabled:opacity-50"
                            />
                            <div className="text-[11px] text-zinc-400">{slider.hint}</div>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Right Column: Progress + StudioAbPlayer + Metrics + Export */}
                <div className="space-y-3 lg:col-span-7">
                  {(twoTrackPreviewLoading || twoTrackRenderLoading) && (
                    <div className="rounded-2xl border border-[#1ed760]/25 bg-[#131319] px-4 py-4 text-[12.5px] text-zinc-200">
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
                          className="h-full rounded-full bg-gradient-to-r from-[#1ed760] to-[#34d399] transition-all duration-300"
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

                  {twoTrackPreview && !twoTrackPreviewLoading && (
                    <>
                      <StudioAbPlayer
                        title="2트랙 실시간 A/B 비교"
                        subtitle={`${fmtSec(twoTrackPreview.previewStartSec)}~${fmtSec(twoTrackPreview.previewStartSec + twoTrackPreview.clipDurationSec)} · 동일 음량 매칭`}
                        badges={[{ label: '브라우저 로컬 DSP', tone: 'emerald' }]}
                        abMode={abMode}
                        beforeLabel="원본 합본 (Before)"
                        afterLabel="2트랙 믹스 (After)"
                        isPlaying={effectiveIsPlaying}
                        currentTime={effectivePlayTime}
                        duration={effectivePlayDur}
                        showScrubber={!hubEmbedded}
                        onTogglePlay={togglePlay}
                        onSwitchAb={handleSwitchAb}
                        onSeek={handleSeek}
                      />

                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="rounded-xl border border-white/[0.07] bg-[#131319] p-3">
                          <div className="text-[11px] text-zinc-400">자동 보컬 밸런스</div>
                          <div className="font-mono-code mt-1 text-[13.5px] font-bold text-zinc-100">
                            {twoTrackPreview.metrics.autoVocalGainDb >= 0 ? '+' : ''}
                            {twoTrackPreview.metrics.autoVocalGainDb} dB
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-400">자동 볼륨 매칭</div>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-[#131319] p-3">
                          <div className="text-[11px] text-zinc-400">출력 피크 안전선</div>
                          <div className="font-mono-code mt-1 text-[13.5px] font-bold text-[#4ade80]">
                            {twoTrackPreview.metrics.peakCeilingDb} dBFS
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-400">클리핑 안전선</div>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-[#131319] p-3">
                          <div className="text-[11px] text-zinc-400">미리듣기 구간</div>
                          <div className="font-mono-code mt-1 text-[13.5px] font-bold text-sky-300">
                            {fmtSec(twoTrackPreview.previewStartSec)} ~{' '}
                            {fmtSec(twoTrackPreview.previewStartSec + twoTrackPreview.clipDurationSec)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-400">보컬 활성 30초</div>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-[#131319] p-3">
                          <div className="text-[11px] text-zinc-400">전체 길이</div>
                          <div className="font-mono-code mt-1 text-[13.5px] font-bold text-zinc-100">
                            {fmtSec(twoTrackPreview.metrics.totalDurationSec)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-400">48kHz 로컬 믹스</div>
                        </div>
                      </div>

                      {Array.isArray(twoTrackPreview.summaryActions) &&
                        twoTrackPreview.summaryActions.length > 0 && (
                          <details className="group rounded-xl border border-white/[0.07] bg-[#131319] px-3.5 py-2.5">
                            <summary className="flex cursor-pointer list-none items-center justify-between text-[12px] font-semibold text-zinc-300 transition hover:text-zinc-100">
                              <span>
                                적용된 2트랙 믹스 상세 보기 ({twoTrackPreview.summaryActions.length}건)
                              </span>
                              <span className="text-[11px] text-zinc-500 transition-transform group-open:rotate-180">
                                ▼
                              </span>
                            </summary>
                            <ul className="mt-2.5 space-y-1.5 border-t border-white/[0.06] pt-2.5 text-[12px] text-zinc-300">
                              {twoTrackPreview.summaryActions.map((act, idx) => (
                                <li key={idx} className="flex items-start gap-2">
                                  <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]" />
                                  <span>{act}</span>
                                </li>
                              ))}
                            </ul>
                          </details>
                        )}

                      {/* Mode 2 Export Dock */}
                      {(() => {
                        const isOversize16Bit =
                          twoTrackDownload?.metrics?.bitDepth === 16 ||
                          Boolean(vocalBuffer && vocalBuffer.duration > 270);
                        return (
                      <div className="space-y-3 rounded-2xl border border-white/[0.09] bg-[#0e0e13] p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-zinc-300">
                          <span>
                            <strong className="text-[#4ade80]">2트랙 AI 믹스 WAV 저장</strong>은 브라우저 로컬 처리 · 서버 전송 없음
                          </span>
                          <span className="rounded-md border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                            {isOversize16Bit
                              ? 'Zero-Upload · 16-bit WAV (대용량 자동 조정)'
                              : 'Zero-Upload · 24-bit WAV'}
                          </span>
                        </div>

                        {twoTrackRenderError && (
                          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                            {twoTrackRenderError}
                          </div>
                        )}

                        <div className="flex flex-col gap-2.5 sm:flex-row">
                          <button
                            type="button"
                            disabled={Boolean(twoTrackRenderLoading)}
                            onClick={() => handleRenderTwoTrackFull(false)}
                            className="flex-1 rounded-xl border border-white/15 bg-[#18181f] px-4 py-3 text-[13px] font-semibold text-zinc-100 transition hover:bg-[#22222c] disabled:opacity-50"
                          >
                            {twoTrackRenderLoading === 'wav'
                              ? '풀트랙 2트랙 믹스 WAV 렌더링 중...'
                              : isOversize16Bit
                                ? '풀트랙 16-bit WAV 저장 (대용량 자동 조정)'
                                : '풀트랙 24-bit WAV 저장'}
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
                            <span className="truncate py-0.5 font-medium leading-[1.55]">생성 완료: {twoTrackDownload.name}</span>
                            <div className="flex items-center gap-3">
                              {hubEmbedded && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    playTrack({
                                      id: `mix2:full:${twoTrackDownload.name}`,
                                      title: twoTrackDownload.name,
                                      artist: 'KKIRI 2트랙 AI 믹스',
                                      src: twoTrackDownload.url,
                                      source: 'studio',
                                    })
                                  }
                                  className="font-semibold text-[#4ade80] hover:underline"
                                >
                                  ▶ 플레이어로 듣기
                                </button>
                              )}
                              <a
                                href={twoTrackDownload.url}
                                download={twoTrackDownload.name}
                                className="font-semibold text-zinc-200 underline underline-offset-2 hover:text-white"
                              >
                                다시 다운로드
                              </a>
                              {hubEmbedded && twoTrackDownload.file && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    enqueueFile('audio', twoTrackDownload.file, twoTrackDownload.name);
                                    toast.success('2트랙 믹스 음원을 릴리즈 대기열에 담았습니다.', {
                                      action: {
                                        label: '릴리즈로 이동',
                                        onClick: () => navigate('/release'),
                                      },
                                    });
                                  }}
                                  className="rounded-lg border border-[#1ed760]/45 bg-[#1ed760]/15 px-2.5 py-1 text-[11px] font-bold text-[#4ade80] hover:bg-[#1ed760]/25"
                                >
                                  릴리즈로 보내기 →
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                        );
                      })()}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
        </div>
      )}
    </div>
  );
}
