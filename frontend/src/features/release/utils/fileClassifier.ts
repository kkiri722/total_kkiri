export type FileRole =
  | 'AUDIO_MASTER'
  | 'COVER_ART'
  | 'PROFILE_IMAGE'
  | 'SENSITIVE_DOC'
  | 'LYRICS'
  | 'ALBUM_MEMO'
  | 'ARTIST_BIO'
  | 'TARGET_TEMPLATE'
  | 'EXAMPLE_TEMPLATE'
  | 'SOURCE_SHEET'
  | 'IGNORED';

export interface TextFeatureVector {
  charCount: number;
  lineCount: number;
  avgLineLen: number;
  periodEndRatio: number;
  blankLineRatio: number;
  repeatLineRatio: number;
  creditKeywordHits: number;
  trackListLines: number;
  lyricsSectionTags: number;
  bioKeywordHits: number;
  pathHasLyrics: number;
  pathHasIntro: number;
  pathHasProfile: number;
  audioTitleMatchScore: number;
}

export interface ClassifiedFileItem {
  id: string;
  filename: string;
  relativePath: string;
  role: FileRole;
  predictedRole: FileRole;
  confidence: number;
  reason: string;
  features?: Record<string, number>;
  base64?: string;
  format?: 'xlsx' | 'docx' | 'csv';
  textContent?: string;
}

export interface DetectedTemplateItem {
  filename: string;
  relativePath: string;
  base64: string;
  format: 'xlsx' | 'docx' | 'csv';
  role: 'TARGET_TEMPLATE' | 'EXAMPLE_TEMPLATE' | 'SOURCE_SHEET';
  reason: string;
  emptyRatio?: number;
}

const FEEDBACK_STORAGE_KEY = 'kkiri_classifier_feedback_v1';

const SENSITIVE_NAME_RE =
  /신분증|통장|사업자|사본|서명|직인|여권|민증|주민등록|계좌|idcard|bank|license/i;
const PROFILE_NAME_RE = /(^|[\/_\s-])(profile|프로필)([_\s.-]|$)/i;
const TEMPLATE_EXAMPLE_RE =
  /(\(예시\)|예시|예제|\bsample\b|\bexample\b|\bguide\b|가이드)/i;

const CREDIT_KEYWORD_RE =
  /(composed\s+by|lyrics\s+by|written\s+by|arranged\s+by|produced\s+by|mixed\s+by|mastered\s+by|executive\s+producer|\[credit\]|작사|작곡|편곡|크레딧|앨범명|발매일|트랙리스트)/gi;
const BIO_KEYWORD_RE =
  /(데뷔|보이스|음색|싱글|발매하였다|발매했다|음악적|스펙트럼|행보|주목된다|싱어송라이터|아티스트|프로필|활동|수상)/gi;
const LYRICS_SECTION_RE =
  /^\s*(?:\[|\()?(verse\s*\d*|chorus|hook|bridge|intro|outro|pre-?chorus|\d+절|후렴|간주)\b/gim;
const TRACK_LIST_LINE_RE = /^\s*(?:\d{1,2}\s*[.\)\-:]|track\s*\d+)/gim;

function normalizeTitleToken(s: string): string {
  return s
    .toLowerCase()
    .replace(/\.[^.]+$/, '')
    .replace(/^\s*\d{1,2}\s*[.\-_\s]+/, '')
    .replace(/가사|lyrics|inst\.?/gi, '')
    .replace(/[^0-9a-z가-힣]+/g, '');
}

function diceSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;
  if (a.length < 2 || b.length < 2) return 0;
  const bigramsA = new Set<string>();
  for (let i = 0; i < a.length - 1; i++) bigramsA.add(a.slice(i, i + 2));
  let overlap = 0;
  for (let i = 0; i < b.length - 1; i++) {
    if (bigramsA.has(b.slice(i, i + 2))) overlap++;
  }
  return (2 * overlap) / (a.length - 1 + (b.length - 1));
}

