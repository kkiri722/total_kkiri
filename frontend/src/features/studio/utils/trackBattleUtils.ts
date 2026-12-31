/**
 * Pure utilities for Title Picker (`타이틀 선정`):
 * - 2-tier shell pricing (`2~5곡`: 3 shells, `6~10곡`: 5 shells)
 * - 3-mode strategy evaluation (`balanced` | `viral` | `sound`) with fair demo scoring
 * - True random blind A/B order & loudness-matched linear gain
 * - Smart BPM/energy tracklist sequencing & manual reorder helper
 * - Client-side deterministic A&R briefing fallback
 * - Winner vs runner-up delta comparison rows
 * - 1080×1920 9:16 Instagram Story result card Canvas renderer
 */

export type TitleStrategyMode = 'balanced' | 'viral' | 'sound';

export interface TitleStrategyOption {
  id: TitleStrategyMode;
  labelKo: string;
  labelEn: string;
  subKo: string;
  subEn: string;
}

export const TITLE_STRATEGY_OPTIONS: TitleStrategyOption[] = [
  {
    id: 'balanced',
    labelKo: '밸런스 추천',
    labelEn: 'Balanced A&R',
    subKo: '곡 구조 · 15초 훅 · 장르 트렌드 균형',
    subEn: 'Structure · hook · genre trend',
  },
  {
    id: 'viral',
    labelKo: '숏폼 · 바이럴',
    labelEn: 'Short-Form Viral',
    subKo: '초반 훅 진입 · 낙차 · 그루브',
    subEn: 'Fast hook · chorus lift · groove',
  },
  {
    id: 'sound',
    labelKo: '사운드 · 완성도',
    labelEn: 'Sound Polish',
    subKo: 'RELEASE SCORE · 음향 완성도',
    subEn: 'RELEASE SCORE · mix quality',
  },
];

export interface TitlePickerPricingResult {
  cost: number;
  tierLabelKo: string;
  tierLabelEn: string;
}

export interface EvaluatedTrackLike {
  fileName: string;
  cleanName: string;
  genre: string;
  titleScore: number;
  songPotential?: number;
  chartTrendFit?: number;
  releaseScore?: number;
  chartUpdatedAt?: string;
  isRoughDemo?: boolean;
  topFixCategory?: string;
  appealScore: number;
  hookPowerScore: number;
  driveScore: number;
  mixReadyScore: number;
  loudness: number;
  groovePct: number;
  energyPct: number;
  acousticPct?: number;
  valencePct?: number;
  viralScore: number;
  soundDoctorReadyScore: number;
  tempo: number;
  keyName: string;
}

export interface VersionDeltaRow {
  label: string;
  winnerVal: string;
  runnerUpVal: string;
  deltaLabel: string;
  winnerAhead: boolean;
  tie: boolean;
}

export interface TitleBriefingData {
  source: 'llm' | 'rule';
  strategy: TitleStrategyMode;
  headline: string;
  why_winner: string;
  runner_up_role: string;
  pre_release_fix: string;
}

const KEY_NAMES = [
  'C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B',
];

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

function formatKeyFallback(key = 0, mode = 1): string {
  const idx = ((Math.round(Number(key) || 0) % 12) + 12) % 12;
  return `${KEY_NAMES[idx]} ${Number(mode) === 0 ? 'Minor' : 'Major'}`;
}

export function formatChartMonthBadge(rawDate: unknown, isEn = false): string {
  const s = String(rawDate || '').trim();
  const m = s.match(/(\d{4})[-./](\d{1,2})/);
  if (m) {
    const mm = m[2].padStart(2, '0');
    return isEn ? `${m[1]}.${mm} Trend` : `${m[1]}.${mm} 트렌드 기준`;
  }
  return isEn ? 'Trend Ref' : '트렌드 기준';
}

