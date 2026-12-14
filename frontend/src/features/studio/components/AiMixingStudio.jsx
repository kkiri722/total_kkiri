import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from './SingleAnalyzer';
import { getFreshAccessToken } from '../supabaseClient';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { validateAudioFileClient } from '../utils/audioValidation';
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
  onPreviewPublicView = null,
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
  const previewCacheRef = useRef(new Map());
  const beforeUrlCacheRef = useRef({ file: null, previewId: '', beforeUrl: '' });
  const twoTrackPreviewUrlsRef = useRef({ beforeUrl: '', afterUrl: '' });
  const lastDownloadUrlRef = useRef('');
  const twoTrackDownloadUrlRef = useRef('');

  // Top-level workflow mode ('polish' | 'twotrack')
  const [mixMode, setMixMode] = useState('polish');

  // Mode 1: 1-Track Polish state
  const [file, setFile] = useState(null);
  const [analysisPayload, setAnalysisPayload] = useState(null);
  const [highlightOffset, setHighlightOffset] = useState(null);
  const [intensity, setIntensity] = useState('standard');

  const [previewLoading, setPreviewLoading] = useState(false);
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

  const [beatFile, setBeatFile] = useState(null);
  const [beatBuffer, setBeatBuffer] = useState(null);
  const [beatDecoding, setBeatDecoding] = useState(false);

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
  const runMixPreview = async (targetFile, targetAnalysis, targetIntensity, targetOffset = null) => {
    if (!(targetFile instanceof File)) return;
    const cached = previewCacheRef.current.get(targetIntensity);
    if (cached) {
      stopAudio();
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
    setPreviewError('');

    const sendReq = async (usePid) => {
      const fd = new FormData();
      fd.append('intensity', targetIntensity);
      if (targetAnalysis && typeof targetAnalysis === 'object') {
        fd.append('analysis_json', JSON.stringify(targetAnalysis));
      }
      fd.append('file_name', targetFile.name || 'track.wav');

      if (usePid && beforeUrlCacheRef.current.previewId) {
        fd.append('preview_id', beforeUrlCacheRef.current.previewId);
        if (beforeUrlCacheRef.current.beforeUrl) {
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
      let res = await sendReq(canUsePid);
      if (canUsePid && res.status === 404) {
        beforeUrlCacheRef.current.previewId = '';
        res = await sendReq(false);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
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
        !data.before_audio_url && beforeUrlCacheRef.current.beforeUrl
          ? { ...data, before_audio_url: beforeUrlCacheRef.current.beforeUrl }
          : data;

      previewCacheRef.current.set(targetIntensity, merged);
      setPreviewData(merged);
      setAbMode('after');
      setPlayDur(Number(merged.clip_duration || 30));
    } catch (err) {
      if (err?.name === 'AbortError') return;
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
    runMixPreview(f, anal, 'standard', hl);
    onConsumeIncomingTrack?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingTrack]);

  // Mode 1 file pick
  const handleSelectFile = async (rawFile) => {
    if (!rawFile) return;
    const check = await validateAudioFileClient(rawFile, { isEn });
    if (!check.ok) {
      toast.error(check.message || '지원하지 않는 오디오 파일입니다.');
      return;
    }
    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: rawFile, previewId: '', beforeUrl: '' };
    setFile(rawFile);
    setAnalysisPayload(null);
    setHighlightOffset(null);
    revokeUrlSafe(lastDownloadUrlRef.current);
    lastDownloadUrlRef.current = '';
    setLastDownload(null);
    setRenderError('');
    runMixPreview(rawFile, null, intensity, null);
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
    const check = await validateAudioFileClient(rawFile, { isEn });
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
      runMixPreview(file, analysisPayload, nextInt, highlightOffset);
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
      if (analysisPayload && typeof analysisPayload === 'object') {
        fd.append('analysis_json', JSON.stringify(analysisPayload));
      }

      const res = await fetch(`${API_BASE_URL}/api/mix/render`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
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
    <div className="mx-auto w-full max-w-4xl space-y-5">
      {/* Admin Beta Guard Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-4 py-2.5 text-[12px] text-amber-200">
        <div className="flex items-center gap-2">
          <span className="font-mono-code rounded bg-amber-400/20 px-2 py-0.5 text-[10.5px] font-bold text-amber-300">
            ADMIN BETA
          </span>
          <span>현재 관리자 전용 테스트 모드입니다. 일반 유저에게는 &ldquo;공사중&rdquo; 화면이 그대로 보입니다.</span>
        </div>
        {onPreviewPublicView && (
          <button
            type="button"
            onClick={onPreviewPublicView}
            className="rounded-lg border border-white/15 bg-black/30 px-2.5 py-1 text-[11.5px] font-medium text-zinc-200 transition hover:bg-white/10"
          >
            일반 유저 &ldquo;공사중&rdquo; 화면 보기
          </button>
        )}
      </div>

      {/* Main Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#101014] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.45)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono-code rounded border border-[#1ed760]/35 bg-[#1ed760]/12 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
                {mixMode === 'twotrack' ? '2-TRACK VOCAL + BEAT DSP' : '1-TRACK M/S POLISH'}
              </span>
              {mixMode === 'polish' && analysisPayload && (
                <span className="font-mono-code rounded border border-sky-400/35 bg-sky-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-sky-300">
                  1곡 분석 진단 연동됨
                </span>
              )}
            </div>
            <h2 className="mt-2 text-[19px] font-bold tracking-tight text-zinc-100">
              KKIRI AI 믹스+보정 스튜디오
            </h2>
            <p className="mt-0.5 text-[12.5px] text-zinc-400">
              {mixMode === 'twotrack'
                ? '1곡 분석 없이 보컬(아카펠라)과 비트(MR)를 바로 합쳐 믹스한 뒤 AI 마스터링으로 넘깁니다.'
                : '합본 1곡의 먹먹함·보컬 포켓·치찰음을 동일 음량 기준으로 안전하게 보정합니다.'}
            </p>
          </div>
          {mixMode === 'polish' && file && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-white/10 bg-[#18181d] px-3 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:border-white/25"
            >
              다른 음원 선택
            </button>
          )}
        </div>

        {/* Dual-Workflow Mode Switcher */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          <button
            type="button"
            onClick={() => handleSwitchWorkflow('polish')}
            className={`rounded-xl border px-4 py-3 text-left transition ${
              mixMode === 'polish'
                ? 'border-[#1ed760]/60 bg-[#1ed760]/10 text-zinc-100'
                : 'border-white/[0.08] bg-[#15151b] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-bold">1트랙 빠른 보정</span>
              <span className="rounded-full border border-sky-400/35 bg-sky-500/10 px-2 py-0.5 text-[10px] font-semibold text-sky-300">
                분석 연동 추천
              </span>
            </div>
            <div className="mt-1 text-[11.5px] opacity-80">1곡 분석 → 보정 → AI 마스터링</div>
          </button>

          <button
            type="button"
            onClick={() => handleSwitchWorkflow('twotrack')}
            className={`rounded-xl border px-4 py-3 text-left transition ${
              mixMode === 'twotrack'
                ? 'border-[#1ed760]/60 bg-[#1ed760]/10 text-zinc-100'
                : 'border-white/[0.08] bg-[#15151b] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[13.5px] font-bold">2트랙 AI 믹스 (보컬 + 비트)</span>
              <span className="rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2 py-0.5 text-[10px] font-semibold text-[#4ade80]">
                분석 없이 바로
              </span>
            </div>
            <div className="mt-1 text-[11.5px] opacity-80">보컬·비트 업로드 → AI 믹스 → AI 마스터링</div>
          </button>
        </div>

        {/* Visual 3-Step Pipeline Stepper */}
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-white/[0.07] bg-[#141419] px-3.5 py-2.5 text-[11.5px]">
          {mixMode === 'polish' ? (
            <>
              {onGoSingle ? (
                <button
                  type="button"
                  onClick={onGoSingle}
                  className="rounded-md border border-white/10 bg-[#1b1b22] px-2.5 py-1 font-medium text-zinc-300 transition hover:border-[#1ed760]/40 hover:text-white"
                >
                  1. 1곡 분석
                </button>
              ) : (
                <span className="rounded-md border border-white/10 bg-[#1b1b22] px-2.5 py-1 text-zinc-400">
                  1. 1곡 분석
                </span>
              )}
              <span className="text-zinc-500">→</span>
              <span className="rounded-md border border-[#1ed760]/50 bg-[#1ed760]/15 px-2.5 py-1 font-bold text-[#4ade80]">
                2. 1트랙 보정 (현재)
              </span>
              <span className="text-zinc-500">→</span>
              <span className="rounded-md border border-white/10 bg-[#1b1b22] px-2.5 py-1 text-zinc-400">
                3. AI 마스터링
              </span>
            </>
          ) : (
            <>
              <span className="rounded-md border border-white/10 bg-[#1b1b22] px-2.5 py-1 text-zinc-300">
                1. 보컬 + 비트 선택
              </span>
              <span className="text-zinc-500">→</span>
              <span className="rounded-md border border-[#1ed760]/50 bg-[#1ed760]/15 px-2.5 py-1 font-bold text-[#4ade80]">
                2. 2트랙 AI 믹스 (현재)
              </span>
              <span className="text-zinc-500">→</span>
              <span className="rounded-md border border-white/10 bg-[#1b1b22] px-2.5 py-1 text-zinc-400">
                3. AI 마스터링
              </span>
            </>
          )}
        </div>

        {/* Hidden Inputs */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.flac,.ogg,.aac"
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
          accept=".mp3,.wav,.m4a,.flac,.ogg,.aac"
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
          accept=".mp3,.wav,.m4a,.flac,.ogg,.aac"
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
            {!analysisPayload && onGoSingle && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/25 bg-sky-500/[0.06] px-3.5 py-2.5 text-[12px] text-sky-100">
                <span>1곡 분석을 먼저 거치면 진단 처방 그대로 더 정밀하게 보정됩니다.</span>
                <button
                  type="button"
                  onClick={onGoSingle}
                  className="rounded-lg border border-sky-400/40 bg-sky-500/15 px-2.5 py-1 text-[11.5px] font-semibold text-sky-200 transition hover:bg-sky-500/25"
                >
                  1곡 분석 먼저 하기 →
                </button>
              </div>
            )}

            {!file ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="mt-4 flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-[#1ed760]/35 bg-[#141419] px-6 py-12 text-center transition hover:border-[#1ed760]/60 hover:bg-[#17171d]"
              >
                <span className="text-[15px] font-semibold text-zinc-100">
                  1트랙 빠른 보정을 적용할 음원(.wav / .mp3 / .flac)을 선택하세요
                </span>
                <span className="mt-1.5 text-[12.5px] text-zinc-400">
                  1곡 분석 완료 후 [처방대로 1트랙 보정]으로 넘어오면 분석 수치 그대로 더 정밀하게 보정됩니다.
                </span>
              </button>
            ) : (
              <div className="mt-5 space-y-5">
                {/* Intensity Selector */}
                <div>
                  <div className="mb-2 flex items-center justify-between text-[12px]">
                    <span className="font-semibold text-zinc-300">보정 스타일 ({file.name})</span>
                    {recipe.is_instrumental && (
                      <span className="text-sky-300">인스트루멘탈 분기 적용 (보컬 포켓 자동 해제)</span>
                    )}
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    {INTENSITY_OPTIONS.map((opt) => {
                      const active = intensity === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          disabled={previewLoading}
                          onClick={() => handleIntensityChange(opt.id)}
                          className={`rounded-xl border px-4 py-3 text-left transition ${
                            active
                              ? 'border-[#1ed760]/60 bg-[#1ed760]/12 text-zinc-100'
                              : 'border-white/[0.08] bg-[#16161c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          <div className="text-[13.5px] font-bold">{opt.ko}</div>
                          <div className="mt-0.5 text-[11.5px] leading-snug opacity-80">{opt.desc}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Loading / Error */}
                {previewLoading && (
                  <div className="rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.06] px-4 py-5 text-center text-[13px] text-zinc-200">
                    30초 하이라이트 구간에 7단계 M/S 다이나믹 보정과 동일 음량 매칭을 적용하는 중...
                  </div>
                )}
                {previewError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                    {previewError}
                  </div>
                )}

                {/* A/B Player & Delta Metrics */}
                {previewData && !previewLoading && (
                  <>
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
                      <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                        {renderError}
                      </div>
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
                          className="flex-1 rounded-xl bg-[#1ed760] px-4 py-3 text-[13.5px] font-bold text-[#09090b] transition hover:bg-[#32e572] disabled:opacity-50"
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
          <div className="mt-4 space-y-5">
            <div className="rounded-xl border border-white/[0.07] bg-[#141419] px-3.5 py-2.5 text-[12px] text-zinc-300">
              DAW에서 같은 시작점(0:00)으로 뽑은 <strong className="text-white">보컬(아카펠라)</strong>과{' '}
              <strong className="text-white">비트(MR)</strong> 파일을 올리면 가장 정확합니다. 모든 2트랙 믹싱은 브라우저 안에서 안전하게 처리됩니다.
            </div>

            {/* Dual File Upload Dropzones */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={vocalDecoding}
                onClick={() => vocalInputRef.current?.click()}
                className={`flex flex-col items-start justify-between rounded-xl border px-4 py-4 text-left transition ${
                  vocalBuffer
                    ? 'border-[#1ed760]/45 bg-[#1ed760]/[0.07] hover:border-[#1ed760]/70'
                    : 'border-dashed border-white/20 bg-[#141419] hover:border-[#1ed760]/50 hover:bg-[#17171e]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-[#4ade80]">TRACK 1 · 보컬 (아카펠라)</span>
                  <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-zinc-300">
                    {vocalDecoding ? '불러오는 중...' : vocalBuffer ? '변경' : '파일 선택'}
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
              </button>

              <button
                type="button"
                disabled={beatDecoding}
                onClick={() => beatInputRef.current?.click()}
                className={`flex flex-col items-start justify-between rounded-xl border px-4 py-4 text-left transition ${
                  beatBuffer
                    ? 'border-sky-400/45 bg-sky-500/[0.07] hover:border-sky-400/70'
                    : 'border-dashed border-white/20 bg-[#141419] hover:border-sky-400/50 hover:bg-[#17171e]'
                }`}
              >
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="text-[12px] font-bold text-sky-300">TRACK 2 · 비트 (MR / 반주)</span>
                  <span className="rounded bg-white/[0.06] px-2 py-0.5 text-[10.5px] text-zinc-300">
                    {beatDecoding ? '불러오는 중...' : beatBuffer ? '변경' : '파일 선택'}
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
              </button>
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
                          className="flex-1 rounded-xl bg-[#1ed760] px-4 py-3 text-[13.5px] font-bold text-[#09090b] transition hover:bg-[#32e572] disabled:opacity-50"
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
    </div>
  );
}