export function extractTextFeatures(
  filename: string,
  relativePath: string,
  text: string,
  audioTrackTitles: string[]
): TextFeatureVector {
  const allLines = text.replace(/\r\n/g, '\n').split('\n');
  const nonEmpty = allLines.map((l) => l.trim()).filter(Boolean);
  const lineCount = nonEmpty.length;
  const charCount = text.trim().length;
  const avgLineLen =
    lineCount > 0
      ? nonEmpty.reduce((acc, l) => acc + l.length, 0) / lineCount
      : 0;
  const periodEndCount = nonEmpty.filter((l) => /[.다요]\.?$/.test(l) && l.length > 20).length;
  const periodEndRatio = lineCount > 0 ? periodEndCount / lineCount : 0;
  const blankLineRatio =
    allLines.length > 0
      ? (allLines.length - nonEmpty.length) / allLines.length
      : 0;

  const lineFreq = new Map<string, number>();
  for (const l of nonEmpty) {
    const k = l.toLowerCase();
    lineFreq.set(k, (lineFreq.get(k) || 0) + 1);
  }
  const repeatedLines = nonEmpty.filter((l) => (lineFreq.get(l.toLowerCase()) || 0) >= 2).length;
  const repeatLineRatio = lineCount > 0 ? repeatedLines / lineCount : 0;

  const creditKeywordHits = (text.match(CREDIT_KEYWORD_RE) || []).length;
  const trackListLines = (text.match(TRACK_LIST_LINE_RE) || []).length;
  const lyricsSectionTags = (text.match(LYRICS_SECTION_RE) || []).length;
  const bioKeywordHits = (text.match(BIO_KEYWORD_RE) || []).length;

  const lowPath = relativePath.toLowerCase();
  const lowName = filename.toLowerCase();
  const pathHasLyrics =
    /\/가사|\/lyrics|가사|lyrics/.test(lowPath) &&
    !/소개|해설|크레딧|credit/.test(lowName)
      ? 1
      : 0;
  const pathHasIntro =
    /앨범해설|앨범소개|소개|보도자료|크레딧|credit|메모|memo|info/.test(lowPath)
      ? 1
      : 0;
  const pathHasProfile =
    /profile|아티스트\s*소개|아티스트\s*프로필|프로필/.test(lowPath) &&
    !/앨범/.test(lowName)
      ? 1
      : 0;

  const normFile = normalizeTitleToken(filename);
  let audioTitleMatchScore = 0;
  for (const t of audioTrackTitles) {
    const sim = diceSimilarity(normFile, normalizeTitleToken(t));
    if (sim > audioTitleMatchScore) audioTitleMatchScore = sim;
  }

  return {
    charCount,
    lineCount,
    avgLineLen: Number(avgLineLen.toFixed(2)),
    periodEndRatio: Number(periodEndRatio.toFixed(3)),
    blankLineRatio: Number(blankLineRatio.toFixed(3)),
    repeatLineRatio: Number(repeatLineRatio.toFixed(3)),
    creditKeywordHits,
    trackListLines,
    lyricsSectionTags,
    bioKeywordHits,
    pathHasLyrics,
    pathHasIntro,
    pathHasProfile,
    audioTitleMatchScore: Number(audioTitleMatchScore.toFixed(3)),
  };
}