export function computeTitlePickerCost(
  trackCount: number,
  opts: {
    useUnifiedEconomy: boolean;
    isHubAdmin: boolean;
    epCost?: number;
    fullCost?: number;
  },
): TitlePickerPricingResult {
  const epCost = opts.epCost ?? 3;
  const fullCost = opts.fullCost ?? 5;
  const count = Math.max(2, Math.round(Number(trackCount) || 2));

  if (opts.isHubAdmin) {
    return count <= 5
      ? {
          cost: 0,
          tierLabelKo: `2~5곡 · 조개 ${epCost}개`,
          tierLabelEn: `2–5 Tracks · ${epCost} Shells`,
        }
      : {
          cost: 0,
          tierLabelKo: `6~10곡 · 조개 ${fullCost}개`,
          tierLabelEn: `6–10 Tracks · ${fullCost} Shells`,
        };
  }
  if (!opts.useUnifiedEconomy) {
    return {
      cost: fullCost,
      tierLabelKo: `조개 ${fullCost}개`,
      tierLabelEn: `${fullCost} Shells`,
    };
  }
  if (count <= 5) {
    return {
      cost: epCost,
      tierLabelKo: `2~5곡 · 조개 ${epCost}개`,
      tierLabelEn: `2–5 Tracks · ${epCost} Shells`,
    };
  }
  return {
    cost: fullCost,
    tierLabelKo: `6~10곡 · 조개 ${fullCost}개`,
    tierLabelEn: `6–10 Tracks · ${fullCost} Shells`,
  };
}

/**
 * Evaluate a single `/api/predict` track payload across 4 orthogonal axes and
 * rank according to the chosen release strategy (`balanced` | `viral` | `sound`).
 */
