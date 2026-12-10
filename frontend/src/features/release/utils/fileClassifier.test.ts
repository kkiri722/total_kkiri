import { describe, expect, it } from 'vitest';
import {
  classifyImageFile,
  classifyTemplateFilenameHeuristic,
  classifyTextFile,
} from './fileClassifier';

describe('fileClassifier', () => {
  it('classifies real-world credit/memo text as ALBUM_MEMO', () => {
    const memo = `
'바다코끼리' 싱글 [Dirty Benz]

-Credit-
Title : Dirty Benz (Prod. Ruve)
작곡 : Ruve
작사 : BaDa_kokkiri(바다코끼리)
Mix & Mastering : Ruve
Artwork : pvintbullet
`;
    const res = classifyTextFile('발매정보.txt', '바다코끼리/발매정보.txt', memo, [
      'Dirty Benz',
    ]);
    expect(res.role).toBe('ALBUM_MEMO');
  });

  it('classifies lyrics with verse/chorus sections as LYRICS', () => {
    const lyrics = `
[Verse 1]
어두운 밤 거리를 걸어
불빛 아래 흔들리는 그림자

[Chorus]
달려가자 저 끝까지
달려가자 저 끝까지
`;
    const res = classifyTextFile(
      '01_밤산책_가사.txt',
      '가사/01_밤산책_가사.txt',
      lyrics,
      ['밤산책']
    );
    expect(res.role).toBe('LYRICS');
  });

  it('ignores noise receipt or discarded draft files', () => {
    const noise = '합주실 예약 일정 및 대관료 영수증 5만원\n이번 앨범 아님';
    const res = classifyTextFile('합주_일정.txt', '참고/합주_일정.txt', noise, [
      '밤산책',
    ]);
    expect(res.role).toBe('IGNORED');
  });

  it('protects sensitive ID/bank images and scores 3000x3000 cover art', () => {
    const idDoc = classifyImageFile('통장사본.jpg', '서류/통장사본.jpg', 1200, 1800);
    expect(idDoc.role).toBe('SENSITIVE_DOC');

    const cover = classifyImageFile('cover_final.png', 'cover_final.png', 3000, 3000);
    expect(cover.role).toBe('COVER_ART');
    expect(cover.coverScore).toBeGreaterThan(100000);

    const rectCover = classifyImageFile('cover_rect.jpg', 'cover_rect.jpg', 1800, 1200);
    expect(rectCover.role).toBe('COVER_ART');
  });

  it('separates example templates from target distributor templates', () => {
    expect(
      classifyTemplateFilenameHeuristic('1. [발매정보] (예시).xlsx', '1. [발매정보] (예시).xlsx').role
    ).toBe('EXAMPLE_TEMPLATE');
    expect(
      classifyTemplateFilenameHeuristic('캔디드뮤직_트랙리스트.xlsx', '캔디드뮤직_트랙리스트.xlsx').role
    ).toBe('TARGET_TEMPLATE');
  });
});