export function classifyTextFile(
  filename: string,
  relativePath: string,
  text: string,
  audioTrackTitles: string[]
): {
  role: 'LYRICS' | 'ALBUM_MEMO' | 'ARTIST_BIO' | 'IGNORED';
  confidence: number;
  reason: string;
  features: TextFeatureVector;
} {
  const features = extractTextFeatures(filename, relativePath, text, audioTrackTitles);
  if (features.charCount === 0) {
    return {
      role: 'IGNORED',
      confidence: 1.0,
      reason: '빈 텍스트 파일 제외',
      features,
    };
  }

  // [양식] 트랙번호. 아티스트명_트랙명.txt 같은 가사 파일명/작성 양식 안내 파일 제외
  if (
    /\[양식\]|양식|가이드|template/i.test(filename) &&
    /(트랙번호|아티스트명|트랙명|곡명|artist|track)/i.test(filename)
  ) {
    return {
      role: 'IGNORED',
      confidence: 0.99,
      reason: '가사 파일명 양식 안내(.txt) — 납품 시 트랙별 자동 생성',
      features,
    };
  }

  // 앨범과 무관한 노이즈 메모(레퍼런스 링크, 합주/녹음실 일정, 폐기 메모, 식대/영수증 등) 차단
  const lowName = filename.toLowerCase();
  const isNoiseFilename =
    /(레퍼런스|reference|영수증|receipt|정산|폐기|이전버전|예전버전|합주_?일정|녹음일정)/i.test(
      lowName
    );
  const isNoiseBody =
    /(수록곡\s*아님|이번\s*앨범\s*아님|폐기\s*예정|무시하세요|합주실|녹음실\s*예약|대관료|식대)/i.test(
      text
    );
  if (
    (isNoiseFilename || isNoiseBody) &&
    features.creditKeywordHits <= 1 &&
    !/^\s*(앨범명|아티스트명|아티스트|트랙리스트|album\s*:|artist\s*:)/im.test(text)
  ) {
    return {
      role: 'IGNORED',
      confidence: 0.96,
      reason: '앨범 발매와 무관한 참고/일정/폐기 메모 제외',
      features,
    };
  }

  if (text.includes('가사 없음') && !text.includes('크레딧:') && features.creditKeywordHits === 0) {
    return {
      role: 'LYRICS',
      confidence: 0.98,
      reason: '연주곡/가사 없음 표기 파일',
      features,
    };
  }

  // Transparent linear feature-vector scoring (ML-ready weights)
  let lyricsScore = 0;
  lyricsScore += features.pathHasLyrics * 3.0;
  lyricsScore += Math.min(features.lyricsSectionTags, 3) * 1.4;
  lyricsScore += features.repeatLineRatio * 3.5;
  lyricsScore += features.audioTitleMatchScore >= 0.45 ? features.audioTitleMatchScore * 3.0 : 0;
  if (features.avgLineLen > 0 && features.avgLineLen <= 38 && features.lineCount >= 4) {
    lyricsScore += 1.6;
  }
  if (features.periodEndRatio < 0.15 && features.lineCount >= 4) {
    lyricsScore += 1.2;
  }
  if (features.blankLineRatio >= 0.08 && features.lineCount >= 6) {
    lyricsScore += 0.8;
  }
  if (/^\s*\d{1,2}\s*[.\-_]/.test(filename) && features.creditKeywordHits === 0) {
    lyricsScore += 1.5;
  }
  lyricsScore -= features.creditKeywordHits * 2.0;

  let memoScore = 0;
  memoScore += features.pathHasIntro * 2.8;
  memoScore += Math.min(features.creditKeywordHits, 6) * 2.2;
  memoScore += features.trackListLines >= 2 ? 2.0 : 0;
  memoScore += features.periodEndRatio >= 0.25 ? 1.0 : 0;
  if (features.avgLineLen > 40 && features.creditKeywordHits > 0) {
    memoScore += 1.2;
  }

  let bioScore = 0;
  bioScore += features.pathHasProfile * 3.6;
  bioScore += Math.min(features.bioKeywordHits, 5) * 1.1;
  bioScore += features.periodEndRatio >= 0.3 ? 1.4 : 0;
  if (features.creditKeywordHits === 0 && features.trackListLines === 0 && features.avgLineLen > 28) {
    bioScore += 1.0;
  }
  bioScore -= features.creditKeywordHits * 1.5;
  bioScore -= features.pathHasLyrics * 2.5;

  const ranked: Array<{
    role: 'LYRICS' | 'ALBUM_MEMO' | 'ARTIST_BIO';
    score: number;
    reason: string;
  }> = [
    {
      role: 'LYRICS',
      score: lyricsScore,
      reason:
        features.audioTitleMatchScore >= 0.45
          ? `음원 제목 일치(${Math.round(features.audioTitleMatchScore * 100)}%) · 짧은 행/반복 가사 구조`
          : features.pathHasLyrics
            ? '가사 경로/파일명 · 가사 행 구조'
            : '짧은 행 길이·반복률 기반 가사 판별',
    },
    {
      role: 'ALBUM_MEMO',
      score: memoScore,
      reason:
        features.creditKeywordHits > 0
          ? `크레딧 키워드 ${features.creditKeywordHits}건 감지 · 앨범 소개/메모`
          : '트랙 리스트/산문형 앨범 메모',
    },
    {
      role: 'ARTIST_BIO',
      score: bioScore,
      reason:
        features.pathHasProfile
          ? '프로필 파일명 · 3인칭 아티스트 소개글'
          : '아티스트 소개 어휘·산문 비율 기반 판별',
    },
  ];
  ranked.sort((a, b) => b.score - a.score);
  const top = ranked[0];
  const second = ranked[1];
  const margin = Math.max(0, top.score - second.score);
  const confidence = Number(Math.min(0.99, 0.58 + margin * 0.1).toFixed(2));

  // 크레딧 단서가 1개뿐인 안내 메시지(예: "음원 4개 보냅니다. 크레딧은 나중에...")는 메모로 쓰지 않는다.
  // 그런 문장이 앨범명으로 들어가는 것을 막는다. (사용자가 역할을 바꾸면 그대로 메모로 쓴다)
  if (top.role === 'ALBUM_MEMO') {
    const hasLabelStructure =
      /(앨범명|음반명|album\s*(title|name)?\s*[:：]|크레딧\s*[:：]|credits?\s*[:：]|작사\s*[:：]|작곡\s*[:：])/i.test(text);
    const weakEvidence =
      features.creditKeywordHits <= 1 &&
      features.trackListLines < 2 &&
      features.pathHasIntro === 0 &&
      !hasLabelStructure;
    if (weakEvidence) {
      return {
        role: 'IGNORED',
        confidence: 0.7,
        reason:
          '전달사항·안내 메시지로 판단 — 크레딧 정보가 없어 메모로 쓰지 않음 (필요하면 역할을 "소개·크레딧"으로 바꾸세요)',
        features,
      };
    }
  }

  return {
    role: top.role,
    confidence,
    reason: top.reason,
    features,
  };
}