export function evaluateTrackForTitle(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  track: any,
  strategy: TitleStrategyMode = 'balanced',
): EvaluatedTrackLike & {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  raw: any;
  genreScore: number;
  globalScore: number;
  dlScore: number;
  viralLabel: string;
  viralStartSec: number;
  verseE: number;
  chorusE: number;
  chorusJump: number;
  chorusJumpScore: number;
  goodCount: number;
  totalFb: number;
  acousticPct: number;
  valencePct: number;
  songPotential: number;
  chartTrendFit: number;
  releaseScore: number;
  chartUpdatedAt: string;
  isRoughDemo: boolean;
  topFixCategory: string;
} {
  const dual = track?.dual_scores || {};
  const brain = track?.dual_brain || {};
  const feats = track?.extracted_features || {};
  const ref = dual.latest_chart_reference || track?.studio_metering?.latest_chart_reference || null;

  const releaseScore = Number(
    dual.genre_score ?? brain.final_hit_score ?? brain.right_brain_dl?.score ?? 70,
  );
  const genreScore = Number(
    dual.title_genre_score ?? dual.genre_score ?? brain.final_hit_score ?? 70,
  );
  const globalScore = Number(
    dual.title_global_score ?? dual.global_score ?? genreScore,
  );
  const dlScore = Number(brain.right_brain_dl?.score ?? 72);
  const viralScore = Number(track?.viral_hook?.viral_score ?? 75);

  const groovePct = Math.round(clamp(Number(feats.danceability ?? 0.65), 0, 1) * 100);
  const energyPct = Math.round(clamp(Number(feats.energy ?? 0.7), 0, 1) * 100);
  const valencePct = Math.round(clamp(Number(feats.valence ?? 0.55), 0, 1) * 100);
  const acousticPct = Math.round(clamp(Number(feats.acousticness ?? 0.2), 0, 1) * 100);
  const loudness = Number(feats.loudness ?? -8.5);
  const tempo = Math.round(Number(feats.tempo ?? 118));
  const keyName = feats.key_name || formatKeyFallback(feats.key ?? 0, feats.mode ?? 1);

  const tl = Array.isArray(track?.timeline) ? track.timeline : [];
  const verseE = Number(tl[1]?.energy ?? 60);
  const chorusE = Number(tl[2]?.energy ?? 78);
  const chorusJump = Math.max(
    0,
    Math.round(Number(track?.viral_hook?.hook_lift_pct ?? chorusE - verseE)),
  );
  const chorusJumpScore = clamp(54 + chorusJump * 1.65, 50, 98);

  const feedbacks = Array.isArray(track?.feedback) ? track.feedback : [];
  const goodCount = feedbacks.filter((f: { status?: string }) => f?.status === 'good').length;
  const totalFb = Math.max(1, feedbacks.length);
  const soundDoctorReadyScore = Math.round((goodCount / totalFb) * 100);
  const firstFix = feedbacks.find((f: { status?: string; category?: string }) => f?.status !== 'good');
  const topFixCategory = String(firstFix?.category || '').trim();

  const viralStartSec = Number(track?.viral_hook?.start_sec ?? 45);
  const hookTimingScore = viralStartSec <= 50 ? 94 : viralStartSec <= 75 ? 86 : 76;

  // 4 orthogonal axes without triple-counting danceability/energy
  const songPotential = Number(clamp(genreScore * 0.72 + globalScore * 0.28, 5, 96).toFixed(1));
  const hookPowerScore = Number(
    clamp(viralScore * 0.55 + chorusJumpScore * 0.30 + hookTimingScore * 0.15, 5, 98).toFixed(1),
  );

  const trendBonus = Number(dual.trend_bonus ?? 0);
  const rawClapSim = ref?.clap_similarity;
  const chartTrendFit = Number(
    clamp(
      typeof rawClapSim === 'number' && Number.isFinite(rawClapSim)
        ? 56 + (rawClapSim - 0.35) * 95 + trendBonus * 1.2
        : 72 + trendBonus * 5.5 + (groovePct - 65) * 0.12,
      55,
      96,
    ).toFixed(1),
  );

  const mixReadyScore = Number(
    clamp(releaseScore * 0.65 + dlScore * 0.20 + soundDoctorReadyScore * 0.15, 5, 98).toFixed(1),
  );
  const driveScore = Number(clamp(chorusJumpScore * 0.65 + groovePct * 0.35, 5, 98).toFixed(1));

  let titleScore: number;
  if (strategy === 'viral') {
    titleScore =
      hookPowerScore * 0.44 +
      chartTrendFit * 0.22 +
      songPotential * 0.22 +
      mixReadyScore * 0.12;
  } else if (strategy === 'sound') {
    titleScore =
      mixReadyScore * 0.48 +
      songPotential * 0.22 +
      chartTrendFit * 0.18 +
      hookPowerScore * 0.12;
  } else {
    titleScore =
      songPotential * 0.36 +
      hookPowerScore * 0.24 +
      chartTrendFit * 0.22 +
      mixReadyScore * 0.18;
  }

  const isRoughDemo = Boolean(
    dual.demo_fair_lift ||
      (songPotential >= 74 &&
        (releaseScore < 72 || loudness < -11.5 || soundDoctorReadyScore < 60)),
  );

  const chartUpdatedAt = String(ref?.updated_at || dual.chart_updated_at || '').trim();

  return {
    raw: track,
    fileName: track?.file_name || 'Untitled Track',
    cleanName: String(track?.file_name || 'Untitled Track')
      .replace(/\.[^/.]+$/, '')
      .replace(/_/g, ' ')
      .replace(/\s+/g, ' ')
      .trim(),
    genre: String(track?.detected_genre || track?.genre || 'pop').toUpperCase(),
    genreScore,
    globalScore,
    dlScore,
    viralScore,
    viralLabel: track?.viral_hook?.label || '0:45 ~ 1:00',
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
    songPotential,
    chartTrendFit,
    releaseScore: Number(releaseScore.toFixed(1)),
    chartUpdatedAt,
    isRoughDemo,
    topFixCategory,
    appealScore: songPotential,
    hookPowerScore,
    driveScore,
    mixReadyScore,
    titleScore: Number(clamp(titleScore, 5, 96).toFixed(1)),
  };
}

/**
 * Compute linear Web Audio gain factor to match perceived loudness during blind A/B playback.
 */
