import type { CanonicalRelease } from '../types/release';

/**
 * 납품에 반드시 필요한데 비어 있는 항목을 돌려준다.
 * 비어 있으면 화면에서 "오류 0건 / 즉시 납품 가능" 같은 안심 문구를 쓰지 않는다.
 */
export function computeMissingRequired(release: CanonicalRelease | null): string[] {
  if (!release) return [];
  const missing: string[] = [];
  const a = release.album;
  if (!(a.title_kr.value || a.title_en.value || '').trim()) missing.push('앨범명');
  if (!a.primary_artists.value || a.primary_artists.value.filter((x) => x.trim()).length === 0) {
    missing.push('아티스트명');
  }
  if (release.tracks.length === 0) {
    missing.push('트랙(곡) 정보');
  } else {
    const noTitle = release.tracks.filter(
      (t) => !(t.title_kr.value || t.title_en.value || '').trim()
    ).length;
    if (noTitle > 0) missing.push(`곡명 없는 트랙 ${noTitle}개`);
  }
  return missing;
}
