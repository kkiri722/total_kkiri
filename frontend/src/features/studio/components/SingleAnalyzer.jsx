import { useState, useRef, useEffect } from 'react';
import { FileAudio, Sparkles } from 'lucide-react';
import { supabase, getFreshAccessToken } from '../supabaseClient';
import ShellConfirmModal from './ShellConfirmModal';
import {
  makePredictCacheKey,
  getCachedPrediction,
  setCachedPrediction,
  rememberSessionAudioFile,
  getSessionAudioFile,
} from '../utils/predictCache';
import {
  HISTORY_STORAGE_KEY,
  MAX_HISTORY_ITEMS,
  formatHistoryDateLabel,
  extractMetrics,
  findBestPreviousMatch,
  buildGrowthComparison,
} from '../utils/historyGrowth';
import {
  localizeFeedbackItemEn,
} from '../utils/localizeCoachingEn';
import {
  buildPlatformLoudnessCards,
  evaluateLufsMeterStatus,
  getGenreTargetLufs,
} from '../utils/audioDnaUtils';
import { validateAudioFileClient } from '../utils/audioValidation';
import { toast } from 'sonner';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { useGlobalPlayer } from '../../../shared/player/GlobalPlayerContext';
import {
  KkiriBusyBanner,
  KKIRI_BUSY_MSG,
  isKkiriBusyError,
} from '../../../shared/components/KkiriBusyBanner';
import {
  API_BASE_URL,
  GENRE_LIST,
  GENRE_LIST_EN,
  getKeyName,
} from '../utils/studioConstants';
import { trackEvent, trackFunnel } from '../../../shared/analytics/ga4';

export { API_BASE_URL, GENRE_LIST, GENRE_LIST_EN, getKeyName };

function getOrCreateKkiriDeviceId() {
  try {
    let devId = localStorage.getItem('kkiri_device_id');
    if (!devId) {
      devId =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem('kkiri_device_id', devId);
    }
    return devId;
  } catch {
    return '';
  }
}

const STEPPER_STEPS = [
  '곡의 45초 하이라이트 · 15초 바이럴 구간 정밀 추출 중',
  '대규모 차트 데이터 기반 흥행 구조 분석 중',
  '청각 딥러닝 AI 보컬 · 사운드 질감 모니터링 중',
  '장르별 상업 사운드 기준선 · 레퍼런스 1:1 대조 중',
];

const STEPPER_STEPS_EN = [
  'Extracting 45s highlight & 15s viral hook...',
  'Analyzing commercial hit formula across large-scale chart data...',
  'Deep audio AI monitoring vocal clarity & mix texture...',
  'Benchmarking against latest global chart trends & reference hits...',
];

