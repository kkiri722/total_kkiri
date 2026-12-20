/**
 * Pure utilities for Title Picker (`타이틀 선정`):
 * - 2-tier shell pricing (`2~5곡`: 3 shells, `6~10곡`: 5 shells)
 * - Loudness-matched linear gain for blind A/B playback
 * - Winner vs runner-up delta comparison rows
 * - 1080×1920 9:16 Instagram Story result card Canvas renderer
 */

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
  appealScore: number;
  hookPowerScore: number;
  driveScore: number;
  mixReadyScore: number;
  loudness: number;
  groovePct: number;
  energyPct: number;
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

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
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
    return {
      cost: 0,
      tierLabelKo: 'ADMIN 무제한',
      tierLabelEn: 'ADMIN Unlimited',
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
 * Compute linear Web Audio gain factor to match perceived loudness during blind A/B playback.
 */
export function computeLoudnessMatchGain(measuredLufs: number, targetLufs = -12): number {
  const lufs = Number.isFinite(measuredLufs) ? measuredLufs : targetLufs;
  const deltaDb = clamp(targetLufs - lufs, -12, 6);
  return Number(Math.pow(10, deltaDb / 20).toFixed(4));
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
    makeRow(isEn ? 'Overall Score' : '종합 점수', winner.titleScore, runnerUp.titleScore, isEn ? '' : '점', 1),
    makeRow(isEn ? 'Sound Polish' : '사운드 완성도', winner.mixReadyScore, runnerUp.mixReadyScore, isEn ? '' : '점', 1),
    makeRow(isEn ? 'Loudness (LUFS)' : '평균 음압 (LUFS)', winner.loudness, runnerUp.loudness, ' dB', 1, -10),
    makeRow(isEn ? 'Hook Impact' : '킬링파트 임팩트', winner.hookPowerScore, runnerUp.hookPowerScore, isEn ? '' : '점', 1),
    makeRow(isEn ? 'Groove & Energy' : '그루브 · 에너지', winner.driveScore, runnerUp.driveScore, isEn ? '' : '점', 1),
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
}

/**
 * Render a crisp 1080×1920 Instagram Story result card directly on a Canvas.
 */
export function renderBattleMatchupCardToCanvas(
  canvas: HTMLCanvasElement,
  payload: BattleCardPayload,
): void {
  const { isEn, rankedList, leadOverRunnerUp } = payload;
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

  const modeLabel = isEn ? 'KKIRI · TITLE PICKER' : 'KKIRI · 타이틀 선정 결과';
  ctx.fillStyle = 'rgba(30,215,96,0.16)';
  ctx.strokeStyle = 'rgba(30,215,96,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(padX, 130, 470, 62, 31);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#4ade80';
  ctx.font = '800 26px "Pretendard", sans-serif';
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
  ctx.fillText(isEn ? 'RANK #1 WINNER' : 'RANK #1 · TITLE', padX + 44, heroY + 68);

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