export function computeLoudnessMatchGain(measuredLufs: number, targetLufs = -12): number {
  const lufs = Number.isFinite(measuredLufs) ? measuredLufs : targetLufs;
  const deltaDb = clamp(targetLufs - lufs, -12, 6);
  return Number(Math.pow(10, deltaDb / 20).toFixed(4));
}

/**
 * Genuine randomized left/right assignment for Blind A/B testing (never hardcoded).
 */
export function createBlindPairOrder(
  trackAName: string,
  trackBName: string,
  rng: () => number = Math.random,
): [string, string] {
  return rng() >= 0.5 ? [trackBName, trackAName] : [trackAName, trackBName];
}

/**
 * Smart album sequencing balancing opener hook, climax placement, smooth BPM transitions, and closing mood.
 */
export function buildSmartTracklist<T extends EvaluatedTrackLike>(rankedTracks: T[]): T[] {
  if (rankedTracks.length <= 2) return [...rankedTracks];

  const mainTitle = rankedTracks[0];
  const second = rankedTracks[1];

  const openerFirst = second.energyPct < 54 && second.tempo < 94 && mainTitle.energyPct >= 68;
  const opener = openerFirst ? mainTitle : second;
  const secondSlot = openerFirst ? second : mainTitle;

  const rest = rankedTracks.slice(2);
  if (rest.length === 0) return [opener, secondSlot];

  // Pick closing finale with highest acoustic/calm weight
  let finaleIdx = 0;
  let bestFinaleScore = -Infinity;
  rest.forEach((tr, idx) => {
    const score = (tr.acousticPct ?? 20) * 0.6 + (100 - tr.energyPct) * 0.4;
    if (score > bestFinaleScore) {
      bestFinaleScore = score;
      finaleIdx = idx;
    }
  });
  const finale = rest[finaleIdx];
  const middlePool = rest.filter((_, idx) => idx !== finaleIdx);

  // Order middle tracks greedily minimizing BPM jump from previous track
  const middleOrdered: T[] = [];
  let prev = secondSlot;
  while (middlePool.length > 0) {
    let pickIdx = 0;
    let bestCost = Infinity;
    middlePool.forEach((cand, idx) => {
      const bpmGap = Math.abs((cand.tempo || 110) - (prev.tempo || 110));
      const energyGap = Math.abs(cand.energyPct - prev.energyPct) * 0.4;
      const cost = bpmGap + energyGap;
      if (cost < bestCost) {
        bestCost = cost;
        pickIdx = idx;
      }
    });
    const [picked] = middlePool.splice(pickIdx, 1);
    middleOrdered.push(picked);
    prev = picked;
  }

  return [opener, secondSlot, ...middleOrdered, finale];
}

