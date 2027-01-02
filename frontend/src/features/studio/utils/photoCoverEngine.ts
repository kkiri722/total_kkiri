/**
 * Pure client-side local photo album cover engine (0 API calls, Zero-Retention).
 *
 * Pipeline:
 * 1. EXIF-oriented decode (`createImageBitmap(..., { imageOrientation: 'from-image' })`)
 * 2. Clamped interactive square framing (`panX`, `panY`, `zoom`) + resolution audit
 * 3. Precomputed 256-step tone LUT + luminance-weighted 3-tone split toning (chart palette aware)
 * 4. Optional subtle 1/8-res halation bloom, cached film grain overlay, radial vignette
 * 5. Sleeve editions (`full` bleed, `framed` blurred sleeve, `gallery` editorial mat border)
 * 6. Real WCAG 2.1 contrast ratio sampling + adaptive scrim + 5 typography layouts + Explicit badge
 * 7. Distributor text compliance check (`COV-02`), mild unsharp mask on upscale,
 *    `3000×3000` JPG (auto <=10MB) / PNG / `1080×1920` 9:16 export, and IPTC/XMP `humanEdits` metadata
 */

export type PhotoGradePreset =
  | 'clean'
  | 'film35'
  | 'indie_fade'
  | 'cinematic_night'
  | 'noir'
  | 'chart_duotone';

export type PhotoEdition = 'full' | 'framed' | 'gallery' | 'polaroid' | 'film_strip' | 'poster_split';
export type PhotoTypoStyle = 'none' | 'minimal' | 'modern' | 'editorial' | 'gallery';
export type PhotoTypoColor = 'auto' | 'white' | 'black';
export type PhotoTypoPosition = 'bottom' | 'top';
export type PhotoTextureOverlay = 'none' | 'vinyl_paper' | 'light_leak' | 'jewel_case';
export type PhotoTextEffect = 'none' | 'outline' | 'neon' | 'tape';
export type PhotoStickerKind =
  | 'stereo'
  | 'hifi'
  | 'side_a'
  | 'vol_01'
  | 'barcode'
  | 'sparkle'
  | 'heart'
  | 'parental';
export type PhotoFontFamily =
  | 'auto'
  | 'pretendard'
  | 'gowun_batang'
  | 'playfair'
  | 'syne'
  | 'bebas'
  | 'mono'
  | 'caveat';
export type PhotoPenBrush = 'marker' | 'chalk' | 'neon';
export type PhotoLookbookId =
  | 'indie_film'
  | 'rnb_mood'
  | 'hiphop_noir'
  | 'citypop_retro'
  | 'minimal_gallery'
  | 'clean_original';

export interface PhotoPenPoint {
  x: number; // 0..1 normalized
  y: number; // 0..1 normalized
  p: number; // 0.25..1 pressure
}

export interface PhotoPenStroke {
  id: string;
  brush: PhotoPenBrush;
  color: string;
  size: number; // relative brush size (e.g. 0.004..0.03)
  points: PhotoPenPoint[];
}

export interface PhotoTextureOptionMeta {
  id: PhotoTextureOverlay;
  ko: string;
  en: string;
}

export const PHOTO_TEXTURE_OPTIONS: PhotoTextureOptionMeta[] = [
  { id: 'none', ko: '없음', en: 'None' },
  { id: 'vinyl_paper', ko: 'LP 슬리브', en: 'Vinyl Paper' },
  { id: 'light_leak', ko: '필름 빛샘', en: 'Light Leak' },
  { id: 'jewel_case', ko: 'CD 주얼케이스', en: 'Jewel Case' },
];

export interface PhotoFontOptionMeta {
  id: PhotoFontFamily;
  ko: string;
  en: string;
  cssFamily: string;
  defaultWeight: number;
}

export const PHOTO_FONT_OPTIONS: PhotoFontOptionMeta[] = [
  { id: 'auto', ko: '자동', en: 'Auto', cssFamily: '"Playfair Display", "Gowun Batang", Georgia, serif', defaultWeight: 700 },
  { id: 'pretendard', ko: '프리텐다드', en: 'Pretendard', cssFamily: '"Pretendard", -apple-system, sans-serif', defaultWeight: 800 },
  { id: 'gowun_batang', ko: '고운바탕', en: 'Gowun Batang', cssFamily: '"Gowun Batang", "Noto Serif KR", Georgia, serif', defaultWeight: 700 },
  { id: 'playfair', ko: '플레이페어', en: 'Playfair', cssFamily: '"Playfair Display", "Gowun Batang", Georgia, serif', defaultWeight: 700 },
  { id: 'syne', ko: 'Syne', en: 'Syne', cssFamily: '"Syne", "Pretendard", sans-serif', defaultWeight: 800 },
  { id: 'bebas', ko: 'Bebas', en: 'Bebas Neue', cssFamily: '"Bebas Neue", "Black Han Sans", "Pretendard", sans-serif', defaultWeight: 400 },
  { id: 'mono', ko: '모노', en: 'Mono', cssFamily: '"JetBrains Mono", "Pretendard", monospace', defaultWeight: 700 },
  { id: 'caveat', ko: '손글씨', en: 'Handwriting', cssFamily: '"Caveat", "Nanum Pen Script", cursive', defaultWeight: 700 },
];

export interface PhotoTextLayer {
  id: string;
  text: string;
  x: number; // 0.05..0.95 normalized center X
  y: number; // 0.05..0.95 normalized center Y
  fontFamily: PhotoFontFamily;
  fontScale: number; // 0.6..2.0
  letterSpacing: number; // 0..0.22
  color: string; // hex color e.g. '#ffffff'
  align?: 'left' | 'center' | 'right';
  effect?: PhotoTextEffect;
  rotationDeg?: number; // -30..30
}

export interface PhotoTextEffectMeta {
  id: PhotoTextEffect;
  ko: string;
  en: string;
}

export const PHOTO_TEXT_EFFECT_OPTIONS: PhotoTextEffectMeta[] = [
  { id: 'none', ko: '기본', en: 'Clean' },
  { id: 'outline', ko: '외곽선', en: 'Outline' },
  { id: 'neon', ko: '네온', en: 'Neon' },
  { id: 'tape', ko: '라벨 테이프', en: 'Label Tape' },
];

export interface PhotoStickerLayer {
  id: string;
  kind: PhotoStickerKind;
  x: number; // 0.05..0.95 normalized center X
  y: number; // 0.05..0.95 normalized center Y
  scale: number; // 0.5..2.2
  color: string; // hex color
  rotationDeg?: number; // -30..30
}

export interface PhotoStickerMeta {
  id: PhotoStickerKind;
  ko: string;
  en: string;
  badge: string;
}

export const PHOTO_STICKER_OPTIONS: PhotoStickerMeta[] = [
  { id: 'stereo', ko: 'STEREO', en: 'STEREO', badge: 'STEREO' },
  { id: 'hifi', ko: 'HI-FI', en: 'HI-FI', badge: 'HI-FI' },
  { id: 'side_a', ko: 'SIDE A', en: 'SIDE A', badge: 'SIDE A' },
  { id: 'vol_01', ko: 'VOL. 01', en: 'VOL. 01', badge: 'VOL.01' },
  { id: 'barcode', ko: '미니 바코드', en: 'Barcode', badge: '||||' },
  { id: 'sparkle', ko: '스파클', en: 'Sparkle', badge: '✦' },
  { id: 'heart', ko: '하트', en: 'Heart', badge: '♥' },
  { id: 'parental', ko: '19금 배지', en: 'Explicit', badge: 'PA' },
];

export interface PhotoPreviewOverlay {
  snapX?: boolean;
  snapY?: boolean;
  selectedBox?: { x: number; y: number; radius?: number };
}

export interface PhotoPenBrushMeta {
  id: PhotoPenBrush;
  ko: string;
  en: string;
}

export const PHOTO_PEN_BRUSHES: PhotoPenBrushMeta[] = [
  { id: 'marker', ko: '사인펜', en: 'Marker' },
  { id: 'chalk', ko: '분필', en: 'Chalk' },
  { id: 'neon', ko: '네온', en: 'Neon' },
];

export interface PhotoLookbookPreset {
  id: PhotoLookbookId;
  ko: string;
  en: string;
  descKo: string;
  descEn: string;
  swatch: [string, string];
  config: {
    preset: PhotoGradePreset;
    edition: PhotoEdition;
    galleryDark: boolean;
    texture: PhotoTextureOverlay;
    gradeStrength: number;
    grainAmount: number;
    vignette: number;
    autoTone: boolean;
    exposure: number;
    contrast: number;
    warmth: number;
    typoStyle: PhotoTypoStyle;
    fontFamily: PhotoFontFamily;
    typoPosition: PhotoTypoPosition;
    typoColor: PhotoTypoColor;
    autoScrim: boolean;
    fontScale: number;
    letterSpacing: number;
  };
}

export const PHOTO_LOOKBOOK_PRESETS: PhotoLookbookPreset[] = [
  {
    id: 'indie_film',
    ko: '인디 필름',
    en: 'Indie Film',
    descKo: '따뜻한 35mm · 명조체 · 미세 그레인',
    descEn: 'Warm 35mm, serif title & soft grain',
    swatch: ['#c9a07a', '#3b332f'],
    config: {
      preset: 'film35',
      edition: 'full',
      galleryDark: false,
      texture: 'vinyl_paper',
      gradeStrength: 0.85,
      grainAmount: 0.34,
      vignette: 0.3,
      autoTone: true,
      exposure: 0,
      contrast: 0.04,
      warmth: 0.1,
      typoStyle: 'editorial',
      fontFamily: 'gowun_batang',
      typoPosition: 'bottom',
      typoColor: 'auto',
      autoScrim: true,
      fontScale: 1,
      letterSpacing: 0.02,
    },
  },
  {
    id: 'rnb_mood',
    ko: 'R&B 무드',
    en: 'R&B Mood',
    descKo: '어두운 시네마 · 빛 번짐 · 세리프',
    descEn: 'Moody cinema, soft glow & editorial serif',
    swatch: ['#1f4b5c', '#c88d55'],
    config: {
      preset: 'cinematic_night',
      edition: 'full',
      galleryDark: true,
      texture: 'none',
      gradeStrength: 0.9,
      grainAmount: 0.24,
      vignette: 0.48,
      autoTone: false,
      exposure: -0.06,
      contrast: 0.12,
      warmth: -0.04,
      typoStyle: 'editorial',
      fontFamily: 'playfair',
      typoPosition: 'bottom',
      typoColor: 'white',
      autoScrim: true,
      fontScale: 1.06,
      letterSpacing: 0.04,
    },
  },
  {
    id: 'hiphop_noir',
    ko: '힙합 느와르',
    en: 'Hip-Hop Noir',
    descKo: '고대비 흑백 · 볼드 타이포 · CD 광택',
    descEn: 'High-contrast B&W, bold type & sheen',
    swatch: ['#e4e4e7', '#0f0f12'],
    config: {
      preset: 'noir',
      edition: 'full',
      galleryDark: true,
      texture: 'jewel_case',
      gradeStrength: 0.95,
      grainAmount: 0.36,
      vignette: 0.42,
      autoTone: true,
      exposure: 0,
      contrast: 0.2,
      warmth: 0,
      typoStyle: 'modern',
      fontFamily: 'bebas',
      typoPosition: 'bottom',
      typoColor: 'white',
      autoScrim: true,
      fontScale: 1.18,
      letterSpacing: 0.06,
    },
  },
  {
    id: 'citypop_retro',
    ko: '시티팝 레트로',
    en: 'City Pop Retro',
    descKo: '차트 듀오톤 · 필름 빛샘 · 모노',
    descEn: 'Chart duotone, light leak & mono type',
    swatch: ['#e879a8', '#38bdf8'],
    config: {
      preset: 'chart_duotone',
      edition: 'full',
      galleryDark: true,
      texture: 'light_leak',
      gradeStrength: 0.72,
      grainAmount: 0.26,
      vignette: 0.24,
      autoTone: false,
      exposure: 0.02,
      contrast: 0.06,
      warmth: 0.08,
      typoStyle: 'modern',
      fontFamily: 'syne',
      typoPosition: 'top',
      typoColor: 'white',
      autoScrim: true,
      fontScale: 1.04,
      letterSpacing: 0.03,
    },
  },
  {
    id: 'minimal_gallery',
    ko: '미니멀 갤러리',
    en: 'Minimal Gallery',
    descKo: '매트 보더 · 전시 캡션 · 페이드',
    descEn: 'Mat border, gallery caption & matte fade',
    swatch: ['#f4f2ec', '#71717a'],
    config: {
      preset: 'indie_fade',
      edition: 'gallery',
      galleryDark: false,
      texture: 'vinyl_paper',
      gradeStrength: 0.7,
      grainAmount: 0.16,
      vignette: 0.08,
      autoTone: true,
      exposure: 0.02,
      contrast: -0.02,
      warmth: 0.04,
      typoStyle: 'gallery',
      fontFamily: 'playfair',
      typoPosition: 'bottom',
      typoColor: 'black',
      autoScrim: false,
      fontScale: 1,
      letterSpacing: 0.05,
    },
  },
  {
    id: 'clean_original',
    ko: '클린 원본',
    en: 'Clean Original',
    descKo: '원본 색감 보존 · 깔끔한 모던 타이포',
    descEn: 'Natural tones with clean modern type',
    swatch: ['#1ed760', '#18181b'],
    config: {
      preset: 'clean',
      edition: 'full',
      galleryDark: false,
      texture: 'none',
      gradeStrength: 0.85,
      grainAmount: 0,
      vignette: 0,
      autoTone: false,
      exposure: 0,
      contrast: 0,
      warmth: 0,
      typoStyle: 'minimal',
      fontFamily: 'pretendard',
      typoPosition: 'bottom',
      typoColor: 'auto',
      autoScrim: true,
      fontScale: 1,
      letterSpacing: 0.04,
    },
  },
];

