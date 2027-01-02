import React, { useState, useRef, useEffect, useCallback } from 'react';
import { toast } from 'sonner';
import { getFreshAccessToken } from '../supabaseClient';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { useGlobalPlayer } from '../../../shared/player/GlobalPlayerContext';
import { trackEvent, trackFunnel } from '../../../shared/analytics/ga4';
import ShellConfirmModal from './ShellConfirmModal';
import { StudioAbPlayer } from './StudioAbPlayer';
import { validateAudioFileClient } from '../utils/audioValidation';
import {
  KkiriBusyBanner,
  KKIRI_BUSY_MSG,
  isKkiriBusyError,
} from '../../../shared/components/KkiriBusyBanner';

const API_BASE_URL =
  import.meta.env.VITE_API_URL || 'https://kkiri722-kkiri722-hit-backend.hf.space';
const MASTER_MP3_SHELL_COST = 2;
const MASTER_WAV_SHELL_COST = 2;

const STYLE_OPTIONS = [
  {
    id: 'balanced',
    ko: '밸런스',
    en: 'Balanced',
    descKo: '원곡 색깔 유지 · 먹먹함과 클리핑만 깔끔 정리',
    descEn: 'Preserves original tone while fixing mud & clipping',
  },
  {
    id: 'punch',
    ko: '펀치',
    en: 'Warm & Punch',
    descKo: '킥·베이스 저역 탄력과 묵직한 타격감 보강',
    descEn: 'Tighter low-end punch & warm analog body',
  },
  {
    id: 'bright',
    ko: '선명',
    en: 'Open & Bright',
    descKo: '보컬을 앞으로 꺼내고 고역을 시원하게 개방',
    descEn: 'Forward vocal presence & crisp top-end air',
  },
];

const INTENSITY_OPTIONS = [
  { id: 'soft', ko: '부드럽게', en: 'Soft', lufs: '-11.5 LUFS' },
  { id: 'standard', ko: '표준', en: 'Standard', lufs: '-10.0 LUFS' },
  { id: 'loud', ko: '강하게', en: 'Loud', lufs: '-8.2 LUFS' },
];

const GENRE_OPTIONS = [
  { id: 'auto', ko: '자동', en: 'Auto', recStyle: 'balanced' },
  { id: 'k-pop', ko: 'K-POP·팝', en: 'K-Pop / Pop', recStyle: 'bright' },
  { id: 'hip-hop', ko: '힙합·트랩', en: 'Hip-Hop', recStyle: 'punch' },
  { id: 'r-n-b', ko: 'R&B', en: 'R&B', recStyle: 'balanced' },
  { id: 'edm', ko: 'EDM', en: 'EDM', recStyle: 'punch' },
  { id: 'rock', ko: '록·밴드', en: 'Rock', recStyle: 'punch' },
  { id: 'acoustic', ko: '발라드·어쿠스틱', en: 'Acoustic', recStyle: 'balanced' },
];

const MASTER_GENRE_ALIAS = {
  'k-pop': 'k-pop',
  kpop: 'k-pop',
  pop: 'k-pop',
  'indie-pop': 'k-pop',
  'hip-hop': 'hip-hop',
  hiphop: 'hip-hop',
  rap: 'hip-hop',
  trap: 'hip-hop',
  'r-n-b': 'r-n-b',
  rnb: 'r-n-b',
  soul: 'r-n-b',
  edm: 'edm',
  electronic: 'edm',
  dance: 'edm',
  rock: 'rock',
  band: 'rock',
  metal: 'rock',
  acoustic: 'acoustic',
  ballad: 'acoustic',
  indie: 'acoustic',
  'singer-songwriter': 'acoustic',
  folk: 'acoustic',
};

function resolveMasteringGenre(rawGenre) {
  const key = String(rawGenre || '').trim().toLowerCase();
  if (!key) return 'auto';
  return MASTER_GENRE_ALIAS[key] || 'auto';
}

const PREVIEW_LOADING_STEPS_KO = [
  '하이라이트 구간의 음압과 저역 밸런스를 살피고 있어요...',
  '먹먹한 대역을 걷어내고 보컬·악기 선명도를 다듬고 있어요...',
  '클리핑 없는 상업 표준 마스터링 사운드로 완성하고 있어요!',
];

const PREVIEW_LOADING_STEPS_EN = [
  'Scanning highlight loudness and low-end balance...',
  'Cleaning mud and polishing vocal & instrument clarity...',
  'Locking in a clip-safe studio master preview!',
];

const FULL_MASTER_STEPS_KO = [
  'KKIRI AI 마스터링 콘솔에 원음 트랙을 불러오고 있어요...',
  '저역대를 단단하게 모으고 보컬 포켓 밸런스를 잡는 중이에요...',
  '멀티밴드 다이내믹스로 드럼과 멜로디에 탄력을 불어넣고 있어요...',
  '트루피크 리미터로 클리핑 없이 상업 음압을 맞추고 있어요...',
  '고음질 풀버전 마스터 파일을 정밀 인코딩·검증하고 있어요...',
];

const FULL_MASTER_STEPS_EN = [
  'Loading your full track onto the KKIRI Mastering Console...',
  'Tightening low-end punch & carving vocal pocket clarity...',
  'Applying multiband dynamics for commercial glue...',
  'Finishing loudness with clip-safe True-Peak limiting...',
  'Precision-encoding and verifying your full-track master file...',
];

const FULL_MASTER_LOOP_KO = [
  '전곡 정밀 마스터링 연산 중 · 멈춘 것이 아니니 잠시만 기다려 주세요',
  '트루피크 클리핑 방지 정밀 검사 중...',
  '유통사 규격 음압 및 스테레오 위상 밸런스 검증 중...',
  '고음질 마스터 파일 패키징 및 다운로드 전송 준비 중...',
];

const FULL_MASTER_LOOP_EN = [
  'Running full-track mastering DSP—working normally...',
  'Verifying True-Peak clip safety across the entire track...',
  'Checking commercial loudness target & stereo phase balance...',
  'Packaging your high-res master file for download...',
];

