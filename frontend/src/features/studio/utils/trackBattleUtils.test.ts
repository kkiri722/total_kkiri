import { describe, expect, it } from 'vitest';
import {
  buildVersionDeltaRows,
  computeLoudnessMatchGain,
  computeTitlePickerCost,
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

  it('builds clean winner vs runner-up delta rows without ratio jargon', () => {
    const a: EvaluatedTrackLike = {
      fileName: 'track1.wav',
      cleanName: 'Track 1',
      genre: 'R&B',
      titleScore: 85.4,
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
      mixReadyScore: 74.0,
      loudness: -14.5,
      soundDoctorReadyScore: 67,
    };

    const rows = buildVersionDeltaRows(a, b, false);
    expect(rows.length).toBe(6);
    expect(rows[0].deltaLabel).toBe('+6.3점');
    expect(rows[1].label).toBe('사운드 완성도');
    expect(rows[1].winnerAhead).toBe(true);
    expect(rows[2].winnerAhead).toBe(true);
  });
});
