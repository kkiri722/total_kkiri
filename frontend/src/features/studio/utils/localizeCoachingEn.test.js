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
});