function AudioDNAProfileBars({ features, lang = 'ko' }) {
  const isEn = lang === 'en';
  const items = isEn
    ? [
        {
          label: 'Rhythm & Groove',
          val: Math.round((features?.danceability ?? 0.5) * 100),
          desc: 'Beat regularity · bounce',
          tip: 'Beat regularity & rhythmic pocket (70%+ suits dance & short-form)',
        },
        {
          label: 'Track Energy',
          val: Math.round((features?.energy ?? 0.5) * 100),
          desc: 'Sonic density · drive',
          tip: 'Sonic density & dynamic drive (Dance/Rock 75%+, Ballad 45~65%)',
        },
        {
          label: 'Brightness & Mood',
          val: Math.round((features?.valence ?? 0.5) * 100),
          desc: 'Bright ↔ dark/emotive',
          tip: 'Higher = bright/upbeat mood; lower = moody, dark, or atmospheric',
        },
        {
          label: 'Acoustic Texture',
          val: Math.round((features?.acousticness ?? 0.3) * 100),
          desc: 'Acoustic vs. synth',
          tip: 'Natural acoustic harmonics (guitar/piano) vs. synth/electronic balance',
        },
        {
          label: 'Vocal & Rap Density',
          val: Math.min(100, Math.round((features?.speechiness ?? 0.08) * 250)),
          desc: 'Lyric attack · rap',
          tip: 'Lyric articulation density (Pop vocals 10~25%, Hip-Hop/Rap 35%+)',
        },
        {
          label: 'Spatial Ambience',
          val: Math.min(100, Math.round((features?.liveness ?? 0.15) * 180)),
          desc: 'Reverb · room depth',
          tip: 'Ambience & reverb depth (Tight studio mix 15~35%, Live room 45%+)',
        },
      ]
    : [
        {
          label: '리듬 바운스',
          val: Math.round((features?.danceability ?? 0.5) * 100),
          desc: '비트 규칙성 · 바운스',
          tip: '비트의 규칙성과 바운스 강도 (70%↑ 숏폼·댄스 유리)',
        },
        {
          label: '트랙 에너지',
          val: Math.round((features?.energy ?? 0.5) * 100),
          desc: '사운드 밀도 · 역동성',
          tip: '사운드의 꽉 찬 밀도와 역동성 (댄스/록 75%↑, 발라드 45~65%)',
        },
        {
          label: '밝기 · 무드',
          val: Math.round((features?.valence ?? 0.5) * 100),
          desc: '청량 ↔ 다크·감성',
          tip: '높을수록 청량·밝은 무드, 낮을수록 감성·다크·몽환적 무드',
        },
        {
          label: '어쿠스틱 질감',
          val: Math.round((features?.acousticness ?? 0.3) * 100),
          desc: '자연 악기 배음 비중',
          tip: '전자음 대비 통기타·피아노 등 자연 배음의 비중',
        },
        {
          label: '보컬 · 랩 밀도',
          val: Math.min(100, Math.round((features?.speechiness ?? 0.08) * 250)),
          desc: '가사 어택 · 랩 밀도',
          tip: '가사 발음 어택 밀도 (일반 보컬곡 10~25%, 힙합·랩 35%↑)',
        },
        {
          label: '공간 현장감',
          val: Math.min(100, Math.round((features?.liveness ?? 0.15) * 180)),
          desc: '리버브 잔향 깊이',
          tip: '리버브 잔향과 현장감 (스튜디오 정밀 녹음 15~35%, 라이브풍 45%↑)',
        },
      ];

  return (
    <div className="dna-profile-grid">
      {items.map((item, idx) => {
        const isHighlight = item.val >= 60;
        const valColor = isHighlight ? '#1ed760' : '#d4d4d8';
        const barColor = isHighlight ? '#1ed760' : '#52525b';
        return (
          <div key={idx} className="dna-profile-tile" title={item.tip}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', fontSize: '11.5px', marginBottom: '2px', gap: '4px' }}>
              <span style={{ color: '#e4e4e7', fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
              <strong style={{ color: valColor, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>{item.val}%</strong>
            </div>
            <div style={{ fontSize: '10px', color: '#71717a', marginBottom: '6px', lineHeight: 1.3, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.desc}</div>
            <div className="bar-track" style={{ height: '5px', background: 'rgba(255,255,255,0.06)' }}>
              <div className="bar-fill" style={{ width: `${item.val}%`, background: barColor }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function buildDoctorSummaryLines(result, lang = 'ko') {
  const isEn = lang === 'en';
  const rawList = Array.isArray(result?.feedback) ? result.feedback : [];
  const improvements = rawList.filter((item) => item && item.status !== 'good').slice(0, 3);

  return improvements.map((rawItem, idx) => {
    const item = isEn ? localizeFeedbackItemEn(rawItem, result) : rawItem;
    const isCritical = item?.status === 'critical';
    const isWarning = item?.status === 'warning';
    return {
      id: item.module_id || `imp_${idx}`,
      status: item.status || 'tip',
      badgeCol: isCritical ? '#f87171' : isWarning ? '#fbbf24' : '#38bdf8',
      badge: isEn
        ? (isCritical ? 'CRITICAL' : isWarning ? 'FIX' : 'TIP')
        : (isCritical ? '긴급' : isWarning ? '보완' : '제안'),
      line: String(item.category || '').trim() || (isEn ? `Mix improvement #${idx + 1}` : `사운드 개선 포인트 ${idx + 1}`),
      gain: item.expected_gain || '',
      delta: item.delta_badge || '',
      summary: item.ar_summary || item.text || '',
      action: isEn
        ? (item.steps?.[0] || item.daw_line || '')
        : (item.pro_prescription?.step1 || ''),
    };
  });
}

function buildDoctorGoodSummary(result, lang = 'ko') {
  const isEn = lang === 'en';
  const rawList = Array.isArray(result?.feedback) ? result.feedback : [];
  const rawGood = rawList.find((item) => item && item.status === 'good');
  if (!rawGood) return null;
  const item = isEn ? localizeFeedbackItemEn(rawGood, result) : rawGood;
  return {
    delta: item.delta_badge || '',
    summary: item.ar_summary || item.text || '',
    action: isEn
      ? (item.steps?.[0] || item.daw_line || '')
      : (item.pro_prescription?.step1 || ''),
  };
}

export default function SingleAnalyzer({
  user = null,
  hubEmbedded = false,
  paywallActive = false,
  freeCredits = 3,
  setFreeCredits,
  lang = 'ko',
  history: externalHistory = null,
  shellTokens = 0,
  onOpenAuth = null,
  onSyncShellTokens = null,
  onAnalysisShellReward = null,
  onOpenShop = null,
  onSaveHistory = null,
  onUpdateHistory = null,
  onOpenMyPageTracks = null,
  onOpenMixingWithTrack = null,
  showAiMixingBeta = false,
  onOpenMasterWithTrack = null,
  onTrackAnalyzed = null,
  pendingTrackAction = null,
  onConsumePendingTrackAction = null,
  viewStep: externalViewStep = null,
  setViewStep: externalSetViewStep = null,
  onCancelPrewarm = null,
}) {
  const isEn = lang === 'en';
  const {
    economy: hubEconomy,
    isHubEconomyActive,
    completeMission,
    consumeFeature,
    refundFeature,
    openMissionsModal,
  } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const isHubAdmin = Boolean(useUnifiedEconomy && hubEconomy?.is_admin);
  const deepCoachFreeRemaining = hubEconomy?.daily_pass?.deep_coach_free_remaining ?? 1;
  const deepCoachDailyRemaining = isHubAdmin
    ? 999
    : (hubEconomy?.daily_pass?.deep_coach_daily_remaining ?? 3);
  const hubDeepCoachCost = useUnifiedEconomy
    ? isHubAdmin || deepCoachFreeRemaining > 0
      ? 0
      : 3
    : 3;
  const singleMissionCompleted = Boolean(
    hubEconomy?.missions?.find((m) => m.key === 'single_analysis')?.completed
  );
  const {
    current: gpCurrent,
    isPlaying: gpIsPlaying,
    currentTime: gpCurrentTime,
    duration: gpDuration,
    playTrack,
    loadTrack,
    retireBlobUrl,
  } = useGlobalPlayer();
  const retireBlobUrlRef = useRef(retireBlobUrl);
  useEffect(() => {
    retireBlobUrlRef.current = retireBlobUrl;
  }, [retireBlobUrl]);
  const [internalViewStep, setInternalViewStep] = useState('input');
  const viewStep = externalViewStep ?? internalViewStep;
  const setViewStep = externalSetViewStep ?? setInternalViewStep;
  const [file, setFile] = useState(null);
  const [audioUrl, setAudioUrl] = useState(null);
  const [result, setResult] = useState(null);
  const [currentEntryId, setCurrentEntryId] = useState(null);
  const [pinnedCompareEntryId, setPinnedCompareEntryId] = useState(null);
  const [compareTargetId, setCompareTargetId] = useState('auto');

  const [genre, setGenre] = useState('auto');
  const [songTitle, setSongTitle] = useState('');
  const explicit = 0;
  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [loadingElapsedSec, setLoadingElapsedSec] = useState(0);
  const [showSlowNotice, setShowSlowNotice] = useState(false);
  const [nonMusicNotice, setNonMusicNotice] = useState(null);
  const [busyError, setBusyError] = useState(false);
  const [sampleLoading, setSampleLoading] = useState(false);

  // 앱 첫 진입 시 백엔드 조용히 깨우기 + 실시간 경과 시간 기반 진행률/단계 업데이트
  useEffect(() => {
    fetch(`${API_BASE_URL}/`).catch(() => {});
  }, []);

  useEffect(() => {
    if (!loading) {
      setShowSlowNotice(false);
      setLoadingElapsedSec(0);
      setLoadingStep(0);
      return undefined;
    }
    const startedAt = Date.now();
    setLoadingElapsedSec(0);
    setLoadingStep(0);
    setShowSlowNotice(false);
    const timer = setInterval(() => {
      const elapsed = (Date.now() - startedAt) / 1000;
      setLoadingElapsedSec(elapsed);
      setLoadingStep(elapsed >= 14 ? 3 : elapsed >= 8 ? 2 : elapsed >= 3 ? 1 : 0);
      setShowSlowNotice(elapsed >= 8);
    }, 250);
    return () => clearInterval(timer);
  }, [loading]);

  const [reportTab, setReportTab] = useState('doctor');
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState('0:00');
  const [duration, setDuration] = useState('0:00');
  const [cardExporting, setCardExporting] = useState(false);
  const [expandedDoctorId, setExpandedDoctorId] = useState(null);
  const [coachSubTab, setCoachSubTab] = useState('notes');
  const [deepCoachLoading, setDeepCoachLoading] = useState(false);
  const [deepCoachLoadStep, setDeepCoachLoadStep] = useState(0);
  const [deepCoachElapsedSec, setDeepCoachElapsedSec] = useState(0);
  const [deepCoachError, setDeepCoachError] = useState('');
  const [isSampleFile, setIsSampleFile] = useState(false);

  useRegisterWorkGuard('studio-single', {
    active: Boolean((file instanceof File && !isSampleFile) || (loading && !isSampleFile)),
    processing: Boolean(loading && !isSampleFile),
    labelKo: '1곡 정밀 분석',
    labelEn: 'Track Analysis',
  });
  useRegisterWorkGuard('studio-deep-coach', {
    active: Boolean(deepCoachLoading),
    processing: Boolean(deepCoachLoading),
    labelKo: 'Deep Coach 정밀 코칭',
    labelEn: 'Deep Coach Session',
  });

  useEffect(() => {
    if (!deepCoachLoading) {
      setDeepCoachElapsedSec(0);
      setDeepCoachLoadStep(0);
      return undefined;
    }
    setDeepCoachElapsedSec(0);
    setDeepCoachLoadStep(0);
    const timer = setInterval(() => {
      setDeepCoachElapsedSec((prev) => {
        const next = prev + 1;
        setDeepCoachLoadStep(next >= 10 ? 2 : next >= 4 ? 1 : 0);
        return next;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [deepCoachLoading]);
  const [deepCoachConfirmOpen, setDeepCoachConfirmOpen] = useState(false);
  const [selectedCoachNoteKey, setSelectedCoachNoteKey] = useState('');
  const DEEP_COACH_SHELL_COST = 3;

  useEffect(() => {
    setDeepCoachError('');
    setDeepCoachConfirmOpen(false);
    setExpandedDoctorId(null);
    setCoachSubTab('notes');
    setSelectedCoachNoteKey('');
  }, [result]);

  const [localHistory, setLocalHistory] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_STORAGE_KEY) || '[]');
      return Array.isArray(saved) ? saved.filter((item) => item && item.data).slice(0, MAX_HISTORY_ITEMS) : [];
    } catch {
      return [];
    }
  });
  const history = Array.isArray(externalHistory) ? externalHistory : localHistory;

  const fileInputRef = useRef(null);
  const reattachFileInputRef = useRef(null);
  const reattachIntentRef = useRef('play_only');
  const latestFileRef = useRef(null);
  const fileSelectSeqRef = useRef(0);
  const reportTabsRef = useRef(null);
  const deepCoachSectionRef = useRef(null);
  const waveformRef = useRef(null);
  const wavesurferRef = useRef(null);
  const activeAudioUrlRef = useRef(null);
  const pinnedCompareIdRef = useRef(pinnedCompareEntryId);
  const currentEntryIdRef = useRef(currentEntryId);
  const fileRef = useRef(file);
  const deepCoachReqSeqRef = useRef(0);
  const pendingSingleConsumeRef = useRef(null);
  const hubAudioStateRef = useRef({ hubEmbedded, track: null, playTrack });

  useEffect(() => {
    currentEntryIdRef.current = currentEntryId;
    fileRef.current = file;
  }, [currentEntryId, file]);

  const formatTime = (seconds) => {
    if (!seconds || isNaN(seconds)) return '0:00';
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
  };

  const studioTrack = file && audioUrl
    ? {
        id: `studio:${file.name}:${file.size}`,
        title: file.name,
        artist: '스튜디오 · 1곡 분석',
        src: audioUrl,
        source: 'studio',
      }
    : null;
  const isThisTrackInPlayer = Boolean(studioTrack && gpCurrent?.id === studioTrack.id);
  const effectiveIsPlaying = hubEmbedded && isThisTrackInPlayer ? gpIsPlaying : isPlaying;
  const effectiveCurrentTime =
    hubEmbedded && isThisTrackInPlayer ? formatTime(gpCurrentTime) : currentTime;
  const effectiveDuration =
    hubEmbedded && isThisTrackInPlayer && gpDuration > 0 ? formatTime(gpDuration) : duration;

  useEffect(() => {
    hubAudioStateRef.current = { hubEmbedded, track: studioTrack, playTrack };
  });

  useEffect(() => {
    if (!hubEmbedded || !studioTrack) return;
    loadTrack(studioTrack);
  }, [hubEmbedded, studioTrack?.id, studioTrack?.src, loadTrack]);

  useEffect(() => {
    if (!hubEmbedded || !isThisTrackInPlayer || !wavesurferRef.current) return;
    const ws = wavesurferRef.current;
    try {
      const wsDur = ws.getDuration();
      if (wsDur > 0 && Math.abs((ws.getCurrentTime() || 0) - gpCurrentTime) > 0.25) {
        ws.setTime(Math.min(wsDur, Math.max(0, gpCurrentTime)));
      }
    } catch { /* ignore */ }
  }, [hubEmbedded, isThisTrackInPlayer, gpCurrentTime]);

  const replaceAudioUrl = (nextUrl) => {
    const prevUrl = activeAudioUrlRef.current;
    if (prevUrl && prevUrl !== nextUrl) {
      if (retireBlobUrlRef.current) {
        retireBlobUrlRef.current(prevUrl);
      } else {
        try {
          URL.revokeObjectURL(prevUrl);
        } catch {
          // Ignore revoke failures
        }
      }
    }
    activeAudioUrlRef.current = nextUrl;
    setAudioUrl(nextUrl);
  };

  useEffect(() => {
    return () => {
      const prevUrl = activeAudioUrlRef.current;
      if (prevUrl) {
        if (retireBlobUrlRef.current) {
          retireBlobUrlRef.current(prevUrl);
        } else {
          try {
            URL.revokeObjectURL(prevUrl);
          } catch {
            // Ignore revoke failures
          }
        }
        activeAudioUrlRef.current = null;
      }
    };
  }, []);

  const openSavedReportEntry = (entry) => {
    if (!entry?.data) return;
    setIsSampleFile(false);
    setNonMusicNotice(null);
    setIsPlaying(false);
    setCurrentTime('0:00');
    setDuration('0:00');
    const restoredFile = getSessionAudioFile(entry.id, entry.data?.file_name);
    if (restoredFile instanceof File) {
      latestFileRef.current = restoredFile;
      setFile(restoredFile);
      replaceAudioUrl(URL.createObjectURL(restoredFile));
    } else {
      latestFileRef.current = null;
      setFile(null);
      replaceAudioUrl(null);
    }
    setResult(entry.data);
    setCurrentEntryId(entry.id);
    setCompareTargetId('auto');
    setReportTab('doctor');
    setViewStep('result');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  useEffect(() => {
    pinnedCompareIdRef.current = pinnedCompareEntryId;
  }, [pinnedCompareEntryId]);

  useEffect(() => {
    if (viewStep === 'input' && wavesurferRef.current) {
      try {
        wavesurferRef.current.stop();
      } catch { /* ignore */ }
      setIsPlaying(false);
    }
  }, [viewStep]);

  useEffect(() => {
    if (!pendingTrackAction) return;
    const { type, entry } = pendingTrackAction;
    if (type === 'open_report' && entry?.data) {
      openSavedReportEntry(entry);
    } else if (type === 'pin_compare' && entry?.data) {
      setNonMusicNotice(null);
      setIsPlaying(false);
      setPinnedCompareEntryId(entry.id);
      setViewStep('input');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (onConsumePendingTrackAction) onConsumePendingTrackAction();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTrackAction, onConsumePendingTrackAction, setViewStep]);

  useEffect(() => {
    if (!audioUrl || !waveformRef.current) return;
    let cancelled = false;
    let wsInstance = null;

    if (wavesurferRef.current) {
      wavesurferRef.current.destroy();
      wavesurferRef.current = null;
    }

    import('wavesurfer.js').then(({ default: WaveSurfer }) => {
      if (cancelled || !waveformRef.current) return;
      const ws = WaveSurfer.create({
        container: waveformRef.current,
        waveColor: '#3f3f46',
        progressColor: '#1ed760',
        cursorColor: '#ffffff',
        barWidth: 3,
        barGap: 2,
        barRadius: 3,
        height: 40,
        normalize: true,
      });

      ws.load(audioUrl);

      ws.on('ready', () => {
        if (cancelled) return;
        if (hubAudioStateRef.current.hubEmbedded) {
          try {
            ws.setVolume(0);
          } catch { /* ignore */ }
        }
        setCurrentTime('0:00');
        setDuration(formatTime(ws.getDuration()));
        setNonMusicNotice(null);
        setIsPlaying(false);
      });
      ws.on('interaction', (newTime) => {
        if (cancelled || !hubAudioStateRef.current.hubEmbedded) return;
        const { track, playTrack: gpPlay } = hubAudioStateRef.current;
        if (!track) return;
        const t = typeof newTime === 'number' ? newTime : ws.getCurrentTime();
        gpPlay(track, undefined, { startAt: t, forcePlay: true });
      });
      ws.on('audioprocess', () => !cancelled && setCurrentTime(formatTime(ws.getCurrentTime())));
      ws.on('seeking', () => !cancelled && setCurrentTime(formatTime(ws.getCurrentTime())));
      ws.on('finish', () => !cancelled && setIsPlaying(false));

      wsInstance = ws;
      wavesurferRef.current = ws;
    });

    return () => {
      cancelled = true;
      if (wsInstance) {
        wsInstance.destroy();
      }
      if (wavesurferRef.current === wsInstance) {
        wavesurferRef.current = null;
      }
    };
  }, [audioUrl, viewStep]);

  const togglePlay = () => {
    if (hubEmbedded && studioTrack) {
      playTrack(studioTrack);
      return;
    }
    if (wavesurferRef.current) {
      wavesurferRef.current.playPause();
      setIsPlaying(wavesurferRef.current.isPlaying());
    }
  };

  const seekToSecond = (sec) => {
    if (hubEmbedded && studioTrack) {
      playTrack(studioTrack, undefined, { startAt: sec, forcePlay: true });
      if (wavesurferRef.current) {
        try {
          const total = wavesurferRef.current.getDuration();
          if (total > 0) {
            wavesurferRef.current.setTime(Math.min(total, Math.max(0, sec)));
          }
        } catch { /* ignore */ }
      }
      return;
    }
    if (wavesurferRef.current) {
      const total = wavesurferRef.current.getDuration();
      if (total > 0) {
        wavesurferRef.current.seekTo(Math.min(0.99, Math.max(0, sec / total)));
        wavesurferRef.current.play();
        setIsPlaying(true);
      }
    }
  };

  const handleFileChange = async (selectedFile) => {
    if (!selectedFile) return;
    const seq = ++fileSelectSeqRef.current;
    const check = await validateAudioFileClient(selectedFile, { isEn });
    if (seq !== fileSelectSeqRef.current) return;
    if (!check.ok) {
      toast.warning(check.message);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    setNonMusicNotice(null);
    setBusyError(false);
    latestFileRef.current = selectedFile;
    setIsSampleFile(false);
    setFile(selectedFile);
    rememberSessionAudioFile(null, selectedFile.name, selectedFile);
    replaceAudioUrl(URL.createObjectURL(selectedFile));
  };

  const handleReattachAudioFile = async (e) => {
    const selectedFile = e.target.files?.[0];
    const intent = reattachIntentRef.current;
    reattachIntentRef.current = 'play_only';
    if (reattachFileInputRef.current) reattachFileInputRef.current.value = '';
    if (!selectedFile) return;
    const seq = ++fileSelectSeqRef.current;
    const check = await validateAudioFileClient(selectedFile, { isEn });
    if (seq !== fileSelectSeqRef.current) return;
    if (!check.ok) {
      toast.warning(check.message);
      return;
    }
    const targetName = result?.original_file_name || result?.file_name;
    if (targetName && selectedFile.name !== targetName) {
      const ok = window.confirm(
        isEn
          ? `The selected file (${selectedFile.name}) has a different filename from this report (${targetName}). Link it anyway?`
          : `선택한 파일(${selectedFile.name})이 현재 리포트 곡명(${targetName})과 다릅니다. 그래도 연결할까요?`
      );
      if (!ok) return;
    }
    setDeepCoachError('');
    setIsPlaying(false);
    latestFileRef.current = selectedFile;
    setIsSampleFile(false);
    setFile(selectedFile);
    rememberSessionAudioFile(currentEntryId, targetName || selectedFile.name, selectedFile);
    replaceAudioUrl(URL.createObjectURL(selectedFile));

    if (intent === 'deep_coach') {
      if (useUnifiedEconomy) {
        if (deepCoachDailyRemaining <= 0) {
          setDeepCoachError(
            isEn
              ? 'Deep Coach is limited to 3 runs per day. Resets at 00:00 KST.'
              : 'Deep Coach는 하루 최대 3회까지 이용할 수 있습니다. 내일 0시(KST)에 리셋됩니다.',
          );
          return;
        }
        if (hubDeepCoachCost > 0 && Number(shellTokens) < hubDeepCoachCost) {
          setDeepCoachError(
            isEn
              ? `Not enough Shells (current 🐚 ${shellTokens} / needed 🐚 ${hubDeepCoachCost} · earn more in Today's Missions).`
              : `미션 조개가 부족합니다. (현재 🐚 ${shellTokens}개 / 필요 🐚 ${hubDeepCoachCost}개 · 오늘의 미션으로 조개를 모아보세요)`,
          );
          openMissionsModal();
          return;
        }
        setDeepCoachConfirmOpen(true);
        return;
      }
      if (Number(shellTokens) < DEEP_COACH_SHELL_COST) {
        setDeepCoachError(
          isEn
            ? `Not enough Shells (Current: 🐚 ${shellTokens}, Required: 🐚 ${DEEP_COACH_SHELL_COST}).`
            : `보유 조개가 부족합니다. (현재 🐚 ${shellTokens}개 / 필요 🐚 ${DEEP_COACH_SHELL_COST}개)`
        );
        onOpenShop?.({
          requiredShells: DEEP_COACH_SHELL_COST,
          featureName: 'Deep Coach',
        });
        return;
      }
      setDeepCoachConfirmOpen(true);
    }
  };

  // 로그인 유저의 클라우드 분석 기록(analysis_history) 동기화 (상위 App 미연동 단독 사용 폴백용)
  useEffect(() => {
    if (onSaveHistory || !supabase || !user?.id) return;
    supabase
      .from('analysis_history')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(MAX_HISTORY_ITEMS)
      .then(({ data: rows }) => {
        if (rows && rows.length > 0) {
          const cloudItems = rows
            .filter((r) => r.report_json)
            .map((r) => ({
              id: r.id,
              cloudId: r.id,
              createdAt: r.created_at,
              dateLabel: formatHistoryDateLabel(r.created_at),
              timestamp: new Date(r.created_at).toLocaleTimeString('ko-KR', {
                hour: '2-digit',
                minute: '2-digit',
              }),
              data: r.report_json,
            }));
          if (cloudItems.length > 0) {
            setLocalHistory(cloudItems);
            localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(cloudItems));
          }
        }
      });
  }, [onSaveHistory, user?.id]);

  const localSaveToHistory = (data) => {
    const now = new Date();
    const newEntry = {
      id: `local_${now.getTime()}_${Math.random().toString(36).slice(2, 7)}`,
      createdAt: now.toISOString(),
      dateLabel: formatHistoryDateLabel(now),
      timestamp: now.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' }),
      data,
    };
    const updated = [newEntry, ...localHistory].slice(0, MAX_HISTORY_ITEMS);
    setLocalHistory(updated);
    localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
    try {
      localStorage.setItem('anr_last_active_result', JSON.stringify(data));
    } catch { /* 앨범 커버 스튜디오 연동용 (용량 초과 시 무시) */ }

    if (supabase && user?.id) {
      supabase
        .from('analysis_history')
        .insert({
          user_id: user.id,
          file_name: data.file_name || 'Unknown Track',
          detected_genre: data.detected_genre || data.genre || 'pop',
          genre_score: data.dual_scores?.genre_score ?? data.dual_brain?.final_hit_score ?? 0,
          global_score: data.dual_scores?.global_score ?? 0,
          report_json: data,
        })
        .then(() => {});
    }
    return newEntry.id;
  };

  const localUpdateHistory = (entryId, nextData) => {
    if (!nextData) return;
    let changed = false;
    const updated = localHistory.map((item, idx) => {
      const matched =
        (entryId !== null && entryId !== undefined && String(item.id) === String(entryId)) ||
        ((entryId === null || entryId === undefined) && idx === 0 && item.data?.file_name === nextData.file_name);
      if (matched) {
        changed = true;
        return { ...item, data: nextData };
      }
      return item;
    });
    if (!changed) return;
    setLocalHistory(updated);
    try {
      localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(updated));
      localStorage.setItem('anr_last_active_result', JSON.stringify(nextData));
    } catch { /* ignore */ }
  };

  const clearSampleTrackAndReturnToInput = () => {
    latestFileRef.current = null;
    setFile(null);
    setIsSampleFile(false);
    replaceAudioUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setViewStep('input');
  };

  const handleRequestDeepCoach = () => {
    setDeepCoachError('');
    if (result?.sample_deep_coach || result?.sample_deep_coach_en) {
      handleRevealSampleDeepCoach();
      return;
    }
    if (result?.is_sample) {
      clearSampleTrackAndReturnToInput();
      return;
    }
    if (!user) {
      if (onOpenAuth) onOpenAuth();
      else {
        setDeepCoachError(
          isEn
            ? 'Please sign in first to unlock Deep Coach (3 Shells).'
            : '정밀 청음 Deep Coach(🐚 3개)를 이용하려면 먼저 로그인해 주세요.'
        );
      }
      return;
    }
    if (useUnifiedEconomy) {
      if (!isHubAdmin && deepCoachDailyRemaining <= 0) {
        setDeepCoachError(
          isEn
            ? 'Deep Coach is limited to 3 runs per day. Resets at 00:00 KST.'
            : 'Deep Coach는 하루 최대 3회까지 이용할 수 있습니다. 내일 0시(KST)에 리셋됩니다.',
        );
        return;
      }
      if (!isHubAdmin && hubDeepCoachCost > 0 && Number(shellTokens) < hubDeepCoachCost) {
        setDeepCoachError(
          isEn
            ? `Not enough Shells (current 🐚 ${shellTokens} / needed 🐚 ${hubDeepCoachCost} · earn more in Today's Missions).`
            : `미션 조개가 부족합니다. (현재 🐚 ${shellTokens}개 / 필요 🐚 ${hubDeepCoachCost}개 · 오늘의 미션으로 조개를 모아보세요)`,
        );
        openMissionsModal();
        return;
      }
    } else if (Number(shellTokens) < DEEP_COACH_SHELL_COST) {
      setDeepCoachError(
        isEn
          ? `Not enough Shells (Current: 🐚 ${shellTokens}, Required: 🐚 ${DEEP_COACH_SHELL_COST}).`
          : `보유 조개가 부족합니다. (현재 🐚 ${shellTokens}개 / 필요 🐚 ${DEEP_COACH_SHELL_COST}개)`
      );
      onOpenShop?.({
        requiredShells: DEEP_COACH_SHELL_COST,
        featureName: 'Deep Coach',
      });
      return;
    }
    const activeAudioFile = (file instanceof File ? file : latestFileRef.current);
    if (!(activeAudioFile instanceof File)) {
      if (isBuiltInSample) {
        clearSampleTrackAndReturnToInput();
        return;
      }
      reattachIntentRef.current = 'deep_coach';
      reattachFileInputRef.current?.click();
      return;
    }
    setDeepCoachConfirmOpen(true);
  };

  const executeDeepCoach = async () => {
    setDeepCoachConfirmOpen(false);
    const activeAudioFile = (file instanceof File ? file : latestFileRef.current);
    if (!(activeAudioFile instanceof File)) return;
    const capturedEntryId = currentEntryId;
    const capturedFile = activeAudioFile;
    const capturedGenre = genre;
    const capturedExplicit = explicit;
    const capturedResult = result;
    const capturedLang = lang;
    const isStillViewingSame = () =>
      String(currentEntryIdRef.current ?? '') === String(capturedEntryId ?? '') &&
      fileRef.current === capturedFile;
    const reqSeq = deepCoachReqSeqRef.current + 1;
    deepCoachReqSeqRef.current = reqSeq;
    setDeepCoachLoadStep(0);
    setDeepCoachElapsedSec(0);
    setDeepCoachLoading(true);
    setDeepCoachError('');
    let hubConsumed = null;
    try {
      let accessToken = '';
      if (supabase) {
        accessToken = await getFreshAccessToken();
      }
      if (!accessToken) {
        if (onOpenAuth) onOpenAuth();
        if (isStillViewingSame()) {
          setDeepCoachError(
            isEn ? 'Session expired. Please sign in again.' : '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.'
          );
        }
        return;
      }

      if (useUnifiedEconomy) {
        try {
          hubConsumed = await consumeFeature('deep_coach');
        } catch (econErr) {
          if (isStillViewingSame()) {
            setDeepCoachError(
              econErr?.message ||
                (isEn
                  ? 'Please check your Deep Coach daily limit or Shells.'
                  : '오늘 Deep Coach 한도 또는 조개를 확인해 주세요.'),
            );
          }
          return;
        }
      }

      const activeMeter = capturedResult?.studio_metering || capturedResult?.extracted_features?.studio_metering || {};
      const rawDoctorList = Array.isArray(capturedResult?.ai_sound_doctor)
        ? capturedResult.ai_sound_doctor
        : (Array.isArray(capturedResult?.feedback) ? capturedResult.feedback : []);
      const compactDoctor = rawDoctorList
        .filter((item) => item && typeof item === 'object' && item.module_id)
        .slice(0, 3)
        .map((item) => ({
          module_id: String(item.module_id || ''),
          status: String(item.status || ''),
          priority: String(item.priority || ''),
          category: String(item.category || ''),
          delta_badge: String(item.delta_badge || ''),
          ref_track: String(item.ref_track || ''),
          ref_delta_summary: String(item.ref_delta_summary || ''),
        }));
      const rawFinalScore = Number(
        capturedResult?.dual_scores?.genre_score ??
          capturedResult?.dual_brain?.final_hit_score ??
          capturedResult?.final_score
      );
      const formData = new FormData();
      formData.append('file', capturedFile);
      formData.append('daw_id', 'universal');
      formData.append('lang', capturedLang);
      formData.append('detected_genre', String(capturedResult?.detected_genre || capturedResult?.genre || 'auto'));
      formData.append('bpm', String(capturedResult?.extracted_features?.tempo ?? ''));
      formData.append('key_name', String(capturedResult?.extracted_features?.key_name ?? ''));
      if (capturedResult?.highlight_offset !== undefined && capturedResult?.highlight_offset !== null) {
        formData.append('highlight_offset', String(capturedResult.highlight_offset));
      }
      formData.append('studio_metering_json', JSON.stringify(activeMeter));
      formData.append('spectral_profile_json', JSON.stringify(capturedResult?.extracted_features?.spectral_profile || {}));
      formData.append('is_instrumental', capturedResult?.is_instrumental ? 'true' : 'false');
      if (compactDoctor.length > 0) {
        formData.append('sound_doctor_json', JSON.stringify(compactDoctor));
      }
      if (Number.isFinite(rawFinalScore)) {
        formData.append('final_score', String(rawFinalScore));
      }

      onCancelPrewarm?.();
      trackFunnel('deep_coach', 'start');

      const hasHubDelegationToken = Boolean(useUnifiedEconomy && hubConsumed?.delegation_token);
      let res = null;
      let lastFetchErr = null;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        try {
          res = await fetch(`${API_BASE_URL}/api/deep-coach`, {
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
            body: formData,
          });
          lastFetchErr = null;
          if (
            !hasHubDelegationToken &&
            (res.status === 502 || res.status === 503 || res.status === 504) &&
            attempt === 0
          ) {
            await new Promise((resolve) => setTimeout(resolve, 1800));
            continue;
          }
          break;
        } catch (fetchErr) {
          lastFetchErr = fetchErr;
          if (!hasHubDelegationToken && attempt === 0) {
            await new Promise((resolve) => setTimeout(resolve, 1800));
            continue;
          }
        }
      }
      if (!res) {
        throw lastFetchErr || new Error('Network error');
      }

      const respData = await res.json().catch(() => ({}));
      if (!res.ok || respData?.status !== 'success' || !respData?.deep_coach) {
        trackFunnel('deep_coach', 'fail');
        if (useUnifiedEconomy && hubConsumed) {
          await refundFeature('deep_coach', hubConsumed.shells_spent);
          hubConsumed = null;
        }
        if (isStillViewingSame()) {
          setDeepCoachError(
            respData?.detail ||
            respData?.message ||
            (isEn
              ? `Deep Coach error (HTTP ${res.status}). No Shells were deducted.`
              : `정밀 청음 코칭 오류 (HTTP ${res.status}). 조개는 차감되지 않았습니다.`)
          );
        }
        return;
      }

      if (!useUnifiedEconomy && onSyncShellTokens && respData.tokens_remaining !== undefined && respData.tokens_remaining !== null) {
        onSyncShellTokens(respData.tokens_remaining);
      }

      const stampedCoach = {
        ...respData.deep_coach,
        lang: respData.deep_coach?.lang || capturedLang,
      };
      const nextResult = {
        ...capturedResult,
        deep_coach: stampedCoach,
        deep_coach_by_lang: {
          ...(capturedResult?.deep_coach_by_lang || {}),
          [capturedLang]: stampedCoach,
        },
      };
      if (isStillViewingSame()) {
        setResult(nextResult);
      }
      trackEvent('deep_coach_open', {
        is_free_pass: Boolean(useUnifiedEconomy && hubConsumed?.used_source === 'daily_pass'),
      });
      trackFunnel('deep_coach', 'success');
      if (onUpdateHistory) onUpdateHistory(capturedEntryId, nextResult);
      else localUpdateHistory(capturedEntryId, nextResult);

      try {
        setCachedPrediction(makePredictCacheKey(capturedFile, capturedGenre, capturedExplicit), nextResult);
      } catch {
        // Ignore storage quota errors when caching prediction
      }
    } catch {
      trackFunnel('deep_coach', 'fail');
      if (useUnifiedEconomy && hubConsumed) {
        await refundFeature('deep_coach', hubConsumed.shells_spent).catch(() => {});
        hubConsumed = null;
      }
      if (isStillViewingSame()) {
        setDeepCoachError(
          isEn
            ? 'Network error while connecting to Deep Coach. No Shells were deducted.'
            : '정밀 청음 서버 연결 중 오류가 발생했습니다. 조개는 차감되지 않았습니다.'
        );
      }
    } finally {
      if (deepCoachReqSeqRef.current === reqSeq) {
        setDeepCoachLoading(false);
      }
    }
  };

  const handleRevealSampleDeepCoach = () => {
    const koCoach = result?.sample_deep_coach;
    const enCoach = result?.sample_deep_coach_en;
    if (!koCoach && !enCoach) return;
    const stampedKo = koCoach ? { ...koCoach, lang: 'ko' } : null;
    const stampedEn = enCoach ? { ...enCoach, lang: 'en' } : null;
    const preferred = lang === 'en' ? (stampedEn || stampedKo) : (stampedKo || stampedEn);
    setResult((prev) =>
      prev
        ? {
            ...prev,
            deep_coach: preferred,
            deep_coach_by_lang: {
              ...(prev.deep_coach_by_lang || {}),
              ...(stampedKo ? { ko: stampedKo } : {}),
              ...(stampedEn ? { en: stampedEn } : {}),
            },
          }
        : prev
    );
    setTimeout(() => {
      deepCoachSectionRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 80);
  };

  const clearHistory = () => {
    setLocalHistory([]);
    localStorage.removeItem(HISTORY_STORAGE_KEY);
    if (supabase && user?.id) {
      supabase
        .from('analysis_history')
        .delete()
        .eq('user_id', user.id)
        .then(() => {});
    }
  };

  // 4단계 순차 스테퍼 실행기 (실시간 경과 시간 기반 단조 진행)
  const runWithStepperPacing = async (apiPromise, { isSample = false } = {}) => {
    setLoading(true);
    setLoadingStep(0);
    setLoadingElapsedSec(0);
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

    try {
      const [data] = await Promise.all([apiPromise, sleep(550)]);

      if (data && data.status === 'success') {
        const isSampleRun = Boolean(isSample || data.is_sample || isSampleFile);
        if (pendingSingleConsumeRef.current?.active && !isSampleRun) {
          if (pendingSingleConsumeRef.current.isUser) {
            void completeMission('single_analysis');
          } else {
            try {
              localStorage.setItem('kkiri_guest_single_used_v1', '1');
            } catch { /* ignore */ }
          }
          pendingSingleConsumeRef.current = null;
        } else if (isSampleRun) {
          pendingSingleConsumeRef.current = null;
        }
        const trimmedTitle = songTitle.trim();
        const normalizedData = trimmedTitle
          ? {
              ...data,
              song_title: trimmedTitle,
              original_file_name: data.original_file_name || data.file_name || file?.name || '',
              file_name: trimmedTitle,
            }
          : data;
        setResult(normalizedData);
        if (normalizedData.is_sample || isSample) {
          trackEvent('sample_report_try', { source: 'single_analyzer' });
        } else {
          trackFunnel('single', 'success');
          trackEvent('single_analysis_complete', {
            genre: normalizedData.detected_genre || genre,
            is_guest: !user,
            hit_score: Math.round(
              Number(normalizedData?.dual_scores?.genre_score ?? normalizedData?.dual_brain?.final_hit_score ?? 0)
            ),
          });
        }
        setReportTab('doctor');
        const savedId = normalizedData.is_sample
          ? null
          : onSaveHistory
            ? onSaveHistory(normalizedData)
            : localSaveToHistory(normalizedData);
        setCurrentEntryId(savedId);
        const activeFile = file instanceof File ? file : latestFileRef.current;
        if (activeFile instanceof File && !normalizedData.is_sample && !isSample) {
          rememberSessionAudioFile(savedId, normalizedData.file_name || activeFile.name, activeFile);
          onTrackAnalyzed?.({
            file: activeFile,
            highlightOffset: normalizedData.highlight_offset ?? null,
            fileName: normalizedData.file_name || activeFile.name,
            masterPreviewId: normalizedData.master_preview_id || '',
            analysisResult: normalizedData,
          });
        }
        const pinnedId = pinnedCompareIdRef.current;
        if (!isSampleRun && pinnedId && String(pinnedId) !== String(savedId)) {
          setCompareTargetId(pinnedId);
          setPinnedCompareEntryId(null);
        } else {
          setCompareTargetId('auto');
        }
        if (!normalizedData.is_sample && paywallActive && setFreeCredits) {
          setFreeCredits((c) => Math.max(0, c - 1));
        }
        setViewStep('result');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (data && data.status === 'non_music') {
        if (pendingSingleConsumeRef.current?.active && pendingSingleConsumeRef.current.isUser) {
          void refundFeature('single_analysis', 0);
        }
        pendingSingleConsumeRef.current = null;
        setNonMusicNotice(data);
        setViewStep('input');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        if (!isSample) trackFunnel('single', 'fail');
        if (pendingSingleConsumeRef.current?.active && pendingSingleConsumeRef.current.isUser) {
          void refundFeature('single_analysis', 0);
        }
        pendingSingleConsumeRef.current = null;
        const msg = data?.detail || data?.message || (isEn ? 'Invalid server response' : '응답 형식 오류');
        if (isKkiriBusyError(msg)) {
          setBusyError(true);
        } else {
          toast.error(String(msg).startsWith('⚠️') ? msg : (isEn ? `Analysis error: ${msg}` : `분석 오류: ${msg}`));
        }
      }
    } catch {
      if (!isSample) trackFunnel('single', 'fail');
      if (pendingSingleConsumeRef.current?.active && pendingSingleConsumeRef.current.isUser) {
        void refundFeature('single_analysis', 0);
      }
      pendingSingleConsumeRef.current = null;
      toast.error(
        isEn
          ? 'Could not connect to the AI analysis server. Please try again shortly.'
          : 'AI 분석 서버에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleTrySampleTrack = async () => {
    if (sampleLoading || loading) return;
    setSampleLoading(true);
    setBusyError(false);
    setNonMusicNotice(null);
    try {
      const [reportRes, audioRes] = await Promise.all([
        fetch('/data/sample-theme-report.json'),
        fetch('/audio/kkiri-theme-song.mp3'),
      ]);
      const reportCt = String(reportRes.headers.get('content-type') || '').toLowerCase();
      const audioCt = String(audioRes.headers.get('content-type') || '').toLowerCase();
      if (!reportRes.ok || !audioRes.ok || reportCt.includes('text/html') || audioCt.includes('text/html')) {
        throw new Error('Sample asset fetch failed');
      }
      const [sampleJson, audioBlob] = await Promise.all([
        reportRes.json(),
        audioRes.blob(),
      ]);
      const sampleFile = new File([audioBlob], 'kkiri-theme-song.mp3', {
        type: audioBlob.type || 'audio/mpeg',
      });
      latestFileRef.current = sampleFile;
      setIsSampleFile(true);
      setFile(sampleFile);
      replaceAudioUrl(URL.createObjectURL(sampleFile));
      setSongTitle('');
      setGenre('k-pop');
      setIsPlaying(false);
      setCurrentTime('0:00');
      setDuration('0:00');
      pendingSingleConsumeRef.current = null;
      await runWithStepperPacing(Promise.resolve({ ...sampleJson, is_sample: true }), { isSample: true });
    } catch {
      toast.error(
        isEn ? 'Could not load the sample track.' : '샘플 곡을 불러오지 못했습니다.'
      );
    } finally {
      setSampleLoading(false);
    }
  };

  const handleAnalyze = async () => {
    setBusyError(false);
    if (!file) {
      toast.warning(isEn ? 'Please drop or select an audio track (.mp3, .wav) first!' : '분석할 데모 음원(.mp3, .wav) 파일을 먼저 선택해 주세요!');
      return;
    }
    if (isSampleFile) {
      void handleTrySampleTrack();
      return;
    }

    const cacheKey = makePredictCacheKey(file, genre, explicit);
    const cached = getCachedPrediction(cacheKey);
    if (cached) {
      setNonMusicNotice(null);
      setIsPlaying(false);
      setCurrentTime('0:00');
      setDuration('0:00');
      pendingSingleConsumeRef.current = null;
      await runWithStepperPacing(Promise.resolve(cached));
      return;
    }

    const predictAbortCtrl = new AbortController();
    trackEvent('single_analysis_start', { genre, is_guest: !user });
    let hubConsumePromise = null;
    if (useUnifiedEconomy) {
      if (!user) {
        let usedGuest = false;
        try {
          usedGuest = localStorage.getItem('kkiri_guest_single_used_v1') === '1';
        } catch { /* ignore */ }
        if (usedGuest) {
          toast.info(
            isEn
              ? 'Your free guest single-track analysis is complete. Sign in for 10 daily analyses, 1 AI Mastering, and 1 Deep Coach free every day.'
              : '비로그인 무료 1곡 분석이 완료되었습니다. 로그인 시 매일 10회 · AI 마스터링 1회 · Deep Coach 1회가 무료 제공됩니다.',
          );
          onOpenAuth?.();
          return;
        }
        pendingSingleConsumeRef.current = { active: true, isUser: false };
      } else {
        const singleRemaining = hubEconomy?.daily_pass?.single_remaining;
        if (!isHubAdmin && typeof singleRemaining === 'number' && singleRemaining <= 0) {
          toast.error(
            isEn
              ? `You've used all ${hubEconomy?.daily_pass?.single_limit ?? 10} free single-track analyses today. Resets at 00:00 KST.`
              : `오늘 1곡 기본 분석 한도(${hubEconomy?.daily_pass?.single_limit ?? 10}회)를 모두 사용했습니다. 내일 0시(KST)에 리셋됩니다.`,
          );
          return;
        }
        setLoading(true);
        setLoadingStep(0);
        pendingSingleConsumeRef.current = { active: true, isUser: true };
        hubConsumePromise = consumeFeature('single_analysis').catch((err) => {
          predictAbortCtrl.abort();
          throw err;
        });
      }
    } else if (paywallActive && freeCredits <= 0) {
      toast.info(
        isEn
          ? 'Free daily analysis limit reached. Sign in free for daily passes, or try again after 00:00 KST.'
          : '오늘 무료 분석 횟수를 모두 사용했습니다. 무료 로그인으로 일일 무료 이용권을 받거나 내일 0시(KST) 이후 다시 이용해 주세요.'
      );
      if (onOpenAuth) onOpenAuth();
      return;
    }

    setNonMusicNotice(null);
    setIsPlaying(false);
    setCurrentTime('0:00');
    setDuration('0:00');

    const formData = new FormData();
    formData.append('file', file);
    formData.append('genre', genre);
    formData.append('explicit', explicit);

    const headers = {};
    const deviceId = getOrCreateKkiriDeviceId();
    if (deviceId) {
      headers['X-KKIRI-Device'] = deviceId;
    }
    if (useUnifiedEconomy && hubConsumePromise) {
      let consumedSingle = null;
      try {
        consumedSingle = await hubConsumePromise;
      } catch (err) {
        pendingSingleConsumeRef.current = null;
        setLoading(false);
        toast.error(err?.message || '오늘 1곡 기본 분석 한도를 확인해 주세요.');
        return;
      }
      headers['X-KKIRI-Hub-Consumed'] = '1';
      if (consumedSingle?.delegation_token) {
        headers['X-KKIRI-Hub-Token'] = consumedSingle.delegation_token;
      }
    }
    if (supabase && user) {
      try {
        const accessToken = await getFreshAccessToken();
        if (accessToken) {
          headers.Authorization = `Bearer ${accessToken}`;
        }
      } catch { /* ignore auth lookup errors */ }
    }
    const fetchOptions = {
      method: 'POST',
      body: formData,
      headers,
      signal: predictAbortCtrl.signal,
    };

    trackFunnel('single', 'start');
    const fetchPromise = fetch(`${API_BASE_URL}/api/predict`, fetchOptions)
      .then(async (res) => {
        if (res.status === 413) {
          return {
            status: 'error',
            detail: isEn
              ? 'Audio file is too large (max 80MB). Convert to MP3 and try again!'
              : '음원 파일 용량이 너무 큽니다(최대 80MB). MP3 포맷으로 가볍게 변환 후 다시 시도해 주세요!',
          };
        }
        if (res.status === 503) {
          const errData = await res.json().catch(() => ({}));
          return {
            status: 'error',
            detail: errData?.detail || KKIRI_BUSY_MSG,
          };
        }
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          return {
            status: 'error',
            detail:
              errData?.detail ||
              errData?.message ||
              (isEn ? `Server error (${res.status})` : `서버 응답 오류 (${res.status})`),
          };
        }
        return res.json();
      })
      .then((data) => {
        if (data?.status === 'success') {
          setCachedPrediction(cacheKey, data);
          const dailyReward = data?.daily_analysis_reward;
          if (!useUnifiedEconomy && dailyReward && typeof dailyReward === 'object') {
            if (dailyReward.tokens !== undefined && dailyReward.tokens !== null) {
              onSyncShellTokens?.(dailyReward.tokens);
            }
            if (dailyReward.awarded) {
              onAnalysisShellReward?.(dailyReward);
            }
          }
        }
        return data;
      })
      .catch((err) => {
        if (err?.name === 'AbortError') return null;
        throw err;
      });

    try {
      await runWithStepperPacing(fetchPromise);
    } catch (err) {
      pendingSingleConsumeRef.current = null;
      setLoading(false);
      toast.error(err?.message || '오늘 1곡 기본 분석 한도를 확인해 주세요.');
    }
  };

  // ④ 컴팩트 인포그래픽 「🖼️ 리포트 카드 (PNG)」 지연 로드(Lazy Chunk) 렌더링 & 즉시 저장
  const handleDownloadReportCard = async () => {
    if (!result || cardExporting) return;
    setCardExporting(true);
    try {
      const { exportSingleAnalysisReportCard } = await import('../utils/reportCardCanvas');
      await exportSingleAnalysisReportCard({
        result,
        lang,
        hitProbPercent,
        detectedGenreStr,
        genreConf,
        tierTheme,
        doctorImps: buildDoctorSummaryLines(result, lang).slice(0, 3),
      });
    } catch {
      toast.error(isEn ? 'An error occurred while generating the report card image.' : '리포트 카드 이미지 생성 중 오류가 발생했습니다.');
    } finally {
      setCardExporting(false);
    }
  };

  const getScoreValue = (res) => {
    if (!res) return 0;
    if (res.dual_scores?.genre_score !== undefined) return Math.round(res.dual_scores.genre_score);
    if (res.dual_brain?.final_hit_score !== undefined) return Math.round(res.dual_brain.final_hit_score);
    if (res.probabilities?.tier_2 !== undefined) return Math.round(res.probabilities.tier_2 * 100);
    return 70;
  };

  const getTierTheme = (tier) => {
    if (tier === 2) {
      return {
        badge: isEn ? 'Chart-Ready Hit Potential' : '차트인 유력 (Hit Potential)',
        color: '#1ed760',
        comment: isEn
          ? 'Strong commercial punch and sonic texture. Recommended as a priority title track.'
          : '대중적 타격감과 사운드 질감이 뛰어납니다. 타이틀곡 선정 및 적극적인 투자를 권장합니다.',
      };
    }
    if (tier === 1) {
      return {
        badge: isEn ? 'Promising Commercial Track' : '상업 발매 유망 (Promising Track)',
        color: '#8b5cf6',
        comment: isEn
          ? 'Distinct sonic character with solid specs. Fine-tune with the mix prescriptions below to level up.'
          : '뚜렷한 장르적 색채와 준수한 스펙을 갖춘 트랙입니다. 아래 처방전으로 디테일을 다듬으면 완성도가 급상승합니다.',
      };
    }
    return {
      badge: isEn ? 'Mix Rebuild Recommended (Demo Stage)' : '사운드 리빌딩 권장 (Demo Stage)',
      color: '#a1a1aa',
      comment: isEn
        ? 'Currently sits outside commercial chart benchmarks. Check [AI Sound Doctor] below for priority fixes.'
        : '현재 상업 차트 기준과 다소 편차가 있습니다. 아래 [AI 사운드 닥터]에서 시급한 보강 처방전을 확인하세요.',
    };
  };

  const hitProbPercent = getScoreValue(result);
  const detectedGenreStr = (result?.detected_genre || result?.genre || 'k-pop').toUpperCase();
  const genreConf = result?.genre_confidence || 92;
  const tierTheme = result ? getTierTheme(result.prediction_tier) : null;
  const activeSteps = isEn ? STEPPER_STEPS_EN : STEPPER_STEPS;
  const activeGenres = isEn ? GENRE_LIST_EN : GENRE_LIST;
  const doctorImprovements = result ? buildDoctorSummaryLines(result, lang) : [];
  const doctorGoodSummary = result ? buildDoctorGoodSummary(result, lang) : null;
  const exactLangDeepCoach = result?.deep_coach_by_lang?.[lang] || null;
  const activeDeepCoach = exactLangDeepCoach || result?.deep_coach || null;
  const coaching = activeDeepCoach?.coaching || null;
  const detectedCoachLang =
    activeDeepCoach?.lang ||
    (/[가-힣]/.test(String(coaching?.headline || '')) ? 'ko' : 'en');
  const coachLangMismatch = Boolean(
    coaching && !result?.is_sample && !exactLangDeepCoach && detectedCoachLang !== lang,
  );
  const isChartReadyTrack = Boolean(doctorGoodSummary && doctorImprovements.length === 0);
  const rawFeedbackList = Array.isArray(result?.feedback) ? result.feedback : [];
  const nonGoodFeedbackItems = rawFeedbackList.filter((it) => it && it.status !== 'good');
  const isGentlePolishTrack =
    !isChartReadyTrack &&
    nonGoodFeedbackItems.length > 0 &&
    nonGoodFeedbackItems.every((it) => it.status === 'tip');
  const effectiveCoachMode =
    coaching?.coaching_mode || (isChartReadyTrack ? 'keep_and_shine' : isGentlePolishTrack ? 'polish' : 'fix');
  const deepCoachTagLabels = {
    KILLING_PART: isEn ? 'KILLING PART' : '킬링 파트',
    MIX_BOTTLENECK: isEn ? 'MIX BOTTLENECK' : '믹싱 병목',
    ARRANGEMENT_TIP: isEn ? 'ARRANGEMENT TIP' : '편곡 팁',
  };
  const triggerReattachAudio = () => {
    reattachIntentRef.current = 'play_only';
    reattachFileInputRef.current?.click();
  };
  const isBuiltInSample = Boolean(result?.is_sample);
  const guardSampleHandoff = () => {
    if (isBuiltInSample || isSampleFile || result?.is_sample) {
      toast.info('샘플 체험 리포트입니다. 내 음원을 업로드하면 보정·마스터링으로 바로 이어갈 수 있어요!');
      return false;
    }
    return true;
  };
  const firstDoctorItemId = doctorImprovements[0]?.id ?? null;
  const doctorAutoExpandKey = result
    ? `${result.file_name || ''}|${result.highlight_offset ?? ''}|${firstDoctorItemId || ''}`
    : '';
  useEffect(() => {
    if (!doctorAutoExpandKey) {
      setExpandedDoctorId(null);
      return;
    }
    if (hubEmbedded && firstDoctorItemId) {
      setExpandedDoctorId(firstDoctorItemId);
    }
  }, [hubEmbedded, doctorAutoExpandKey, firstDoctorItemId]);

  // =====================================================================
  // [로딩 화면] 4단계 라이브 파이프라인 스테퍼
  // =====================================================================
  if (loading) {
    const loadingPct = Math.min(
      95,
      Math.round(6 + 89 * (1 - Math.exp(-loadingElapsedSec / 11)))
    );
    const elapsedWholeSec = Math.floor(loadingElapsedSec);
    const isExtendedWait = loadingElapsedSec >= 25;

    if (hubEmbedded) {
      return (
        <div className="w-full">
          <div className="w-full rounded-2xl border border-white/[0.08] bg-[#121216] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-7">
            <div className="flex flex-col gap-4 border-b border-white/[0.08] pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-[#1ed760]/35 bg-[#0d0d11]">
                  <img
                    src="/kkiri-loading.webp"
                    alt="KKIRI"
                    className="h-12 w-12 object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono-code rounded-md border border-[#1ed760]/35 bg-[#0d2918] px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                      STEP 0{loadingStep + 1} / 0{activeSteps.length}
                    </span>
                    {file?.name && (
                      <span className="truncate text-[12px] text-zinc-400">
                        {file.name}
                      </span>
                    )}
                  </div>
                  <h3 className="mt-1.5 text-[16px] font-extrabold tracking-tight text-zinc-100 sm:text-[17px]">
                    {activeSteps[loadingStep]}
                  </h3>
                  <p className="mt-0.5 text-[12.5px] text-zinc-400">
                    좌뇌(차트 스펙 분석 엔진)와 우뇌(청각 딥러닝 엔진)가 하이라이트 구간을 정밀 분석 중입니다.
                  </p>
                </div>
              </div>
              <div className="font-mono-code shrink-0 text-right">
                <div className="text-[18px] font-extrabold leading-none text-[#4ade80]">
                  {loadingPct}%
                </div>
                <div className="mt-1 text-[11px] text-zinc-400">
                  경과 {elapsedWholeSec}초
                </div>
              </div>
            </div>

            <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[#0d0d11]">
              <div
                className="h-full rounded-full bg-[#1ed760] shadow-[0_0_12px_rgba(30,215,96,0.35)] transition-[width] duration-300 ease-out"
                style={{ width: `${loadingPct}%` }}
              />
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 md:grid-cols-2">
              {activeSteps.map((msg, idx) => {
                const isDone = loadingStep > idx;
                const isActive = loadingStep === idx;
                return (
                  <div
                    key={idx}
                    className={`flex items-start gap-3 rounded-xl border px-4 py-3.5 transition ${
                      isActive
                        ? 'border-[#1ed760]/45 bg-[#0d2918]/75'
                        : isDone
                          ? 'border-[#1ed760]/20 bg-[#0d0d11]'
                          : 'border-white/[0.06] bg-[#0d0d11]/70 opacity-60'
                    }`}
                  >
                    <span
                      className={`font-mono-code mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[11px] font-bold ${
                        isActive
                          ? 'bg-[#1ed760] text-[#04150a]'
                          : isDone
                            ? 'border border-[#1ed760]/40 bg-[#0d2918] text-[#4ade80]'
                            : 'border border-white/[0.1] bg-[#16161d] text-zinc-400'
                      }`}
                    >
                      0{idx + 1}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        {isActive ? (
                          <span className="font-mono-code inline-flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#4ade80]">
                            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1ed760]" />
                            RUNNING
                          </span>
                        ) : (
                          <span className="font-mono-code text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                            {isDone ? 'DONE' : 'QUEUED'}
                          </span>
                        )}
                      </div>
                      <p
                        className={`mt-1 text-[12.5px] font-medium leading-snug ${
                          isActive || isDone ? 'text-zinc-100' : 'text-zinc-400'
                        }`}
                      >
                        {msg}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            {showSlowNotice && (
              <div className="mt-4 rounded-xl border border-white/[0.08] bg-[#0d0d11] px-4 py-3 text-[12.5px] leading-relaxed text-zinc-300">
                <strong className="font-semibold text-zinc-100">
                  {isExtendedWait
                    ? '서버가 예열 중이거나 대용량 음원을 정밀 스캔하고 있습니다.'
                    : '48kHz 정밀 음향 계측과 딥러닝 청취 분석을 진행 중입니다.'}
                </strong>
                <span className="ml-1.5 text-zinc-400">
                  {isExtendedWait
                    ? '최대 1분 정도 걸릴 수 있으니 창을 닫지 말고 잠시만 기다려 주세요.'
                    : '보통 15~25초 정도 소요되며, 완료되면 리포트가 자동으로 열립니다.'}
                </span>
              </div>
            )}

            <div className="mt-4 border-t border-white/[0.06] pt-3.5 text-[11.5px] text-zinc-400">
              <span className="font-semibold text-[#4ade80]">Zero-Retention</span> · 분석 직후 음원 즉시 파기 · AI 학습 미사용
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="app-stage-container">
        <div className="glass-panel loading-studio-card">
          <div className="kkiri-loading-stage">
            <img src="/kkiri-loading.webp" alt="KKIRI" />
          </div>
          <h3 className="loading-dynamic-title">{activeSteps[loadingStep]}</h3>
          <p className="loading-sub-desc">
            {isEn
              ? `Dual-Brain Engines (Chart Structure AI & Deep Audio AI) are scanning your highlight (${loadingPct}% · ${elapsedWholeSec}s).`
              : `좌뇌(차트 스펙 분석 엔진)와 우뇌(청각 딥러닝 엔진)가 하이라이트 구간을 정밀 분석 중입니다 (${loadingPct}% · ${elapsedWholeSec}초)`}
          </p>
          <div className="loading-step-bar">
            <div
              className="loading-step-fill"
              style={{ width: `${loadingPct}%` }}
            />
          </div>

          <div className="stepper-checklist" style={{ marginTop: '16px' }}>
            {activeSteps.map((msg, idx) => (
              <div
                key={idx}
                className={`stepper-item ${loadingStep === idx ? 'active' : loadingStep > idx ? 'done' : ''}`}
              >
                {loadingStep > idx ? '✓ ' : loadingStep === idx ? '● ' : '○ '}
                {msg}
              </div>
            ))}
          </div>

          {showSlowNotice && (
            <div
              style={{
                marginTop: '16px',
                padding: '11px 14px',
                borderRadius: '10px',
                background: 'rgba(56, 189, 248, 0.1)',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                fontSize: '12.5px',
                color: '#bae6fd',
                lineHeight: 1.55,
              }}
            >
              <strong>
                {isEn
                  ? isExtendedWait
                    ? 'The AI server is warming up or scanning a large audio file.'
                    : 'Running 48kHz audio metering and deep-learning listening analysis.'
                  : isExtendedWait
                    ? '서버가 예열 중이거나 대용량 음원을 정밀 스캔하고 있습니다.'
                    : '48kHz 정밀 음향 계측과 딥러닝 청취 분석을 진행 중입니다.'}
              </strong>
              <br />
              <span style={{ color: '#94a3b8' }}>
                {isEn
                  ? isExtendedWait
                    ? 'This can take up to 1 minute — please keep this tab open.'
                    : 'Usually takes 15–25 seconds; your report will open automatically.'
                  : isExtendedWait
                    ? '최대 1분 정도 걸릴 수 있으니 창을 닫지 말고 잠시만 기다려 주세요.'
                    : '보통 15~25초 정도 소요되며, 완료되면 리포트가 자동으로 열립니다.'}
              </span>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =====================================================================
  // [STEP 1] 첫 화면: 미니멀 스튜디오 업로드 라운지
  // =====================================================================
  if (viewStep === 'input') {
    const pinnedCompareEntry = pinnedCompareEntryId
      ? history.find((h) => String(h.id) === String(pinnedCompareEntryId))
      : null;

    if (hubEmbedded) {
      return (
        <div className="app-stage-container">
          <input
            type="file"
            ref={fileInputRef}
            accept="audio/*,.mp3,.wav,.m4a,.flac"
            style={{ display: 'none' }}
            onChange={(e) => handleFileChange(e.target.files[0])}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
            {/* Left 7 Cols: Main Track Scan Workbench */}
            <section className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-6 lg:col-span-7">
              {nonMusicNotice && (
                <div className="mb-4 flex flex-col items-center gap-2.5 rounded-xl border border-violet-500/40 bg-[#171422] p-4 text-center">
                  <div className="kkiri-holo-avatar">
                    <img src="/icon-192.png" alt="KKIRI" />
                    <span className="kkiri-live-dot" />
                  </div>
                  <div className="text-[14px] font-extrabold leading-snug text-white">
                    {nonMusicNotice.title}
                  </div>
                  <div className="max-w-[440px] text-[12px] leading-relaxed text-zinc-300">
                    {nonMusicNotice.message}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setNonMusicNotice(null);
                      fileInputRef.current?.click();
                    }}
                    className="mt-1 cursor-pointer rounded-full border border-[#1ed760]/55 bg-[#1ed760]/15 px-4 py-1.5 text-[12px] font-bold text-[#4ade80] transition hover:bg-[#1ed760]/25"
                  >
                    {isEn ? 'Select Another Audio Track' : '다른 음악 파일 선택하기'}
                  </button>
                </div>
              )}

              {/* Header */}
              <div className="border-b border-white/[0.07] pb-4">
                <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-white sm:text-[18px]">
                  {isEn ? 'Upload a track to analyze' : '분석할 음원을 올려주세요'}
                </h2>
                <p className="mt-1 text-[12.5px] leading-snug text-zinc-400">
                  {isEn
                    ? 'Chart competitiveness and mixing prescriptions via 48kHz precision metering.'
                    : '차트 경쟁력과 믹싱 처방을 48kHz 정밀 계측으로 바로 분석합니다.'}
                </p>
              </div>

              {/* Revision Compare Banner */}
              {pinnedCompareEntry?.data && (() => {
                const prevScore = extractMetrics(pinnedCompareEntry.data).overall;
                return (
                  <div className="pinned-compare-banner mt-4">
                    <div className="pinned-compare-left">
                      <span style={{ fontSize: '11px', fontWeight: 850, color: '#1ed760' }}>
                        {isEn ? 'REVISION COMPARE MODE' : '수정본 성장 비교 대기 중'}
                      </span>
                      <span
                        style={{
                          fontSize: '12px',
                          fontWeight: 700,
                          color: '#ffffff',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {isEn
                          ? `Next upload compares vs. "${pinnedCompareEntry.data.file_name}" (${prevScore} pts)`
                          : `다음에 올릴 곡을 "${pinnedCompareEntry.data.file_name}" (${prevScore}점)과 바로 비교합니다`}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="pinned-compare-clear-btn"
                      onClick={() => setPinnedCompareEntryId(null)}
                    >
                      {isEn ? 'Cancel ✕' : '해제 ✕'}
                    </button>
                  </div>
                );
              })()}

              {/* Dot-Grid Dropzone / WaveSurfer Pre-Listen */}
              <div
                className={`relative mt-4 flex flex-1 flex-col justify-center overflow-hidden rounded-xl border border-dashed transition ${
                  file
                    ? 'border-[#1ed760]/45 bg-[#0e0e13] p-4'
                    : 'cursor-pointer border-[#1ed760]/35 bg-[#0d0d11] hover:border-[#1ed760]/75 hover:bg-[#0f1310]'
                }`}
                onClick={() => {
                  if (!file) fileInputRef.current?.click();
                }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  handleFileChange(e.dataTransfer.files[0]);
                }}
              >
                {!file && (
                  <>
                    <div
                      className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:20px_20px]"
                      aria-hidden="true"
                    />
                    <div
                      className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-[radial-gradient(ellipse_at_top,rgba(30,215,96,0.14),transparent_70%)]"
                      aria-hidden="true"
                    />
                  </>
                )}

                {file ? (
                  <div className="relative z-10" onClick={(e) => e.stopPropagation()}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex min-w-0 max-w-full items-center gap-2 rounded-full border border-[#1ed760]/40 bg-[#0d2918] px-3 py-1 text-[12.5px] font-bold text-[#4ade80]">
                        <FileAudio className="h-3.5 w-3.5 shrink-0" />
                        <span className="truncate">{file.name}</span>
                      </div>
                      <button
                        type="button"
                        className="cursor-pointer rounded-lg border border-white/12 bg-[#18181f] px-3 py-1.5 text-[11.5px] font-semibold text-zinc-200 transition hover:border-white/25 hover:text-white"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        {isEn ? 'Change File' : '다른 음원 변경'}
                      </button>
                    </div>

                    {audioUrl && (
                      <div className="mt-3 rounded-lg border border-white/[0.07] bg-[#131319] p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-[11px] font-bold tracking-wide text-[#1ed760]">
                            {isEn ? 'Synced with Bottom Player' : '하단 플레이어 파형 연동'}
                          </span>
                          <div className="flex items-center gap-2.5">
                            <span className="font-mono-code text-[11px] tabular-nums text-zinc-400">
                              {effectiveCurrentTime} / {effectiveDuration}
                            </span>
                            <button
                              type="button"
                              onClick={togglePlay}
                              className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11.5px] font-bold transition ${
                                effectiveIsPlaying
                                  ? 'border-[#1ed760]/55 bg-[#1ed760]/15 text-[#4ade80]'
                                  : 'border-white/14 bg-[#1d1d24] text-zinc-100 hover:border-white/25'
                              }`}
                            >
                              {effectiveIsPlaying
                                ? isEn ? 'Pause' : '일시정지'
                                : isEn ? '▶ Preview' : '▶ 미리 듣기'}
                            </button>
                          </div>
                        </div>
                        <div ref={waveformRef} className="waveform-container" />
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="relative z-10 flex min-h-[270px] flex-col items-center justify-center px-4 py-10 text-center sm:min-h-[300px]">
                    <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-xl border border-[#1ed760]/35 bg-[#0d2918] shadow-[0_0_24px_rgba(30,215,96,0.18)]">
                      <svg
                        width="24"
                        height="24"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="#1ed760"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <line x1="4" y1="10" x2="4" y2="14" />
                        <line x1="8" y1="6" x2="8" y2="18" />
                        <line x1="12" y1="3" x2="12" y2="21" />
                        <line x1="16" y1="7" x2="16" y2="17" />
                        <line x1="20" y1="10" x2="20" y2="14" />
                      </svg>
                    </div>
                    <div className="text-[15px] font-extrabold tracking-[-0.01em] text-white sm:text-[16px]">
                      <span className="sm:hidden">
                        {isEn ? 'Tap to select an audio track' : '탭하여 분석할 음원 선택'}
                      </span>
                      <span className="hidden sm:inline">
                        {isEn
                          ? 'Select an audio file or drag & drop here'
                          : '분석할 음원 선택 또는 끌어다 놓기'}
                      </span>
                    </div>
                    <p className="mt-2 text-[12px] text-zinc-400">
                      {isEn
                        ? 'MP3 · WAV · M4A · FLAC · Max 6 min (80MB)'
                        : 'MP3 · WAV · M4A · FLAC · 최대 6분 (80MB)'}
                    </p>
                    <button
                      type="button"
                      disabled={sampleLoading || loading}
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleTrySampleTrack();
                      }}
                      className="mt-3.5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-[#1ed760]/45 bg-[#1ed760]/12 px-3.5 py-2 text-[12px] font-bold text-[#4ade80] transition hover:border-[#1ed760]/75 hover:bg-[#1ed760]/20 disabled:cursor-wait disabled:opacity-60"
                    >
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>
                        {sampleLoading
                          ? isEn ? 'Loading sample report...' : '샘플 리포트 여는 중...'
                          : isEn ? 'Try with Sample Track (3s Report)' : '샘플 곡으로 먼저 체험하기'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* 2-Column Metadata Controls */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1.5 block text-[11.5px] font-semibold text-zinc-400">
                    {isEn ? 'Track Title (Optional)' : '곡 제목 (선택)'}
                  </label>
                  <input
                    type="text"
                    className="w-full rounded-lg border border-white/[0.1] bg-[#0e0e13] px-3 py-2.5 text-[13px] text-white outline-none transition placeholder:text-zinc-500 focus:border-[#1ed760]/60"
                    maxLength={80}
                    value={songTitle}
                    onChange={(e) => setSongTitle(e.target.value)}
                    placeholder={
                      isEn ? 'Uses filename if left blank' : '미입력 시 업로드 파일명 사용'
                    }
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[11.5px] font-semibold text-zinc-400">
                    {isEn ? 'Target Release Genre' : '타겟 발매 장르'}
                  </label>
                  <select
                    className="w-full cursor-pointer rounded-lg border border-white/[0.1] bg-[#0e0e13] px-3 py-2.5 text-[13px] text-white outline-none transition focus:border-[#1ed760]/60"
                    value={genre}
                    onChange={(e) => setGenre(e.target.value)}
                  >
                    {activeGenres.map((g) => (
                      <option key={g.value} value={g.value}>
                        {g.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {busyError && (
                <div className="mt-4">
                  <KkiriBusyBanner
                    context="single"
                    actionLabel="다시 분석 시도"
                    onAction={handleAnalyze}
                  />
                </div>
              )}

              {/* Bottom Action Bar */}
              <div className="mt-auto flex flex-col gap-3 border-t border-white/[0.07] pt-4 sm:flex-row sm:items-center sm:justify-between">
                <button
                  type="button"
                  onClick={handleAnalyze}
                  className="order-1 inline-flex w-full shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-xl bg-[#1ed760] px-5 py-3 text-[13.5px] font-extrabold text-[#04150a] shadow-[0_0_24px_rgba(30,215,96,0.25)] transition hover:bg-[#34e272] sm:order-2 sm:w-auto sm:py-2.5"
                >
                  <span>{isEn ? 'Start Track Analysis →' : '곡 정밀 분석 시작 →'}</span>
                </button>
                <div className="order-2 min-w-0 text-center text-[11.5px] leading-relaxed text-zinc-400 sm:order-1 sm:text-left">
                  <div>
                    {user ? (
                      <>
                        오늘 무료{' '}
                        <strong className="font-mono-code text-[#4ade80]">
                          {hubEconomy?.daily_pass?.single_remaining ?? 10}/{hubEconomy?.daily_pass?.single_limit ?? 10}회
                        </strong>
                      </>
                    ) : (
                      '비로그인 1회 체험 · 로그인 시 일 10회'
                    )}
                    {' · '}
                    <span className="font-semibold text-zinc-300">Zero-Retention</span>
                    {' · '}
                    {isEn ? 'Auto-deleted after scan' : '분석 직후 즉시 파기'}
                  </div>
                </div>
              </div>

              {/* Mobile-Only Compact Recent Tracks (below CTA) */}
              {history.length > 0 && (
                <div className="mt-4 space-y-2 border-t border-white/[0.07] pt-3.5 lg:hidden">
                  <div className="flex items-center justify-between text-[11.5px] font-bold text-zinc-300">
                    <span>{isEn ? 'Recent Analyzed Tracks' : '최근 분석 곡'}</span>
                    {onOpenMyPageTracks && (
                      <button
                        type="button"
                        onClick={onOpenMyPageTracks}
                        className="cursor-pointer text-[#7dd3fc]"
                      >
                        {isEn
                          ? `All (${history.length}/${MAX_HISTORY_ITEMS}) →`
                          : `전체 관리 (${history.length}/${MAX_HISTORY_ITEMS}) →`}
                      </button>
                    )}
                  </div>
                  {history.slice(0, 4).map((item) => {
                    const score = extractMetrics(item.data).overall;
                    const badgeColor =
                      item.data.prediction_tier === 2
                        ? '#1ed760'
                        : item.data.prediction_tier === 1
                          ? '#4ade80'
                          : '#a1a1aa';
                    return (
                      <div
                        key={item.id}
                        onClick={() => openSavedReportEntry(item)}
                        className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#0e0e13] px-3 py-2"
                      >
                        <div className="min-w-0">
                          <div className="truncate text-[12px] font-bold text-zinc-100">
                            {item.data.file_name}
                          </div>
                          <div className="text-[10.5px] text-zinc-400">
                            {(item.data.detected_genre || item.data.genre || 'POP').toUpperCase()} · {item.dateLabel || item.timestamp}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            className="cursor-pointer rounded-md border border-white/[0.12] bg-[#191920] px-2 py-0.5 text-[10.5px] font-semibold text-zinc-300"
                            onClick={(e) => {
                              e.stopPropagation();
                              setPinnedCompareEntryId(item.id);
                              window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                          >
                            {isEn ? 'Compare' : '비교'}
                          </button>
                          <span
                            className="font-mono-code rounded-full px-2 py-0.5 text-[11px] font-bold"
                            style={{
                              color: badgeColor,
                              border: `1px solid ${badgeColor}55`,
                              background: `${badgeColor}15`,
                            }}
                          >
                            {isEn ? `${score}pt` : `${score}점`}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right 5 Cols (Desktop Only): Report Preview + Real Recent Tracks */}
            <aside className="hidden flex-col gap-4 lg:col-span-5 lg:flex">
              {/* Preview Card */}
              <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[13px] font-extrabold text-white">
                    {isEn ? 'Analysis Report Preview' : '분석 리포트 미리보기'}
                  </span>
                </div>

                <div className="mt-3 rounded-xl border border-white/[0.07] bg-[#0d0d11] p-3.5">
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <div className="font-mono-code text-[10px] font-semibold tracking-wider text-zinc-500">
                        RELEASE SCORE
                      </div>
                      <div className="mt-1 flex items-baseline gap-1.5">
                        <span className="font-mono-code text-[26px] font-extrabold leading-none text-white">
                          84
                        </span>
                        <span className="text-[12px] font-bold text-zinc-400">
                          {isEn ? 'pts' : '점'}
                        </span>
                        <span className="font-mono-code ml-1 rounded-full border border-[#1ed760]/35 bg-[#0d2918] px-2 py-0.5 text-[10px] font-bold text-[#4ade80]">
                          +8.6
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="rounded-lg border border-white/[0.07] bg-[#141419] px-2 py-1 text-right">
                        <div className="font-mono-code text-[11.5px] font-extrabold leading-tight text-white">
                          -10.1 LUFS
                        </div>
                        <div className="text-[9.5px] text-zinc-500">
                          {isEn ? 'Loudness' : '음압 체급'}
                        </div>
                      </div>
                      <div className="rounded-lg border border-[#1ed760]/20 bg-[#0d1c13] px-2 py-1 text-right">
                        <div className="font-mono-code text-[11.5px] font-extrabold leading-tight text-[#4ade80]">
                          -1.0 dBTP
                        </div>
                        <div className="text-[9.5px] text-zinc-400">
                          {isEn ? 'Clip-safe' : '피크 안전'}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex items-center gap-2.5">
                    <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                      <div className="h-full w-[70%] bg-[#1ed760]" />
                      <div className="h-full w-[30%] bg-[#1ed760]/35" />
                    </div>
                    <span className="shrink-0 text-[10.5px] font-semibold text-zinc-400">
                      {isEn ? 'Sound 70 · Struct 30' : '음향 70% · 구조 30%'}
                    </span>
                  </div>
                </div>

                {/* Actionable Feedback Prescription Preview */}
                <div className="mt-2.5 rounded-xl border border-white/[0.07] bg-[#0d0d11] p-3">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="font-mono-code text-[10px] font-bold tracking-wider text-zinc-500">
                      {isEn ? 'PRESCRIPTION SAMPLE' : '실제 리포트 피드백 예시'}
                    </span>
                    <span className="text-[10px] font-medium text-zinc-500">
                      {isEn ? 'Band · Timeline' : '대역 진단 · 구간 처방'}
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-amber-400/20 bg-amber-500/[0.06] px-2.5 py-1.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 rounded border border-amber-400/35 bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-extrabold text-amber-300">
                          {isEn ? 'Fix' : '보완'}
                        </span>
                        <span className="truncate text-[11.5px] font-semibold text-zinc-200">
                          {isEn ? '250Hz low-mid mud · trim -2.5dB' : '250Hz 중저역 먹먹함 · -2.5dB 정리'}
                        </span>
                      </div>
                      <span className="font-mono-code shrink-0 text-[10.5px] font-extrabold text-[#4ade80]">
                        +4{isEn ? 'pt' : '점'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-[#1ed760]/20 bg-[#0d2918]/45 px-2.5 py-1.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="shrink-0 rounded border border-[#1ed760]/35 bg-[#0d2918] px-1.5 py-0.5 text-[9.5px] font-extrabold text-[#4ade80]">
                          {isEn ? 'Good' : '양호'}
                        </span>
                        <span className="truncate text-[11.5px] font-semibold text-zinc-200">
                          {isEn ? 'Vocal clarity & commercial loudness met' : '보컬 선명도 · 상업 음압 체급 통과'}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#141419] px-2.5 py-1.5">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="font-mono-code shrink-0 rounded border border-sky-400/30 bg-sky-500/10 px-1.5 py-0.5 text-[9.5px] font-bold text-sky-300">
                          0:48
                        </span>
                        <span className="truncate text-[11.5px] font-semibold text-zinc-200">
                          {isEn ? 'Chorus drop · boost vocal 2.8kHz presence' : '후렴 진입 · 보컬 2.8kHz 존재감 보강'}
                        </span>
                      </div>
                      <span className="shrink-0 text-[10px] font-semibold text-zinc-500">
                        {isEn ? 'Coach' : '딥코치'}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Real Recent Tracks Card */}
              <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="text-[13px] font-extrabold text-white">
                      {isEn ? 'Recent Tracks' : '최근 분석 곡'}
                    </span>
                    {!user && (
                      <span className="text-[10.5px] font-medium text-zinc-500">
                        {isEn ? '· Browser' : '· 브라우저 기록'}
                      </span>
                    )}
                  </div>
                  {onOpenMyPageTracks ? (
                    <button
                      type="button"
                      onClick={onOpenMyPageTracks}
                      className="shrink-0 cursor-pointer text-[11.5px] font-bold text-[#7dd3fc] hover:text-[#bae6fd]"
                    >
                      {isEn
                        ? `Manage (${history.length}/${MAX_HISTORY_ITEMS}) →`
                        : `전체 관리 (${history.length}/${MAX_HISTORY_ITEMS}) →`}
                    </button>
                  ) : history.length > 0 ? (
                    <button
                      type="button"
                      onClick={clearHistory}
                      className="shrink-0 cursor-pointer text-[11px] font-semibold text-zinc-500 hover:text-zinc-300"
                    >
                      {isEn ? 'Clear' : '비우기'}
                    </button>
                  ) : null}
                </div>

                {history.length > 0 ? (
                  <div className="mt-2.5 flex flex-col gap-1.5">
                    {history.slice(0, 2).map((item) => {
                      const score = extractMetrics(item.data).overall;
                      const badgeColor =
                        item.data.prediction_tier === 2
                          ? '#1ed760'
                          : item.data.prediction_tier === 1
                            ? '#4ade80'
                            : '#a1a1aa';
                      return (
                        <div
                          key={item.id}
                          onClick={() => openSavedReportEntry(item)}
                          className="group flex cursor-pointer items-center justify-between gap-2.5 rounded-xl border border-white/[0.07] bg-[#0e0e13] px-3 py-2 transition hover:border-[#1ed760]/40 hover:bg-[#131715]"
                        >
                          <div className="min-w-0">
                            <div className="truncate text-[12.5px] font-bold text-zinc-100 group-hover:text-white">
                              {item.data.file_name}
                            </div>
                            <div className="mt-0.5 text-[10.5px] text-zinc-400">
                              {(item.data.detected_genre || item.data.genre || 'POP').toUpperCase()} · {item.dateLabel || item.timestamp}
                            </div>
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              className="cursor-pointer rounded-md border border-white/[0.1] bg-[#18181f] px-2 py-1 text-[10.5px] font-semibold text-zinc-300 transition hover:border-[#1ed760]/40 hover:text-[#4ade80]"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPinnedCompareEntryId(item.id);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                              }}
                            >
                              {isEn ? 'Compare' : '수정본 비교'}
                            </button>
                            <span
                              className="font-mono-code rounded-full px-2.5 py-0.5 text-[11.5px] font-extrabold"
                              style={{
                                color: badgeColor,
                                border: `1px solid ${badgeColor}55`,
                                background: `${badgeColor}15`,
                              }}
                            >
                              {isEn ? `${score}pt →` : `${score}점 →`}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="mt-2.5 rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d11] px-3.5 py-4 text-center text-[12px] leading-relaxed text-zinc-400">
                    {isEn
                      ? 'No tracks analyzed yet. Once you scan your first track, recent reports and revision comparisons will appear here.'
                      : '아직 분석한 곡이 없습니다. 첫 음원을 분석하면 최근 리포트 열람과 수정본 성장 비교가 이곳에 표시됩니다.'}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>
      );
    }

    return (
      <div className="app-stage-container">
        <section className="glass-panel lounge-card">
          {nonMusicNotice && (
            <div
              style={{
                marginBottom: '16px',
                padding: '16px',
                borderRadius: '14px',
                background: 'linear-gradient(135deg, rgba(16, 20, 32, 0.96) 0%, rgba(28, 18, 42, 0.94) 100%)',
                border: '1px solid rgba(139, 92, 246, 0.45)',
                boxShadow: '0 8px 26px rgba(0, 0, 0, 0.35)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                textAlign: 'center',
                gap: '10px',
              }}
            >
              <div className="kkiri-holo-avatar">
                <img src="/icon-192.png" alt="KKIRI" />
                <span className="kkiri-live-dot" />
              </div>
              <div style={{ fontSize: '14.5px', fontWeight: 900, color: '#ffffff', lineHeight: 1.45 }}>
                {nonMusicNotice.title}
              </div>
              <div style={{ fontSize: '12.5px', color: '#d4d4d8', lineHeight: 1.55, maxWidth: '460px' }}>
                {nonMusicNotice.message}
              </div>
              <button
                type="button"
                onClick={() => {
                  setNonMusicNotice(null);
                  fileInputRef.current?.click();
                }}
                style={{
                  marginTop: '4px',
                  padding: '9px 16px',
                  borderRadius: '999px',
                  border: '1px solid rgba(30, 215, 96, 0.6)',
                  background: 'rgba(30, 215, 96, 0.16)',
                  color: '#1ed760',
                  fontSize: '12.5px',
                  fontWeight: 850,
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Select Another Audio Track' : '다른 음악 파일 선택하기'}
              </button>
            </div>
          )}

          <div className="lounge-header">
            <h2 className="lounge-title">
              {isEn ? 'Upload a track to analyze' : '분석할 음원을 올려주세요'}
            </h2>
            <p className="lounge-subtitle">
              {isEn
                ? 'Get instant chart potential scores and mixing prescriptions.'
                : '차트 경쟁력과 믹싱 처방을 바로 분석합니다.'}
            </p>
          </div>

          <input
            type="file"
            ref={fileInputRef}
            accept="audio/*,.mp3,.wav,.m4a"
            style={{ display: 'none' }}
            onChange={(e) => handleFileChange(e.target.files[0])}
          />

          {/* 수정본 비교 대기 배너 */}
          {(() => {
            const pinnedCompareEntry = pinnedCompareEntryId
              ? history.find((h) => String(h.id) === String(pinnedCompareEntryId))
              : null;
            if (!pinnedCompareEntry?.data) return null;
            const prevScore = extractMetrics(pinnedCompareEntry.data).overall;
            return (
              <div className="pinned-compare-banner">
                <div className="pinned-compare-left">
                  <span style={{ fontSize: '11px', fontWeight: 850, color: '#1ed760' }}>
                    {isEn ? 'REVISION COMPARE MODE' : '수정본 성장 비교 대기 중'}
                  </span>
                  <span
                    style={{
                      fontSize: '12px',
                      fontWeight: 700,
                      color: '#ffffff',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {isEn
                      ? `Next upload compares vs. "${pinnedCompareEntry.data.file_name}" (${prevScore} pts)`
                      : `다음에 올릴 곡을 "${pinnedCompareEntry.data.file_name}" (${prevScore}점)과 바로 비교합니다`}
                  </span>
                </div>
                <button
                  type="button"
                  className="pinned-compare-clear-btn"
                  onClick={() => setPinnedCompareEntryId(null)}
                >
                  {isEn ? 'Cancel ✕' : '해제 ✕'}
                </button>
              </div>
            );
          })()}

          {/* 음원 업로드 + 미리듣기 파형 일체형 카드 */}
          <div
            className={`lounge-dropzone ${file ? 'has-file' : ''}`}
            onClick={() => {
              if (!file) fileInputRef.current?.click();
            }}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFileChange(e.dataTransfer.files[0]);
            }}
          >
            {file ? (
              <div onClick={(e) => e.stopPropagation()}>
                <div className="lounge-dropzone-file-bar">
                  <div className="selected-file-pill">✓ {file.name}</div>
                  <button
                    type="button"
                    className="change-file-btn"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {isEn ? 'Change File' : '다른 음원 변경'}
                  </button>
                </div>

                {audioUrl && (
                  <div className="lounge-dropzone-waveform">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#1ed760', letterSpacing: '0.03em' }}>
                        {hubEmbedded ? '하단 플레이어 파형 연동' : 'PRE-LISTEN STUDIO WAVEFORM'}
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                        <span style={{ fontSize: '11px', color: '#a1a1aa', fontVariantNumeric: 'tabular-nums' }}>
                          {effectiveCurrentTime} / {effectiveDuration}
                        </span>
                        {hubEmbedded && (
                          <button
                            type="button"
                            onClick={togglePlay}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '5px',
                              padding: '5px 12px',
                              borderRadius: '8px',
                              border: effectiveIsPlaying
                                ? '1px solid rgba(30, 215, 96, 0.55)'
                                : '1px solid rgba(255, 255, 255, 0.14)',
                              background: effectiveIsPlaying ? 'rgba(30, 215, 96, 0.14)' : '#18181b',
                              color: effectiveIsPlaying ? '#1ed760' : '#f4f4f5',
                              fontSize: '11.5px',
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {effectiveIsPlaying ? '일시정지' : '▶ 미리 듣기'}
                          </button>
                        )}
                      </div>
                    </div>
                    <div ref={waveformRef} className="waveform-container" />
                    {!hubEmbedded && (
                      <button
                        type="button"
                        className="analyze-btn"
                        style={{ marginTop: '8px', marginBottom: 0, padding: '9px', fontSize: '12.5px' }}
                        onClick={togglePlay}
                      >
                        {isPlaying
                          ? (isEn ? '⏸ Pause' : '⏸ 일시정지 (Pause)')
                          : (isEn ? '▶ Pre-Listen Waveform' : '▶ 분석 전 음원 파형 미리 들어보기')}
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="bounce-pulse-ring">
                  <span className="eq-bar"></span>
                  <span className="eq-bar"></span>
                  <span className="eq-bar"></span>
                  <span className="eq-bar"></span>
                  <span className="eq-bar"></span>
                </div>
                <div className="dropzone-main-text">
                  <span className="sm:hidden">
                    {isEn ? 'Tap to select audio (.mp3 / .wav)' : '분석할 음원(.mp3 / .wav) 파일 선택'}
                  </span>
                  <span className="hidden sm:inline">
                    {isEn
                      ? 'Select an audio file (.mp3 / .wav) or drag & drop here'
                      : '분석할 음원(.mp3 / .wav) 선택 또는 끌어다 놓기'}
                  </span>
                </div>
                <div className="dropzone-sub-text">
                  {isEn
                    ? 'Max 6 min · 80MB (.mp3, .wav, .m4a, .flac)'
                    : '최대 6분 · 80MB 이하 (.mp3, .wav, .m4a, .flac)'}
                </div>
                <button
                  type="button"
                  disabled={sampleLoading || loading}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleTrySampleTrack();
                  }}
                  style={{
                    marginTop: '12px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: '6px',
                    padding: '8px 14px',
                    borderRadius: '12px',
                    border: '1px solid rgba(30, 215, 96, 0.45)',
                    background: 'rgba(30, 215, 96, 0.12)',
                    color: '#4ade80',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: sampleLoading || loading ? 'wait' : 'pointer',
                    opacity: sampleLoading || loading ? 0.6 : 1,
                  }}
                >
                  <Sparkles size={14} />
                  <span>
                    {sampleLoading
                      ? isEn ? 'Loading sample report...' : '샘플 리포트 여는 중...'
                      : isEn ? 'Try with Sample Track (3s Report)' : '샘플 곡으로 먼저 체험하기'}
                  </span>
                </button>
              </>
            )}
          </div>

          {/* 곡 제목 (선택 입력 · 미입력 시 파일명 사용) */}
          <div style={{ marginBottom: '10px' }}>
            <label className="control-label">
              {isEn ? 'Track Title (Optional)' : '곡 제목 (선택)'}
            </label>
            <input
              type="text"
              className="custom-select"
              style={{ cursor: 'text' }}
              maxLength={80}
              value={songTitle}
              onChange={(e) => setSongTitle(e.target.value)}
              placeholder={
                isEn
                  ? 'Leave blank to use the uploaded filename'
                  : '비워두면 업로드한 파일명이 리포트 제목이 됩니다'
              }
            />
          </div>

          {/* 타겟 발매 장르 (AI 자동 감지 기본) */}
          <div style={{ marginBottom: '12px' }}>
            <label className="control-label">
              {isEn ? 'Target Release Genre' : '타겟 발매 장르'}
            </label>
            <select
              className="custom-select"
              value={genre}
              onChange={(e) => setGenre(e.target.value)}
            >
              {activeGenres.map((g) => (
                <option key={g.value} value={g.value}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>

          {busyError && (
            <div style={{ marginBottom: '12px' }}>
              <KkiriBusyBanner
                context="single"
                actionLabel="다시 분석 시도"
                onAction={handleAnalyze}
              />
            </div>
          )}

          <button className="analyze-btn" onClick={handleAnalyze}>
            {isEn ? 'Start Track Analysis' : '곡 정밀 분석 시작'}
          </button>

          {hubEmbedded && (
            <div style={{ marginTop: '6px', fontSize: '11.5px', color: '#a1a1aa', textAlign: 'center' }}>
              {user ? (
                <>
                  오늘 무료 1곡 분석 잔여{' '}
                  <strong style={{ color: '#1ed760' }}>
                    {hubEconomy?.daily_pass?.single_remaining ?? 10} / {hubEconomy?.daily_pass?.single_limit ?? 10}회
                  </strong>
                  {singleMissionCompleted
                    ? ' · 오늘 분석 조개 +1 적립 완료 (내일 0시 리셋)'
                    : ' · 완료 시 AI 마스터링 +1회 & 조개 +1 적립'}
                </>
              ) : (
                '비로그인 무료 체험 1회 제공 · 로그인 시 매일 10회 + 마스터링·Deep Coach 무료'
              )}
            </div>
          )}

          <div
            style={{
              marginTop: '8px',
              fontSize: '12px',
              color: '#a1a1aa',
              textAlign: 'center',
              lineHeight: 1.45,
            }}
          >
            <span style={{ color: '#4ade80', fontWeight: 700 }}>
              {isEn ? 'Zero-Retention' : 'Zero-Retention'}
            </span>
            {' · '}
            {isEn
              ? 'Deleted right after analysis · Never used for AI training'
              : '분석 직후 음원 즉시 파기 · AI 학습 미사용'}
          </div>

          <div
            className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3"
            aria-label={isEn ? 'What you get from analysis' : '분석으로 확인하는 항목'}
          >
            <div className="rounded-xl border border-white/[0.08] bg-[#141419] px-3 py-2.5">
              <div className="text-[12px] font-extrabold text-zinc-100">
                {isEn ? 'Release Readiness' : '발매 완성도 점수'}
              </div>
              <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-400">
                {isEn
                  ? 'RELEASE SCORE · Sound 70% + Structure 30%'
                  : 'RELEASE SCORE · 음향 70% + 곡 구조 30%'}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#141419] px-3 py-2.5">
              <div className="text-[12px] font-extrabold text-zinc-100">
                {isEn ? '48kHz Sound Check' : '48kHz 사운드 안전 진단'}
              </div>
              <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-400">
                {isEn
                  ? 'Volume, clip safety & vocal balance'
                  : '볼륨 체급 · 소리 깨짐(피크) · 보컬 묻힘 검진'}
              </div>
            </div>
            <div className="rounded-xl border border-white/[0.08] bg-[#141419] px-3 py-2.5">
              <div className="text-[12px] font-extrabold text-zinc-100">
                {isEn ? 'AI Sound Doctor' : 'AI 사운드 닥터 처방'}
              </div>
              <div className="mt-0.5 text-[11.5px] leading-snug text-zinc-400">
                {isEn
                  ? 'Exact band-by-band fix guide'
                  : '어느 대역을 어떻게 고칠지 맞춤 가이드 제시'}
              </div>
            </div>
          </div>

          {/* 최근 분석 아카이브 (최신 5곡 + 마이페이지 전체 관리 바로가기) */}
          {history.length > 0 && (
            <div style={{ marginTop: '16px', paddingTop: '12px', borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', fontSize: '12px', fontWeight: 800 }}>
                <span>
                  {isEn ? 'Recent Tracks (Click to Open)' : '최근 분석 트랙 (클릭 시 열기)'}
                  {!user && (
                    <span style={{ marginLeft: '6px', fontSize: '11px', fontWeight: 600, color: '#a1a1aa' }}>
                      {isEn ? '· This browser only' : '· 이 브라우저 기록'}
                    </span>
                  )}
                </span>
                {onOpenMyPageTracks ? (
                  <button
                    type="button"
                    style={{ background: 'none', border: 'none', color: '#7dd3fc', fontSize: '11.5px', fontWeight: 800, cursor: 'pointer' }}
                    onClick={onOpenMyPageTracks}
                  >
                    {isEn ? `Manage All (${history.length}/${MAX_HISTORY_ITEMS}) →` : `전체 관리 (${history.length}/${MAX_HISTORY_ITEMS}) →`}
                  </button>
                ) : (
                  <button type="button" style={{ background: 'none', border: 'none', color: '#71717a', fontSize: '11px', cursor: 'pointer' }} onClick={clearHistory}>
                    {isEn ? 'Clear' : '비우기'}
                  </button>
                )}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {history.slice(0, 5).map((item) => {
                  const score = extractMetrics(item.data).overall;
                  const badgeColor =
                    item.data.prediction_tier === 2 ? '#1ed760' : item.data.prediction_tier === 1 ? '#4ade80' : '#a1a1aa';

                  return (
                    <div
                      key={item.id}
                      className="recent-track-row"
                      onClick={() => openSavedReportEntry(item)}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontSize: '12.5px',
                            fontWeight: 700,
                            color: '#fff',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {item.data.file_name}
                        </div>
                        <div style={{ fontSize: '10.5px', color: '#a1a1aa' }}>
                          {(item.data.detected_genre || item.data.genre || 'POP').toUpperCase()} · {item.dateLabel || item.timestamp}
                        </div>
                      </div>
                      <div className="recent-track-actions">
                        <button
                          type="button"
                          className="recent-compare-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            setPinnedCompareEntryId(item.id);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                        >
                          {isEn ? 'Revise' : '수정본 비교'}
                        </button>
                        <div
                          style={{
                            color: badgeColor,
                            border: `1px solid ${badgeColor}55`,
                            background: `${badgeColor}15`,
                            padding: '3px 9px',
                            borderRadius: '999px',
                            fontSize: '12px',
                            fontWeight: 800,
                          }}
                        >
                          {isEn ? `${score} pts →` : `${score}점 →`}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      </div>
    );
  }

  // =====================================================================
  // [STEP 2] 전용 결과 리포트 화면 (Wavesurfer + 원형 게이지 + 3단 탭 + PNG 포토카드)
  // =====================================================================
  const splitPrescriptionSteps = (raw) => {
    const text = String(raw || '').trim();
    if (!text) return [];
    const parts = text
      .split(/\s*→\s*(?=\d+\)\s*)/)
      .map((s) => s.trim())
      .filter(Boolean);
    return parts.length > 1 ? parts : [text];
  };

  const splitAuditProducerMove = (raw) => {
    const text = String(raw || '').trim();
    const m = text.match(/^(.*?)\s*→\s*(프로듀서\s*제안|Producer\s*Move)\s*:\s*(.+)$/s);
    if (!m) return { body: text, moveLabel: '', move: '' };
    return { body: m[1].trim(), moveLabel: m[2].trim(), move: m[3].trim() };
  };

  const coachTimelineItems = [];
  if (coaching) {
    const rawNotes = Array.isArray(coaching.timecode_notes) ? coaching.timecode_notes : [];
    rawNotes.forEach((note, idx) => {
      coachTimelineItems.push({
        key: `note:${idx}`,
        kind: 'note',
        time_label: note.time_label,
        song_sec: note.song_sec,
        tag: String(note.tag || ''),
        tagLabel: deepCoachTagLabels[note.tag] || note.tag,
        section_label: note.section_label || (isEn ? `Section ${idx + 1}` : `구간 ${idx + 1}`),
        measured_fact: note.measured_fact || '',
        comment: note.comment || '',
        action_fix: note.action_fix || '',
        actionLabel:
          note.tag === 'KILLING_PART' || effectiveCoachMode === 'keep_and_shine'
            ? (isEn ? 'Pro Tip' : '활용 팁')
            : (isEn ? 'Prescription' : '즉시 처방'),
        ear_check: note.ear_check || '',
      });
    });
    if (coaching.producer_directing?.title) {
      coachTimelineItems.push({
        key: 'director',
        kind: 'director',
        time_label: coaching.producer_directing.time_label || '★',
        song_sec: coaching.producer_directing.song_sec,
        tag: 'DIRECTOR',
        tagLabel: isEn ? 'Producer Tip' : '한 끗 디렉팅',
        section_label: coaching.producer_directing.title,
        measured_fact: isEn ? 'Beyond the meters · Ear directing' : '수치 너머 청음 디렉팅',
        comment: coaching.producer_directing.observation || '',
        action_fix: coaching.producer_directing.studio_move || '',
        actionLabel: isEn ? 'Studio Move' : '스튜디오 적용',
        ear_check: '',
      });
    }
  }

  const deepCoachHasTimecodeNotes =
    Boolean(coaching) &&
    Array.isArray(coaching.timecode_notes) &&
    coaching.timecode_notes.length > 0;
  const hasReleaseAction = Boolean(coaching?.release_action);
  const activeCoachSubTab = (() => {
    if (hubEmbedded) {
      if (coachSubTab === 'release' && hasReleaseAction) return 'release';
      if (coachSubTab === 'audit' || coachTimelineItems.length === 0) return 'audit';
      return 'notes';
    }
    return coachSubTab === 'audit' || !deepCoachHasTimecodeNotes ? 'audit' : 'notes';
  })();

  const defaultCoachItem =
    coachTimelineItems.find((it) => it.tag === 'MIX_BOTTLENECK') || coachTimelineItems[0] || null;
  const activeCoachItemIdx = (() => {
    if (!coachTimelineItems.length) return -1;
    if (selectedCoachNoteKey) {
      const found = coachTimelineItems.findIndex((it) => it.key === selectedCoachNoteKey);
      if (found >= 0) return found;
    }
    return defaultCoachItem ? coachTimelineItems.findIndex((it) => it.key === defaultCoachItem.key) : 0;
  })();
  const activeCoachItem =
    activeCoachItemIdx >= 0 ? coachTimelineItems[activeCoachItemIdx] : null;

  const getCoachTagBadgeClass = (tag) => {
    if (tag === 'MIX_BOTTLENECK') {
      return 'border-amber-400/35 bg-amber-500/12 text-amber-200';
    }
    if (tag === 'KILLING_PART' || tag === 'DIRECTOR') {
      return 'border-[#1ed760]/35 bg-[#1ed760]/12 text-[#4ade80]';
    }
    return 'border-white/[0.12] bg-white/[0.05] text-zinc-300';
  };

  const handleSelectCoachItem = (item) => {
    if (!item) return;
    setSelectedCoachNoteKey(item.key);
    if (audioUrl && Number.isFinite(Number(item.song_sec))) {
      seekToSecond(item.song_sec);
    }
  };

  const deepCoachSubtabToggle = hubEmbedded ? (
    <div
      className="inline-flex shrink-0 flex-wrap items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0d0d11] p-1"
      role="tablist"
    >
      <button
        type="button"
        role="tab"
        aria-selected={activeCoachSubTab === 'notes'}
        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[12px] font-bold whitespace-nowrap transition-colors ${
          activeCoachSubTab === 'notes'
            ? 'border-[#1ed760]/45 bg-[#0d2918] text-white'
            : 'border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
        }`}
        onClick={() => setCoachSubTab('notes')}
      >
        {isEn
          ? `Fixes (${coachTimelineItems.length})`
          : `구간별 처방 (${coachTimelineItems.length})`}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeCoachSubTab === 'audit'}
        className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[12px] font-bold whitespace-nowrap transition-colors ${
          activeCoachSubTab === 'audit'
            ? 'border-[#1ed760]/45 bg-[#0d2918] text-white'
            : 'border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
        }`}
        onClick={() => setCoachSubTab('audit')}
      >
        {isEn ? '3-Axis Audit' : '3축 청음'}
      </button>
      {hasReleaseAction && (
        <button
          type="button"
          role="tab"
          aria-selected={activeCoachSubTab === 'release'}
          className={`cursor-pointer rounded-lg border px-3 py-1.5 text-[12px] font-bold whitespace-nowrap transition-colors ${
            activeCoachSubTab === 'release'
              ? 'border-[#1ed760]/45 bg-[#0d2918] text-white'
              : 'border-transparent text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
          }`}
          onClick={() => setCoachSubTab('release')}
        >
          {isEn ? 'Release · Shorts' : '출고 · 숏폼'}
        </button>
      )}
    </div>
  ) : (
    <div className="deep-coach-subtabs" role="tablist">
      <button
        type="button"
        role="tab"
        aria-selected={activeCoachSubTab === 'notes'}
        className={`deep-coach-subtab-btn ${activeCoachSubTab === 'notes' ? 'active' : ''}`}
        onClick={() => setCoachSubTab('notes')}
      >
        {isEn ? 'Timeline Notes' : '구간 노트'}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={activeCoachSubTab === 'audit'}
        className={`deep-coach-subtab-btn ${activeCoachSubTab === 'audit' ? 'active' : ''}`}
        onClick={() => setCoachSubTab('audit')}
      >
        {isEn ? '3-Axis Audit' : '3축 정밀 청음'}
      </button>
    </div>
  );

  const deepCoachDirectorCard = coaching?.producer_directing?.title ? (
    <div className="deep-coach-director-card">
      <div className="deep-coach-director-top">
        <span className="deep-coach-director-badge">
          {isEn
            ? 'PRODUCER DIRECTING · BEYOND THE NUMBERS'
            : '프로듀서 청음 디렉팅 · 수치 너머의 한 끗'}
        </span>
        {coaching.producer_directing.time_label && (
          <button
            type="button"
            className="deep-coach-jump-btn"
            onClick={() => audioUrl && seekToSecond(coaching.producer_directing.song_sec)}
            disabled={!audioUrl}
            title={audioUrl ? (isEn ? 'Jump to moment' : '해당 구간으로 이동') : ''}
          >
            ▶ {coaching.producer_directing.time_label}
          </button>
        )}
      </div>
      <div className="deep-coach-director-title">{coaching.producer_directing.title}</div>
      {coaching.producer_directing.observation && (
        <div className="deep-coach-director-obs">{coaching.producer_directing.observation}</div>
      )}
      {coaching.producer_directing.studio_move && (
        <div className="deep-coach-director-move">
          <strong>{isEn ? '→ Studio Move: ' : '→ 스튜디오 적용: '}</strong>
          <span>{coaching.producer_directing.studio_move}</span>
        </div>
      )}
    </div>
  ) : null;

  const deepCoachReleaseCard = coaching?.release_action ? (
    <div className="deep-coach-release-box">
      <div>
        <strong style={{ color: '#4ade80' }}>
          {isEn ? 'Mastering Target:' : '마스터링 타겟:'}{' '}
        </strong>
        <span>{coaching.release_action.mastering_target}</span>
      </div>
      <div>
        <strong style={{ color: '#38bdf8' }}>
          {isEn ? '15s Short-Form Cut:' : '15초 숏폼 공략:'}{' '}
        </strong>
        <span>{coaching.release_action.shortform_cut_strategy}</span>
      </div>
    </div>
  ) : null;

  const deepCoachReportNode = coaching ? (
    hubEmbedded ? (
      <div className="deep-coach-report-card">
        {/* Top Row: Badge + 3-Tab Switcher */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <span className="deep-coach-badge verified">
              {isEn ? 'DEEP COACH · FULL-TRACK' : 'DEEP COACH · 전곡 정밀 청취 완료'}
            </span>
            <span className="deep-coach-meta-pill">
              {isEn ? 'UP TO 4M' : '최대 4분 전곡'}
            </span>
          </div>
          {deepCoachSubtabToggle}
        </div>

        {coachLangMismatch && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            <span>
              {isEn
                ? 'This report was generated in Korean.'
                : '이 정밀 청음 리포트는 영어로 생성되었습니다.'}
            </span>
            <button
              type="button"
              onClick={handleRequestDeepCoach}
              disabled={deepCoachLoading}
              className="cursor-pointer rounded-lg border border-amber-300/45 bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-100 transition hover:bg-amber-400/30 disabled:opacity-50"
            >
              {isEn ? 'Regenerate in English' : '한국어로 다시 생성'}
            </button>
          </div>
        )}

        {/* Quiet 1-line headline */}
        <div className="rounded-xl border border-white/[0.07] border-l-2 border-l-[#1ed760] bg-[#0d0d11] px-4 py-2.5 text-[13px] font-semibold leading-snug text-zinc-100">
          {coaching.headline}
        </div>

        {/* TAB 1: 4:8 Timeline Master-Detail Focus View */}
        {activeCoachSubTab === 'notes' && activeCoachItem && (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
            {/* Left 4 Cols: Compact Timeline Toc */}
            <div className="flex flex-col gap-1.5 lg:col-span-4">
              <div className="mb-0.5 px-1 text-[11px] font-semibold text-zinc-500">
                {isEn
                  ? 'Select a moment (click to audition)'
                  : '확인할 구간 선택 (클릭 시 구간 재생)'}
              </div>
              {coachTimelineItems.map((item) => {
                const isSelected = item.key === activeCoachItem.key;
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => handleSelectCoachItem(item)}
                    className={`flex w-full cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left transition ${
                      isSelected
                        ? 'border-[#1ed760]/55 bg-[#0d2918]/80 text-white'
                        : 'border-white/[0.07] bg-[#0d0d11] text-zinc-400 hover:border-white/[0.16] hover:bg-[#14141a] hover:text-zinc-200'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className={`font-mono-code shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                          isSelected
                            ? 'bg-[#1ed760] text-[#04150a]'
                            : 'bg-[#181820] text-zinc-300'
                        }`}
                      >
                        {item.time_label}
                      </span>
                      <span className="truncate text-[12.5px] font-bold">
                        {item.section_label}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${getCoachTagBadgeClass(item.tag)}`}
                    >
                      {item.tagLabel}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Right 8 Cols: Single Focused Section Card */}
            <div className="flex flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#0d0d11] p-5 lg:col-span-8">
              <div className="space-y-4">
                {/* Detail Header */}
                <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-white/[0.06] pb-3.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    {Number.isFinite(Number(activeCoachItem.song_sec)) && (
                      <button
                        type="button"
                        className="deep-coach-jump-btn"
                        onClick={() => audioUrl && seekToSecond(activeCoachItem.song_sec)}
                        disabled={!audioUrl}
                        title={audioUrl ? (isEn ? 'Jump to timestamp' : '해당 구간으로 이동') : ''}
                      >
                        ▶ {activeCoachItem.time_label}
                      </button>
                    )}
                    <span
                      className={`rounded-md border px-2 py-0.5 text-[10.5px] font-bold ${getCoachTagBadgeClass(activeCoachItem.tag)}`}
                    >
                      {activeCoachItem.tagLabel}
                    </span>
                    <h4 className="text-[15px] font-extrabold text-white">
                      {activeCoachItem.section_label}
                    </h4>
                  </div>
                  {activeCoachItem.measured_fact && (
                    <span className="font-mono-code rounded-md border border-white/[0.1] bg-[#15151c] px-2.5 py-1 text-[11px] font-semibold text-zinc-300">
                      {activeCoachItem.measured_fact}
                    </span>
                  )}
                </div>

                {/* Audible observation */}
                {activeCoachItem.comment && (
                  <p className="text-[13.5px] leading-relaxed text-zinc-200">
                    {activeCoachItem.comment}
                  </p>
                )}

                {/* Single clean prescription box with line-broken steps */}
                {activeCoachItem.action_fix && (
                  <div className="rounded-xl border border-[#1ed760]/25 bg-[#0b1911] px-4 py-3.5">
                    <div className="mb-1.5 text-[11.5px] font-extrabold text-[#4ade80]">
                      {activeCoachItem.actionLabel}
                    </div>
                    <div className="space-y-1.5 text-[13px] leading-relaxed text-zinc-100">
                      {splitPrescriptionSteps(activeCoachItem.action_fix).map((stepLine, sIdx) => (
                        <div key={sIdx}>{stepLine}</div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Footer: Subtle Ear Check Caption + Prev/Next */}
              <div className="flex flex-col gap-2.5 border-t border-white/[0.06] pt-3 sm:flex-row sm:items-center sm:justify-between">
                {activeCoachItem.ear_check ? (
                  <p className="min-w-0 flex-1 text-[12px] leading-relaxed text-zinc-400">
                    <span className="font-semibold text-zinc-500">
                      {isEn ? 'Ear Check · ' : '귀로 확인 · '}
                    </span>
                    <span>{activeCoachItem.ear_check}</span>
                  </p>
                ) : (
                  <span className="text-[11.5px] text-zinc-500">
                    {isEn
                      ? 'Click the timestamp to audition this moment.'
                      : '타임코드를 누르면 해당 구간을 바로 들어볼 수 있어요.'}
                  </span>
                )}

                {coachTimelineItems.length > 1 && (
                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={activeCoachItemIdx <= 0}
                      onClick={() => handleSelectCoachItem(coachTimelineItems[activeCoachItemIdx - 1])}
                      className="cursor-pointer rounded-lg border border-white/[0.1] bg-[#15151c] px-2.5 py-1 text-[11.5px] font-semibold text-zinc-300 transition hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {isEn ? 'Prev' : '이전'}
                    </button>
                    <span className="font-mono-code px-1 text-[11px] font-semibold text-zinc-400">
                      {activeCoachItemIdx + 1} / {coachTimelineItems.length}
                    </span>
                    <button
                      type="button"
                      disabled={activeCoachItemIdx >= coachTimelineItems.length - 1}
                      onClick={() => handleSelectCoachItem(coachTimelineItems[activeCoachItemIdx + 1])}
                      className="cursor-pointer rounded-lg border border-white/[0.1] bg-[#15151c] px-2.5 py-1 text-[11.5px] font-semibold text-zinc-300 transition hover:border-white/20 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {isEn ? 'Next' : '다음'}
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: 3-Axis Ear Audit */}
        {activeCoachSubTab === 'audit' && coaching.ear_audit && (
          <div className="deep-coach-audit-grid">
            {[
              {
                label: result?.is_instrumental
                  ? (isEn ? 'Lead Sound & Vocal Pocket' : '리드 사운드 · 보컬 포켓 여유도')
                  : (isEn ? 'Vocal Tone & Diction' : '보컬 톤 · 가사 전달력'),
                raw: coaching.ear_audit.vocal_tone_and_diction,
              },
              {
                label: isEn ? 'Arrangement & Groove' : '편곡 · 리듬 그루브',
                raw: coaching.ear_audit.arrangement_and_groove,
              },
              {
                label: isEn ? 'Hook Memorability' : '후렴 각인력 · 훅',
                raw: coaching.ear_audit.hook_memorability,
              },
            ].map((axis) => {
              const parsed = splitAuditProducerMove(axis.raw);
              return (
                <div key={axis.label} className="deep-coach-audit-item flex flex-col justify-between gap-2.5">
                  <div>
                    <div className="deep-coach-audit-label">{axis.label}</div>
                    <div className="deep-coach-audit-text">{parsed.body}</div>
                  </div>
                  {parsed.move && (
                    <div className="border-t border-white/[0.06] pt-2 text-[11.5px] leading-relaxed text-zinc-300">
                      <span className="font-bold text-[#4ade80]">{parsed.moveLabel}: </span>
                      <span>{parsed.move}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* TAB 3: Release & 15s Short-Form Strategy */}
        {activeCoachSubTab === 'release' && coaching.release_action && (
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
            <div className="rounded-xl border border-white/[0.07] bg-[#0d0d11] p-4">
              <div className="mb-1.5 text-[11.5px] font-extrabold text-[#4ade80]">
                {isEn ? 'Mastering Export Target' : '마스터링 출고 타겟'}
              </div>
              <p className="text-[13px] leading-relaxed text-zinc-200">
                {coaching.release_action.mastering_target}
              </p>
            </div>
            <div className="rounded-xl border border-white/[0.07] bg-[#0d0d11] p-4">
              <div className="mb-1.5 text-[11.5px] font-extrabold text-zinc-200">
                {isEn ? '15s Short-Form Cut Strategy' : '15초 숏폼(릴스 · 쇼츠 · 틱톡) 공략'}
              </div>
              <p className="text-[13px] leading-relaxed text-zinc-200">
                {coaching.release_action.shortform_cut_strategy}
              </p>
            </div>
          </div>
        )}

        {onOpenMasterWithTrack && (
          <div className="doctor-report-master-bar">
            <span>
              {isEn ? 'Want KKIRI to apply mastering automatically?' : '직접 수정 대신 바로 마스터링해 볼까요?'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {showAiMixingBeta && onOpenMixingWithTrack && file instanceof File && (
                <button
                  type="button"
                  style={{ background: '#16161d', borderColor: 'rgba(255, 255, 255, 0.14)', color: '#e4e4e7' }}
                  onClick={() => {
                    if (!guardSampleHandoff()) return;
                    onOpenMixingWithTrack({
                      file,
                      highlightOffset: result?.highlight_offset ?? null,
                      fileName: result?.file_name || file.name,
                      masterPreviewId: result?.master_preview_id || '',
                      analysisResult: result,
                      mode: 'polish',
                    });
                  }}
                >
                  {isEn ? '1-Track Polish →' : '처방대로 1트랙 보정 →'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!guardSampleHandoff()) return;
                  onOpenMasterWithTrack(
                    file instanceof File
                      ? {
                          file,
                          highlightOffset: result?.highlight_offset ?? null,
                          fileName: result?.file_name || file.name,
                          masterPreviewId: result?.master_preview_id || '',
                        }
                      : null
                  );
                }}
              >
                {isEn ? 'AI Mastering A/B →' : '마스터링 비교 →'}
              </button>
            </div>
          </div>
        )}
      </div>
    ) : (
      <div className="deep-coach-report-card">
        <div className="deep-coach-report-top">
          <div className="flex flex-wrap items-center gap-2">
            <span className="deep-coach-badge verified">
              {isEn
                ? 'DEEP COACH · FULL-TRACK AUDITIONED'
                : 'DEEP COACH · 전곡 정밀 청취 완료'}
            </span>
            <span className="deep-coach-meta-pill">
              {isEn ? 'FULL-TRACK (UP TO 4M)' : '최대 4분 전곡 청취'}
            </span>
          </div>
        </div>

        {coachLangMismatch && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
            <span>
              {isEn
                ? 'This report was generated in Korean.'
                : '이 정밀 청음 리포트는 영어로 생성되었습니다.'}
            </span>
            <button
              type="button"
              onClick={handleRequestDeepCoach}
              disabled={deepCoachLoading}
              className="cursor-pointer rounded-lg border border-amber-300/45 bg-amber-400/20 px-2.5 py-1 text-[11px] font-bold text-amber-100 transition hover:bg-amber-400/30 disabled:opacity-50"
            >
              {isEn ? 'Regenerate in English' : '한국어로 다시 생성'}
            </button>
          </div>
        )}

        <div className="deep-coach-headline">{coaching.headline}</div>
        {deepCoachDirectorCard}
        {deepCoachSubtabToggle}

        {activeCoachSubTab === 'audit' && coaching.ear_audit && (
          <div className="deep-coach-audit-grid">
            <div className="deep-coach-audit-item">
              <div className="deep-coach-audit-label">
                {result?.is_instrumental
                  ? (isEn ? 'Lead Sound & Vocal Pocket' : '리드 사운드 · 보컬 포켓 여유도')
                  : (isEn ? 'Vocal Tone & Diction' : '보컬 톤 · 가사 전달력')}
              </div>
              <div className="deep-coach-audit-text">{coaching.ear_audit.vocal_tone_and_diction}</div>
            </div>
            <div className="deep-coach-audit-item">
              <div className="deep-coach-audit-label">
                {isEn ? 'Arrangement & Groove' : '편곡 · 리듬 그루브'}
              </div>
              <div className="deep-coach-audit-text">{coaching.ear_audit.arrangement_and_groove}</div>
            </div>
            <div className="deep-coach-audit-item">
              <div className="deep-coach-audit-label">
                {isEn ? 'Hook Memorability' : '후렴 각인력 · 훅'}
              </div>
              <div className="deep-coach-audit-text">{coaching.ear_audit.hook_memorability}</div>
            </div>
          </div>
        )}

        {activeCoachSubTab === 'notes' && deepCoachHasTimecodeNotes && (
          <div className="deep-coach-section">
            <div className="deep-coach-sec-title">
              {isEn ? 'Timecode Ear Notes (Tap to Jump)' : '초 단위 청음 구간 노트 (터치 시 파형 이동)'}
            </div>
            <div className="deep-coach-timecode-list">
              {coaching.timecode_notes.map((note, nIdx) => (
                <div key={nIdx} className="deep-coach-timecode-row">
                  <button
                    type="button"
                    className="deep-coach-jump-btn"
                    onClick={() => audioUrl && seekToSecond(note.song_sec)}
                    disabled={!audioUrl}
                    title={audioUrl ? (isEn ? 'Jump to timestamp' : '해당 구간으로 이동') : ''}
                  >
                    ▶ {note.time_label}
                  </button>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginBottom: '4px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap' }}>
                        <span className={`deep-coach-tag ${String(note.tag || '').toLowerCase()}`} style={{ marginBottom: 0 }}>
                          {deepCoachTagLabels[note.tag] || note.tag}
                        </span>
                        {note.section_label && (
                          <span className="deep-coach-section-pill" style={{ marginBottom: 0 }}>{note.section_label}</span>
                        )}
                      </div>
                      {note.measured_fact && (
                        <span className="deep-coach-rx-fact">{note.measured_fact}</span>
                      )}
                    </div>
                    <div className="deep-coach-note-text">{note.comment}</div>
                    {note.action_fix && (
                      <div className="deep-coach-note-fix">
                        <strong>
                          {note.tag === 'KILLING_PART' || effectiveCoachMode === 'keep_and_shine'
                            ? (isEn ? 'Pro Tip: ' : '활용 팁: ')
                            : (isEn ? 'Prescription: ' : '즉시 처방: ')}
                        </strong>
                        <span>{note.action_fix}</span>
                      </div>
                    )}
                    {note.ear_check && (
                      <div className="deep-coach-rx-check" style={{ marginTop: '6px' }}>
                        <strong>{isEn ? 'Ear Check: ' : '귀로 확인: '}</strong>
                        <span>{note.ear_check}</span>
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {deepCoachReleaseCard}

        {onOpenMasterWithTrack && (
          <div className="doctor-report-master-bar">
            <span>
              {isEn ? 'Want KKIRI to apply mastering automatically?' : '직접 수정 대신 바로 마스터링해 볼까요?'}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              {showAiMixingBeta && onOpenMixingWithTrack && file instanceof File && (
                <button
                  type="button"
                  style={{ background: 'rgba(56, 189, 248, 0.16)', borderColor: 'rgba(56, 189, 248, 0.45)', color: '#7dd3fc' }}
                  onClick={() => {
                    if (!guardSampleHandoff()) return;
                    onOpenMixingWithTrack({
                      file,
                      highlightOffset: result?.highlight_offset ?? null,
                      fileName: result?.file_name || file.name,
                      masterPreviewId: result?.master_preview_id || '',
                      analysisResult: result,
                      mode: 'polish',
                    });
                  }}
                >
                  {isEn ? 'Sound Polish →' : '처방대로 보정 →'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!guardSampleHandoff()) return;
                  onOpenMasterWithTrack(
                    file instanceof File
                      ? {
                          file,
                          highlightOffset: result?.highlight_offset ?? null,
                          fileName: result?.file_name || file.name,
                          masterPreviewId: result?.master_preview_id || '',
                        }
                      : null
                  );
                }}
              >
                {isEn ? 'AI Mastering A/B →' : '마스터링 비교 →'}
              </button>
            </div>
          </div>
        )}
      </div>
    )
  ) : null;

  return (
    <div className="app-stage-container result-dashboard">
      <input
        ref={reattachFileInputRef}
        type="file"
        accept="audio/*,.mp3,.wav,.m4a,.flac,.ogg,.aac"
        style={{ display: 'none' }}
        onChange={handleReattachAudioFile}
      />
      {/* 상단 네비게이션 바 (PDF 대신 리포트 카드 PNG 저장) */}
      <div className="report-nav-header">
        <button
          type="button"
          className="back-to-lounge-btn"
          onClick={() => {
            if (wavesurferRef.current) {
              try { wavesurferRef.current.stop(); } catch { /* ignore */ }
            }
            setNonMusicNotice(null);
            setIsPlaying(false);
            setCurrentTime('0:00');
            setDuration('0:00');
            if (isSampleFile || isBuiltInSample) {
              clearSampleTrackAndReturnToInput();
            } else {
              setViewStep('input');
            }
          }}
        >
          {isEn ? '← Analyze Another Track' : '← 다른 곡 분석하기'}
        </button>

        <button
          type="button"
          className="pdf-export-btn"
          style={{ width: 'auto', marginTop: 0, padding: '8px 14px' }}
          onClick={handleDownloadReportCard}
          disabled={cardExporting}
        >
          {cardExporting
            ? (isEn ? 'Exporting Card...' : '이미지 생성 중...')
            : (isEn ? '↓ Save Report Card (PNG)' : '↓ 리포트 카드 저장 (PNG)')}
        </button>
      </div>

      {/* 히스토리 성장 비교 카드 (AI 자동 매칭 또는 수동 선택) */}
      {(() => {
        if (isSampleFile || isBuiltInSample || result?.is_sample) return null;
        const otherHistoryItems = history.filter((item) => {
          if (!item?.data) return false;
          if (currentEntryId !== null && currentEntryId !== undefined) {
            return String(item.id) !== String(currentEntryId);
          }
          return item.data !== result;
        });
        if (otherHistoryItems.length === 0) return null;

        let activeMatch = null;
        let matchSource = 'auto';
        if (compareTargetId === 'none') {
          activeMatch = null;
        } else if (compareTargetId !== 'auto') {
          const found = otherHistoryItems.find((h) => String(h.id) === String(compareTargetId));
          if (found) {
            activeMatch = { entry: found, matchReason: 'manual' };
            matchSource = 'manual';
          }
        } else {
          activeMatch = findBestPreviousMatch(result, history, currentEntryId);
          matchSource = activeMatch?.matchReason || 'auto';
        }

        const growth = activeMatch?.entry
          ? buildGrowthComparison(result, activeMatch.entry, lang, {
              includeChecklist: matchSource !== 'manual',
            })
          : null;
        const checklist = growth?.revisionChecklist || null;
        const hasRevisionChecklist = Boolean(checklist && checklist.totalCount > 0);
        const selectValue = activeMatch?.entry ? String(activeMatch.entry.id) : 'none';

        const formatOptionLabel = (item) => {
          const m = extractMetrics(item.data);
          const dt = item.dateLabel || item.timestamp || '';
          const nm = String(item.data?.file_name || 'Track').slice(0, 26);
          return `${nm} (${m.overall}${isEn ? 'pts' : '점'}${dt ? ` · ${dt}` : ''})`;
        };

        const renderDeltaText = (val, unit = '', invertGood = false) => {
          if (val === 0) return { text: `±0${unit}`, color: '#7dd3fc' };
          const positive = val > 0;
          const isGood = invertGood ? !positive : positive;
          const sign = positive ? '+' : '';
          return {
            text: `${positive ? '▲' : '▼'} ${sign}${val}${unit}`,
            color: isGood ? '#1ed760' : '#fbbf24',
          };
        };

        if (!growth) {
          return (
            <div className="growth-manual-bar">
              <span style={{ fontSize: '11.5px', fontWeight: 800, color: '#bae6fd', whiteSpace: 'nowrap' }}>
                {isEn ? 'Compare' : '이전 곡 비교'}
              </span>
              <select
                className="growth-compare-select"
                value="none"
                onChange={(e) => setCompareTargetId(e.target.value)}
                aria-label={isEn ? 'Select previous track to compare' : '비교할 이전 분석 곡 선택'}
              >
                <option value="none">
                  {isEn ? 'Select previous track...' : '이전 곡 선택 ▾'}
                </option>
                {otherHistoryItems.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {formatOptionLabel(item)}
                  </option>
                ))}
              </select>
            </div>
          );
        }

        const badgeText =
          matchSource === 'manual'
            ? (isEn ? 'Selected Comparison' : '직접 선택 비교')
            : hasRevisionChecklist
              ? (isEn ? 'v1 → v2 Mix Revision' : 'v1 → v2 리비전 체크')
              : matchSource === 'audio_dna'
                ? (isEn ? 'Audio Skeleton Match' : '오디오 골격 자동 매칭')
                : (isEn ? 'AI Auto Growth Match' : 'AI 이전 버전 자동 감지');

        const deltaClass = growth.overallDelta > 0 ? 'up' : growth.overallDelta < 0 ? 'down' : 'same';
        const overallBadge =
          growth.overallDelta > 0
            ? (isEn ? `▲ +${growth.overallDelta} pts Growth` : `▲ +${growth.overallDelta}점 성장!`)
            : growth.overallDelta < 0
              ? (isEn ? `▼ ${growth.overallDelta} pts vs. Prev` : `▼ ${growth.overallDelta}점 변동`)
              : (isEn ? '±0.0 pts Steady' : '±0.0점 동일 유지');

        const structD = renderDeltaText(growth.structureDelta, isEn ? '' : '점');
        const soundD = renderDeltaText(growth.soundDelta, isEn ? '' : '점');
        const loudUnit = growth.cur.loudnessUnit || 'LUFS';
        const loudD = renderDeltaText(growth.loudnessDelta, loudUnit === 'LUFS' ? ' LU' : 'dB');
        const energyD = renderDeltaText(growth.energyDelta, '%p');

        return (
          <div className="growth-compare-card">
            <div className="growth-compare-head">
              <span className="growth-compare-badge">{badgeText}</span>
              <select
                className="growth-compare-select"
                value={selectValue}
                onChange={(e) => setCompareTargetId(e.target.value)}
                aria-label={isEn ? 'Change comparison track' : '비교 기준 곡 변경'}
              >
                {otherHistoryItems.map((item) => (
                  <option key={item.id} value={String(item.id)}>
                    {isEn ? `vs. ${formatOptionLabel(item)}` : `비교: ${formatOptionLabel(item)}`}
                  </option>
                ))}
                <option value="none">
                  {isEn ? 'Hide comparison (View as new track)' : '비교 끄기 (새 곡으로 보기)'}
                </option>
              </select>
            </div>

            <div className="growth-hero-row">
              <div className="growth-score-trail">
                <span style={{ fontSize: '12px', color: '#a1a1aa', fontWeight: 700 }}>
                  {isEn ? 'RELEASE SCORE' : 'RELEASE SCORE (발매 완성도)'}
                </span>
                <strong style={{ fontSize: '15px', color: '#d4d4d8' }}>
                  {isEn ? `${growth.prev.overall}` : `${growth.prev.overall}점`}
                </strong>
                <span style={{ color: '#71717a', fontWeight: 800 }}>→</span>
                <strong style={{ fontSize: '19px', color: '#ffffff' }}>
                  {isEn ? `${growth.cur.overall} pts` : `${growth.cur.overall}점`}
                </strong>
              </div>
              <span className={`growth-delta-pill ${deltaClass}`}>{overallBadge}</span>
            </div>

            {hasRevisionChecklist ? (
              <div className="growth-revision-box">
                <div className="growth-compact-strip">
                  <span>
                    {isEn ? 'Mix Quality' : '사운드 완성도'}{' '}
                    <strong>{growth.prev.sound} → {growth.cur.sound}</strong>{' '}
                    <span style={{ color: soundD.color }}>({soundD.text})</span>
                  </span>
                  <span style={{ opacity: 0.45 }}>·</span>
                  <span>
                    {isEn ? 'Loudness' : '음압'}{' '}
                    <strong>{growth.prev.loudness} → {growth.cur.loudness} {loudUnit}</strong>
                  </span>
                </div>

                <div className="growth-revision-head">
                  <span className="growth-revision-title">
                    {isEn ? 'Mix Prescription Check' : '직전 처방 해결 리포트'}
                  </span>
                  <span
                    className={`growth-revision-summary ${
                      checklist.remainingCount === 0 ? 'clear' : 'progress'
                    }`}
                  >
                    {checklist.remainingCount === 0
                      ? (isEn ? `All ${checklist.totalCount} fixed ✓` : `${checklist.totalCount}건 모두 해결 ✓`)
                      : (isEn
                          ? `${checklist.resolvedCount}/${checklist.totalCount} Fixed`
                          : `${checklist.totalCount}건 중 ${checklist.resolvedCount}건 해결`)}
                  </span>
                </div>

                <div className="growth-revision-list">
                  {checklist.items.map((item) => {
                    const stateClass = item.solved
                      ? 'solved'
                      : item.improved
                        ? 'improved'
                        : 'pending';
                    const pillText = item.solved
                      ? (isEn ? '✓ Fixed' : '✓ 해결')
                      : item.improved
                        ? (isEn ? '↗ Better' : '↗ 개선중')
                        : (isEn ? 'Left' : '남음');
                    return (
                      <div key={item.id} className={`growth-revision-row ${stateClass}`}>
                        <span className={`growth-revision-pill ${stateClass}`}>{pillText}</span>
                        <div className="growth-revision-copy">
                          <div className="growth-revision-label">{item.label}</div>
                          <div className="growth-revision-detail">{item.detail}</div>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {checklist.remainingCount > 0 ? (
                  <button
                    type="button"
                    className="growth-revision-cta"
                    onClick={() => {
                      setReportTab('doctor');
                      setTimeout(() => {
                        deepCoachSectionRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'center',
                        });
                      }, 80);
                    }}
                  >
                    {isEn
                      ? `Get full-track coaching for remaining ${checklist.remainingCount} · Deep Coach (${useUnifiedEconomy ? (isHubAdmin ? 'ADMIN' : hubDeepCoachCost === 0 ? 'Free Today' : `🐚 ${hubDeepCoachCost}`) : `🐚 ${DEEP_COACH_SHELL_COST}`}) →`
                      : `남은 ${checklist.remainingCount}건 전곡 정밀 청취 코칭 받기 · Deep Coach (${useUnifiedEconomy ? (isHubAdmin ? 'ADMIN' : hubDeepCoachCost === 0 ? '오늘 무료' : `🐚 ${hubDeepCoachCost}`) : `🐚 ${DEEP_COACH_SHELL_COST}`}) →`}
                  </button>
                ) : (
                  <div className="growth-revision-clear-note">
                    {isEn
                      ? 'Every prior mix check passed! Ready for AI Mastering & Cover Art below.'
                      : '직전 믹스 처방을 모두 해결했어요! 이제 AI 마스터링·앨범 커버로 마무리해 보세요.'}
                  </div>
                )}
              </div>
            ) : (
              <>
                <div className="growth-metrics-grid">
                  <div className="growth-metric-box">
                    <span className="growth-metric-label">{isEn ? 'Composition' : '작곡·편곡'}</span>
                    <span className="growth-metric-vals">{growth.prev.structure} → {growth.cur.structure}</span>
                    <span className="growth-metric-delta" style={{ color: structD.color }}>{structD.text}</span>
                  </div>
                  <div className="growth-metric-box">
                    <span className="growth-metric-label">{isEn ? 'Mix Quality' : '사운드 완성도'}</span>
                    <span className="growth-metric-vals">{growth.prev.sound} → {growth.cur.sound}</span>
                    <span className="growth-metric-delta" style={{ color: soundD.color }}>{soundD.text}</span>
                  </div>
                  <div className="growth-metric-box">
                    <span className="growth-metric-label">{isEn ? 'Loudness' : '통합 음압'}</span>
                    <span className="growth-metric-vals">{growth.prev.loudness} → {growth.cur.loudness} {loudUnit}</span>
                    <span className="growth-metric-delta" style={{ color: loudD.color }}>{loudD.text}</span>
                  </div>
                  <div className="growth-metric-box">
                    <span className="growth-metric-label">{isEn ? 'Energy' : '트랙 에너지'}</span>
                    <span className="growth-metric-vals">{growth.prev.energy}% → {growth.cur.energy}%</span>
                    <span className="growth-metric-delta" style={{ color: energyD.color }}>{energyD.text}</span>
                  </div>
                </div>

                <div className="growth-kkiri-note">
                  <div className="kkiri-holo-avatar sm" style={{ flexShrink: 0 }}>
                    <img src="/icon-192.png" alt="KKIRI" />
                  </div>
                  <div>
                    <strong style={{ color: '#c4b5fd', marginRight: '5px' }}>KKIRI:</strong>
                    {growth.kkiriComment}
                  </div>
                </div>
              </>
            )}
          </div>
        );
      })()}

      {/* Top Full-Width DAW Transport & Section Marker Deck */}
      {(audioUrl || result?.viral_hook || result?.timeline) && (
        hubEmbedded ? (
          <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-3.5 sm:px-4 sm:py-3.5">
            {/* Row 1: Prominent Play Button + Full-Width Waveform + Timecode & Hook Cue */}
            <div className="flex items-center gap-3.5">
              {audioUrl ? (
                <button
                  type="button"
                  onClick={togglePlay}
                  aria-label={effectiveIsPlaying ? (isEn ? 'Pause' : '일시정지') : (isEn ? 'Play' : '재생')}
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#1ed760] text-[#04150a] shadow-[0_0_20px_rgba(30,215,96,0.28)] transition hover:scale-[1.03] hover:bg-[#34e272] active:scale-[0.98]"
                >
                  {effectiveIsPlaying ? (
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                      <rect x="3" y="2.5" width="3.5" height="11" rx="1" />
                      <rect x="9.5" y="2.5" width="3.5" height="11" rx="1" />
                    </svg>
                  ) : (
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" className="ml-0.5">
                      <path d="M3.5 2.4a.6.6 0 0 1 .9-.52l9.2 5.6a.6.6 0 0 1 0 1.04l-9.2 5.6A.6.6 0 0 1 3.5 13.6V2.4Z" />
                    </svg>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => (isBuiltInSample ? clearSampleTrackAndReturnToInput() : reattachFileInputRef.current?.click())}
                  aria-label={isBuiltInSample ? (isEn ? 'Upload My Track' : '내 음원 업로드') : (isEn ? 'Link Audio to Play' : '원음 연결')}
                  className="flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-white/[0.14] bg-[#1a1a22] text-zinc-200 transition hover:border-[#1ed760]/55 hover:text-[#4ade80]"
                >
                  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                    <polyline points="17 8 12 3 7 8" />
                    <line x1="12" y1="3" x2="12" y2="15" />
                  </svg>
                </button>
              )}

              <div className="min-w-0 flex-1">
                {audioUrl ? (
                  <div ref={waveformRef} className="waveform-container" />
                ) : (
                  <div className="rounded-xl border border-dashed border-white/[0.1] bg-[#0d0d11] px-3 py-2.5 text-[11.5px] text-zinc-400">
                    {isBuiltInSample
                      ? (isEn
                          ? 'Upload your own track to activate live waveform playback.'
                          : '내 음원을 올리면 파형과 구간 재생이 활성화됩니다.')
                      : (isEn
                          ? 'Saved report — link original audio to play waveform.'
                          : '저장된 기록입니다. 원음 파일을 연결하면 파형 재생이 켜집니다.')}
                  </div>
                )}
              </div>

              <div className="flex shrink-0 flex-col items-end gap-1.5">
                {audioUrl ? (
                  <span className="font-mono-code text-[12px] font-bold text-zinc-100">
                    {effectiveCurrentTime} <span className="font-medium text-zinc-500">/ {effectiveDuration}</span>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="change-file-btn"
                    style={{ whiteSpace: 'nowrap' }}
                    onClick={() => (isBuiltInSample ? clearSampleTrackAndReturnToInput() : reattachFileInputRef.current?.click())}
                  >
                    {isBuiltInSample
                      ? (isEn ? 'Upload Track' : '내 음원 업로드')
                      : (isEn ? 'Link Audio' : '원음 연결')}
                  </button>
                )}
                {result?.viral_hook && (
                  <button
                    type="button"
                    onClick={() =>
                      audioUrl
                        ? seekToSecond(result.viral_hook.start_sec)
                        : !isBuiltInSample && reattachFileInputRef.current?.click()
                    }
                    title={
                      isEn
                        ? 'AI 15s Viral Hook · Click to jump'
                        : 'AI 추천 15초 숏폼 하이라이트 · 클릭 시 즉시 재생'
                    }
                    className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[#1ed760]/35 bg-[#0d2918] px-2.5 py-0.5 font-mono-code text-[11px] font-bold text-[#4ade80] transition hover:border-[#1ed760]/70 hover:bg-[#123820]"
                  >
                    <span>
                      ⚡ {isEn ? '15s Hook' : '숏폼 추천'} {result.viral_hook.label}
                    </span>
                    {result.viral_hook.viral_score && (
                      <span className="text-[#4ade80]/80">· {result.viral_hook.viral_score}%</span>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* Row 2: Integrated DAW Section Marker Rail */}
            {result?.timeline && (
              <div className="mt-2.5 grid grid-cols-2 gap-1.5 border-t border-white/[0.06] pt-2.5 sm:grid-cols-4">
                {result.timeline.map((sec, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => audioUrl && seekToSecond(sec.start_sec)}
                    className={`relative flex items-center justify-between gap-2 overflow-hidden rounded-lg border border-white/[0.07] bg-[#0d0d11] px-2.5 py-1.5 text-left transition ${
                      audioUrl ? 'cursor-pointer hover:border-[#1ed760]/45 hover:bg-[#131715]' : 'cursor-default'
                    }`}
                  >
                    <div className="flex min-w-0 items-baseline gap-1.5">
                      <span className="truncate text-[11px] font-extrabold text-zinc-100">
                        {sec.name.split(' ')[0]}
                      </span>
                      <span className="font-mono-code shrink-0 text-[10px] text-zinc-500">
                        {sec.time_label.split(' ')[0]}
                      </span>
                    </div>
                    <span
                      className="font-mono-code shrink-0 text-[11px] font-extrabold"
                      style={{ color: sec.energy >= 75 ? '#4ade80' : '#a1a1aa' }}
                    >
                      {sec.energy}%
                    </span>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] bg-white/[0.05]">
                      <div
                        className="h-full"
                        style={{
                          width: `${sec.energy}%`,
                          background: sec.energy >= 75 ? '#1ed760' : '#52525b',
                        }}
                      />
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="waveform-player-card">
            {audioUrl ? (
              <div style={{ marginBottom: '8px' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                  <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#1ed760' }}>
                    STUDIO WAVEFORM PLAYER
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '11.5px', color: '#a1a1aa', fontVariantNumeric: 'tabular-nums' }}>
                      {effectiveCurrentTime} / {effectiveDuration}
                    </span>
                  </div>
                </div>
                <div ref={waveformRef} className="waveform-container" />
                <button type="button" className="analyze-btn" style={{ marginTop: '6px', marginBottom: 0, padding: '7px 10px', fontSize: '12px' }} onClick={togglePlay}>
                  {isPlaying
                    ? (isEn ? '⏸ Pause' : '⏸ 일시정지 (Pause)')
                    : (isEn ? '▶ Play Waveform & Highlight' : '▶ 파형 재생 및 하이라이트 들어보기')}
                </button>
              </div>
            ) : (
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '10px',
                  flexWrap: 'wrap',
                  padding: '9px 12px',
                  marginBottom: '10px',
                  borderRadius: '10px',
                  background: 'rgba(255, 255, 255, 0.04)',
                  border: '1px solid rgba(255, 255, 255, 0.09)',
                }}
              >
                <span style={{ fontSize: '11.5px', color: '#a1a1aa', lineHeight: 1.4 }}>
                  {isBuiltInSample
                    ? (isEn
                        ? 'Built-in sample preview (upload your own track for live waveform playback).'
                        : '체험용 샘플 데이터입니다 (내 음원을 업로드하면 파형·구간 재생이 활성화됩니다).')
                    : (isEn
                        ? 'Saved report — link the original audio file to restore waveform & instant jump.'
                        : '저장된 분석 기록입니다. 원음 파일을 연결하면 파형 및 구간 점프 재생이 바로 켜집니다.')}
                </span>
                <button
                  type="button"
                  className="change-file-btn"
                  style={{ whiteSpace: 'nowrap' }}
                  onClick={() => (isBuiltInSample ? clearSampleTrackAndReturnToInput() : reattachFileInputRef.current?.click())}
                >
                  {isBuiltInSample
                    ? (isEn ? 'Upload My Track' : '내 음원 업로드')
                    : (isEn ? 'Link Audio to Play' : '원음 연결 · 바로 재생')}
                </button>
              </div>
            )}

            {result?.viral_hook && (
              <div
                onClick={() => (audioUrl ? seekToSecond(result.viral_hook.start_sec) : (!isBuiltInSample && reattachFileInputRef.current?.click()))}
                style={{
                  padding: '9px 12px', borderRadius: '10px', marginBottom: '10px',
                  background: 'rgba(139, 92, 246, 0.14)',
                  border: '1px solid rgba(139, 92, 246, 0.4)',
                  display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px',
                  cursor: audioUrl || !isBuiltInSample ? 'pointer' : 'default',
                }}
              >
                <div>
                  <div style={{ fontSize: '11px', color: '#c4b5fd', fontWeight: 800 }}>
                    {audioUrl
                      ? (isEn
                          ? 'AI 15s Viral Hook (Reels · TikTok · Shorts) · Click to Jump'
                          : 'AI 추천 15초 숏폼(릴스·틱톡·쇼츠) 킬링파트 · 클릭 시 즉시 재생')
                      : isBuiltInSample
                        ? (isEn
                            ? 'AI 15s Viral Hook (Reels · TikTok · Shorts)'
                            : 'AI 추천 15초 숏폼(릴스·틱톡·쇼츠) 킬링파트')
                        : (isEn
                            ? 'AI 15s Viral Hook (Reels · TikTok · Shorts) · Link audio to play'
                            : 'AI 추천 15초 숏폼(릴스·틱톡·쇼츠) 킬링파트 · 원음 연결 시 즉시 재생')}
                  </div>
                  <div style={{ fontSize: '13.5px', color: '#fff', fontWeight: 800, marginTop: '2px' }}>
                    {result.viral_hook.label}{' '}
                    {result.viral_hook.viral_score && (
                      <span style={{ fontSize: '11.5px', color: '#1ed760', marginLeft: '4px' }}>
                        ({isEn ? `Viral Score ${result.viral_hook.viral_score}%` : `바이럴 타율 ${result.viral_hook.viral_score}%`})
                      </span>
                    )}
                  </div>
                </div>
                {audioUrl ? (
                  <span style={{ fontSize: '11.5px', color: '#1ed760', fontWeight: 800, whiteSpace: 'nowrap', flexShrink: 0 }}>
                    {isEn ? '▶ Jump' : '▶ 구간 점프'}
                  </span>
                ) : !isBuiltInSample ? (
                  <span style={{ fontSize: '11.5px', color: '#c4b5fd', fontWeight: 800, whiteSpace: 'nowrap', flexShrink: 0 }}>
                    {isEn ? 'Link Audio' : '원음 연결'}
                  </span>
                ) : null}
              </div>
            )}

            {result?.timeline && (
              <div>
                <div style={{ fontSize: '11.5px', color: '#a1a1aa', fontWeight: 700, marginBottom: '4px' }}>
                  {audioUrl
                    ? (isEn
                        ? 'Full-Track 4-Section Energy Timeline · Click to Jump'
                        : '전곡 4구간 에너지 빌드업 타임라인 · 클릭 시 즉시 재생')
                    : (isEn
                        ? 'Full-Track 4-Section Energy Timeline'
                        : '전곡 4구간 에너지 빌드업 타임라인')}
                </div>
                <div className="timeline-4col-grid">
                  {result.timeline.map((sec, idx) => (
                    <div
                      key={idx}
                      className="timeline-mini-item"
                      style={{ cursor: audioUrl ? 'pointer' : 'default' }}
                      onClick={() => audioUrl && seekToSecond(sec.start_sec)}
                    >
                      <div style={{ fontSize: '11px', fontWeight: 800, color: '#fff' }}>{sec.name.split(' ')[0]}</div>
                      <div style={{ fontSize: '9.5px', color: '#a1a1aa', margin: '2px 0 5px' }}>{sec.time_label}</div>
                      <div className="bar-track" style={{ height: '5px' }}>
                        <div
                          className="bar-fill"
                          style={{
                            width: `${sec.energy}%`,
                            background: sec.energy >= 75 ? '#1ed760' : '#8b5cf6',
                          }}
                        />
                      </div>
                      <div style={{ fontSize: '10.5px', color: '#1ed760', fontWeight: 800, marginTop: '4px' }}>
                        {sec.energy}%
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )
      )}

      {/* 4:8 Desktop Result Workbench (Sound Doctor takes center stage) */}
      <div className={hubEmbedded ? 'grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch' : 'flex flex-col gap-3'}>
        {/* Left 4 Cols: Compact Score & Balance Summary */}
        <div className={hubEmbedded ? 'flex lg:col-span-4' : 'contents'}>
      {/* 1. 컴팩트 듀얼 브레인 판정 카드 */}
      <div className={hubEmbedded ? 'hero-verdict-card flex h-full w-full flex-col gap-3' : 'hero-verdict-card'}>
        <div className="verdict-header-row">
          <div className="verdict-title-col">
            <div className="verdict-title-inline">
              <div className="verdict-headline" title={result.file_name}>
                {result.file_name}
              </div>
              {!hubEmbedded && (
                <span className="mini-tier-prob-chips">{detectedGenreStr}</span>
              )}
            </div>
          </div>

          <div
            className="verdict-score-cluster"
            title={
              isEn
                ? 'Release Readiness Score (Sound + Structure)'
                : '발매 완성도 점수'
            }
          >
            <span className="verdict-score-eyebrow">RELEASE SCORE</span>
            <div className="verdict-score-value-row">
              <span className="verdict-score-num">{hitProbPercent}</span>
              <span className="verdict-score-unit">{isEn ? '/100' : '점'}</span>
            </div>
          </div>
        </div>

        {(() => {
          const leftScore = result.dual_scores?.engine_a_score ?? result.engine_a_score ?? result.dual_brain?.left_brain_ml?.score ?? hitProbPercent;
          const rightScore = result.dual_scores?.engine_b_score ?? result.engine_b_score ?? result.dual_brain?.right_brain_dl?.score ?? 72;
          const feat = result.extracted_features || {};
          const studioMeter = result.studio_metering || feat.studio_metering || null;
          const tempoVal = Math.round(feat.tempo ?? 120);
          const grooveVal = Math.round((feat.danceability ?? 0.65) * 100);
          const energyVal = Math.round((feat.energy ?? 0.65) * 100);
          const loudVal = Number(feat.loudness ?? -8.5).toFixed(1);
          const firstChorusSec = studioMeter?.structure_analysis?.first_chorus_sec;
          const intLufs = studioMeter?.loudness_standard?.integrated_lufs;
          const tpVal = studioMeter?.true_peak?.true_peak_dbtp;

          return (
            <div className="dual-brain-breakdown-grid">
              <div className="brain-score-card blue">
                <div className="brain-card-head">
                  <span style={{ color: hubEmbedded ? '#d4d4d8' : '#38bdf8', fontWeight: 800 }}>
                    {isEn ? 'Composition' : '작곡·편곡'}
                  </span>
                  <strong style={{ color: '#fff', fontSize: '13.5px' }}>
                    {isEn ? `${leftScore} pts` : `${leftScore}점`}
                  </strong>
                </div>
                <div className="bar-track" style={{ height: '4px', marginBottom: '4px' }}>
                  <div className="bar-fill" style={{ width: `${leftScore}%`, background: hubEmbedded ? '#71717a' : '#38bdf8' }} />
                </div>
                <div className="brain-card-sub">
                  {firstChorusSec !== undefined && firstChorusSec !== null
                    ? (isEn
                        ? `${tempoVal} BPM · 1st Hook ${formatTime(Math.round(firstChorusSec))} · Groove ${grooveVal}%`
                        : `${tempoVal} BPM · 첫 후렴 ${formatTime(Math.round(firstChorusSec))} · 그루브 ${grooveVal}%`)
                    : (isEn
                        ? `${tempoVal} BPM · Groove ${grooveVal}% · Energy ${energyVal}%`
                        : `${tempoVal} BPM · 그루브 ${grooveVal}% · 에너지 ${energyVal}%`)}
                </div>
              </div>

              <div className="brain-score-card purple">
                <div className="brain-card-head">
                  <span style={{ color: hubEmbedded ? '#4ade80' : '#c084fc', fontWeight: 800 }}>
                    {isEn ? 'Sound Quality' : '사운드 완성도'}
                  </span>
                  <strong style={{ color: '#fff', fontSize: '13.5px' }}>
                    {isEn ? `${rightScore} pts` : `${rightScore}점`}
                  </strong>
                </div>
                <div className="bar-track" style={{ height: '4px', marginBottom: '4px' }}>
                  <div className="bar-fill" style={{ width: `${rightScore}%`, background: hubEmbedded ? '#1ed760' : '#a855f7' }} />
                </div>
                <div className="brain-card-sub" style={{ color: hubEmbedded ? '#a1a1aa' : '#d8b4fe' }}>
                  {intLufs !== undefined && intLufs !== null && tpVal !== undefined && tpVal !== null
                    ? `${Number(intLufs).toFixed(1)} LUFS · True Peak ${Number(tpVal) > 0 ? '+' : ''}${Number(tpVal).toFixed(1)} dBTP`
                    : (isEn
                        ? `Loudness ${loudVal}dB · Energy ${energyVal}%`
                        : `음압 ${loudVal}dB · 트랙 에너지 ${energyVal}%`)}
                </div>
              </div>
            </div>
          );
        })()}

        {/* 5-Band Spectrum Balance (Pro Audio Vertical Corridor Meter) */}
        {hubEmbedded && (() => {
          const tonalBands = result?.dual_scores?.engine_b_breakdown?.tonal_corridor?.bands || null;
          if (!tonalBands || Object.keys(tonalBands).length === 0) return null;
          const keyLabel =
            result?.extracted_features?.key_name ||
            (result?.extracted_features?.key !== undefined
              ? getKeyName(result.extracted_features.key, result.extracted_features.mode)
              : '');
          const bandDefs = [
            ['sub_20_80', 'Sub', '20–80Hz'],
            ['bass_80_250', 'Bass', '80–250Hz'],
            ['low_mid_250_500', 'Mid', '250–500Hz'],
            ['hi_mid_2000_6000', 'Presence', '2–6kHz'],
            ['air_6000_14000', 'Air', '6–14kHz'],
          ];

          return (
            <div className="flex flex-1 flex-col border-t border-white/[0.06] pt-3">
              <div className="mb-2.5 flex items-center justify-between gap-2 text-[11.5px]">
                <span className="font-bold text-zinc-200">
                  {isEn ? '5-Band Spectrum Balance' : '5대역 스펙트럼 밸런스'}
                </span>
                {keyLabel && (
                  <span className="font-mono-code rounded-md border border-white/[0.08] bg-[#0d0d11] px-2 py-0.5 text-[10.5px] font-semibold text-zinc-300">
                    {keyLabel}
                  </span>
                )}
              </div>
              <div className="flex flex-1 flex-col justify-between gap-2">
                {bandDefs.map(([bKey, bLabel, bRange]) => {
                  const band = tonalBands[bKey];
                  const status = String(band?.status || 'OK').toUpperCase();
                  const statusLabel =
                    status === 'LOW'
                      ? isEn ? 'Low' : '부족'
                      : status === 'HIGH'
                        ? isEn ? 'High' : '과다'
                        : isEn ? 'OK' : '안정';
                  const dotColor =
                    status === 'LOW'
                      ? '#fbbf24'
                      : status === 'HIGH'
                        ? '#fb7185'
                        : '#1ed760';
                  const pillCls =
                    status === 'LOW'
                      ? 'border-amber-400/25 bg-amber-500/[0.08] text-amber-300'
                      : status === 'HIGH'
                        ? 'border-rose-400/25 bg-rose-500/[0.08] text-rose-300'
                        : 'border-[#1ed760]/25 bg-[#0d2918]/45 text-[#4ade80]';

                  const lo = Number.isFinite(Number(band?.target_lo)) ? Number(band.target_lo) : -4;
                  const hi = Number.isFinite(Number(band?.target_hi)) ? Number(band.target_hi) : 4;
                  const val = Number.isFinite(Number(band?.value_db)) ? Number(band.value_db) : (lo + hi) / 2;
                  const pad = Math.max(4, (hi - lo) * 0.45);
                  const minV = lo - pad;
                  const maxV = hi + pad;
                  const span = Math.max(1, maxV - minV);
                  const loPct = Math.max(8, Math.min(84, ((lo - minV) / span) * 100));
                  const hiPct = Math.max(loPct + 12, Math.min(92, ((hi - minV) / span) * 100));
                  const valPct = Math.max(6, Math.min(94, ((val - minV) / span) * 100));

                  return (
                    <div
                      key={bKey}
                      title={
                        band
                          ? `${bLabel} (${bRange}): ${band.value_db} dB (delta ${band.delta_db} dB)`
                          : `${bLabel} (${bRange})`
                      }
                      className="flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3 py-2"
                    >
                      <div className="w-[92px] shrink-0">
                        <div className="text-[11.5px] font-bold leading-tight text-zinc-100">
                          {bLabel}
                        </div>
                        <div className="font-mono-code text-[9.5px] text-zinc-500">{bRange}</div>
                      </div>
                      <div className="relative h-2 flex-1 rounded-full bg-white/[0.06]">
                        <div
                          className="absolute inset-y-0 rounded-full bg-white/[0.14]"
                          style={{ left: `${loPct}%`, width: `${hiPct - loPct}%` }}
                        />
                        <div
                          className="absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow"
                          style={{
                            left: `${valPct}%`,
                            backgroundColor: dotColor,
                            boxShadow: `0 0 8px ${dotColor}88`,
                          }}
                        />
                      </div>
                      <span
                        className={`w-[44px] shrink-0 rounded-md border px-1.5 py-0.5 text-center text-[10px] font-extrabold ${pillCls}`}
                      >
                        {statusLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}
      </div>
        </div>

        {/* Right 8 Cols: AI Sound Doctor / Deep Coach / Audio DNA Inspector */}
        <div className={hubEmbedded ? 'flex flex-col gap-3 lg:col-span-8' : 'contents'}>
      {/* 3. 결과 화면 2단 탭 스위처 (기본: AI 사운드 닥터 / 상세: 오디오 DNA) */}
      <div ref={reportTabsRef} className="report-2tab-bar">
        <button
          type="button"
          className={`report-tab-btn ${reportTab === 'doctor' ? 'active' : ''}`}
          onClick={() => setReportTab('doctor')}
        >
          {doctorImprovements.length > 0
            ? (isEn
                ? `AI Sound Doctor (${doctorImprovements.length})`
                : `AI 사운드 닥터 (${doctorImprovements.length})`)
            : (isEn ? 'AI Sound Doctor' : 'AI 사운드 닥터')}
        </button>
        <button
          type="button"
          className={`report-tab-btn ${reportTab === 'dna' ? 'active' : ''}`}
          onClick={() => setReportTab('dna')}
        >
          {isEn ? 'Audio DNA' : '오디오 DNA'}
        </button>
      </div>

      {/* 탭 1 (기본): KKIRI AI 사운드 닥터(상세 진단 + 1차 처방) → Deep Coach(초 단위 + DAW 풀 처방전) */}
      {reportTab === 'doctor' && (
          <div className={hubEmbedded ? 'flex flex-1 flex-col gap-3' : undefined} style={hubEmbedded ? undefined : { display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div className={hubEmbedded ? 'doctor-lite-card flex-1' : 'doctor-lite-card'}>
              <div className="doctor-lite-header">
                <div className="doctor-lite-identity">
                  <div className="kkiri-holo-avatar">
                    <img src="/icon-192.png" alt="KKIRI" />
                    <span className="kkiri-live-dot" />
                  </div>
                  <div className="doctor-lite-title-wrap">
                    {(hubEmbedded || result?.is_instrumental) && (
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                        {hubEmbedded && (
                          <span className="rounded-full border border-white/[0.14] bg-white/[0.06] px-2 py-0.5 text-[10px] font-bold text-zinc-300">
                            {isEn ? 'STEP 1 · AUTO METERING' : '1차 · 음향 수치 계측'}
                          </span>
                        )}
                        {result?.is_instrumental && (
                          <span
                            className="doctor-free-pill"
                            style={
                              hubEmbedded
                                ? {
                                    color: '#d4d4d8',
                                    background: 'rgba(255, 255, 255, 0.06)',
                                    border: '1px solid rgba(255, 255, 255, 0.14)',
                                  }
                                : {
                                    color: '#c4b5fd',
                                    background: 'rgba(139, 92, 246, 0.16)',
                                    border: '1px solid rgba(139, 92, 246, 0.4)',
                                  }
                            }
                          >
                            {isEn ? 'INSTRUMENTAL · NO VOCALS' : '인스트루멘탈 감지'}
                          </span>
                        )}
                      </div>
                    )}
                    {hubEmbedded ? (
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <h4 className="doctor-lite-title">
                          {isEn ? 'AI Sound Doctor' : 'AI 사운드 닥터'}
                        </h4>
                        <span className="text-[11.5px] font-medium text-zinc-400">
                          {isEn
                            ? 'Loudness · EQ · Stereo auto diagnosis'
                            : '전체 음압 · EQ · 스테레오 자동 진단'}
                        </span>
                      </div>
                    ) : (
                      <h4 className="doctor-lite-title">
                        {isEn ? 'KKIRI AI Sound Doctor - Key Improvements' : 'KKIRI AI 사운드 닥터 - 핵심 개선 포인트'}
                      </h4>
                    )}
                  </div>
                </div>
                <span className="doctor-lite-count">
                  {doctorImprovements.length > 0
                    ? (isEn ? `${doctorImprovements.length} fixes` : `${doctorImprovements.length}건 개선 필요`)
                    : (isEn ? 'Release Ready' : '밸런스 양호')}
                </span>
              </div>

              {doctorImprovements.length > 0 ? (
                <div className="doctor-1line-list">
                  {doctorImprovements.map((item) => {
                    const isExpanded = expandedDoctorId === item.id;
                    return (
                      <div key={item.id} className={`doctor-detail-card${isExpanded ? ' is-open' : ''}`}>
                        <button
                          type="button"
                          className="doctor-accordion-btn"
                          onClick={() => setExpandedDoctorId((prev) => (prev === item.id ? null : item.id))}
                          aria-expanded={isExpanded}
                        >
                          <div className="doctor-summary-left">
                            <span
                              className="doctor-status-badge"
                              style={{
                                color: item.badgeCol,
                                background: `${item.badgeCol}18`,
                                border: `1px solid ${item.badgeCol}44`,
                              }}
                            >
                              {item.badge}
                            </span>
                            <span className="doctor-summary-title">{item.line}</span>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                            {item.gain && (
                              <span className="doctor-gain-pill">{item.gain}</span>
                            )}
                            <span className="doctor-accordion-chevron" aria-hidden="true">
                              {isExpanded ? '▴' : '▾'}
                            </span>
                          </div>
                        </button>
                        {isExpanded && (
                          <div className="doctor-detail-body">
                            {item.delta && (
                              <div className="doctor-detail-meta">
                                {isEn ? `Measured: ${item.delta}` : `실측 근거 · ${item.delta}`}
                              </div>
                            )}
                            {item.summary && (
                              <div className="doctor-detail-summary">{item.summary}</div>
                            )}
                            {item.action && (
                              <div className="doctor-detail-action">
                                <strong>{isEn ? 'Quick Fix: ' : '1차 처방: '}</strong>
                                <span>{item.action}</span>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="doctor-detail-card ok">
                  <div className="doctor-detail-head">
                    <div className="doctor-summary-left">
                      <span
                        className="doctor-status-badge"
                        style={{
                          color: '#1ed760',
                          background: 'rgba(30, 215, 96, 0.14)',
                          border: '1px solid rgba(30, 215, 96, 0.4)',
                        }}
                      >
                        OK
                      </span>
                      <span className="doctor-summary-title">
                        {result?.is_instrumental
                          ? (isEn
                              ? 'Instrumental (no vocals detected) — backing mix balance and topline headroom look clean.'
                              : '보컬 미검출(인스트루멘탈) — 반주 밸런스와 탑라인 포켓 여유도가 양호합니다.')
                          : (isEn
                              ? 'No urgent sonic defects detected — commercially balanced master.'
                              : '뚜렷한 음향 결함 없이 상업 발매 가능한 밸런스를 갖췄습니다.')}
                      </span>
                    </div>
                  </div>
                  {doctorGoodSummary?.delta && (
                    <div className="doctor-detail-meta">
                      {isEn ? `Measured: ${doctorGoodSummary.delta}` : `실측 근거 · ${doctorGoodSummary.delta}`}
                    </div>
                  )}
                  {doctorGoodSummary?.summary && (
                    <div className="doctor-detail-summary">{doctorGoodSummary.summary}</div>
                  )}
                  {doctorGoodSummary?.action && (
                    <div className="doctor-detail-action">
                      <strong>{isEn ? 'Pro Polish: ' : '마무리 팁: '}</strong>
                      <span>{doctorGoodSummary.action}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* STEP 2. 다음 단계 선택지: 직접 DAW 믹싱(Deep Coach) vs 자동 해결(AI 마스터링) */}
            <div
              ref={hubEmbedded && coaching ? undefined : deepCoachSectionRef}
              className="deep-coach-wrap"
            >
              {!coaching && deepCoachLoading ? (() => {
                const coachPct = Math.min(94, Math.round(14 + 80 * (1 - Math.exp(-deepCoachElapsedSec / 11))));
                const coachTimeLabel = `${Math.floor(deepCoachElapsedSec / 60)}:${String(deepCoachElapsedSec % 60).padStart(2, '0')}`;
                const coachSteps = isEn
                  ? [
                      { pill: '1. Full-Track Audit', status: 'Listening from intro through outro to check balance & flow...' },
                      {
                        pill: isChartReadyTrack ? '2. Highlights' : '2. Section Scan',
                        status: isChartReadyTrack
                          ? 'Mapping killing-part timestamps and strengths to keep...'
                          : 'Mapping distinct sections, dynamics, and audible bottlenecks...',
                      },
                      {
                        pill: isChartReadyTrack ? '3. Release Guide' : '3. Action Notes',
                        status: isChartReadyTrack
                          ? 'Preparing your pre-release polish & 15s short-form strategy...'
                          : 'Writing section badges, studio fixes & ear-check cues...',
                      },
                    ]
                  : [
                      { pill: '1. 전곡 정밀 청취', status: '도입부부터 아웃트로까지 전곡 흐름과 밸런스를 직접 듣고 있어요...' },
                      {
                        pill: isChartReadyTrack ? '2. 강점 구간 탐색' : '2. 구간별 진단',
                        status: isChartReadyTrack
                          ? '킬링파트 타임코드와 꼭 지켜야 할 강점 밸런스를 짚고 있어요...'
                          : '섹션별 보컬·저음·전환부와 귀에 걸리는 타임코드를 찾고 있어요...',
                      },
                      {
                        pill: isChartReadyTrack ? '3. 출고 가이드 작성' : '3. 구간별 처방 정리',
                        status: isChartReadyTrack
                          ? '발매 직전 마스터 보존·출고 및 숏폼 전략을 정리하고 있어요...'
                          : '구간별 실측 배지·처방·귀로 확인 기준을 정리하고 있어요...',
                      },
                    ];
                const activeCoachStep = coachSteps[Math.min(deepCoachLoadStep, coachSteps.length - 1)];
                return (
                  <div className="deep-coach-loading-card" role="status" aria-live="polite">
                    <div className="deep-coach-loading-head">
                      <div className="kkiri-loading-stage sm" style={{ flexShrink: 0 }}>
                        <img src="/kkiri-loading.webp" alt="KKIRI" />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div className="deep-coach-loading-title-row">
                          <div className="deep-coach-loading-title">
                            {isEn ? 'KKIRI is auditioning your track' : 'KKIRI가 곡을 직접 들으며 분석 중이에요'}
                          </div>
                          <span className="deep-coach-loading-meta">
                            {isEn ? `${coachPct}% · ${coachTimeLabel}` : `${coachPct}% · 경과 ${coachTimeLabel}`}
                          </span>
                        </div>
                        <div className="deep-coach-loading-status">
                          <span className="deep-coach-live-spinner" aria-hidden="true" />
                          <span>{activeCoachStep.status}</span>
                        </div>
                      </div>
                    </div>

                    <div className="loading-step-bar deep-coach-loading-bar">
                      <div
                        className="loading-step-fill"
                        style={{ width: `${coachPct}%`, transition: 'width 0.7s ease' }}
                      />
                    </div>

                    <div className="deep-coach-loading-steps">
                      {coachSteps.map((step, idx) => {
                        const isDone = idx < deepCoachLoadStep;
                        const isActive = idx === deepCoachLoadStep;
                        return (
                          <div
                            key={step.pill}
                            className={`deep-coach-loading-pill${isActive ? ' active' : isDone ? ' done' : ''}`}
                          >
                            {isDone ? `✓ ${step.pill}` : isActive ? `● ${step.pill}` : step.pill}
                          </div>
                        );
                      })}
                    </div>

                    <div className="deep-coach-loading-note">
                      {deepCoachElapsedSec >= 18
                        ? (isEn
                            ? (useUnifiedEconomy && hubDeepCoachCost === 0
                                ? 'Still listening carefully — not frozen, hang tight a few more seconds! · Free daily pass applied'
                                : `Still listening carefully — not frozen, hang tight a few more seconds! · ${hubDeepCoachCost} Shells are only deducted on completion`)
                            : (useUnifiedEconomy && hubDeepCoachCost === 0
                                ? '정밀 청음 중이에요 · 멈춘 것이 아니니 잠시만 기다려 주세요! · 오늘 무료 패스가 적용됩니다'
                                : `정밀 청음 중이에요 · 멈춘 것이 아니니 잠시만 기다려 주세요! · 완료될 때만 조개 ${hubDeepCoachCost}개가 차감됩니다`))
                        : (isEn
                            ? (useUnifiedEconomy && hubDeepCoachCost === 0
                                ? 'Usually takes 10–25s · Free daily pass applied'
                                : `Usually takes 10–25s · ${hubDeepCoachCost} Shells are only deducted on completion`)
                            : (useUnifiedEconomy && hubDeepCoachCost === 0
                                ? '보통 10~25초 정도 걸려요 · 오늘 무료 패스가 적용됩니다'
                                : `보통 10~25초 정도 걸려요 · 완료될 때만 조개 ${hubDeepCoachCost}개가 차감됩니다`))}
                    </div>
                  </div>
                );
              })() : !coaching ? (() => {
                if (hubEmbedded) {
                  return (
                    <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-4">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full border border-[#1ed760]/40 bg-[#0d2918] px-2.5 py-0.5 text-[10.5px] font-extrabold text-[#4ade80]">
                            {isEn ? 'STEP 2 · FULL-TRACK AI AUDITION' : '2차 · AI 전곡 직접 청취'}
                          </span>
                          <span className="text-[13px] font-extrabold text-zinc-100">
                            {isEn
                              ? 'AI listens end-to-end to pinpoint vocal, arrangement & mix fixes by the second'
                              : '수치로 안 잡히는 보컬·편곡·구간별 믹싱을 직접 듣고 초 단위로 짚어드려요'}
                          </span>
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-zinc-300">
                          <span className="rounded-md border border-white/[0.08] bg-[#18181f] px-2 py-0.5">
                            {isEn ? 'Second-by-second fixes' : '초 단위 타임코드 처방'}
                          </span>
                          <span className="rounded-md border border-white/[0.08] bg-[#18181f] px-2 py-0.5">
                            {isEn ? 'Vocal & arrangement directing' : '보컬 · 편곡 디렉팅'}
                          </span>
                          <span className="rounded-md border border-white/[0.08] bg-[#18181f] px-2 py-0.5">
                            {isEn ? '15s short-form cut strategy' : '숏폼 하이라이트 전략'}
                          </span>
                        </div>
                        {deepCoachError && (
                          <div className="deep-coach-error-box mt-2">{deepCoachError}</div>
                        )}
                        {!result?.sample_deep_coach && !result?.sample_deep_coach_en && !isBuiltInSample && !(file instanceof File) && user && (
                          <div className="deep-coach-relink-hint mt-1.5">
                            {isEn
                              ? 'Saved report — click below to re-select your audio file.'
                              : '저장된 기록입니다. 클릭 후 원음 파일을 선택하면 바로 시작됩니다.'}
                          </div>
                        )}
                      </div>

                      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-3">
                        <div className="flex flex-wrap items-center gap-2">
                          {result?.sample_deep_coach || result?.sample_deep_coach_en ? (
                            <button
                              type="button"
                              onClick={handleRevealSampleDeepCoach}
                              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1ed760] px-4 py-2 text-[12.5px] font-extrabold text-[#04150a] transition hover:bg-[#34e272]"
                            >
                              <span>{isEn ? 'Open Deep Coach Report' : 'Deep Coach 처방 열기'}</span>
                              <span className="rounded-full bg-[#04150a]/15 px-2 py-0.5 text-[10.5px] font-extrabold">
                                {isEn ? 'Free Sample' : '샘플 무료'}
                              </span>
                            </button>
                          ) : isBuiltInSample ? (
                            <button
                              type="button"
                              onClick={() => setViewStep('input')}
                              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1ed760] px-4 py-2 text-[12.5px] font-extrabold text-[#04150a] transition hover:bg-[#34e272]"
                            >
                              <span>{isEn ? 'Upload My Track for Prescriptions' : '내 음원 올리고 처방 열기'}</span>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={handleRequestDeepCoach}
                              disabled={deepCoachLoading}
                              className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-[#1ed760] px-4 py-2 text-[12.5px] font-extrabold text-[#04150a] transition hover:bg-[#34e272] disabled:cursor-wait disabled:opacity-60"
                            >
                              {!user ? (
                                <>
                                  <span>{isEn ? 'Sign In & Open Deep Coach' : '로그인하고 Deep Coach 열기'}</span>
                                  <span className="rounded-full bg-[#04150a]/15 px-2 py-0.5 text-[10.5px] font-extrabold">
                                    {useUnifiedEconomy ? (isEn ? '1 free/day' : '일 1회 무료') : `🐚 ${DEEP_COACH_SHELL_COST}`}
                                  </span>
                                </>
                              ) : useUnifiedEconomy && !isHubAdmin && deepCoachDailyRemaining <= 0 ? (
                                <>
                                  <span>{isEn ? 'Deep Coach limit reached today' : '오늘 Deep Coach 이용 완료'}</span>
                                  <span className="rounded-full bg-[#04150a]/15 px-2 py-0.5 text-[10.5px] font-extrabold">
                                    {isEn ? 'Resets 00:00 KST' : '내일 0시 리셋'}
                                  </span>
                                </>
                              ) : useUnifiedEconomy && !isHubAdmin && hubDeepCoachCost > 0 && Number(shellTokens) < hubDeepCoachCost ? (
                                <>
                                  <span>
                                    {isEn
                                      ? `Need ${Math.max(1, hubDeepCoachCost - Number(shellTokens))} more Shells`
                                      : `조개 ${Math.max(1, hubDeepCoachCost - Number(shellTokens))}개 더 모으면 열 수 있어요`}
                                  </span>
                                  <span className="rounded-full bg-[#04150a]/15 px-2 py-0.5 text-[10.5px] font-extrabold">
                                    {isEn ? "Today's Missions" : '오늘의 미션 보기'}
                                  </span>
                                </>
                              ) : (
                                <>
                                  <span>{isEn ? 'Open Deep Coach' : 'Deep Coach 처방 열기'}</span>
                                  <span className="rounded-full bg-[#04150a]/15 px-2 py-0.5 text-[10.5px] font-extrabold">
                                    {useUnifiedEconomy
                                      ? deepCoachFreeRemaining > 0
                                        ? isEn ? '1 Free Today' : '오늘 무료 1회'
                                        : isEn ? `🐚 ${hubDeepCoachCost}` : `🐚 ${hubDeepCoachCost}개 사용`
                                      : `🐚 ${DEEP_COACH_SHELL_COST}`}
                                  </span>
                                </>
                              )}
                            </button>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          {showAiMixingBeta && onOpenMixingWithTrack && file instanceof File && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!guardSampleHandoff()) return;
                                onOpenMixingWithTrack({
                                  file,
                                  highlightOffset: result?.highlight_offset ?? null,
                                  fileName: result?.file_name || file.name,
                                  masterPreviewId: result?.master_preview_id || '',
                                  analysisResult: result,
                                  mode: 'polish',
                                });
                              }}
                              className="cursor-pointer rounded-lg border border-white/[0.14] bg-[#16161d] px-3 py-1.5 text-[12px] font-bold text-zinc-200 transition hover:border-white/[0.24] hover:text-white"
                            >
                              {isEn ? '1-Track Polish →' : '1트랙 보정 →'}
                            </button>
                          )}
                          {onOpenMasterWithTrack && (
                            <button
                              type="button"
                              onClick={() => {
                                if (!guardSampleHandoff()) return;
                                onOpenMasterWithTrack(
                                  file instanceof File
                                    ? {
                                        file,
                                        highlightOffset: result?.highlight_offset ?? null,
                                        fileName: result?.file_name || file.name,
                                        masterPreviewId: result?.master_preview_id || '',
                                      }
                                    : null
                                );
                              }}
                              className="cursor-pointer rounded-lg border border-white/[0.14] bg-[#16161d] px-3 py-1.5 text-[12px] font-bold text-zinc-200 transition hover:border-[#1ed760]/50 hover:text-[#4ade80]"
                            >
                              {isEn ? 'AI Mastering →' : '마스터링 →'}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                }
                const showMixCard = Boolean(showAiMixingBeta && onOpenMixingWithTrack && file instanceof File);
                const gridColCls = onOpenMasterWithTrack
                  ? showMixCard
                    ? 'three-col'
                    : 'two-col'
                  : '';
                const topCoachTopic = String(doctorImprovements[0]?.line || '')
                  .replace(/^[^\p{L}\p{N}]+/u, '')
                  .replace(/\s*\([^)]*\)\s*$/, '')
                  .split(/\s+&\s+/)[0]
                  .trim();
                return (
                <div className="doctor-next-section">
                  <div className="doctor-next-label">
                    {isChartReadyTrack
                      ? (isEn ? 'NEXT STEP · LOCK IN YOUR MASTER & RELEASE' : '다음 단계 · 마스터 완성도 굳히기 & 발매 준비')
                      : (isEn ? 'NEXT STEP · HOW WOULD YOU LIKE TO FIX IT?' : '다음 단계 · 어떻게 개선할까요?')}
                  </div>

                  <div className={`doctor-next-grid ${gridColCls}`}>
                    {/* 선택지 1: 직접 믹싱 (Deep Coach) */}
                    <div className="doctor-next-card coach">
                      <div className="doctor-next-eyebrow coach">
                        {isChartReadyTrack
                          ? (isEn ? 'FULL-TRACK AUDITION · 1% POLISH' : '전곡 정밀 청취 · 1% 마감')
                          : (isEn ? 'FULL-TRACK AUDITION · TIMELINE' : '전곡 정밀 청취 · 타임라인 코칭')}
                      </div>
                      <h4 className="doctor-next-title">
                        {isChartReadyTrack
                          ? (isEn ? 'Full-Track Audition & Release Guide' : '전곡 정밀 청취 & 출고 가이드')
                          : (isEn ? 'Full-Track Ear Coaching & Directing' : '전곡 정밀 청취 & 프로듀서 디렉팅')}
                      </h4>
                      <p className="doctor-next-desc">
                        {topCoachTopic
                          ? (isEn
                              ? `Auditions your full track (up to 4m) to pinpoint "${topCoachTopic}" with section fixes and ear-check cues.`
                              : `곡 처음부터 끝까지(최대 4분) 직접 청취해 ‘${topCoachTopic}’ 포인트의 구간별 처방과 귀로 확인 기준까지 짚어드립니다.`)
                          : isChartReadyTrack
                            ? (isEn
                                ? 'Auditions your full track (up to 4m) to lock in strong balance, killing parts, and release strategy.'
                                : '곡 처음부터 끝까지(최대 4분) 직접 청취해 지켜야 할 강점 밸런스, 킬링파트 연출, 출고·숏폼 전략을 정리합니다.')
                            : (isEn
                                ? 'Auditions from intro to outro (up to 4m) for section-by-section diagnostics, studio fixes, and ear checks.'
                                : '도입부부터 아웃트로까지 전곡(최대 4분) 정밀 청취로 구간별 실측 진단·처방·귀로 확인 기준을 바로 확인합니다.')}
                      </p>

                      {deepCoachError && (
                        <div className="deep-coach-error-box" style={{ marginBottom: '8px' }}>{deepCoachError}</div>
                      )}

                      <div className="doctor-next-footer">
                        {result?.sample_deep_coach || result?.sample_deep_coach_en ? (
                          <button
                            type="button"
                            className="deep-coach-cta-btn"
                            onClick={handleRevealSampleDeepCoach}
                          >
                            <span>{isEn ? 'Open Deep Coach Report' : 'Deep Coach 처방 열기'}</span>
                            <span className="btn-shell-badge">{isEn ? 'Free Sample' : '샘플 무료'}</span>
                          </button>
                        ) : isBuiltInSample ? (
                          <button
                            type="button"
                            className="deep-coach-cta-btn"
                            onClick={() => setViewStep('input')}
                          >
                            {isEn ? 'Upload My Track for Prescriptions' : '내 음원 올리고 처방 열기'}
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="deep-coach-cta-btn"
                              onClick={handleRequestDeepCoach}
                              disabled={deepCoachLoading}
                            >
                              {!user ? (
                                <>
                                  <span>{isEn ? 'Sign In & Open Deep Coach' : '로그인하고 Deep Coach 열기'}</span>
                                  <span className="btn-shell-badge">{useUnifiedEconomy ? (isEn ? '1 free/day' : '일 1회 무료') : `🐚 ${DEEP_COACH_SHELL_COST}`}</span>
                                </>
                              ) : useUnifiedEconomy && !isHubAdmin && deepCoachDailyRemaining <= 0 ? (
                                <>
                                  <span>{isEn ? 'Deep Coach limit reached today' : '오늘 Deep Coach 이용 완료'}</span>
                                  <span className="btn-shell-badge muted">{isEn ? 'Resets 00:00 KST' : '내일 0시 리셋'}</span>
                                </>
                              ) : useUnifiedEconomy && !isHubAdmin && hubDeepCoachCost > 0 && Number(shellTokens) < hubDeepCoachCost ? (
                                <>
                                  <span>
                                    {isEn
                                      ? `Need ${Math.max(1, hubDeepCoachCost - Number(shellTokens))} more Shells`
                                      : `조개 ${Math.max(1, hubDeepCoachCost - Number(shellTokens))}개 더 모으면 열 수 있어요`}
                                  </span>
                                  <span className="btn-shell-badge muted">{isEn ? "Today's Missions" : '오늘의 미션 보기'}</span>
                                </>
                              ) : (
                                <>
                                  <span>{isEn ? 'Open Deep Coach' : 'Deep Coach 열기'}</span>
                                  <span className="btn-shell-badge">
                                    {useUnifiedEconomy
                                      ? deepCoachFreeRemaining > 0
                                        ? isEn ? '1 Free Today' : '오늘 무료 1회'
                                        : isEn ? `🐚 ${hubDeepCoachCost}` : `🐚 ${hubDeepCoachCost}개 사용`
                                      : `🐚 ${DEEP_COACH_SHELL_COST}`}
                                  </span>
                                </>
                              )}
                            </button>
                            {useUnifiedEconomy && user && !isHubAdmin && deepCoachFreeRemaining <= 0 && deepCoachDailyRemaining > 0 && (
                              <div className="deep-coach-relink-hint" style={{ marginTop: '6px' }}>
                                {isEn
                                  ? `${deepCoachDailyRemaining} extra Mission Shell run${deepCoachDailyRemaining === 1 ? '' : 's'} left today (🐚 ${hubDeepCoachCost}) · Free pass resets at 00:00 KST`
                                  : `오늘 미션 조개 추가 이용 가능 ${deepCoachDailyRemaining}회 (🐚 ${hubDeepCoachCost}개) · 무료 1회는 내일 0시(KST) 리셋`}
                              </div>
                            )}
                            {!(file instanceof File) && user && (
                              <div className="deep-coach-relink-hint" style={{ marginTop: '6px' }}>
                                {isEn
                                  ? 'Saved report — tap above to re-select your audio file.'
                                  : '저장된 기록입니다. 클릭 후 원음 파일을 선택하면 바로 시작됩니다.'}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    {/* 선택지 2: 처방 연동 AI 믹스+보정 / 단독 앱: AI 사운드 보정 */}
                    {showMixCard && (
                      <div className="doctor-next-card mix">
                        <div className="doctor-next-eyebrow mix">
                          {isEn ? 'AUTO POLISH · FREE 30s A/B' : '자동 보정 · 30초 무료'}
                        </div>
                        <h4 className="doctor-next-title">
                          {!hubEmbedded
                            ? (isEn ? 'KKIRI AI Sound Polish' : 'KKIRI AI 사운드 보정')
                            : (isEn ? 'KKIRI AI Mix + Polish' : 'KKIRI AI 믹스+보정')}
                        </h4>
                        <p className="doctor-next-desc">
                          {isEn
                            ? 'Auto-clean mud, vocal pocket, and harshness using your diagnosis.'
                            : '방금 진단한 먹먹함·보컬·치찰음을 처방대로 자동 정리합니다.'}
                        </p>
                        <div className="doctor-next-footer">
                          <button
                            type="button"
                            className="doctor-next-mix-btn"
                            onClick={() => {
                              if (!guardSampleHandoff()) return;
                              onOpenMixingWithTrack({
                                file,
                                highlightOffset: result?.highlight_offset ?? null,
                                fileName: result?.file_name || file.name,
                                masterPreviewId: result?.master_preview_id || '',
                                analysisResult: result,
                                mode: 'polish',
                              });
                            }}
                          >
                            {!hubEmbedded
                              ? (isEn ? 'Sound Polish →' : '처방대로 보정 →')
                              : (isEn ? '1-Track Polish →' : '처방대로 1트랙 보정 →')}
                          </button>
                        </div>
                      </div>
                    )}

                    {/* 선택지 3: 자동 해결 (AI 마스터링) */}
                    {onOpenMasterWithTrack && (
                      <div className="doctor-next-card master">
                        <div className="doctor-next-eyebrow master">
                          {isEn ? 'FINAL LOUDNESS · FREE 30s A/B' : '최종 음압 · 30초 무료'}
                        </div>
                        <h4 className="doctor-next-title">
                          {isEn ? 'KKIRI AI Mastering' : 'KKIRI AI 마스터링'}
                        </h4>
                        <p className="doctor-next-desc">
                          {isEn
                            ? 'Finish loudness and release polish with a 30s Before / After A/B.'
                            : '믹스가 괜찮다면 음압과 최종 질감만 30초 비교로 마무리합니다.'}
                        </p>
                        <div className="doctor-next-footer">
                          <button
                            type="button"
                            className="doctor-next-master-btn"
                            onClick={() => {
                              if (!guardSampleHandoff()) return;
                              onOpenMasterWithTrack(
                                file instanceof File
                                  ? {
                                      file,
                                      highlightOffset: result?.highlight_offset ?? null,
                                      fileName: result?.file_name || file.name,
                                      masterPreviewId: result?.master_preview_id || '',
                                    }
                                  : null
                              );
                            }}
                          >
                            {isEn ? 'AI Mastering A/B →' : '마스터링 비교 →'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                );
              })() : hubEmbedded ? (
                <div className="flex flex-col gap-3 rounded-2xl border border-[#1ed760]/30 bg-[#121216] p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="deep-coach-badge verified">
                        {isEn ? 'DEEP COACH READY' : 'DEEP COACH 완료'}
                      </span>
                      <span className="text-[12.5px] font-bold text-zinc-100">
                        {isEn
                          ? 'Full-width section notes are open below.'
                          : '아래 전체 너비 리포트에서 구간별 청음 노트가 열렸어요.'}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        deepCoachSectionRef.current?.scrollIntoView({
                          behavior: 'smooth',
                          block: 'start',
                        })
                      }
                      className="cursor-pointer rounded-lg border border-[#1ed760]/45 bg-[#0d2918] px-3 py-1.5 text-[12px] font-bold text-[#4ade80] transition hover:bg-[#123820]"
                    >
                      {isEn ? 'Jump to Report ↓' : '리포트로 이동 ↓'}
                    </button>
                    {showAiMixingBeta && onOpenMixingWithTrack && file instanceof File && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!guardSampleHandoff()) return;
                          onOpenMixingWithTrack({
                            file,
                            highlightOffset: result?.highlight_offset ?? null,
                            fileName: result?.file_name || file.name,
                            masterPreviewId: result?.master_preview_id || '',
                            analysisResult: result,
                            mode: 'polish',
                          });
                        }}
                        className="cursor-pointer rounded-lg border border-white/[0.14] bg-[#16161d] px-3 py-1.5 text-[12px] font-bold text-zinc-200 transition hover:border-white/[0.24] hover:text-white"
                      >
                        {isEn ? '1-Track Polish →' : '1트랙 보정 →'}
                      </button>
                    )}
                    {onOpenMasterWithTrack && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!guardSampleHandoff()) return;
                          onOpenMasterWithTrack(
                            file instanceof File
                              ? {
                                  file,
                                  highlightOffset: result?.highlight_offset ?? null,
                                  fileName: result?.file_name || file.name,
                                  masterPreviewId: result?.master_preview_id || '',
                                }
                              : null
                          );
                        }}
                        className="cursor-pointer rounded-lg border border-white/[0.14] bg-[#16161d] px-3 py-1.5 text-[12px] font-bold text-zinc-200 transition hover:border-[#1ed760]/50 hover:text-[#4ade80]"
                      >
                        {isEn ? 'AI Mastering →' : '마스터링 →'}
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                deepCoachReportNode
              )}
              </div>
            </div>
      )}

      {/* 탭 1 (메인): 오디오 DNA 6축 바 & 스튜디오 마스터링 미터 + 사운드 진단 유도 CTA */}
      {reportTab === 'dna' && (() => {
        const meter = result?.studio_metering || result?.extracted_features?.studio_metering || null;
        const ls = meter?.loudness_standard;
        const tp = meter?.true_peak;
        const sp = meter?.stereo_phase;
        const mx = meter?.mix_separation_proxy;

        const tpStatusText = {
          ISP_CLIPPING_RISK: isEn ? 'ISP Clipping Risk' : '클리핑 위험 (ISP 초과)',
          LOUD_MASTER_BORDERLINE: isEn ? 'Loud Master Ceiling' : '고음압 마스터 경계',
          OPTIMAL_STREAMING_CEILING: isEn ? 'Optimal Ceiling' : '스트리밍 적정 헤드룸',
          EXCESS_HEADROOM: isEn ? 'Extra Headroom' : '음압 보강 여력 있음',
        };
        const monoStatusText = {
          CRITICAL_PHASE_CANCEL: isEn ? 'Phase Cancel Risk' : '위상 역전 주의',
          LOW_END_SIDE_LEAK: isEn ? 'Low-End Side Leak' : '저역 사이드 누수',
          NARROW_CENTER_HEAVY: isEn ? 'Center-Focused' : '모노 중심 이미지',
          CLEAN_STEREO_IMAGE: isEn ? 'Clean Mono Compat' : '모노 호환 양호',
          MONO_SOURCE: isEn ? 'Mono Source' : '모노 음원',
        };
        const pocketStatusText = {
          VOCAL_MASKED_BY_SIDES: isEn ? 'Masked by Sides' : '사이드 반주에 묻힘',
          LOW_MID_MUD_MASKING: isEn ? 'Low-Mid Mud Masking' : '중저역 마스킹 주의',
          FORWARD_CLEAR_POCKET: isEn ? 'Clear Vocal Pocket' : '보컬 포켓 선명',
        };

        const tpColor = tp?.clipping_status === 'ISP_CLIPPING_RISK' ? '#fb7185' : tp?.clipping_status === 'LOUD_MASTER_BORDERLINE' ? '#fbbf24' : '#1ed760';
        const monoColor = sp?.mono_status === 'CRITICAL_PHASE_CANCEL' ? '#fb7185' : sp?.mono_status === 'LOW_END_SIDE_LEAK' ? '#fbbf24' : '#1ed760';
        const pocketColor = mx?.vocal_pocket_status === 'FORWARD_CLEAR_POCKET' ? '#1ed760' : '#fbbf24';
        const trackGenre = result?.detected_genre || result?.genre;
        const genreTargetLufs = getGenreTargetLufs(trackGenre);
        const lufsStatus = evaluateLufsMeterStatus(ls?.integrated_lufs, genreTargetLufs, isEn);
        const platformCards = ls
          ? buildPlatformLoudnessCards(ls.integrated_lufs, tp?.true_peak_dbtp, trackGenre, isEn)
          : [];
        const platformToneColor = {
          good: '#1ed760',
          warn: '#fbbf24',
          neutral: '#f4f4f5',
        };

        return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {(meter && ls && tp && sp && mx) || (ls && platformCards.length > 0) ? (
            <div className="studio-meter-board">
              {meter && ls && tp && sp && mx && (
                <>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                    <div className="studio-meter-board-title">
                      {isEn ? 'Studio Metering' : '스튜디오 정밀 계측'}
                    </div>
                    <span style={{ fontSize: '10.5px', fontWeight: 600, color: '#71717a' }}>
                      {isEn ? '48kHz Measured' : '48kHz 실측'}
                    </span>
                  </div>
                  <div className="studio-meter-grid">
                    <div className="studio-meter-card">
                      <div className="studio-meter-label">
                        <span className="studio-meter-dot" style={{ background: lufsStatus.color }} />
                        {isEn ? 'INTEGRATED LUFS' : '통합 음압 (LUFS)'}
                      </div>
                      <div className="studio-meter-val" style={{ color: lufsStatus.color }}>
                        {ls.integrated_lufs} LUFS
                      </div>
                      <div className="studio-meter-sub">
                        LRA {ls.lra_lu} LU · {lufsStatus.label}
                      </div>
                    </div>

                    <div className="studio-meter-card">
                      <div className="studio-meter-label">
                        <span className="studio-meter-dot" style={{ background: tpColor }} />
                        {isEn ? 'TRUE PEAK' : '트루 피크'}
                      </div>
                      <div className="studio-meter-val" style={{ color: tpColor }}>
                        {tp.true_peak_dbtp > 0 ? `+${tp.true_peak_dbtp}` : tp.true_peak_dbtp} dBTP
                      </div>
                      <div className="studio-meter-sub">
                        {tpStatusText[tp.clipping_status] || tp.clipping_status}
                      </div>
                    </div>

                    <div className="studio-meter-card">
                      <div className="studio-meter-label">
                        <span className="studio-meter-dot" style={{ background: monoColor }} />
                        {isEn ? 'STEREO PHASE & SUB' : '스테레오 위상 & 저역'}
                      </div>
                      <div className="studio-meter-val" style={{ color: monoColor }}>
                        {sp.phase_correlation >= 0 ? `+${sp.phase_correlation}` : sp.phase_correlation}
                      </div>
                      <div className="studio-meter-sub">
                        120Hz Side {sp.low_120hz_side_pct}% · {monoStatusText[sp.mono_status] || sp.mono_status}
                      </div>
                    </div>

                    <div className="studio-meter-card">
                      <div className="studio-meter-label">
                        <span className="studio-meter-dot" style={{ background: pocketColor }} />
                        {result?.is_instrumental
                          ? (isEn ? 'CENTER POCKET FOCUS' : '센터 멜로디 포켓')
                          : (isEn ? 'VOCAL POCKET FOCUS' : '보컬 포켓 선명도')}
                      </div>
                      <div className="studio-meter-val" style={{ color: pocketColor }}>
                        {mx.center_vocal_focus_db !== null && mx.center_vocal_focus_db !== undefined
                          ? `${mx.center_vocal_focus_db >= 0 ? '+' : ''}${mx.center_vocal_focus_db} dB`
                          : (isEn ? 'Mono' : '모노 음원')}
                      </div>
                      <div className="studio-meter-sub">
                        vs Mud {mx.vocal_to_mud_db >= 0 ? `+${mx.vocal_to_mud_db}` : mx.vocal_to_mud_db} dB · {pocketStatusText[mx.vocal_pocket_status] || mx.vocal_pocket_status}
                      </div>
                    </div>
                  </div>
                </>
              )}

              {ls && platformCards.length > 0 && (
                <div className={meter && tp && sp && mx ? 'platform-loudness-section' : 'platform-loudness-section flat'}>
                  <div className="platform-loudness-header">
                    <div className="studio-meter-board-title">
                      {isEn ? 'Platform Loudness Simulation' : '플랫폼별 재생 음압 비교'}
                    </div>
                    <span className="platform-loudness-note">
                      {isEn
                        ? 'Global streams typically turn down -3~-6 dB'
                        : '상업 마스터도 글로벌 스트리밍 -3~-6 dB 감쇄 재생'}
                    </span>
                  </div>
                  <div className="platform-loudness-grid">
                    {platformCards.map((card) => (
                      <div key={card.id} className="platform-loudness-card">
                        <div className="platform-loudness-name">{card.name}</div>
                        <div
                          className="platform-loudness-val"
                          style={{ color: platformToneColor[card.tone] || '#f4f4f5' }}
                        >
                          {card.value}
                        </div>
                        <div className="platform-loudness-sub">{card.sub}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : null}

          <div className="dna-profile-box">
            <div className="dna-profile-header" style={{ marginBottom: '8px' }}>
              <div style={{ fontSize: '12.5px', fontWeight: 850, color: '#e4e4e7' }}>
                {isEn ? 'Sound Character Profile' : '사운드 성향 프로필'}
              </div>
              <span style={{ fontSize: '10.5px', fontWeight: 600, color: '#71717a' }}>
                {isEn ? '60%+ Highlighted' : '60%+ 핵심 강조'}
              </span>
            </div>
            <AudioDNAProfileBars features={result.extracted_features} lang={lang} />
          </div>
        </div>
        );
      })()}
        </div>
      </div>

      {/* Full-Width 12-Col Deep Coach Report (Option A — Hub Desktop) */}
      {hubEmbedded && reportTab === 'doctor' && Boolean(coaching) && (
        <div ref={deepCoachSectionRef} className="w-full scroll-mt-4">
          {deepCoachReportNode}
        </div>
      )}

      <ShellConfirmModal
        isOpen={deepCoachConfirmOpen}
        onClose={() => setDeepCoachConfirmOpen(false)}
        onConfirm={executeDeepCoach}
        cost={hubDeepCoachCost}
        currentBalance={shellTokens}
        lang={lang}
        onOpenShop={onOpenShop}
        title={isEn ? 'Unlock Deep Coach Full-Track Coaching?' : 'Deep Coach 전곡 정밀 청취 코칭을 열까요?'}
        message={
          isEn
            ? 'Combines studio audio measurements with full-track ear auditioning (intro to outro, up to 4m) to generate section diagnostics, studio fixes, ear checks, and producer directing.\n(Shells are deducted only after the report succeeds.)'
            : useUnifiedEconomy && hubDeepCoachCost === 0
              ? '오늘 무료 1회 패스를 사용해 도입부부터 아웃트로까지 전곡(최대 4분) 정밀 청취로 구간별 실측 진단·처방·귀로 확인 기준과 프로듀서 디렉팅을 생성합니다. (추가 이용 시 조개 3개 · 일 최대 3회)'
              : `실측 스튜디오 수치와 도입부부터 아웃트로까지 전곡(최대 4분) 정밀 청취로 구간별 실측 진단·처방·귀로 확인 기준과 프로듀서 디렉팅을 생성합니다.\n(리포트 생성이 정상 완료된 후에만 조개 ${hubDeepCoachCost}개가 차감됩니다.)`
        }
        confirmLabel={
          isEn
            ? useUnifiedEconomy && hubDeepCoachCost === 0
              ? 'Unlock Free (1/day)'
              : `Unlock Prescriptions (🐚 ${hubDeepCoachCost})`
            : useUnifiedEconomy && hubDeepCoachCost === 0
              ? '무료 1회로 처방 열기'
              : `정밀 처방 열기 (🐚 ${hubDeepCoachCost}개)`
        }
      />

    </div>
  );
}