export interface PhotoGradePresetMeta {
  id: PhotoGradePreset;
  ko: string;
  en: string;
  descKo: string;
  descEn: string;
}

export const PHOTO_GRADE_PRESETS: PhotoGradePresetMeta[] = [
  {
    id: 'clean',
    ko: '원본 클린',
    en: 'Original Clean',
    descKo: '원본 색감 보존 · 순수 프레이밍/타이포',
    descEn: 'Preserves original tones cleanly',
  },
  {
    id: 'film35',
    ko: '35mm 필름',
    en: '35mm Film',
    descKo: '따뜻한 명부 · 은은한 암부 · 빛 번짐',
    descEn: 'Warm highlights, soft cool shadows & glow',
  },
  {
    id: 'indie_fade',
    ko: '인디 매트',
    en: 'Indie Matte',
    descKo: '들뜬 블랙 · 차분한 페이드 감성',
    descEn: 'Lifted matte blacks & mellow fade',
  },
  {
    id: 'cinematic_night',
    ko: '시네마 야경',
    en: 'Cinema Night',
    descKo: '틸 암부 · 앰버 명부 · 깊은 대비',
    descEn: 'Teal shadows, amber highlights & punch',
  },
  {
    id: 'noir',
    ko: '모노크롬',
    en: 'Noir B&W',
    descKo: '고대비 실버 젤라틴 흑백 톤',
    descEn: 'High-contrast silver monochrome',
  },
  {
    id: 'chart_duotone',
    ko: '차트 듀오톤',
    en: 'Chart Duotone',
    descKo: '선택 장르 시그니처 팔레트 색 분리',
    descEn: 'Mapped to selected genre chart palette',
  },
];

export interface PhotoEditionMeta {
  id: PhotoEdition;
  ko: string;
  en: string;
}

export const PHOTO_EDITION_OPTIONS: PhotoEditionMeta[] = [
  { id: 'full', ko: '전면 (Full)', en: 'Full Bleed' },
  { id: 'framed', ko: '블러 액자', en: 'Framed Sleeve' },
  { id: 'gallery', ko: '갤러리 보더', en: 'Gallery Border' },
  { id: 'polaroid', ko: '폴라로이드', en: 'Polaroid' },
  { id: 'film_strip', ko: '35mm 필름', en: '35mm Film' },
  { id: 'poster_split', ko: '매거진 스플릿', en: 'Editorial Split' },
];

export interface PhotoTypoStyleMeta {
  id: PhotoTypoStyle;
  ko: string;
  en: string;
}

export const PHOTO_TYPO_OPTIONS: PhotoTypoStyleMeta[] = [
  { id: 'editorial', ko: '에디토리얼', en: 'Editorial' },
  { id: 'modern', ko: '모던 볼드', en: 'Modern Bold' },
  { id: 'minimal', ko: '미니멀', en: 'Minimal' },
  { id: 'gallery', ko: '갤러리 캡션', en: 'Gallery' },
  { id: 'none', ko: '텍스트 없음', en: 'No Text' },
];

export interface CropRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

export interface ResolutionAudit {
  tier: 'optimal' | 'good' | 'low';
  cropPx: number;
  labelKo: string;
  labelEn: string;
  noteKo: string;
  noteEn: string;
}

export interface CoverTextWarning {
  token: string;
  reasonKo: string;
  reasonEn: string;
}

export interface PhotoRenderOptions {
  preset: PhotoGradePreset;
  edition: PhotoEdition;
  gradeStrength: number; // 0..1
  grainAmount: number; // 0..1
  zoom: number; // 1..2.5
  panX: number; // -1..1
  panY: number; // -1..1
  typoStyle: PhotoTypoStyle;
  typoColor: PhotoTypoColor;
  typoPosition: PhotoTypoPosition;
  autoScrim: boolean;
  title: string;
  artist: string;
  showExplicit: boolean;
  palette: string[];
  galleryDark?: boolean;
  applyExportSharpen?: boolean;
  // Upgraded studio controls (optional for backward compatibility)
  autoTone?: boolean;
  exposure?: number; // -0.4..0.4
  contrast?: number; // -0.3..0.4
  warmth?: number; // -0.4..0.4
  vignette?: number; // 0..1
  texture?: PhotoTextureOverlay;
  fontFamily?: PhotoFontFamily;
  fontScale?: number; // 0.7..1.5
  letterSpacing?: number; // 0..0.22 (em ratio)
  textOffsetX?: number; // -0.88..0.88 normalized
  textOffsetY?: number; // -0.88..0.88 normalized
  mainTextEffect?: PhotoTextEffect;
  flipX?: boolean;
  rotationDeg?: 0 | 90 | 180 | 270;
  softFocus?: number; // 0..1
  rgbSplit?: number; // 0..1
  extraTexts?: PhotoTextLayer[];
  stickers?: PhotoStickerLayer[];
  strokes?: PhotoPenStroke[];
  rawOriginalPreview?: boolean;
  previewOverlay?: PhotoPreviewOverlay; // Preview-only! Never pass on export.
}

export interface PhotoRenderReport {
  contrastRatio: number;
  passesContrast: boolean;
  resolvedTextColor: '#ffffff' | '#111114';
}

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return v < min ? min : v > max ? max : v;
}

export function hexToRgb(hex: string | undefined, fallback: [number, number, number]): [number, number, number] {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

/**
 * Compute clamped square crop rectangle inside an arbitrary aspect-ratio photo.
 */
export function computeCoverCropRect(
  imgWidth: number,
  imgHeight: number,
  zoom = 1,
  panX = 0,
  panY = 0,
): CropRect {
  const w = Math.max(1, Number(imgWidth) || 1);
  const h = Math.max(1, Number(imgHeight) || 1);
  const z = clamp(zoom, 1, 2.5);
  const baseSide = Math.min(w, h);
  const side = Math.max(1, baseSide / z);

  const maxShiftX = Math.max(0, (w - side) / 2);
  const maxShiftY = Math.max(0, (h - side) / 2);
  const px = clamp(panX, -1, 1);
  const py = clamp(panY, -1, 1);

  const centerX = w / 2 + px * maxShiftX;
  const centerY = h / 2 + py * maxShiftY;
  const sx = clamp(centerX - side / 2, 0, Math.max(0, w - side));
  const sy = clamp(centerY - side / 2, 0, Math.max(0, h - side));

  return {
    sx: Math.round(sx),
    sy: Math.round(sy),
    sw: Math.round(side),
    sh: Math.round(side),
  };
}

export function assessPhotoResolution(cropPx: number): ResolutionAudit {
  const px = Math.max(0, Math.round(Number(cropPx) || 0));
  if (px >= 1800) {
    return {
      tier: 'optimal',
      cropPx: px,
      labelKo: `고화질 최적 (${px}px)`,
      labelEn: `Optimal (${px}px)`,
      noteKo: '3000×3000 유통사 제출 규격에 선명하게 대응됩니다.',
      noteEn: 'Crisp quality for 3000×3000 distributor delivery.',
    };
  }
  if (px >= 1000) {
    return {
      tier: 'good',
      cropPx: px,
      labelKo: `양호 (${px}px · 자동 샤프닝)`,
      labelEn: `Good (${px}px · Auto Sharpen)`,
      noteKo: '저장 시 2단계 보간과 미세 샤프닝을 자동 적용합니다.',
      noteEn: 'Applies gentle unsharp mask on 3000px export.',
    };
  }
  return {
    tier: 'low',
    cropPx: px,
    labelKo: `저해상도 주의 (${px}px)`,
    labelEn: `Low Res (${px}px)`,
    noteKo: '크롭 영역이 작아 3000px 확대 시 흐릴 수 있어요. 줌을 줄이거나 원본 사진을 권장합니다.',
    noteEn: 'Small crop may soften at 3000px. Zoom out or pick a higher-res photo.',
  };
}

const BANNED_COVER_PATTERNS: Array<{
  regex: RegExp;
  reasonKo: string;
  reasonEn: string;
}> = [
  {
    regex: /@[a-zA-Z0-9._-]{2,}/g,
    reasonKo: 'SNS 아이디(@) 표기는 유통사 반려 사유(COV-02)입니다.',
    reasonEn: 'Social handles (@) may cause distributor rejection (COV-02).',
  },
  {
    regex: /(?:https?:\/\/|www\.)\S+|\b[a-zA-Z0-9-]+\.(?:com|kr|net|io|co|org)\b/gi,
    reasonKo: '웹사이트 URL 표기는 유통사 반려 사유(COV-02)입니다.',
    reasonEn: 'Website URLs may cause distributor rejection (COV-02).',
  },
  {
    regex: /\b(?:spotify|apple\s*music|melon|genie|bugs|flo|youtube|soundcloud|tiktok|instagram)\b/gi,
    reasonKo: '스트리밍/SNS 플랫폼 명칭은 커버에 기재할 수 없습니다.',
    reasonEn: 'Streaming or social brand names are disallowed on cover art.',
  },
  {
    regex: /\b(?:official|new\s*single|mp3|wav|flac|exclusive|limited\s*edition|qr\s*code?)\b/gi,
    reasonKo: '홍보·포맷·QR 문구는 커버 심의에서 반려될 수 있습니다.',
    reasonEn: 'Promotional, audio format, or QR text can fail store review.',
  },
];

export function checkDistributorCoverText(
  title: string,
  artist: string,
  extraTexts: string[] = [],
): CoverTextWarning[] {
  const combined = [title, artist, ...extraTexts]
    .map((s) => String(s || ''))
    .join(' ')
    .trim();
  if (!combined) return [];
  const warnings: CoverTextWarning[] = [];
  const seen = new Set<string>();

  for (const rule of BANNED_COVER_PATTERNS) {
    const matches = combined.match(rule.regex);
    if (!matches) continue;
    for (const raw of matches) {
      const key = raw.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      warnings.push({
        token: raw,
        reasonKo: rule.reasonKo,
        reasonEn: rule.reasonEn,
      });
    }
  }
  return warnings;
}

function linearizeChannel(c255: number): number {
  const c = clamp(c255 / 255, 0, 1);
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

export function computeRelativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b);
}

export function computeWcagContrastRatio(
  rgbA: [number, number, number],
  rgbB: [number, number, number],
): number {
  const l1 = computeRelativeLuminance(rgbA[0], rgbA[1], rgbA[2]);
  const l2 = computeRelativeLuminance(rgbB[0], rgbB[1], rgbB[2]);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
}

function buildToneLut(
  curveFn: (x: number) => number,
): Uint8Array {
  const lut = new Uint8Array(256);
  for (let i = 0; i < 256; i += 1) {
    lut[i] = Math.round(clamp(curveFn(i / 255), 0, 1) * 255);
  }
  return lut;
}

const S_CURVE = (x: number, amount: number): number => {
  const smooth = x * x * (3 - 2 * x);
  return x + (smooth - x) * amount;
};

const LUT_FILM35 = buildToneLut((x) => {
  const curved = S_CURVE(x, 0.42);
  // Subtle film black lift and soft highlight rolloff
  return 0.032 + curved * 0.925;
});

const LUT_INDIE_FADE = buildToneLut((x) => {
  const curved = S_CURVE(x, 0.24);
  return 0.068 + curved * 0.855;
});

const LUT_CINEMA_NIGHT = buildToneLut((x) => {
  const curved = S_CURVE(x, 0.72);
  return Math.pow(curved, 1.06) * 0.96;
});

const LUT_NOIR = buildToneLut((x) => {
  const curved = S_CURVE(x, 0.82);
  return 0.02 + curved * 0.95;
});

const LUT_DUOTONE = buildToneLut((x) => S_CURVE(x, 0.78));

/**
 * In-place fast pixel color grading using precomputed 256-entry tone LUTs
 * and luminance-weighted 3-tone split toning.
 */
