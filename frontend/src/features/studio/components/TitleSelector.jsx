import { useState, useRef, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { getFreshAccessToken } from '../supabaseClient';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { useGlobalPlayer } from '../../../shared/player/GlobalPlayerContext';
import { useStudioPipeline } from '../../../shared/pipeline/StudioPipelineContext';
import { trackFunnel } from '../../../shared/analytics/ga4';
import { resolveApiUrl } from '../../release/api/client';
import { API_BASE_URL } from '../utils/studioConstants';
import { makePredictCacheKey, getCachedPrediction, setCachedPrediction } from '../utils/predictCache';
import {
  TITLE_STRATEGY_OPTIONS,
  buildClientFallbackBriefing,
  buildSmartTracklist,
  buildVersionDeltaRows,
  computeLoudnessMatchGain,
  computeTitlePickerCost,
  createBlindPairOrder,
  evaluateTrackForTitle,
  formatChartMonthBadge,
  moveTrackInOrder,
  renderBattleMatchupCardToCanvas,
} from '../utils/trackBattleUtils';
import ShellConfirmModal from './ShellConfirmModal';
import { localizeFeedbackItemEn } from '../utils/localizeCoachingEn';
import { validateAudioFileClient } from '../utils/audioValidation';
import {
  KkiriBusyBanner,
  KKIRI_BUSY_MSG,
  isKkiriBusyError,
} from '../../../shared/components/KkiriBusyBanner';

const ALBUM_SHELL_COST = 5;

const FUN_LOADING_MESSAGES = [
  'KKIRI가 앨범 타이틀을 신중하게 비교하고 있어요...',
  '러프 데모도 억울하지 않게 공정 기준으로 보는 중...',
  'KKIRI가 헤드폰 쓰고 15초 킬링파트 낙차를 찾는 중...',
  '장르별 상업 사운드 기준선과 대조하고 있어요...',
  '릴스·쇼츠에서 바로 꽂힐 초반 훅을 탐색하는 중...',
  '보컬 선명도와 트랙별 에너지 흐름을 정리하고 있어요...',
  '발매 목적별 최적 1위 타이틀과 트랙순서가 곧 완성돼요!',
];

const FUN_LOADING_MESSAGES_EN = [
  'KKIRI is comparing every candidate fairly...',
  'Leveling rough demos so songwriting shines through...',
  'Scanning 15-second chorus lift and hook arrival...',
  'Benchmarking against genre commercial sound baselines...',
  'Checking short-form replay magnetism...',
  'Mapping vocal presence and album energy flow...',
  'Preparing your #1 title pick and smart track order...',
];

const SAMPLE_ALBUM_TRACKS = [
  {
    file_name: '01_Neon_Rush_(Demo_Cut).wav',
    detected_genre: 'k-pop',
    genre_confidence: 94,
    prediction_tier: 2,
    dual_scores: {
      genre_score: 72.5,
      global_score: 71.0,
      title_genre_score: 89.2,
      title_global_score: 86.4,
      demo_fair_lift: true,
      trend_bonus: 2.0,
      chart_updated_at: '2026-12-28',
      latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.65, sample_count: 30 },
    },
    dual_brain: {
      final_hit_score: 72.5,
      left_brain_ml: { score: 89.5, global_score: 86.0 },
      right_brain_dl: { score: 73.0, comment: '훅과 편곡 잠재력이 압도적인 원석 데모예요. 음압과 고역 마감만 다듬으면 바로 메인 타이틀급입니다.' },
    },
    extracted_features: {
      tempo: 126, key: 1, mode: 0, key_name: 'C# Minor', loudness: -11.4,
      danceability: 0.84, energy: 0.86, valence: 0.74, acousticness: 0.08, speechiness: 0.11, liveness: 0.14,
    },
    timeline: [
      { name: 'Intro', energy: 52, loudness: -13.9 },
      { name: 'Verse', energy: 66, loudness: -12.6 },
      { name: 'Chorus', energy: 88, loudness: -9.8 },
      { name: 'Outro', energy: 70, loudness: -11.8 },
    ],
    viral_hook: { label: '0:48 ~ 1:03', start_sec: 48, viral_score: 85, hook_lift_pct: 22 },
    feedback: [
      { status: 'warning', category: '마스터링 음압 보강(-11.4 LUFS) 권장' },
      { status: 'good', category: '스펙트럼 밸런스 안정권' },
      { status: 'good', category: 'Verse→Chorus 다이내믹 낙차 우수' },
    ],
  },
  {
    file_name: '02_Midnight_Call_(Groove).mp3',
    detected_genre: 'pop',
    genre_confidence: 91,
    prediction_tier: 2,
    dual_scores: {
      genre_score: 79.0,
      global_score: 81.2,
      title_genre_score: 84.0,
      title_global_score: 83.0,
      demo_fair_lift: false,
      trend_bonus: 1.5,
      chart_updated_at: '2026-12-28',
      latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.59, sample_count: 30 },
    },
    dual_brain: {
      final_hit_score: 79.0,
      left_brain_ml: { score: 84.0, global_score: 83.0 },
      right_brain_dl: { score: 80.0, comment: '세련된 공간감과 매끄러운 보컬 밸런스로 선공개 싱글에 잘 어울립니다.' },
    },
    extracted_features: {
      tempo: 116, key: 5, mode: 0, key_name: 'F Minor', loudness: -9.2,
      danceability: 0.80, energy: 0.78, valence: 0.62, acousticness: 0.14, speechiness: 0.08, liveness: 0.12,
    },
    timeline: [
      { name: 'Intro', energy: 48, loudness: -11.2 },
      { name: 'Verse', energy: 63, loudness: -10.0 },
      { name: 'Chorus', energy: 82, loudness: -8.3 },
      { name: 'Outro', energy: 66, loudness: -9.8 },
    ],
    viral_hook: { label: '0:52 ~ 1:07', start_sec: 52, viral_score: 81, hook_lift_pct: 19 },
    feedback: [
      { status: 'good', category: '최신 팝 음향 밸런스 부합' },
      { status: 'good', category: '상업 스트리밍 음압 안정권' },
      { status: 'warning', category: '후렴 스테레오 폭 소폭 확장 여지' },
    ],
  },
  {
    file_name: '03_Shortform_Bounce_Cut.mp3',
    detected_genre: 'hip-hop',
    genre_confidence: 89,
    prediction_tier: 2,
    dual_scores: {
      genre_score: 70.0,
      global_score: 69.2,
      title_genre_score: 80.5,
      title_global_score: 78.5,
      demo_fair_lift: true,
      trend_bonus: 1.6,
      chart_updated_at: '2026-12-28',
      latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.62, sample_count: 30 },
    },
    dual_brain: {
      final_hit_score: 70.0,
      left_brain_ml: { score: 80.5, global_score: 78.5 },
      right_brain_dl: { score: 71.0, comment: '초반 18초 훅과 리듬 바운스가 강해 릴스·쇼츠 공략용으로 최적이에요.' },
    },
    extracted_features: {
      tempo: 106, key: 7, mode: 1, key_name: 'G Major', loudness: -11.9,
      danceability: 0.92, energy: 0.84, valence: 0.81, acousticness: 0.05, speechiness: 0.19, liveness: 0.16,
    },
    timeline: [
      { name: 'Intro', energy: 58, loudness: -13.1 },
      { name: 'Verse', energy: 58, loudness: -12.8 },
      { name: 'Chorus', energy: 94, loudness: -9.9 },
      { name: 'Outro', energy: 68, loudness: -11.6 },
    ],
    viral_hook: { label: '0:18 ~ 0:33', start_sec: 18, viral_score: 97, hook_lift_pct: 36 },
    feedback: [
      { status: 'warning', category: '220Hz 중저역 부밍 정리 권장' },
      { status: 'good', category: '리듬 트랜지언트 타격감 최상' },
      { status: 'good', category: '초반 20초 내 강력한 훅 배치' },
    ],
  },
  {
    file_name: '04_Velvet_Final_Master.wav',
    detected_genre: 'r-n-b',
    genre_confidence: 92,
    prediction_tier: 2,
    dual_scores: {
      genre_score: 90.0,
      global_score: 86.2,
      title_genre_score: 81.5,
      title_global_score: 79.5,
      demo_fair_lift: false,
      trend_bonus: 1.4,
      chart_updated_at: '2026-12-28',
      latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.60, sample_count: 30 },
    },
    dual_brain: {
      final_hit_score: 90.0,
      left_brain_ml: { score: 81.5, global_score: 79.5 },
      right_brain_dl: { score: 91.5, comment: '사운드 완성도가 후보곡 중 가장 뛰어나 즉시 발매 가능한 마스터 수준이에요.' },
    },
    extracted_features: {
      tempo: 96, key: 9, mode: 0, key_name: 'A Minor', loudness: -9.6,
      danceability: 0.74, energy: 0.71, valence: 0.54, acousticness: 0.24, speechiness: 0.09, liveness: 0.11,
    },
    timeline: [
      { name: 'Intro', energy: 45, loudness: -11.4 },
      { name: 'Verse', energy: 60, loudness: -10.3 },
      { name: 'Chorus', energy: 81, loudness: -8.6 },
      { name: 'Outro', energy: 56, loudness: -10.6 },
    ],
    viral_hook: { label: '1:02 ~ 1:17', start_sec: 62, viral_score: 79, hook_lift_pct: 21 },
    feedback: [
      { status: 'good', category: '스펙트럼 & 스테레오 밸런스 최상' },
      { status: 'good', category: '상업 발매 표준 음압 & 다이내믹 확보' },
      { status: 'good', category: '보컬 선명도 및 기승전결 균형 우수' },
    ],
  },
  {
    file_name: '05_Starlight_Acoustic_(Rough).mp3',
    detected_genre: 'indie',
    genre_confidence: 88,
    prediction_tier: 1,
    dual_scores: {
      genre_score: 61.5,
      global_score: 59.0,
      title_genre_score: 72.0,
      title_global_score: 68.0,
      demo_fair_lift: false,
      trend_bonus: -0.4,
      chart_updated_at: '2026-12-28',
      latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.50, sample_count: 30 },
    },
    dual_brain: {
      final_hit_score: 61.5,
      left_brain_ml: { score: 72.0, global_score: 68.0 },
      right_brain_dl: { score: 62.0, comment: '감성적인 코드 진행이 좋아 앨범 피날레 수록곡으로 여운을 남기기 좋아요.' },
    },
    extracted_features: {
      tempo: 88, key: 0, mode: 1, key_name: 'C Major', loudness: -13.2,
      danceability: 0.54, energy: 0.46, valence: 0.42, acousticness: 0.72, speechiness: 0.05, liveness: 0.18,
    },
    timeline: [
      { name: 'Intro', energy: 34, loudness: -15.2 },
      { name: 'Verse', energy: 44, loudness: -14.0 },
      { name: 'Chorus', energy: 62, loudness: -11.9 },
      { name: 'Outro', energy: 40, loudness: -14.6 },
    ],
    viral_hook: { label: '1:10 ~ 1:25', start_sec: 70, viral_score: 76, hook_lift_pct: 18 },
    feedback: [
      { status: 'warning', category: '마스터링 음압 부족(-13.2 LUFS) 보강 권장' },
      { status: 'warning', category: '보컬 전면 존재감 보강 필요' },
      { status: 'good', category: '어쿠스틱 배음 및 감성 무드 우수' },
    ],
  },
];

