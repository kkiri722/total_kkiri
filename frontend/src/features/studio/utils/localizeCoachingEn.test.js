import { describe, expect, it } from 'vitest';
import { localizeFeedbackItemEn } from './localizeCoachingEn';

describe('localizeFeedbackItemEn LUFS & M16 accuracy', () => {
  it('uses studio_metering integrated_lufs and genre target for M08 even when legacy loudness differs', () => {
    const result = {
      detected_genre: 'k-pop',
      extracted_features: {
        loudness: -14.8,
        tempo: 124,
        spectral_profile: { crest_factor_db: 12.2, mud_peak_hz: 230 },
      },
      studio_metering: {
        loudness_standard: { integrated_lufs: -11.6 },
        true_peak: { true_peak_dbtp: -1.2 },
      },
      similar_tracks: [{ title: 'Chart Hit', artist: 'Artist', raw_loudness: -6.5 }],
    };

    const localized = localizeFeedbackItemEn(
      { module_id: 'M08_UNDER_LOUDNESS', status: 'warning' },
      result,
      'logic',
    );

    expect(localized.category).toContain('-11.6 LUFS');
    expect(localized.category).toContain('-7.8 LUFS');
    expect(localized.delta_badge).toContain('-3.8 LU');
    expect(localized.delta_badge).not.toContain('-14.8');
  });

  it('distinguishes near-zero negative True Peak (-0.05dBTP) from positive (>0dBTP) clipping', () => {
    const baseResult = {
      detected_genre: 'k-pop',
      extracted_features: { tempo: 120, spectral_profile: {} },
      studio_metering: {
        loudness_standard: { integrated_lufs: -8.1 },
        true_peak: { true_peak_dbtp: -0.05 },
      },
    };

    const nearZero = localizeFeedbackItemEn(
      { module_id: 'M16_TRUE_PEAK_CLIP', status: 'warning' },
      baseResult,
      'logic',
    );
    expect(nearZero.ar_summary).not.toContain('above 0dBTP');
    expect(nearZero.ar_summary).toContain('-1.0dBTP');

    const positiveClip = localizeFeedbackItemEn(
      { module_id: 'M16_TRUE_PEAK_CLIP', status: 'warning' },
      {
        ...baseResult,
        studio_metering: {
          ...baseResult.studio_metering,
          true_peak: { true_peak_dbtp: 0.45 },
        },
      },
      'logic',
    );
    expect(positiveClip.ar_summary).toContain('above 0dBTP');
  });

  it('preserves dynamic backend expected_gain labels without falling back to hardcoded %p', () => {
    const result = {
      detected_genre: 'pop',
      extracted_features: { tempo: 120, spectral_profile: {} },
      studio_metering: {
        loudness_standard: { integrated_lufs: -15.0 },
        true_peak: { true_peak_dbtp: -1.0 },
      },
    };

    const dynamicScore = localizeFeedbackItemEn(
      { module_id: 'M08_UNDER_LOUDNESS', status: 'warning', expected_gain: '사운드 약 +7.4점' },
      result,
      'logic',
    );
    expect(dynamicScore.expected_gain).toBe('Sound ~+7.4 pts');
    expect(dynamicScore.expected_gain).not.toContain('%p');

    const chorusLabel = localizeFeedbackItemEn(
      { module_id: 'M10_FLAT_CHORUS', status: 'warning', expected_gain: '후렴 임팩트 보강' },
      result,
      'logic',
    );
    expect(chorusLabel.expected_gain).toBe('Chorus Impact');

    const readyLabel = localizeFeedbackItemEn(
      { module_id: 'M15_CHART_READY_STRENGTH', status: 'good', expected_gain: '최상 유지 · 출고 가능' },
      result,
      'logic',
    );
    expect(readyLabel.expected_gain).toBe('Release Ready');
  });

  it('switches M16 English copy to gain-staging guidance when digital hard clipping is detected', () => {
    const result = {
      detected_genre: 'k-pop',
      extracted_features: { tempo: 124, spectral_profile: {} },
      studio_metering: {
        loudness_standard: { integrated_lufs: -8.2 },
        true_peak: {
          true_peak_dbtp: -0.1,
          clipped_sample_pct: 1.85,
          hard_clipping_detected: true,
        },
      },
    };

    const localized = localizeFeedbackItemEn(
      { module_id: 'M16_TRUE_PEAK_CLIP', status: 'warning' },
      result,
      'logic',
    );

    expect(localized.category).toContain('1.85%');
    expect(localized.category).toContain('Hard Clipping');
    expect(localized.delta_badge).toContain('1.85%');
    expect(localized.steps[0]).toContain('Input Gain');
    expect(localized.steps.join(' ')).not.toContain('soft clipper (-1.2dB)');
  });
});