export function applyPixelColorGrading(
  data: Uint8ClampedArray,
  preset: PhotoGradePreset,
  palette: string[] = [],
  strength = 0.85,
): void {
  const s = clamp(strength, 0, 1);
  if (preset === 'clean' || s <= 0.001) return;

  if (preset === 'noir') {
    for (let i = 0; i < data.length; i += 4) {
      const r0 = data[i];
      const g0 = data[i + 1];
      const b0 = data[i + 2];
      const lum = Math.round(clamp(0.299 * r0 + 0.587 * g0 + 0.114 * b0, 0, 255));
      const v = LUT_NOIR[lum];
      data[i] = Math.round(r0 + (v - r0) * s);
      data[i + 1] = Math.round(g0 + (v - g0) * s);
      data[i + 2] = Math.round(b0 + (v - b0) * s);
    }
    return;
  }

  if (preset === 'chart_duotone') {
    const c0 = hexToRgb(palette[0], [20, 32, 62]);
    const c1 = hexToRgb(palette[1] || palette[2], [116, 232, 186]);
    const shR = c0[0] * 0.24;
    const shG = c0[1] * 0.24;
    const shB = c0[2] * 0.3;
    const hiR = Math.min(255, c1[0] * 0.64 + 92);
    const hiG = Math.min(255, c1[1] * 0.64 + 92);
    const hiB = Math.min(255, c1[2] * 0.64 + 92);

    for (let i = 0; i < data.length; i += 4) {
      const r0 = data[i];
      const g0 = data[i + 1];
      const b0 = data[i + 2];
      const lum = Math.round(clamp(0.299 * r0 + 0.587 * g0 + 0.114 * b0, 0, 255));
      const t = LUT_DUOTONE[lum] / 255;
      const r1 = shR + (hiR - shR) * t;
      const g1 = shG + (hiG - shG) * t;
      const b1 = shB + (hiB - shB) * t;
      data[i] = Math.round(clamp(r0 + (r1 - r0) * s, 0, 255));
      data[i + 1] = Math.round(clamp(g0 + (g1 - g0) * s, 0, 255));
      data[i + 2] = Math.round(clamp(b0 + (b1 - b0) * s, 0, 255));
    }
    return;
  }

  let lut = LUT_FILM35;
  let shTint: [number, number, number] = [-6, 3, 12];
  let hiTint: [number, number, number] = [14, 6, -10];
  let sat = 1.04;

  if (preset === 'indie_fade') {
    lut = LUT_INDIE_FADE;
    shTint = [6, 4, 14];
    hiTint = [12, 5, -8];
    sat = 0.86;
  } else if (preset === 'cinematic_night') {
    lut = LUT_CINEMA_NIGHT;
    shTint = [-16, 6, 20];
    hiTint = [20, 8, -14];
    sat = 1.08;
  }

  for (let i = 0; i < data.length; i += 4) {
    const r0 = data[i];
    const g0 = data[i + 1];
    const b0 = data[i + 2];

    let r = lut[r0];
    let g = lut[g0];
    let b = lut[b0];

    const lumN = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const shW = (1 - lumN) * (1 - lumN);
    const hiW = lumN * lumN;

    // Gentle luminance-weighted saturation control
    const gray = lumN * 255;
    r = gray + (r - gray) * sat + shTint[0] * shW + hiTint[0] * hiW;
    g = gray + (g - gray) * sat + shTint[1] * shW + hiTint[1] * hiW;
    b = gray + (b - gray) * sat + shTint[2] * shW + hiTint[2] * hiW;

    data[i] = Math.round(clamp(r0 + (r - r0) * s, 0, 255));
    data[i + 1] = Math.round(clamp(g0 + (g - g0) * s, 0, 255));
    data[i + 2] = Math.round(clamp(b0 + (b - b0) * s, 0, 255));
  }
}

/**
 * Gentle histogram-based Auto Tone + exposure / contrast / warmth adjustments.
 * Mutates RGBA buffer in-place while strictly keeping channels inside 0..255 and alpha intact.
 */
export function applyAutoToneAndAdjustments(
  data: Uint8ClampedArray,
  opts: {
    autoTone?: boolean;
    exposure?: number;
    contrast?: number;
    warmth?: number;
  },
): void {
  const autoTone = Boolean(opts.autoTone);
  const exposure = clamp(opts.exposure ?? 0, -0.4, 0.4);
  const contrast = clamp(opts.contrast ?? 0, -0.3, 0.4);
  const warmth = clamp(opts.warmth ?? 0, -0.4, 0.4);

  const hasManual = Math.abs(exposure) > 0.002 || Math.abs(contrast) > 0.002 || Math.abs(warmth) > 0.002;
  if (!autoTone && !hasManual) return;

  let low = 0;
  let high = 255;
  let gamma = 1;
  if (autoTone && data.length >= 4) {
    const hist = new Uint32Array(256);
    const totalPixels = Math.floor(data.length / 4);
    const stride = totalPixels > 25000 ? Math.max(1, Math.floor(totalPixels / 16000)) : 1;
    let counted = 0;
    let lumSum = 0;
    for (let px = 0; px < totalPixels; px += stride) {
      const i = px * 4;
      const lum = Math.round(clamp(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2], 0, 255));
      hist[lum] += 1;
      lumSum += lum;
      counted += 1;
    }
    if (counted > 0) {
      const lowTarget = counted * 0.02;
      const highTarget = counted * 0.98;
      let acc = 0;
      for (let b = 0; b < 256; b += 1) {
        acc += hist[b];
        if (acc >= lowTarget) {
          low = b;
          break;
        }
      }
      acc = 0;
      for (let b = 255; b >= 0; b -= 1) {
        acc += hist[b];
        if (counted - acc <= highTarget) {
          high = b;
          break;
        }
      }
      const meanNorm = clamp(lumSum / (counted * 255), 0.12, 0.88);
      // Gentle midtone pull toward ~0.48
      gamma = clamp(Math.log(0.48) / Math.log(meanNorm), 0.78, 1.24);
    }
  }

  const span = Math.max(32, high - low);
  const expGain = Math.pow(2, exposure * 1.4);
  const contrastFactor = 1 + contrast * 1.2;
  const rShift = warmth * 42;
  const bShift = -warmth * 42;

  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    if (autoTone && span < 235) {
      const rs = clamp(((r - low) / span) * 255, 0, 255);
      const gs = clamp(((g - low) / span) * 255, 0, 255);
      const bs = clamp(((b - low) / span) * 255, 0, 255);
      const rg = Math.pow(rs / 255, gamma) * 255;
      const gg = Math.pow(gs / 255, gamma) * 255;
      const bg = Math.pow(bs / 255, gamma) * 255;
      // 55% gentle blend to keep original character intact
      r = r + (rg - r) * 0.55;
      g = g + (gg - g) * 0.55;
      b = b + (bg - b) * 0.55;
    }

    if (hasManual) {
      r = (r * expGain - 128) * contrastFactor + 128 + rShift;
      g = (g * expGain - 128) * contrastFactor + 128;
      b = (b * expGain - 128) * contrastFactor + 128 + bShift;
    }

    data[i] = r < 0 ? 0 : r > 255 ? 255 : Math.round(r);
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : Math.round(g);
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : Math.round(b);
  }
}

/**
 * Convert pointer event coordinates inside a canvas bounding rect to clamped normalized 0..1 point.
 */
export function normalizeStrokePoint(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
  pressure = 0.5,
): PhotoPenPoint {
  const w = Math.max(1, Number(rect.width) || 1);
  const h = Math.max(1, Number(rect.height) || 1);
  const x = clamp((clientX - rect.left) / w, 0, 1);
  const y = clamp((clientY - rect.top) / h, 0, 1);
  const p = clamp(Number.isFinite(pressure) && pressure > 0 ? pressure : 0.5, 0.25, 1);
  return { x, y, p };
}

/**
 * Render vector strokes scaled to any canvas size (600px preview, 3000px export, 1080x1920 story).
 */
