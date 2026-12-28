import { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getFreshAccessToken } from '../supabaseClient';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { useGlobalPlayer } from '../../../shared/player/GlobalPlayerContext';
import { useStudioPipeline } from '../../../shared/pipeline/StudioPipelineContext';
import { API_BASE_URL, getKeyName } from '../utils/studioConstants';
import { makePredictCacheKey, getCachedPrediction, setCachedPrediction } from '../utils/predictCache';
import {
  buildVersionDeltaRows,
  computeLoudnessMatchGain,
  computeTitlePickerCost,
  renderBattleMatchupCardToCanvas,
} from '../utils/trackBattleUtils';
import ShellConfirmModal from './ShellConfirmModal';
import { localizeVocalMatchEn, localizeFeedbackItemEn } from '../utils/localizeCoachingEn';
import { validateAudioFileClient } from '../utils/audioValidation';
import {
  KkiriBusyBanner,
  KKIRI_BUSY_MSG,
  isKkiriBusyError,
} from '../../../shared/components/KkiriBusyBanner';

const ALBUM_SHELL_COST = 5;

const FUN_LOADING_MESSAGES = [
  'KKIRI가 앨범 타이틀을 신중하게 선정하고 있습니다...',
  '이번 앨범의 대박곡을 고르고 있습니다...',
  'KKIRI가 헤드폰을 고쳐 쓰고 후렴구 킬링파트를 찾는 중...',
  '대규모 차트 데이터와 흥행 공식을 대조하고 있습니다...',
  '릴스·틱톡에서 터질 15초 숏폼 구간을 탐색하고 있습니다...',
  '보컬 존재감과 베이스 타격감이 가장 좋은 곡을 가려내는 중...',
  '과연 이번 앨범의 1위 메인 타이틀은 어느 곡이 차지할까요?',
];

const FUN_LOADING_MESSAGES_EN = [
  'KKIRI AI Sound Producer is screening candidates for your lead single...',
  'Weighing commercial hit potential across every demo...',
  'Checking chorus lift and 15-second viral hooks...',
  'Benchmarking audio specs against chart hit data...',
  'Scanning groove & short-form replay magnetism...',
  'Auditioning vocal presence and low-end punch...',
  'Crowning the #1 focus track for your release...',
];

const SAMPLE_ALBUM_TRACKS = [
  {
    file_name: '01_Neon_Rush_(Demo_Master).wav',
    detected_genre: 'k-pop',
    genre_confidence: 94,
    prediction_tier: 2,
    dual_scores: { genre_score: 88.6, global_score: 85.2, trend_bonus: 1.8 },
    dual_brain: {
      final_hit_score: 88.6,
      left_brain_ml: { score: 89.5, global_score: 86.0 },
      right_brain_dl: { score: 84.5, comment: '상업 차트급 해상도와 단단한 로우엔드 펀치감이 확보된 트랙입니다.' },
    },
    extracted_features: {
      tempo: 126, key: 1, mode: 0, key_name: 'C# Minor', loudness: -5.8,
      danceability: 0.84, energy: 0.89, valence: 0.74, acousticness: 0.08, speechiness: 0.11, liveness: 0.14,
    },
    timeline: [
      { name: 'Intro', energy: 52, loudness: -8.9 },
      { name: 'Verse', energy: 66, loudness: -7.6 },
      { name: 'Chorus', energy: 94, loudness: -5.2 },
      { name: 'Outro', energy: 74, loudness: -6.8 },
    ],
    viral_hook: { label: '0:48 ~ 1:03', start_sec: 48, viral_score: 95 },
    similar_tracks: [
      { title: 'Supernova', artist: 'aespa', genre: 'K-POP', similarity: 89.4 },
    ],
    vocal_match: {
      tone: '트렌디한 에어리(Airy) 팔세토 & 리드미컬 팝 보컬',
      artists: 'aespa, NewJeans, Sabrina Carpenter 스타일',
    },
    feedback: [
      { status: 'good', category: '48kHz 스펙트럼 밸런스 합격' },
      { status: 'good', category: '상업 스트리밍 최적 음압(-5.8dB) 확보' },
      { status: 'good', category: 'Verse→Chorus 다이내믹 폭발력 우수' },
    ],
  },
  {
    file_name: '02_Midnight_Call_(Groove_Ver).mp3',
    detected_genre: 'pop',
    genre_confidence: 91,
    prediction_tier: 2,
    dual_scores: { genre_score: 84.2, global_score: 89.4, trend_bonus: 1.5 },
    dual_brain: {
      final_hit_score: 84.2,
      left_brain_ml: { score: 85.0, global_score: 90.2 },
      right_brain_dl: { score: 81.0, comment: '세련된 스테레오 공간감과 매끄러운 보컬 밸런스가 돋보입니다.' },
    },
    extracted_features: {
      tempo: 114, key: 5, mode: 0, key_name: 'F Minor', loudness: -6.6,
      danceability: 0.81, energy: 0.78, valence: 0.62, acousticness: 0.14, speechiness: 0.08, liveness: 0.12,
    },
    timeline: [
      { name: 'Intro', energy: 48, loudness: -9.2 },
      { name: 'Verse', energy: 64, loudness: -7.8 },
      { name: 'Chorus', energy: 84, loudness: -6.1 },
      { name: 'Outro', energy: 68, loudness: -7.5 },
    ],
    viral_hook: { label: '0:52 ~ 1:07', start_sec: 52, viral_score: 89 },
    similar_tracks: [
      { title: 'Blinding Lights', artist: 'The Weeknd', genre: 'POP', similarity: 88.1 },
    ],
    vocal_match: {
      tone: '그루비한 싱잉랩 & 로우·미드 펀치 보컬',
      artists: 'The Weeknd, 정국(Jung Kook), Dua Lipa 스타일',
    },
    feedback: [
      { status: 'good', category: '글로벌 팝 스트리밍 표준 스펙 부합' },
      { status: 'good', category: '상업 마스터링 음압(-6.6dB) 안정권' },
      { status: 'warning', category: '후렴 스테레오 폭 소폭 확장 여지' },
    ],
  },
  {
    file_name: '03_TikTok_Bounce_Challenge.mp3',
    detected_genre: 'hip-hop',
    genre_confidence: 89,
    prediction_tier: 2,
    dual_scores: { genre_score: 81.5, global_score: 79.8, trend_bonus: 1.2 },
    dual_brain: {
      final_hit_score: 81.5,
      left_brain_ml: { score: 82.8, global_score: 80.5 },
      right_brain_dl: { score: 76.5, comment: '중독성 강한 808 바운스를 갖췄으나 초저역 부밍 정리가 권장됩니다.' },
    },
    extracted_features: {
      tempo: 102, key: 7, mode: 1, key_name: 'G Major', loudness: -6.9,
      danceability: 0.92, energy: 0.83, valence: 0.81, acousticness: 0.05, speechiness: 0.19, liveness: 0.16,
    },
    timeline: [
      { name: 'Intro', energy: 60, loudness: -8.4 },
      { name: 'Verse', energy: 65, loudness: -7.9 },
      { name: 'Chorus', energy: 93, loudness: -5.9 },
      { name: 'Outro', energy: 70, loudness: -7.4 },
    ],
    viral_hook: { label: '0:18 ~ 0:33', start_sec: 18, viral_score: 98 },
    similar_tracks: [
      { title: 'Seven (feat. Latto)', artist: 'Jung Kook', genre: 'K-POP', similarity: 87.3 },
    ],
    vocal_match: {
      tone: '그루비한 싱잉랩(Singing-Rap) & 펀치 보컬',
      artists: '박재범(Jay Park), Drake, ZICO 스타일',
    },
    feedback: [
      { status: 'warning', category: '220Hz 중저역 부밍 다이나믹 EQ 컷 권장' },
      { status: 'good', category: '음압 및 리듬 트랜지언트 타격감 최상' },
      { status: 'good', category: '초반 30초 내 강력한 바이럴 훅 배치' },
    ],
  },
  {
    file_name: '04_Velvet_Masterpiece_(Final_Mix).wav',
    detected_genre: 'r-n-b',
    genre_confidence: 92,
    prediction_tier: 2,
    dual_scores: { genre_score: 83.4, global_score: 82.0, trend_bonus: 1.4 },
    dual_brain: {
      final_hit_score: 83.4,
      left_brain_ml: { score: 82.5, global_score: 81.0 },
      right_brain_dl: { score: 86.2, comment: '클린 마스터 완성도가 후보곡 중 가장 뛰어나 즉시 발매 가능한 음질입니다.' },
    },
    extracted_features: {
      tempo: 94, key: 9, mode: 0, key_name: 'A Minor', loudness: -6.4,
      danceability: 0.75, energy: 0.73, valence: 0.54, acousticness: 0.22, speechiness: 0.09, liveness: 0.11,
    },
    timeline: [
      { name: 'Intro', energy: 45, loudness: -9.1 },
      { name: 'Verse', energy: 62, loudness: -7.6 },
      { name: 'Chorus', energy: 82, loudness: -6.0 },
      { name: 'Outro', energy: 58, loudness: -8.0 },
    ],
    viral_hook: { label: '1:02 ~ 1:17', start_sec: 62, viral_score: 84 },
    similar_tracks: [
      { title: 'LOVE DIVE', artist: 'IVE', genre: 'K-POP', similarity: 85.8 },
    ],
    vocal_match: {
      tone: '매혹적인 중저음 브레스 & 소울풀 R&B 보컬',
      artists: 'DEAN, 백예린, SZA 스타일',
    },
    feedback: [
      { status: 'good', category: '48kHz 5-Band 스펙트럼 & 스테레오 밸런스 최상' },
      { status: 'good', category: '상업 스트리밍 최적 음압(-6.4dB) & 다이내믹 확보' },
      { status: 'good', category: '기승전결 다이내믹 구성 완벽' },
    ],
  },
  {
    file_name: '05_Starlight_Acoustic_(Rough_Demo).mp3',
    detected_genre: 'indie',
    genre_confidence: 88,
    prediction_tier: 1,
    dual_scores: { genre_score: 64.8, global_score: 59.2, trend_bonus: -0.8 },
    dual_brain: {
      final_hit_score: 64.8,
      left_brain_ml: { score: 66.0, global_score: 60.0 },
      right_brain_dl: { score: 59.5, comment: '감성적인 코드 진행이 좋으나 데모 단계의 낮은 음압 보강이 필요합니다.' },
    },
    extracted_features: {
      tempo: 88, key: 0, mode: 1, key_name: 'C Major', loudness: -10.8,
      danceability: 0.54, energy: 0.48, valence: 0.42, acousticness: 0.68, speechiness: 0.05, liveness: 0.18,
    },
    timeline: [
      { name: 'Intro', energy: 34, loudness: -13.2 },
      { name: 'Verse', energy: 46, loudness: -11.5 },
      { name: 'Chorus', energy: 62, loudness: -9.8 },
      { name: 'Outro', energy: 40, loudness: -12.4 },
    ],
    viral_hook: { label: '1:12 ~ 1:27', start_sec: 72, viral_score: 71 },
    similar_tracks: [
      { title: '밤양갱', artist: '비비(BIBI)', genre: 'INDIE', similarity: 83.2 },
    ],
    vocal_match: {
      tone: '담백한 중저음 브레스 & 감성 인디 보컬',
      artists: '아이유(IU), 10CM, 폴킴 스타일',
    },
    feedback: [
      { status: 'warning', category: '마스터링 음압 부족(-10.8dB) 보강 권장' },
      { status: 'warning', category: '보컬 전면 존재감(Presence) 부스트 필요' },
      { status: 'good', category: '어쿠스틱 배음 및 감성 무드 우수' },
    ],
  },
];