export function classifyImageFile(
  filename: string,
  relativePath: string,
  width: number,
  height: number
): {
  role: 'COVER_ART' | 'PROFILE_IMAGE' | 'SENSITIVE_DOC' | 'IGNORED';
  coverScore: number;
  reason: string;
} {
  const combined = `${relativePath}/${filename}`;
  if (SENSITIVE_NAME_RE.test(combined)) {
    return {
      role: 'SENSITIVE_DOC',
      coverScore: -1,
      reason: '민감서류(신분증/통장/사업자) 로컬 보호 — 서버 미전송',
    };
  }
  const isSquare = Math.abs(width - height) <= 4;
  const coverNameHint =
    /(cover|jacket|artwork|앨범\s*아트|앨범\s*커버|커버|자켓|(^|[^a-z])art([^a-z]|$))/i.test(filename);
  if (PROFILE_NAME_RE.test(combined) && !/cover|자켓|커버/i.test(filename)) {
    return {
      role: 'PROFILE_IMAGE',
      coverScore: isSquare ? width : 0,
      reason: '아티스트 프로필 이미지 감지',
    };
  }
  if (coverNameHint && !isSquare && Math.min(width, height) >= 500) {
    // 파일명이 커버라고 말하는데 비정사각형이면 "문서 사본"이 아니라 보정이 필요한 커버로 취급한다.
    return {
      role: 'COVER_ART',
      coverScore: 50000 + Math.min(width, height),
      reason: `파일명으로 커버 판별 (${width}×${height}, 비정사각형 — 3000×3000 보정 필요)`,
    };
  }
  if (isSquare && width >= 1000) {
    const score =
      100000 +
      (/cover|jacket|artwork|커버|자켓/i.test(filename) ? 50000 : 0) +
      width;
    return {
      role: 'COVER_ART',
      coverScore: score,
      reason: `정사각형 고해상도 커버 후보 (${width}×${height})`,
    };
  }
  const aspect = width > 0 && height > 0 ? Math.max(width / height, height / width) : 1;
  if (aspect >= 1.35) {
    return {
      role: 'SENSITIVE_DOC',
      coverScore: -1,
      reason: `비정사각 문서/사본 이미지 (${width}×${height}) 로컬 보호`,
    };
  }
  return {
    role: 'IGNORED',
    coverScore: 0,
    reason: `규격 외 이미지 제외 (${width}×${height})`,
  };
}

export function classifyTemplateFilenameHeuristic(
  filename: string,
  relativePath: string
): {
  role: 'TARGET_TEMPLATE' | 'EXAMPLE_TEMPLATE';
  reason: string;
} {
  if (TEMPLATE_EXAMPLE_RE.test(filename) || TEMPLATE_EXAMPLE_RE.test(relativePath)) {
    return {
      role: 'EXAMPLE_TEMPLATE',
      reason: '예시/가이드 파일명 감지 — 자동 채움 대상 제외',
    };
  }
  return {
    role: 'TARGET_TEMPLATE',
    reason: '유통 양식 후보 (상세 공란률 분석 대기)',
  };
}

export function recordClassifierFeedback(
  item: ClassifiedFileItem,
  newRole: FileRole
): void {
  try {
    const raw = localStorage.getItem(FEEDBACK_STORAGE_KEY);
    const list = raw ? (JSON.parse(raw) as unknown[]) : [];
    list.push({
      timestamp: Date.now(),
      filename: item.filename,
      predictedRole: item.predictedRole,
      userRole: newRole,
      features: item.features || {},
    });
    const trimmed = list.slice(-500);
    localStorage.setItem(FEEDBACK_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}