export function drawPenStrokesToCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  strokes: PhotoPenStroke[] | undefined,
): void {
  if (!strokes || strokes.length === 0) return;

  for (const stroke of strokes) {
    const pts = stroke.points;
    if (!pts || pts.length === 0) continue;
    const baseW = Math.max(1.5, stroke.size * size);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length === 1) {
      const px = pts[0].x * size;
      const py = pts[0].y * size;
      const r = Math.max(1, baseW * (0.45 + 0.35 * pts[0].p));
      if (stroke.brush === 'neon') {
        ctx.shadowColor = stroke.color;
        ctx.shadowBlur = baseW * 2.4;
      }
      ctx.fillStyle = stroke.color;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      if (stroke.brush === 'neon') {
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.88)';
        ctx.beginPath();
        ctx.arc(px, py, r * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
      continue;
    }

    if (stroke.brush === 'chalk') {
      // Deterministic textured stippled chalk/crayon dabs along interpolated segments
      let seed = 0;
      for (let k = 0; k < stroke.id.length; k += 1) {
        seed = (seed * 31 + stroke.id.charCodeAt(k)) % 2147483647;
      }
      if (seed <= 0) seed = 4242;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      ctx.fillStyle = stroke.color;
      for (let i = 1; i < pts.length; i += 1) {
        const a = pts[i - 1];
        const b = pts[i];
        const ax = a.x * size;
        const ay = a.y * size;
        const bx = b.x * size;
        const by = b.y * size;
        const dist = Math.hypot(bx - ax, by - ay);
        const steps = Math.max(2, Math.ceil(dist / Math.max(1.5, baseW * 0.35)));
        const widthHere = baseW * (0.72 + 0.52 * ((a.p + b.p) * 0.5));
        for (let s = 0; s <= steps; s += 1) {
          const t = s / steps;
          const cx = ax + (bx - ax) * t;
          const cy = ay + (by - ay) * t;
          for (let d = 0; d < 4; d += 1) {
            const ang = rand() * Math.PI * 2;
            const rad = rand() * widthHere * 0.52;
            const dabR = Math.max(0.7, widthHere * (0.14 + rand() * 0.2));
            ctx.globalAlpha = 0.24 + rand() * 0.42;
            ctx.beginPath();
            ctx.arc(cx + Math.cos(ang) * rad, cy + Math.sin(ang) * rad, dabR, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      ctx.restore();
      continue;
    }

    const traceSmoothPath = () => {
      ctx.beginPath();
      ctx.moveTo(pts[0].x * size, pts[0].y * size);
      if (pts.length === 2) {
        ctx.lineTo(pts[1].x * size, pts[1].y * size);
        return;
      }
      for (let i = 1; i < pts.length - 1; i += 1) {
        const mx = ((pts[i].x + pts[i + 1].x) * 0.5) * size;
        const my = ((pts[i].y + pts[i + 1].y) * 0.5) * size;
        ctx.quadraticCurveTo(pts[i].x * size, pts[i].y * size, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x * size, last.y * size);
    };

    if (stroke.brush === 'neon') {
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = baseW * 1.15;
      ctx.shadowColor = stroke.color;
      ctx.shadowBlur = baseW * 2.4;
      traceSmoothPath();
      ctx.stroke();

      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(255,255,255,0.9)';
      ctx.lineWidth = Math.max(1, baseW * 0.42);
      traceSmoothPath();
      ctx.stroke();
      ctx.restore();
      continue;
    }

    // Default 'marker': variable pressure quadratic Bézier segments
    ctx.strokeStyle = stroke.color;
    for (let i = 1; i < pts.length; i += 1) {
      const p0 = i === 1 ? pts[0] : {
        x: (pts[i - 2].x + pts[i - 1].x) * 0.5,
        y: (pts[i - 2].y + pts[i - 1].y) * 0.5,
        p: pts[i - 1].p,
      };
      const cp = pts[i - 1];
      const p1 = i === pts.length - 1 ? pts[i] : {
        x: (pts[i - 1].x + pts[i].x) * 0.5,
        y: (pts[i - 1].y + pts[i].y) * 0.5,
        p: pts[i].p,
      };
      ctx.lineWidth = Math.max(1.2, baseW * (0.65 + 0.55 * cp.p));
      ctx.beginPath();
      ctx.moveTo(p0.x * size, p0.y * size);
      ctx.quadraticCurveTo(cp.x * size, cp.y * size, p1.x * size, p1.y * size);
      ctx.stroke();
    }
    ctx.restore();
  }
}

let _cachedPaperTile: HTMLCanvasElement | null = null;
function getPaperTextureTile(): HTMLCanvasElement {
  if (_cachedPaperTile) return _cachedPaperTile;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const pctx = c.getContext('2d');
  if (pctx) {
    pctx.fillStyle = '#ece8df';
    pctx.fillRect(0, 0, 256, 256);
    let seed = 7331;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    // Subtle organic fiber strokes
    for (let i = 0; i < 420; i += 1) {
      const x = rand() * 256;
      const y = rand() * 256;
      const len = 4 + rand() * 14;
      const ang = (rand() - 0.5) * 0.6 + (i % 2 === 0 ? 0 : Math.PI / 2);
      pctx.strokeStyle = rand() > 0.5 ? 'rgba(90,78,62,0.08)' : 'rgba(255,252,245,0.16)';
      pctx.lineWidth = 0.6 + rand() * 0.8;
      pctx.beginPath();
      pctx.moveTo(x, y);
      pctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
      pctx.stroke();
    }
    // Fine speckles
    for (let i = 0; i < 900; i += 1) {
      const x = rand() * 256;
      const y = rand() * 256;
      pctx.fillStyle = rand() > 0.45 ? 'rgba(55,48,40,0.06)' : 'rgba(255,255,255,0.1)';
      pctx.fillRect(x, y, 1 + rand(), 1 + rand());
    }
  }
  _cachedPaperTile = c;
  return c;
}

/**
 * Procedural zero-asset analog album sleeve textures (vinyl paper ring wear, light leak, CD jewel case).
 */
export function drawProceduralAlbumTexture(
  ctx: CanvasRenderingContext2D,
  size: number,
  texture: PhotoTextureOverlay | undefined,
): void {
  if (!texture || texture === 'none') return;
  ctx.save();

  if (texture === 'vinyl_paper') {
    const pattern = ctx.createPattern(getPaperTextureTile(), 'repeat');
    if (pattern) {
      ctx.save();
      ctx.globalCompositeOperation = 'soft-light';
      ctx.globalAlpha = 0.42;
      const sc = Math.max(1, size / 700);
      ctx.scale(sc, sc);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, size / sc, size / sc);
      ctx.restore();
    }
    // Subtle authentic LP ring-wear highlight
    ctx.globalCompositeOperation = 'screen';
    const ring = ctx.createRadialGradient(
      size * 0.5,
      size * 0.5,
      size * 0.415,
      size * 0.5,
      size * 0.5,
      size * 0.485,
    );
    ring.addColorStop(0, 'rgba(255,248,236,0)');
    ring.addColorStop(0.5, 'rgba(255,248,236,0.13)');
    ring.addColorStop(1, 'rgba(255,248,236,0)');
    ctx.fillStyle = ring;
    ctx.fillRect(0, 0, size, size);
  } else if (texture === 'light_leak') {
    ctx.globalCompositeOperation = 'screen';
    const leftLeak = ctx.createRadialGradient(
      size * 0.04,
      size * 0.28,
      size * 0.02,
      size * 0.08,
      size * 0.34,
      size * 0.62,
    );
    leftLeak.addColorStop(0, 'rgba(255,148,72,0.42)');
    leftLeak.addColorStop(0.42, 'rgba(255,92,98,0.22)');
    leftLeak.addColorStop(1, 'rgba(255,80,80,0)');
    ctx.fillStyle = leftLeak;
    ctx.fillRect(0, 0, size, size);

    const rightLeak = ctx.createLinearGradient(size, 0, size * 0.48, size * 0.85);
    rightLeak.addColorStop(0, 'rgba(255,190,110,0.28)');
    rightLeak.addColorStop(0.4, 'rgba(244,114,182,0.14)');
    rightLeak.addColorStop(1, 'rgba(255,190,110,0)');
    ctx.fillStyle = rightLeak;
    ctx.fillRect(0, 0, size, size);
  } else if (texture === 'jewel_case') {
    // Left plastic tray spine bevel & hinge creases
    const spineX = size * 0.082;
    const trayShade = ctx.createLinearGradient(0, 0, spineX * 1.35, 0);
    trayShade.addColorStop(0, 'rgba(255,255,255,0.16)');
    trayShade.addColorStop(0.32, 'rgba(0,0,0,0.22)');
    trayShade.addColorStop(0.68, 'rgba(255,255,255,0.18)');
    trayShade.addColorStop(0.78, 'rgba(0,0,0,0.28)');
    trayShade.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = trayShade;
    ctx.fillRect(0, 0, spineX * 1.35, size);

    // Subtle vertical spine ribs
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, size * 0.0018);
    ctx.beginPath();
    ctx.moveTo(spineX, 0);
    ctx.lineTo(spineX, size);
    ctx.stroke();

    // Diagonal glossy acrylic sheen
    ctx.globalCompositeOperation = 'screen';
    const sheen = ctx.createLinearGradient(size * 0.15, 0, size, size * 0.85);
    sheen.addColorStop(0, 'rgba(255,255,255,0)');
    sheen.addColorStop(0.38, 'rgba(255,255,255,0.03)');
    sheen.addColorStop(0.49, 'rgba(255,255,255,0.16)');
    sheen.addColorStop(0.56, 'rgba(255,255,255,0.04)');
    sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, size, size);

    // Top/bottom faint plastic edge gleam
    const edge = ctx.createLinearGradient(0, 0, 0, size);
    edge.addColorStop(0, 'rgba(255,255,255,0.12)');
    edge.addColorStop(0.03, 'rgba(255,255,255,0)');
    edge.addColorStop(0.97, 'rgba(255,255,255,0)');
    edge.addColorStop(1, 'rgba(255,255,255,0.09)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, size, size);
  }

  ctx.restore();
}

/**
 * Lightweight 3×3 unsharp mask to crisp up modest upscales on final 3000px export.
 */
export function applyMildUnsharpMask(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount = 0.28,
): void {
  if (width < 3 || height < 3 || amount <= 0) return;
  const copy = new Uint8ClampedArray(data);
  const rowStride = width * 4;
  for (let y = 1; y < height - 1; y += 1) {
    const rowOff = y * rowStride;
    for (let x = 1; x < width - 1; x += 1) {
      const i = rowOff + x * 4;
      for (let ch = 0; ch < 3; ch += 1) {
        const center = copy[i + ch];
        const avg =
          (copy[i - 4 + ch] + copy[i + 4 + ch] + copy[i - rowStride + ch] + copy[i + rowStride + ch]) *
          0.25;
        const sharpened = center + (center - avg) * amount;
        data[i + ch] = sharpened < 0 ? 0 : sharpened > 255 ? 255 : Math.round(sharpened);
      }
    }
  }
}

/**
 * Standard IPTC/XMP metadata for user-owned photography covers.
 * Strictly never emits `trainedAlgorithmicMedia` so stores do not mislabel real photos as AI art.
 */
export function buildHumanPhotoXmpPacket(edited: boolean): string {
  const digitalSourceType = edited
    ? 'http://cv.iptc.org/newscodes/digitalsourcetype/humanEdits'
    : 'http://cv.iptc.org/newscodes/digitalsourcetype/digitalCapture';
  const desc = edited
    ? 'Edited by artist from original photograph (KKIRI Album Cover Studio)'
    : 'Original photograph cover artwork (KKIRI Album Cover Studio)';
  return (
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" ' +
    'xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ' +
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    `<Iptc4xmpExt:DigitalSourceType>${digitalSourceType}</Iptc4xmpExt:DigitalSourceType>` +
    '<xmp:CreatorTool>KKIRI Album Cover Studio</xmp:CreatorTool>' +
    `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${desc}</rdf:li></rdf:Alt></dc:description>` +
    '</rdf:Description>' +
    '</rdf:RDF>' +
    '</x:xmpmeta>' +
    '<?xpacket end="w"?>'
  );
}

/**
 * Standard IPTC/XMP metadata for AI-origin artwork subsequently edited by the artist
 * inside Cover Editor (text, lookbooks, handwriting strokes).
 */
export function buildAiCompositeXmpPacket(): string {
  const digitalSourceType =
    'http://cv.iptc.org/newscodes/digitalsourcetype/compositeWithTrainedAlgorithmicMedia';
  const desc =
    'AI-generated artwork edited by artist (KKIRI Cover Editor)';
  return (
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" ' +
    'xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ' +
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    `<Iptc4xmpExt:DigitalSourceType>${digitalSourceType}</Iptc4xmpExt:DigitalSourceType>` +
    '<xmp:CreatorTool>KKIRI Cover Editor</xmp:CreatorTool>' +
    `<dc:description><rdf:Alt><rdf:li xml:lang="x-default">${desc}</rdf:li></rdf:Alt></dc:description>` +
    '</rdf:Description>' +
    '</rdf:RDF>' +
    '</x:xmpmeta>' +
    '<?xpacket end="w"?>'
  );
}

let _crcTable: Uint32Array | null = null;
function getCrcTable(): Uint32Array {
  if (_crcTable) return _crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  _crcTable = table;
  return table;
}

function crc32(bytes: Uint8Array): number {
  const table = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

export async function injectPngXmpPacket(pngBlob: Blob, xmpXml: string): Promise<Blob> {
  try {
    const buf = new Uint8Array(await pngBlob.arrayBuffer());
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (buf.length < 33 || sig.some((b, i) => buf[i] !== b)) return pngBlob;
    const isIhdr = buf[12] === 0x49 && buf[13] === 0x48 && buf[14] === 0x44 && buf[15] === 0x52;
    if (!isIhdr) return pngBlob;

    const enc = new TextEncoder();
    const keyword = enc.encode('XML:com.adobe.xmp');
    const xmpBytes = enc.encode(xmpXml);
    const chunkData = new Uint8Array(keyword.length + 5 + xmpBytes.length);
    chunkData.set(keyword, 0);
    let pos = keyword.length;
    chunkData[pos++] = 0;
    chunkData[pos++] = 0;
    chunkData[pos++] = 0;
    chunkData[pos++] = 0;
    chunkData[pos++] = 0;
    chunkData.set(xmpBytes, pos);

    const typeAndData = new Uint8Array(4 + chunkData.length);
    typeAndData.set([0x69, 0x54, 0x58, 0x74], 0); // 'iTXt'
    typeAndData.set(chunkData, 4);

    const fullChunk = new Uint8Array(4 + typeAndData.length + 4);
    const dv = new DataView(fullChunk.buffer);
    dv.setUint32(0, chunkData.length, false);
    fullChunk.set(typeAndData, 4);
    dv.setUint32(4 + typeAndData.length, crc32(typeAndData), false);

    return new Blob([buf.subarray(0, 33), fullChunk, buf.subarray(33)], { type: 'image/png' });
  } catch {
    return pngBlob;
  }
}

/**
 * Injects an Adobe XMP APP1 segment immediately after the JPEG SOI marker (0xFF 0xD8).
 * Segment format: 0xFF 0xE1 + 2-byte big-endian length + "http://ns.adobe.com/xap/1.0/\0" + UTF-8 XML.
 * Returns the original blob unchanged if it is not a valid JPEG or the segment exceeds 65535 bytes.
 */
export async function injectJpegXmpPacket(jpegBlob: Blob, xmpXml: string): Promise<Blob> {
  try {
    const buf = new Uint8Array(await jpegBlob.arrayBuffer());
    if (buf.length < 2 || buf[0] !== 0xff || buf[1] !== 0xd8) {
      return jpegBlob;
    }

    const enc = new TextEncoder();
    const nsBytes = enc.encode('http://ns.adobe.com/xap/1.0/\0');
    const xmpBytes = enc.encode(xmpXml);
    const payloadLength = nsBytes.length + xmpBytes.length;
    const segLen = 2 + payloadLength;
    if (segLen > 65535) {
      return jpegBlob;
    }

    const segment = new Uint8Array(4 + payloadLength);
    segment[0] = 0xff;
    segment[1] = 0xe1;
    segment[2] = (segLen >> 8) & 0xff;
    segment[3] = segLen & 0xff;
    segment.set(nsBytes, 4);
    segment.set(xmpBytes, 4 + nsBytes.length);

    return new Blob([buf.subarray(0, 2), segment, buf.subarray(2)], { type: 'image/jpeg' });
  } catch {
    return jpegBlob;
  }
}

export function exportCoverJpgUnderLimit(
  canvas: HTMLCanvasElement,
  maxBytes = 10 * 1024 * 1024,
): Promise<{ blob: Blob; quality: number }> {
  const qualities = [0.94, 0.9, 0.86, 0.8, 0.72];
  return new Promise((resolve, reject) => {
    const tryIdx = (idx: number) => {
      const q = qualities[idx];
      canvas.toBlob(
        (blob) => {
          if (!blob) {
            reject(new Error('Failed to encode JPG cover'));
            return;
          }
          if (blob.size <= maxBytes || idx >= qualities.length - 1) {
            resolve({ blob, quality: q });
            return;
          }
          tryIdx(idx + 1);
        },
        'image/jpeg',
        q,
      );
    };
    tryIdx(0);
  });
}

export async function loadOrientedPhoto(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  cleanup: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bmp,
        width: bmp.width,
        height: bmp.height,
        cleanup: () => {
          try {
            bmp.close();
          } catch {
            // ignore
          }
        },
      };
    } catch {
      // Fallback to <img> element for older browsers / HEIC quirks
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('이미지를 불러올 수 없습니다. JPG/PNG/WebP 파일을 선택해 주세요.'));
      el.src = url;
    });
    return {
      source: img,
      width: img.naturalWidth || img.width,
      height: img.naturalHeight || img.height,
      cleanup: () => URL.revokeObjectURL(url),
    };
  } catch (err) {
    URL.revokeObjectURL(url);
    throw err;
  }
}

let _cachedGrainTile: HTMLCanvasElement | null = null;
function getGrainTile(): HTMLCanvasElement {
  if (_cachedGrainTile) return _cachedGrainTile;
  const c = document.createElement('canvas');
  c.width = 160;
  c.height = 160;
  const gctx = c.getContext('2d');
  if (gctx) {
    const img = gctx.createImageData(160, 160);
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    for (let i = 0; i < img.data.length; i += 4) {
      const n = Math.round(128 + (rand() - 0.5) * 92);
      img.data[i] = n;
      img.data[i + 1] = n;
      img.data[i + 2] = n;
      img.data[i + 3] = 255;
    }
    gctx.putImageData(img, 0, 0);
  }
  _cachedGrainTile = c;
  return c;
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines = 2,
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  if (words.length <= 1) return [text];
  const lines: string[] = [];
  let current = '';
  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = w;
      if (lines.length === maxLines - 1) break;
    }
  }
  if (current) lines.push(current);
  return lines.slice(0, maxLines);
}