// KKIRI 단일 타이틀 공식: 곡 대중성(45%) · 킬링파트(25%) · 후렴·그루브(15%) · 사운드 완성도(15%)
function evaluateTrackForTitle(track) {
  const genreScore = Number(
    track.dual_scores?.title_genre_score ??
      track.dual_scores?.genre_score ??
      track.dual_brain?.final_hit_score ??
      70
  );
  const globalScore = Number(
    track.dual_scores?.title_global_score ?? track.dual_scores?.global_score ?? genreScore
  );
  const dlScore = Number(track.dual_brain?.right_brain_dl?.score ?? 72);
  const viralScore = Number(track.viral_hook?.viral_score ?? 75);

  const feats = track.extracted_features || {};
  const groovePct = Math.round((feats.danceability ?? 0.65) * 100);
  const energyPct = Math.round((feats.energy ?? 0.7) * 100);
  const valencePct = Math.round((feats.valence ?? 0.55) * 100);
  const acousticPct = Math.round((feats.acousticness ?? 0.2) * 100);
  const loudness = Number(feats.loudness ?? -8.0);
  const tempo = Math.round(feats.tempo ?? 118);
  const keyName = feats.key_name || getKeyName(feats.key ?? 0, feats.mode ?? 1);

  const tl = track.timeline || [];
  const verseE = tl[1]?.energy ?? 60;
  const chorusE = tl[2]?.energy ?? 78;
  const chorusJump = Math.max(0, chorusE - verseE);
  const chorusJumpScore = Math.min(98, 55 + chorusJump * 1.6);

  const feedbacks = track.feedback || [];
  const goodCount = feedbacks.filter((f) => f.status === 'good').length;
  const totalFb = Math.max(1, feedbacks.length);
  const soundDoctorReadyScore = Math.round((goodCount / totalFb) * 100);

  const viralStartSec = Number(track.viral_hook?.start_sec ?? 45);
  const hookTimingScore = viralStartSec <= 45 ? 92 : viralStartSec <= 65 ? 84 : 72;

  const appealScore = Number((genreScore * 0.72 + globalScore * 0.28).toFixed(1));
  const hookPowerScore = Number((viralScore * 0.75 + hookTimingScore * 0.25).toFixed(1));
  const driveScore = Number((chorusJumpScore * 0.55 + groovePct * 0.45).toFixed(1));
  const mixReadyScore = Number((dlScore * 0.70 + soundDoctorReadyScore * 0.30).toFixed(1));

  const titleScore = Number(
    (
      appealScore * 0.45 +
      hookPowerScore * 0.25 +
      driveScore * 0.15 +
      mixReadyScore * 0.15
    ).toFixed(1)
  );

  return {
    raw: track,
    fileName: track.file_name || 'Untitled Track',
    cleanName: (track.file_name || 'Untitled Track')
      .replace(/\.[^/.]+$/, '')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    genre: (track.detected_genre || track.genre || 'pop').toUpperCase(),
    genreScore,
    globalScore,
    dlScore,
    viralScore,
    viralLabel: track.viral_hook?.label || '0:45 ~ 1:00',
    viralStartSec,
    groovePct,
    energyPct,
    valencePct,
    acousticPct,
    loudness,
    tempo,
    keyName,
    verseE,
    chorusE,
    chorusJump,
    chorusJumpScore,
    goodCount,
    totalFb,
    soundDoctorReadyScore,
    appealScore,
    hookPowerScore,
    driveScore,
    mixReadyScore,
    titleScore,
  };
}

// 업로드된 다른 후보곡들과 비교해 1위 곡만의 상대적 강점과 선정 근거를 도출
function buildRelativeAdvantages(winner, allEvaluated, isEn = false) {
  const others = allEvaluated.filter((t) => t.fileName !== winner.fileName);
  const runnerUp = others[0] || null;
  const avgOf = (fn) =>
    others.length > 0
      ? others.reduce((acc, cur) => acc + fn(cur), 0) / others.length
      : fn(winner);

  const avgOtherScore = Number(avgOf((t) => t.titleScore).toFixed(1));
  const leadOverAvg = Number((winner.titleScore - avgOtherScore).toFixed(1));
  const leadOverRunnerUp = runnerUp
    ? Number((winner.titleScore - runnerUp.titleScore).toFixed(1))
    : 0;

  const avgAppeal = avgOf((t) => t.appealScore);
  const avgViral = avgOf((t) => t.viralScore);
  const avgJump = avgOf((t) => t.chorusJump);
  const avgGroove = avgOf((t) => t.groovePct);
  const avgMix = avgOf((t) => t.mixReadyScore);

  const dimensions = [
    {
      key: 'appeal',
      delta: winner.appealScore - avgAppeal,
      isTop: allEvaluated.every((t) => winner.appealScore >= t.appealScore - 0.05),
      tag: isEn
        ? 'Mass Appeal Lead'
        : allEvaluated.every((t) => winner.appealScore >= t.appealScore - 0.05)
          ? '대중성·경쟁력 1위'
          : '대중성 상위권',
      heroText: isEn
        ? `Mainstream appeal leads the other demos by ${(winner.appealScore - avgAppeal) >= 0 ? '+' : ''}${(winner.appealScore - avgAppeal).toFixed(1)} pts on average.`
        : `장르·글로벌 대중성 지표가 다른 후보곡 평균보다 ${(winner.appealScore - avgAppeal) >= 0 ? '+' : ''}${(winner.appealScore - avgAppeal).toFixed(1)}점 높아 첫인상 타율이 가장 안정적입니다.`,
      reasonTitle: isEn
        ? `Commercial Appeal Outperforms Batch Avg by ${(winner.appealScore - avgAppeal) >= 0 ? '+' : ''}${(winner.appealScore - avgAppeal).toFixed(1)} pts`
        : `다른 후보곡 평균 대비 곡 대중성 ${(winner.appealScore - avgAppeal) >= 0 ? '+' : ''}${(winner.appealScore - avgAppeal).toFixed(1)}점 우위`,
      reasonDesc: isEn
        ? `Beats the remaining ${others.length} track(s) in overall chart competitiveness (${winner.appealScore.toFixed(1)} vs. batch avg ${avgAppeal.toFixed(1)}).`
        : `함께 올린 ${others.length}곡 평균(${avgAppeal.toFixed(1)}점)보다 높은 ${winner.appealScore.toFixed(1)}점을 기록해 타이틀곡의 핵심인 대중적 흡입력이 가장 뛰어납니다.`,
    },
    {
      key: 'viral',
      delta: winner.viralScore - avgViral,
      isTop: allEvaluated.every((t) => winner.viralScore >= t.viralScore - 0.5),
      tag: isEn
        ? '15s Killing-Part Hook'
        : allEvaluated.every((t) => winner.viralScore >= t.viralScore - 0.5)
          ? '15초 킬링파트 1위'
          : '킬링파트 강점',
      heroText: isEn
        ? `15s hook (${winner.viralLabel}) beats the batch avg by ${(winner.viralScore - avgViral) >= 0 ? '+' : ''}${Math.round(winner.viralScore - avgViral)} pts${winner.viralStartSec <= 60 ? ' and hits within the first 60s' : ''}.`
        : `${winner.viralLabel} 킬링파트 흡입력이 다른 곡 평균보다 ${(winner.viralScore - avgViral) >= 0 ? '+' : ''}${Math.round(winner.viralScore - avgViral)}점 높${winner.viralStartSec <= 60 ? '고 초반 1분 안에 터집니다' : '습니다'}.`,
      reasonTitle: isEn
        ? `Stronger 15s Highlight Retention (${winner.viralLabel})`
        : `킬링파트(${winner.viralLabel}) 구간 숏폼·초반 몰입력 우위`,
      reasonDesc: isEn
        ? `The 15-second peak scores ${winner.viralScore} vs. ${avgViral.toFixed(0)} batch average, making it the sharpest snippet for reels and short-form teasers.`
        : `하이라이트 15초 후킹 지수가 ${winner.viralScore}점(다른 곡 평균 ${avgViral.toFixed(0)}점)으로, 숏폼 티저나 첫 1분 완청률을 붙잡는 힘이 가장 돋보입니다.`,
    },
    {
      key: 'chorusJump',
      delta: (winner.chorusJump - avgJump) * 0.9,
      isTop: allEvaluated.every((t) => winner.chorusJump >= t.chorusJump - 0.5),
      tag: isEn
        ? 'Chorus Drop Lift'
        : allEvaluated.every((t) => winner.chorusJump >= t.chorusJump - 0.5)
          ? '후렴 폭발력 1위'
          : '후렴 다이내믹 우위',
      heroText: isEn
        ? `Verse (${winner.verseE}%) → Chorus (${winner.chorusE}%) jumps +${winner.chorusJump}%p (${(winner.chorusJump - avgJump) >= 0 ? '+' : ''}${Math.round(winner.chorusJump - avgJump)}%p vs. other tracks).`
        : `벌스(${winner.verseE}%)→후렴(${winner.chorusE}%) 에너지 상승폭이 +${winner.chorusJump}%p로 다른 곡 평균보다 ${(winner.chorusJump - avgJump) >= 0 ? '+' : ''}${Math.round(winner.chorusJump - avgJump)}%p 더 극적입니다.`,
      reasonTitle: isEn
        ? `Verse → Chorus Lift (+${winner.chorusJump}%p) Leads the Album`
        : `후렴구 에너지 낙차(+${winner.chorusJump}%p)가 다른 곡보다 뚜렷함`,
      reasonDesc: isEn
        ? `Builds tension in the verse and releases +${winner.chorusJump}%p at the chorus compared to an average +${avgJump.toFixed(0)}%p across the other tracks.`
        : `다른 수록곡들의 평균 벌스→후렴 상승폭(+${avgJump.toFixed(0)}%p)과 비교해 대비가 선명해, 한 번 들었을 때 후렴 멜로디 각인이 잘 됩니다.`,
    },
    {
      key: 'groove',
      delta: (winner.groovePct - avgGroove) * 0.85,
      isTop: allEvaluated.every((t) => winner.groovePct >= t.groovePct - 1),
      tag: isEn ? 'Groove & Bounce' : '리듬 추진력 우위',
      heroText: isEn
        ? `Rhythm groove (${winner.groovePct}%) runs ${(winner.groovePct - avgGroove) >= 0 ? '+' : ''}${Math.round(winner.groovePct - avgGroove)}%p ahead of the other tracks (${winner.tempo} BPM).`
        : `리듬 그루브(${winner.groovePct}% · ${winner.tempo} BPM)가 다른 후보곡 평균보다 ${(winner.groovePct - avgGroove) >= 0 ? '+' : ''}${Math.round(winner.groovePct - avgGroove)}%p 앞서 몸을 움직이게 합니다.`,
      reasonTitle: isEn
        ? `Higher Rhythm Drive (${winner.groovePct}% vs. ${avgGroove.toFixed(0)}% avg)`
        : `후보곡 중 가장 탄탄한 리듬 추진력 (${winner.groovePct}%)`,
      reasonDesc: isEn
        ? `At ${winner.tempo} BPM, rhythm bounce beats the remaining tracks by ${(winner.groovePct - avgGroove) >= 0 ? '+' : ''}${Math.round(winner.groovePct - avgGroove)}%p, supporting repeat streaming.`
        : `다른 후보곡 평균 그루브(${avgGroove.toFixed(0)}%) 대비 리듬의 탄력과 반복 재생 몰입도가 높습니다.`,
    },
    {
      key: 'mix',
      delta: winner.mixReadyScore - avgMix,
      isTop: allEvaluated.every((t) => winner.mixReadyScore >= t.mixReadyScore - 0.5),
      tag: isEn ? 'Mix Polish' : '사운드 완성도 우위',
      heroText: isEn
        ? `Mix polish beats the batch avg by ${(winner.mixReadyScore - avgMix) >= 0 ? '+' : ''}${(winner.mixReadyScore - avgMix).toFixed(1)} pts (${winner.goodCount}/${winner.totalFb} checks passed).`
        : `사운드 닥터 기준 ${winner.goodCount}/${winner.totalFb} 항목을 통과해 다른 후보곡 평균보다 완성도가 +${(winner.mixReadyScore - avgMix).toFixed(1)}점 앞섭니다.`,
      reasonTitle: isEn
        ? `Release-Ready Mix Balance (${winner.goodCount}/${winner.totalFb} checks passed)`
        : `즉시 발매에 가장 가까운 사운드 완성도 (${winner.goodCount}/${winner.totalFb} 합격)`,
      reasonDesc: isEn
        ? `Holds a +${(winner.mixReadyScore - avgMix).toFixed(1)} pt edge in neural audio polish and loudness stability (${winner.loudness} LUFS).`
        : `다른 후보곡 평균보다 믹싱 밸런스·음질 완성도가 +${(winner.mixReadyScore - avgMix).toFixed(1)}점 높아 추가 수정 부담이 적습니다.`,
    },
  ];

  const positiveDims = dimensions
    .filter((d) => d.delta > 0.4)
    .sort((a, b) => (b.isTop ? 3 : 0) + b.delta - ((a.isTop ? 3 : 0) + a.delta));
  const fallbackDims = [...dimensions].sort((a, b) => b.delta - a.delta);
  const chosenDims = (positiveDims.length >= 3 ? positiveDims : fallbackDims).slice(0, 3);

  const heroAdvantages = chosenDims.map((d) => ({
    tag: d.tag,
    text: d.heroText,
  }));

  const detailedReasons = [
    {
      tag: isEn ? '#1 KKIRI Title Score' : '종합 타이틀 1위',
      title: isEn
        ? `Scored ${winner.titleScore} — ${leadOverAvg >= 0 ? `+${leadOverAvg}` : leadOverAvg} pts above the other ${others.length} track(s)`
        : `KKIRI 타이틀 지수 ${winner.titleScore}점 (다른 ${others.length}곡 평균 대비 ${leadOverAvg >= 0 ? '+' : ''}${leadOverAvg}점)`,
      desc: runnerUp
        ? isEn
          ? `Leads #2 "${runnerUp.cleanName}" (${runnerUp.titleScore}) by +${leadOverRunnerUp} pts across Appeal (45%), Hook (25%), Drive (15%), and Mix Polish (15%).`
          : `대중성 · 킬링파트 · 후렴 에너지 · 사운드 완성도 종합 비교에서 2위 「${runnerUp.cleanName}」(${runnerUp.titleScore}점)을 +${leadOverRunnerUp}점 차로 앞섰습니다.`
        : isEn
          ? `Ranked #1 across commercial appeal, hook power, and mix balance.`
          : `대중성 · 킬링파트 · 사운드 완성도 전반에서 가장 균형 잡힌 경쟁력을 보였습니다.`,
    },
    ...chosenDims.map((d) => ({
      tag: d.tag,
      title: d.reasonTitle,
      desc: d.reasonDesc,
    })),
  ];

  // 다른 곡 중 사운드 완성도(믹싱/마스터링)가 더 높은 트랙이 있으면 솔직한 비교 코멘트 추가
  const topMixTrack = [...allEvaluated].sort((a, b) => b.mixReadyScore - a.mixReadyScore)[0];
  if (topMixTrack && topMixTrack.fileName !== winner.fileName && topMixTrack.mixReadyScore - winner.mixReadyScore >= 2.0) {
    detailedReasons.push({
      tag: isEn ? 'Mix Polish Note' : '다른 후보곡과 비교 팁',
      title: isEn
        ? `"${topMixTrack.cleanName}" currently leads in raw mix polish (+${(topMixTrack.mixReadyScore - winner.mixReadyScore).toFixed(1)} pts)`
        : `사운드 믹스 안정성은 「${topMixTrack.cleanName}」이 조금 더 앞섭니다`,
      desc: isEn
        ? `However, "${winner.cleanName}" wins #1 overall on hook power and commercial potential. Running AI Mastering or tightening the mix will lock in its lead.`
        : `현재 믹스·음압 마감 점수는 「${topMixTrack.cleanName}」이 +${(topMixTrack.mixReadyScore - winner.mixReadyScore).toFixed(1)}점 높지만, 곡 자체의 흥행력과 킬링파트 임팩트가 「${winner.cleanName}」이 압도적이라 1위로 선정되었습니다. AI 마스터링으로 마무리하면 1위 타이틀로 손색없습니다.`,
    });
  } else {
    const simTop = winner.raw.similar_tracks?.[0];
    if (simTop) {
      detailedReasons.push({
        tag: isEn ? 'Chart Reference' : '차트 레퍼런스 매칭',
        title: isEn
          ? `Shares ${simTop.similarity}% sonic DNA with "${simTop.title} - ${simTop.artist}"`
          : `차트 레퍼런스곡 「${simTop.title} - ${simTop.artist}」과 사운드 DNA ${simTop.similarity}% 일치`,
        desc: isEn
          ? `Tempo (${winner.tempo} BPM) and energy (${winner.energyPct}%) align closely with a proven commercial release.`
          : `템포(${winner.tempo} BPM)와 에너지(${winner.energyPct}%) 배합이 차트에서 검증된 상업 발매곡의 흐름과 닮아 있습니다.`,
      });
    }
  }

  return {
    heroAdvantages,
    detailedReasons,
    avgOtherScore,
    leadOverAvg,
    leadOverRunnerUp,
  };
}