// 업로드된 다른 후보곡들과 비교해 1위 곡만의 상대적 강점과 선정 근거를 도출 (legacy similar_tracks 제거)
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

  const avgSong = avgOf((t) => t.songPotential);
  const avgTrend = avgOf((t) => t.chartTrendFit);
  const avgHook = avgOf((t) => t.hookPowerScore);
  const avgJump = avgOf((t) => t.chorusJump);
  const avgMix = avgOf((t) => t.mixReadyScore);

  const fmtDelta = (v, unit = '') => `${v >= 0 ? '+' : ''}${v}${unit}`;

  const dimensions = [
    {
      key: 'song',
      delta: winner.songPotential - avgSong,
      isTop: allEvaluated.every((t) => winner.songPotential >= t.songPotential - 0.05),
      tag: isEn
        ? 'Song Potential Lead'
        : allEvaluated.every((t) => winner.songPotential >= t.songPotential - 0.05)
          ? '곡 잠재력 1위'
          : '곡 잠재력 상위권',
      heroText: isEn
        ? `Fair-demo song potential leads the batch avg by ${fmtDelta((winner.songPotential - avgSong).toFixed(1), ' pts')}.`
        : `데모 불이익을 뺀 곡 잠재력이 다른 후보곡 평균보다 ${fmtDelta((winner.songPotential - avgSong).toFixed(1), '점')} 앞섭니다.`,
      reasonTitle: isEn
        ? `Fair Song Potential (${winner.songPotential.toFixed(1)} vs ${avgSong.toFixed(1)} avg)`
        : `다른 후보곡 평균 대비 곡 잠재력 ${fmtDelta((winner.songPotential - avgSong).toFixed(1), '점')} 우위`,
      reasonDesc: isEn
        ? `Even before final mastering, songwriting and arrangement structure beat the remaining ${others.length} track(s).`
        : `최종 마스터링 유무와 무관하게 곡 자체의 구조·매력이 다른 ${others.length}곡 평균(${avgSong.toFixed(1)}점)보다 뛰어납니다.`,
    },
    {
      key: 'trend',
      delta: winner.chartTrendFit - avgTrend,
      isTop: allEvaluated.every((t) => winner.chartTrendFit >= t.chartTrendFit - 0.2),
      tag: isEn ? 'Genre Trend Fit' : '장르 트렌드',
      heroText: isEn
        ? `Genre sound alignment beats the batch avg by ${fmtDelta((winner.chartTrendFit - avgTrend).toFixed(1), ' pts')}.`
        : `장르별 상업 사운드 기준선과의 정렬도가 평균보다 ${fmtDelta((winner.chartTrendFit - avgTrend).toFixed(1), '점')} 높습니다.`,
      reasonTitle: isEn
        ? `Closest to Genre Trend Sound (${winner.chartTrendFit.toFixed(1)})`
        : `장르 트렌드 사운드 정렬도 우위 (${winner.chartTrendFit.toFixed(1)}점)`,
      reasonDesc: isEn
        ? `Closer tonal and sonic balance to current commercial releases than the batch avg (${avgTrend.toFixed(1)}).`
        : `다른 후보곡 평균(${avgTrend.toFixed(1)}점)보다 현재 장르 트렌드 흐름에 더 잘 맞습니다.`,
    },
    {
      key: 'hook',
      delta: winner.hookPowerScore - avgHook,
      isTop: allEvaluated.every((t) => winner.hookPowerScore >= t.hookPowerScore - 0.5),
      tag: isEn
        ? '15s Hook Impact'
        : allEvaluated.every((t) => winner.hookPowerScore >= t.hookPowerScore - 0.5)
          ? '15초 훅 임팩트 1위'
          : '훅 임팩트 강점',
      heroText: isEn
        ? `15s hook (${winner.viralLabel}) leads the batch avg by ${fmtDelta((winner.hookPowerScore - avgHook).toFixed(1), ' pts')}${winner.viralStartSec <= 50 ? ' and arrives early' : ''}.`
        : `${winner.viralLabel} 훅 임팩트가 평균보다 ${fmtDelta((winner.hookPowerScore - avgHook).toFixed(1), '점')} 높${winner.viralStartSec <= 50 ? '고 초반에 바로 터집니다' : '습니다'}.`,
      reasonTitle: isEn
        ? `Stronger 15s Hook Lift (${winner.viralLabel})`
        : `킬링파트(${winner.viralLabel}) 장르 적응형 훅 임팩트 우위`,
      reasonDesc: isEn
        ? `Chorus contrast (+${winner.chorusJump}%p vs +${avgJump.toFixed(0)}%p avg) and vocal focus hold listener attention cleanly.`
        : `벌스→후렴 낙차(+${winner.chorusJump}%p, 평균 +${avgJump.toFixed(0)}%p)와 훅 진입 타이밍이 몰입감을 높여줍니다.`,
    },
    {
      key: 'mix',
      delta: winner.mixReadyScore - avgMix,
      isTop: allEvaluated.every((t) => winner.mixReadyScore >= t.mixReadyScore - 0.5),
      tag: isEn ? 'RELEASE SCORE' : '발매 완성도 우위',
      heroText: isEn
        ? `RELEASE SCORE (${winner.releaseScore.toFixed(1)}) runs ${fmtDelta((winner.mixReadyScore - avgMix).toFixed(1), ' pts')} ahead of the batch avg.`
        : `RELEASE SCORE(${winner.releaseScore.toFixed(1)}점) 기준 ${winner.goodCount}/${winner.totalFb} 항목 통과로 완성도가 +${Math.max(0, winner.mixReadyScore - avgMix).toFixed(1)}점 앞섭니다.`,
      reasonTitle: isEn
        ? `Release-Ready Audio Polish (RELEASE SCORE ${winner.releaseScore.toFixed(1)})`
        : `즉시 발매에 가까운 사운드 완성도 (RELEASE SCORE ${winner.releaseScore.toFixed(1)}점)`,
      reasonDesc: isEn
        ? `Balanced dynamics (${winner.loudness.toFixed(1)} LUFS) and ${winner.goodCount}/${winner.totalFb} Sound Doctor checks passed.`
        : `음압 안정성(${winner.loudness.toFixed(1)} LUFS)과 사운드 닥터 합격률(${winner.goodCount}/${winner.totalFb})이 우수합니다.`,
    },
  ];

  const positiveDims = dimensions
    .filter((d) => d.delta > 0.2)
    .sort((a, b) => (b.isTop ? 3 : 0) + b.delta - ((a.isTop ? 3 : 0) + a.delta));
  const fallbackDims = [...dimensions].sort((a, b) => b.delta - a.delta);
  const chosenDims = (positiveDims.length >= 3 ? positiveDims : fallbackDims).slice(0, 3);

  const heroAdvantages = chosenDims.map((d) => ({ tag: d.tag, text: d.heroText }));

  const detailedReasons = [
    {
      tag: isEn ? '#1 Title Fit' : '타이틀 적합도 1위',
      title: isEn
        ? `Scored ${winner.titleScore} — ${fmtDelta(leadOverAvg, ' pts')} above the other ${others.length} track(s)`
        : `타이틀 적합도 ${winner.titleScore}점 (다른 ${others.length}곡 평균 대비 ${fmtDelta(leadOverAvg, '점')})`,
      desc: runnerUp
        ? isEn
          ? `Leads #2 "${runnerUp.cleanName}" (${runnerUp.titleScore}) by +${leadOverRunnerUp} pts under the active release strategy.`
          : `현재 선택한 발매 전략 기준으로 2위 「${runnerUp.cleanName}」(${runnerUp.titleScore}점)을 +${leadOverRunnerUp}점 앞섰어요.`
        : isEn
          ? 'Ranked #1 across all evaluated dimensions.'
          : '비교 항목 전반에서 가장 균형 잡힌 점수를 기록했어요.',
    },
    ...chosenDims.map((d) => ({
      tag: d.tag,
      title: d.reasonTitle,
      desc: d.reasonDesc,
    })),
  ];

  const topMixTrack = [...allEvaluated].sort((a, b) => b.releaseScore - a.releaseScore)[0];
  if (topMixTrack && topMixTrack.fileName !== winner.fileName && topMixTrack.releaseScore - winner.releaseScore >= 3.0) {
    detailedReasons.push({
      tag: isEn ? 'Demo Fair-Play Note' : '원석 데모 공정 비교',
      title: isEn
        ? `"${topMixTrack.cleanName}" currently leads in RELEASE SCORE (+${(topMixTrack.releaseScore - winner.releaseScore).toFixed(1)})`
        : `현재 음질 점수(RELEASE SCORE)는 「${topMixTrack.cleanName}」이 더 높아요`,
      desc: isEn
        ? `However, "${winner.cleanName}" won on song potential and hook impact. Finishing its polish/master will turn it into an undeniable #1.`
        : `지금 당장 음향 마감은 「${topMixTrack.cleanName}」이 +${(topMixTrack.releaseScore - winner.releaseScore).toFixed(1)}점 높지만, 곡 잠재력과 훅은 「${winner.cleanName}」이 더 강해 1위로 올렸어요. 스튜디오 보정·마스터링만 거치면 바로 완성돼요!`,
    });
  }

  return {
    heroAdvantages,
    detailedReasons,
    avgOtherScore,
    leadOverAvg,
    leadOverRunnerUp,
  };
}