function drawParentalBadge(ctx: CanvasRenderingContext2D, size: number, padX: number, bottomY: number): void {
  const w = Math.round(size * 0.195);
  const h = Math.round(w * 0.62);
  const x = size - padX - w;
  const y = bottomY - h;

  ctx.save();
  ctx.fillStyle = '#09090b';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5, size * 0.003);
  ctx.strokeRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);

  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(h * 0.2)}px "Pretendard", Arial, sans-serif`;
  ctx.fillText('PARENTAL', x + w / 2, y + h * 0.25);
  ctx.fillStyle = '#f4f4f5';
  ctx.fillRect(x + w * 0.06, y + h * 0.39, w * 0.88, h * 0.24);
  ctx.fillStyle = '#09090b';
  ctx.font = `900 ${Math.round(h * 0.19)}px "Pretendard", Arial, sans-serif`;
  ctx.fillText('ADVISORY', x + w / 2, y + h * 0.515);
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(h * 0.145)}px "Pretendard", Arial, sans-serif`;
  ctx.fillText('EXPLICIT CONTENT', x + w / 2, y + h * 0.79);
  ctx.restore();
}

function resolveFontSpec(
  fontFamily: PhotoFontFamily | undefined,
  typoStyle: PhotoTypoStyle,
  weightOverride?: number,
): string {
  if (!fontFamily || fontFamily === 'auto') {
    if (typoStyle === 'editorial' || typoStyle === 'gallery') {
      return '"Playfair Display", "Gowun Batang", "Noto Serif KR", Georgia, serif';
    }
    return '"Pretendard", -apple-system, sans-serif';
  }
  const found = PHOTO_FONT_OPTIONS.find((f) => f.id === fontFamily);
  void weightOverride;
  return found ? found.cssFamily : '"Pretendard", -apple-system, sans-serif';
}

/**
 * Magnetic snap helper for normalized canvas coordinates (e.g. snapping to 0.5 center).
 */
export function snapNormalizedCoord(
  val: number,
  center = 0.5,
  threshold = 0.02,
): { value: number; snapped: boolean } {
  if (!Number.isFinite(val)) return { value: center, snapped: true };
  if (Math.abs(val - center) <= threshold + 1e-9) {
    return { value: center, snapped: true };
  }
  return { value: val, snapped: false };
}

/**
 * Map UI pan direction back into un-rotated/un-flipped source photo space so dragging feels natural.
 */
export function mapPanToSourceSpace(
  panX: number,
  panY: number,
  rotationDeg: 0 | 90 | 180 | 270 = 0,
  flipX = false,
): [number, number] {
  const px1 = flipX ? -panX : panX;
  const py1 = panY;
  switch (rotationDeg) {
    case 90:
      return [py1, -px1];
    case 180:
      return [-px1, -py1];
    case 270:
      return [-py1, px1];
    default:
      return [px1, py1];
  }
}

/**
 * Subtle horizontal RGB chromatic aberration offset (Red shifted left, Blue shifted right).
 */
export function applyRgbSplitEffect(
  data: Uint8ClampedArray,
  width: number,
  height: number,
  amount: number,
): void {
  const a = clamp(amount, 0, 1);
  if (a <= 0.005 || width < 4 || height < 1) return;
  const dx = Math.max(1, Math.round(a * width * 0.012));
  const copy = new Uint8ClampedArray(data);
  const rowStride = width * 4;
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * rowStride;
    for (let x = 0; x < width; x += 1) {
      const rx = Math.max(0, Math.min(width - 1, x - dx));
      const bx = Math.max(0, Math.min(width - 1, x + dx));
      const dst = rowOff + x * 4;
      data[dst] = copy[rowOff + rx * 4];
      data[dst + 2] = copy[rowOff + bx * 4 + 2];
    }
  }
}

function drawCroppedTransformedSource(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  imgW: number,
  imgH: number,
  targetSize: number,
  opts: PhotoRenderOptions,
): { cropSw: number } {
  const rot = opts.rotationDeg ?? 0;
  const flipX = Boolean(opts.flipX);
  const [sPanX, sPanY] = mapPanToSourceSpace(opts.panX, opts.panY, rot, flipX);
  const crop = computeCoverCropRect(imgW, imgH, opts.zoom, sPanX, sPanY);

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (flipX || rot !== 0) {
    ctx.translate(targetSize / 2, targetSize / 2);
    if (flipX) ctx.scale(-1, 1);
    if (rot !== 0) ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(
      source,
      crop.sx,
      crop.sy,
      crop.sw,
      crop.sh,
      -targetSize / 2,
      -targetSize / 2,
      targetSize,
      targetSize,
    );
  } else {
    ctx.drawImage(source, crop.sx, crop.sy, crop.sw, crop.sh, 0, 0, targetSize, targetSize);
  }
  ctx.restore();
  return { cropSw: crop.sw };
}

function drawTrackedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSize: number,
  letterSpacingEm = 0,
  maxWidth?: number,
  effect: PhotoTextEffect = 'none',
  isLightText = true,
): void {
  const str = String(text || '');
  if (!str) return;
  const tracking = letterSpacingEm * fontSize;
  const chars = Array.from(str);
  const useTracking = Math.abs(tracking) >= 0.25;
  const widths = useTracking ? chars.map((ch) => ctx.measureText(ch).width) : [];
  const rawMeasured = useTracking
    ? widths.reduce((sum, w) => sum + w, 0) + tracking * Math.max(0, chars.length - 1)
    : ctx.measureText(str).width;
  const scaleX = maxWidth && rawMeasured > maxWidth ? maxWidth / rawMeasured : 1;
  const drawW = rawMeasured * scaleX;

  ctx.save();

  // Optional label-tape background pill
  if (effect === 'tape') {
    const padX = Math.max(4, fontSize * 0.34);
    const padY = Math.max(2, fontSize * 0.18);
    let left = x;
    if (ctx.textAlign === 'center') left = x - drawW / 2;
    else if (ctx.textAlign === 'right' || ctx.textAlign === 'end') left = x - drawW;
    let top = y - fontSize / 2;
    if (ctx.textBaseline === 'top') top = y;
    else if (ctx.textBaseline === 'bottom') top = y - fontSize;
    const prevShadowColor = ctx.shadowColor;
    const prevShadowBlur = ctx.shadowBlur;
    const prevFill = ctx.fillStyle;
    const prevAlpha = ctx.globalAlpha;
    ctx.shadowColor = 'transparent';
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.fillStyle = isLightText ? 'rgba(9,9,11,0.84)' : 'rgba(248,246,240,0.92)';
    const rx = left - padX;
    const ry = top - padY;
    const rw = drawW + padX * 2;
    const rh = fontSize + padY * 2;
    const rad = Math.max(2, fontSize * 0.12);
    ctx.beginPath();
    ctx.roundRect(rx, ry, rw, rh, rad);
    ctx.fill();
    ctx.fillStyle = prevFill;
    ctx.shadowColor = prevShadowColor;
    ctx.shadowBlur = prevShadowBlur;
    ctx.globalAlpha = prevAlpha;
  }

  const paintPass = (mode: 'fill' | 'stroke') => {
    if (!useTracking) {
      if (mode === 'stroke') {
        if (maxWidth !== undefined) ctx.strokeText(str, x, y, maxWidth);
        else ctx.strokeText(str, x, y);
      } else if (maxWidth !== undefined) {
        ctx.fillText(str, x, y, maxWidth);
      } else {
        ctx.fillText(str, x, y);
      }
      return;
    }

    ctx.save();
    ctx.translate(x, y);
    if (scaleX < 1) ctx.scale(scaleX, 1);

    const align = ctx.textAlign;
    let cursor = 0;
    if (align === 'center') cursor = -rawMeasured / 2;
    else if (align === 'right' || align === 'end') cursor = -rawMeasured;

    const prevAlign = ctx.textAlign;
    ctx.textAlign = 'left';
    for (let i = 0; i < chars.length; i += 1) {
      if (mode === 'stroke') ctx.strokeText(chars[i], cursor, 0);
      else ctx.fillText(chars[i], cursor, 0);
      cursor += widths[i] + tracking;
    }
    ctx.textAlign = prevAlign;
    ctx.restore();
  };

  if (effect === 'outline') {
    ctx.strokeStyle = isLightText ? '#09090b' : '#ffffff';
    ctx.lineWidth = Math.max(2, fontSize * 0.11);
    ctx.lineJoin = 'round';
    ctx.miterLimit = 2;
    paintPass('stroke');
  } else if (effect === 'neon') {
    const col = typeof ctx.fillStyle === 'string' ? ctx.fillStyle : '#ffffff';
    ctx.shadowColor = col;
    ctx.shadowBlur = Math.max(10, fontSize * 0.34);
    paintPass('fill');
    ctx.shadowBlur = Math.max(4, fontSize * 0.14);
    paintPass('fill');
    ctx.restore();
    return;
  }

  paintPass('fill');
  ctx.restore();
}

function renderGradedCropCanvas(
  source: CanvasImageSource,
  imgW: number,
  imgH: number,
  targetSize: number,
  opts: PhotoRenderOptions,
): HTMLCanvasElement {
  const hasToneOps =
    Boolean(opts.autoTone) ||
    Math.abs(opts.exposure ?? 0) > 0.002 ||
    Math.abs(opts.contrast ?? 0) > 0.002 ||
    Math.abs(opts.warmth ?? 0) > 0.002;
  const needGrade = opts.preset !== 'clean' && opts.gradeStrength > 0.001;
  const needRgbSplit = (opts.rgbSplit ?? 0) > 0.005;
  const workSize = Math.min(targetSize, !needGrade && !hasToneOps && !needRgbSplit ? targetSize : 1500);
  const off = document.createElement('canvas');
  off.width = workSize;
  off.height = workSize;
  const octx = off.getContext('2d', { willReadFrequently: true });
  if (!octx) return off;

  const { cropSw } = drawCroppedTransformedSource(octx, source, imgW, imgH, workSize, opts);

  const needSharpen = Boolean(opts.applyExportSharpen && cropSw < 2200 && workSize >= 1000);
  if (hasToneOps || needGrade || needRgbSplit || needSharpen) {
    const imgData = octx.getImageData(0, 0, workSize, workSize);
    if (hasToneOps) {
      applyAutoToneAndAdjustments(imgData.data, {
        autoTone: opts.autoTone,
        exposure: opts.exposure,
        contrast: opts.contrast,
        warmth: opts.warmth,
      });
    }
    if (needGrade) {
      applyPixelColorGrading(imgData.data, opts.preset, opts.palette, opts.gradeStrength);
    }
    if (needRgbSplit) {
      applyRgbSplitEffect(imgData.data, workSize, workSize, opts.rgbSplit ?? 0);
    }
    if (needSharpen) {
      applyMildUnsharpMask(imgData.data, workSize, workSize, cropSw < 1200 ? 0.34 : 0.24);
    }
    octx.putImageData(imgData, 0, 0);
  }

  // Subtle 1/8-res halation / highlight bloom for analog & cinema presets
  if (
    opts.gradeStrength > 0.05 &&
    (opts.preset === 'film35' || opts.preset === 'cinematic_night' || opts.preset === 'indie_fade')
  ) {
    const bSize = Math.max(48, Math.round(workSize / 8));
    const bloom = document.createElement('canvas');
    bloom.width = bSize;
    bloom.height = bSize;
    const bctx = bloom.getContext('2d');
    if (bctx) {
      bctx.drawImage(off, 0, 0, bSize, bSize);
      const bData = bctx.getImageData(0, 0, bSize, bSize);
      const bd = bData.data;
      const warmShift = opts.preset === 'film35' ? 1.15 : opts.preset === 'cinematic_night' ? 1.08 : 1.05;
      for (let i = 0; i < bd.length; i += 4) {
        const lum = (0.299 * bd[i] + 0.587 * bd[i + 1] + 0.114 * bd[i + 2]) / 255;
        const mask = lum > 0.62 ? (lum - 0.62) / 0.38 : 0;
        bd[i] = Math.min(255, Math.round(bd[i] * mask * warmShift));
        bd[i + 1] = Math.min(255, Math.round(bd[i + 1] * mask));
        bd[i + 2] = Math.min(255, Math.round(bd[i + 2] * mask * 0.85));
      }
      bctx.putImageData(bData, 0, 0);

      octx.save();
      octx.globalCompositeOperation = 'screen';
      const bloomAlpha =
        (opts.preset === 'film35' ? 0.24 : opts.preset === 'cinematic_night' ? 0.2 : 0.14) *
        opts.gradeStrength;
      octx.globalAlpha = bloomAlpha;
      if ('filter' in octx) {
        octx.filter = `blur(${Math.max(4, Math.round(workSize * 0.016))}px)`;
      }
      octx.drawImage(bloom, 0, 0, workSize, workSize);
      if ('filter' in octx) octx.filter = 'none';
      octx.restore();
    }
  }

  // Dream Glow / Soft Focus dreamy screen blur pass
  const softFocus = clamp(opts.softFocus ?? 0, 0, 1);
  if (softFocus > 0.01) {
    const sfSize = Math.max(64, Math.round(workSize / 4));
    const sfCanvas = document.createElement('canvas');
    sfCanvas.width = sfSize;
    sfCanvas.height = sfSize;
    const sfCtx = sfCanvas.getContext('2d');
    if (sfCtx) {
      sfCtx.drawImage(off, 0, 0, sfSize, sfSize);
      octx.save();
      octx.globalCompositeOperation = 'screen';
      octx.globalAlpha = softFocus * 0.48;
      if ('filter' in octx) {
        octx.filter = `blur(${Math.max(4, Math.round(workSize * 0.022))}px)`;
      }
      octx.drawImage(sfCanvas, 0, 0, workSize, workSize);
      if ('filter' in octx) octx.filter = 'none';
      octx.restore();
    }
  }

  return off;
}