// 순위별 앨범 내 포지션(역할) 자동 배정
function assignAlbumRole(track, rank, winner, isEn = false) {
  if (isEn) {
    if (rank === 0) {
      return {
        roleBadge: 'Main Title',
        roleColor: '#1ed760',
        roleReason: 'Undisputed #1 focus single to drive chart performance and album buzz.',
      };
    }
    if (rank === 1) {
      const moodDiff = Math.abs(track.valencePct - winner.valencePct);
      return {
        roleBadge: 'Pre-Release · Sub Title',
        roleColor: '#38bdf8',
        roleReason:
          moodDiff >= 15
            ? `Offers contrasting mood (${track.valencePct}% vs. ${winner.valencePct}% brightness)—ideal as a pre-release or double title.`
            : `Near-title hit potential (${track.genreScore} score), perfect for a follow-up single or pre-release drop.`,
      };
    }
    if (track.viralScore >= 88 || track.groovePct >= 80) {
      return {
        roleBadge: 'Viral B-Side',
        roleColor: '#a855f7',
        roleReason: `High 15s viral score (${track.viralScore}) & groove (${track.groovePct}%) built for short-form dance challenges and sleeper hits.`,
      };
    }
    if (track.acousticPct >= 40 || track.valencePct <= 48) {
      return {
        roleBadge: 'Mood Maker',
        roleColor: '#fbbf24',
        roleReason: `Deep emotional texture (brightness ${track.valencePct}%, acoustic ${track.acousticPct}%) anchoring the album's mid-to-late narrative.`,
      };
    }
    if (track.soundDoctorReadyScore < 50 || track.loudness < -10.0) {
      return {
        roleBadge: 'Needs Polish',
        roleColor: '#f87171',
        roleReason: `Strong melodic raw material that will shine once loudness (${track.loudness}dB) and mix balance are tightened.`,
      };
    }
    return {
      roleBadge: 'Album Core',
      roleColor: '#60a5fa',
      roleReason: `Solid energy (${track.energyPct}%) and ${track.tempo} BPM drive supporting the core pacing of the release.`,
    };
  }

  if (rank === 0) {
    return {
      roleBadge: '메인 타이틀 (Main Title)',
      roleColor: '#1ed760',
      roleReason: '앨범의 대중적 화제성과 차트 성적을 견인할 부동의 1순위 타이틀 트랙',
    };
  }
  if (rank === 1) {
    const moodDiff = Math.abs(track.valencePct - winner.valencePct);
    return {
      roleBadge: '선공개 · 더블 타이틀 (Sub Title)',
      roleColor: '#38bdf8',
      roleReason:
        moodDiff >= 15
          ? `메인 타이틀과 상반된 무드(밝기 ${track.valencePct}% vs ${winner.valencePct}%)로 앨범의 스펙트럼을 넓혀줄 최적의 더블 타이틀/선공개곡`
          : `메인 타이틀 못지않은 히트 포텐셜(${track.genreScore}점)로 컴백 후속 활동이나 선공개 싱글에 적합한 트랙`,
    };
  }
  if (track.viralScore >= 88 || track.groovePct >= 80) {
    return {
      roleBadge: '숏폼·릴스 공략 트랙 (Viral B-Side)',
      roleColor: '#a855f7',
      roleReason: `15초 바이럴 점수(${track.viralScore}점)와 그루브(${track.groovePct}%)가 뛰어나 댄스 챌린지·수록곡 역주행을 노릴 수 있는 히든 카드`,
    };
  }
  if (track.acousticPct >= 40 || track.valencePct <= 48) {
    return {
      roleBadge: '앨범 무드·감성 트랙 (Mood Maker)',
      roleColor: '#fbbf24',
      roleReason: `깊이 있는 감성(밝기 ${track.valencePct}%, 어쿠스틱 ${track.acousticPct}%)으로 앨범 중후반부의 몰입도와 서사를 완성하는 수록곡`,
    };
  }
  if (track.soundDoctorReadyScore < 50 || track.loudness < -10.0) {
    return {
      roleBadge: '리빌딩 후 수록 권장 (Needs Polish)',
      roleColor: '#f87171',
      roleReason: `멜로디·아이디어 원석은 좋으나 음압(${track.loudness}dB) 및 믹싱 밸런스 보강 후 수록할 때 가치가 살아나는 트랙`,
    };
  }
  return {
    roleBadge: '퍼포먼스·에너지 수록곡 (Album Core)',
    roleColor: '#60a5fa',
    roleReason: `탄탄한 에너지(${track.energyPct}%)와 ${track.tempo} BPM 템포감으로 앨범의 허리를 받쳐주는 핵심 수록곡`,
  };
}

