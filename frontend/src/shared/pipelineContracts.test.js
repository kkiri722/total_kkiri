import { describe, expect, it } from 'vitest';
import { stripKkiriExportSuffix } from '../features/studio/components/AlbumCoverStudio';
import { localizeFeedbackItemEn } from '../features/studio/utils/localizeCoachingEn';
import { isKkiriBusyError, KKIRI_BUSY_MSG } from './components/KkiriBusyBanner';

const ALL_DOCTOR_MODULE_IDS = [
  'M01_MUD_LOW',
  'M02_VOCAL_BURIED',
  'M03_HARSH_HIGH',
  'M04_SIBILANCE',
  'M05_NARROW_STEREO',
  'M06_WEAK_TRANSIENT',
  'M07_OVER_COMPRESSED',
  'M08_UNDER_LOUDNESS',
  'M09_GAIN_CEILING',
  'M10_FLAT_CHORUS',
  'M11_WEAK_GROOVE',
  'M12_SUB_EXCESS',
  'M13_AIR_DEFICIENCY',
  'M14_INTRO_HOOK',
  'M15_CHART_READY_STRENGTH',
  'M16_TRUE_PEAK_CLIP',
  'M17_LOW_MONO_PHASE',
  'M18_INSTRUMENTAL_POCKET',
];

describe('KKIRI frontend pipeline contracts', () => {
  it('strips KKIRI studio/mastering/mix export suffixes cleanly before cover title autofill', () => {
    expect(stripKkiriExportSuffix('Night_Drive_KKIRI_POLISH_balanced.wav')).toBe('Night_Drive');
    expect(stripKkiriExportSuffix('Night_Drive_KKIRI_MASTER_loud.mp3')).toBe('Night_Drive');
    expect(stripKkiriExportSuffix('Night_Drive_KKIRI_MIX_wide.wav')).toBe('Night_Drive');
    expect(stripKkiriExportSuffix('Night_Drive_KKIRI_2TRACK_MIX.wav')).toBe('Night_Drive');
    expect(stripKkiriExportSuffix('My Song v2.wav')).toBe('My Song v2');
  });

  it('localizes every M01-M18 Sound Doctor module ID cleanly in English without Korean remnants', () => {
    const sampleResult = {
      detected_genre: 'k-pop',
      extracted_features: {
        tempo: 122,
        loudness: -10.5,
        energy: 0.72,
        danceability: 0.7,
        spectral_profile: {
          sub_pct: 18,
          low_mud_pct: 25,
          mid_body_pct: 27,
          presence_pct: 20,
          air_pct: 10,
          crest_factor_db: 10.2,
          stereo_width_pct: 32,
          mud_peak_hz: 230,
          harsh_peak_hz: 3200,
          sibilance_peak_hz: 6800,
        },
      },
      studio_metering: {
        loudness_standard: { integrated_lufs: -10.5 },
        true_peak: { true_peak_dbtp: -0.2 },
        stereo_phase: { phase_correlation: 0.72, low_120hz_side_pct: 14.0, low_120hz_phase_corr: 0.68 },
        mix_separation_proxy: { vocal_to_mud_db: 1.5, center_vocal_focus_db: 3.0, transient_punch_db: 11.0 },
      },
      similar_tracks: [{ title: 'Chart Hit', artist: 'Artist', raw_loudness: -7.5, raw_danceability: 74 }],
    };

    for (const moduleId of ALL_DOCTOR_MODULE_IDS) {
      const out = localizeFeedbackItemEn({ module_id: moduleId, status: 'warning' }, sampleResult, 'logic');
      expect(out.category, `${moduleId} category missing`).toBeTruthy();
      expect(out.ar_summary, `${moduleId} ar_summary missing`).toBeTruthy();
      expect(out.daw_line, `${moduleId} daw_line missing`).toBeTruthy();
      expect(Array.isArray(out.steps) && out.steps.length > 0, `${moduleId} steps missing`).toBe(true);
      expect(/[가-힣]/.test(`${out.category} ${out.ar_summary} ${out.daw_line} ${out.steps.join(' ')}`), `${moduleId} leaked Hangul`).toBe(false);
    }
  });

  it('recognizes HTTP 503 / KKIRI busy errors uniformly for KkiriBusyBanner', () => {
    expect(isKkiriBusyError(KKIRI_BUSY_MSG)).toBe(true);
    expect(isKkiriBusyError(new Error('503 Service Unavailable'))).toBe(true);
    expect(isKkiriBusyError({ status: 503, detail: 'queue full' })).toBe(true);
    expect(isKkiriBusyError(new Error('Invalid audio format'))).toBe(false);
  });
});