function sampleRegionAverageRgb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number, number] {
  try {
    const sx = Math.max(0, Math.round(x));
    const sy = Math.max(0, Math.round(y));
    const sw = Math.max(1, Math.round(w));
    const sh = Math.max(1, Math.round(h));
    const sample = ctx.getImageData(sx, sy, sw, sh).data;
    let rSum = 0;
    let gSum = 0;
    let bSum = 0;
    let count = 0;
    const step = Math.max(1, Math.floor(sample.length / (4 * 400))) * 4;
    for (let i = 0; i < sample.length; i += step) {
      rSum += sample[i];
      gSum += sample[i + 1];
      bSum += sample[i + 2];
      count += 1;
    }
    if (!count) return [24, 24, 28];
    return [Math.round(rSum / count), Math.round(gSum / count), Math.round(bSum / count)];
  } catch {
    return [24, 24, 28];
  }
}

export function drawPhotoCoverToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  imgW: number,
  imgH: number,
  size: number,
  opts: PhotoRenderOptions,
): PhotoRenderReport {
  if (opts.rawOriginalPreview) {
    ctx.save();
    ctx.clearRect(0, 0, size, size);
    drawCroppedTransformedSource(ctx, source, imgW, imgH, size, opts);
    ctx.restore();
    return {
      contrastRatio: 21,
      passesContrast: true,
      resolvedTextColor: '#ffffff',
    };
  }

  const graded = renderGradedCropCanvas(source, imgW, imgH, size, opts);
  const p0 = hexToRgb(opts.palette[0], [30, 215, 96]);

  ctx.save();
  ctx.clearRect(0, 0, size, size);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  let innerX = 0;
  let innerY = 0;
  let innerSize = size;

  if (opts.edition === 'framed') {
    const pad = Math.round(size * 0.08);
    if ('filter' in ctx) {
      ctx.filter = `blur(${Math.max(14, Math.round(size * 0.036))}px) brightness(0.42) saturate(1.16)`;
    }
    ctx.drawImage(graded, -pad, -pad, size + pad * 2, size + pad * 2);
    if ('filter' in ctx) ctx.filter = 'none';

    const glow = ctx.createRadialGradient(size * 0.5, size * 0.45, size * 0.05, size * 0.5, size * 0.5, size * 0.7);
    glow.addColorStop(0, `rgba(${p0[0]}, ${p0[1]}, ${p0[2]}, 0.22)`);
    glow.addColorStop(1, 'rgba(6, 6, 10, 0.5)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    innerSize = Math.round(size * 0.66);
    innerX = Math.round((size - innerSize) / 2);
    innerY = Math.round((size - innerSize) / 2);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = Math.max(16, Math.round(size * 0.045));
    ctx.shadowOffsetY = Math.round(size * 0.016);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(innerX, innerY, innerSize, innerSize);
    ctx.restore();

    ctx.drawImage(graded, innerX, innerY, innerSize, innerSize);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = Math.max(1.5, size * 0.0025);
    ctx.strokeRect(innerX, innerY, innerSize, innerSize);
  } else if (opts.edition === 'gallery') {
    const isDarkMat = Boolean(opts.galleryDark);
    ctx.fillStyle = isDarkMat ? '#0d0d11' : '#f4f2ec';
    ctx.fillRect(0, 0, size, size);
    const matX = Math.round(size * 0.1);
    const matTop = Math.round(size * 0.09);
    const hasBottomCaption = opts.typoStyle === 'gallery' && (opts.title.trim() || opts.artist.trim());
    innerSize = hasBottomCaption ? Math.round(size * 0.74) : Math.round(size * 0.8);
    innerX = Math.round((size - innerSize) / 2);
    innerY = hasBottomCaption ? matTop : Math.round((size - innerSize) / 2);
    ctx.drawImage(graded, innerX, innerY, innerSize, innerSize);
    ctx.strokeStyle = isDarkMat ? 'rgba(255,255,255,0.12)' : 'rgba(17,17,20,0.1)';
    ctx.lineWidth = Math.max(1, size * 0.002);
    ctx.strokeRect(innerX, innerY, innerSize, innerSize);
    void matX;
  } else if (opts.edition === 'polaroid') {
    const isDarkMat = Boolean(opts.galleryDark);
    ctx.fillStyle = isDarkMat ? '#111116' : '#f6f4ee';
    ctx.fillRect(0, 0, size, size);
    innerSize = Math.round(size * 0.84);
    innerX = Math.round((size - innerSize) / 2);
    innerY = Math.round(size * 0.068);
    ctx.drawImage(graded, innerX, innerY, innerSize, innerSize);
    ctx.strokeStyle = isDarkMat ? 'rgba(255,255,255,0.14)' : 'rgba(17,17,20,0.12)';
    ctx.lineWidth = Math.max(1, size * 0.0022);
    ctx.strokeRect(innerX, innerY, innerSize, innerSize);
    // Subtle inner shadow along top edge of instant print
    const topSh = ctx.createLinearGradient(0, innerY, 0, innerY + innerSize * 0.06);
    topSh.addColorStop(0, 'rgba(0,0,0,0.18)');
    topSh.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topSh;
    ctx.fillRect(innerX, innerY, innerSize, innerSize * 0.06);
  } else if (opts.edition === 'film_strip') {
    ctx.fillStyle = '#0a0a0d';
    ctx.fillRect(0, 0, size, size);
    const holeCount = 8;
    const holeW = size * 0.066;
    const holeH = size * 0.048;
    const holeGap = (size - holeW * holeCount) / (holeCount + 1);
    const holeRadius = Math.max(2, size * 0.009);
    ctx.fillStyle = '#1d1d24';
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = Math.max(1, size * 0.0018);
    for (let i = 0; i < holeCount; i += 1) {
      const hx = holeGap + i * (holeW + holeGap);
      for (const hy of [size * 0.032, size * 0.92]) {
        ctx.beginPath();
        ctx.roundRect(hx, hy, holeW, holeH, holeRadius);
        ctx.fill();
        ctx.stroke();
      }
    }
    // Faint analog film rebate markings (no brand names -> COV-02 safe)
    ctx.save();
    ctx.fillStyle = 'rgba(245, 182, 92, 0.45)';
    ctx.font = `700 ${Math.round(size * 0.018)}px "JetBrains Mono", monospace`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText('35MM · 400', size * 0.055, size * 0.105);
    ctx.fillText('▶ 24A', size * 0.055, size * 0.895);
    ctx.textAlign = 'right';
    ctx.fillText('24', size * 0.945, size * 0.105);
    ctx.fillText('25A', size * 0.945, size * 0.895);
    ctx.restore();

    innerSize = Math.round(size * 0.74);
    innerX = Math.round((size - innerSize) / 2);
    innerY = Math.round((size - innerSize) / 2);
    ctx.drawImage(graded, innerX, innerY, innerSize, innerSize);
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = Math.max(1, size * 0.002);
    ctx.strokeRect(innerX, innerY, innerSize, innerSize);
  } else if (opts.edition === 'poster_split') {
    const isDarkMat = Boolean(opts.galleryDark);
    const splitY = Math.round(size * 0.72);
    ctx.fillStyle = isDarkMat ? '#0e0e13' : '#f3f0e8';
    ctx.fillRect(0, 0, size, size);
    const srcSliceY = Math.round(graded.height * 0.14);
    const srcSliceH = Math.round(graded.height * 0.72);
    ctx.drawImage(graded, 0, srcSliceY, graded.width, srcSliceH, 0, 0, size, splitY);
    ctx.fillStyle = isDarkMat ? 'rgba(255,255,255,0.16)' : 'rgba(17,17,20,0.14)';
    ctx.fillRect(0, splitY, size, Math.max(1.5, size * 0.0025));
  } else {
    ctx.drawImage(graded, 0, 0, size, size);
  }

  // Radial vignette (explicit slider value or preset-sensitive default)
  const defaultVig =
    opts.preset === 'cinematic_night'
      ? 0.34
      : opts.preset === 'film35'
        ? 0.22
        : opts.preset === 'indie_fade'
          ? 0.16
          : 0;
  const vigAlpha =
    opts.vignette !== undefined
      ? clamp(opts.vignette, 0, 1) * 0.68
      : defaultVig * clamp(opts.gradeStrength, 0, 1);
  if (vigAlpha > 0.004) {
    const vig = ctx.createRadialGradient(size * 0.5, size * 0.48, size * 0.3, size * 0.5, size * 0.5, size * 0.76);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(8,8,10,${vigAlpha})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);
  }

  // Zero-asset procedural analog album textures
  drawProceduralAlbumTexture(ctx, size, opts.texture);

  // Fine cached film grain overlay
  const grainAlpha = clamp(opts.grainAmount, 0, 1) * 0.14;
  if (grainAlpha > 0.003) {
    ctx.save();
    const pattern = ctx.createPattern(getGrainTile(), 'repeat');
    if (pattern) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = grainAlpha;
      const grainScale = Math.max(1, size / 900);
      ctx.scale(grainScale, grainScale);
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, size / grainScale, size / grainScale);
    }
    ctx.restore();
  }

  // Typography + WCAG 2.1 contrast measurement
  const cleanTitle = String(opts.title || '').trim();
  const cleanArtist = String(opts.artist || '').trim();
  const padX = Math.round(size * 0.075);
  const fScale = clamp(opts.fontScale ?? 1, 0.7, 1.5);
  const trackingEm = clamp(opts.letterSpacing ?? 0, 0, 0.22);
  const offX = clamp(opts.textOffsetX ?? 0, -0.88, 0.88) * size;
  const offY = clamp(opts.textOffsetY ?? 0, -0.88, 0.88) * size;
  const mainEffect: PhotoTextEffect = opts.mainTextEffect ?? 'none';
  const titleFontCss = resolveFontSpec(opts.fontFamily, opts.typoStyle);
  const titleWeight = opts.fontFamily === 'bebas' ? 400 : opts.typoStyle === 'modern' ? 900 : 700;

  let resolvedTextColor: '#ffffff' | '#111114' = '#ffffff';
  let contrastRatio = 21;

  if (opts.typoStyle !== 'none' && (cleanTitle || cleanArtist)) {
    const isTop = opts.typoPosition === 'top' && opts.typoStyle !== 'gallery';
    const sampleY = clamp(
      (opts.typoStyle === 'gallery' ? size * 0.85 : isTop ? 0 : size * 0.72) + offY,
      0,
      size * 0.88,
    );
    const sampleH = opts.typoStyle === 'gallery' ? Math.round(size * 0.13) : Math.round(size * 0.26);

    const avgBgBefore = sampleRegionAverageRgb(ctx, padX, sampleY, size - padX * 2, sampleH);
    const whiteRatio = computeWcagContrastRatio(avgBgBefore, [255, 255, 255]);
    const blackRatio = computeWcagContrastRatio(avgBgBefore, [17, 17, 20]);

    if (opts.typoColor === 'white') {
      resolvedTextColor = '#ffffff';
      contrastRatio = whiteRatio;
    } else if (opts.typoColor === 'black') {
      resolvedTextColor = '#111114';
      contrastRatio = blackRatio;
    } else {
      resolvedTextColor = whiteRatio >= blackRatio ? '#ffffff' : '#111114';
      contrastRatio = Math.max(whiteRatio, blackRatio);
    }

    // Apply adaptive soft gradient scrim when autoScrim is enabled and text sits over photo
    if (opts.autoScrim && opts.typoStyle !== 'gallery' && opts.edition !== 'gallery') {
      const needDarkScrim = resolvedTextColor === '#ffffff';
      const scrimAlpha = contrastRatio < 3 ? 0.68 : contrastRatio < 4.5 ? 0.5 : 0.34;
      const grad = isTop
        ? ctx.createLinearGradient(0, 0, 0, size * 0.38)
        : ctx.createLinearGradient(0, size * 0.56, 0, size);
      const col = needDarkScrim ? '0,0,0' : '255,255,255';
      if (isTop) {
        grad.addColorStop(0, `rgba(${col},${scrimAlpha})`);
        grad.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, size, size * 0.38);
      } else {
        grad.addColorStop(0, `rgba(${col},0)`);
        grad.addColorStop(1, `rgba(${col},${scrimAlpha})`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, size * 0.56, size, size * 0.44);
      }
      const avgBgAfter = sampleRegionAverageRgb(ctx, padX, sampleY, size - padX * 2, sampleH);
      contrastRatio = computeWcagContrastRatio(
        avgBgAfter,
        resolvedTextColor === '#ffffff' ? [255, 255, 255] : [17, 17, 20],
      );
    }

    const maxW = opts.showExplicit && opts.typoStyle === 'modern' && !isTop ? size * 0.67 : size - padX * 2;
    const isLightText = resolvedTextColor === '#ffffff';
    ctx.save();
    ctx.fillStyle = resolvedTextColor;
    if (opts.typoStyle !== 'gallery') {
      ctx.shadowColor = isLightText ? 'rgba(0,0,0,0.52)' : 'rgba(255,255,255,0.45)';
      ctx.shadowBlur = Math.max(4, size * 0.015);
    }

    if (opts.typoStyle === 'gallery') {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const ax = clamp(size / 2 + offX, size * 0.08, size * 0.92);
      const baseCenterY = clamp(
        (opts.edition === 'gallery' ? size * 0.905 : opts.edition === 'poster_split' ? size * 0.86 : size * 0.91) + offY,
        size * 0.08,
        size * 0.93,
      );
      if (
        opts.edition !== 'gallery' &&
        opts.edition !== 'polaroid' &&
        opts.edition !== 'poster_split' &&
        Math.abs(opts.textOffsetY ?? 0) <= 0.05
      ) {
        const bandH = Math.round(size * 0.16);
        ctx.fillStyle = isLightText ? 'rgba(10,10,14,0.88)' : 'rgba(244,242,236,0.92)';
        ctx.fillRect(0, size - bandH, size, bandH);
        ctx.fillStyle = resolvedTextColor;
      }
      if (cleanTitle) {
        const baseSz = cleanTitle.length > 22 ? size * 0.032 : size * 0.038;
        const fSize = Math.round(baseSz * fScale);
        ctx.font = `${titleWeight} ${fSize}px ${titleFontCss}`;
        drawTrackedText(ctx, cleanTitle, ax, cleanArtist ? baseCenterY - size * 0.018 : baseCenterY, fSize, trackingEm, maxW, mainEffect, isLightText);
      }
      if (cleanArtist) {
        ctx.globalAlpha = 0.72;
        const aSize = Math.round(size * 0.022);
        ctx.font = `600 ${aSize}px "Pretendard", sans-serif`;
        drawTrackedText(ctx, cleanArtist.toUpperCase(), ax, cleanTitle ? baseCenterY + size * 0.024 : baseCenterY, aSize, Math.max(0.06, trackingEm), maxW, 'none', isLightText);
      }
    } else if (opts.typoStyle === 'minimal') {
      ctx.textAlign = 'center';
      ctx.textBaseline = isTop ? 'top' : 'bottom';
      const ax = clamp(size / 2 + offX, size * 0.08, size * 0.92);
      if (isTop) {
        let curY = clamp(Math.round(size * 0.072) + offY, size * 0.04, size * 0.84);
        if (cleanArtist) {
          ctx.globalAlpha = 0.88;
          const aSize = Math.round(size * 0.024);
          ctx.font = `600 ${aSize}px "Pretendard", sans-serif`;
          drawTrackedText(ctx, cleanArtist.toUpperCase(), ax, curY, aSize, Math.max(0.14, trackingEm), maxW, 'none', isLightText);
          curY += Math.round(size * 0.04);
        }
        if (cleanTitle) {
          ctx.globalAlpha = 1;
          const baseSz = cleanTitle.length > 18 ? size * 0.04 : size * 0.05;
          const fSize = Math.round(baseSz * fScale);
          ctx.font = `${opts.fontFamily && opts.fontFamily !== 'auto' ? titleWeight : 700} ${fSize}px ${titleFontCss}`;
          wrapLines(ctx, cleanTitle, maxW, 2).forEach((ln) => {
            drawTrackedText(ctx, ln, ax, curY, fSize, trackingEm, maxW, mainEffect, isLightText);
            curY += Math.round(fSize * 1.18);
          });
        }
      } else {
        let bottomY = clamp(size - Math.round(size * 0.07) + offY, size * 0.14, size * 0.96);
        if (cleanArtist) {
          ctx.globalAlpha = 0.86;
          const aSize = Math.round(size * 0.024);
          ctx.font = `600 ${aSize}px "Pretendard", sans-serif`;
          drawTrackedText(ctx, cleanArtist.toUpperCase(), ax, bottomY, aSize, Math.max(0.14, trackingEm), maxW, 'none', isLightText);
          bottomY -= Math.round(size * 0.044);
        }
        if (cleanTitle) {
          ctx.globalAlpha = 1;
          const baseSz = cleanTitle.length > 18 ? size * 0.04 : size * 0.05;
          const fSize = Math.round(baseSz * fScale);
          ctx.font = `${opts.fontFamily && opts.fontFamily !== 'auto' ? titleWeight : 700} ${fSize}px ${titleFontCss}`;
          const lines = wrapLines(ctx, cleanTitle, maxW, 2);
          for (let i = lines.length - 1; i >= 0; i -= 1) {
            drawTrackedText(ctx, lines[i], ax, bottomY, fSize, trackingEm, maxW, mainEffect, isLightText);
            bottomY -= Math.round(fSize * 1.18);
          }
        }
      }
    } else if (opts.typoStyle === 'modern') {
      ctx.textAlign = 'left';
      ctx.textBaseline = isTop ? 'top' : 'bottom';
      const lx = clamp(padX + offX, size * 0.04, size * 0.78);
      const lineMaxW = Math.max(size * 0.2, size - lx - size * 0.04);
      if (isTop) {
        let curY = clamp(Math.round(size * 0.072) + offY, size * 0.04, size * 0.84);
        if (cleanTitle) {
          const baseSz =
            cleanTitle.length > 18
              ? size * 0.062
              : cleanTitle.length > 11
                ? size * 0.076
                : size * 0.09;
          const fSize = Math.round(baseSz * fScale);
          ctx.font = `${titleWeight} ${fSize}px ${titleFontCss}`;
          wrapLines(ctx, cleanTitle, lineMaxW, 2).forEach((ln) => {
            drawTrackedText(ctx, ln, lx, curY, fSize, trackingEm, lineMaxW, mainEffect, isLightText);
            curY += Math.round(fSize * 1.08);
          });
        }
        if (cleanArtist) {
          ctx.globalAlpha = 0.88;
          const aSize = Math.round(size * 0.028);
          ctx.font = `700 ${aSize}px "Pretendard", sans-serif`;
          drawTrackedText(ctx, cleanArtist.toUpperCase(), lx, curY + Math.round(size * 0.01), aSize, Math.max(0.06, trackingEm * 0.6), lineMaxW, 'none', isLightText);
        }
      } else {
        let bottomY = clamp(size - Math.round(size * 0.068) + offY, size * 0.14, size * 0.96);
        if (cleanArtist) {
          ctx.globalAlpha = 0.88;
          const aSize = Math.round(size * 0.028);
          ctx.font = `700 ${aSize}px "Pretendard", sans-serif`;
          drawTrackedText(ctx, cleanArtist.toUpperCase(), lx, bottomY, aSize, Math.max(0.06, trackingEm * 0.6), lineMaxW, 'none', isLightText);
          bottomY -= Math.round(size * 0.046);
        }
        if (cleanTitle) {
          ctx.globalAlpha = 1;
          const baseSz =
            cleanTitle.length > 18
              ? size * 0.062
              : cleanTitle.length > 11
                ? size * 0.076
                : size * 0.09;
          const fSize = Math.round(baseSz * fScale);
          ctx.font = `${titleWeight} ${fSize}px ${titleFontCss}`;
          const lines = wrapLines(ctx, cleanTitle, lineMaxW, 2);
          for (let i = lines.length - 1; i >= 0; i -= 1) {
            drawTrackedText(ctx, lines[i], lx, bottomY, fSize, trackingEm, lineMaxW, mainEffect, isLightText);
            bottomY -= Math.round(fSize * 1.08);
          }
        }
      }
    } else {
      // 'editorial' (default serif showcase)
      ctx.textAlign = 'center';
      ctx.textBaseline = isTop ? 'top' : 'bottom';
      const ax = clamp(size / 2 + offX, size * 0.08, size * 0.92);
      if (isTop) {
        let curY = clamp(Math.round(size * 0.076) + offY, size * 0.04, size * 0.84);
        if (cleanArtist) {
          ctx.globalAlpha = 0.86;
          const aSize = Math.round(size * 0.026);
          ctx.font = `600 ${aSize}px "Pretendard", sans-serif`;
          drawTrackedText(ctx, cleanArtist.toUpperCase(), ax, curY, aSize, Math.max(0.08, trackingEm), maxW, 'none', isLightText);
          curY += Math.round(size * 0.04);
        }
        if (cleanTitle) {
          ctx.globalAlpha = 1;
          const baseSz = cleanTitle.length > 18 ? size * 0.056 : size * 0.072;
          const fSize = Math.round(baseSz * fScale);
          ctx.font = `${titleWeight} ${fSize}px ${titleFontCss}`;
          wrapLines(ctx, cleanTitle, maxW, 2).forEach((ln) => {
            drawTrackedText(ctx, ln, ax, curY, fSize, trackingEm, maxW, mainEffect, isLightText);
            curY += Math.round(fSize * 1.12);
          });
        }
      } else {
        let bottomY = clamp(size - Math.round(size * 0.07) + offY, size * 0.14, size * 0.96);
        if (cleanArtist) {
          ctx.globalAlpha = 0.86;
          const aSize = Math.round(size * 0.026);
          ctx.font = `600 ${aSize}px "Pretendard", sans-serif`;
          drawTrackedText(ctx, cleanArtist.toUpperCase(), ax, bottomY, aSize, Math.max(0.08, trackingEm), maxW, 'none', isLightText);
          bottomY -= Math.round(size * 0.044);
        }
        if (cleanTitle) {
          ctx.globalAlpha = 1;
          const baseSz = cleanTitle.length > 18 ? size * 0.056 : size * 0.072;
          const fSize = Math.round(baseSz * fScale);
          ctx.font = `${titleWeight} ${fSize}px ${titleFontCss}`;
          const lines = wrapLines(ctx, cleanTitle, maxW, 2);
          for (let i = lines.length - 1; i >= 0; i -= 1) {
            drawTrackedText(ctx, lines[i], ax, bottomY, fSize, trackingEm, maxW, mainEffect, isLightText);
            bottomY -= Math.round(fSize * 1.12);
          }
        }
      }
    }
    ctx.restore();
  }

  // Extra independent text layers (each with own font, size, spacing, effect, rotation & color)
  drawExtraTextLayersToCanvas(ctx, size, opts.extraTexts);

  // Vector handwriting / pen strokes (scaled crisply for 600px, 3000px & 9:16 exports)
  drawPenStrokesToCanvas(ctx, size, opts.strokes);

  // Crisp 100% vector album sticker & badge pack
  drawStickersToCanvas(ctx, size, opts.stickers);

  if (opts.showExplicit) {
    drawParentalBadge(ctx, size, Math.round(size * 0.065), size - Math.round(size * 0.065));
  }

  // Preview-only magnetic center snap guides & selection indicator (NEVER passed on export)
  if (opts.previewOverlay) {
    const ov = opts.previewOverlay;
    ctx.save();
    if (ov.snapX) {
      ctx.strokeStyle = 'rgba(30, 215, 96, 0.85)';
      ctx.lineWidth = Math.max(1.2, size * 0.0025);
      ctx.setLineDash([Math.max(5, size * 0.012), Math.max(4, size * 0.009)]);
      ctx.beginPath();
      ctx.moveTo(size / 2, 0);
      ctx.lineTo(size / 2, size);
      ctx.stroke();
    }
    if (ov.snapY) {
      ctx.strokeStyle = 'rgba(30, 215, 96, 0.85)';
      ctx.lineWidth = Math.max(1.2, size * 0.0025);
      ctx.setLineDash([Math.max(5, size * 0.012), Math.max(4, size * 0.009)]);
      ctx.beginPath();
      ctx.moveTo(0, size / 2);
      ctx.lineTo(size, size / 2);
      ctx.stroke();
    }
    if (ov.selectedBox) {
      const bx = clamp(ov.selectedBox.x, 0.04, 0.96) * size;
      const by = clamp(ov.selectedBox.y, 0.04, 0.96) * size;
      const rad = (ov.selectedBox.radius ?? 0.085) * size;
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.lineWidth = Math.max(1.4, size * 0.0028);
      ctx.setLineDash([Math.max(4, size * 0.009), Math.max(3, size * 0.007)]);
      ctx.beginPath();
      ctx.roundRect(bx - rad * 1.15, by - rad * 0.72, rad * 2.3, rad * 1.44, Math.max(6, size * 0.014));
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();

  return {
    contrastRatio,
    passesContrast: contrastRatio >= 3.0,
    resolvedTextColor,
  };
}

export function findHitStickerLayerId(
  stickers: PhotoStickerLayer[],
  normX: number,
  normY: number,
  radius = 0.11,
): string | null {
  for (let i = stickers.length - 1; i >= 0; i -= 1) {
    const s = stickers[i];
    if (!s) continue;
    const hitR = radius * Math.max(0.75, Math.min(1.75, (s.scale ?? 1) * 0.92));
    if (Math.hypot(normX - s.x, normY - s.y) <= hitR) return s.id;
  }
  return null;
}

export function drawStickersToCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  stickers: PhotoStickerLayer[] | undefined,
): void {
  if (!stickers || stickers.length === 0) return;

  for (const s of stickers) {
    const cx = clamp(s.x, 0.05, 0.95) * size;
    const cy = clamp(s.y, 0.05, 0.95) * size;
    const sc = clamp(s.scale ?? 1, 0.5, 2.2);
    const col = s.color || '#ffffff';
    const rgb = hexToRgb(col, [255, 255, 255]);
    const isLight = computeRelativeLuminance(rgb[0], rgb[1], rgb[2]) > 0.35;
    const contrastCol = isLight ? '#09090b' : '#f4f4f5';
    const u = size * 0.095 * sc; // base unit

    ctx.save();
    ctx.translate(cx, cy);
    if (s.rotationDeg) {
      ctx.rotate((clamp(s.rotationDeg, -30, 30) * Math.PI) / 180);
    }

    if (s.kind === 'stereo' || s.kind === 'hifi' || s.kind === 'side_a' || s.kind === 'vol_01') {
      const lw = Math.max(1.5, u * 0.036);
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = lw;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      if (s.kind === 'stereo') {
        const w = u * 1.48;
        const h = u * 0.5;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
        ctx.stroke();
        // Twin speaker dots
        ctx.beginPath();
        ctx.arc(-w * 0.35, 0, h * 0.14, 0, Math.PI * 2);
        ctx.arc(w * 0.35, 0, h * 0.14, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `800 ${Math.round(h * 0.48)}px "Pretendard", sans-serif`;
        ctx.fillText('STEREO', 0, h * 0.03);
      } else if (s.kind === 'hifi') {
        const w = u * 1.18;
        const h = u * 0.52;
        ctx.strokeRect(-w / 2, -h / 2, w, h);
        ctx.strokeRect(-w / 2 + lw * 2, -h / 2 + lw * 2, w - lw * 4, h - lw * 4);
        ctx.font = `900 ${Math.round(h * 0.5)}px "JetBrains Mono", monospace`;
        ctx.fillText('HI-FI', 0, h * 0.04);
      } else if (s.kind === 'side_a') {
        const w = u * 1.32;
        const h = u * 0.46;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, h * 0.18);
        ctx.fill();
        ctx.fillStyle = contrastCol;
        ctx.beginPath();
        ctx.arc(-w * 0.34, 0, h * 0.16, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = `900 ${Math.round(h * 0.48)}px "Pretendard", sans-serif`;
        ctx.fillText('SIDE A', w * 0.07, h * 0.04);
      } else {
        const w = u * 1.24;
        const h = u * 0.44;
        ctx.beginPath();
        ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
        ctx.fill();
        ctx.fillStyle = contrastCol;
        ctx.font = `800 ${Math.round(h * 0.48)}px "JetBrains Mono", monospace`;
        ctx.fillText('VOL. 01', 0, h * 0.04);
      }
    } else if (s.kind === 'barcode') {
      const w = u * 1.46;
      const h = u * 0.78;
      ctx.fillStyle = isLight ? col : '#111114';
      ctx.strokeStyle = isLight ? 'rgba(9,9,11,0.18)' : 'rgba(255,255,255,0.25)';
      ctx.lineWidth = Math.max(1, u * 0.018);
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeRect(-w / 2, -h / 2, w, h);
      // Deterministic crisp 26-bar pattern
      const barPattern = [2, 1, 1, 2, 3, 1, 2, 1, 1, 3, 1, 2, 1, 1, 2, 1, 3, 1, 2, 1, 1, 2, 1, 3, 1, 2];
      const totalUnits = barPattern.reduce((sum, n) => sum + n, 0);
      const padX = w * 0.08;
      const barAreaW = w - padX * 2;
      const barUnit = barAreaW / totalUnits;
      let bx = -w / 2 + padX;
      ctx.fillStyle = isLight ? '#09090b' : '#f4f4f5';
      for (let i = 0; i < barPattern.length; i += 1) {
        const bw = barPattern[i] * barUnit;
        if (i % 2 === 0) {
          ctx.fillRect(bx, -h / 2 + h * 0.1, Math.max(1, bw * 0.92), h * 0.62);
        }
        bx += bw;
      }
      ctx.font = `700 ${Math.round(h * 0.19)}px "JetBrains Mono", monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText('880926 202601', 0, h / 2 - h * 0.05);
    } else if (s.kind === 'sparkle') {
      const drawFourPointStar = (ox: number, oy: number, r: number) => {
        const inner = r * 0.22;
        ctx.beginPath();
        ctx.moveTo(ox, oy - r);
        ctx.quadraticCurveTo(ox + inner, oy - inner, ox + r, oy);
        ctx.quadraticCurveTo(ox + inner, oy + inner, ox, oy + r);
        ctx.quadraticCurveTo(ox - inner, oy + inner, ox - r, oy);
        ctx.quadraticCurveTo(ox - inner, oy - inner, ox, oy - r);
        ctx.closePath();
        ctx.fill();
      };
      ctx.fillStyle = col;
      ctx.shadowColor = isLight ? 'rgba(0,0,0,0.28)' : 'rgba(255,255,255,0.24)';
      ctx.shadowBlur = Math.max(2, u * 0.08);
      drawFourPointStar(0, 0, u * 0.56);
      drawFourPointStar(u * 0.44, -u * 0.36, u * 0.18);
      drawFourPointStar(-u * 0.42, u * 0.32, u * 0.14);
    } else if (s.kind === 'heart') {
      const r = u * 0.52;
      ctx.fillStyle = col;
      ctx.shadowColor = isLight ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.2)';
      ctx.shadowBlur = Math.max(2, u * 0.08);
      ctx.beginPath();
      ctx.moveTo(0, r * 0.72);
      ctx.bezierCurveTo(-r * 1.15, r * 0.02, -r * 0.95, -r * 0.95, 0, -r * 0.28);
      ctx.bezierCurveTo(r * 0.95, -r * 0.95, r * 1.15, r * 0.02, 0, r * 0.72);
      ctx.closePath();
      ctx.fill();
    } else if (s.kind === 'parental') {
      const w = u * 1.48;
      const h = w * 0.62;
      ctx.fillStyle = '#09090b';
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = Math.max(1.5, u * 0.032);
      ctx.strokeRect(-w / 2 + ctx.lineWidth / 2, -h / 2 + ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${Math.round(h * 0.2)}px "Pretendard", Arial, sans-serif`;
      ctx.fillText('PARENTAL', 0, -h * 0.25);
      ctx.fillStyle = '#f4f4f5';
      ctx.fillRect(-w * 0.44, -h * 0.11, w * 0.88, h * 0.24);
      ctx.fillStyle = '#09090b';
      ctx.font = `900 ${Math.round(h * 0.19)}px "Pretendard", Arial, sans-serif`;
      ctx.fillText('ADVISORY', 0, h * 0.015);
      ctx.fillStyle = '#ffffff';
      ctx.font = `800 ${Math.round(h * 0.145)}px "Pretendard", Arial, sans-serif`;
      ctx.fillText('EXPLICIT CONTENT', 0, h * 0.29);
    }

    ctx.restore();
  }
}

export function findHitTextLayerId(
  layers: PhotoTextLayer[],
  normX: number,
  normY: number,
  radius = 0.13,
): string | null {
  for (let i = layers.length - 1; i >= 0; i -= 1) {
    const l = layers[i];
    if (!l || !String(l.text || '').trim()) continue;
    const dx = normX - l.x;
    const dy = normY - l.y;
    const hitR = radius * Math.max(0.85, Math.min(1.45, l.fontScale * 0.85));
    if (Math.hypot(dx, dy) <= hitR) return l.id;
  }
  return null;
}

export function drawExtraTextLayersToCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  layers: PhotoTextLayer[] | undefined,
): void {
  if (!layers || layers.length === 0) return;

  for (const layer of layers) {
    const raw = String(layer.text || '').trim();
    if (!raw) continue;
    const scale = clamp(layer.fontScale ?? 1, 0.6, 2.0);
    const fontSize = Math.round(size * 0.056 * scale);
    const cssFont = resolveFontSpec(layer.fontFamily, 'editorial');
    const weight =
      layer.fontFamily === 'bebas' || layer.fontFamily === 'caveat'
        ? 400
        : layer.fontFamily === 'syne' || layer.fontFamily === 'pretendard'
          ? 800
          : 700;
    const tracking = clamp(layer.letterSpacing ?? 0, 0, 0.22);
    const rgb = hexToRgb(layer.color, [255, 255, 255]);
    const isLight = computeRelativeLuminance(rgb[0], rgb[1], rgb[2]) > 0.32;
    const maxW = size * 0.86;
    const anchorX = clamp(layer.x, 0.05, 0.95) * size;
    const anchorY = clamp(layer.y, 0.05, 0.95) * size;
    const layerEffect: PhotoTextEffect = layer.effect ?? 'none';

    ctx.save();
    ctx.translate(anchorX, anchorY);
    if (layer.rotationDeg) {
      ctx.rotate((clamp(layer.rotationDeg, -30, 30) * Math.PI) / 180);
    }
    ctx.font = `${weight} ${fontSize}px ${cssFont}`;
    ctx.fillStyle = layer.color || '#ffffff';
    ctx.textAlign = layer.align || 'center';
    ctx.textBaseline = 'middle';
    if (layerEffect === 'none') {
      ctx.shadowColor = isLight ? 'rgba(0,0,0,0.48)' : 'rgba(255,255,255,0.38)';
      ctx.shadowBlur = Math.max(4, size * 0.014);
    }

    const paragraphs = raw.split(/\r?\n/).slice(0, 3);
    const lines: string[] = [];
    for (const p of paragraphs) {
      const trimmed = p.trim();
      if (!trimmed) continue;
      for (const wrapped of wrapLines(ctx, trimmed, maxW, 3 - lines.length)) {
        lines.push(wrapped);
        if (lines.length >= 3) break;
      }
      if (lines.length >= 3) break;
    }

    const lineHeight = Math.round(fontSize * 1.18);
    const startY = -((lines.length - 1) * lineHeight) / 2;
    for (let i = 0; i < lines.length; i += 1) {
      drawTrackedText(ctx, lines[i], 0, startY + i * lineHeight, fontSize, tracking, maxW, layerEffect, isLight);
    }
    ctx.restore();
  }
}

