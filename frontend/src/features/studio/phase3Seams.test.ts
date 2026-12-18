import { describe, expect, it } from 'vitest';
import {
  buildSafeLyricsFilename,
  filterMissionsForAppMode,
  mergeLocalAndCloudHistory,
} from '../../shared/studioHistorySync';

describe('Phase 3 Creative / Standalone / MyPage Seam Contracts', () => {
  it('mergeLocalAndCloudHistory preserves guest analyses, deduplicates cloud matches, and drops demo samples', () => {
    const localItems = [
      {
        id: 'local_sample_1',
        createdAt: '2026-12-18T10:00:00.000Z',
        data: {
          file_name: 'K-Pop_MegaHit_Sample.wav',
          is_sample: true,
          dual_scores: { genre_score: 91.6 },
        },
      },
      {
        id: 'local_guest_1',
        createdAt: '2026-12-18T10:05:00.000Z',
        data: {
          file_name: 'my_new_demo.wav',
          dual_scores: { genre_score: 82.4 },
        },
      },
      {
        id: 'local_guest_dup',
        createdAt: '2026-12-18T09:00:00.000Z',
        data: {
          file_name: 'cloud_track.wav',
          dual_scores: { genre_score: 77.5 },
        },
      },
    ];

    const cloudItems = [
      {
        id: '42',
        cloudId: 42,
        createdAt: '2026-12-18T09:00:00.000Z',
        data: {
          file_name: 'cloud_track.wav',
          dual_scores: { genre_score: 77.5 },
        },
      },
    ];

    const { merged, toUpload } = mergeLocalAndCloudHistory(localItems, cloudItems, 20);
    expect(toUpload.map((x) => x.data?.file_name)).toEqual(['my_new_demo.wav']);
    expect(merged.map((x) => x.data?.file_name)).toEqual([
      'my_new_demo.wav',
      'cloud_track.wav',
    ]);
  });

  it('buildSafeLyricsFilename derives distinct non-section titles and sanitizes fallback', () => {
    expect(buildSafeLyricsFilename('[Verse 1]\n네온 불빛 아래 우리\n달려가자')).toBe(
      '네온_불빛_아래_우리_lyrics.txt'
    );
    expect(buildSafeLyricsFilename('[Chorus]\nNight Drive Home / ??')).toBe(
      'Night_Drive_Home_lyrics.txt'
    );
    expect(buildSafeLyricsFilename('   ???...   ')).toBe('가사_lyrics.txt');
  });

  it('filterMissionsForAppMode hides unsupported Hub missions only in standalone mode', () => {
    const sampleMissions = [
      { key: 'attendance', app_supported: true },
      { key: 'single_analysis', app_supported: true },
      { key: 'rhyme_checker', app_supported: true },
      { key: 'community_activity', app_supported: false },
      { key: 'release_compile', app_supported: false },
      { key: 'daily_quiz', app_supported: false },
    ];

    expect(filterMissionsForAppMode(sampleMissions, true).map((m) => m.key)).toEqual([
      'attendance',
      'single_analysis',
      'rhyme_checker',
    ]);
    expect(filterMissionsForAppMode(sampleMissions, false).length).toBe(6);
  });
});
