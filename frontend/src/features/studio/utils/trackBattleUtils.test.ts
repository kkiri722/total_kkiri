import { describe, expect, it } from 'vitest';
import {
  buildSmartTracklist,
  buildVersionDeltaRows,
  computeLoudnessMatchGain,
  computeTitlePickerCost,
  createBlindPairOrder,
  evaluateTrackForTitle,
  moveTrackInOrder,
  type EvaluatedTrackLike,
} from './trackBattleUtils';

describe('trackBattleUtils', () => {
  it('computes 2-tier track pricing accurately (2-5 = 3 shells, 6-10 = 5 shells)', () => {
    expect(
      computeTitlePickerCost(2, { useUnifiedEconomy: true, isHubAdmin: false }).cost,
    ).toBe(3);
    expect(
      computeTitlePickerCost(5, { useUnifiedEconomy: true, isHubAdmin: false }).cost,
    ).toBe(3);
    expect(
      computeTitlePickerCost(6, { useUnifiedEconomy: true, isHubAdmin: false }).cost,
    ).toBe(5);
    expect(
      computeTitlePickerCost(10, { useUnifiedEconomy: true, isHubAdmin: false }).cost,
    ).toBe(5);
    expect(
      computeTitlePickerCost(10, { useUnifiedEconomy: true, isHubAdmin: true }).cost,
    ).toBe(0);
  });

  it('clamps loudness-matched linear gain safely', () => {
    expect(computeLoudnessMatchGain(-12, -12)).toBeCloseTo(1, 3);
    expect(computeLoudnessMatchGain(-6, -12)).toBeCloseTo(0.5012, 3);
    expect(computeLoudnessMatchGain(10, -12)).toBeCloseTo(Math.pow(10, -12 / 20), 3);
    expect(computeLoudnessMatchGain(-30, -12)).toBeCloseTo(Math.pow(10, 6 / 20), 3);
  });

  it('builds clean winner vs runner-up delta rows with updated Title Fit terminology', () => {
    const a: EvaluatedTrackLike = {
      fileName: 'track1.wav',
      cleanName: 'Track 1',
      genre: 'R&B',
      titleScore: 85.4,
      chartTrendFit: 83.2,
      appealScore: 82.0,
      hookPowerScore: 84.0,
      driveScore: 78.0,
      mixReadyScore: 91.0,
      loudness: -10.2,
      groovePct: 77,
      energyPct: 72,
      viralScore: 86,
      soundDoctorReadyScore: 100,
      tempo: 98,
      keyName: 'C Minor',
    };
    const b: EvaluatedTrackLike = {
      ...a,
      fileName: 'track2.wav',
      cleanName: 'Track 2',
      titleScore: 79.1,
      chartTrendFit: 75.0,
      mixReadyScore: 74.0,
      loudness: -14.5,
      soundDoctorReadyScore: 67,
    };

    const rows = buildVersionDeltaRows(a, b, false);
    expect(rows.length).toBe(6);
    expect(rows[0].label).toBe('타이틀 적합도');
    expect(rows[0].deltaLabel).toBe('+6.3점');
    expect(rows[1].label).toBe('사운드 완성도');
    expect(rows[1].winnerAhead).toBe(true);
    expect(rows[2].label).toBe('최신 차트 정렬');
    expect(rows[4].winnerAhead).toBe(true);
  });

  it('re-ranks candidates cleanly across balanced, viral, and sound strategies', () => {
    const balancedTrack = {
      file_name: '01_Balanced.wav',
      detected_genre: 'k-pop',
      dual_scores: {
        title_genre_score: 89.2,
        title_global_score: 86.4,
        genre_score: 72.5,
        demo_fair_lift: false,
        trend_bonus: 2.0,
        latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.65 },
      },
      dual_brain: { right_brain_dl: { score: 73 } },
      extracted_features: { tempo: 124, danceability: 0.80, energy: 0.82, loudness: -8.8 },
      timeline: [{ energy: 48 }, { energy: 64 }, { energy: 86 }, { energy: 70 }],
      viral_hook: { start_sec: 48, viral_score: 85, hook_lift_pct: 22 },
      feedback: [{ status: 'warning', category: 'OK' }, { status: 'good', category: 'OK' }, { status: 'good', category: 'OK' }],
    };
    const viralTrack = {
      file_name: '02_Viral_Hook.wav',
      detected_genre: 'hip-hop',
      dual_scores: {
        title_genre_score: 80.5,
        title_global_score: 78.5,
        genre_score: 70.0,
        demo_fair_lift: true,
        trend_bonus: 1.6,
        latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.62 },
      },
      dual_brain: { right_brain_dl: { score: 71 } },
      extracted_features: { tempo: 108, danceability: 0.91, energy: 0.85, loudness: -12.1 },
      timeline: [{ energy: 55 }, { energy: 58 }, { energy: 94 }, { energy: 65 }],
      viral_hook: { start_sec: 18, viral_score: 97, hook_lift_pct: 36 },
      feedback: [{ status: 'warning', category: '음압 보강 권장' }, { status: 'good', category: 'OK' }, { status: 'good', category: 'OK' }],
    };
    const polishedTrack = {
      file_name: '03_Mastered_Clean.wav',
      detected_genre: 'r-n-b',
      dual_scores: {
        title_genre_score: 81.5,
        title_global_score: 79.5,
        genre_score: 90.0,
        demo_fair_lift: false,
        trend_bonus: 1.4,
        latest_chart_reference: { updated_at: '2026-12-28', clap_similarity: 0.60 },
      },
      dual_brain: { right_brain_dl: { score: 91.5 } },
      extracted_features: { tempo: 94, danceability: 0.72, energy: 0.70, loudness: -9.8 },
      timeline: [{ energy: 44 }, { energy: 60 }, { energy: 78 }, { energy: 55 }],
      viral_hook: { start_sec: 62, viral_score: 79, hook_lift_pct: 21 },
      feedback: [{ status: 'good', category: 'OK' }, { status: 'good', category: 'OK' }, { status: 'good', category: 'OK' }],
    };

    const rankFor = (mode: 'balanced' | 'viral' | 'sound') =>
      [balancedTrack, viralTrack, polishedTrack]
        .map((t) => evaluateTrackForTitle(t, mode))
        .sort((a, b) => b.titleScore - a.titleScore)[0];

    expect(rankFor('balanced').fileName).toBe('01_Balanced.wav');
    const viralWinner = rankFor('viral');
    expect(viralWinner.fileName).toBe('02_Viral_Hook.wav');
    expect(viralWinner.isRoughDemo).toBe(true);
    expect(rankFor('sound').fileName).toBe('03_Mastered_Clean.wav');
  });

  it('randomizes blind pair order without hardcoding runner-up vs winner', () => {
    expect(createBlindPairOrder('A', 'B', () => 0.1)).toEqual(['A', 'B']);
    expect(createBlindPairOrder('A', 'B', () => 0.9)).toEqual(['B', 'A']);
  });

  it('builds smooth smart tracklist and safely reorders tracks up/down', () => {
    const mk = (name: string, score: number, tempo: number, energyPct: number, acousticPct = 15): EvaluatedTrackLike => ({
      fileName: name,
      cleanName: name,
      genre: 'POP',
      titleScore: score,
      appealScore: score,
      hookPowerScore: score,
      driveScore: score,
      mixReadyScore: score,
      loudness: -9.5,
      groovePct: 70,
      energyPct,
      acousticPct,
      viralScore: 80,
      soundDoctorReadyScore: 90,
      tempo,
      keyName: 'C Major',
    });

    const list = [
      mk('T1_Main', 90, 126, 86, 10),
      mk('T2_Sub', 84, 118, 76, 15),
      mk('T3_Fast', 78, 124, 80, 10),
      mk('T4_Calm', 72, 86, 46, 70),
    ];
    const smart = buildSmartTracklist(list);
    expect(smart.map((t) => t.fileName)).toEqual(['T2_Sub', 'T1_Main', 'T3_Fast', 'T4_Calm']);

    expect(moveTrackInOrder(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveTrackInOrder(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
    expect(moveTrackInOrder(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveTrackInOrder(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
  });
});