export function drawPhotoStoryCoverToCanvas(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  imgW: number,
  imgH: number,
  opts: PhotoRenderOptions,
): void {
  const w = 1080;
  const h = 1920;
  ctx.save();
  ctx.clearRect(0, 0, w, h);

  // Build crisp 1080x1080 square cover canvas
  const sq = document.createElement('canvas');
  sq.width = 1080;
  sq.height = 1080;
  const sqCtx = sq.getContext('2d');
  if (!sqCtx) {
    ctx.restore();
    return;
  }
  drawPhotoCoverToCanvas(sqCtx, source, imgW, imgH, 1080, {
    ...opts,
    previewOverlay: undefined,
  });

  // Ambient blurred vertical backdrop
  if ('filter' in ctx) {
    ctx.filter = 'blur(56px) brightness(0.42) saturate(1.22)';
  }
  ctx.drawImage(sq, -420, -40, 1920, 2000);
  if ('filter' in ctx) ctx.filter = 'none';

  const overlay = ctx.createLinearGradient(0, 0, 0, h);
  overlay.addColorStop(0, 'rgba(9,9,11,0.42)');
  overlay.addColorStop(0.5, 'rgba(9,9,11,0.12)');
  overlay.addColorStop(1, 'rgba(9,9,11,0.68)');
  ctx.fillStyle = overlay;
  ctx.fillRect(0, 0, w, h);

  // Centered square artwork card
  const artSize = 860;
  const ax = Math.round((w - artSize) / 2);
  const ay = Math.round((h - artSize) / 2) - 40;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.62)';
  ctx.shadowBlur = 48;
  ctx.shadowOffsetY = 24;
  ctx.drawImage(sq, ax, ay, artSize, artSize);
  ctx.restore();

  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
  ctx.lineWidth = 2;
  ctx.strokeRect(ax, ay, artSize, artSize);

  const cleanTitle = String(opts.title || '').trim();
  const cleanArtist = String(opts.artist || '').trim();
  if (cleanTitle || cleanArtist) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffffff';
    if (cleanTitle) {
      ctx.font = '800 54px "Playfair Display", "Noto Serif KR", "Pretendard", sans-serif';
      ctx.fillText(cleanTitle, w / 2, ay + artSize + 104, 860);
    }
    if (cleanArtist) {
      ctx.fillStyle = 'rgba(228,228,231,0.86)';
      ctx.font = '600 32px "Pretendard", sans-serif';
      ctx.fillText(cleanArtist.toUpperCase(), w / 2, ay + artSize + 158, 860);
    }
  }
  ctx.restore();
}
