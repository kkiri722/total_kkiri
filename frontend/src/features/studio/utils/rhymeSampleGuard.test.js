import { describe, expect, it } from 'vitest';
import { isSampleLyricsText } from './rhymeSampleGuard';

const SAMPLES = [
  [
    '내 이름 앞엔 자격이 됐어',
    '세상이 매긴 가격을 ?',
    '밤새며 음악을 틀어',
    '메마른 사막을 걸어',
  ].join('\n'),
  [
    'Midnight pressure climbing higher on the wire',
    'Every bar is burning brighter in the fire',
    'Chasing shadows through the static of the night',
    'Waiting for the city neon to ignite',
  ].join('\n'),
];

describe('isSampleLyricsText', () => {
  it('returns true for exact Korean and English sample verses', () => {
    expect(isSampleLyricsText(SAMPLES[0], SAMPLES)).toBe(true);
    expect(isSampleLyricsText(`  ${SAMPLES[1]}  \n`, SAMPLES)).toBe(true);
  });

  it('returns true when 1-2 lines/words of a sample verse are swapped', () => {
    const editedKo = [
      '내 이름 앞엔 자격이 됐어',
      '세상이 매긴 가격을 세서',
      '밤새며 음악을 틀어',
      '끝없는 길을 걸어',
    ].join('\n');
    expect(isSampleLyricsText(editedKo, SAMPLES)).toBe(true);

    const editedEn = [
      'Midnight pressure climbing higher on the wire',
      'Every bar is burning brighter in the choir',
      'Chasing shadows through the static of the night',
      'Watching all the neon turning white',
    ].join('\n');
    expect(isSampleLyricsText(editedEn, SAMPLES)).toBe(true);
  });

  it('returns false for original user lyrics', () => {
    const ownKo = [
      '새벽 지하철 창문에 비친 내 얼굴',
      '이어폰 속 비트에 맞춰 뱉는 첫 구절',
      '아직 부족해도 멈추지 않을 이 걸음',
      '내일 무대 위로 올려둘 나의 이름',
    ].join('\n');
    expect(isSampleLyricsText(ownKo, SAMPLES)).toBe(false);
  });

  it('returns false for empty or whitespace input', () => {
    expect(isSampleLyricsText('', SAMPLES)).toBe(false);
    expect(isSampleLyricsText('   \n  ', SAMPLES)).toBe(false);
  });
});