export function moveTrackInOrder(
  orderNames: string[],
  index: number,
  direction: -1 | 1,
): string[] {
  const target = index + direction;
  if (index < 0 || index >= orderNames.length || target < 0 || target >= orderNames.length) {
    return [...orderNames];
  }
  const next = [...orderNames];
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

export function buildClientFallbackBriefing(
  rankedList: EvaluatedTrackLike[],
  strategy: TitleStrategyMode,
  isEn = false,
): TitleBriefingData | null {
  if (rankedList.length < 2) return null;
  const w = rankedList[0];
  const r = rankedList[1];
  const gap = Number((w.titleScore - r.titleScore).toFixed(1));
  const releaseW = w.releaseScore ?? w.mixReadyScore;
  const trendW = w.chartTrendFit ?? w.appealScore;

  if (isEn) {
    const modeLabel =
      strategy === 'viral'
        ? 'Short-Form Viral'
        : strategy === 'sound'
          ? 'Sound Polish'
          : 'Balanced A&R';
    const why =
      strategy === 'viral'
        ? `「${w.cleanName}」 brings the strongest 15s hook lift (${w.hookPowerScore.toFixed(1)}) and trend fit (${trendW.toFixed(1)}) for Reels and Shorts.`
        : strategy === 'sound'
          ? `「${w.cleanName}」 leads in release-ready sound quality (RELEASE SCORE ${releaseW.toFixed(1)}) at ${w.loudness.toFixed(1)} LUFS.`
          : `「${w.cleanName}」 holds the strongest balance across hook (${w.hookPowerScore.toFixed(1)}), latest chart fit (${trendW.toFixed(1)}), and song structure.`;
    const preFix = w.isRoughDemo
      ? `「${w.cleanName}」 is a high-potential rough demo${w.topFixCategory ? ` (${w.topFixCategory})` : ''}. Polish the mix first, then finish in AI Mastering.`
      : w.topFixCategory
        ? `Quick pre-release check: ${w.topFixCategory}, then verify in AI Mastering.`
        : `「${w.cleanName}」 is nearly release-ready — run a quick AI Mastering A/B check before cover & release.`;
    return {
      source: 'rule',
      strategy,
      headline: `[${modeLabel}] Lead with 「${w.cleanName}」 (+${gap.toFixed(1)} vs #2)`,
      why_winner: why,
      runner_up_role: `Position 「${r.cleanName}」 (${r.titleScore.toFixed(1)}) as a pre-release or double title (${r.tempo} BPM · ${r.genre}) for mood contrast.`,
      pre_release_fix: preFix,
    };
  }

  const modeLabelKo =
    strategy === 'viral'
      ? '숏폼·바이럴'
      : strategy === 'sound'
        ? '사운드·완성도'
        : '밸런스 추천';
  const whyKo =
    strategy === 'viral'
      ? `「${w.cleanName}」이 15초 훅 임팩트(${w.hookPowerScore.toFixed(1)}점)와 최신 차트 정렬(${trendW.toFixed(1)}점)에서 가장 앞서 초반 몰입력이 뛰어나요.`
      : strategy === 'sound'
        ? `「${w.cleanName}」이 RELEASE SCORE ${releaseW.toFixed(1)}점으로 당장 발매 가능한 사운드 완성도가 가장 높아요 (${w.loudness.toFixed(1)} LUFS).`
        : `「${w.cleanName}」이 훅 임팩트(${w.hookPowerScore.toFixed(1)}점)·최신 차트 정렬(${trendW.toFixed(1)}점)·곡 구조 균형이 가장 탄탄해요.`;
  const preFixKo = w.isRoughDemo
    ? `「${w.cleanName}」은 곡 잠재력이 큰 원석 데모예요${w.topFixCategory ? ` (${w.topFixCategory})` : ''}. 스튜디오에서 보정·믹스를 먼저 잡고 AI 마스터링으로 마무리해 보세요.`
    : w.topFixCategory
      ? `발매 전 1순위 체크는 '${w.topFixCategory}'예요. 다듬은 뒤 AI 마스터링 30초 A/B만 확인하면 깔끔하게 끝나요.`
      : `「${w.cleanName}」은 이미 사운드 균형이 좋아요! AI 마스터링 30초 A/B만 가볍게 확인하고 커버·릴리즈로 넘어가세요.`;

  return {
    source: 'rule',
    strategy,
    headline: `[${modeLabelKo}] 「${w.cleanName}」로 밀어보세요 (2위 대비 +${gap.toFixed(1)}점)`,
    why_winner: whyKo,
    runner_up_role: `2위 「${r.cleanName}」(${r.titleScore.toFixed(1)}점 · ${r.tempo} BPM ${r.genre})은 선공개나 더블 타이틀로 두면 템포·무드 대비가 잘 살아요.`,
    pre_release_fix: preFixKo,
  };
}

export function buildVersionDeltaRows(
  winner: EvaluatedTrackLike,
  runnerUp: EvaluatedTrackLike,
  isEn = false,
): VersionDeltaRow[] {
  const makeRow = (
    label: string,
    w: number,
    r: number,
    unit: string,
    digits = 1,
    preferCloserTo?: number,
  ): VersionDeltaRow => {
    const diff = Number((w - r).toFixed(digits));
    const tie = Math.abs(diff) < 0.05;
    const winnerAhead =
      preferCloserTo !== undefined
        ? Math.abs(w - preferCloserTo) <= Math.abs(r - preferCloserTo)
        : diff >= 0;
    const fmt = (n: number) => `${n.toFixed(digits)}${unit}`;
    const deltaLabel = tie ? '0.0' : `${diff > 0 ? '+' : ''}${diff.toFixed(digits)}${unit}`;
    return {
      label,
      winnerVal: fmt(w),
      runnerUpVal: fmt(r),
      deltaLabel,
      winnerAhead,
      tie,
    };
  };

  return [
    makeRow(isEn ? 'Title Fit Score' : '타이틀 적합도', winner.titleScore, runnerUp.titleScore, isEn ? '' : '점', 1),
    makeRow(isEn ? 'Sound Polish' : '사운드 완성도', winner.mixReadyScore, runnerUp.mixReadyScore, isEn ? '' : '점', 1),
    makeRow(
      isEn ? 'Genre Trend Fit' : '장르 트렌드',
      winner.chartTrendFit ?? winner.appealScore,
      runnerUp.chartTrendFit ?? runnerUp.appealScore,
      isEn ? '' : '점',
      1,
    ),
    makeRow(isEn ? '15s Hook Impact' : '15초 훅 임팩트', winner.hookPowerScore, runnerUp.hookPowerScore, isEn ? '' : '점', 1),
    makeRow(isEn ? 'Loudness (LUFS)' : '평균 음압 (LUFS)', winner.loudness, runnerUp.loudness, ' dB', 1, -10),
    makeRow(
      isEn ? 'Doctor Pass Rate' : '사운드 닥터 합격률',
      winner.soundDoctorReadyScore,
      runnerUp.soundDoctorReadyScore,
      '%',
      0,
    ),
  ];
}

export interface BattleCardPayload {
  isEn: boolean;
  rankedList: EvaluatedTrackLike[];
  leadOverRunnerUp: number;
  strategy?: TitleStrategyMode;
}

/**
 * Render a crisp 1080×1920 Instagram Story result card directly on a Canvas.
 */
export function renderBattleMatchupCardToCanvas(
  canvas: HTMLCanvasElement,
  payload: BattleCardPayload,
): void {
  const { isEn, rankedList, leadOverRunnerUp, strategy = 'balanced' } = payload;
  const winner = rankedList[0];
  if (!winner) return;

  const w = 1080;
  const h = 1920;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, '#0a1410');
  bg.addColorStop(0.45, '#0b0b10');
  bg.addColorStop(1, '#100c1c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const glowTop = ctx.createRadialGradient(220, 260, 40, 220, 260, 460);
  glowTop.addColorStop(0, 'rgba(30,215,96,0.22)');
  glowTop.addColorStop(1, 'rgba(30,215,96,0)');
  ctx.fillStyle = glowTop;
  ctx.fillRect(0, 0, w, h);

  const glowBot = ctx.createRadialGradient(860, 1520, 40, 860, 1520, 480);
  glowBot.addColorStop(0, 'rgba(139,92,246,0.22)');
  glowBot.addColorStop(1, 'rgba(139,92,246,0)');
  ctx.fillStyle = glowBot;
  ctx.fillRect(0, 0, w, h);

  const padX = 88;
  ctx.textAlign = 'left';

  const stratOpt = TITLE_STRATEGY_OPTIONS.find((s) => s.id === strategy) || TITLE_STRATEGY_OPTIONS[0];
  const modeLabel = isEn
    ? `KKIRI · ${stratOpt.labelEn.toUpperCase()}`
    : `KKIRI · 타이틀 선정 (${stratOpt.labelKo})`;
  ctx.fillStyle = 'rgba(30,215,96,0.16)';
  ctx.strokeStyle = 'rgba(30,215,96,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(padX, 130, 560, 62, 31);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#4ade80';
  ctx.font = '800 25px "Pretendard", sans-serif';
  ctx.fillText(modeLabel, padX + 28, 170);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 72px "Pretendard", sans-serif';
  ctx.fillText(isEn ? '#1 Focus Track' : '추천 1위 타이틀', padX, 296);

  const heroY = 360;
  const heroH = 380;
  ctx.fillStyle = 'rgba(20, 32, 26, 0.88)';
  ctx.strokeStyle = 'rgba(30, 215, 96, 0.6)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(padX, heroY, w - padX * 2, heroH, 32);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#4ade80';
  ctx.font = '800 28px "Pretendard", sans-serif';
  ctx.fillText(isEn ? 'RANK #1 · TITLE FIT' : 'RANK #1 · 타이틀 적합도', padX + 44, heroY + 68);

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 56px "Pretendard", sans-serif';
  ctx.fillText(winner.cleanName, padX + 44, heroY + 150, w - padX * 2 - 88);

  ctx.fillStyle = '#a1a1aa';
  ctx.font = '600 28px "Pretendard", sans-serif';
  ctx.fillText(`${winner.genre} · ${winner.tempo} BPM · ${winner.keyName}`, padX + 44, heroY + 204);

  ctx.fillStyle = '#1ed760';
  ctx.font = '900 108px "Pretendard", sans-serif';
  ctx.fillText(isEn ? `${winner.titleScore}` : `${winner.titleScore}점`, padX + 44, heroY + 332);

  if (rankedList.length >= 2) {
    ctx.fillStyle = '#d4d4d8';
    ctx.font = '700 32px "Pretendard", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(
      isEn ? `+${leadOverRunnerUp} vs. #2` : `2위 대비 +${leadOverRunnerUp}점`,
      w - padX - 44,
      heroY + 316,
    );
    ctx.textAlign = 'left';
  }

  const listTop = 830;
  ctx.fillStyle = '#a1a1aa';
  ctx.font = '700 28px "Pretendard", sans-serif';
  ctx.fillText(isEn ? 'TOP CANDIDATES' : '후보곡 순위', padX, listTop);

  const visible = rankedList.slice(0, 5);
  const maxScore = Math.max(100, ...visible.map((t) => t.titleScore));
  visible.forEach((tr, idx) => {
    const rowY = listTop + 50 + idx * 165;
    const isTop = idx === 0;

    ctx.fillStyle = isTop ? 'rgba(30,215,96,0.12)' : 'rgba(255,255,255,0.045)';
    ctx.strokeStyle = isTop ? 'rgba(30,215,96,0.45)' : 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(padX, rowY, w - padX * 2, 136, 22);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = isTop ? '#4ade80' : '#a1a1aa';
    ctx.font = '900 34px "Pretendard", sans-serif';
    ctx.fillText(`#${idx + 1}`, padX + 32, rowY + 62);

    ctx.fillStyle = '#ffffff';
    ctx.font = '800 36px "Pretendard", sans-serif';
    ctx.fillText(tr.cleanName, padX + 112, rowY + 62, w - padX * 2 - 290);

    ctx.textAlign = 'right';
    ctx.fillStyle = isTop ? '#1ed760' : '#e4e4e7';
    ctx.font = '900 38px "Pretendard", sans-serif';
    ctx.fillText(`${tr.titleScore}`, w - padX - 36, rowY + 62);
    ctx.textAlign = 'left';

    const barX = padX + 112;
    const barY = rowY + 90;
    const barW = w - padX * 2 - 148;
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.beginPath();
    ctx.roundRect(barX, barY, barW, 18, 9);
    ctx.fill();

    const fillW = Math.max(24, Math.round((tr.titleScore / maxScore) * barW));
    ctx.fillStyle = isTop ? '#1ed760' : '#8b5cf6';
    ctx.beginPath();
    ctx.roundRect(barX, barY, fillW, 18, 9);
    ctx.fill();
  });

  ctx.textAlign = 'center';
  ctx.fillStyle = '#71717a';
  ctx.font = '700 28px "Pretendard", sans-serif';
  ctx.fillText('kkiriplug.com · KKIRI AI Sound Studio', w / 2, h - 108);
}