export default function TitleSelector({
  lang = 'ko',
  hubEmbedded = false,
  user = null,
  shellTokens = 0,
  onConsumeShells,
  onSyncShellTokens = null,
  onOpenAuth,
  onOpenShop = null,
  onOpenCoverWithTrack = null,
  onOpenRhyme = null,
}) {
  const isEn = lang === 'en';
  const navigate = useNavigate();
  const { enqueueFile } = useStudioPipeline();
  const { isHubEconomyActive, economy: hubEconomy, consumeFeature, refundFeature, openMissionsModal } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const isHubAdmin = Boolean(useUnifiedEconomy && hubEconomy?.is_admin);
  const epShellCost = Number(hubEconomy?.daily_pass?.title_ep_shell_cost ?? 3);
  const fullShellCost = Number(hubEconomy?.daily_pass?.title_shell_cost ?? ALBUM_SHELL_COST);
  const { current: gpCurrent, isPlaying: gpIsPlaying, playTrack } = useGlobalPlayer();
  const funMessages = isEn ? FUN_LOADING_MESSAGES_EN : FUN_LOADING_MESSAGES;

  const [files, setFiles] = useState([]);
  const genre = 'auto';
  const explicit = 0;
  const [dragActive, setDragActive] = useState(false);

  const pricing = computeTitlePickerCost(files.length > 0 ? files.length : 2, {
    useUnifiedEconomy,
    isHubAdmin,
    epCost: epShellCost,
    fullCost: fullShellCost,
  });
  const effectiveCost = pricing.cost;

  const [analyzing, setAnalyzing] = useState(false);
  const [progressIdx, setProgressIdx] = useState(0);
  const [currentTrackName, setCurrentTrackName] = useState('');
  const [rawResults, setRawResults] = useState([]);
  const [funMsgIdx, setFunMsgIdx] = useState(0);
  const [showSlowNotice, setShowSlowNotice] = useState(false);
  const [shellError, setShellError] = useState('');
  const [showShellConfirm, setShowShellConfirm] = useState(false);

  useRegisterWorkGuard('creative-title-picker', {
    active: Boolean(files.length > 0 || analyzing || rawResults.length > 0),
    processing: Boolean(analyzing),
    labelKo: '타이틀 선정',
    labelEn: 'Title Picker',
  });

  const [resultTab, setResultTab] = useState('tracklist');
  const [expandedTrack, setExpandedTrack] = useState(null);
  const [blindMode, setBlindMode] = useState(false);
  const [blindRevealed, setBlindRevealed] = useState(false);
  const [abPlayingSide, setAbPlayingSide] = useState(''); // '' | 'A' | 'B'
  const [showDeltaTable, setShowDeltaTable] = useState(false);

  const fileInputRef = useRef(null);
  const fileUrlMapRef = useRef(new Map());
  const abAudioRef = useRef(null);
  const abCtxRef = useRef(null);
  const abGainRef = useRef(null);
  const abStopTimerRef = useRef(null);

  const stopBlindAb = () => {
    if (abStopTimerRef.current) {
      clearTimeout(abStopTimerRef.current);
      abStopTimerRef.current = null;
    }
    if (abAudioRef.current) {
      try {
        abAudioRef.current.pause();
      } catch { /* ignore */ }
    }
    setAbPlayingSide('');
  };

  useEffect(() => {
    return () => {
      stopBlindAb();
      if (abCtxRef.current) {
        try {
          void abCtxRef.current.close();
        } catch { /* ignore */ }
        abCtxRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = fileUrlMapRef.current;
    const activeSet = new Set(files);
    for (const [f, url] of map.entries()) {
      if (!activeSet.has(f)) {
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
        map.delete(f);
      }
    }
  }, [files]);

  useEffect(() => {
    return () => {
      for (const url of fileUrlMapRef.current.values()) {
        try { URL.revokeObjectURL(url); } catch { /* ignore */ }
      }
      fileUrlMapRef.current.clear();
    };
  }, []);

  const getTrackItemForFile = (f) => {
    if (!(f instanceof File)) return null;
    let url = fileUrlMapRef.current.get(f);
    if (!url) {
      url = URL.createObjectURL(f);
      fileUrlMapRef.current.set(f, url);
    }
    return {
      id: `title:${f.name}:${f.size}`,
      title: f.name,
      artist: '스튜디오 · 타이틀 후보',
      src: url,
      source: 'studio',
    };
  };

  const playTitleCandidate = (fileOrName) => {
    const targetFile =
      fileOrName instanceof File
        ? fileOrName
        : files.find((f) => f.name === fileOrName) || null;
    if (!targetFile) return;
    const targetTrack = getTrackItemForFile(targetFile);
    if (!targetTrack) return;
    const queue = files.map(getTrackItemForFile).filter(Boolean);
    playTrack(targetTrack, queue);
  };

  useEffect(() => {
    if (!analyzing) {
      setShowSlowNotice(false);
      return;
    }
    const slowTimer = setTimeout(() => setShowSlowNotice(true), 4000);
    const timer = setInterval(() => {
      setFunMsgIdx((prev) => (prev + 1) % FUN_LOADING_MESSAGES.length);
    }, 2400);
    return () => {
      clearTimeout(slowTimer);
      clearInterval(timer);
    };
  }, [analyzing]);

  const handleAddFiles = async (fileList) => {
    if (!fileList || fileList.length === 0) return;
    const incoming = Array.from(fileList).filter((f) =>
      /\.(mp3|wav|m4a|flac|ogg)$/i.test(f.name) || f.type.startsWith('audio/')
    );
    if (incoming.length === 0) {
      alert(
        isEn
          ? 'Only audio files (.mp3, .wav, .m4a, .flac) can be added.'
          : '오디오 파일(.mp3, .wav, .m4a, .flac)만 추가할 수 있습니다.'
      );
      return;
    }

    const checks = await Promise.all(
      incoming.map(async (f) => ({ file: f, ...(await validateAudioFileClient(f, { isEn })) }))
    );
    const rejected = checks.filter((c) => !c.ok);
    const validFiles = checks.filter((c) => c.ok).map((c) => c.file);
    if (rejected.length > 0) {
      const previewMsgs = rejected
        .slice(0, 3)
        .map((r) => `• ${r.file.name}: ${r.message.replace(/^⚠️\s*/, '')}`)
        .join('\n');
      const moreLine =
        rejected.length > 3
          ? isEn
            ? `\n...and ${rejected.length - 3} more rejected.`
            : `\n...외 ${rejected.length - 3}곡이 제한을 초과해 제외되었습니다.`
          : '';
      alert(`${previewMsgs}${moreLine}`);
    }
    if (validFiles.length === 0) return;

    setFiles((prev) => {
      const existingNames = new Set(prev.map((p) => p.name));
      const deduped = validFiles.filter((f) => !existingNames.has(f.name));
      const merged = [...prev, ...deduped];
      if (merged.length > 10) {
        alert(
          isEn
            ? 'You can compare up to 10 tracks per session.'
            : '한 번에 최대 10곡까지 비교·선정할 수 있습니다.'
        );
        return merged.slice(0, 10);
      }
      return merged;
    });
  };

  const removeFile = (name) => {
    setFiles((prev) => prev.filter((f) => f.name !== name));
  };

  const handleRequestBatchAnalysis = () => {
    if (!user) {
      setShellError(
        useUnifiedEconomy
          ? isEn
            ? `Sign in to screen titles with ${effectiveCost} Mission Shells (earn daily free shells via Missions).`
            : `타이틀곡 선정은 로그인 후 미션 조개 ${effectiveCost}개로 이용할 수 있습니다.`
          : isEn
            ? `Sign in to run Album Multi-Track Screening (${effectiveCost} 🐚 Shells per run · 4 Welcome + 6 on 1st track analysis = 10 total!).`
            : `앨범 다중 분석은 로그인 후 이용할 수 있어요. (웰컴 4개 + 첫 1곡 분석 시 +6개 = 총 10개 선물!)`
      );
      onOpenAuth?.();
      return;
    }
    if (!isHubAdmin && Number(shellTokens) < effectiveCost) {
      setShellError(
        useUnifiedEconomy
          ? isEn
            ? `Not enough Mission Shells (${shellTokens}/${effectiveCost} · Complete daily missions to earn more)`
            : `미션 조개가 부족해요! (현재 ${shellTokens}개 / 필요 ${effectiveCost}개 · 오늘의 미션으로 조개를 모아보세요)`
          : isEn
            ? `Not enough 🐚 Shells (${shellTokens}/${effectiveCost} · Analyze 1 track daily for +1 Shell)`
            : `🐚 조개가 부족해요! (현재 ${shellTokens}개 / 필요 ${effectiveCost}개 · 매일 1곡 분석 시 +1개 선물)`
      );
      if (useUnifiedEconomy) {
        openMissionsModal();
      } else {
        onOpenShop?.({
          requiredShells: effectiveCost,
          featureName: isEn ? 'Multi-Track Title Picker' : '타이틀곡 선정',
        });
      }
      return;
    }
    if (files.length < 2) {
      alert(
        isEn
          ? 'Please drop at least 2 tracks to pick your lead single!'
          : '타이틀곡 선정을 위해 최소 2곡 이상의 음원 파일을 올려주세요!'
      );
      return;
    }
    setShellError('');
    if (isHubAdmin || effectiveCost === 0) {
      void handleStartBatchAnalysis();
      return;
    }
    setShowShellConfirm(true);
  };

  const handleStartBatchAnalysis = async () => {
    if (analyzing) return;
    setShowShellConfirm(false);
    setAnalyzing(true);
    setRawResults([]);
    setShellError('');
    stopBlindAb();
    setBlindRevealed(false);
    let hubConsumed = null;

    try {
      const accessToken = await getFreshAccessToken();
      if (!accessToken) {
        onOpenAuth?.();
        throw new Error(isEn ? 'Session expired. Please sign in again.' : '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
      }

      if (useUnifiedEconomy) {
        hubConsumed = await consumeFeature('title_picker', { trackCount: files.length });
      } else {
        const verifyRes = await fetch(`${API_BASE_URL}/api/verify-title-shells`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (verifyRes.status === 401 || verifyRes.status === 402) {
          const vData = await verifyRes.json().catch(() => ({}));
          throw new Error(vData?.detail || (isEn ? 'Shell verification failed.' : '조개 잔액 검증에 실패했습니다.'));
        }
      }

      const collected = new Array(files.length);
      let completedCount = 0;
      const concurrency = Math.min(2, files.length);
      let cursor = 0;

      const worker = async () => {
        while (cursor < files.length) {
          const i = cursor;
          cursor += 1;
          const f = files[i];
          setCurrentTrackName(f.name);

          const cacheKey = makePredictCacheKey(f, genre, explicit);
          let data = getCachedPrediction(cacheKey);
          if (!data) {
            const formData = new FormData();
            formData.append('file', f);
            formData.append('genre', genre);
            formData.append('explicit', explicit);
            formData.append('skip_master_cache', '1');

            const res = await fetch(`${API_BASE_URL}/api/predict`, {
              method: 'POST',
              body: formData,
            });
            data = await res.json().catch(() => ({}));
            if (res.status === 503) {
              throw new Error(data?.detail || KKIRI_BUSY_MSG);
            }
            if (data && data.status === 'success' && data.master_preview_id) {
              setCachedPrediction(cacheKey, data);
            }
          }
          if (data && data.status === 'success') {
            collected[i] = data;
            completedCount += 1;
            setProgressIdx(completedCount);
          } else {
            throw new Error(data?.detail || `${f.name} analysis failed`);
          }
        }
      };

      setProgressIdx(1);
      await Promise.all(Array.from({ length: concurrency }, () => worker()));

      if (!useUnifiedEconomy) {
        const consumeRes = await fetch(`${API_BASE_URL}/api/consume-title-shells`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${accessToken}` },
        });
        if (consumeRes.ok) {
          const cData = await consumeRes.json().catch(() => ({}));
          if (cData.tokens_remaining !== undefined && cData.tokens_remaining !== null) {
            onSyncShellTokens?.(cData.tokens_remaining);
          }
        } else if (consumeRes.status === 404) {
          const spent = await onConsumeShells?.(effectiveCost);
          if (spent === false) {
            throw new Error(isEn ? 'Failed to deduct shells. Please check your balance.' : '조개 차감에 실패했어요. 보유 조개를 확인해 주세요.');
          }
        } else {
          const cData = await consumeRes.json().catch(() => ({}));
          throw new Error(cData?.detail || (isEn ? 'Failed to deduct shells. Please check your balance.' : '조개 차감에 실패했어요. 보유 조개를 확인해 주세요.'));
        }
      }
      setRawResults(collected);
      setResultTab('tracklist');
      setExpandedTrack(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      if (useUnifiedEconomy && hubConsumed) {
        await refundFeature('title_picker', hubConsumed.shells_spent);
      }
      alert(
        isEn
          ? `Analysis failed: ${err.message || 'Server connection error'}`
          : `분석 중 오류가 발생했습니다: ${err.message || '서버 연결 오류'}`
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleLoadSampleAlbum = () => {
    setRawResults(SAMPLE_ALBUM_TRACKS);
    setResultTab('tracklist');
    setExpandedTrack(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // KKIRI 타이틀 선정 종합 점수 기준 순위 정렬
  const evaluatedList = rawResults.map(evaluateTrackForTitle);
  const rankedList = [...evaluatedList].sort((a, b) => b.titleScore - a.titleScore);
  const rankMap = new Map(rankedList.map((t, idx) => [t.fileName, idx]));

  const winner = rankedList[0] || null;
  const runnerUp = rankedList[1] || null;
  const relativeInfo = winner
    ? buildRelativeAdvantages(winner, rankedList, isEn)
    : {
        heroAdvantages: [],
        detailedReasons: [],
        avgOtherScore: 0,
        leadOverAvg: 0,
        leadOverRunnerUp: 0,
      };

  // 추천 트랙리스트 배치
  const buildRecommendedTracklist = (tracks) => {
    if (tracks.length <= 2) return tracks;
    const mainTitle = tracks[0];
    const subTitle = tracks[1];
    const rest = tracks.slice(2);
    const sortedRest = [...rest].sort((a, b) => (a.acousticPct - b.acousticPct) || (b.energyPct - a.energyPct));
    const finale = sortedRest.pop();
    return [subTitle, mainTitle, ...sortedRest, finale].filter(Boolean);
  };

  // =====================================================================
  // 1. 분석 진행 중 화면 (실시간 순차 큐 표시)
  // =====================================================================
  if (analyzing) {
    const pct = Math.round((progressIdx / Math.max(1, files.length)) * 100);
    const currentLeader =
      rawResults.length > 0
        ? [...rawResults].sort(
            (a, b) =>
              (b.dual_scores?.title_genre_score ?? b.dual_scores?.genre_score ?? 0) -
              (a.dual_scores?.title_genre_score ?? a.dual_scores?.genre_score ?? 0)
          )[0]
        : null;

    return (
      <div className="app-stage-container">
        <div className="glass-panel loading-studio-card" style={{ padding: '28px 20px' }}>
          <div className="kkiri-loading-stage">
            <img src="/kkiri-loading.webp" alt="KKIRI" />
          </div>
          <div style={{ fontSize: '12px', color: '#1ed760', fontWeight: 800, marginBottom: '6px' }}>
            {isEn
              ? `TITLE TRACK SCREENING (Track ${progressIdx} / ${files.length})`
              : `TITLE TRACK SCREENING (${progressIdx} / ${files.length}곡 진행 중)`}
          </div>

          {/* 롤링되는 재밌는 메인 문구 */}
          <h3
            style={{
              fontSize: '19px',
              fontWeight: 900,
              color: '#ffffff',
              marginBottom: '8px',
              lineHeight: 1.35,
              minHeight: '28px',
            }}
          >
            {funMessages[funMsgIdx]}
          </h3>

          {/* 현재 듣고 있는 곡 표시 */}
          <div
            style={{
              display: 'inline-block',
              fontSize: '12.5px',
              color: '#e9d5ff',
              background: 'rgba(139, 92, 246, 0.16)',
              border: '1px solid rgba(139, 92, 246, 0.4)',
              padding: '5px 13px',
              borderRadius: '999px',
              fontWeight: 700,
              marginBottom: '16px',
            }}
          >
            {isEn ? `Auditioning: '${currentTrackName}'` : `현재 청취 중: ‘${currentTrackName}’`}
          </div>

          <div className="bar-track" style={{ height: '10px', marginBottom: '16px' }}>
            <div
              className="bar-fill"
              style={{
                width: `${pct}%`,
                background: 'linear-gradient(90deg, #1ed760, #38bdf8, #8b5cf6)',
                transition: 'width 0.35s ease',
              }}
            />
          </div>

          {showSlowNotice && (
            <div
              style={{
                marginBottom: '14px',
                padding: '10px 14px',
                borderRadius: '10px',
                background: 'rgba(56, 189, 248, 0.1)',
                border: '1px solid rgba(56, 189, 248, 0.28)',
                fontSize: '12.5px',
                color: '#bae6fd',
                lineHeight: 1.5,
              }}
            >
              <strong>
                {isEn
                  ? 'First-run analysis can take a few extra seconds.'
                  : '처음 분석할 땐 조금 오래 기다려도 걱정 마세요!'}
              </strong>
              <br />
              {isEn
                ? 'KKIRI is waking up the AI audio engine — '
                : 'KKIRI가 음악을 정밀하게 분석하는 중이니까요 '}
              <span style={{ color: '#94a3b8' }}>
                {isEn ? '(Next tracks process much faster!)' : '(다음 곡부터는 훨씬 빨라집니다!)'}
              </span>
            </div>
          )}

          {/* 실시간 잠정 1위 중계 배너 */}
          {currentLeader && (
            <div
              style={{
                background: 'rgba(30, 215, 96, 0.1)',
                border: '1px solid rgba(30, 215, 96, 0.35)',
                borderRadius: '10px',
                padding: '9px 12px',
                marginBottom: '12px',
                fontSize: '12px',
                color: '#d4d4d8',
              }}
            >
              <strong>{isEn ? 'Current Front-Runner:' : '현재 잠정 1위 선두:'}</strong>{' '}
              <span style={{ color: '#1ed760', fontWeight: 800 }}>{currentLeader.file_name}</span>{' '}
              ({currentLeader.dual_scores?.title_genre_score ?? currentLeader.dual_scores?.genre_score}{isEn ? ' pts' : '점'})
            </div>
          )}

          {rawResults.length > 0 && (
            <div style={{ textAlign: 'left', marginTop: '10px' }}>
              <div style={{ fontSize: '11.5px', color: '#a1a1aa', fontWeight: 700, marginBottom: '8px' }}>
                {isEn ? `✓ Completed Demos (${rawResults.length})` : `✓ 분석 완료된 후보곡 (${rawResults.length}곡)`}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {rawResults.map((r, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '12px',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      background: 'rgba(255,255,255,0.04)',
                      fontSize: '12px',
                    }}
                  >
                    <span
                      style={{
                        color: '#e4e4e7',
                        fontWeight: 600,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {r.file_name}
                    </span>
                    <strong style={{ color: '#1ed760', flexShrink: 0 }}>
                      {isEn
                        ? `Genre ${r.dual_scores?.title_genre_score ?? r.dual_scores?.genre_score} · Global ${r.dual_scores?.title_global_score ?? r.dual_scores?.global_score}`
                        : `장르 ${r.dual_scores?.title_genre_score ?? r.dual_scores?.genre_score}점 · 글로벌 ${r.dual_scores?.title_global_score ?? r.dual_scores?.global_score}점`}
                    </strong>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // =====================================================================
  // 2. 분석 완료 후 타이틀 선정 리포트 화면
  // =====================================================================
  if (rankedList.length >= 2 && winner) {
    const recommendedOrder = buildRecommendedTracklist(rankedList);
    const deltaRows = runnerUp ? buildVersionDeltaRows(winner, runnerUp, isEn) : [];
    const fileByName = new Map(files.map((f) => [f.name, f]));
    const winnerFile = fileByName.get(winner.fileName) || null;
    const runnerUpFile = runnerUp ? fileByName.get(runnerUp.fileName) || null : null;
    const canBlindAb = Boolean(winnerFile && runnerUpFile);
    const abCandidates = canBlindAb
      ? blindMode
        ? [
            { side: 'A', label: isEn ? 'Candidate A' : '후보 A', track: runnerUp, file: runnerUpFile },
            { side: 'B', label: isEn ? 'Candidate B' : '후보 B', track: winner, file: winnerFile },
          ]
        : [
            { side: 'A', label: winner.cleanName, track: winner, file: winnerFile },
            { side: 'B', label: runnerUp.cleanName, track: runnerUp, file: runnerUpFile },
          ]
      : [];

    const playBlindCandidate = (cand) => {
      if (!cand?.file) return;
      if (abPlayingSide === cand.side) {
        stopBlindAb();
        return;
      }
      stopBlindAb();
      let url = fileUrlMapRef.current.get(cand.file);
      if (!url) {
        url = URL.createObjectURL(cand.file);
        fileUrlMapRef.current.set(cand.file, url);
      }
      try {
        if (!abAudioRef.current) {
          const el = new Audio();
          el.crossOrigin = 'anonymous';
          abAudioRef.current = el;
        }
        const el = abAudioRef.current;
        el.src = url;
        const targetGain = computeLoudnessMatchGain(cand.track.loudness, -12);
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          if (!abCtxRef.current) {
            const ctx = new AudioCtx();
            const srcNode = ctx.createMediaElementSource(el);
            const gainNode = ctx.createGain();
            srcNode.connect(gainNode);
            gainNode.connect(ctx.destination);
            abCtxRef.current = ctx;
            abGainRef.current = gainNode;
          }
          if (abCtxRef.current.state === 'suspended') {
            void abCtxRef.current.resume();
          }
          if (abGainRef.current) {
            abGainRef.current.gain.value = targetGain;
          }
        }
        const startAt = Math.max(0, Number(cand.track.viralStartSec || 0));
        el.onloadedmetadata = () => {
          if (startAt > 0 && startAt < (el.duration || 0) - 2) {
            el.currentTime = startAt;
          }
        };
        el.onended = () => stopBlindAb();
        void el.play().then(() => {
          setAbPlayingSide(cand.side);
          abStopTimerRef.current = setTimeout(() => stopBlindAb(), 15000);
        }).catch(() => stopBlindAb());
      } catch {
        stopBlindAb();
      }
    };

    const handleDownloadBattleCard = () => {
      try {
        const canvas = document.createElement('canvas');
        renderBattleMatchupCardToCanvas(canvas, {
          isEn,
          rankedList,
          leadOverRunnerUp: relativeInfo.leadOverRunnerUp,
        });
        canvas.toBlob((blob) => {
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'kkiri_title_picker_card.png';
          document.body.appendChild(a);
          a.click();
          a.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          toast.success(isEn ? 'Saved 9:16 result card PNG.' : '9:16 결과 카드 PNG 저장 완료!');
        }, 'image/png');
      } catch {
        toast.error(isEn ? 'Failed to export card.' : '카드 저장 중 오류가 발생했습니다.');
      }
    };

    const handleSendToRelease = () => {
      const toSend = recommendedOrder.map((t) => fileByName.get(t.fileName)).filter(Boolean);
      if (toSend.length === 0) {
        toast.info(
          isEn
            ? 'Upload your own tracks (not sample) to send to Release.'
            : '샘플 대신 직접 올린 음원이 있을 때 릴리즈로 보낼 수 있어요.'
        );
        return;
      }
      toSend.forEach((f) => enqueueFile('audio', f, f.name));
      toast.success(
        isEn
          ? `Queued ${toSend.length} track(s) for Release in recommended order.`
          : `${toSend.length}곡을 추천 순서대로 릴리즈 대기열에 담았습니다.`,
        {
          action: {
            label: isEn ? 'Open Release' : '릴리즈로 이동',
            onClick: () => navigate('/release'),
          },
        }
      );
    };

    return (
      <div className="app-stage-container">
        {/* 상단 컨트롤 바 */}
        <div className="title-report-topbar">
          <span className="lounge-step-tag" style={{ margin: 0 }}>
            {isEn
              ? `KKIRI TITLE PICKER · ${rankedList.length} TRACKS`
              : `KKIRI 타이틀 선정 · ${rankedList.length}곡 심사 완료`}
          </span>
          <button
            type="button"
            className="title-reset-btn"
            onClick={() => {
              stopBlindAb();
              setRawResults([]);
              setExpandedTrack(null);
              setResultTab('tracklist');
              setBlindRevealed(false);
            }}
          >
            {isEn ? '← New Batch' : '← 다른 후보곡 심사하기'}
          </button>
        </div>

        {/* 1위 추천 타이틀곡 히어로 카드 */}
        <div className="title-winner-hero">
          <div className="title-winner-top">
            <span className="title-winner-badge">
              {isEn ? '#1 RECOMMENDED TITLE' : 'AI 추천 1위 타이틀'}
            </span>
            <span className="title-winner-meta">
              {winner.genre} · {winner.tempo} BPM · {winner.keyName}
            </span>
          </div>

          <h2 className="title-winner-name">{winner.cleanName}</h2>

          {/* 단일 통합 점수 배너 */}
          <div className="title-single-score-banner">
            <div className="title-single-score-left">
              <div className="title-single-score-label">
                {isEn ? 'KKIRI Title Score' : 'KKIRI 타이틀 지수'}
              </div>
              <div className="title-single-score-num">
                {winner.titleScore}
                <span>{isEn ? '' : '점'}</span>
              </div>
            </div>
            <div className="title-single-score-meta">
              <div className="title-single-score-rankline">
                {isEn
                  ? `#1 of ${rankedList.length} tracks · ${relativeInfo.leadOverAvg >= 0 ? '+' : ''}${relativeInfo.leadOverAvg} vs. avg`
                  : `후보 ${rankedList.length}곡 중 1위 · 평균 대비 ${relativeInfo.leadOverAvg >= 0 ? '+' : ''}${relativeInfo.leadOverAvg}점`}
                {runnerUp &&
                  (isEn
                    ? ` · +${relativeInfo.leadOverRunnerUp} vs. #2`
                    : ` · 2위 대비 +${relativeInfo.leadOverRunnerUp}점`)}
              </div>
              <div className="title-single-score-formula">
                {isEn
                  ? 'Balanced across chart appeal, killing-part hook, energy & sound polish'
                  : '대중성 · 킬링파트 · 후렴 에너지 · 사운드 완성도 종합 분석'}
              </div>
            </div>
          </div>

          {/* 다른 후보곡 대비 강점 요약 */}
          <div className="title-hero-adv-label">
            {isEn ? 'Why this beats the other uploaded tracks' : '다른 후보곡 대비 이 곡만의 강점'}
          </div>
          <div className="title-hero-highlights">
            {relativeInfo.heroAdvantages.map((adv, idx) => (
              <div key={idx} className="title-hero-hl-row">
                <span className="title-hero-hl-tag">{adv.tag}</span>
                <span className="title-hero-hl-title">{adv.text}</span>
              </div>
            ))}
          </div>

          {/* 액션 버튼 바: 9:16 결과 카드 · 릴리즈 직송 · 앨범 커버 만들기 */}
          <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={handleDownloadBattleCard}
              className="rounded-xl border border-violet-400/45 bg-violet-500/15 px-3.5 py-2 text-[12px] font-bold text-violet-200 transition hover:bg-violet-500/25"
            >
              {isEn ? 'Save 9:16 Result Card' : '9:16 결과 카드 저장'}
            </button>
            {files.length > 0 && (
              <button
                type="button"
                onClick={handleSendToRelease}
                className="rounded-xl border border-sky-400/45 bg-sky-500/15 px-3.5 py-2 text-[12px] font-bold text-sky-200 transition hover:bg-sky-500/25"
              >
                {isEn ? 'Queue Order to Release →' : '추천 순서로 릴리즈 보내기 →'}
              </button>
            )}
            {onOpenCoverWithTrack && (
              <button
                type="button"
                onClick={() =>
                  onOpenCoverWithTrack({
                    fileName: winner.fileName,
                    title: winner.cleanName,
                    genre: winner.raw?.detected_genre || winner.raw?.genre || winner.genre,
                  })
                }
                style={{
                  padding: '8px 14px',
                  borderRadius: '10px',
                  border: '1px solid rgba(30, 215, 96, 0.45)',
                  background: 'rgba(30, 215, 96, 0.14)',
                  color: '#4ade80',
                  fontSize: '12px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isEn ? 'Create Cover for #1 →' : '1위 곡으로 앨범 커버 만들기 →'}
              </button>
            )}
          </div>
        </div>

        {/* 동일 음량(LUFS-Matched) 15초 블라인드 A/B 비교 플레이어 */}
        {canBlindAb && (
          <div className="mb-3 rounded-2xl border border-white/[0.09] bg-[#131319] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-extrabold text-zinc-100">
                  {isEn
                    ? 'Loudness-Matched 15s A/B Audition (-12 LUFS)'
                    : '동일 음량 15초 블라인드 A/B 비교 (-12 LUFS)'}
                </div>
                <div className="text-[11.5px] text-zinc-400">
                  {isEn
                    ? 'Levels volume automatically so louder masters don’t trick your ears.'
                    : '음압 차이를 자동 보정해 큰 소리 착각 없이 순수 완성도만 비교해요.'}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopBlindAb();
                    setBlindMode((v) => !v);
                    setBlindRevealed(false);
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    blindMode
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      : 'border-white/15 bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  {blindMode
                    ? isEn
                      ? 'Blind ON'
                      : '블라인드 ON'
                    : isEn
                      ? 'Blind Test'
                      : '블라인드 모드'}
                </button>
                {blindMode && (
                  <button
                    type="button"
                    onClick={() => setBlindRevealed((v) => !v)}
                    className="rounded-lg border border-[#1ed760]/40 bg-[#1ed760]/12 px-2.5 py-1 text-[11px] font-bold text-[#4ade80]"
                  >
                    {blindRevealed
                      ? isEn
                        ? 'Hide Names'
                        : '정답 숨기기'
                      : isEn
                        ? 'Reveal Winner'
                        : '정답 공개'}
                  </button>
                )}
              </div>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {abCandidates.map((cand) => {
                const isPlayingThis = abPlayingSide === cand.side;
                const displayName =
                  blindMode && !blindRevealed
                    ? cand.label
                    : `${cand.track.cleanName} (${cand.track.titleScore}${isEn ? '' : '점'})`;
                return (
                  <button
                    key={cand.side}
                    type="button"
                    onClick={() => playBlindCandidate(cand)}
                    className={`flex items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
                      isPlayingThis
                        ? 'border-[#1ed760]/70 bg-[#1ed760]/15 text-white'
                        : 'border-white/10 bg-[#0b0b0f] text-zinc-200 hover:border-white/25'
                    }`}
                  >
                    <span className="truncate text-[12.5px] font-bold">
                      {isPlayingThis ? '⏸ ' : '▶ '}
                      {displayName}
                    </span>
                    <span className="font-mono-code shrink-0 text-[10.5px] text-zinc-400">
                      {cand.track.viralLabel}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 1위 vs 2위 상세 비교표 (접기/펼치기) */}
        {runnerUp && deltaRows.length > 0 && showDeltaTable && (
          <div className="mb-3 overflow-hidden rounded-2xl border border-white/[0.09] bg-[#131319]">
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-2.5">
              <span className="text-[12.5px] font-extrabold text-zinc-100">
                {isEn ? '#1 vs #2 Detail Comparison' : '1위 vs 2위 상세 비교'}
              </span>
              <span className="text-[11px] font-semibold text-zinc-400">
                {winner.cleanName} vs {runnerUp.cleanName}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[12px]">
                <thead className="bg-black/30 text-[11px] text-zinc-400">
                  <tr>
                    <th className="px-4 py-2 font-semibold">{isEn ? 'Metric' : '비교 항목'}</th>
                    <th className="px-3 py-2 text-right font-semibold text-[#4ade80]">#1</th>
                    <th className="px-3 py-2 text-right font-semibold">#2</th>
                    <th className="px-4 py-2 text-right font-semibold">{isEn ? 'Delta' : '차이'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.05]">
                  {deltaRows.map((row) => (
                    <tr key={row.label}>
                      <td className="px-4 py-2 font-semibold text-zinc-200">{row.label}</td>
                      <td className="font-mono-code px-3 py-2 text-right font-bold text-zinc-100">
                        {row.winnerVal}
                      </td>
                      <td className="font-mono-code px-3 py-2 text-right text-zinc-400">
                        {row.runnerUpVal}
                      </td>
                      <td
                        className={`font-mono-code px-4 py-2 text-right font-bold ${
                          row.tie
                            ? 'text-zinc-400'
                            : row.winnerAhead
                              ? 'text-[#4ade80]'
                              : 'text-amber-300'
                        }`}
                      >
                        {row.deltaLabel}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {runnerUp && (
          <div className="mb-3 flex justify-end">
            <button
              type="button"
              onClick={() => setShowDeltaTable((v) => !v)}
              className="text-[11.5px] font-semibold text-zinc-400 underline underline-offset-4 transition hover:text-zinc-200"
            >
              {showDeltaTable
                ? isEn
                  ? 'Hide #1 vs #2 Comparison'
                  : '1위 vs 2위 상세 비교표 접기'
                : isEn
                  ? 'Compare #1 vs #2 Metrics'
                  : '1위 vs 2위 상세 비교표 보기'}
            </button>
          </div>
        )}

        {/* 2분할 리포트 탭: 추천 트랙순서(전면) + 선정 근거 */}
        <div className="title-subtabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={resultTab === 'tracklist'}
            className={`title-subtab-btn${resultTab === 'tracklist' ? ' active' : ''}`}
            onClick={() => setResultTab('tracklist')}
          >
            <span className="title-subtab-top">
              <span className="title-subtab-num">01</span>
              <span>{isEn ? 'Recommended Order' : '추천 트랙순서'}</span>
            </span>
            <span className="title-subtab-sub">
              {isEn ? 'Energy arc & track notes' : '에너지 흐름 · 곡별 진단'}
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={resultTab === 'reasons'}
            className={`title-subtab-btn${resultTab === 'reasons' ? ' active' : ''}`}
            onClick={() => setResultTab('reasons')}
          >
            <span className="title-subtab-top">
              <span className="title-subtab-num">02</span>
              <span>
                {isEn
                  ? `Selection Reasons (${relativeInfo.detailedReasons.length})`
                  : `선정 근거 (${relativeInfo.detailedReasons.length})`}
              </span>
            </span>
            <span className="title-subtab-sub">
              {isEn ? 'Why #1 beat the others' : '다른 곡 대비 1위 이유'}
            </span>
          </button>
        </div>

        {/* 탭 1 (전면): AI 추천 앨범 트랙순서 + 에너지 서사 */}
        {resultTab === 'tracklist' && (() => {
          const arcCount = recommendedOrder.length;
          const arcPts = recommendedOrder.map((t, i) => {
            const x = arcCount === 1 ? 210 : 34 + (i / (arcCount - 1)) * 352;
            const e = Math.max(10, Math.min(96, t.energyPct));
            const y = 74 - (e / 100) * 52;
            return { x, y, t, i, isMain: t.fileName === winner.fileName };
          });
          const linePoints = arcPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

          return (
            <div className="title-section-card">
              <div className="title-sec-hint">
                {isEn
                  ? 'Sequenced for album flow (Opener → Main Climax → Bridge → Finale). Tap any track for role & mix notes.'
                  : '감상 몰입도를 높이는 오프닝 → 메인 타이틀 → 브릿지 → 피날레 순서입니다. 트랙을 누르면 상세 진단이 열립니다.'}
              </div>

              {arcPts.length >= 2 && (
                <div className="title-story-arc-box">
                  <div className="title-story-arc-label">
                    {isEn ? 'Album Energy Story Arc' : '앨범 에너지 서사 곡선 (Story Arc)'}
                  </div>
                  <svg viewBox="0 0 420 92" width="100%" aria-hidden="true">
                    <line x1="24" y1="74" x2="396" y2="74" stroke="rgba(255,255,255,0.08)" />
                    <polyline
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="2.2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={linePoints}
                    />
                    {arcPts.map((p) => (
                      <g key={p.t.fileName}>
                        <circle
                          cx={p.x}
                          cy={p.y}
                          r={p.isMain ? 6.5 : 4.5}
                          fill={p.isMain ? '#1ed760' : '#38bdf8'}
                          stroke="#09090b"
                          strokeWidth="1.5"
                        />
                        <text
                          x={p.x}
                          y={Math.max(11, p.y - 9)}
                          textAnchor="middle"
                          fill={p.isMain ? '#4ade80' : '#d4d4d8'}
                          fontSize="9"
                          fontWeight="800"
                        >
                          {p.t.energyPct}%
                        </text>
                        <text
                          x={p.x}
                          y="87"
                          textAnchor="middle"
                          fill="#71717a"
                          fontSize="9"
                          fontWeight="700"
                        >
                          0{p.i + 1}
                        </text>
                      </g>
                    ))}
                  </svg>
                </div>
              )}

              <div className="title-flow-list">
                {recommendedOrder.map((t, i) => {
                  const rankIdx = rankMap.get(t.fileName) ?? i;
                  const roleInfo = assignAlbumRole(t, rankIdx, winner, isEn);
                  const isMain = t.fileName === winner.fileName;
                  const isOpen = expandedTrack === t.fileName;
                  let flowLabel = isEn ? 'Album Track (B-Side)' : '수록곡 (B-Side)';
                  if (i === 0 && !isMain) flowLabel = isEn ? 'Opener · Pre-Release' : '오프닝 · 선공개 추천';
                  if (isMain) flowLabel = isEn ? 'Lead Title (Climax)' : '메인 타이틀 (Climax)';
                  else if (i === recommendedOrder.length - 1) flowLabel = isEn ? 'Closing Finale' : '여운 마무리 피날레';
                  else if (i > 0) flowLabel = isEn ? 'Mood & Groove Bridge' : '무드 전환 브릿지';

                  const cleanRowDlComment = String(t.raw.dual_brain?.right_brain_dl?.comment || '')
                    .replace(/48kHz\s*/gi, '')
                    .trim();

                  return (
                    <div
                      key={t.fileName}
                      onClick={() => setExpandedTrack(isOpen ? null : t.fileName)}
                      className={`title-flow-row interactive${isMain ? ' is-main' : ''}`}
                    >
                      <div className="title-flow-num">0{i + 1}</div>
                      <div className="title-flow-body">
                        <div className="title-flow-top">
                          <div className="title-rank-title-wrap">
                            <strong className="title-flow-name">{t.cleanName}</strong>
                            <span className={`title-flow-role${isMain ? ' is-main' : ''}`}>
                              {flowLabel}
                            </span>
                          </div>
                          <div className="title-flow-right">
                            {hubEmbedded && files.some((f) => f.name === t.fileName) && (() => {
                              const matched = files.find((f) => f.name === t.fileName);
                              const trackId = matched ? `title:${matched.name}:${matched.size}` : '';
                              const isPlayingThis = Boolean(trackId && gpCurrent?.id === trackId && gpIsPlaying);
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    playTitleCandidate(matched);
                                  }}
                                  style={{
                                    padding: '2px 8px',
                                    borderRadius: '6px',
                                    border: isPlayingThis
                                      ? '1px solid rgba(30, 215, 96, 0.55)'
                                      : '1px solid rgba(255, 255, 255, 0.14)',
                                    background: isPlayingThis ? 'rgba(30, 215, 96, 0.14)' : '#18181b',
                                    color: isPlayingThis ? '#1ed760' : '#d4d4d8',
                                    fontSize: '11px',
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {isPlayingThis ? '일시정지' : '▶ 듣기'}
                                </button>
                              );
                            })()}
                            <span className={`title-flow-score-pill${isMain ? ' is-main' : ''}`}>
                              {isEn ? `#${rankIdx + 1} · ${t.titleScore}` : `${rankIdx + 1}위 · ${t.titleScore}점`}
                            </span>
                            <span className="title-rank-chev">{isOpen ? '▲' : '▼'}</span>
                          </div>
                        </div>

                        <div className="title-flow-meta">
                          {t.genre} · {t.tempo} BPM · {isEn ? `Energy ${t.energyPct}%` : `에너지 ${t.energyPct}%`} · {isEn ? `Hook ${t.viralLabel}` : `킬링파트 ${t.viralLabel}`}
                        </div>

                        {isOpen && (
                          <div className="title-rank-expand" style={{ marginTop: '8px' }}>
                            <div>
                              • <strong>{isEn ? 'Role:' : '앨범 포지션:'}</strong> {roleInfo.roleReason}
                            </div>
                            {cleanRowDlComment && (
                              <div>
                                • <strong>{isEn ? 'Sound Scan:' : '사운드 총평:'}</strong> {cleanRowDlComment}
                              </div>
                            )}
                            {t.raw.similar_tracks?.[0] && (
                              <div>
                                • <strong>{isEn ? 'Reference Track:' : '유사 레퍼런스곡:'}</strong>{' '}
                                {t.raw.similar_tracks[0].title} - {t.raw.similar_tracks[0].artist} ({t.raw.similar_tracks[0].similarity}%)
                              </div>
                            )}
                            <div>
                              • <strong>{isEn ? 'Sound Doctor:' : '사운드 닥터:'}</strong>{' '}
                              {(t.raw.feedback || [])
                                .map((fb) => (isEn ? localizeFeedbackItemEn(fb, t.raw)?.category : fb.category))
                                .join(' / ')}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })()}

        {/* 탭 2: 선정 근거 */}
        {resultTab === 'reasons' && (
          <div className="title-section-card">
            <div className="title-sec-hint">
              {isEn
                ? 'Why this track beat the other uploaded candidates under KKIRI’s unified formula.'
                : '함께 업로드한 다른 후보곡들과 비교했을 때 이 곡이 1위로 선정된 핵심 근거입니다.'}
            </div>
            <div className="title-reason-list">
              {relativeInfo.detailedReasons.map((r, idx) => (
                <div key={idx} className="title-reason-card">
                  <div className="title-reason-head">
                    <span className="title-reason-idx">0{idx + 1}</span>
                    <span className="title-hero-hl-tag">{r.tag}</span>
                  </div>
                  <div className="title-reason-title">{r.title}</div>
                  <div className="title-reason-desc">{r.desc}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    );
  }

  // =====================================================================
  // 3. 기본 입력 화면 (다중 드래그 앤 드롭)
  // =====================================================================
  return (
    <div className="app-stage-container">
      <div className="lounge-header">
        <h2 className="lounge-title">
          {isEn
            ? 'Not sure which track should be your lead single?'
            : '어떤 곡을 타이틀로 밀어야 할지 고민되나요?'}
        </h2>
        <p className="lounge-subtitle">
          {isEn
            ? 'Upload 2 to 10 demos at once and get your #1 chart-fit lead single, relative strengths, and optimal album track order.'
            : '후보곡 2~10곡을 한꺼번에 올리면, 차트 데이터 기준으로 1위 타이틀과 최적 앨범 트랙 순서까지 한 번에 정리해 드려요.'}
        </p>
      </div>

      <div className="title-value-grid">
        <div className="title-value-card">
          <div className="title-value-num">
            {isEn ? '01 · #1 Title & Strengths' : '01 · 1위 타이틀 & 강점 비교'}
          </div>
          <div className="title-value-desc">
            {isEn
              ? 'See clearly why the winning track outperforms every other candidate.'
              : '다른 후보곡보다 이 곡이 왜 더 강한지 한눈에 비교'}
          </div>
        </div>
        <div className="title-value-card">
          <div className="title-value-num">
            {isEn ? '02 · Track Order & Flow' : '02 · 앨범 트랙 순서 & 에너지 흐름'}
          </div>
          <div className="title-value-desc">
            {isEn
              ? 'Sequenced from Opener to Main Climax and Closing Finale.'
              : '오프닝 → 클라이맥스 → 피날레까지 최적 트랙 배치'}
          </div>
        </div>
        <div className="title-value-card">
          <div className="title-value-num">
            {isEn ? '03 · 15s Killing-Part Hook' : '03 · 15초 킬링파트 구간 탐지'}
          </div>
          <div className="title-value-desc">
            {isEn
              ? 'Pinpoint the exact 15-second highlight built for Reels & Shorts.'
              : '릴스·쇼츠에 가장 잘 먹힐 핵심 하이라이트 포착'}
          </div>
        </div>
      </div>

      {/* 멀티 드롭존 */}
      <div
        className={`lounge-dropzone ${dragActive ? 'drag-active' : ''}`}
        onClick={() => fileInputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragActive(false);
          handleAddFiles(e.dataTransfer.files);
        }}
      >
        <input
          ref={fileInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.flac,.ogg,audio/mpeg,audio/wav,audio/x-wav,audio/mp4,audio/flac,audio/ogg,application/octet-stream"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            handleAddFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <div className="bounce-pulse-ring">
          <div className="eq-bar" />
          <div className="eq-bar" />
          <div className="eq-bar" />
          <div className="eq-bar" />
          <div className="eq-bar" />
        </div>
        <div className="dropzone-main-text">
          <span className="sm:hidden">
            {isEn ? 'Tap to select 2–10 demo tracks' : '후보 음원 여러 개 파일 선택'}
          </span>
          <span className="hidden sm:inline">
            {isEn
              ? 'Select multiple demo tracks or drag & drop together'
              : '후보 음원 여러 개 선택 또는 한꺼번에 끌어다 놓기'}
          </span>
        </div>
        <div className="dropzone-sub-text">
          {isEn
            ? '2–10 tracks · max 6 min, 80MB each (.mp3, .wav, .m4a, .flac)'
            : '2~10곡 업로드 · 곡당 최대 6분, 80MB (.mp3, .wav, .m4a, .flac)'}
        </div>
      </div>

      {/* 추가된 파일 목록 */}
      {files.length > 0 && (
        <div
          style={{
            background: 'rgba(24, 24, 30, 0.85)',
            border: '1px solid rgba(30, 215, 96, 0.3)',
            borderRadius: '14px',
            padding: '12px 14px',
            marginBottom: '14px',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', fontWeight: 800, color: '#1ed760' }}>
              {isEn ? `Queued Album Candidates (${files.length})` : `대기 중인 앨범 후보곡 (${files.length}곡)`}
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              {files.length < 10 && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  style={{
                    background: 'rgba(30, 215, 96, 0.14)',
                    border: '1px solid rgba(30, 215, 96, 0.45)',
                    color: '#1ed760',
                    borderRadius: '7px',
                    padding: '3px 9px',
                    fontSize: '11px',
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {isEn ? '+ Add Track' : '+ 곡 추가'}
                </button>
              )}
              <button
                type="button"
                onClick={() => setFiles([])}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#a1a1aa',
                  fontSize: '11px',
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                {isEn ? 'Clear All' : '전체 비우기'}
              </button>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {files.map((f, idx) => {
              const trackId = `title:${f.name}:${f.size}`;
              const isPlayingThis = Boolean(hubEmbedded && gpCurrent?.id === trackId && gpIsPlaying);
              return (
              <div
                key={f.name}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: '8px',
                  background: 'rgba(255,255,255,0.04)',
                  padding: '7px 10px',
                  borderRadius: '8px',
                  fontSize: '12px',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', color: '#e4e4e7', fontWeight: 600, minWidth: 0 }}>
                  <span className="title-queue-slot">{String(idx + 1).padStart(2, '0')}</span>
                  <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {f.name}
                  </span>
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                  {hubEmbedded && (
                    <button
                      type="button"
                      onClick={() => playTitleCandidate(f)}
                      style={{
                        background: isPlayingThis ? 'rgba(30, 215, 96, 0.14)' : '#18181b',
                        border: isPlayingThis
                          ? '1px solid rgba(30, 215, 96, 0.55)'
                          : '1px solid rgba(255, 255, 255, 0.14)',
                        color: isPlayingThis ? '#1ed760' : '#d4d4d8',
                        borderRadius: '6px',
                        padding: '2px 8px',
                        fontSize: '11px',
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {isPlayingThis ? '일시정지' : '▶ 듣기'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => removeFile(f.name)}
                    style={{
                      background: 'rgba(239, 68, 68, 0.15)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      color: '#f87171',
                      borderRadius: '6px',
                      padding: '2px 8px',
                      fontSize: '11px',
                      cursor: 'pointer',
                    }}
                  >
                    {isEn ? 'Remove' : '제외'}
                  </button>
                </div>
              </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 실행 버튼 */}
      <button
        type="button"
        onClick={handleRequestBatchAnalysis}
        style={{
          width: '100%',
          padding: '15px',
          borderRadius: '14px',
          border: 'none',
          background: (!user || (!isHubAdmin && Number(shellTokens) < effectiveCost)) ? 'linear-gradient(90deg, #3f3f46, #27272a)' : '#1ed760',
          color: (!user || (!isHubAdmin && Number(shellTokens) < effectiveCost)) ? '#e4e4e7' : '#09090b',
          fontSize: '15px',
          fontWeight: 900,
          cursor: 'pointer',
          marginBottom: '8px',
          boxShadow: (!user || (!isHubAdmin && Number(shellTokens) < effectiveCost)) ? 'none' : '0 8px 25px rgba(30, 215, 96, 0.25)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '8px',
        }}
      >
        {!user ? (
          <span>{isEn ? 'Sign In & Screen Titles' : '로그인하고 타이틀곡 분석'}</span>
        ) : !isHubAdmin && effectiveCost > 0 && Number(shellTokens) < effectiveCost ? (
          <span>
            {useUnifiedEconomy
              ? isEn
                ? `Need ${Math.max(1, effectiveCost - Number(shellTokens))} more (${shellTokens}/${effectiveCost})`
                : `조개 ${Math.max(1, effectiveCost - Number(shellTokens))}개 더 필요 (필요 ${effectiveCost}개)`
              : isEn
                ? `Low Shells · ${shellTokens} left`
                : `조개 충전 필요 · 보유 ${shellTokens}`}
          </span>
        ) : (
          <span>
            {isEn
              ? `Start Title Screening${files.length > 0 ? ` (${files.length})` : ''}`
              : `${files.length > 0 ? `${files.length}곡 ` : ''}타이틀곡 분석 시작`}
          </span>
        )}
      </button>

      <div style={{ fontSize: '11.5px', color: '#71717a', textAlign: 'center', marginBottom: shellError ? '8px' : '12px', lineHeight: 1.45 }}>
        {user ? (
          isEn ? (
            useUnifiedEconomy ? (
              isHubAdmin ? (
                <>
                  Balance: <strong style={{ color: '#4ade80' }}>ADMIN Unlimited</strong> · 2–5 tracks: {epShellCost} Shells · 6–10 tracks: {fullShellCost} Shells
                </>
              ) : (
                <>
                  Balance: <strong style={{ color: Number(shellTokens) >= effectiveCost ? '#4ade80' : '#fbbf24' }}>{shellTokens}/{hubEconomy?.max_shells ?? 20}</strong> · 2–5 tracks: {epShellCost} Shells · 6–10 tracks: {fullShellCost} Shells
                </>
              )
            ) : (
              <>
                Balance: <strong style={{ color: Number(shellTokens) >= effectiveCost ? '#4ade80' : '#fbbf24' }}>{shellTokens}</strong> · 1 run: <strong style={{ color: '#c4b5fd' }}>{effectiveCost}</strong>
              </>
            )
          ) : useUnifiedEconomy ? (
            isHubAdmin ? (
              <>
                보유 조개 <strong style={{ color: '#4ade80' }}>ADMIN 무제한</strong> · 2~5곡 조개 {epShellCost}개 · 6~10곡 조개 {fullShellCost}개
              </>
            ) : (
              <>
                보유 조개 <strong style={{ color: Number(shellTokens) >= effectiveCost ? '#4ade80' : '#fbbf24' }}>{shellTokens} / {hubEconomy?.max_shells ?? 20}개</strong> · 2~5곡 조개 {epShellCost}개 · 6~10곡 조개 {fullShellCost}개
              </>
            )
          ) : (
            <>
              🐚 보유 조개 <strong style={{ color: Number(shellTokens) >= effectiveCost ? '#4ade80' : '#fbbf24' }}>{shellTokens}개</strong> · 1회 <strong style={{ color: '#c4b5fd' }}>{effectiveCost}개</strong> 사용
            </>
          )
        ) : (
          <span style={{ color: '#a1a1aa' }}>
            {useUnifiedEconomy
              ? isEn
                ? `Sign in · 2–5 tracks: ${epShellCost} Shells · 6–10 tracks: ${fullShellCost} Shells`
                : `로그인 후 이용 가능 · 2~5곡 조개 ${epShellCost}개 · 6~10곡 조개 ${fullShellCost}개`
              : isEn
                ? `Sign in required · 4 Welcome + 6 on 1st track analysis (10 total)`
                : `로그인 후 이용 가능 · 웰컴 4개 + 첫 1곡 분석 시 +6개`}
          </span>
        )}
      </div>
      {shellError && (
        isKkiriBusyError(shellError) ? (
          <div style={{ marginBottom: '12px' }}>
            <KkiriBusyBanner context="title" />
          </div>
        ) : (
          <div style={{ fontSize: '12px', color: '#f87171', marginBottom: '12px' }}>
            {shellError}
          </div>
        )
      )}

      {/* 1초 샘플 체험 버튼 */}
      <div style={{ textAlign: 'center', marginTop: '6px' }}>
        <div style={{ fontSize: '11.5px', color: '#a1a1aa', marginBottom: '8px' }}>
          {isEn
            ? "Don't have demos handy right now? Try our 5-track mini-album sample to preview #1 title selection and track order."
            : '지금 당장 여러 곡을 올리기 어렵다면? 5곡 미니앨범 샘플로 타이틀 선정과 추천 트랙순서를 바로 체험해 보세요!'}
        </div>
        <button
          type="button"
          onClick={handleLoadSampleAlbum}
          style={{
            width: '100%',
            padding: '11px 14px',
            borderRadius: '11px',
            border: '1px solid rgba(139, 92, 246, 0.45)',
            background: 'rgba(139, 92, 246, 0.12)',
            color: '#e9d5ff',
            fontSize: '13px',
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          {isEn
            ? 'Try 5-Track Sample Album'
            : '5곡 샘플로 바로 체험하기'}
        </button>
      </div>

      <ShellConfirmModal
        isOpen={showShellConfirm}
        onClose={() => setShowShellConfirm(false)}
        onConfirm={handleStartBatchAnalysis}
        cost={effectiveCost}
        currentBalance={Number(shellTokens ?? 0)}
        lang={lang}
        onOpenShop={onOpenShop}
        title={
          useUnifiedEconomy
            ? isHubAdmin
              ? 'ADMIN 무제한 분석'
              : isEn
                ? `Use ${effectiveCost} Mission Shells`
                : `미션 조개 ${effectiveCost}개 사용`
            : isEn
              ? `🐚 ${effectiveCost} Shells required`
              : `🐚 조개 ${effectiveCost}개가 필요해요!`
        }
        message={
          useUnifiedEconomy
            ? isHubAdmin
              ? `관리자 계정으로 조개 차감 없이 후보 ${files.length}곡 타이틀 분석을 바로 시작합니다.\n지금 바로 시작할까요?`
              : isEn
                ? `Screen ${files.length} tracks using ${effectiveCost} Mission Shells.\nReady to start?`
                : `미션 조개 ${effectiveCost}개로 후보 ${files.length}곡의 차트 경쟁력을 비교 분석합니다.\n지금 바로 시작할까요?`
            : isEn
              ? `KKIRI will screen ${files.length} tracks and pick your lead single.\nReady to start?`
              : `KKIRI가 헤드폰 쓰고 후보 ${files.length}곡 중 타이틀곡을 골라드릴게요.\n지금 바로 시작할까요?`
        }
        confirmLabel={
          useUnifiedEconomy
            ? isHubAdmin
              ? '바로 분석 시작'
              : isEn
                ? `Spend ${effectiveCost} Shells & Start`
                : `미션 조개 ${effectiveCost}개 쓰고 시작`
            : isEn
              ? `🐚 Spend ${effectiveCost} & Start`
              : `🐚 ${effectiveCost}개 쓰고 시작`
        }
        cancelLabel={isEn ? 'Cancel' : '취소'}
      />
    </div>
  );
}