function assignAlbumRole(track, rank, winner, isEn = false) {
  if (isEn) {
    if (rank === 0) {
      return {
        roleBadge: 'Main Title',
        roleReason: track.isRoughDemo
          ? 'Top focus track potential — polish & master this demo first.'
          : 'Clear #1 focus single to lead your release.',
      };
    }
    if (rank === 1) {
      const moodDiff = Math.abs((track.valencePct ?? 50) - (winner.valencePct ?? 50));
      return {
        roleBadge: 'Pre-Release · Sub Title',
        roleReason:
          moodDiff >= 15
            ? `Offers contrasting mood (${track.valencePct}% vs ${winner.valencePct}% brightness) — ideal as a pre-release or double title.`
            : 'Strong runner-up suited for a pre-release single or follow-up focus track.',
      };
    }
    if (track.viralScore >= 86 || track.groovePct >= 80) {
      return {
        roleBadge: 'Viral B-Side',
        roleReason: `High 15s hook (${track.viralScore}) & groove (${track.groovePct}%) built for short-form reels.`,
      };
    }
    if ((track.acousticPct ?? 20) >= 40 || (track.valencePct ?? 50) <= 48) {
      return {
        roleBadge: 'Mood Maker',
        roleReason: `Warm emotional texture anchoring the album's mid-to-late narrative.`,
      };
    }
    if (track.isRoughDemo || track.soundDoctorReadyScore < 50) {
      return {
        roleBadge: 'Needs Polish',
        roleReason: `Good core idea that will shine once loudness (${track.loudness.toFixed(1)} LUFS) and mix balance are tightened.`,
      };
    }
    return {
      roleBadge: 'Album Core',
      roleReason: `Solid energy (${track.energyPct}%) and ${track.tempo} BPM drive supporting album pacing.`,
    };
  }

  if (rank === 0) {
    return {
      roleBadge: '메인 타이틀',
      roleReason: track.isRoughDemo
        ? '곡 잠재력 1순위! 보정·마스터링만 먼저 마감하면 완벽한 메인 타이틀이에요.'
        : '발매의 중심을 잡아줄 1순위 메인 타이틀 트랙이에요.',
    };
  }
  if (rank === 1) {
    const moodDiff = Math.abs((track.valencePct ?? 50) - (winner.valencePct ?? 50));
    return {
      roleBadge: '선공개 · 더블 타이틀',
      roleReason:
        moodDiff >= 15
          ? `1위와 다른 무드(밝기 ${track.valencePct}% vs ${winner.valencePct}%)로 앨범 스펙트럼을 넓혀줄 선공개·더블 타이틀 후보예요.`
          : `1위에 버금가는 완성도로 선공개 싱글이나 후속 활동곡으로 딱 좋아요.`,
    };
  }
  if (track.viralScore >= 86 || track.groovePct >= 80) {
    return {
      roleBadge: '숏폼·릴스 공략 트랙',
      roleReason: `15초 훅(${track.viralScore}점)과 그루브(${track.groovePct}%)가 살아 있어 숏폼 역주행을 노리기 좋은 곡이에요.`,
    };
  }
  if ((track.acousticPct ?? 20) >= 40 || (track.valencePct ?? 50) <= 48) {
    return {
      roleBadge: '무드·감성 트랙',
      roleReason: `깊은 감성(어쿠스틱 ${track.acousticPct}%)으로 앨범 후반부 여운과 서사를 마무리해 줘요.`,
    };
  }
  if (track.isRoughDemo || track.soundDoctorReadyScore < 50) {
    return {
      roleBadge: '보정 후 수록 권장',
      roleReason: `아이디어는 좋지만 음압(${track.loudness.toFixed(1)} LUFS)과 밸런스를 다듬은 뒤 수록하는 게 좋아요.`,
    };
  }
  return {
    roleBadge: '앨범 핵심 수록곡',
    roleReason: `안정적인 에너지(${track.energyPct}%)와 ${track.tempo} BPM 흐름으로 앨범 허리를 받쳐줘요.`,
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
  onOpenMixingWithTrack = null,
  onOpenMasterWithTrack = null,
}) {
  const isEn = lang === 'en';
  const navigate = useNavigate();
  const { enqueueFile } = useStudioPipeline();
  const { isHubEconomyActive, economy: hubEconomy, consumeFeature, refundFeature, openMissionsModal } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const isHubAdmin = Boolean(useUnifiedEconomy && hubEconomy?.is_admin);
  const epShellCost = Number(hubEconomy?.daily_pass?.title_ep_shell_cost ?? 3);
  const fullShellCost = Number(hubEconomy?.daily_pass?.title_shell_cost ?? ALBUM_SHELL_COST);
  const { current: gpCurrent, isPlaying: gpIsPlaying, playTrack, pause: gpPause, retireBlobUrl } = useGlobalPlayer();
  const retireBlobUrlRef = useRef(retireBlobUrl);
  useEffect(() => {
    retireBlobUrlRef.current = retireBlobUrl;
  }, [retireBlobUrl]);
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

  // Phase 1+2 interactive states
  const [strategy, setStrategy] = useState('balanced');
  const [resultTab, setResultTab] = useState('tracklist');
  const [expandedTrack, setExpandedTrack] = useState(null);
  const [showDeltaTable, setShowDeltaTable] = useState(false);
  const [customOrderNames, setCustomOrderNames] = useState(null);

  // Blind A/B matchup & ear vote
  const [blindMode, setBlindMode] = useState(false);
  const [blindRevealed, setBlindRevealed] = useState(false);
  const [blindPairOrder, setBlindPairOrder] = useState([]); // [leftFileName, rightFileName]
  const [selectedMatchNames, setSelectedMatchNames] = useState(['', '']);
  const [blindVoteFile, setBlindVoteFile] = useState('');
  const [abPlayingSide, setAbPlayingSide] = useState('');

  // Phase 2 AI A&R Briefing state + cache
  const [aiBriefing, setAiBriefing] = useState(null);
  const [briefingLoading, setBriefingLoading] = useState(false);
  const briefingCacheRef = useRef(new Map());

  const fileInputRef = useRef(null);
  const fileUrlMapRef = useRef(new Map());
  const abAudioRef = useRef(null);
  const abCtxRef = useRef(null);
  const abGainRef = useRef(null);
  const abStopTimerRef = useRef(null);
  const abPlaySeqRef = useRef(0);

  const stopBlindAb = () => {
    abPlaySeqRef.current += 1;
    if (abStopTimerRef.current) {
      clearTimeout(abStopTimerRef.current);
      abStopTimerRef.current = null;
    }
    if (abAudioRef.current) {
      try {
        abAudioRef.current.pause();
        abAudioRef.current.removeAttribute('src');
        abAudioRef.current.load();
      } catch {
        // Ignore teardown failures on detached audio element
      }
    }
    setAbPlayingSide('');
  };

  useEffect(() => {
    return () => {
      stopBlindAb();
      if (abCtxRef.current) {
        try {
          void abCtxRef.current.close();
        } catch {
          // AudioContext may already be closed
        }
        abCtxRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    const map = fileUrlMapRef.current;
    const activeSet = new Set(files);
    for (const [f, url] of map.entries()) {
      if (!activeSet.has(f)) {
        if (retireBlobUrlRef.current) retireBlobUrlRef.current(url);
        else {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // Ignore revoke failures
          }
        }
        map.delete(f);
      }
    }
  }, [files]);

  useEffect(() => {
    return () => {
      for (const url of fileUrlMapRef.current.values()) {
        if (retireBlobUrlRef.current) retireBlobUrlRef.current(url);
        else {
          try {
            URL.revokeObjectURL(url);
          } catch {
            // Ignore revoke failures
          }
        }
      }
      fileUrlMapRef.current.clear();
    };
  }, []);

  const rankedList = useMemo(() => {
    const evaluated = rawResults.map((t) => evaluateTrackForTitle(t, strategy));
    return [...evaluated].sort((a, b) => b.titleScore - a.titleScore);
  }, [rawResults, strategy]);

  const rankMap = useMemo(
    () => new Map(rankedList.map((t, idx) => [t.fileName, idx])),
    [rankedList],
  );
  const trackByName = useMemo(
    () => new Map(rankedList.map((t) => [t.fileName, t])),
    [rankedList],
  );

  const winner = rankedList[0] || null;
  const runnerUp = rankedList[1] || null;

  const batchSignature = useMemo(
    () => rankedList.map((t) => `${t.fileName}:${t.titleScore}`).join('|'),
    [rankedList],
  );

  // Sync default matchup tracks when a new batch or strategy changes
  useEffect(() => {
    if (rankedList.length < 2) {
      setSelectedMatchNames(['', '']);
      setBlindPairOrder([]);
      setBlindVoteFile('');
      return;
    }
    const valid = new Set(rankedList.map((t) => t.fileName));
    const curA = selectedMatchNames[0];
    const curB = selectedMatchNames[1];
    const nextA = valid.has(curA) ? curA : rankedList[0].fileName;
    const nextB =
      valid.has(curB) && curB !== nextA
        ? curB
        : (rankedList.find((t) => t.fileName !== nextA)?.fileName || rankedList[1].fileName);

    if (nextA !== curA || nextB !== curB) {
      setSelectedMatchNames([nextA, nextB]);
      setBlindPairOrder(createBlindPairOrder(nextA, nextB));
    } else if (blindPairOrder.length !== 2 || !valid.has(blindPairOrder[0]) || !valid.has(blindPairOrder[1])) {
      setBlindPairOrder(createBlindPairOrder(nextA, nextB));
    }
  }, [batchSignature]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch cached Phase 2 AI A&R Briefing for real uploaded batches
  useEffect(() => {
    if (rankedList.length < 2 || !winner) {
      setAiBriefing(null);
      return;
    }
    const localFallback = buildClientFallbackBriefing(rankedList, strategy, isEn);
    if (!user || files.length < 2) {
      setAiBriefing(localFallback);
      setBriefingLoading(false);
      return;
    }
    const cacheKey = `${batchSignature}::${strategy}::${isEn ? 'en' : 'ko'}`;
    const cached = briefingCacheRef.current.get(cacheKey);
    if (cached) {
      setAiBriefing(cached);
      setBriefingLoading(false);
      return;
    }

    let cancelled = false;
    setAiBriefing(localFallback);
    setBriefingLoading(true);

    (async () => {
      try {
        const token = await getFreshAccessToken();
        if (!token || cancelled) return;
        const res = await fetch(resolveApiUrl('/api/hub/title/briefing'), {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            lang: isEn ? 'en' : 'ko',
            strategy,
            candidates: rankedList.slice(0, 10).map((t) => ({
              title: t.cleanName.slice(0, 96),
              genre: String(t.genre || 'POP').slice(0, 30),
              title_score: t.titleScore,
              release_score: t.releaseScore,
              hook_score: t.hookPowerScore,
              chart_trend_fit: t.chartTrendFit,
              bpm: t.tempo,
              loudness: Math.max(-60, Math.min(6, Number(t.loudness) || -10)),
              is_rough_demo: Boolean(t.isRoughDemo),
              top_fix: String(t.topFixCategory || '').slice(0, 130),
            })),
          }),
        });
        if (!res.ok || cancelled) return;
        const data = await res.json();
        if (data?.headline && data?.why_winner && !cancelled) {
          briefingCacheRef.current.set(cacheKey, data);
          setAiBriefing(data);
        }
      } catch {
        // Silently keep deterministic fallback briefing
      } finally {
        if (!cancelled) setBriefingLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [batchSignature, strategy, isEn, user, files.length]); // eslint-disable-line react-hooks/exhaustive-deps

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
      artist: isEn ? 'Studio · Title Candidate' : '스튜디오 · 타이틀 후보',
      src: url,
      source: 'studio',
    };
  };

  const playTitleCandidate = (fileOrName, orderedList = null) => {
    const targetFile =
      fileOrName instanceof File
        ? fileOrName
        : files.find((f) => f.name === fileOrName) || null;
    if (!targetFile) return;
    const targetTrack = getTrackItemForFile(targetFile);
    if (!targetTrack) return;
    const sourceFiles = orderedList
      ? orderedList.map((t) => files.find((f) => f.name === t.fileName)).filter(Boolean)
      : files;
    const queue = sourceFiles.map(getTrackItemForFile).filter(Boolean);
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
    const incoming = Array.from(fileList).filter(
      (f) => /\.(mp3|wav|m4a|flac|ogg)$/i.test(f.name) || f.type.startsWith('audio/'),
    );
    if (incoming.length === 0) {
      toast.warning(
        isEn
          ? 'Only audio files (.mp3, .wav, .m4a, .flac) can be added.'
          : '오디오 파일(.mp3, .wav, .m4a, .flac)만 추가할 수 있습니다.',
      );
      return;
    }

    const checks = await Promise.all(
      incoming.map(async (f) => ({ file: f, ...(await validateAudioFileClient(f, { isEn })) })),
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
      toast.warning(`${previewMsgs}${moreLine}`);
    }
    if (validFiles.length === 0) return;

    setFiles((prev) => {
      const existingNames = new Set(prev.map((p) => p.name));
      const deduped = validFiles.filter((f) => !existingNames.has(f.name));
      const merged = [...prev, ...deduped];
      if (merged.length > 10) {
        toast.info(
          isEn
            ? 'You can compare up to 10 tracks per session.'
            : '한 번에 최대 10곡까지 비교·선정할 수 있습니다.',
        );
        return merged.slice(0, 10);
      }
      return merged;
    });
  };

  const removeFile = (name) => {
    setFiles((prev) => prev.filter((f) => f.name !== name));
  };

  const resetReportState = () => {
    stopBlindAb();
    setStrategy('balanced');
    setResultTab('tracklist');
    setExpandedTrack(null);
    setCustomOrderNames(null);
    setBlindMode(false);
    setBlindRevealed(false);
    setBlindVoteFile('');
    setShowDeltaTable(false);
    briefingCacheRef.current.clear();
  };

  const handleRequestBatchAnalysis = () => {
    if (!user) {
      setShellError(
        useUnifiedEconomy
          ? isEn
            ? `Sign in to screen titles with ${effectiveCost} Mission Shells (earn daily free shells via Missions).`
            : `타이틀곡 선정은 로그인 후 미션 조개 ${effectiveCost}개로 이용할 수 있습니다.`
          : isEn
            ? `Sign in to run Album Multi-Track Screening (${effectiveCost} Shells per run).`
            : `앨범 다중 분석은 로그인 후 이용할 수 있어요.`,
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
            ? `Not enough Shells (${shellTokens}/${effectiveCost})`
            : `조개가 부족해요! (현재 ${shellTokens}개 / 필요 ${effectiveCost}개)`,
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
      toast.warning(
        isEn
          ? 'Please drop at least 2 tracks to pick your lead single!'
          : '타이틀곡 선정을 위해 최소 2곡 이상의 음원 파일을 올려주세요!',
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
    resetReportState();
    trackFunnel('title_picker', 'start');
    let hubConsumed = null;

    try {
      const accessToken = await getFreshAccessToken();
      if (!accessToken) {
        onOpenAuth?.();
        throw new Error(
          isEn ? 'Session expired. Please sign in again.' : '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.',
        );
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
            throw new Error(
              isEn ? 'Failed to deduct shells. Please check your balance.' : '조개 차감에 실패했어요. 보유 조개를 확인해 주세요.',
            );
          }
        } else {
          const cData = await consumeRes.json().catch(() => ({}));
          throw new Error(
            cData?.detail || (isEn ? 'Failed to deduct shells. Please check your balance.' : '조개 차감에 실패했어요. 보유 조개를 확인해 주세요.'),
          );
        }
      }
      setRawResults(collected);
      trackFunnel('title_picker', 'success');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      trackFunnel('title_picker', 'fail');
      if (useUnifiedEconomy && hubConsumed) {
        await refundFeature('title_picker', hubConsumed.shells_spent);
      }
      toast.error(
        isEn
          ? `Analysis failed: ${err.message || 'Server connection error'}`
          : `분석 중 오류가 발생했습니다: ${err.message || '서버 연결 오류'}`,
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleLoadSampleAlbum = () => {
    resetReportState();
    setRawResults(SAMPLE_ALBUM_TRACKS);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // =====================================================================
  // 1. 분석 진행 중 화면
  // =====================================================================
  if (analyzing) {
    const pct = Math.round((progressIdx / Math.max(1, files.length)) * 100);
    const currentLeader =
      rawResults.length > 0
        ? [...rawResults].sort(
            (a, b) =>
              (b.dual_scores?.title_genre_score ?? b.dual_scores?.genre_score ?? 0) -
              (a.dual_scores?.title_genre_score ?? a.dual_scores?.genre_score ?? 0),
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
          <div
            style={{
              display: 'inline-block',
              fontSize: '12.5px',
              color: '#4ade80',
              background: '#0d2918',
              border: '1px solid rgba(30, 215, 96, 0.4)',
              padding: '5px 13px',
              borderRadius: '999px',
              fontWeight: 700,
              marginBottom: '16px',
            }}
          >
            {isEn ? `Auditioning: '${currentTrackName}'` : `현재 분석 중: ‘${currentTrackName}’`}
          </div>
          <div className="bar-track" style={{ height: '10px', marginBottom: '16px' }}>
            <div
              className="bar-fill"
              style={{
                width: `${pct}%`,
                background: '#1ed760',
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
                ? 'KKIRI is waking up the AI audio engine — next tracks process faster!'
                : 'KKIRI가 음악을 정밀하게 분석하는 중이에요. 다음 곡부터는 훨씬 빨라집니다!'}
            </div>
          )}
          {currentLeader && (
            <div
              style={{
                background: 'rgba(30, 215, 96, 0.1)',
                border: '1px solid rgba(30, 215, 96, 0.35)',
                borderRadius: '10px',
                padding: '9px 12px',
                fontSize: '12px',
                color: '#d4d4d8',
              }}
            >
              <strong>{isEn ? 'Current Front-Runner:' : '현재 잠정 1위 선두:'}</strong>{' '}
              <span style={{ color: '#1ed760', fontWeight: 800 }}>{currentLeader.file_name}</span>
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
    const relativeInfo = buildRelativeAdvantages(winner, rankedList, isEn);
    const defaultRecommended = buildSmartTracklist(rankedList);
    const activeOrder =
      customOrderNames && customOrderNames.length === rankedList.length
        ? customOrderNames.map((n) => trackByName.get(n)).filter(Boolean)
        : defaultRecommended;
    const isCustomOrder = Boolean(customOrderNames && customOrderNames.length === rankedList.length);

    const deltaRows = runnerUp ? buildVersionDeltaRows(winner, runnerUp, isEn) : [];
    const fileByName = new Map(files.map((f) => [f.name, f]));
    const winnerFile = fileByName.get(winner.fileName) || null;
    const chartBadge = formatChartMonthBadge(winner.chartUpdatedAt, isEn);

    // Blind matchup pair (randomized!)
    const matchA = trackByName.get(selectedMatchNames[0]) || winner;
    const matchB = trackByName.get(selectedMatchNames[1]) || runnerUp;
    const fileA = fileByName.get(matchA?.fileName) || null;
    const fileB = fileByName.get(matchB?.fileName) || null;
    const canBlindAb = Boolean(matchA && matchB && fileA && fileB);

    const displayPair =
      blindMode && blindPairOrder.length === 2
        ? [
            trackByName.get(blindPairOrder[0]) || matchA,
            trackByName.get(blindPairOrder[1]) || matchB,
          ]
        : [matchA, matchB];

    const abCandidates = canBlindAb
      ? displayPair.map((tr, idx) => ({
          side: idx === 0 ? 'A' : 'B',
          blindLabel: isEn ? `Candidate ${idx === 0 ? 'A' : 'B'}` : `후보 ${idx === 0 ? 'A' : 'B'}`,
          track: tr,
          file: fileByName.get(tr.fileName),
        }))
      : [];

    const playBlindCandidate = (cand) => {
      if (!cand?.file) return;
      if (abPlayingSide === cand.side) {
        stopBlindAb();
        return;
      }
      stopBlindAb();
      gpPause();
      const playSeq = ++abPlaySeqRef.current;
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
          if (abPlaySeqRef.current !== playSeq) return;
          if (startAt > 0 && startAt < (el.duration || 0) - 2) {
            el.currentTime = startAt;
          }
        };
        el.onended = () => {
          if (abPlaySeqRef.current !== playSeq) return;
          stopBlindAb();
        };
        void el
          .play()
          .then(() => {
            if (abPlaySeqRef.current !== playSeq) {
              try {
                el.pause();
              } catch {
                // Ignore stale pause errors
              }
              return;
            }
            setAbPlayingSide(cand.side);
            abStopTimerRef.current = setTimeout(() => {
              if (abPlaySeqRef.current === playSeq) stopBlindAb();
            }, 15000);
          })
          .catch(() => {
            if (abPlaySeqRef.current !== playSeq) return;
            stopBlindAb();
          });
      } catch {
        if (abPlaySeqRef.current === playSeq) stopBlindAb();
      }
    };

    const handleDownloadBattleCard = () => {
      try {
        const canvas = document.createElement('canvas');
        renderBattleMatchupCardToCanvas(canvas, {
          isEn,
          rankedList,
          leadOverRunnerUp: relativeInfo.leadOverRunnerUp,
          strategy,
        });
        canvas.toBlob((blob) => {
          if (!blob) return;
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = `kkiri_title_${strategy}_card.png`;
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
      const toSend = activeOrder.map((t) => fileByName.get(t.fileName)).filter(Boolean);
      if (toSend.length === 0) {
        toast.info(
          isEn
            ? 'Upload your own tracks (not sample) to send to Release.'
            : '샘플 대신 직접 올린 음원이 있을 때 릴리즈로 보낼 수 있어요.',
        );
        return;
      }
      toSend.forEach((f) => enqueueFile('audio', f, f.name));
      toast.success(
        isEn
          ? `Queued ${toSend.length} track(s) for Release in the active order.`
          : `${toSend.length}곡을 현재 트랙 순서대로 릴리즈 대기열에 담았어요.`,
        {
          action: {
            label: isEn ? 'Open Release' : '릴리즈로 이동',
            onClick: () => navigate('/release'),
          },
        },
      );
    };

    const handleSendWinnerToStudio = () => {
      if (!winnerFile) return;
      const shouldMasterDirect = winner.soundDoctorReadyScore >= 85 && !winner.isRoughDemo;
      const payload = {
        file: winnerFile,
        analysisResult: winner.raw,
        highlightOffset: winner.viralStartSec,
        masterPreviewId: winner.raw?.master_preview_id || '',
      };
      if (shouldMasterDirect && onOpenMasterWithTrack) {
        onOpenMasterWithTrack(payload);
      } else if (onOpenMixingWithTrack) {
        onOpenMixingWithTrack(payload);
      } else if (onOpenMasterWithTrack) {
        onOpenMasterWithTrack(payload);
      }
    };

    const handleMoveRow = (idx, dir) => {
      const names = activeOrder.map((t) => t.fileName);
      setCustomOrderNames(moveTrackInOrder(names, idx, dir));
    };

    const winnerReadyForMaster = winner.soundDoctorReadyScore >= 85 && !winner.isRoughDemo;
    const earVotedTrack = blindVoteFile ? trackByName.get(blindVoteFile) : null;
    const pairHigher =
      matchA && matchB
        ? matchA.titleScore >= matchB.titleScore
          ? matchA
          : matchB
        : null;
    const earMatchedAi = Boolean(earVotedTrack && pairHigher && earVotedTrack.fileName === pairHigher.fileName);

    return (
      <div className="app-stage-container">
        {/* 상단 컨트롤 바 */}
        <div className="title-report-topbar">
          <div className="flex flex-wrap items-center gap-2">
            <span className="lounge-step-tag" style={{ margin: 0 }}>
              {isEn
                ? `TITLE PICKER · ${rankedList.length} TRACKS`
                : `타이틀 선정 · ${rankedList.length}곡 비교`}
            </span>
            <span className="rounded-full border border-sky-400/35 bg-sky-500/12 px-2.5 py-0.5 text-[10.5px] font-bold text-sky-200">
              {chartBadge}
            </span>
          </div>
          <button
            type="button"
            className="title-reset-btn"
            onClick={() => {
              resetReportState();
              setRawResults([]);
            }}
          >
            {isEn ? '← New Batch' : '← 다른 후보곡 비교하기'}
          </button>
        </div>

        {/* 발매 목적 3모드 전환 바 (추가 조개 0개 · 실시간 재정렬) */}
        <div className="mb-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
          {TITLE_STRATEGY_OPTIONS.map((opt) => {
            const active = strategy === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  stopBlindAb();
                  setStrategy(opt.id);
                  setCustomOrderNames(null);
                  setBlindRevealed(false);
                  setBlindVoteFile('');
                  setBlindPairOrder(
                    selectedMatchNames[0] && selectedMatchNames[1]
                      ? createBlindPairOrder(selectedMatchNames[0], selectedMatchNames[1])
                      : [],
                  );
                }}
                className={`rounded-xl border px-3.5 py-2.5 text-left transition ${
                  active
                    ? 'border-[#1ed760]/65 bg-[#1ed760]/12 text-white shadow-[0_0_0_1px_rgba(30,215,96,0.2)]'
                    : 'border-white/[0.09] bg-[#131319] text-zinc-300 hover:border-white/25'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className={`text-[12.5px] font-extrabold ${active ? 'text-[#4ade80]' : 'text-zinc-100'}`}>
                    {isEn ? opt.labelEn : opt.labelKo}
                  </span>
                  {active && (
                    <span className="rounded bg-[#1ed760]/20 px-1.5 py-0.5 text-[9.5px] font-bold text-[#4ade80]">
                      {isEn ? 'ON' : '적용 중'}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 text-[11px] text-zinc-400">
                  {isEn ? opt.subEn : opt.subKo}
                </div>
              </button>
            );
          })}
        </div>

        {/* 1위 추천 타이틀곡 히어로 카드 */}
        <div className="title-winner-hero">
          <div className="title-winner-top">
            <div className="flex flex-wrap items-center gap-2">
              <span className="title-winner-badge">
                {isEn ? '#1 RECOMMENDED TITLE' : '추천 1위 타이틀'}
              </span>
              {winner.isRoughDemo && (
                <span className="rounded-full border border-amber-400/45 bg-amber-500/15 px-2.5 py-0.5 text-[10.5px] font-bold text-amber-200">
                  {isEn ? '💎 Rough Demo · High Upside' : '💎 원석 데모 · 보정 시 급상승'}
                </span>
              )}
            </div>
            <span className="title-winner-meta">
              {winner.genre} · {winner.tempo} BPM · {winner.keyName}
            </span>
          </div>

          <h2 className="title-winner-name">{winner.cleanName}</h2>

          {/* 2축 분리 배너: 타이틀 적합도 + RELEASE SCORE */}
          <div className="title-single-score-banner">
            <div className="title-single-score-left">
              <div className="title-single-score-label">
                {isEn ? 'Title Fit Score' : '타이틀 적합도'}
              </div>
              <div className="title-single-score-num">
                {winner.titleScore}
                <span>{isEn ? '' : '점'}</span>
              </div>
            </div>
            <div className="title-single-score-meta">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-lg border border-white/12 bg-white/[0.05] px-2 py-0.5 font-mono-code text-[11px] font-bold text-zinc-200">
                  RELEASE SCORE {winner.releaseScore.toFixed(1)}
                </span>
                <span className="rounded-lg border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 font-mono-code text-[11px] font-bold text-sky-200">
                  {isEn ? 'Genre Trend' : '장르 트렌드'} {winner.chartTrendFit.toFixed(1)}
                </span>
              </div>
              <div className="title-single-score-rankline mt-1.5">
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
                  ? 'Demos are compared fairly without penalizing unmastered loudness.'
                  : '러프 데모도 음압 불이익 없이 곡 구조·15초 훅·장르 트렌드·사운드 균형으로 공정 비교해요.'}
              </div>
            </div>
          </div>

          {/* 다른 후보곡 대비 강점 요약 */}
          <div className="title-hero-adv-label">
            {isEn ? 'Why this beats the other candidates' : '다른 후보곡 대비 이 곡만의 강점'}
          </div>
          <div className="title-hero-highlights">
            {relativeInfo.heroAdvantages.map((adv, idx) => (
              <div key={idx} className="title-hero-hl-row">
                <span className="title-hero-hl-tag">{adv.tag}</span>
                <span className="title-hero-hl-title">{adv.text}</span>
              </div>
            ))}
          </div>

          {/* 액션 버튼 바: 스튜디오 직결 · 9:16 결과 카드 · 릴리즈 직송 · 앨범 커버 */}
          <div className="mt-3.5 flex flex-wrap items-center justify-end gap-2">
            {winnerFile && (onOpenMixingWithTrack || onOpenMasterWithTrack) && (
              <button
                type="button"
                onClick={handleSendWinnerToStudio}
                className="rounded-xl border border-emerald-400/55 bg-emerald-500/18 px-3.5 py-2 text-[12px] font-extrabold text-emerald-200 transition hover:bg-emerald-500/28"
              >
                {winnerReadyForMaster
                  ? isEn ? 'Master #1 Track →' : '1위 곡 AI 마스터링 →'
                  : isEn ? 'Polish #1 Track →' : '1위 곡 사운드 보정 →'}
              </button>
            )}
            <button
              type="button"
              onClick={handleDownloadBattleCard}
              className="rounded-xl border border-white/[0.14] bg-[#16161d] px-3.5 py-2 text-[12px] font-bold text-zinc-100 transition hover:border-white/[0.26] hover:bg-[#1e1e27]"
            >
              {isEn ? 'Save 9:16 Card' : '9:16 결과 카드 저장'}
            </button>
            {files.length > 0 && (
              <button
                type="button"
                onClick={handleSendToRelease}
                className="rounded-xl border border-sky-400/45 bg-sky-500/15 px-3.5 py-2 text-[12px] font-bold text-sky-200 transition hover:bg-sky-500/25"
              >
                {isCustomOrder
                  ? isEn ? 'Queue Custom Order →' : '현재 순서로 릴리즈 보내기 →'
                  : isEn ? 'Queue Order to Release →' : '추천 순서로 릴리즈 보내기 →'}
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
                {isEn ? 'Create Cover for #1 →' : '1위 곡으로 앨범 커버 →'}
              </button>
            )}
          </div>
        </div>

        {/* Phase 2: AI A&R 프로듀서 비교 브리핑 */}
        {aiBriefing && (
          <div className="mb-3 rounded-2xl border border-white/[0.08] bg-[#121216] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="rounded-md border border-[#1ed760]/30 bg-[#0d2918] px-2 py-0.5 text-[10px] font-extrabold text-[#4ade80]">
                  {aiBriefing.source === 'llm'
                    ? isEn ? '✨ AI A&R Briefing' : '✨ AI A&R 브리핑'
                    : isEn ? 'A&R Summary' : 'A&R 핵심 요약'}
                </span>
                {briefingLoading && (
                  <span className="animate-pulse text-[11px] text-zinc-400">
                    {isEn ? 'Polishing insights...' : '맞춤 총평 정리 중...'}
                  </span>
                )}
              </div>
            </div>
            <div className="mt-2 text-[13.5px] font-extrabold text-zinc-100">
              {aiBriefing.headline}
            </div>
            <div className="mt-2.5 space-y-1.5 text-[12px] leading-relaxed text-zinc-300">
              <div>
                <strong className="text-[#4ade80]">{isEn ? 'Why #1: ' : '1위 이유: '}</strong>
                {aiBriefing.why_winner}
              </div>
              <div>
                <strong className="text-sky-300">{isEn ? '#2 Role: ' : '2위 활용: '}</strong>
                {aiBriefing.runner_up_role}
              </div>
              <div>
                <strong className="text-amber-200">{isEn ? 'Next Step: ' : '발매 전 할 일: '}</strong>
                {aiBriefing.pre_release_fix}
              </div>
            </div>
          </div>
        )}

        {/* 동일 음량(LUFS-Matched) 랜덤 블라인드 15초 A/B + 자유 매치업 + 내 귀 투표 */}
        {canBlindAb && (
          <div className="mb-3 rounded-2xl border border-white/[0.09] bg-[#131319] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-[13px] font-extrabold text-zinc-100">
                  {isEn
                    ? 'Loudness-Matched 15s Blind A/B Audition (-12 LUFS)'
                    : '동일 음량 15초 블라인드 A/B 청음 (-12 LUFS)'}
                </div>
                <div className="text-[11.5px] text-zinc-400">
                  {isEn
                    ? 'Randomizes A/B sides fairly and lets you vote with your ears before revealing.'
                    : '큰 소리 착각 없이 A/B 좌우를 진짜 랜덤으로 섞어 내 귀로 먼저 골라보세요.'}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    stopBlindAb();
                    setBlindMode((v) => {
                      const next = !v;
                      if (next && matchA && matchB) {
                        setBlindPairOrder(createBlindPairOrder(matchA.fileName, matchB.fileName));
                      }
                      return next;
                    });
                    setBlindRevealed(false);
                    setBlindVoteFile('');
                  }}
                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                    blindMode
                      ? 'border-amber-400/50 bg-amber-500/15 text-amber-200'
                      : 'border-white/15 bg-white/[0.04] text-zinc-300'
                  }`}
                >
                  {blindMode
                    ? isEn ? 'Blind ON' : '블라인드 ON'
                    : isEn ? 'Blind Test' : '블라인드 모드'}
                </button>
                {blindMode && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        stopBlindAb();
                        setBlindPairOrder(createBlindPairOrder(matchA.fileName, matchB.fileName));
                        setBlindRevealed(false);
                        setBlindVoteFile('');
                      }}
                      className="rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-bold text-zinc-300 hover:border-white/30"
                    >
                      {isEn ? 'Reshuffle' : '다시 섞기'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBlindRevealed((v) => !v)}
                      className="rounded-lg border border-[#1ed760]/40 bg-[#1ed760]/12 px-2.5 py-1 text-[11px] font-bold text-[#4ade80]"
                    >
                      {blindRevealed
                        ? isEn ? 'Hide Names' : '정답 숨기기'
                        : isEn ? 'Reveal' : '정답 공개'}
                    </button>
                  </>
                )}
              </div>
            </div>

            {/* 비교할 2곡 자유 선택 (블라인드 가림 중엔 스포 방지 숨김) */}
            {rankedList.length >= 3 && (!blindMode || blindRevealed) && (
              <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <span className="shrink-0 font-bold">{isEn ? 'Slot A' : '비교 1'}</span>
                  <select
                    value={matchA.fileName}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === matchB.fileName) return;
                      stopBlindAb();
                      setSelectedMatchNames([val, matchB.fileName]);
                      setBlindPairOrder(createBlindPairOrder(val, matchB.fileName));
                      setBlindVoteFile('');
                    }}
                    className="w-full min-w-0 rounded-lg border border-white/12 bg-[#0b0b0f] px-2 py-1.5 text-[11.5px] text-zinc-200"
                  >
                    {rankedList.map((tr, i) => (
                      <option key={tr.fileName} value={tr.fileName} disabled={tr.fileName === matchB.fileName}>
                        #{i + 1} · {tr.cleanName}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="flex items-center gap-2 text-[11px] text-zinc-400">
                  <span className="shrink-0 font-bold">{isEn ? 'Slot B' : '비교 2'}</span>
                  <select
                    value={matchB.fileName}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === matchA.fileName) return;
                      stopBlindAb();
                      setSelectedMatchNames([matchA.fileName, val]);
                      setBlindPairOrder(createBlindPairOrder(matchA.fileName, val));
                      setBlindVoteFile('');
                    }}
                    className="w-full min-w-0 rounded-lg border border-white/12 bg-[#0b0b0f] px-2 py-1.5 text-[11.5px] text-zinc-200"
                  >
                    {rankedList.map((tr, i) => (
                      <option key={tr.fileName} value={tr.fileName} disabled={tr.fileName === matchA.fileName}>
                        #{i + 1} · {tr.cleanName}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {abCandidates.map((cand) => {
                const isPlayingThis = abPlayingSide === cand.side;
                const displayName =
                  blindMode && !blindRevealed
                    ? cand.blindLabel
                    : `${cand.track.cleanName} (${cand.track.titleScore}${isEn ? '' : '점'})`;
                return (
                  <div key={cand.side} className="space-y-1.5">
                    <button
                      type="button"
                      onClick={() => playBlindCandidate(cand)}
                      className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition ${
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
                    {blindMode && !blindRevealed && (
                      <button
                        type="button"
                        onClick={() => {
                          setBlindVoteFile(cand.track.fileName);
                          setBlindRevealed(true);
                        }}
                        className="w-full rounded-lg border border-amber-400/35 bg-amber-500/10 py-1.5 text-[11px] font-bold text-amber-200 transition hover:bg-amber-500/20"
                      >
                        {isEn
                          ? `My Ear Picks ${cand.blindLabel}`
                          : `내 귀 선택: ${cand.blindLabel}가 더 끌려요`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>

            {blindRevealed && earVotedTrack && (
              <div
                className={`mt-2.5 rounded-xl border px-3 py-2 text-[11.5px] font-semibold ${
                  earMatchedAi
                    ? 'border-[#1ed760]/40 bg-[#1ed760]/10 text-[#86efac]'
                    : 'border-sky-400/40 bg-sky-500/10 text-sky-200'
                }`}
              >
                {earMatchedAi
                  ? isEn
                    ? `Your ears matched the AI pick! Both favored 「${earVotedTrack.cleanName}」.`
                    : `내 귀와 AI 선택이 일치해요! 둘 다 「${earVotedTrack.cleanName}」을 골랐어요.`
                  : isEn
                    ? `Your ears picked 「${earVotedTrack.cleanName}」 while the data favored 「${pairHigher?.cleanName}」 — try switching strategy mode or trusting your gut!`
                    : `내 귀는 「${earVotedTrack.cleanName}」, 데이터는 「${pairHigher?.cleanName}」을 골랐어요 — 발매 목적 모드를 바꿔 보거나 내 취향을 믿어 보세요!`}
              </div>
            )}
          </div>
        )}

        {/* 1위 vs 2위 상세 비교표 */}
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
                ? isEn ? 'Hide #1 vs #2 Comparison' : '1위 vs 2위 상세 비교표 접기'
                : isEn ? 'Compare #1 vs #2 Metrics' : '1위 vs 2위 상세 비교표 보기'}
            </button>
          </div>
        )}

        {/* 2분할 리포트 탭 */}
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
              {isEn ? 'Smooth BPM flow · reorderable' : 'BPM 흐름 보정 · 직접 순서 조정'}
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

        {/* 탭 1: 스마트 트랙순서 (▲/▼ 편집 지원) */}
        {resultTab === 'tracklist' && (() => {
          const arcCount = activeOrder.length;
          const arcPts = activeOrder.map((t, i) => {
            const x = arcCount === 1 ? 210 : 34 + (i / (arcCount - 1)) * 352;
            const e = Math.max(10, Math.min(96, t.energyPct));
            const y = 74 - (e / 100) * 52;
            return { x, y, t, i, isMain: t.fileName === winner.fileName };
          });
          const linePoints = arcPts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

          return (
            <div className="title-section-card">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="title-sec-hint" style={{ marginBottom: 0 }}>
                  {isEn
                    ? 'Sequenced to avoid harsh BPM jumps. Use ▲/▼ to tweak order before queuing to Release.'
                    : '급격한 BPM 점프를 줄인 추천 순서예요. ▲/▼ 버튼으로 직접 미세 조정 후 릴리즈로 보낼 수 있어요.'}
                </div>
                {isCustomOrder && (
                  <button
                    type="button"
                    onClick={() => setCustomOrderNames(null)}
                    className="rounded-lg border border-white/15 bg-white/[0.04] px-2.5 py-1 text-[11px] font-bold text-zinc-300 hover:border-white/30"
                  >
                    {isEn ? 'Reset Order' : '추천 순서 초기화'}
                  </button>
                )}
              </div>

              {arcPts.length >= 2 && (
                <div className="title-story-arc-box mt-3">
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
                {activeOrder.map((t, i) => {
                  const rankIdx = rankMap.get(t.fileName) ?? i;
                  const roleInfo = assignAlbumRole(t, rankIdx, winner, isEn);
                  const isMain = t.fileName === winner.fileName;
                  const isOpen = expandedTrack === t.fileName;
                  let flowLabel = isEn ? 'Album Track' : '수록곡';
                  if (i === 0 && !isMain) flowLabel = isEn ? 'Opener · Pre-Release' : '오프닝 · 선공개 추천';
                  if (isMain) flowLabel = isEn ? 'Lead Title' : '메인 타이틀';
                  else if (i === activeOrder.length - 1) flowLabel = isEn ? 'Closing Finale' : '여운 피날레';
                  else if (i > 0) flowLabel = isEn ? 'Bridge' : '무드 브릿지';

                  const cleanRowDlComment = String(t.raw?.dual_brain?.right_brain_dl?.comment || '')
                    .replace(/48kHz\s*/gi, '')
                    .trim();

                  return (
                    <div
                      key={t.fileName}
                      onClick={() => setExpandedTrack(isOpen ? null : t.fileName)}
                      className={`title-flow-row interactive${isMain ? ' is-main' : ''}`}
                    >
                      <div className="title-flow-num">{String(i + 1).padStart(2, '0')}</div>
                      <div className="title-flow-body">
                        <div className="title-flow-top">
                          <div className="title-rank-title-wrap">
                            <strong className="title-flow-name">{t.cleanName}</strong>
                            <span className={`title-flow-role${isMain ? ' is-main' : ''}`}>
                              {flowLabel}
                            </span>
                            {t.isRoughDemo && (
                              <span className="rounded border border-amber-400/35 bg-amber-500/12 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-200">
                                {isEn ? 'Demo' : '원석 데모'}
                              </span>
                            )}
                          </div>
                          <div className="title-flow-right">
                            <div className="flex items-center gap-0.5">
                              <button
                                type="button"
                                disabled={i === 0}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveRow(i, -1);
                                }}
                                aria-label={isEn ? 'Move up' : '위로 이동'}
                                className="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-[10px] text-zinc-300 disabled:opacity-30"
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                disabled={i === activeOrder.length - 1}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleMoveRow(i, 1);
                                }}
                                aria-label={isEn ? 'Move down' : '아래로 이동'}
                                className="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 text-[10px] text-zinc-300 disabled:opacity-30"
                              >
                                ▼
                              </button>
                            </div>
                            {hubEmbedded && files.some((f) => f.name === t.fileName) && (() => {
                              const matched = files.find((f) => f.name === t.fileName);
                              const trackId = matched ? `title:${matched.name}:${matched.size}` : '';
                              const isPlayingThis = Boolean(trackId && gpCurrent?.id === trackId && gpIsPlaying);
                              return (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    playTitleCandidate(matched, activeOrder);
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
                                  {isPlayingThis ? (isEn ? 'Pause' : '정지') : (isEn ? '▶ Play' : '▶ 듣기')}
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
                          {t.genre} · {t.tempo} BPM · RELEASE {t.releaseScore.toFixed(1)} · {isEn ? `Hook ${t.viralLabel}` : `훅 ${t.viralLabel}`}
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
                            <div>
                              • <strong>{isEn ? 'Sound Doctor:' : '사운드 닥터:'}</strong>{' '}
                              {(t.raw?.feedback || [])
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
                ? 'Why this track leads under the selected release strategy.'
                : '선택한 발매 목적 기준으로 이 곡이 1위로 선정된 핵심 근거예요.'}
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
  if (hubEmbedded) {
    return (
      <div className="app-stage-container">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
          {/* Left 7 Cols: Title Picker Upload Workbench */}
          <section className="flex flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-6 lg:col-span-7">
            <div className="border-b border-white/[0.07] pb-4">
              <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-white sm:text-[18px]">
                {isEn ? 'Upload 2–10 candidate tracks to compare' : '비교할 후보곡 2~10곡을 올려주세요'}
              </h2>
              <p className="mt-1 text-[12.5px] leading-snug text-zinc-400">
                {isEn
                  ? 'Compare 2–10 demos fairly on structure, 15s hook, and sonic balance without penalizing rough loudness.'
                  : '후보곡 2~10곡을 올리면 음압 불이익 없이 곡 구조·15초 훅·사운드 균형으로 공정 비교해 1위와 트랙순서를 잡아드려요.'}
              </p>
            </div>

            {/* Dot-Grid Multi Dropzone */}
            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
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
              className={`relative mt-4 cursor-pointer overflow-hidden rounded-xl border border-dashed px-5 py-9 text-center transition ${
                dragActive
                  ? 'border-[#1ed760] bg-[#0f1612]'
                  : 'border-[#1ed760]/35 bg-[#0d0d11] hover:border-[#1ed760]/70 hover:bg-[#0f1310]'
              }`}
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
              <div
                className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:20px_20px]"
                aria-hidden="true"
              />
              <div
                className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_at_top,rgba(30,215,96,0.13),transparent_70%)]"
                aria-hidden="true"
              />
              <div className="relative z-10 flex flex-col items-center">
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
            </div>

            {/* Candidate Queue */}
            {files.length > 0 && (
              <div className="mt-4 rounded-xl border border-[#1ed760]/25 bg-[#0d0d11] p-3.5">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[12px] font-extrabold text-[#4ade80]">
                    {isEn ? `Queued Candidates (${files.length})` : `대기 중인 앨범 후보곡 (${files.length}곡)`}
                  </span>
                  <div className="flex items-center gap-2">
                    {files.length < 10 && (
                      <button
                        type="button"
                        onClick={() => fileInputRef.current?.click()}
                        className="cursor-pointer rounded-lg border border-[#1ed760]/40 bg-[#0d2918] px-2.5 py-1 text-[11px] font-bold text-[#4ade80] transition hover:border-[#1ed760]/70"
                      >
                        {isEn ? '+ Add Track' : '+ 곡 추가'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setFiles([])}
                      className="cursor-pointer bg-transparent text-[11px] text-zinc-400 underline underline-offset-2 hover:text-zinc-200"
                    >
                      {isEn ? 'Clear All' : '전체 비우기'}
                    </button>
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  {files.map((f, idx) => {
                    const trackId = `title:${f.name}:${f.size}`;
                    const isPlayingThis = Boolean(gpCurrent?.id === trackId && gpIsPlaying);
                    return (
                      <div
                        key={f.name}
                        className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.06] bg-[#141419] px-3 py-2 text-[12px]"
                      >
                        <span className="inline-flex min-w-0 items-center gap-2 font-semibold text-zinc-100">
                          <span className="title-queue-slot">{String(idx + 1).padStart(2, '0')}</span>
                          <span className="truncate">{f.name}</span>
                        </span>
                        <div className="flex shrink-0 items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => playTitleCandidate(f)}
                            className={`cursor-pointer rounded-md border px-2 py-0.5 text-[11px] font-bold transition ${
                              isPlayingThis
                                ? 'border-[#1ed760]/55 bg-[#0d2918] text-[#4ade80]'
                                : 'border-white/[0.12] bg-[#18181f] text-zinc-300 hover:text-white'
                            }`}
                          >
                            {isPlayingThis ? (isEn ? 'Pause' : '정지') : (isEn ? '▶ Play' : '▶ 듣기')}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeFile(f.name)}
                            className="cursor-pointer rounded-md border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20"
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

            {/* Action Footer */}
            <div className="mt-5 flex flex-col gap-2.5 border-t border-white/[0.07] pt-4">
              <div className="flex flex-col gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={handleRequestBatchAnalysis}
                  className={`flex-1 cursor-pointer rounded-xl px-5 py-3 text-[13.5px] font-extrabold transition ${
                    !user || (!isHubAdmin && Number(shellTokens) < effectiveCost)
                      ? 'border border-white/[0.12] bg-[#1c1c24] text-zinc-200 hover:border-white/[0.24]'
                      : 'bg-[#1ed760] text-[#04150a] shadow-[0_0_20px_rgba(30,215,96,0.2)] hover:bg-[#34e272]'
                  }`}
                >
                  {!user ? (
                    <span>{isEn ? 'Sign In & Screen Titles' : '로그인하고 타이틀곡 분석'}</span>
                  ) : !isHubAdmin && effectiveCost > 0 && Number(shellTokens) < effectiveCost ? (
                    <span>
                      {isEn
                        ? `Need ${Math.max(1, effectiveCost - Number(shellTokens))} more (${shellTokens}/${effectiveCost})`
                        : `조개 ${Math.max(1, effectiveCost - Number(shellTokens))}개 더 필요 (필요 ${effectiveCost}개)`}
                    </span>
                  ) : (
                    <span>
                      {isEn
                        ? `Start Title Screening${files.length > 0 ? ` (${files.length})` : ''}`
                        : `${files.length > 0 ? `${files.length}곡 ` : ''}타이틀곡 분석 시작`}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={handleLoadSampleAlbum}
                  className="cursor-pointer rounded-xl border border-white/[0.14] bg-[#16161d] px-4 py-3 text-[12.5px] font-bold text-zinc-200 transition hover:border-[#1ed760]/45 hover:text-white"
                >
                  {isEn ? 'Try 5-Track Sample' : '5곡 샘플 체험'}
                </button>
              </div>
              <div className="text-center text-[11.5px] text-zinc-400">
                {user ? (
                  <>
                    보유 조개{' '}
                    <strong className={Number(shellTokens) >= effectiveCost ? 'text-[#4ade80]' : 'text-amber-300'}>
                      {shellTokens} / {hubEconomy?.max_shells ?? 20}개
                    </strong>{' '}
                    · 2~5곡 조개 {epShellCost}개 · 6~10곡 조개 {fullShellCost}개
                  </>
                ) : (
                  <>
                    {isEn
                      ? `Sign in · 2–5 tracks: ${epShellCost} Shells · 6–10 tracks: ${fullShellCost} Shells`
                      : `로그인 후 이용 가능 · 2~5곡 조개 ${epShellCost}개 · 6~10곡 조개 ${fullShellCost}개`}
                  </>
                )}
              </div>
              {shellError && (
                isKkiriBusyError(shellError) ? (
                  <KkiriBusyBanner context="title" />
                ) : (
                  <div className="text-center text-[12px] font-semibold text-rose-400">
                    {shellError}
                  </div>
                )
              )}
            </div>
          </section>

          {/* Right 5 Cols (Desktop Only): Strategy Modes & Fair Comparison Specs */}
          <aside className="hidden flex-col gap-4 lg:col-span-5 lg:flex">
            <div className="rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-extrabold text-white">
                  {isEn ? '3 Release Strategy Modes' : '발매 목적 3모드 시뮬레이션'}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {TITLE_STRATEGY_OPTIONS.map((opt) => (
                  <div
                    key={opt.id}
                    className="rounded-xl border border-white/[0.07] bg-[#0d0d11] px-3.5 py-3"
                  >
                    <div className="text-[12.5px] font-bold text-zinc-100">
                      {isEn ? opt.labelEn : opt.labelKo}
                    </div>
                    <div className="mt-0.5 text-[11px] text-zinc-400">
                      {isEn ? opt.subEn : opt.subKo}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-1 flex-col rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
              <div className="mb-3 text-[13px] font-extrabold text-white">
                {isEn ? 'Comparison & Pipeline' : '공정 비교 & 파이프라인 연동'}
              </div>
              <div className="space-y-2 text-[12px]">
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                  <span className="text-zinc-400">러프 데모 보정</span>
                  <span className="font-bold text-[#4ade80]">음압 불이익 없이 공정 비교</span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                  <span className="text-zinc-400">블라인드 청음</span>
                  <span className="font-bold text-zinc-100">-12 LUFS 랜덤 15초 A/B</span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#0d0d11] px-3.5 py-2.5">
                  <span className="text-zinc-400">직결 연동</span>
                  <span className="font-bold text-zinc-200">스튜디오 · 커버 · 릴리즈 전송</span>
                </div>
              </div>
            </div>
          </aside>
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
            isEn
              ? `Use ${effectiveCost} Mission Shells`
              : `미션 조개 ${effectiveCost}개 사용`
          }
          message={
            isEn
              ? `Screen ${files.length} tracks using ${effectiveCost} Mission Shells.\nReady to start?`
              : `미션 조개 ${effectiveCost}개로 후보 ${files.length}곡을 공정 비교합니다.\n지금 바로 시작할까요?`
          }
          confirmLabel={
            isEn
              ? `Spend ${effectiveCost} Shells & Start`
              : `미션 조개 ${effectiveCost}개 쓰고 시작`
          }
          cancelLabel={isEn ? 'Cancel' : '취소'}
        />
      </div>
    );
  }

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
            ? 'Upload 2–10 demos to compare structure, 15s hook impact, and sonic balance fairly without penalizing rough loudness — plus release strategies and blind 15s A/B hooks.'
            : '후보곡 2~10곡을 올리면 데모 음압 불이익 없이 곡 구조·15초 훅·사운드 균형으로 공정 비교하고, 발매 목적별 1위와 추천 트랙순서까지 한 번에 잡아드려요.'}
        </p>
      </div>

      <div className="title-value-grid">
        <div className="title-value-card">
          <div className="title-value-num">
            {isEn ? '01 · Fair Demo Comparison' : '01 · 데모 공정 비교 & 3모드'}
          </div>
          <div className="title-value-desc">
            {isEn
              ? 'Switch between Balanced, Short-Form Viral, and Sound Polish with zero extra shells.'
              : '밸런스 · 숏폼 바이럴 · 사운드 우선 모드를 무료로 실시간 전환'}
          </div>
        </div>
        <div className="title-value-card">
          <div className="title-value-num">
            {isEn ? '02 · True Blind 15s A/B' : '02 · 랜덤 블라인드 15초 A/B'}
          </div>
          <div className="title-value-desc">
            {isEn
              ? 'Pick any 2 tracks, match loudness, and vote with your ears before revealing.'
              : '원하는 2곡을 동일 음량으로 섞어 내 귀로 먼저 고르고 AI와 비교'}
          </div>
        </div>
        <div className="title-value-card">
          <div className="title-value-num">
            {isEn ? '03 · Smart Order & Studio Link' : '03 · 트랙순서 편집 & 직결'}
          </div>
          <div className="title-value-desc">
            {isEn
              ? 'Smooth BPM order with ▲/▼ editing, AI A&R briefing, and direct Studio/Release handoff.'
              : 'AI A&R 브리핑, ▲/▼ 순서 편집, 1위 곡 스튜디오·릴리즈 바로 연결'}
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
                        {isPlayingThis ? (isEn ? 'Pause' : '정지') : (isEn ? '▶ Play' : '▶ 듣기')}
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
            <>
              Balance: <strong style={{ color: Number(shellTokens) >= effectiveCost ? '#4ade80' : '#fbbf24' }}>{shellTokens}/{hubEconomy?.max_shells ?? 20}</strong> · 2–5 tracks: {epShellCost} Shells · 6–10 tracks: {fullShellCost} Shells
            </>
          ) : (
            <>
              보유 조개 <strong style={{ color: Number(shellTokens) >= effectiveCost ? '#4ade80' : '#fbbf24' }}>{shellTokens} / {hubEconomy?.max_shells ?? 20}개</strong> · 2~5곡 조개 {epShellCost}개 · 6~10곡 조개 {fullShellCost}개
            </>
          )
        ) : (
          <span style={{ color: '#a1a1aa' }}>
            {isEn
              ? `Sign in · 2–5 tracks: ${epShellCost} Shells · 6–10 tracks: ${fullShellCost} Shells`
              : `로그인 후 이용 가능 · 2~5곡 조개 ${epShellCost}개 · 6~10곡 조개 ${fullShellCost}개`}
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
            ? 'Try our 5-track sample album to test strategy switching (Balanced / Viral / Sound) and smart track ordering!'
            : '5곡 샘플로 발매 목적 3모드 전환(밸런스 · 바이럴 · 사운드)과 원석 데모 비교를 바로 체험해 보세요!'}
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
          {isEn ? 'Try 5-Track Sample Album' : '5곡 샘플로 바로 체험하기'}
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
          isEn
            ? `Use ${effectiveCost} Mission Shells`
            : `미션 조개 ${effectiveCost}개 사용`
        }
        message={
          isEn
            ? `Screen ${files.length} tracks using ${effectiveCost} Mission Shells.\nReady to start?`
            : `미션 조개 ${effectiveCost}개로 후보 ${files.length}곡을 공정 비교합니다.\n지금 바로 시작할까요?`
        }
        confirmLabel={
          isEn
            ? `Spend ${effectiveCost} Shells & Start`
            : `미션 조개 ${effectiveCost}개 쓰고 시작`
        }
        cancelLabel={isEn ? 'Cancel' : '취소'}
      />
    </div>
  );
}
