import { describe, expect, it } from 'vitest';
import {
  buildPlatformLoudnessCards,
  evaluateLufsMeterStatus,
  getGenreTargetLufs,
} from './audioDnaUtils.js';

describe('audioDnaUtils', () => {
  it('resolves genre LUFS targets with pop fallback', () => {
    expect(getGenreTargetLufs('k-pop')).toBe(-7.8);
    expect(getGenreTargetLufs('ACOUSTIC')).toBe(-12.0);
    expect(getGenreTargetLufs('unknown-genre')).toBe(-8.5);
  });

  it('evaluates LUFS meter status consistently with Sound Doctor targets', () => {
    expect(evaluateLufsMeterStatus(-13.6, -7.8)).toEqual({
      color: '#fbbf24',
      label: '상업 기준 대비 낮음',
    });
    expect(evaluateLufsMeterStatus(-8.5, -8.5)).toEqual({
      color: '#1ed760',
      label: '상업 표준 음압 적정',
    });
    expect(evaluateLufsMeterStatus(-5.5, -7.0)).toEqual({
      color: '#fbbf24',
      label: '고음압 · 다이내믹 주의',
    });
  });

  it('computes platform loudness cards accurately for quiet, commercial, and very quiet tracks', () => {
    const kpopQuiet = buildPlatformLoudnessCards(-13.6, -1.41, 'k-pop');
    expect(kpopQuiet).toHaveLength(4);
    expect(kpopQuiet[0]).toMatchObject({
      id: 'spotify',
      value: '0 dB 원음 재생',
      tone: 'good',
    });
    expect(kpopQuiet[1]).toMatchObject({
      id: 'apple',
      value: '-2.4 dB 감쇄',
      tone: 'neutral',
    });
    expect(kpopQuiet[2]).toMatchObject({
      id: 'youtube',
      value: '0 dB 원음 유지',
      tone: 'good',
    });
    expect(kpopQuiet[3]).toMatchObject({
      id: 'domestic',
      value: '-5.8 dB 작음',
      tone: 'warn',
      sub: '정규화 없음 · 기준 -7.8',
    });

    const popCommercial = buildPlatformLoudnessCards(-8.5, -1.0, 'pop');
    expect(popCommercial[0]).toMatchObject({
      value: '-5.5 dB 감쇄',
      tone: 'neutral',
    });
    expect(popCommercial[1]).toMatchObject({
      value: '-7.5 dB 감쇄',
      tone: 'neutral',
    });
    expect(popCommercial[2]).toMatchObject({
      value: '-5.5 dB 감쇄',
      tone: 'neutral',
    });
    expect(popCommercial[3]).toMatchObject({
      value: '차트 표준 부합',
      tone: 'good',
    });

    const veryQuiet = buildPlatformLoudnessCards(-17.0, -2.5, 'pop');
    expect(veryQuiet[0]).toMatchObject({
      value: '0 dB 원음 재생',
      tone: 'warn',
      sub: '-14 대비 3.0dB 작음',
    });
    expect(veryQuiet[1]).toMatchObject({
      value: '+1.0 dB 보정',
      tone: 'neutral',
    });
    // YouTube must never boost quiet tracks
    expect(veryQuiet[2]).toMatchObject({
      value: '0 dB 원음 유지',
      tone: 'warn',
      sub: '-14 대비 3.0dB 작음',
    });
    expect(veryQuiet[3]).toMatchObject({
      value: '-8.5 dB 작음',
      tone: 'warn',
    });
  });
});
