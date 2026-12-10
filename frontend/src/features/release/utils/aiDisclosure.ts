import type {
  AIUsageLevel,
  TrackAIDisclosure,
  TrackAIParticipationOpt,
  TrackMetadata,
} from '../types/release';

export function createDefaultTrackAIDisclosure(
  isInstrumental: boolean,
  usedAi = false
): TrackAIDisclosure {
  return {
    used_ai: usedAi,
    composition: 'HUMAN',
    lyrics: isInstrumental ? 'NA' : 'HUMAN',
    vocal: isInstrumental ? 'NA' : 'HUMAN',
    arrangement: 'HUMAN',
  };
}

export function classifyTrackAI(
  d: TrackAIDisclosure | null | undefined,
  isInstrumental: boolean
): AIUsageLevel {
  if (!d || !d.used_ai) return 'NONE';
  const active: TrackAIParticipationOpt[] = [d.composition, d.arrangement];
  if (!isInstrumental && d.lyrics !== 'NA') {
    active.push(d.lyrics);
  }
  if (!isInstrumental && d.vocal !== 'NA') {
    active.push(d.vocal);
  }
  if (active.every((x) => x === 'HUMAN')) return 'NONE';
  if (active.every((x) => x === 'AI')) return 'FULL';
  return 'PARTIAL';
}

export function formatAILevelLabel(lvl: AIUsageLevel): string {
  if (lvl === 'FULL') return '전체 생성형 AI';
  if (lvl === 'PARTIAL') return '일부 생성형 AI';
  return '생성형 AI 미사용';
}

export function formatAILevelShort(lvl: AIUsageLevel): string {
  if (lvl === 'FULL') return '전체 AI';
  if (lvl === 'PARTIAL') return '일부 AI';
  return '미사용';
}

export function formatPartLabel(v: TrackAIParticipationOpt): string {
  if (v === 'HUMAN_AND_AI') return '사람+AI';
  if (v === 'AI') return 'AI';
  if (v === 'NA') return '해당 없음';
  return '사람';
}

export function summarizeTracksAI(tracks: TrackMetadata[]): {
  overallLevel: AIUsageLevel;
  hasAnyUsed: boolean;
  fullCount: number;
} {
  let hasPartial = false;
  let fullCount = 0;
  for (const tr of tracks) {
    const lvl = classifyTrackAI(tr.ai_disclosure, tr.is_instrumental);
    if (lvl === 'FULL') fullCount += 1;
    else if (lvl === 'PARTIAL') hasPartial = true;
  }
  const hasAnyUsed = fullCount > 0 || hasPartial;
  const overallLevel: AIUsageLevel =
    fullCount > 0 ? 'FULL' : hasPartial ? 'PARTIAL' : 'NONE';
  return { overallLevel, hasAnyUsed, fullCount };
}

export function buildYoutubeAiDeclaration(
  albumTitle: string,
  artistName: string,
  level: AIUsageLevel
): string {
  const titleLabel = albumTitle.trim() || '본 음원(This Release)';
  const artistLabel = artistName.trim() || '아티스트(Artist)';
  const scopeKo =
    level === 'FULL'
      ? '생성형 AI 도구를 사용하여 제작된 음원입니다'
      : '생성형 AI 보조 도구 및 사람의 편집·후반 작업이 결합된 하이브리드 음원입니다';
  const scopeEn =
    level === 'FULL'
      ? 'was created using generative AI tools'
      : 'incorporates generative AI assistance alongside human production and mixing';

  return [
    `[AI 생성·변형 콘텐츠 안내 / Altered or Synthetic Content Disclosure]`,
    `• ${titleLabel} — ${artistLabel}`,
    `• KR: 본 작품은 ${scopeKo}. (YouTube 스튜디오 '변형·합성 콘텐츠' 체크 권장 / YouTube Content ID 및 Meta Rights Manager 수익화·핑거프린트 등록 비활성화 권장)`,
    `• EN: This release ${scopeEn}. (Disclosed as altered/synthetic content; Content ID & Meta Rights Manager disabled per distributor AI guidelines.)`,
  ].join('\n');
}