function fmtTime(sec) {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function MasteringStudio({
  user = null,
  hubEmbedded = false,
  isActive = true,
  shellTokens = 0,
  lang = 'ko',
  incomingTrack = null,
  latestAnalyzedTrack = null,
  prewarmedMaster = null,
  onConsumeIncomingTrack = null,
  onCancelPrewarm = null,
  onMasterReady = null,
  onOpenCoverWithTrack = null,
  onOpenAuth = null,
  onSyncShellTokens = null,
  onOpenShop = null,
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
  const selectSeqRef = useRef(0);
  const fullAbortRef = useRef(null);
  const lastDownloadUrlRef = useRef('');

  useEffect(() => {
    retireBlobUrlRef.current = retireBlobUrl;
  }, [retireBlobUrl]);

  useEffect(() => {
    gpCurrentRef.current = gpCurrent;
    gpIsPlayingRef.current = gpIsPlaying;
  }, [gpCurrent, gpIsPlaying]);

  const [file, setFile] = useState(null);
  const [sourceFileName, setSourceFileName] = useState('');
  const [dragActive, setDragActive] = useState(false);
  const [highlightOffset, setHighlightOffset] = useState(null);
  const [style, setStyle] = useState('balanced');
  const [intensity, setIntensity] = useState('standard');
  const [genre, setGenre] = useState('auto');
  const [outputFormat, setOutputFormat] = useState('wav');
  const effectiveFormat = useUnifiedEconomy ? 'wav' : outputFormat;
  const isHubAdmin = Boolean(useUnifiedEconomy && hubEconomy?.is_admin);
  const masterFreeRemaining = hubEconomy?.daily_pass?.master_free_remaining ?? 1;
  const masterFreeTotal = hubEconomy?.daily_pass?.master_free_total ?? 1;
  const activeMasterCost = useUnifiedEconomy
    ? isHubAdmin || masterFreeRemaining > 0
      ? 0
      : 2
    : effectiveFormat === 'wav'
      ? MASTER_WAV_SHELL_COST
      : MASTER_MP3_SHELL_COST;

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewData, setPreviewData] = useState(null);

  const [abMode, setAbMode] = useState('after'); // 'after' | 'before'
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTime, setPlayTime] = useState(0);
  const [playDur, setPlayDur] = useState(30);

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [fullLoading, setFullLoading] = useState(false);
  const [previewLoadStep, setPreviewLoadStep] = useState(0);
  const [previewElapsedSec, setPreviewElapsedSec] = useState(0);
  const [fullLoadStep, setFullLoadStep] = useState(0);
  const [fullElapsedSec, setFullElapsedSec] = useState(0);
  const [fullError, setFullError] = useState('');
  const [lastDownload, setLastDownload] = useState(null); // { url, name, metrics }
  const [incomingMixHandoff, setIncomingMixHandoff] = useState(null);
  const mixHandoffRef = useRef(null);

  const isMasterProcessing = Boolean(previewLoading || fullLoading);
  const hasMasterWork = Boolean(
    file instanceof File || isMasterProcessing || previewData || lastDownload,
  );
  useRegisterWorkGuard('studio-mastering', {
    active: hasMasterWork,
    processing: isMasterProcessing,
    labelKo: 'AI 마스터링',
    labelEn: 'AI Mastering',
  });

  useEffect(() => {
    if (previewData) {
      onMasterReady?.();
    }
  }, [previewData, onMasterReady]);

  useEffect(() => {
    if (!previewLoading) {
      setPreviewLoadStep(0);
      setPreviewElapsedSec(0);
      return undefined;
    }
    setPreviewLoadStep(0);
    setPreviewElapsedSec(0);
    const stepId = setInterval(() => {
      setPreviewLoadStep((s) => Math.min(2, s + 1));
    }, 1200);
    const timerId = setInterval(() => {
      setPreviewElapsedSec((s) => s + 1);
    }, 1000);
    return () => {
      clearInterval(stepId);
      clearInterval(timerId);
    };
  }, [previewLoading]);

  useEffect(() => {
    if (!fullLoading) {
      setFullLoadStep(0);
      setFullElapsedSec(0);
      return undefined;
    }
    setFullLoadStep(0);
    setFullElapsedSec(0);
    const stepId = setInterval(() => {
      setFullLoadStep((s) => Math.min(4, s + 1));
    }, 3200);
    const timerId = setInterval(() => {
      setFullElapsedSec((s) => s + 1);
    }, 1000);
    return () => {
      clearInterval(stepId);
      clearInterval(timerId);
    };
  }, [fullLoading]);

  const fileInputRef = useRef(null);
  const abortRef = useRef(null);
  const audioRefs = useRef({ before: null, after: null });
  const abModeRef = useRef('after');
  const appliedPrewarmKeyRef = useRef('');
  const manualOverrideRef = useRef(false);
  const lastSeenPrewarmKeyRef = useRef('');
  const previewClipCacheRef = useRef({ file: null, previewId: '', beforeAudioUrl: '' });
  const previewResultMapRef = useRef(new Map());

  const seedPreviewCaches = useCallback((targetFile, data) => {
    if (!(targetFile instanceof File) || !data) return;
    if (previewClipCacheRef.current.file !== targetFile) {
      previewResultMapRef.current.clear();
    }
    const nextBefore = data.before_audio_url || previewClipCacheRef.current.beforeAudioUrl || '';
    previewClipCacheRef.current = {
      file: targetFile,
      previewId: data.preview_id || previewClipCacheRef.current.previewId || '',
      beforeAudioUrl: nextBefore,
    };
    const merged = nextBefore && !data.before_audio_url ? { ...data, before_audio_url: nextBefore } : data;
    if (merged.style && merged.intensity) {
      const gKey = merged.genre || 'auto';
      const handoffSig = mixHandoffRef.current ? String(mixHandoffRef.current.flow || '1track') : 'direct';
      previewResultMapRef.current.set(`${merged.style}::${merged.intensity}::${gKey}::${handoffSig}`, merged);
    }
  }, []);

  useEffect(() => {
    abModeRef.current = abMode;
  }, [abMode]);

  const getAbTrack = useCallback(
    (mode) => {
      if (!previewData) return null;
      const src = mode === 'after' ? previewData.after_audio_url : previewData.before_audio_url;
      if (!src) return null;
      const pid = previewData.preview_id || file?.name || 'clip';
      return {
        id: `mastering:${mode}:${pid}`,
        title: `[${mode === 'after' ? 'After 마스터' : 'Before 원본'}] ${file?.name || '마스터링 30초 비교'}`,
        artist: '스튜디오 · AI 마스터링',
        src,
        source: 'mastering',
      };
    },
    [previewData, file?.name],
  );

  const abAfterTrack = getAbTrack('after');
  const abBeforeTrack = getAbTrack('before');
  const isPreviewInPlayer = Boolean(
    hubEmbedded &&
      gpCurrent &&
      ((abAfterTrack && gpCurrent.id === abAfterTrack.id) ||
        (abBeforeTrack && gpCurrent.id === abBeforeTrack.id)),
  );
  const effectiveIsPlaying = isPreviewInPlayer ? gpIsPlaying : isPlaying;
  const effectivePlayTime = isPreviewInPlayer ? gpCurrentTime : playTime;
  const effectivePlayDur = isPreviewInPlayer
    ? gpDuration || previewData?.clip_duration || playDur
    : playDur;

  useEffect(() => {
    if (!hubEmbedded || !isActive || !previewData) return;
    const t = getAbTrack(abModeRef.current);
    if (!t) return;
    if (gpIsPlayingRef.current && gpCurrentRef.current && gpCurrentRef.current.id !== t.id) return;
    loadTrack(t);
  }, [hubEmbedded, isActive, previewData, getAbTrack, loadTrack]);

  useEffect(() => {
    if (!hubEmbedded || !isActive || !lastDownload?.url) return;
    const targetId = `mastering:${lastDownload.name}`;
    if (gpIsPlayingRef.current && gpCurrentRef.current && gpCurrentRef.current.id !== targetId) return;
    loadTrack({
      id: targetId,
      title: lastDownload.name,
      artist: 'KKIRI AI 마스터링 (풀버전)',
      src: lastDownload.url,
      source: 'mastering',
    });
  }, [hubEmbedded, isActive, lastDownload, loadTrack]);

  // Clean up object URL & pending requests on unmount
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (abortRef.current) abortRef.current.abort();
      if (fullAbortRef.current) fullAbortRef.current.abort();
      if (lastDownloadUrlRef.current) {
        if (retireBlobUrlRef.current) retireBlobUrlRef.current(lastDownloadUrlRef.current);
        else URL.revokeObjectURL(lastDownloadUrlRef.current);
        lastDownloadUrlRef.current = '';
      }
    };
  }, []);

  const stopAllAudio = useCallback(() => {
    ['before', 'after'].forEach((k) => {
      const el = audioRefs.current[k];
      if (el) {
        el.pause();
        el.currentTime = 0;
      }
    });
    setIsPlaying(false);
    setPlayTime(0);
  }, []);

  const runPreview = useCallback(
    async (targetFile, targetStyle, targetIntensity, targetOffset = null, targetGenre = 'auto') => {
      if (!(targetFile instanceof File)) return;
      if (abortRef.current) {
        abortRef.current.abort();
      }
      if (onCancelPrewarm) {
        onCancelPrewarm();
      }

      if (previewClipCacheRef.current.file !== targetFile) {
        previewClipCacheRef.current = { file: targetFile, previewId: '', beforeAudioUrl: '' };
        previewResultMapRef.current.clear();
      }

      const genreKey = targetGenre || 'auto';
      const handoffSig = mixHandoffRef.current ? String(mixHandoffRef.current.flow || '1track') : 'direct';
      const comboKey = `${targetStyle}::${targetIntensity}::${genreKey}::${handoffSig}`;
      const localCached = previewResultMapRef.current.get(comboKey);
      if (localCached) {
        stopAllAudio();
        setPreviewError('');
        setFullError('');
        setPreviewData(localCached);
        setAbMode('after');
        setPlayDur(Number(localCached.clip_duration || 30));
        setPreviewLoading(false);
        return;
      }

      const ctrl = new AbortController();
      abortRef.current = ctrl;

      stopAllAudio();
      setPreviewLoading(true);
      setPreviewError('');
      setFullError('');
      trackFunnel('master', 'start');

      const postPreview = async (useCachedId) => {
        const fd = new FormData();
        fd.append('style', targetStyle);
        fd.append('intensity', targetIntensity);
        fd.append('genre', genreKey);
        if (mixHandoffRef.current) {
          fd.append('mix_handoff_json', JSON.stringify(mixHandoffRef.current));
        }
        if (useCachedId && previewClipCacheRef.current.previewId) {
          fd.append('preview_id', previewClipCacheRef.current.previewId);
          if (previewClipCacheRef.current.beforeAudioUrl) {
            fd.append('skip_before', '1');
          }
        } else {
          fd.append('file', targetFile);
          if (targetOffset !== null && targetOffset !== undefined && Number.isFinite(Number(targetOffset))) {
            fd.append('highlight_offset', String(targetOffset));
          }
        }
        return fetch(`${API_BASE_URL}/api/master-preview`, {
          method: 'POST',
          body: fd,
          signal: ctrl.signal,
        });
      };

      try {
        const canUseClipCache = Boolean(
          previewClipCacheRef.current.file === targetFile && previewClipCacheRef.current.previewId
        );
        let res = await postPreview(canUseClipCache);
        if (canUseClipCache && res.status === 404) {
          previewClipCacheRef.current.previewId = '';
          res = await postPreview(false);
        }
        const data = await res.json().catch(() => ({}));
        if (ctrl.signal.aborted || abortRef.current !== ctrl || !mountedRef.current) {
          return;
        }
        if (!res.ok) {
          if (res.status === 503) {
            throw new Error(data.detail || KKIRI_BUSY_MSG);
          }
          throw new Error(data.detail || (isEn ? 'Mastering preview failed.' : '마스터링 미리듣기 생성에 실패했습니다.'));
        }
        const merged =
          !data.before_audio_url && previewClipCacheRef.current.beforeAudioUrl
            ? { ...data, before_audio_url: previewClipCacheRef.current.beforeAudioUrl }
            : data;
        seedPreviewCaches(targetFile, merged);
        setPreviewData(merged);
        setAbMode('after');
        setPlayDur(Number(merged.clip_duration || 30));
        trackEvent('mastering_preview', { style, intensity, genre });
        trackFunnel('master', 'success');
      } catch (err) {
        if (err?.name === 'AbortError' || ctrl.signal.aborted || abortRef.current !== ctrl || !mountedRef.current) {
          return;
        }
        trackFunnel('master', 'fail');
        setPreviewError(err?.message || (isEn ? 'Failed to generate preview.' : '미리듣기 처리 중 오류가 발생했습니다.'));
      } finally {
        if (abortRef.current === ctrl && mountedRef.current) {
          setPreviewLoading(false);
        }
      }
    },
    [isEn, onCancelPrewarm, seedPreviewCaches, stopAllAudio]
  );

  // Handoff from SingleAnalyzer ("✨ 이 곡 바로 마스터링 들어보기")
  useEffect(() => {
    if (!incomingTrack?.file) return;
    const f = incomingTrack.file;
    const hl = incomingTrack.highlightOffset ?? null;
    const incomingPid = incomingTrack.masterPreviewId || (prewarmedMaster?.file === f ? prewarmedMaster.masterPreviewId : '') || '';
    if (incomingPid) {
      if (previewClipCacheRef.current.file !== f) {
        previewResultMapRef.current.clear();
      }
      previewClipCacheRef.current = {
        file: f,
        previewId: incomingPid,
        beforeAudioUrl: previewClipCacheRef.current.file === f ? previewClipCacheRef.current.beforeAudioUrl : '',
      };
    }
    manualOverrideRef.current = false;
    const handoffObj = incomingTrack.mixHandoff || null;
    const mappedGenre = resolveMasteringGenre(incomingTrack?.analysisResult?.detected_genre);
    mixHandoffRef.current = handoffObj;
    setIncomingMixHandoff(handoffObj);
    setFile(f);
    setSourceFileName(incomingTrack.originalFileName || incomingTrack.fileName || f.name || '');
    setHighlightOffset(hl);
    setGenre(mappedGenre);
    if (lastDownloadUrlRef.current) {
      if (retireBlobUrlRef.current) retireBlobUrlRef.current(lastDownloadUrlRef.current);
      else URL.revokeObjectURL(lastDownloadUrlRef.current);
      lastDownloadUrlRef.current = '';
    }
    setLastDownload(null);

    const matchesPrewarm = prewarmedMaster?.file === f;
    if (matchesPrewarm && prewarmedMaster.status === 'ready' && prewarmedMaster.previewData) {
      stopAllAudio();
      setStyle(prewarmedMaster.style || 'balanced');
      setIntensity(prewarmedMaster.intensity || 'standard');
      setPreviewError('');
      setFullError('');
      seedPreviewCaches(f, prewarmedMaster.previewData);
      setPreviewData(prewarmedMaster.previewData);
      setAbMode('after');
      setPlayDur(Number(prewarmedMaster.previewData.clip_duration || 30));
      setPreviewLoading(false);
      appliedPrewarmKeyRef.current = prewarmedMaster.fileKey;
    } else if (matchesPrewarm && prewarmedMaster.status === 'loading') {
      stopAllAudio();
      setStyle(prewarmedMaster.style || 'balanced');
      setIntensity(prewarmedMaster.intensity || 'standard');
      setPreviewError('');
      setFullError('');
      setPreviewData(null);
      setPreviewLoading(true);
    } else {
      if (prewarmedMaster?.fileKey) {
        appliedPrewarmKeyRef.current = prewarmedMaster.fileKey;
      }
      runPreview(f, style, intensity, hl, mappedGenre);
    }

    if (onConsumeIncomingTrack) onConsumeIncomingTrack();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingTrack]);

  // Background prewarm hydration from SingleAnalyzer
  useEffect(() => {
    if (!prewarmedMaster?.file) return;
    if (prewarmedMaster.fileKey !== lastSeenPrewarmKeyRef.current) {
      lastSeenPrewarmKeyRef.current = prewarmedMaster.fileKey;
      manualOverrideRef.current = false;
      mixHandoffRef.current = null;
      setIncomingMixHandoff(null);
    }
    if (manualOverrideRef.current) return;
    if (appliedPrewarmKeyRef.current === prewarmedMaster.fileKey) return;

    mixHandoffRef.current = null;
    setIncomingMixHandoff(null);

    if (prewarmedMaster.status === 'ready' && prewarmedMaster.previewData) {
      stopAllAudio();
      setFile(prewarmedMaster.file);
      setSourceFileName(prewarmedMaster.fileName || prewarmedMaster.file?.name || '');
      setHighlightOffset(prewarmedMaster.highlightOffset ?? null);
      setStyle(prewarmedMaster.style || 'balanced');
      setIntensity(prewarmedMaster.intensity || 'standard');
      setGenre('auto');
      setLastDownload(null);
      setPreviewError('');
      setFullError('');
      seedPreviewCaches(prewarmedMaster.file, prewarmedMaster.previewData);
      setPreviewData(prewarmedMaster.previewData);
      setAbMode('after');
      setPlayDur(Number(prewarmedMaster.previewData.clip_duration || 30));
      setPreviewLoading(false);
      appliedPrewarmKeyRef.current = prewarmedMaster.fileKey;
    } else if (prewarmedMaster.status === 'loading') {
      stopAllAudio();
      setFile(prewarmedMaster.file);
      setSourceFileName(prewarmedMaster.fileName || prewarmedMaster.file?.name || '');
      setHighlightOffset(prewarmedMaster.highlightOffset ?? null);
      setGenre('auto');
      setLastDownload(null);
      setPreviewError('');
      setFullError('');
      setPreviewData(null);
      setPreviewLoading(true);
    } else {
      appliedPrewarmKeyRef.current = prewarmedMaster.fileKey;
      if (prewarmedMaster.masterPreviewId) {
        if (previewClipCacheRef.current.file !== prewarmedMaster.file) {
          previewResultMapRef.current.clear();
        }
        previewClipCacheRef.current = {
          file: prewarmedMaster.file,
          previewId: prewarmedMaster.masterPreviewId,
          beforeAudioUrl:
            previewClipCacheRef.current.file === prewarmedMaster.file
              ? previewClipCacheRef.current.beforeAudioUrl
              : '',
        };
      }
      setFile(prewarmedMaster.file);
      setSourceFileName(prewarmedMaster.fileName || prewarmedMaster.file?.name || '');
      setHighlightOffset(prewarmedMaster.highlightOffset ?? null);
      setGenre('auto');
      setLastDownload(null);
      runPreview(prewarmedMaster.file, style, intensity, prewarmedMaster.highlightOffset ?? null, 'auto');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prewarmedMaster]);

  const handleLoadLatestAnalyzed = useCallback(() => {
    const f = latestAnalyzedTrack?.file;
    if (!(f instanceof File)) return;
    const hl = latestAnalyzedTrack.highlightOffset ?? null;
    const incomingPid = latestAnalyzedTrack.masterPreviewId || '';
    if (previewClipCacheRef.current.file !== f) {
      previewResultMapRef.current.clear();
    }
    previewClipCacheRef.current = {
      file: f,
      previewId: incomingPid,
      beforeAudioUrl:
        previewClipCacheRef.current.file === f ? previewClipCacheRef.current.beforeAudioUrl : '',
    };
    manualOverrideRef.current = true;
    mixHandoffRef.current = null;
    setIncomingMixHandoff(null);
    if (onCancelPrewarm) onCancelPrewarm();
    stopAllAudio();
    setFile(f);
    setSourceFileName(latestAnalyzedTrack.fileName || f.name || '');
    setHighlightOffset(hl);
    setGenre('auto');
    setLastDownload(null);
    setPreviewError('');
    setFullError('');
    runPreview(f, style, intensity, hl, 'auto');
  }, [latestAnalyzedTrack, onCancelPrewarm, stopAllAudio, runPreview, style, intensity]);

  const applySelectedFile = async (picked) => {
    if (!picked) return;
    const seq = ++selectSeqRef.current;
    const check = await validateAudioFileClient(picked, { isEn });
    if (seq !== selectSeqRef.current || !mountedRef.current) return;
    if (!check.ok) {
      const msg =
        check.message || (isEn ? 'Unsupported audio file.' : '지원하지 않는 오디오 파일입니다.');
      toast.error(msg);
      setPreviewError(msg);
      return;
    }
    if (abortRef.current) abortRef.current.abort();
    manualOverrideRef.current = true;
    mixHandoffRef.current = null;
    setIncomingMixHandoff(null);
    if (onCancelPrewarm) onCancelPrewarm();
    stopAllAudio();
    setFile(picked);
    setSourceFileName(picked.name || '');
    setHighlightOffset(null);
    setPreviewData(null);
    setPreviewError('');
    setFullError('');
    if (lastDownloadUrlRef.current) {
      if (retireBlobUrlRef.current) retireBlobUrlRef.current(lastDownloadUrlRef.current);
      else URL.revokeObjectURL(lastDownloadUrlRef.current);
      lastDownloadUrlRef.current = '';
    }
    setLastDownload(null);
  };

  const handleFileChange = async (e) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    await applySelectedFile(picked);
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    setDragActive(false);
    const picked = e.dataTransfer?.files?.[0];
    await applySelectedFile(picked);
  };

  const handleStartPreview = () => {
    if (!(file instanceof File)) {
      toast.warning(isEn ? 'Please select an audio track (.mp3, .wav) first!' : '마스터링할 음원(.mp3, .wav) 파일을 먼저 선택해 주세요!');
      return;
    }
    runPreview(file, style, intensity, highlightOffset, genre);
  };

  const handleSelectStyle = (nextStyle) => {
    if (nextStyle === style) return;
    manualOverrideRef.current = true;
    if (prewarmedMaster?.fileKey) {
      appliedPrewarmKeyRef.current = prewarmedMaster.fileKey;
    }
    setStyle(nextStyle);
    setLastDownload(null);
    if (file instanceof File && previewData) {
      runPreview(file, nextStyle, intensity, highlightOffset, genre);
    }
  };

  const handleSelectIntensity = (nextInten) => {
    if (nextInten === intensity) return;
    manualOverrideRef.current = true;
    if (prewarmedMaster?.fileKey) {
      appliedPrewarmKeyRef.current = prewarmedMaster.fileKey;
    }
    setIntensity(nextInten);
    setLastDownload(null);
    if (file instanceof File && previewData) {
      runPreview(file, style, nextInten, highlightOffset, genre);
    }
  };

  const handleSelectGenre = (nextGenre) => {
    if (nextGenre === genre) return;
    manualOverrideRef.current = true;
    if (prewarmedMaster?.fileKey) {
      appliedPrewarmKeyRef.current = prewarmedMaster.fileKey;
    }
    setGenre(nextGenre);
    setLastDownload(null);
    if (file instanceof File && previewData) {
      runPreview(file, style, intensity, highlightOffset, nextGenre);
    }
  };

  const switchAbMode = (nextMode) => {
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

    const prevEl = audioRefs.current[abModeRef.current];
    const nextEl = audioRefs.current[nextMode];
    const t = prevEl ? prevEl.currentTime : playTime;
    const wasPlaying = prevEl ? !prevEl.paused : false;

    ['before', 'after'].forEach((k) => {
      const el = audioRefs.current[k];
      if (!el) return;
      if (k !== nextMode) {
        el.pause();
        el.muted = true;
      }
    });

    setAbMode(nextMode);
    if (nextEl) {
      nextEl.currentTime = t;
      nextEl.muted = false;
      if (wasPlaying) {
        nextEl.play().catch(() => {});
      }
    }
  };

  const togglePlay = () => {
    if (hubEmbedded) {
      const activeTrack = getAbTrack(abModeRef.current);
      if (activeTrack) {
        playTrack(activeTrack);
      }
      return;
    }
    const cur = audioRefs.current[abModeRef.current];
    if (!cur) return;
    if (cur.paused) {
      ['before', 'after'].forEach((k) => {
        const el = audioRefs.current[k];
        if (el && k !== abModeRef.current) {
          el.pause();
          el.muted = true;
        }
      });
      cur.muted = false;
      cur.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      cur.pause();
      setIsPlaying(false);
    }
  };

  const handleSeek = (val) => {
    if (hubEmbedded) {
      const dur =
        (isPreviewInPlayer && gpDuration > 0 ? gpDuration : previewData?.clip_duration) ||
        playDur ||
        30;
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
    const cur = audioRefs.current[abModeRef.current];
    const dur = cur?.duration || playDur || 30;
    const nextTime = (Number(val) / 1000) * dur;
    ['before', 'after'].forEach((k) => {
      const el = audioRefs.current[k];
      if (el && Number.isFinite(nextTime)) {
        el.currentTime = nextTime;
      }
    });
    setPlayTime(nextTime);
  };

  useEffect(() => {
    if (hubEmbedded) return undefined;
    const id = setInterval(() => {
      const cur = audioRefs.current[abModeRef.current];
      if (!cur) return;
      if (!cur.paused) {
        setPlayTime(cur.currentTime || 0);
        if (cur.duration && Number.isFinite(cur.duration)) {
          setPlayDur(cur.duration);
        }
      }
    }, 120);
    return () => clearInterval(id);
  }, [hubEmbedded]);

  const handleRequestFullMaster = () => {
    if (!(file instanceof File)) return;
    if (!user) {
      if (onOpenAuth) onOpenAuth();
      return;
    }
    if (!isHubAdmin && activeMasterCost > 0 && Number(shellTokens ?? 0) < activeMasterCost) {
      setFullError(
        useUnifiedEconomy
          ? isEn
            ? `Today's free mastering passes are used up. Additional export requires ${activeMasterCost} Mission Shells (Balance: ${shellTokens}).`
            : `오늘 무료 마스터링 횟수를 모두 사용했습니다. 추가 저장에는 미션 조개 ${activeMasterCost}개가 필요합니다. (현재 ${shellTokens}개)`
          : isEn
            ? `You need ${activeMasterCost} 🐚 Shells to export ${effectiveFormat.toUpperCase()} master (Current balance: ${shellTokens}). Analyze 1 track daily for +1 Shell!`
            : `${effectiveFormat.toUpperCase()} 풀버전 마스터에는 🐚 조개 ${activeMasterCost}개가 필요합니다. (현재 보유: ${shellTokens}개 · 매일 1곡 분석 시 +1개 선물)`
      );
      if (useUnifiedEconomy) {
        openMissionsModal();
      } else {
        onOpenShop?.({
          requiredShells: activeMasterCost,
          featureName: isEn
            ? `Full-Track AI Mastering (${effectiveFormat.toUpperCase()})`
            : `AI 마스터링 ${effectiveFormat.toUpperCase()} 저장`,
        });
      }
      return;
    }
    setFullError('');
    setConfirmOpen(true);
  };

  const executeFullMaster = async () => {
    if (!(file instanceof File)) return;
    if (fullAbortRef.current) fullAbortRef.current.abort();
    const ctrl = new AbortController();
    fullAbortRef.current = ctrl;
    setConfirmOpen(false);
    setFullLoading(true);
    setFullError('');
    trackFunnel('master', 'start');
    let hubConsumed = null;
    let refunded = false;
    const refundOnce = async ({ swallow = true } = {}) => {
      if (!useUnifiedEconomy || !hubConsumed || refunded) return;
      refunded = true;
      const spent = hubConsumed.shells_spent;
      hubConsumed = null;
      if (swallow) {
        await refundFeature('mastering', spent).catch(() => {
          // ignore refund error during abort
        });
      } else {
        await refundFeature('mastering', spent);
      }
    };

    try {
      const accessToken = await getFreshAccessToken();
      if (ctrl.signal.aborted || !mountedRef.current) return;
      if (!accessToken) {
        if (onOpenAuth) onOpenAuth();
        setFullError(isEn ? 'Session expired. Please sign in again.' : '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }

      if (useUnifiedEconomy) {
        try {
          hubConsumed = await consumeFeature('mastering');
        } catch (econErr) {
          if (mountedRef.current) {
            setFullError(econErr?.message || '오늘 마스터링 이용 한도 또는 미션 조개를 확인해 주세요.');
          }
          return;
        }
      }

      const fd = new FormData();
      fd.append('file', file);
      fd.append('style', style);
      fd.append('intensity', intensity);
      fd.append('genre', genre);
      fd.append('output_format', effectiveFormat);
      if (mixHandoffRef.current) {
        fd.append('mix_handoff_json', JSON.stringify(mixHandoffRef.current));
      }

      const res = await fetch(`${API_BASE_URL}/api/master-full`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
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
        signal: ctrl.signal,
      });

      if (ctrl.signal.aborted || !mountedRef.current) {
        await refundOnce({ swallow: true });
        return;
      }

      if (!res.ok) {
        await refundOnce({ swallow: false });
        const errJson = await res.json().catch(() => ({}));
        if (res.status === 503) {
          throw new Error(errJson.detail || KKIRI_BUSY_MSG);
        }
        throw new Error(
          errJson.detail ||
            (isEn ? 'Full-track mastering failed. No shells were deducted.' : '풀버전 마스터링 처리에 실패했습니다. 조개는 차감되지 않았습니다.')
        );
      }

      const remHeader = res.headers.get('X-KKIRI-Tokens-Remaining');
      if (!useUnifiedEconomy && remHeader !== null && remHeader !== '' && onSyncShellTokens) {
        const parsedRem = Number(remHeader);
        if (Number.isFinite(parsedRem)) onSyncShellTokens(parsedRem);
      }

      let fullMetrics = null;
      const metricsB64 = res.headers.get('X-KKIRI-Master-Metrics');
      if (metricsB64) {
        try {
          const bin = atob(metricsB64);
          const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
          fullMetrics = JSON.parse(new TextDecoder('utf-8').decode(bytes));
        } catch {
          fullMetrics = null;
        }
      }

      const blob = await res.blob();
      if (ctrl.signal.aborted || !mountedRef.current) {
        await refundOnce({ swallow: true });
        return;
      }
      const ext = effectiveFormat === 'wav' ? 'wav' : 'mp3';
      const baseName = (file.name || 'kkiri_track').replace(/\.[^/.]+$/, '');
      const downloadName = `${baseName}_KKIRI_MASTER_${style}.${ext}`;
      const masterFile = new File([blob], downloadName, {
        type: blob.type || (ext === 'wav' ? 'audio/wav' : 'audio/mpeg'),
      });
      const url = URL.createObjectURL(blob);
      if (ctrl.signal.aborted || !mountedRef.current) {
        URL.revokeObjectURL(url);
        await refundOnce({ swallow: true });
        return;
      }

      if (lastDownloadUrlRef.current && lastDownloadUrlRef.current !== url) {
        if (retireBlobUrlRef.current) retireBlobUrlRef.current(lastDownloadUrlRef.current);
        else URL.revokeObjectURL(lastDownloadUrlRef.current);
      }
      lastDownloadUrlRef.current = url;
      setLastDownload({ url, name: downloadName, metrics: fullMetrics, file: masterFile });

      // Trigger immediate download
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      trackEvent('mastering_download', {
        format: effectiveFormat,
        style,
        intensity,
        is_free_pass: activeMasterCost === 0,
      });
      trackFunnel('master', 'success');
    } catch (err) {
      if (err?.name === 'AbortError' || ctrl.signal.aborted) {
        await refundOnce({ swallow: true });
        return;
      }
      trackFunnel('master', 'fail');
      await refundOnce({ swallow: false });
      if (mountedRef.current) {
        setFullError(err?.message || (isEn ? 'Full-track mastering failed.' : '풀버전 마스터링 중 오류가 발생했습니다.'));
      }
    } finally {
      if (fullAbortRef.current === ctrl) {
        fullAbortRef.current = null;
      }
      if (mountedRef.current) setFullLoading(false);
    }
  };

  const b = previewData?.metrics?.before;
  const a = previewData?.metrics?.after;
  const vocDelta =
    b && a && Number.isFinite(b.vocal_vs_mud_db) && Number.isFinite(a.vocal_vs_mud_db)
      ? Number((a.vocal_vs_mud_db - b.vocal_vs_mud_db).toFixed(2))
      : null;

  const activeStyleObj = STYLE_OPTIONS.find((s) => s.id === style) || STYLE_OPTIONS[0];
  const activeIntenObj = INTENSITY_OPTIONS.find((i) => i.id === intensity) || INTENSITY_OPTIONS[1];
  const activeGenreObj = GENRE_OPTIONS.find((g) => g.id === genre) || GENRE_OPTIONS[0];
  const recommendedStyleId = activeGenreObj.recStyle || 'balanced';

  const masteringChainStages = isEn
    ? [
        { num: '01', name: 'M/S High-Pass', desc: 'Mid 28Hz · Side 115Hz' },
        { num: '02', name: 'Adaptive Tone EQ', desc: 'Mud cleanup · Vocal pocket' },
        { num: '03', name: '3-Band Glue Comp', desc: '140Hz · 2.8kHz 3-band glue' },
        { num: '04', name: 'M/S Stereo Polish', desc: '650Hz+ width · phase guard' },
        { num: '05', name: '4x Soft Clipper', desc: 'Transparent loudness gain' },
        { num: '06', name: 'True-Peak Limiter', desc: '-1.0 dBTP clip ceiling' },
      ]
    : [
        { num: '01', name: 'M/S 하이패스', desc: 'Mid 28Hz · Side 115Hz' },
        { num: '02', name: '적응형 톤 EQ', desc: '먹먹함 제거 · 보컬 포켓' },
        { num: '03', name: '3밴드 글루 컴프', desc: '140Hz · 2.8kHz 3밴드 밀도' },
        { num: '04', name: 'M/S 스테레오', desc: '650Hz+ 공간감 · 위상 보호' },
        { num: '05', name: '4x 소프트 클리퍼', desc: '자연스러운 음압 확보' },
        { num: '06', name: 'True-Peak 리미터', desc: '-1.0 dBTP 클리핑 차단' },
      ];

  return (
    <div className="app-stage-container" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
      {!file && !hubEmbedded && (
        <div className="lounge-header" style={{ marginBottom: 0 }}>
          <h2 className="lounge-title">
            {isEn ? 'Upload a track to master' : '마스터링할 음원을 올려주세요'}
          </h2>
          <p className="lounge-subtitle">
            {isEn
              ? 'Final step for release loudness and tone polish.'
              : '발매 직전 최종 음압과 질감을 마감하는 마지막 단계입니다.'}
          </p>
        </div>
      )}

      {/* 업로드 / 파일 교체 바 */}
      <input
        ref={fileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac"
        style={{ display: 'none' }}
        onChange={handleFileChange}
      />

      {!file && hubEmbedded ? (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
          {/* Left 7 Cols: Upload + Pre-Upload Preset Rack */}
          <section className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-6 lg:col-span-7">
            <div className="border-b border-white/[0.07] pb-4">
              <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-white sm:text-[18px]">
                {isEn ? 'Upload a track to master' : '마스터링할 음원을 올려주세요'}
              </h2>
              <p className="mt-1 text-[12.5px] leading-snug text-zinc-400">
                {isEn
                  ? 'Finalize release loudness and tone in 24-bit · 48kHz.'
                  : '24-bit · 48kHz 규격으로 최종 음압과 질감을 마감합니다.'}
              </p>
            </div>

            {latestAnalyzedTrack?.file instanceof File && (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.1] bg-[#15151c] px-4 py-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="shrink-0 rounded-md border border-zinc-500/35 bg-zinc-500/15 px-2 py-0.5 text-[10.5px] font-bold text-zinc-200">
                      {isEn ? 'Single Scan Original · Unpolished' : '1곡 분석 원본 · 보정 전'}
                    </span>
                    <span className="truncate text-[12.5px] font-bold text-zinc-100">
                      {latestAnalyzedTrack.fileName || latestAnalyzedTrack.file.name}
                    </span>
                  </div>
                  <p className="text-[11px] text-zinc-400">
                    {isEn
                      ? 'To master a 1-track polished file, send it from [Mix & Polish].'
                      : '1트랙 보정본은 [믹스 · 보정]에서 넘겨주세요. 아래 버튼은 보정 전 원본을 바로 불러옵니다.'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleLoadLatestAnalyzed}
                  className="shrink-0 cursor-pointer rounded-lg border border-[#1ed760]/45 bg-[#1ed760]/12 px-3 py-1.5 text-[11.5px] font-bold text-[#4ade80] transition hover:bg-[#1ed760]/20"
                >
                  {isEn ? 'Load Latest Original →' : '방금 분석한 원본 불러오기 →'}
                </button>
              </div>
            )}

            {/* Dot-Grid Dropzone */}
            <div
              className={`relative mt-4 flex flex-1 flex-col justify-center cursor-pointer overflow-hidden rounded-xl border border-dashed transition ${
                dragActive
                  ? 'border-[#1ed760] bg-[#0f1612]'
                  : 'border-[#1ed760]/35 bg-[#0d0d11] hover:border-[#1ed760]/75 hover:bg-[#0f1310]'
              }`}
              onClick={() => fileInputRef.current?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
            >
              <div
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:20px_20px]"
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_at_top,rgba(30,215,96,0.14),transparent_70%)]"
                aria-hidden="true"
              />
              <div className="relative z-10 flex min-h-[184px] flex-col items-center justify-center px-4 py-7 text-center sm:min-h-[206px]">
                <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl border border-[#1ed760]/35 bg-[#0d2918] shadow-[0_0_24px_rgba(30,215,96,0.18)]">
                  <svg
                    width="24"
                    height="24"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#1ed760"
                    strokeWidth="2.1"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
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
                <div className="text-[15px] font-extrabold tracking-[-0.01em] text-white sm:text-[16px]">
                  <span className="sm:hidden">
                    {isEn ? 'Tap to select a track to master' : '탭하여 마스터링할 음원 선택'}
                  </span>
                  <span className="hidden sm:inline">
                    {isEn
                      ? 'Select a track to master or drag & drop'
                      : '마스터링할 음원 선택 또는 끌어다 놓기'}
                  </span>
                </div>
                <p className="mt-2 text-[12px] text-zinc-400">
                  {isEn
                    ? 'MP3 · WAV · M4A · FLAC · Max 80MB'
                    : 'MP3 · WAV · M4A · FLAC · 최대 80MB'}
                </p>
              </div>
            </div>

            {/* Interactive Pre-Upload Preset Rack */}
            <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#0e0e13] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11.5px] font-bold text-zinc-300">
                  {isEn ? 'Target Genre' : '타겟 장르'}
                </span>
                <div className="flex flex-wrap gap-1.5" role="group" aria-label={isEn ? 'Genre preset' : '장르 선택'}>
                  {GENRE_OPTIONS.map((gOpt) => {
                    const active = genre === gOpt.id;
                    return (
                      <button
                        key={gOpt.id}
                        type="button"
                        onClick={() => handleSelectGenre(gOpt.id)}
                        className={`cursor-pointer rounded-full border px-2.5 py-1 text-[11px] font-semibold transition ${
                          active
                            ? 'border-[#1ed760]/55 bg-[#0d2918] text-[#4ade80]'
                            : 'border-white/[0.08] bg-[#15151c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                        }`}
                      >
                        {isEn ? gOpt.en : gOpt.ko}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-1 gap-3 border-t border-white/[0.06] pt-3.5 sm:grid-cols-2">
                {/* Sound Tone */}
                <div>
                  <div className="mb-2 text-[11.5px] font-bold text-zinc-300">
                    {isEn ? 'Sound Tone' : '사운드 톤'}
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {STYLE_OPTIONS.map((opt) => {
                      const active = style === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectStyle(opt.id)}
                          className={`cursor-pointer rounded-lg border px-2 py-2 text-center transition ${
                            active
                              ? 'border-[#1ed760]/60 bg-[#0d2918] text-white'
                              : 'border-white/[0.08] bg-[#15151c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          <div className="flex items-center justify-center gap-1 text-[12px] font-bold">
                            <span>{isEn ? opt.en : opt.ko}</span>
                          </div>
                          {opt.id === recommendedStyleId && (
                            <div className="mt-0.5 text-[9.5px] font-bold text-[#4ade80]">
                              {isEn ? 'REC' : '추천'}
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>
                  <p className="mt-1.5 text-[11px] leading-snug text-zinc-400">
                    {isEn ? activeStyleObj.descEn : activeStyleObj.descKo}
                  </p>
                </div>

                {/* Loudness Intensity */}
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-zinc-300">
                      {isEn ? 'Target Loudness' : '타겟 음압'}
                    </span>
                    <span className="font-mono-code text-[10.5px] font-semibold text-zinc-400">
                      {isEn ? '-1.0 dBTP fixed' : '-1.0 dBTP 고정'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {INTENSITY_OPTIONS.map((opt) => {
                      const active = intensity === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectIntensity(opt.id)}
                          className={`cursor-pointer rounded-lg border px-1.5 py-2 text-center transition ${
                            active
                              ? 'border-[#1ed760]/60 bg-[#0d2918] text-white'
                              : 'border-white/[0.08] bg-[#15151c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          <div className="text-[12px] font-bold">{isEn ? opt.en : opt.ko}</div>
                          <div className="font-mono-code mt-0.5 text-[10px] opacity-80">
                            {opt.lufs}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Bottom Action Bar */}
            <div className="mt-auto flex flex-col gap-3 border-t border-white/[0.07] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="order-1 inline-flex w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#1ed760] px-5 py-3 text-[13.5px] font-extrabold text-[#04150a] shadow-[0_0_24px_rgba(30,215,96,0.25)] transition hover:bg-[#34e272] sm:order-2 sm:w-auto sm:py-2.5"
              >
                <span>{isEn ? 'Select Track to Master →' : '음원 선택 후 마스터링 →'}</span>
              </button>
              <div className="order-2 min-w-0 text-center text-[11.5px] text-zinc-400 sm:order-1 sm:text-left">
                <span className="font-semibold text-[#4ade80]">Zero-Retention</span>
                {' · '}
                {isEn ? 'Auto-deleted after processing' : '작업 직후 음원 즉시 파기'}
              </div>
            </div>
          </section>

          {/* Right 5 Cols (Desktop Only): Real 6-Stage DSP Chain & Output Spec */}
          <aside className="hidden flex-col gap-4 lg:col-span-5 lg:flex">
            <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-extrabold text-white">
                  {isEn ? '6-Stage 48kHz Signal Chain' : '6단계 48kHz 마스터링 시그널 체인'}
                </span>
                <span className="font-mono-code text-[11.5px] font-bold text-[#4ade80]">
                  {activeIntenObj.lufs}
                </span>
              </div>

              <div className="mt-3 divide-y divide-white/[0.05] rounded-xl border border-white/[0.07] bg-[#0d0d11]">
                {masteringChainStages.map((stage) => (
                  <div
                    key={stage.num}
                    className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[12px]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="font-mono-code text-[10.5px] font-bold text-[#1ed760]">
                        {stage.num}
                      </span>
                      <span className="truncate font-semibold text-zinc-100">
                        {stage.name}
                      </span>
                    </div>
                    <span className="font-mono-code shrink-0 text-[10.5px] text-zinc-400">
                      {stage.desc}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
              <div className="mb-3 text-[13px] font-extrabold text-white">
                {isEn ? 'Mastering Export Specs' : '마스터링 출력 규격'}
              </div>
              <div className="space-y-2.5 text-[12px]">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                  <span className="text-zinc-400">{isEn ? 'Output Format' : '출력 포맷'}</span>
                  <span className="font-mono-code font-bold text-white">
                    24-bit · 48kHz WAV
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                  <span className="text-zinc-400">{isEn ? 'Preview Listening' : '사전 청음'}</span>
                  <span className="font-bold text-[#4ade80]">
                    {isEn ? '30s A/B Unlimited Free' : '30초 실시간 A/B 무제한 무료'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                  <span className="text-zinc-400">{isEn ? 'Full-Track Export' : '풀버전 저장'}</span>
                  <span className="font-bold text-zinc-100">
                    {isEn
                      ? `${masterFreeRemaining}/${masterFreeTotal} Free Today · 2 Shells extra`
                      : `오늘 ${masterFreeRemaining}/${masterFreeTotal}회 무료 · 이후 2조개`}
                  </span>
                </div>
              </div>
            </div>
          </aside>
        </div>
      ) : !file ? (
        <>
          {latestAnalyzedTrack?.file instanceof File && (
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.1] bg-[#131319] px-4 py-3">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="shrink-0 rounded-md border border-zinc-500/35 bg-zinc-500/15 px-2 py-0.5 text-[10.5px] font-bold text-zinc-200">
                    {isEn ? 'Single Scan Original · Unpolished' : '1곡 분석 원본 · 보정 전'}
                  </span>
                  <span className="truncate text-[13px] font-bold text-zinc-100">
                    {latestAnalyzedTrack.fileName || latestAnalyzedTrack.file.name}
                  </span>
                </div>
                <p className="text-[11.5px] text-zinc-400">
                  {isEn
                    ? 'To master a 1-track polished file, send it from [AI Mix+Polish].'
                    : '1트랙 보정본은 [AI 믹스+보정]에서 넘겨주세요. 아래 버튼은 보정 전 원본을 바로 불러옵니다.'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleLoadLatestAnalyzed}
                className="shrink-0 rounded-xl border border-[#1ed760]/45 bg-[#1ed760]/12 px-3.5 py-2 text-[12px] font-bold text-[#4ade80] transition hover:bg-[#1ed760]/20"
              >
                {isEn ? 'Load Latest Original →' : '방금 분석한 원본 불러오기 →'}
              </button>
            </div>
          )}
          <div
            className={`lounge-dropzone master-lounge-dropzone ${dragActive ? 'drag-active' : ''}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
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
              <span className="sm:hidden">
                {isEn ? 'Tap to select a track to master' : '마스터링할 음원 파일 선택'}
              </span>
              <span className="hidden sm:inline">
                {isEn ? 'Select a track to master or drag & drop' : '마스터링할 음원 선택 또는 끌어다 놓기'}
              </span>
            </div>
            <div className="dropzone-sub-text">
              {isEn
                ? 'Free 30s A/B · Full WAV 1 Free/Day (2 Shells extra) · .mp3/.wav/.m4a (max 80MB)'
                : '30초 미리듣기 무료 · 전체 WAV 저장 일 1회 무료(추가 조개 2개) · .mp3/.wav/.m4a (최대 80MB)'}
            </div>
          </div>
        </>
      ) : (
        <div
          className={
            hubEmbedded
              ? 'flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#121216] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-6'
              : 'flex flex-col gap-3'
          }
        >
          <div className="lounge-header" style={{ marginBottom: 0 }}>
            <h2 className="lounge-title">
              {isEn ? 'AI Mastering Console' : 'AI 마스터링 콘솔'}
            </h2>
          </div>

          {/* Top File Bar + Genre Strip */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#131319] px-4 py-2.5">
              <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                <span className="truncate py-0.5 text-[14px] font-bold leading-[1.45] text-zinc-100" title={file.name}>
                  {file.name}
                </span>
                {incomingMixHandoff?.already_mixed ? (
                  <span className="shrink-0 rounded-md border border-[#1ed760]/35 bg-[#0d2918] px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                    AI 믹스+보정 보호 모드 활성
                  </span>
                ) : (
                  latestAnalyzedTrack?.file === file && (
                    <span className="shrink-0 rounded-md border border-zinc-500/35 bg-zinc-500/15 px-2 py-0.5 text-[10.5px] font-semibold text-zinc-300">
                      {isEn ? 'Unpolished Original' : '보정 전 원본'}
                    </span>
                  )
                )}
              </div>
              <button
                type="button"
                className="shrink-0 rounded-lg border border-white/12 bg-white/[0.04] px-3 py-1.5 text-[12px] font-semibold text-zinc-300 transition hover:border-white/25 hover:text-white disabled:opacity-50"
                onClick={() => fileInputRef.current?.click()}
                disabled={previewLoading || fullLoading}
              >
                {isEn ? 'Change Track' : '다른 곡 선택'}
              </button>
            </div>

            <div className="master-genre-bar">
              <span className="master-genre-label">{isEn ? 'Genre' : '장르'}</span>
              <div className="master-genre-pills" role="group" aria-label={isEn ? 'Genre preset' : '장르 선택'}>
                {GENRE_OPTIONS.map((gOpt) => {
                  const active = genre === gOpt.id;
                  return (
                    <button
                      key={gOpt.id}
                      type="button"
                      className={`master-genre-pill ${active ? 'active' : ''}`}
                      onClick={() => handleSelectGenre(gOpt.id)}
                      disabled={previewLoading || fullLoading}
                    >
                      {isEn ? gOpt.en : gOpt.ko}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 2-Column Studio Console: Controls (Left) | Player & Export (Right) */}
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
            {/* Left Console: Sound Tone + Loudness Intensity */}
            <div className="space-y-3 lg:col-span-4">
              <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-4">
                <div className="mb-2.5 flex items-center justify-between">
                  <span className="text-[12.5px] font-bold text-zinc-200">
                    {isEn ? 'Sound Tone' : '사운드 톤'}
                  </span>
                </div>
                <div className="space-y-2">
                  {STYLE_OPTIONS.map((opt) => {
                    const active = style === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handleSelectStyle(opt.id)}
                        disabled={previewLoading || fullLoading}
                        className={`w-full rounded-xl border px-3.5 py-2.5 text-left transition ${
                          active
                            ? 'border-[#1ed760]/60 bg-[#1ed760]/12 text-zinc-100 shadow-[0_0_18px_rgba(30,215,96,0.08)]'
                            : 'border-white/[0.07] bg-[#0e0e13] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[13px] font-bold">
                          <span className="flex items-center gap-2">
                            <span>{isEn ? opt.en : opt.ko}</span>
                            {opt.id === recommendedStyleId && (
                              <span className="rounded bg-[#1ed760]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#4ade80]">
                                {isEn ? 'REC' : '추천'}
                              </span>
                            )}
                          </span>
                          {active && (
                            <span className="h-2 w-2 rounded-full bg-[#1ed760]" aria-hidden="true" />
                          )}
                        </div>
                        <div className="mt-0.5 text-[11.5px] leading-snug opacity-80">
                          {isEn ? opt.descEn : opt.descKo}
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div className="mt-4 border-t border-white/[0.07] pt-3.5">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="text-[12.5px] font-bold text-zinc-200">
                      {isEn ? 'Loudness' : '음압 강도'}
                    </span>
                    <span className="text-[11px] text-zinc-400">
                      {isEn ? '-1.0 dBTP safe' : '-1.0 dBTP 안전'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    {INTENSITY_OPTIONS.map((opt) => {
                      const active = intensity === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => handleSelectIntensity(opt.id)}
                          disabled={previewLoading || fullLoading}
                          className={`rounded-xl border px-2.5 py-2.5 text-center transition ${
                            active
                              ? 'border-[#1ed760]/60 bg-[#1ed760]/12 text-zinc-100'
                              : 'border-white/[0.07] bg-[#0e0e13] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                          }`}
                        >
                          <div className="text-[12.5px] font-bold">{isEn ? opt.en : opt.ko}</div>
                          <div className="font-mono-code mt-0.5 text-[11px] opacity-80">{opt.lufs}</div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Right Console: Preview CTA / Loading / Error / StudioAbPlayer & Export */}
            <div className="space-y-3 lg:col-span-8">
              {!previewData && !previewLoading && (
                <div className="rounded-2xl border border-white/[0.08] bg-[#131319] p-6 text-center">
                  <div className="text-[14px] font-bold text-zinc-100">
                    {isEn ? 'Ready for 30s Highlight Mastering' : '30초 하이라이트 마스터링 준비 완료'}
                  </div>
                  <div className="mt-1 text-[12px] text-zinc-400">
                    {isEn
                      ? `${activeStyleObj.en} tone · ${activeIntenObj.en} (${activeIntenObj.lufs})`
                      : `${activeStyleObj.ko} 톤 · ${activeIntenObj.ko} (${activeIntenObj.lufs}) 설정으로 즉시 들어봅니다`}
                  </div>
                  <div className="mt-4">
                    <button
                      type="button"
                      className="analyze-btn"
                      style={{ marginBottom: 0 }}
                      onClick={handleStartPreview}
                    >
                      {isEn ? 'Start Free 30s Mastering' : '30초 무료 마스터링 시작'}
                    </button>
                  </div>
                  <div className="mt-2.5 text-[11.5px] text-zinc-500">
                    {isEn
                      ? 'Free unlimited 30s A/B previews · Export full track only when ready'
                      : '30초 A/B 미리듣기는 무료 · 마음에 들 때만 풀버전 저장'}
                  </div>
                </div>
              )}

              {/* 로딩 / 에러 */}
              {previewLoading && (() => {
                const steps = isEn ? PREVIEW_LOADING_STEPS_EN : PREVIEW_LOADING_STEPS_KO;
                const previewPct = Math.min(93, Math.round(25 + 68 * (1 - Math.exp(-previewElapsedSec / 4))));
                return (
                  <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#0e0e13] p-5">
                    <div className="flex items-center gap-3">
                      <div className="kkiri-loading-stage sm" style={{ flexShrink: 0 }}>
                        <img src="/kkiri-loading.webp" alt="KKIRI" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[13.5px] font-extrabold text-[#4ade80]">
                            {isEn
                              ? `KKIRI is dialing your 30s preview (${activeStyleObj.en} · ${activeIntenObj.en})`
                              : `KKIRI가 하이라이트 사운드를 다듬고 있어요! (${activeStyleObj.ko} · ${activeIntenObj.ko})`}
                          </div>
                          <span className="font-mono-code shrink-0 text-[11px] font-bold text-zinc-400">
                            {previewPct}% · {fmtTime(previewElapsedSec)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[12px] font-semibold text-zinc-200">
                          <span className="deep-coach-live-spinner" aria-hidden="true" />
                          <span>{steps[previewLoadStep]}</span>
                        </div>
                      </div>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                      <div
                        className="h-full rounded-full bg-[#1ed760] transition-[width] duration-500 ease-out"
                        style={{ width: `${previewPct}%` }}
                      />
                    </div>
                    {previewElapsedSec >= 5 && (
                      <div className="rounded-xl border border-white/[0.07] bg-[#14141a] px-3.5 py-2.5 text-[11.5px] leading-relaxed text-zinc-400">
                        {isEn
                          ? 'Precision mastering analysis in progress — first run may take a few extra seconds.'
                          : '정밀 마스터링 연산 중이에요 · 첫 실행 시 몇 초 더 걸릴 수 있으니 잠시만 기다려 주세요!'}
                      </div>
                    )}
                  </div>
                );
              })()}

              {previewError && (
                isKkiriBusyError(previewError) ? (
                  <KkiriBusyBanner context="mastering" />
                ) : (
                  <div className="deep-coach-error-box">{previewError}</div>
                )
              )}

              {/* 실시간 A/B 비교 플레이어 + 실측 개선 리포트 */}
              {previewData && !previewLoading && (() => {
                const playerBadges = [
                  {
                    label: `${isEn ? activeStyleObj.en : activeStyleObj.ko} · ${isEn ? activeIntenObj.en : activeIntenObj.ko}`,
                    tone: 'emerald',
                  },
                ];
                if (incomingMixHandoff?.already_mixed) {
                  playerBadges.push({ label: 'AI 믹스 보호 모드', tone: 'emerald' });
                }

                return (
                  <div className="space-y-3">
                    <StudioAbPlayer
                      title={isEn ? 'Real-Time A/B Audition' : '실시간 A/B 청음 비교'}
                      subtitle={
                        isEn
                          ? `Section ${fmtTime(previewData.highlight_offset)} ~ ${fmtTime(previewData.highlight_offset + previewData.clip_duration)}`
                          : `구간 ${fmtTime(previewData.highlight_offset)} ~ ${fmtTime(previewData.highlight_offset + previewData.clip_duration)}`
                      }
                      badges={playerBadges}
                      abMode={abMode}
                      beforeLabel={isEn ? 'Before (Original)' : 'Before (원본)'}
                      afterLabel={isEn ? 'After (Mastered)' : 'After (마스터링)'}
                      isPlaying={effectiveIsPlaying}
                      currentTime={effectivePlayTime}
                      duration={effectivePlayDur}
                      showScrubber={!hubEmbedded}
                      onTogglePlay={togglePlay}
                      onSwitchAb={switchAbMode}
                      onSeek={handleSeek}
                    />

                    {!hubEmbedded && (
                      <>
                        <audio
                          ref={(el) => { audioRefs.current.before = el; }}
                          src={previewData.before_audio_url}
                          preload="auto"
                          onEnded={() => setIsPlaying(false)}
                        />
                        <audio
                          ref={(el) => { audioRefs.current.after = el; }}
                          src={previewData.after_audio_url}
                          preload="auto"
                          onEnded={() => setIsPlaying(false)}
                        />
                      </>
                    )}

                    {/* Before -> After 실측 수치 비교 */}
                    {b && a && (
                      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="rounded-xl border border-white/[0.07] bg-[#0e0e13] p-3">
                          <span className="block text-[11px] text-zinc-400">
                            {isEn ? '30s Highlight Loudness (LUFS)' : '하이라이트 30초 음압'}
                          </span>
                          <strong className="font-mono-code mt-1 block text-[13px] font-bold text-zinc-200">
                            {b.lufs} → <em className="not-italic text-[#4ade80]">{a.lufs} LUFS</em>
                          </strong>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-[#0e0e13] p-3">
                          <span className="block text-[11px] text-zinc-400">
                            {isEn ? 'True Peak (4x ISP)' : '트루 피크 (클리핑)'}
                          </span>
                          <strong className="font-mono-code mt-1 block text-[13px] font-bold text-zinc-200">
                            <em className={`not-italic ${b.true_peak_dbtp > -0.2 ? 'text-rose-400' : 'text-zinc-400'}`}>
                              {b.true_peak_dbtp > 0 ? `+${b.true_peak_dbtp}` : b.true_peak_dbtp}
                            </em>
                            {' → '}
                            <em className="not-italic text-[#4ade80]">{a.true_peak_dbtp} dBTP</em>
                          </strong>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-[#0e0e13] p-3">
                          <span className="block text-[11px] text-zinc-400">
                            {isEn ? 'Vocal / Mud Clarity' : '보컬·머드 선명도'}
                          </span>
                          <strong className="font-mono-code mt-1 block text-[13px] font-bold text-zinc-200">
                            {b.vocal_vs_mud_db} → <em className="not-italic text-[#4ade80]">{a.vocal_vs_mud_db} dB</em>
                            {vocDelta !== null && vocDelta > 0 && ` (+${vocDelta})`}
                          </strong>
                        </div>
                        <div className="rounded-xl border border-white/[0.07] bg-[#0e0e13] p-3">
                          <span className="block text-[11px] text-zinc-400">
                            {isEn ? 'Sub-120Hz Mono Clean' : '120Hz 저역 모노화'}
                          </span>
                          <strong className="font-mono-code mt-1 block text-[13px] font-bold text-zinc-200">
                            {b.sub_120hz_side_pct}% → <em className="not-italic text-zinc-100">{a.sub_120hz_side_pct}%</em>
                          </strong>
                        </div>
                      </div>
                    )}

                    {/* 풀버전 마스터링 Export Dock */}
                    <div className="master-download-box">
                      <div className="master-download-head">
                        <div>
                          <div className="master-download-title">
                            {isEn ? 'Full-Track Mastering with This Sound' : '이 사운드 그대로 풀버전 마스터링'}
                          </div>
                          <div className="master-download-sub">
                            {useUnifiedEconomy
                              ? isEn
                                ? `Free today ${masterFreeRemaining}/${masterFreeTotal} · 2 Shells extra · ~30–60s`
                                : `오늘 무료 ${masterFreeRemaining}/${masterFreeTotal}회 · 추가 조개 2개 · 약 30~60초`
                              : isEn
                                ? `Release-safe (-1.0 dBTP) finishing · Deducted only after export succeeds (MP3 🐚 ${MASTER_MP3_SHELL_COST} / WAV 🐚 ${MASTER_WAV_SHELL_COST})`
                                : `유통사 기준(-1.0 dBTP)으로 안전하게 마무리합니다 · 완성 후 MP3 ${MASTER_MP3_SHELL_COST}개 / WAV ${MASTER_WAV_SHELL_COST}개 차감`}
                          </div>
                          {effectiveFormat === 'wav' && /\.(mp3|m4a|aac|ogg)$/i.test(file?.name || '') && (
                            <div style={{ marginTop: '5px', fontSize: '11px', color: '#a1a1aa', lineHeight: 1.45 }}>
                              {isEn
                                ? 'Note: Lossy uploads are exported as 24-bit WAV to avoid double compression and meet distributor specs. For peak fidelity, upload a DAW-bounced WAV.'
                                : '참고: MP3 원본도 이중 압축 손실 방지 및 유통사 제출 규격을 위해 24-bit WAV로 저장됩니다. (최고 음질을 원하시면 DAW 무손실 WAV 원본 업로드를 권장드려요)'}
                            </div>
                          )}
                        </div>
                        {useUnifiedEconomy ? (
                          <div
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              padding: '6px 12px',
                              borderRadius: '10px',
                              background: 'rgba(30, 215, 96, 0.14)',
                              border: '1px solid rgba(30, 215, 96, 0.35)',
                              color: '#4ade80',
                              fontSize: '12px',
                              fontWeight: 800,
                              whiteSpace: 'nowrap',
                            }}
                          >
                            WAV 24-bit 무손실
                          </div>
                        ) : (
                          <div className="master-format-toggle">
                            <button
                              type="button"
                              className={outputFormat === 'mp3' ? 'active' : ''}
                              onClick={() => setOutputFormat('mp3')}
                              disabled={fullLoading}
                            >
                              {`MP3 320k · 🐚 ${MASTER_MP3_SHELL_COST}`}
                            </button>
                            <button
                              type="button"
                              className={outputFormat === 'wav' ? 'active' : ''}
                              onClick={() => setOutputFormat('wav')}
                              disabled={fullLoading}
                            >
                              {`WAV 24-bit · 🐚 ${MASTER_WAV_SHELL_COST}`}
                            </button>
                          </div>
                        )}
                      </div>

                      {fullError && (
                        isKkiriBusyError(fullError) ? (
                          <div style={{ marginTop: '8px' }}>
                            <KkiriBusyBanner context="mastering" />
                          </div>
                        ) : (
                          <div className="deep-coach-error-box" style={{ marginTop: '8px' }}>{fullError}</div>
                        )
                      )}

                      {fullLoading ? (() => {
                        const fullSteps = isEn ? FULL_MASTER_STEPS_EN : FULL_MASTER_STEPS_KO;
                        const loopMsgs = isEn ? FULL_MASTER_LOOP_EN : FULL_MASTER_LOOP_KO;
                        const loopIdx = Math.floor(fullElapsedSec / 3) % loopMsgs.length;
                        const fullPct = Math.min(94, Math.round(14 + 80 * (1 - Math.exp(-fullElapsedSec / 22))));
                        const activeBannerText = fullLoadStep >= fullSteps.length - 1 ? loopMsgs[loopIdx] : fullSteps[fullLoadStep];
                        return (
                          <div className="space-y-3 rounded-xl border border-white/[0.08] bg-[#0d0d11] p-4">
                            <div className="flex items-center gap-3">
                              <div className="kkiri-loading-stage sm" style={{ flexShrink: 0 }}>
                                <img src="/kkiri-loading.webp" alt="KKIRI" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[13.5px] font-extrabold text-[#4ade80]">
                                    {isEn ? 'KKIRI is precision-mastering your full track!' : 'KKIRI가 전곡을 정밀하게 마스터링하고 있어요!'}
                                  </span>
                                  <span className="font-mono-code shrink-0 text-[11.5px] font-bold text-zinc-300">
                                    {fullPct}% · {fmtTime(fullElapsedSec)}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center gap-2 text-[12px] font-semibold text-zinc-200">
                                  <span className="deep-coach-live-spinner" aria-hidden="true" />
                                  <span>{activeBannerText}</span>
                                </div>
                              </div>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
                              <div
                                className="h-full rounded-full bg-[#1ed760] transition-[width] duration-700 ease-out"
                                style={{ width: `${fullPct}%` }}
                              />
                            </div>
                            <div className="space-y-1.5 text-left">
                              {fullSteps.map((msg, idx) => {
                                const isActive = fullLoadStep === idx;
                                const isDone = fullLoadStep > idx;
                                const stepText = isActive && idx === fullSteps.length - 1 ? loopMsgs[loopIdx] : msg;
                                return (
                                  <div
                                    key={idx}
                                    className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-[11.5px] font-semibold ${
                                      isActive
                                        ? 'border-[#1ed760]/40 bg-[#0d2918] text-[#4ade80]'
                                        : isDone
                                          ? 'border-white/[0.06] bg-[#14141a] text-zinc-300'
                                          : 'border-transparent bg-[#14141a]/60 text-zinc-500'
                                    }`}
                                  >
                                    {isDone ? (
                                      <span aria-hidden="true">✓</span>
                                    ) : isActive ? (
                                      <span className="deep-coach-live-spinner" style={{ width: '11px', height: '11px', borderWidth: '1.8px' }} aria-hidden="true" />
                                    ) : (
                                      <span aria-hidden="true">•</span>
                                    )}
                                    <span>{stepText}</span>
                                  </div>
                                );
                              })}
                            </div>
                            <div className="rounded-xl border border-white/[0.08] bg-[#14141a] px-3.5 py-2.5 text-left text-[11.5px] leading-relaxed text-zinc-400">
                              <strong className="mb-0.5 block text-zinc-200">
                                {isEn
                                  ? 'High-precision full-track mastering takes ~20–60s'
                                  : '정밀 마스터링을 위해 약 20~60초 정도 소요돼요'}
                              </strong>
                              {isEn
                                ? `Unlike the 30s preview, KKIRI processes every sample across the full track with True-Peak safe limiting and ${effectiveFormat === 'wav' ? 'lossless 24-bit WAV' : '320kbps MP3'} encoding. It hasn't frozen—please keep this screen open!`
                                : `30초 미리듣기와 달리 곡 전체를 정밀 연산하고 ${effectiveFormat === 'wav' ? '무손실 24-bit WAV' : '320kbps MP3'}로 인코딩하느라 시간이 걸립니다. 멈춘 것이 아니니 창을 닫지 말고 잠시만 기다려 주세요!`}
                            </div>
                          </div>
                        );
                      })() : (
                        <button
                          type="button"
                          className="master-full-cta-btn"
                          onClick={handleRequestFullMaster}
                        >
                          {!user ? (
                            <>
                              <span>{isEn ? 'Sign In & Export Full WAV Master' : '로그인하고 풀버전 마스터링 · WAV 추출'}</span>
                              <span className="btn-shell-badge">{useUnifiedEconomy ? (isEn ? '1 Free Daily' : '일 1회 무료') : `🐚 ${activeMasterCost}`}</span>
                            </>
                          ) : (
                            <>
                              <span>
                                {isEn
                                  ? `Full-Track Master · Export ${effectiveFormat.toUpperCase()}`
                                  : `풀버전 마스터링 · ${effectiveFormat.toUpperCase()} 추출`}
                              </span>
                              <span className="btn-shell-badge">
                                {useUnifiedEconomy
                                  ? activeMasterCost === 0
                                    ? isEn
                                      ? `Free Today (${masterFreeRemaining}/${masterFreeTotal})`
                                      : `오늘 무료 (${masterFreeRemaining}/${masterFreeTotal})`
                                    : isEn
                                      ? `${activeMasterCost} Mission Shells`
                                      : `미션 조개 ${activeMasterCost}개`
                                  : `🐚 ${activeMasterCost}`}
                              </span>
                            </>
                          )}
                        </button>
                      )}

                      {lastDownload && !fullLoading && (
                        <div className="master-done-banner">
                          <span>
                            {isEn ? `Master ready: ${lastDownload.name}` : `마스터링 완료 · ${lastDownload.name}`}
                          </span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              onClick={() =>
                                playTrack({
                                  id: `mastering:${lastDownload.name}`,
                                  title: lastDownload.name,
                                  artist: 'KKIRI AI 마스터링',
                                  src: lastDownload.url,
                                  source: 'mastering',
                                })
                              }
                              className="master-redownload-link"
                              style={{ cursor: 'pointer' }}
                            >
                              ▶ 플레이어로 듣기
                            </button>
                            <a href={lastDownload.url} download={lastDownload.name} className="master-redownload-link">
                              {isEn ? 'Save Again' : '다시 저장'}
                            </a>
                          </div>
                        </div>
                      )}

                      {onOpenCoverWithTrack && !fullLoading && (
                        <div className="master-cover-bridge">
                          <span>
                            {isEn
                              ? 'Design a chart-ready album cover for this track?'
                              : '이 곡 사운드에 어울리는 앨범 커버까지 완성할까요?'}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              onOpenCoverWithTrack({
                                fileName: sourceFileName || file?.name || previewData?.file_name || '',
                              })
                            }
                          >
                            {isEn ? 'Create Cover →' : '앨범 커버 만들기 →'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      <ShellConfirmModal
        isOpen={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={executeFullMaster}
        cost={activeMasterCost}
        currentBalance={shellTokens}
        lang={lang}
        onOpenShop={onOpenShop}
        title={isEn ? 'Create Full-Track Master?' : '이 설정으로 풀버전 마스터를 만들까요?'}
        message={
          isEn
            ? useUnifiedEconomy && activeMasterCost === 0
              ? `Style: ${activeStyleObj.en}${genre !== 'auto' ? ` (${activeGenreObj.en})` : ''} · Intensity: ${activeIntenObj.en} (${activeIntenObj.lufs}) · Format: WAV 24-bit\n(Uses 1 of today's free mastering passes.)`
              : `Style: ${activeStyleObj.en}${genre !== 'auto' ? ` (${activeGenreObj.en})` : ''} · Intensity: ${activeIntenObj.en} (${activeIntenObj.lufs}) · Format: ${effectiveFormat === 'wav' ? 'WAV 24-bit' : 'MP3 320k'}\n(${activeMasterCost} Shells are deducted only after the file finishes cleanly.)`
            : useUnifiedEconomy && activeMasterCost === 0
              ? `설정: ${activeStyleObj.ko}${genre !== 'auto' ? ` (${activeGenreObj.ko})` : ''} · 강도: ${activeIntenObj.ko} (${activeIntenObj.lufs}) · 포맷: ${effectiveFormat === 'wav' ? 'WAV 24-bit' : 'MP3 320k'}\n(오늘 무료 마스터링 패스가 1회 차감됩니다.)`
              : `설정: ${activeStyleObj.ko}${genre !== 'auto' ? ` (${activeGenreObj.ko})` : ''} · 강도: ${activeIntenObj.ko} (${activeIntenObj.lufs}) · 포맷: ${effectiveFormat === 'wav' ? 'WAV 24-bit' : 'MP3 320k'}\n(완성 파일이 정상 생성된 후에만 조개 ${activeMasterCost}개가 차감됩니다.)`
        }
        confirmLabel={
          isEn
            ? useUnifiedEconomy && activeMasterCost === 0
              ? 'Use Free Daily Pass'
              : `Create Master (🐚 ${activeMasterCost})`
            : useUnifiedEconomy && activeMasterCost === 0
              ? '무료 패스로 만들기'
              : `마스터 파일 만들기 (🐚 ${activeMasterCost}개)`
        }
      />
    </div>
  );
}
