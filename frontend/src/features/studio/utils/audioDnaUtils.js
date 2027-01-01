import { GENRE_LUFS_TARGETS } from './localizeCoachingEn.js';

function round1(val) {
  return Math.round(Number(val || 0) * 10) / 10;
}

export function getGenreTargetLufs(genre) {
  const key = String(genre || 'pop').trim().toLowerCase();
  const target = GENRE_LUFS_TARGETS[key];
  return Number.isFinite(target) ? target : -8.5;
}

export function evaluateLufsMeterStatus(integratedLufs, genreTargetLufs, isEn = false) {
  const lufs = Number.isFinite(Number(integratedLufs)) ? Number(integratedLufs) : -14;
  const target = Number.isFinite(Number(genreTargetLufs)) ? Number(genreTargetLufs) : -8.5;

  if (lufs > -6.5) {
    return {
      color: '#fbbf24',
      label: isEn ? 'Very loud · low dynamics' : '고음압 · 다이내믹 주의',
    };
  }
  if (lufs < target - 2.0) {
    return {
      color: '#fbbf24',
      label: isEn ? 'Below commercial target' : '상업 기준 대비 낮음',
    };
  }
  return {
    color: '#1ed760',
    label: isEn ? 'On commercial target' : '상업 표준 음압 적정',
  };
}

export function buildPlatformLoudnessCards(integratedLufs, _truePeakDbtp, genre, isEn = false) {
  const lufs = Number.isFinite(Number(integratedLufs)) ? Number(integratedLufs) : -14;
  const target = getGenreTargetLufs(genre);

  const spotifyDelta = round1(-14.0 - lufs);
  const spotifyCard =
    lufs > -13.5
      ? {
          id: 'spotify',
          name: 'Spotify',
          value: isEn
            ? `-${Math.abs(spotifyDelta).toFixed(1)} dB turned down`
            : `-${Math.abs(spotifyDelta).toFixed(1)} dB 감쇄`,
          sub: isEn ? 'Target -14 LUFS' : '목표 -14 LUFS',
          tone: 'neutral',
        }
      : lufs >= -14.5
        ? {
            id: 'spotify',
            name: 'Spotify',
            value: isEn ? '0 dB as-is' : '0 dB 원음 재생',
            sub: isEn ? 'Target -14 · optimal' : '목표 -14 LUFS · 적정',
            tone: 'good',
          }
        : {
            id: 'spotify',
            name: 'Spotify',
            value: isEn ? '0 dB as-is' : '0 dB 원음 재생',
            sub: isEn
              ? `${Math.abs(spotifyDelta).toFixed(1)}dB below -14`
              : `-14 대비 ${Math.abs(spotifyDelta).toFixed(1)}dB 작음`,
            tone: 'warn',
          };

  const appleDelta = round1(-16.0 - lufs);
  const appleCard =
    lufs > -15.5
      ? {
          id: 'apple',
          name: 'Apple Music',
          value: isEn
            ? `-${Math.abs(appleDelta).toFixed(1)} dB turned down`
            : `-${Math.abs(appleDelta).toFixed(1)} dB 감쇄`,
          sub: isEn ? 'Sound Check ~-16' : 'Sound Check 약 -16',
          tone: 'neutral',
        }
      : lufs >= -16.5
        ? {
            id: 'apple',
            name: 'Apple Music',
            value: isEn ? '0 dB as-is' : '0 dB 원음 재생',
            sub: isEn ? 'Sound Check ~-16' : 'Sound Check 약 -16',
            tone: 'good',
          }
        : {
            id: 'apple',
            name: 'Apple Music',
            value: isEn
              ? `+${Math.abs(appleDelta).toFixed(1)} dB boosted`
              : `+${Math.abs(appleDelta).toFixed(1)} dB 보정`,
            sub: isEn ? 'Sound Check ~-16' : 'Sound Check 약 -16',
            tone: 'neutral',
          };

  const youtubeDelta = round1(-14.0 - lufs);
  const youtubeCard =
    lufs > -13.5
      ? {
          id: 'youtube',
          name: 'YouTube',
          value: isEn
            ? `-${Math.abs(youtubeDelta).toFixed(1)} dB turned down`
            : `-${Math.abs(youtubeDelta).toFixed(1)} dB 감쇄`,
          sub: isEn ? 'Cap -14 · turn-down only' : '상한 -14 · 하향 전용',
          tone: 'neutral',
        }
      : lufs >= -14.5
        ? {
            id: 'youtube',
            name: 'YouTube',
            value: isEn ? '0 dB as-is' : '0 dB 원음 유지',
            sub: isEn ? 'Cap -14 · optimal' : '상한 -14 · 적정',
            tone: 'good',
          }
        : {
            id: 'youtube',
            name: 'YouTube',
            value: isEn ? '0 dB as-is' : '0 dB 원음 유지',
            sub: isEn
              ? `${Math.abs(youtubeDelta).toFixed(1)}dB below -14`
              : `-14 대비 ${Math.abs(youtubeDelta).toFixed(1)}dB 작음`,
            tone: 'warn',
          };

  const domesticDiff = round1(lufs - target);
  const domesticSub = isEn ? `No norm · ref ${target}` : `정규화 없음 · 기준 ${target}`;
  const domesticCard =
    domesticDiff < -2.0
      ? {
          id: 'domestic',
          name: isEn ? 'Domestic Charts' : '멜론 · 국내 차트',
          value: isEn
            ? `${domesticDiff.toFixed(1)} dB quieter`
            : `${domesticDiff.toFixed(1)} dB 작음`,
          sub: domesticSub,
          tone: 'warn',
        }
      : domesticDiff > 2.0
        ? {
            id: 'domestic',
            name: isEn ? 'Domestic Charts' : '멜론 · 국내 차트',
            value: isEn
              ? `+${domesticDiff.toFixed(1)} dB louder`
              : `+${domesticDiff.toFixed(1)} dB 큼`,
            sub: domesticSub,
            tone: 'warn',
          }
        : {
            id: 'domestic',
            name: isEn ? 'Domestic Charts' : '멜론 · 국내 차트',
            value: isEn ? 'Matches chart level' : '차트 표준 부합',
            sub: domesticSub,
            tone: 'good',
          };

  return [spotifyCard, appleCard, youtubeCard, domesticCard];
}
