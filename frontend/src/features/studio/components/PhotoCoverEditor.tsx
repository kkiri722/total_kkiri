import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  Download,
  Eraser,
  Eye,
  FlipHorizontal2,
  Focus,
  ImagePlus,
  Move,
  PenTool,
  Play,
  Plus,
  RotateCw,
  Send,
  Sparkles,
  Sticker,
  Trash2,
  Type,
  Undo2,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { toast } from 'sonner';
import { useStudioPipeline } from '../../../shared/pipeline/StudioPipelineContext';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { trackFunnel } from '../../../shared/analytics/ga4';
import { parseCoverImage } from '../../release/utils/localMediaParser';
import {
  PHOTO_EDITION_OPTIONS,
  PHOTO_FONT_OPTIONS,
  PHOTO_GRADE_PRESETS,
  PHOTO_LOOKBOOK_PRESETS,
  PHOTO_PEN_BRUSHES,
  PHOTO_STICKER_OPTIONS,
  PHOTO_TEXT_EFFECT_OPTIONS,
  PHOTO_TEXTURE_OPTIONS,
  PHOTO_TYPO_OPTIONS,
  assessPhotoResolution,
  buildAiCompositeXmpPacket,
  buildHumanPhotoXmpPacket,
  checkDistributorCoverText,
  computeCoverCropRect,
  drawPhotoCoverToCanvas,
  drawPhotoStoryCoverToCanvas,
  exportCoverJpgUnderLimit,
  findHitStickerLayerId,
  findHitTextLayerId,
  injectJpegXmpPacket,
  injectPngXmpPacket,
  loadOrientedPhoto,
  mapPanToSourceSpace,
  normalizeStrokePoint,
  snapNormalizedCoord,
  type PhotoEdition,
  type PhotoFontFamily,
  type PhotoGradePreset,
  type PhotoLookbookId,
  type PhotoLookbookPreset,
  type PhotoPenBrush,
  type PhotoPenStroke,
  type PhotoPreviewOverlay,
  type PhotoRenderOptions,
  type PhotoRenderReport,
  type PhotoStickerKind,
  type PhotoStickerLayer,
  type PhotoTextEffect,
  type PhotoTextLayer,
  type PhotoTextureOverlay,
  type PhotoTypoColor,
  type PhotoTypoPosition,
  type PhotoTypoStyle,
} from '../utils/photoCoverEngine';

interface GenreOption {
  value: string;
  ko: string;
  en: string;
}

const DEFAULT_GENRE_OPTIONS: GenreOption[] = [
  { value: 'k-pop', ko: 'K-POP', en: 'K-POP' },
  { value: 'pop', ko: 'POP', en: 'POP' },
  { value: 'hip-hop', ko: '힙합 (Hip-Hop)', en: 'Hip-Hop' },
  { value: 'r-n-b', ko: 'R&B / 소울', en: 'R&B / Soul' },
  { value: 'acoustic', ko: '발라드 · 어쿠스틱', en: 'Ballad / Acoustic' },
  { value: 'indie-pop', ko: '인디팝', en: 'Indie Pop' },
  { value: 'edm', ko: 'EDM / 일렉트로닉', en: 'EDM / Electronic' },
  { value: 'rock', ko: '록 / 밴드', en: 'Rock / Band' },
  { value: 'jazz', ko: '재즈 (Jazz)', en: 'Jazz' },
  { value: 'singer-songwriter', ko: '싱어송라이터', en: 'Singer-Songwriter' },
];

const DEFAULT_GENRE_PALETTES: Record<string, string[]> = {
  'k-pop': ['#e156bb', '#5767a8', '#d7622f'],
  pop: ['#e35d8a', '#4f7bd9', '#f2a649'],
  'hip-hop': ['#454623', '#a947bf', '#5fc5b6'],
  'r-n-b': ['#56372b', '#68a9c3', '#5a74b4'],
  'indie-pop': ['#7ba892', '#d48a6a', '#6b7eb8'],
  edm: ['#273259', '#6db6ce', '#702550'],
  rock: ['#93a92f', '#338fbf', '#1a4c5d'],
  jazz: ['#8c6239', '#2b3a4a', '#d4a373'],
  acoustic: ['#c9ab67', '#cb8d6d', '#5b392a'],
  'singer-songwriter': ['#b8926a', '#6b7d8c', '#8c5a44'],
};

const PEN_BASE_COLORS = ['#ffffff', '#111114', '#f5eedc', '#ef4444', '#1ed760'];

export interface IncomingCoverPhotoPayload {
  file: File;
  title?: string;
  artist?: string;
  genre?: string;
  isAiOrigin?: boolean;
  ts?: number;
}

export interface PhotoCoverEditorProps {
  lang?: 'ko' | 'en';
  user?: { id?: string; email?: string } | null;
  onOpenAuth?: () => void;
  incomingPhoto?: IncomingCoverPhotoPayload | null;
  onConsumeIncomingPhoto?: () => void;
  onSwitchToAiCover?: () => void;
}

interface LoadedPhotoState {
  source: CanvasImageSource;
  width: number;
  height: number;
  name: string;
  cleanup: () => void;
}

type CanvasMode = 'pan' | 'text' | 'pen';
type DetailTab = 'typo' | 'grade' | 'sticker';

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function sanitizeCoverStem(rawTitle: string, fallbackName: string): string {
  const base = (rawTitle || fallbackName || 'album_cover')
    .replace(/\.[^.]+$/, '')
    .replace(/[\\/:*?"<>|]+/g, '_')
    .trim();
  return base || 'album_cover';
}

const SAMPLE_COVER_ASSET_URL = '/assets/studio/kkiri-sample-cover.webp';

async function buildSampleCoverPhotoFile(): Promise<File> {
  const res = await fetch(SAMPLE_COVER_ASSET_URL);
  if (!res.ok) {
    throw new Error(`Sample cover fetch failed (${res.status})`);
  }
  const blob = await res.blob();
  return new File([blob], 'kkiri_sample_cover.webp', {
    type: blob.type || 'image/webp',
  });
}

export function PhotoCoverEditor({
  lang = 'ko',
  user = null,
  onOpenAuth,
  incomingPhoto = null,
  onConsumeIncomingPhoto,
  onSwitchToAiCover,
}: PhotoCoverEditorProps) {
  const isEn = lang === 'en';
  const navigate = useNavigate();
  const { enqueueFile } = useStudioPipeline();

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const extraInputRef = useRef<HTMLInputElement | null>(null);
  const photoRef = useRef<LoadedPhotoState | null>(null);
  const lastConsumedIncomingTsRef = useRef<number>(0);
  const resetAllOnNextLoadRef = useRef(false);
  const [isAiOrigin, setIsAiOrigin] = useState(false);
  const [isSamplePhoto, setIsSamplePhoto] = useState(false);
  const [showAdvTypo, setShowAdvTypo] = useState(false);
  const [showAdvGrade, setShowAdvGrade] = useState(false);
  const [confirmAction, setConfirmAction] = useState<null | 'reset' | 'replace'>(null);

  const requireLogin = useCallback(() => {
    if (user) return true;
    toast.info(
      isEn
        ? 'Sign in for free to edit and export covers.'
        : '무료 로그인 후 커버 에디터를 무제한으로 이용할 수 있어요.',
    );
    onOpenAuth?.();
    return false;
  }, [user, isEn, onOpenAuth]);
  const dragStateRef = useRef<{
    active: boolean;
    mode: 'pan' | 'text';
    targetKind: 'main' | 'extra' | 'sticker';
    targetId: string;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startTextX: number;
    startTextY: number;
  }>({
    active: false,
    mode: 'pan',
    targetKind: 'main',
    targetId: 'main',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startTextX: 0,
    startTextY: 0,
  });
  const drawingRef = useRef<{
    active: boolean;
    strokeId: string;
    lastX: number;
    lastY: number;
    lastTime: number;
  }>({ active: false, strokeId: '', lastX: 0, lastY: 0, lastTime: 0 });

  // Lazy-load cover typography webfonts only when Cover Editor mounts
  const [fontsVersion, setFontsVersion] = useState(0);
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (!document.getElementById('kkiri-cover-fonts')) {
      const link = document.createElement('link');
      link.id = 'kkiri-cover-fonts';
      link.rel = 'stylesheet';
      link.href =
        'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Black+Han+Sans&family=Gowun+Batang:wght@400;700&family=Nanum+Pen+Script&family=Playfair+Display:wght@600;700&family=Syne:wght@700;800&display=swap';
      document.head.appendChild(link);
    }
    let cancelled = false;
    if (document.fonts?.ready) {
      document.fonts.ready.then(() => {
        if (!cancelled) setFontsVersion((v) => v + 1);
      });
    }
    const timer = window.setTimeout(() => {
      if (!cancelled) setFontsVersion((v) => v + 1);
    }, 900);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, []);

  // Self-contained release metadata state
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [selectedGenre, setSelectedGenre] = useState('indie-pop');
  const [showExplicit, setShowExplicit] = useState(false);
  const palette = useMemo(
    () => DEFAULT_GENRE_PALETTES[selectedGenre] || DEFAULT_GENRE_PALETTES['indie-pop'],
    [selectedGenre],
  );

  // Loaded photo & UI mode state
  const [photo, setPhoto] = useState<LoadedPhotoState | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [exporting, setExporting] = useState<'' | 'jpg' | 'png' | 'story' | 'release'>('');
  const [thumbUrl, setThumbUrl] = useState('');
  const [canvasMode, setCanvasMode] = useState<CanvasMode>('pan');
  const [detailTab, setDetailTab] = useState<DetailTab>('typo');
  const [holdingCompare, setHoldingCompare] = useState(false);

  // Lookbook & grading controls (default: Clean Original so uploaded photos stay untouched)
  const [activeLookbook, setActiveLookbook] = useState<PhotoLookbookId | 'custom'>('clean_original');
  const [preset, setPreset] = useState<PhotoGradePreset>('clean');
  const [edition, setEdition] = useState<PhotoEdition>('full');
  const [galleryDark, setGalleryDark] = useState(false);
  const [texture, setTexture] = useState<PhotoTextureOverlay>('none');
  const [gradeStrength, setGradeStrength] = useState(0.85);
  const [grainAmount, setGrainAmount] = useState(0);
  const [vignette, setVignette] = useState(0);
  const [autoTone, setAutoTone] = useState(false);
  const [exposure, setExposure] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [warmth, setWarmth] = useState(0);

  // Framing & transform controls
  const [zoom, setZoom] = useState(1);
  const [panX, setPanX] = useState(0);
  const [panY, setPanY] = useState(0);
  const [flipX, setFlipX] = useState(false);
  const [rotationDeg, setRotationDeg] = useState<0 | 90 | 180 | 270>(0);

  // Optical effects
  const [softFocus, setSoftFocus] = useState(0);
  const [rgbSplit, setRgbSplit] = useState(0);

  // Typography controls
  const [typoStyle, setTypoStyle] = useState<PhotoTypoStyle>('minimal');
  const [fontFamily, setFontFamily] = useState<PhotoFontFamily>('pretendard');
  const [typoColor, setTypoColor] = useState<PhotoTypoColor>('auto');
  const [typoPosition, setTypoPosition] = useState<PhotoTypoPosition>('bottom');
  const [autoScrim, setAutoScrim] = useState(true);
  const [fontScale, setFontScale] = useState(1);
  const [letterSpacing, setLetterSpacing] = useState(0.04);
  const [textOffsetX, setTextOffsetX] = useState(0);
  const [textOffsetY, setTextOffsetY] = useState(0);
  const [mainTextEffect, setMainTextEffect] = useState<PhotoTextEffect>('none');

  // Additional independent text layers (each with own font, size, spacing, effect, rotation & color)
  const [extraTexts, setExtraTexts] = useState<PhotoTextLayer[]>([]);
  const [activeTextId, setActiveTextId] = useState<'main' | string>('main');
  const activeExtraLayer = useMemo(
    () => (activeTextId === 'main' ? null : extraTexts.find((l) => l.id === activeTextId) || null),
    [activeTextId, extraTexts],
  );

  // Vector album stickers & badges
  const [stickers, setStickers] = useState<PhotoStickerLayer[]>([]);
  const [activeStickerId, setActiveStickerId] = useState<string | null>(null);
  const activeSticker = useMemo(
    () => (activeStickerId ? stickers.find((s) => s.id === activeStickerId) || null : null),
    [activeStickerId, stickers],
  );

  // Preview-only magnetic center snap guides while dragging
  const [dragSnapGuides, setDragSnapGuides] = useState<{ x: boolean; y: boolean }>({
    x: false,
    y: false,
  });

  // Vector handwriting / pen strokes
  const [strokes, setStrokes] = useState<PhotoPenStroke[]>([]);
  const [penBrush, setPenBrush] = useState<PhotoPenBrush>('marker');
  const [penColor, setPenColor] = useState('#ffffff');
  const [penSize, setPenSize] = useState(0.01);

  const penSwatches = useMemo(
    () => [...PEN_BASE_COLORS, palette[0] || '#1ed760'],
    [palette],
  );

  const [renderReport, setRenderReport] = useState<PhotoRenderReport>({
    contrastRatio: 21,
    passesContrast: true,
    resolvedTextColor: '#ffffff',
  });

  const isCoverProcessing = Boolean(decoding || exporting);
  const hasCoverWork = Boolean(
    !isSamplePhoto &&
      (photo ||
        isCoverProcessing ||
        strokes.length > 0 ||
        stickers.length > 0 ||
        extraTexts.some((t) => t.text.trim().length > 0) ||
        title.trim() ||
        artist.trim()),
  );
  useRegisterWorkGuard('creative-cover-editor', {
    active: hasCoverWork,
    processing: isCoverProcessing,
    labelKo: '커버 에디터',
    labelEn: 'Cover Editor',
  });

  useEffect(() => {
    photoRef.current = photo;
  }, [photo]);

  useEffect(() => {
    return () => {
      photoRef.current?.cleanup();
    };
  }, []);

  const applyLookbook = useCallback((lb: PhotoLookbookPreset) => {
    const c = lb.config;
    setActiveLookbook(lb.id);
    setPreset(c.preset);
    setEdition(c.edition);
    setGalleryDark(c.galleryDark);
    setTexture(c.texture);
    setGradeStrength(c.gradeStrength);
    setGrainAmount(c.grainAmount);
    setVignette(c.vignette);
    setAutoTone(c.autoTone);
    setExposure(c.exposure);
    setContrast(c.contrast);
    setWarmth(c.warmth);
    setTypoStyle(c.typoStyle);
    setFontFamily(c.fontFamily);
    setTypoPosition(c.typoPosition);
    setTypoColor(c.typoColor);
    setAutoScrim(c.autoScrim);
    setFontScale(c.fontScale);
    setLetterSpacing(c.letterSpacing);
    setTextOffsetX(0);
    setTextOffsetY(0);
  }, []);

  const resetAllEditsToClean = useCallback(() => {
    setActiveLookbook('clean_original');
    setPreset('clean');
    setEdition('full');
    setGalleryDark(false);
    setTexture('none');
    setGradeStrength(0.85);
    setGrainAmount(0);
    setVignette(0);
    setAutoTone(false);
    setExposure(0);
    setContrast(0);
    setWarmth(0);
    setSoftFocus(0);
    setRgbSplit(0);
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setFlipX(false);
    setRotationDeg(0);
    setTypoStyle('minimal');
    setFontFamily('pretendard');
    setTypoColor('auto');
    setTypoPosition('bottom');
    setAutoScrim(true);
    setFontScale(1);
    setLetterSpacing(0.04);
    setTextOffsetX(0);
    setTextOffsetY(0);
    setMainTextEffect('none');
    setTitle('');
    setArtist('');
    setShowExplicit(false);
    setExtraTexts([]);
    setActiveTextId('main');
    setStickers([]);
    setActiveStickerId(null);
    setStrokes([]);
    setCanvasMode('pan');
    setDragSnapGuides({ x: false, y: false });
  }, []);

  const handleFullResetPhoto = useCallback(() => {
    photoRef.current?.cleanup();
    setPhoto(null);
    setThumbUrl('');
    setIsAiOrigin(false);
    setIsSamplePhoto(false);
    resetAllEditsToClean();
  }, [resetAllEditsToClean]);

  const handleLoadFile = useCallback(
    async (file: File | undefined, opts?: { isAiOrigin?: boolean; preserveTitle?: boolean; isSample?: boolean }) => {
      if (!file) {
        resetAllOnNextLoadRef.current = false;
        return;
      }
      if (!file.type.startsWith('image/') && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) {
        resetAllOnNextLoadRef.current = false;
        toast.error(
          isEn
            ? 'Please select an image file (JPG, PNG, WebP).'
            : '이미지 파일(JPG, PNG, WebP)을 선택해 주세요.',
        );
        return;
      }
      const shouldResetAll = resetAllOnNextLoadRef.current;
      resetAllOnNextLoadRef.current = false;
      setDecoding(true);
      try {
        let resolvedIsAiOrigin = Boolean(opts?.isAiOrigin);
        if (opts?.isAiOrigin === undefined) {
          try {
            const aiMeta = await parseCoverImage(file);
            resolvedIsAiOrigin = Boolean(aiMeta?.has_ai_metadata);
          } catch {
            resolvedIsAiOrigin = false;
          }
        }
        const loaded = await loadOrientedPhoto(file);
        photoRef.current?.cleanup();
        if (shouldResetAll) {
          resetAllEditsToClean();
        }
        setPhoto({ ...loaded, name: file.name });
        setIsAiOrigin(resolvedIsAiOrigin);
        setIsSamplePhoto(Boolean(opts?.isSample));
        setZoom(1);
        setPanX(0);
        setPanY(0);
        setFlipX(false);
        setRotationDeg(0);
        setTextOffsetX(0);
        setTextOffsetY(0);
        if (!opts?.preserveTitle && (shouldResetAll || !title.trim())) {
          const guessed = file.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
          if (guessed && !/^img[-_\s]?\d|^screenshot|^photo|^kak/i.test(guessed)) {
            setTitle(guessed.slice(0, 48));
          }
        }
      } catch (err) {
        toast.error(
          err instanceof Error
            ? err.message
            : isEn
              ? 'Could not load image file.'
              : '사진 파일을 불러오지 못했습니다.',
        );
      } finally {
        setDecoding(false);
      }
    },
    [isEn, resetAllEditsToClean, title],
  );

  // Consume incoming AI Artwork sent from AI 아트워크 tab
  useEffect(() => {
    if (!incomingPhoto?.file) return;
    const stamp = incomingPhoto.ts ?? 1;
    if (stamp === lastConsumedIncomingTsRef.current) return;
    lastConsumedIncomingTsRef.current = stamp;

    // Reset previous overlays/stickers/strokes cleanly before loading new AI artwork
    resetAllEditsToClean();
    if (incomingPhoto.title !== undefined && incomingPhoto.title.trim()) {
      setTitle(incomingPhoto.title.trim().slice(0, 48));
    }
    if (incomingPhoto.artist !== undefined && incomingPhoto.artist.trim()) {
      setArtist(incomingPhoto.artist.trim().slice(0, 36));
    }
    if (incomingPhoto.genre && DEFAULT_GENRE_PALETTES[incomingPhoto.genre]) {
      setSelectedGenre(incomingPhoto.genre);
    }

    void handleLoadFile(incomingPhoto.file, {
      isAiOrigin: Boolean(incomingPhoto.isAiOrigin),
      preserveTitle: true,
    });
    toast.success(
      isEn
        ? 'Loaded AI artwork into Cover Editor — add text, drawings, or textures!'
        : 'AI 아트워크를 커버 에디터로 불러왔어요! 문구·손글씨·질감을 자유롭게 더해 보세요.',
    );
    onConsumeIncomingPhoto?.();
  }, [incomingPhoto, handleLoadFile, resetAllEditsToClean, isEn, onConsumeIncomingPhoto]);

  const cropRect = useMemo(() => {
    if (!photo) return null;
    const [sPanX, sPanY] = mapPanToSourceSpace(panX, panY, rotationDeg, flipX);
    return computeCoverCropRect(photo.width, photo.height, zoom, sPanX, sPanY);
  }, [photo, zoom, panX, panY, rotationDeg, flipX]);

  const resAudit = useMemo(() => {
    if (!cropRect) return null;
    return assessPhotoResolution(cropRect.sw);
  }, [cropRect]);

  const textWarnings = useMemo(() => {
    const extraStrings = extraTexts.map((t) => t.text);
    if (typoStyle === 'none') {
      return checkDistributorCoverText('', '', extraStrings);
    }
    return checkDistributorCoverText(title, artist, extraStrings);
  }, [typoStyle, title, artist, extraTexts]);

  const renderOptions = useMemo<PhotoRenderOptions>(
    () => ({
      preset,
      edition,
      gradeStrength,
      grainAmount,
      vignette,
      texture,
      autoTone,
      exposure,
      contrast,
      warmth,
      zoom,
      panX,
      panY,
      flipX,
      rotationDeg,
      softFocus,
      rgbSplit,
      typoStyle,
      fontFamily,
      typoColor,
      typoPosition,
      autoScrim,
      fontScale,
      letterSpacing,
      textOffsetX,
      textOffsetY,
      mainTextEffect,
      title,
      artist,
      showExplicit,
      palette,
      galleryDark,
      extraTexts,
      stickers,
      strokes,
    }),
    [
      preset,
      edition,
      gradeStrength,
      grainAmount,
      vignette,
      texture,
      autoTone,
      exposure,
      contrast,
      warmth,
      zoom,
      panX,
      panY,
      flipX,
      rotationDeg,
      softFocus,
      rgbSplit,
      typoStyle,
      fontFamily,
      typoColor,
      typoPosition,
      autoScrim,
      fontScale,
      letterSpacing,
      textOffsetX,
      textOffsetY,
      mainTextEffect,
      title,
      artist,
      showExplicit,
      palette,
      galleryDark,
      extraTexts,
      stickers,
      strokes,
    ],
  );

  // Real-time 600x600 preview canvas render (includes preview-only snap guides & selection box)
  useEffect(() => {
    if (!photo || !previewCanvasRef.current) return;
    const canvas = previewCanvasRef.current;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    let previewOverlay: PhotoPreviewOverlay | undefined;
    if (!holdingCompare) {
      let selectedBox: PhotoPreviewOverlay['selectedBox'];
      if (canvasMode === 'text') {
        if (activeSticker) {
          selectedBox = {
            x: activeSticker.x,
            y: activeSticker.y,
            radius: 0.08 * Math.max(0.75, Math.min(1.6, activeSticker.scale)),
          };
        } else if (activeExtraLayer && activeExtraLayer.text.trim()) {
          selectedBox = {
            x: activeExtraLayer.x,
            y: activeExtraLayer.y,
            radius: 0.085 * Math.max(0.8, Math.min(1.45, activeExtraLayer.fontScale)),
          };
        }
      }
      if (dragSnapGuides.x || dragSnapGuides.y || selectedBox) {
        previewOverlay = {
          snapX: dragSnapGuides.x,
          snapY: dragSnapGuides.y,
          selectedBox,
        };
      }
    }

    const report = drawPhotoCoverToCanvas(ctx, photo.source, photo.width, photo.height, 600, {
      ...renderOptions,
      rawOriginalPreview: holdingCompare,
      previewOverlay,
    });
    if (!holdingCompare) {
      setRenderReport(report);
      try {
        setThumbUrl(canvas.toDataURL('image/jpeg', 0.8));
      } catch {
        // ignore tainted canvas edge case
      }
    }
  }, [
    photo,
    renderOptions,
    holdingCompare,
    fontsVersion,
    canvasMode,
    activeSticker,
    activeExtraLayer,
    dragSnapGuides,
  ]);

  const isEditedForXmp = useMemo(
    () =>
      preset !== 'clean' ||
      edition !== 'full' ||
      texture !== 'none' ||
      grainAmount > 0.01 ||
      softFocus > 0.01 ||
      rgbSplit > 0.01 ||
      flipX ||
      rotationDeg !== 0 ||
      autoTone ||
      strokes.length > 0 ||
      stickers.length > 0 ||
      extraTexts.some((t) => t.text.trim().length > 0) ||
      (typoStyle !== 'none' && Boolean(title.trim() || artist.trim())) ||
      showExplicit,
    [
      preset,
      edition,
      texture,
      grainAmount,
      softFocus,
      rgbSplit,
      flipX,
      rotationDeg,
      autoTone,
      strokes.length,
      stickers.length,
      extraTexts,
      typoStyle,
      title,
      artist,
      showExplicit,
    ],
  );

  const promptPhotoFirst = () => {
    toast.info(isEn ? 'Please upload a photo on the left first.' : '먼저 왼쪽에 사진을 올려주세요.');
    fileInputRef.current?.click();
  };

  const renderExportSquareCanvas = async (): Promise<HTMLCanvasElement> => {
    if (!photo) throw new Error('No photo loaded');
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 900))]);
    }
    const canvas = document.createElement('canvas');
    canvas.width = 3000;
    canvas.height = 3000;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new Error('Canvas unavailable');
    drawPhotoCoverToCanvas(ctx, photo.source, photo.width, photo.height, 3000, {
      ...renderOptions,
      rawOriginalPreview: false,
      applyExportSharpen: true,
      previewOverlay: undefined,
    });
    return canvas;
  };

  const exportCoverJpgWithXmp = async (
    canvas: HTMLCanvasElement,
  ): Promise<{ blob: Blob; quality: number }> => {
    const MAX_BYTES = 10 * 1024 * 1024;
    const xmp = isAiOrigin
      ? buildAiCompositeXmpPacket()
      : buildHumanPhotoXmpPacket(isEditedForXmp);
    const xmpReserve = new TextEncoder().encode(xmp).length + 64;
    const targetBytes = Math.max(1, MAX_BYTES - xmpReserve);
    let { blob, quality } = await exportCoverJpgUnderLimit(canvas, targetBytes);
    let finalBlob = await injectJpegXmpPacket(blob, xmp);
    if (finalBlob.size > MAX_BYTES) {
      for (const fallbackQ of [0.64, 0.56, 0.48]) {
        const retryBlob = await new Promise<Blob>((resolve, reject) => {
          canvas.toBlob(
            (b) => (b ? resolve(b) : reject(new Error('Failed to encode JPG cover'))),
            'image/jpeg',
            fallbackQ,
          );
        });
        const retryWithXmp = await injectJpegXmpPacket(retryBlob, xmp);
        blob = retryBlob;
        quality = fallbackQ;
        finalBlob = retryWithXmp;
        if (finalBlob.size <= MAX_BYTES) break;
      }
    }
    return { blob: finalBlob, quality };
  };

  const handleExportJpg = async () => {
    if (!requireLogin()) return;
    if (!photo) {
      promptPhotoFirst();
      return;
    }
    if (exporting) return;
    setExporting('jpg');
    trackFunnel('cover_editor', 'start');
    try {
      const canvas = await renderExportSquareCanvas();
      const { blob, quality } = await exportCoverJpgWithXmp(canvas);
      const stem = sanitizeCoverStem(title, photo.name);
      triggerBlobDownload(blob, `${stem}_3000x3000.jpg`);
      trackFunnel('cover_editor', 'success');
      const mb = (blob.size / (1024 * 1024)).toFixed(2);
      toast.success(
        isEn
          ? `Saved 3000×3000 JPG (${mb} MB, q=${quality})`
          : `앨범 커버 저장 완료 (3000×3000 JPG · ${mb} MB)`,
      );
    } catch {
      trackFunnel('cover_editor', 'fail');
      toast.error(isEn ? 'Failed to export JPG cover.' : '앨범 커버 저장 중 오류가 발생했습니다.');
    } finally {
      setExporting('');
    }
  };

  const handleExportPng = async () => {
    if (!requireLogin()) return;
    if (!photo) {
      promptPhotoFirst();
      return;
    }
    if (exporting) return;
    setExporting('png');
    trackFunnel('cover_editor', 'start');
    try {
      const canvas = await renderExportSquareCanvas();
      const rawBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png');
      });
      const xmp = isAiOrigin
        ? buildAiCompositeXmpPacket()
        : buildHumanPhotoXmpPacket(isEditedForXmp);
      const finalBlob = await injectPngXmpPacket(rawBlob, xmp);
      const stem = sanitizeCoverStem(title, photo.name);
      triggerBlobDownload(finalBlob, `${stem}_3000x3000.png`);
      trackFunnel('cover_editor', 'success');
      toast.success(
        isEn
          ? 'Saved lossless 3000×3000 PNG.'
          : isAiOrigin
            ? '무손실 3000×3000 PNG 저장 완료 (AI 편집 메타데이터 포함)'
            : '무손실 3000×3000 PNG 저장 완료 (AI 태그 미삽입)',
      );
    } catch {
      trackFunnel('cover_editor', 'fail');
      toast.error(isEn ? 'Failed to export PNG cover.' : 'PNG 저장 중 오류가 발생했습니다.');
    } finally {
      setExporting('');
    }
  };

  const handleExportStory = async () => {
    if (!requireLogin()) return;
    if (!photo) {
      promptPhotoFirst();
      return;
    }
    if (exporting) return;
    setExporting('story');
    trackFunnel('cover_editor', 'start');
    try {
      if (document.fonts?.ready) {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 900))]);
      }
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      drawPhotoStoryCoverToCanvas(ctx, photo.source, photo.width, photo.height, {
        ...renderOptions,
        rawOriginalPreview: false,
        previewOverlay: undefined,
      });
      const rawBlob = await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Story export failed'))), 'image/png');
      });
      const xmp = isAiOrigin
        ? buildAiCompositeXmpPacket()
        : buildHumanPhotoXmpPacket(isEditedForXmp);
      const finalBlob = await injectPngXmpPacket(rawBlob, xmp);
      const stem = sanitizeCoverStem(title, photo.name);
      triggerBlobDownload(finalBlob, `${stem}_1080x1920_story.png`);
      trackFunnel('cover_editor', 'success');
      toast.success(isEn ? 'Saved 9:16 story artwork.' : '9:16 스토리용 홍보 커버 저장 완료');
    } catch {
      trackFunnel('cover_editor', 'fail');
      toast.error(isEn ? 'Failed to export story image.' : '9:16 이미지 저장 중 오류가 발생했습니다.');
    } finally {
      setExporting('');
    }
  };

  const handleSendToRelease = async () => {
    if (!requireLogin()) return;
    if (!photo) {
      promptPhotoFirst();
      return;
    }
    if (isSamplePhoto) {
      toast.error(
        isEn
          ? 'Sample photos cannot be sent to Release. Please upload your own photo.'
          : '샘플 사진은 릴리즈로 보낼 수 없습니다. 내 사진을 업로드해 주세요.',
      );
      return;
    }
    if (exporting) return;
    setExporting('release');
    try {
      const canvas = await renderExportSquareCanvas();
      const { blob } = await exportCoverJpgWithXmp(canvas);
      const stem = sanitizeCoverStem(title, photo.name);
      const file = new File([blob], `${stem}_KKIRI_COVER_3000x3000.jpg`, { type: 'image/jpeg' });
      enqueueFile('cover', file, file.name, { isAiOrigin });
      toast.success(
        isEn
          ? '3000×3000 cover queued for Release.'
          : '3000×3000 앨범 커버를 릴리즈 대기열에 담았습니다.',
        {
          action: {
            label: isEn ? 'Open Release' : '릴리즈로 이동',
            onClick: () => navigate('/release'),
          },
        },
      );
    } catch {
      toast.error(isEn ? 'Failed to queue cover for Release.' : '릴리즈 대기열 전달 중 오류가 발생했습니다.');
    } finally {
      setExporting('');
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!photo || !previewCanvasRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);

    if (canvasMode === 'pen') {
      const rect = previewCanvasRef.current.getBoundingClientRect();
      const rawPressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : 0.65;
      const pt = normalizeStrokePoint(e.clientX, e.clientY, rect, rawPressure);
      const id = `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      drawingRef.current = {
        active: true,
        strokeId: id,
        lastX: pt.x,
        lastY: pt.y,
        lastTime: performance.now(),
      };
      const newStroke: PhotoPenStroke = {
        id,
        brush: penBrush,
        color: penColor,
        size: penSize,
        points: [pt],
      };
      setStrokes((prev) => [...prev, newStroke]);
      return;
    }

    if (canvasMode === 'text') {
      const rect = previewCanvasRef.current.getBoundingClientRect();
      const pt = normalizeStrokePoint(e.clientX, e.clientY, rect, 0.5);

      // 1. Hit-test stickers topmost-first
      const hitStickerId = findHitStickerLayerId(stickers, pt.x, pt.y);
      if (hitStickerId) {
        const sticker = stickers.find((s) => s.id === hitStickerId);
        if (sticker) {
          setActiveStickerId(sticker.id);
          dragStateRef.current = {
            active: true,
            mode: 'text',
            targetKind: 'sticker',
            targetId: sticker.id,
            startX: e.clientX,
            startY: e.clientY,
            startPanX: panX,
            startPanY: panY,
            startTextX: sticker.x,
            startTextY: sticker.y,
          };
          return;
        }
      }

      // 2. Hit-test extra text layers topmost-first
      const hitId = findHitTextLayerId(extraTexts, pt.x, pt.y);
      if (hitId) {
        const targetLayer = extraTexts.find((l) => l.id === hitId);
        if (targetLayer) {
          setActiveStickerId(null);
          setActiveTextId(targetLayer.id);
          dragStateRef.current = {
            active: true,
            mode: 'text',
            targetKind: 'extra',
            targetId: targetLayer.id,
            startX: e.clientX,
            startY: e.clientY,
            startPanX: panX,
            startPanY: panY,
            startTextX: targetLayer.x,
            startTextY: targetLayer.y,
          };
          return;
        }
      }

      // 3. Fallback to currently selected element (sticker -> extra -> main)
      if (detailTab === 'sticker' && activeSticker) {
        dragStateRef.current = {
          active: true,
          mode: 'text',
          targetKind: 'sticker',
          targetId: activeSticker.id,
          startX: e.clientX,
          startY: e.clientY,
          startPanX: panX,
          startPanY: panY,
          startTextX: activeSticker.x,
          startTextY: activeSticker.y,
        };
        return;
      }

      if (activeExtraLayer) {
        dragStateRef.current = {
          active: true,
          mode: 'text',
          targetKind: 'extra',
          targetId: activeExtraLayer.id,
          startX: e.clientX,
          startY: e.clientY,
          startPanX: panX,
          startPanY: panY,
          startTextX: activeExtraLayer.x,
          startTextY: activeExtraLayer.y,
        };
        return;
      }

      dragStateRef.current = {
        active: true,
        mode: 'text',
        targetKind: 'main',
        targetId: 'main',
        startX: e.clientX,
        startY: e.clientY,
        startPanX: panX,
        startPanY: panY,
        startTextX: textOffsetX,
        startTextY: textOffsetY,
      };
      return;
    }

    dragStateRef.current = {
      active: true,
      mode: 'pan',
      targetKind: 'main',
      targetId: 'main',
      startX: e.clientX,
      startY: e.clientY,
      startPanX: panX,
      startPanY: panY,
      startTextX: textOffsetX,
      startTextY: textOffsetY,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!previewCanvasRef.current) return;

    if (canvasMode === 'pen' && drawingRef.current.active) {
      const rect = previewCanvasRef.current.getBoundingClientRect();
      const now = performance.now();
      const dt = Math.max(4, now - drawingRef.current.lastTime);
      const tentative = normalizeStrokePoint(e.clientX, e.clientY, rect, 0.5);
      const dist = Math.hypot(tentative.x - drawingRef.current.lastX, tentative.y - drawingRef.current.lastY);
      if (dist < 0.0025) return;

      // Real stylus pressure when present; otherwise subtle velocity-based tapering
      const speed = dist / dt;
      const mousePressure = Math.max(0.32, Math.min(0.92, 0.88 - speed * 140));
      const pressure = e.pointerType === 'pen' && e.pressure > 0 ? e.pressure : mousePressure;
      const pt = normalizeStrokePoint(e.clientX, e.clientY, rect, pressure);

      drawingRef.current.lastX = pt.x;
      drawingRef.current.lastY = pt.y;
      drawingRef.current.lastTime = now;
      const activeId = drawingRef.current.strokeId;

      setStrokes((prev) =>
        prev.map((s) => (s.id === activeId ? { ...s, points: [...s.points, pt] } : s)),
      );
      return;
    }

    if (!dragStateRef.current.active) return;
    const rect = previewCanvasRef.current.getBoundingClientRect();
    if (dragStateRef.current.mode === 'text') {
      const dx = rect.width > 0 ? (e.clientX - dragStateRef.current.startX) / rect.width : 0;
      const dy = rect.height > 0 ? (e.clientY - dragStateRef.current.startY) / rect.height : 0;
      const { targetKind, targetId } = dragStateRef.current;

      if (targetKind === 'sticker') {
        const rawX = Math.max(0.05, Math.min(0.95, dragStateRef.current.startTextX + dx));
        const rawY = Math.max(0.05, Math.min(0.95, dragStateRef.current.startTextY + dy));
        const sx = snapNormalizedCoord(rawX, 0.5, 0.02);
        const sy = snapNormalizedCoord(rawY, 0.5, 0.02);
        setDragSnapGuides({ x: sx.snapped, y: sy.snapped });
        setStickers((prev) =>
          prev.map((s) => (s.id === targetId ? { ...s, x: sx.value, y: sy.value } : s)),
        );
        return;
      }

      if (targetKind === 'extra') {
        const rawX = Math.max(0.05, Math.min(0.95, dragStateRef.current.startTextX + dx));
        const rawY = Math.max(0.05, Math.min(0.95, dragStateRef.current.startTextY + dy));
        const sx = snapNormalizedCoord(rawX, 0.5, 0.02);
        const sy = snapNormalizedCoord(rawY, 0.5, 0.02);
        setDragSnapGuides({ x: sx.snapped, y: sy.snapped });
        setExtraTexts((prev) =>
          prev.map((l) => (l.id === targetId ? { ...l, x: sx.value, y: sy.value } : l)),
        );
        return;
      }

      // Free full-canvas dragging for main title/artist with magnetic center snap
      const rawOffX = Math.max(-0.88, Math.min(0.88, dragStateRef.current.startTextX + dx));
      const rawOffY = Math.max(-0.88, Math.min(0.88, dragStateRef.current.startTextY + dy));
      const baseX = typoStyle === 'modern' ? 0.075 : 0.5;
      const baseY =
        typoStyle === 'gallery'
          ? edition === 'poster_split'
            ? 0.86
            : 0.905
          : typoPosition === 'top'
            ? 0.12
            : 0.88;
      const sx = snapNormalizedCoord(baseX + rawOffX, 0.5, 0.02);
      const sy = snapNormalizedCoord(baseY + rawOffY, 0.5, 0.02);
      setDragSnapGuides({ x: sx.snapped, y: sy.snapped });
      setTextOffsetX(Math.max(-0.88, Math.min(0.88, sx.value - baseX)));
      setTextOffsetY(Math.max(-0.88, Math.min(0.88, sy.value - baseY)));
      return;
    }
    const scale = rect.width > 0 ? 1 / (rect.width * 0.45) : 0.005;
    const dx = (e.clientX - dragStateRef.current.startX) * scale;
    const dy = (e.clientY - dragStateRef.current.startY) * scale;
    setPanX(Math.max(-1, Math.min(1, dragStateRef.current.startPanX - dx)));
    setPanY(Math.max(-1, Math.min(1, dragStateRef.current.startPanY - dy)));
  };

  const handlePointerUp = () => {
    dragStateRef.current.active = false;
    drawingRef.current.active = false;
    setDragSnapGuides((prev) => (prev.x || prev.y ? { x: false, y: false } : prev));
  };

  const handleResetFraming = () => {
    setZoom(1);
    setPanX(0);
    setPanY(0);
    setFlipX(false);
    setRotationDeg(0);
  };

  const handleAddSticker = (kind: PhotoStickerKind) => {
    if (stickers.length >= 6) {
      toast.info(isEn ? 'Up to 6 stickers allowed.' : '스티커는 최대 6개까지 추가할 수 있어요.');
      return;
    }
    const id = `stk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const spots: Array<[number, number]> = [
      [0.8, 0.16],
      [0.2, 0.16],
      [0.8, 0.82],
      [0.2, 0.82],
      [0.5, 0.22],
      [0.5, 0.78],
    ];
    const [x, y] = spots[stickers.length % spots.length];
    const newSticker: PhotoStickerLayer = {
      id,
      kind,
      x,
      y,
      scale: kind === 'sparkle' || kind === 'heart' ? 0.95 : 1.0,
      color: kind === 'heart' ? '#ef4444' : '#ffffff',
      rotationDeg: 0,
    };
    setStickers((prev) => [...prev, newSticker]);
    setActiveStickerId(id);
    if (photo) setCanvasMode('text');
  };

  const handleUpdateSticker = (id: string, patch: Partial<PhotoStickerLayer>) => {
    setStickers((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const handleDeleteSticker = (id: string) => {
    setStickers((prev) => prev.filter((s) => s.id !== id));
    if (activeStickerId === id) setActiveStickerId(null);
  };

  const handleAddTextLayer = () => {
    if (extraTexts.length >= 6) {
      toast.info(isEn ? 'Up to 6 extra text layers allowed.' : '추가 텍스트는 최대 6개까지 만들 수 있어요.');
      return;
    }
    const id = `txt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const nextIdx = extraTexts.length;
    const presetFonts: PhotoFontFamily[] = ['caveat', 'bebas', 'syne', 'gowun_batang', 'mono', 'playfair'];
    const defaultFont = presetFonts[nextIdx % presetFonts.length];
    const newLayer: PhotoTextLayer = {
      id,
      text: '',
      x: 0.5,
      y: Math.min(0.68, 0.28 + nextIdx * 0.1),
      fontFamily: defaultFont,
      fontScale: 1,
      letterSpacing: defaultFont === 'caveat' ? 0 : 0.04,
      color: '#ffffff',
      align: 'center',
    };
    setExtraTexts((prev) => [...prev, newLayer]);
    setActiveTextId(id);
    if (photo) setCanvasMode('text');
    window.setTimeout(() => extraInputRef.current?.focus(), 40);
  };

  const handleUpdateExtraLayer = (id: string, patch: Partial<PhotoTextLayer>) => {
    setExtraTexts((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const handleDeleteExtraLayer = (id: string) => {
    setExtraTexts((prev) => prev.filter((l) => l.id !== id));
    if (activeTextId === id) setActiveTextId('main');
  };

  const handleUndoStroke = () => {
    setStrokes((prev) => prev.slice(0, -1));
  };

  const canvasCursorClass =
    canvasMode === 'pen'
      ? 'cursor-crosshair'
      : canvasMode === 'text'
        ? 'cursor-move'
        : 'cursor-grab active:cursor-grabbing';

  return (
    <div className="app-stage-container">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
        className="hidden"
        onChange={(e) => {
          const picked = e.target.files?.[0];
          e.target.value = '';
          void handleLoadFile(picked);
        }}
      />

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-12">
          {/* Left 6 Cols: Balanced 50:50 Canvas, Tool Switcher, Pen Bar & Streaming Preview */}
          <div className="lg:sticky lg:top-4 lg:col-span-6">
            <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#121216] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:p-5">
              {/* 3-Mode Canvas Bar */}
              <div
                aria-disabled={!photo}
                className={`grid grid-cols-3 gap-1 rounded-xl border border-white/[0.08] bg-[#0d0d11] p-1 transition ${
                  !photo ? 'pointer-events-none select-none opacity-45' : ''
                }`}
              >
                {(
                  [
                    { id: 'pan', icon: Move, ko: '구도 이동', en: 'Frame' },
                    { id: 'text', icon: Type, ko: '요소 이동', en: 'Move' },
                    { id: 'pen', icon: PenTool, ko: '펜 그리기', en: 'Draw' },
                  ] as const
                ).map((item) => {
                  const Icon = item.icon;
                  const active = canvasMode === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setCanvasMode(item.id)}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11.5px] font-bold transition ${
                        active
                          ? 'bg-[#1ed760]/18 text-[#4ade80] shadow-inner'
                          : 'text-zinc-400 hover:bg-white/[0.04] hover:text-zinc-200'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{isEn ? item.en : item.ko}</span>
                    </button>
                  );
                })}
              </div>

              {/* Square Preview Canvas or Integrated Dropzone Slot (full-width on mobile, larger 440px on desktop) */}
              <div className="mx-auto w-full lg:max-w-[440px]">
              {!photo ? (
                <div
                  onClick={() => {
                    if (!requireLogin()) return;
                    fileInputRef.current?.click();
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    if (!requireLogin()) return;
                    void handleLoadFile(e.dataTransfer?.files?.[0]);
                  }}
                  className={`relative flex aspect-square w-full cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed px-5 text-center transition ${
                    dragActive
                      ? 'border-[#1ed760] bg-[#0f1612]'
                      : 'border-[#1ed760]/35 bg-[#0d0d11] hover:border-[#1ed760]/70 hover:bg-[#0f1310]'
                  }`}
                >
                  <div
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:20px_20px]"
                    aria-hidden="true"
                  />
                  <div
                    className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-[radial-gradient(ellipse_at_top,rgba(30,215,96,0.12),transparent_70%)]"
                    aria-hidden="true"
                  />
                  <img
                    src="/assets/studio/kkiri/kkiri-artist.webp"
                    alt="KKIRI 커버 아티스트"
                    className="relative z-10 mb-2.5 h-20 w-20 object-contain drop-shadow-[0_8px_18px_rgba(30,215,96,0.22)]"
                  />
                  <div className="relative z-10 text-[14.5px] font-extrabold text-white">
                    {decoding ? (
                      isEn ? 'Loading photo...' : '사진 불러오는 중...'
                    ) : !user ? (
                      isEn ? 'Sign in to upload your photo' : '로그인하고 내 사진 올리기'
                    ) : (
                      <>
                        <span className="sm:hidden">{isEn ? 'Select my photo' : '내 사진 선택하기'}</span>
                        <span className="hidden sm:inline">
                          {isEn ? 'Select photo or drop here' : '내 사진 선택 또는 끌어다 놓기'}
                        </span>
                      </>
                    )}
                  </div>
                  <p className="mt-1.5 text-[12px] leading-relaxed text-zinc-400">
                    {!user
                      ? isEn
                        ? 'Free account required · Unlimited & 0 Shells'
                        : '무료 로그인 후 저장 · 조개 0개 무제한'
                      : isEn
                        ? 'Local browser edit · Unlimited free'
                        : '브라우저 로컬 보정 · 무료 무제한'}
                  </p>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void (async () => {
                        try {
                          const sampleFile = await buildSampleCoverPhotoFile();
                          if (!title.trim()) setTitle(isEn ? 'Midnight Signal' : '새벽의 잔상');
                          if (!artist.trim()) setArtist('KKIRI Studio');
                          await handleLoadFile(sampleFile, {
                            isAiOrigin: false,
                            preserveTitle: true,
                            isSample: true,
                          });
                        } catch {
                          toast.error(
                            isEn ? 'Could not load sample photo.' : '샘플 사진을 불러오지 못했습니다.',
                          );
                        }
                      })();
                    }}
                    className="mt-3 inline-flex items-center gap-1.5 rounded-xl border border-[#1ed760]/45 bg-[#1ed760]/12 px-3.5 py-2 text-[12px] font-bold text-[#4ade80] transition hover:border-[#1ed760]/75 hover:bg-[#1ed760]/20 cursor-pointer"
                  >
                    <ImagePlus className="h-3.5 w-3.5" />
                    <span>{isEn ? 'Try with Sample Photo' : '샘플 사진으로 먼저 체험하기'}</span>
                  </button>
                  <span className="mt-2.5 rounded-md border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10.5px] font-semibold text-zinc-400">
                    {!user ? (isEn ? 'FREE SIGN IN TO SAVE' : '저장 시 무료 로그인 · 조개 0개') : 'JPG · PNG · WebP'}
                  </span>
                  {onSwitchToAiCover && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onSwitchToAiCover();
                      }}
                      className="mt-3 inline-flex items-center gap-1 text-[11.5px] font-semibold text-zinc-400 underline underline-offset-4 transition hover:text-[#4ade80]"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>
                        {isEn ? 'No photo? Try AI Artwork →' : '사진이 없다면 AI 아트워크 →'}
                      </span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="relative overflow-hidden rounded-xl border border-white/[0.08] bg-[#0b0b0f]">
                  <canvas
                    ref={previewCanvasRef}
                    width={600}
                    height={600}
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className={`block aspect-square w-full touch-none select-none ${canvasCursorClass}`}
                  />
                  {holdingCompare && (
                    <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-black/75 px-2 py-0.5 text-[10.5px] font-bold text-zinc-100 backdrop-blur-sm">
                      {isEn ? 'ORIGINAL' : '원본 사진'}
                    </span>
                  )}
                  <button
                    type="button"
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setHoldingCompare(true);
                    }}
                    onPointerUp={() => setHoldingCompare(false)}
                    onPointerLeave={() => setHoldingCompare(false)}
                    onPointerCancel={() => setHoldingCompare(false)}
                    className="absolute bottom-2.5 right-2.5 inline-flex select-none items-center gap-1 rounded-lg border border-white/20 bg-black/65 px-2.5 py-1 text-[10.5px] font-bold text-zinc-100 backdrop-blur-sm transition hover:bg-black/80 active:scale-95"
                  >
                    <Eye className="h-3 w-3" />
                    <span>{isEn ? 'Hold Original' : '원본 비교'}</span>
                  </button>
                </div>
              )}
              </div>

              {/* Inline Pen Drawing Toolbar */}
              {canvasMode === 'pen' && (
                <div className="space-y-2.5 rounded-xl border border-white/[0.09] bg-[#0b0b0f] p-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1">
                      {PHOTO_PEN_BRUSHES.map((b) => {
                        const active = penBrush === b.id;
                        return (
                          <button
                            key={b.id}
                            type="button"
                            onClick={() => setPenBrush(b.id)}
                            className={`rounded-md border px-2 py-1 text-[11px] font-bold transition ${
                              active
                                ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]'
                                : 'border-white/10 bg-white/[0.03] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {isEn ? b.en : b.ko}
                          </button>
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={strokes.length === 0}
                        onClick={handleUndoStroke}
                        title={isEn ? 'Undo' : '되돌리기'}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-white/12 bg-white/[0.04] px-2 text-[11px] font-semibold text-zinc-200 transition hover:bg-white/[0.09] disabled:opacity-35"
                      >
                        <Undo2 className="h-3 w-3" />
                        <span>{isEn ? 'Undo' : '되돌리기'}</span>
                      </button>
                      <button
                        type="button"
                        disabled={strokes.length === 0}
                        onClick={() => setStrokes([])}
                        title={isEn ? 'Clear drawings' : '지우기'}
                        className="inline-flex h-7 items-center gap-1 rounded-md border border-white/12 bg-white/[0.04] px-2 text-[11px] font-semibold text-zinc-300 transition hover:border-red-400/40 hover:text-red-300 disabled:opacity-35"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{isEn ? 'Clear' : '지우기'}</span>
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      {penSwatches.map((hex, i) => {
                        const active = penColor.toLowerCase() === hex.toLowerCase();
                        return (
                          <button
                            key={`${hex}-${i}`}
                            type="button"
                            onClick={() => setPenColor(hex)}
                            aria-label={hex}
                            className={`h-5 w-5 rounded-full border transition ${
                              active ? 'scale-110 border-[#1ed760] ring-2 ring-[#1ed760]/40' : 'border-white/25'
                            }`}
                            style={{ backgroundColor: hex }}
                          />
                        );
                      })}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Eraser className="h-3 w-3 text-zinc-500" />
                      <input
                        type="range"
                        min={0.004}
                        max={0.028}
                        step={0.001}
                        value={penSize}
                        onChange={(e) => setPenSize(Number(e.target.value))}
                        className="h-1.5 w-20 cursor-pointer accent-[#1ed760]"
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Zoom & Framing Controls */}
              <div
                aria-disabled={!photo}
                className={`flex items-center gap-1.5 transition ${
                  !photo ? 'pointer-events-none select-none opacity-45' : ''
                }`}
              >
                <span className="shrink-0 text-[11px] font-bold text-zinc-400">
                  {isEn ? 'Zoom' : '확대'}
                </span>
                <input
                  type="range"
                  min={1}
                  max={2.5}
                  step={0.02}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="h-1.5 min-w-0 flex-1 cursor-pointer accent-[#1ed760]"
                />
                <span className="font-mono-code w-8 shrink-0 text-right text-[11px] font-bold text-zinc-300">
                  {zoom.toFixed(1)}x
                </span>
                <button
                  type="button"
                  onClick={() => setFlipX((v) => !v)}
                  title={isEn ? 'Flip horizontally' : '좌우 반전'}
                  className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border transition ${
                    flipX
                      ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]'
                      : 'border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <FlipHorizontal2 className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setRotationDeg((d) => (((d + 90) % 360) as 0 | 90 | 180 | 270))}
                  title={isEn ? 'Rotate 90° clockwise' : '90° 회전'}
                  className={`inline-flex h-7 shrink-0 items-center justify-center gap-0.5 rounded-lg border px-1.5 transition ${
                    rotationDeg !== 0
                      ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]'
                      : 'border-white/12 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  <RotateCw className="h-3 w-3" />
                  <span className="font-mono-code text-[10px] font-bold">90°</span>
                </button>
                <button
                  type="button"
                  onClick={handleResetFraming}
                  title={isEn ? 'Reset framing (zoom/pan/flip/rotate)' : '구도 초기화 (확대·이동·반전·회전)'}
                  className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-white/12 bg-white/[0.04] text-zinc-300 transition hover:border-white/25 hover:text-white"
                >
                  <Focus className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Compact Quality Audit Pills + Replace / Full Reset Actions */}
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-semibold">
                {isSamplePhoto && photo && (
                  <span className="rounded-md border border-[#1ed760]/40 bg-[#1ed760]/12 px-2 py-0.5 text-[#4ade80]">
                    {isEn ? 'Sample Preview' : '샘플 체험 중'}
                  </span>
                )}
                {isAiOrigin && (
                  <span className="rounded-md border border-sky-400/40 bg-sky-500/12 px-2 py-0.5 text-sky-200">
                    {isEn ? 'AI Artwork Linked' : 'AI 아트워크 연동'}
                  </span>
                )}
                {resAudit && (
                  <span
                    title={isEn ? resAudit.noteEn : resAudit.noteKo}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 ${
                      resAudit.tier === 'optimal'
                        ? 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#4ade80]'
                        : resAudit.tier === 'good'
                          ? 'border-sky-400/35 bg-sky-500/10 text-sky-300'
                          : 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {resAudit.tier === 'low' ? (
                      <AlertTriangle className="h-3 w-3" />
                    ) : (
                      <CheckCircle2 className="h-3 w-3" />
                    )}
                    <span>{isEn ? resAudit.labelEn : resAudit.labelKo}</span>
                  </span>
                )}
                {typoStyle !== 'none' && (title.trim() || artist.trim()) && (
                  <span
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 ${
                      renderReport.passesContrast
                        ? 'border-[#1ed760]/35 bg-[#1ed760]/10 text-[#4ade80]'
                        : 'border-amber-400/40 bg-amber-500/10 text-amber-200'
                    }`}
                  >
                    {isEn
                      ? `Contrast ${renderReport.contrastRatio.toFixed(1)}:1`
                      : `가독성 ${renderReport.contrastRatio.toFixed(1)}:1`}
                  </span>
                )}
                {strokes.length > 0 && (
                  <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-zinc-300">
                    {isEn ? `${strokes.length} strokes` : `펜 획 ${strokes.length}`}
                  </span>
                )}
                {stickers.length > 0 && (
                  <span className="rounded-md border border-[#1ed760]/35 bg-[#1ed760]/10 px-2 py-0.5 text-[#4ade80]">
                    {isEn ? `${stickers.length} stickers` : `스티커 ${stickers.length}`}
                  </span>
                )}
                <div className="ml-auto flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      if (!requireLogin()) return;
                      if (photo) {
                        setConfirmAction('replace');
                      } else {
                        fileInputRef.current?.click();
                      }
                    }}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/12 bg-white/[0.04] px-2 py-1 text-[10.5px] font-semibold text-zinc-200 transition hover:border-white/25 hover:bg-white/[0.08]"
                  >
                    <Upload className="h-3 w-3" />
                    <span>{isEn ? 'Replace' : '사진 교체'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!photo}
                    onClick={() => setConfirmAction('reset')}
                    className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-red-400/25 bg-red-500/[0.08] px-2 py-1 text-[10.5px] font-semibold text-red-200 transition hover:border-red-400/45 hover:bg-red-500/16 disabled:opacity-35"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{isEn ? 'Reset' : '사진 초기화'}</span>
                  </button>
                </div>
              </div>

              {textWarnings.length > 0 && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-[11.5px] leading-snug text-amber-100">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" />
                  <div>
                    <strong className="text-amber-200">
                      {isEn ? 'Distributor text alert (COV-02):' : '유통 반려 주의 (COV-02):'}
                    </strong>{' '}
                    {textWarnings.map((w) => w.token).join(', ')} —{' '}
                    {isEn ? textWarnings[0].reasonEn : textWarnings[0].reasonKo}
                  </div>
                </div>
              )}

              {/* Compact 1-Row Streaming App Preview (Now Playing + 01 Chart Thumb) */}
              <div className="flex items-center gap-2.5 rounded-xl border border-white/[0.06] bg-[#0b0b0f] p-2">
                {thumbUrl && photo ? (
                  <img
                    src={thumbUrl}
                    alt=""
                    className="h-11 w-11 shrink-0 rounded-lg border border-white/10 object-cover shadow-md"
                  />
                ) : (
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#16161d] text-zinc-600">
                    <ImagePlus className="h-4 w-4" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[12px] font-extrabold text-zinc-100">
                    {title.trim() || (isEn ? 'Untitled Release' : '앨범 제목 미입력')}
                  </div>
                  <div className="truncate text-[10.5px] text-zinc-400">
                    {artist.trim() || (isEn ? 'Artist Name' : '아티스트명')}
                  </div>
                  <div className="mt-1 flex items-center gap-1.5">
                    <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div className="h-full w-2/5 rounded-full bg-[#1ed760]" />
                    </div>
                    <span className="font-mono-code text-[9px] text-zinc-500">1:12</span>
                  </div>
                </div>
                <span className="flex h-6.5 w-6.5 shrink-0 items-center justify-center rounded-full bg-[#1ed760] text-[#09090b]">
                  <Play className="h-3 w-3 fill-current" />
                </span>
                <div className="hidden items-center gap-1.5 border-l border-white/[0.07] pl-2.5 sm:flex" title={isEn ? 'Chart list size' : '차트 목록 크기 미리보기'}>
                  <span className="font-mono-code text-[10.5px] font-extrabold text-[#4ade80]">01</span>
                  {thumbUrl && photo ? (
                    <img
                      src={thumbUrl}
                      alt=""
                      className="h-8 w-8 shrink-0 rounded border border-white/10 object-cover"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded border border-white/10 bg-[#16161d] text-zinc-600">
                      <ImagePlus className="h-3 w-3" />
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Right 6 Cols: 1. Lookbooks -> 2. Typo / Grade / Sticker Sub-tabs -> 3. Simplified Export */}
          <div className="space-y-4 lg:col-span-6">
            {/* 1. One-Click Album Lookbooks */}
            <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-[13px] font-extrabold text-zinc-100">
                  {isEn ? '1. One-Click Lookbook' : '1. 원클릭 앨범 스타일'}
                </h3>
                {!photo ? (
                  <span className="rounded-md border border-[#1ed760]/30 bg-[#0d2918] px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                    {isEn ? 'Upload photo to enable' : '사진 선택 시 활성화'}
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setAutoTone((v) => !v);
                      setActiveLookbook('custom');
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition ${
                      autoTone
                        ? 'border-[#1ed760]/60 bg-[#1ed760]/15 text-[#4ade80]'
                        : 'border-white/12 bg-[#0b0b0f] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Wand2 className="h-3 w-3" />
                    <span>{isEn ? 'Auto Tone' : '자동 보정'}</span>
                  </button>
                )}
              </div>
              <div
                aria-disabled={!photo}
                className={`grid grid-cols-2 gap-1.5 transition sm:grid-cols-3 ${
                  !photo ? 'pointer-events-none select-none opacity-45' : ''
                }`}
              >
                {PHOTO_LOOKBOOK_PRESETS.map((lb) => {
                  const active = activeLookbook === lb.id;
                  return (
                    <button
                      key={lb.id}
                      type="button"
                      onClick={() => applyLookbook(lb)}
                      className={`group rounded-xl border px-2.5 py-2 text-left transition lg:py-1.5 ${
                        active
                          ? 'border-[#1ed760]/70 bg-[#1ed760]/12 text-white'
                          : 'border-white/[0.08] bg-[#0b0b0f] text-zinc-300 hover:border-white/20'
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span
                          className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/25"
                          style={{
                            background: `linear-gradient(135deg, ${lb.swatch[0]} 0%, ${lb.swatch[1]} 100%)`,
                          }}
                        />
                        <span className="truncate text-[11.5px] font-extrabold">
                          {isEn ? lb.en : lb.ko}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[10px] text-zinc-400">
                        {isEn ? lb.descEn : lb.descKo}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 2. Title & Detail Editor (3 Clean Sub-tabs) */}
            <div className="space-y-3 rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
              <div
                aria-disabled={!photo}
                className={`space-y-2.5 transition ${
                  !photo ? 'pointer-events-none select-none opacity-45' : ''
                }`}
              >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl border border-white/[0.08] bg-[#0d0d11] p-1">
                  <button
                    type="button"
                    onClick={() => setDetailTab('typo')}
                    className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold transition ${
                      detailTab === 'typo'
                        ? 'bg-[#1ed760]/16 text-[#4ade80]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {isEn ? 'Title & Fonts' : '제목 · 타이포'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('grade')}
                    className={`rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold transition ${
                      detailTab === 'grade'
                        ? 'bg-[#1ed760]/16 text-[#4ade80]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {isEn ? 'Grade & Frame' : '색보정 · 프레임'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDetailTab('sticker')}
                    className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11.5px] font-extrabold transition ${
                      detailTab === 'sticker'
                        ? 'bg-[#1ed760]/16 text-[#4ade80]'
                        : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    <Sticker className="h-3 w-3" />
                    <span>{isEn ? 'Stickers' : '스티커'}</span>
                  </button>
                </div>
                {detailTab === 'typo' && (
                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11.5px] font-semibold text-zinc-300">
                    <input
                      type="checkbox"
                      checked={showExplicit}
                      onChange={(e) => setShowExplicit(e.target.checked)}
                      className="accent-[#1ed760]"
                    />
                    <span>19금 (Explicit)</span>
                  </label>
                )}
              </div>

              {detailTab === 'typo' ? (
                <div className="space-y-3">
                  {activeExtraLayer ? (
                    <div className="space-y-3 rounded-xl border border-[#1ed760]/30 bg-[#1ed760]/[0.04] p-3">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => setActiveTextId('main')}
                          className="rounded-lg border border-white/12 bg-[#0b0b0f] px-2.5 py-1 text-[11px] font-bold text-zinc-300 hover:border-white/25 hover:text-white"
                        >
                          {isEn ? '← Back to Main Title' : '← 메인 제목으로'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteExtraLayer(activeExtraLayer.id)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-red-400/30 bg-red-500/10 px-3 py-1 text-[11.5px] font-bold text-red-300 transition hover:bg-red-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>{isEn ? 'Delete' : '삭제'}</span>
                        </button>
                      </div>
                      <input
                        ref={extraInputRef}
                        type="text"
                        value={activeExtraLayer.text}
                        onChange={(e) =>
                          handleUpdateExtraLayer(activeExtraLayer.id, { text: e.target.value })
                        }
                        maxLength={60}
                        placeholder={
                          isEn
                            ? 'Extra text (e.g. feat. Artist, 2026, Side A)'
                            : '추가할 문구 입력 (예: feat. 이름, 2026, Side A)'
                        }
                        className="w-full rounded-xl border border-white/[0.12] bg-[#0b0b0f] px-3 py-2 text-[13px] font-semibold text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/60 focus:outline-none"
                      />

                      {/* Independent Font Picker */}
                      <div className="flex flex-wrap gap-1.5">
                        {PHOTO_FONT_OPTIONS.map((f) => {
                          const active = activeExtraLayer.fontFamily === f.id;
                          return (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() =>
                                handleUpdateExtraLayer(activeExtraLayer.id, { fontFamily: f.id })
                              }
                              style={{ fontFamily: f.cssFamily }}
                              className={`rounded-lg border px-2.5 py-1 text-[12px] font-bold transition ${
                                active
                                  ? 'border-[#1ed760]/65 bg-[#1ed760]/18 text-[#4ade80]'
                                  : 'border-white/[0.08] bg-[#0b0b0f] text-zinc-300 hover:border-white/20'
                              }`}
                            >
                              {isEn ? f.en : f.ko}
                            </button>
                          );
                        })}
                      </div>

                      {/* Independent Size, Tracking & Tilt Sliders */}
                      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                            <span>{isEn ? 'Text Size' : '글자 크기'}</span>
                            <span className="font-mono-code text-zinc-200">
                              {Math.round(activeExtraLayer.fontScale * 100)}%
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0.6}
                            max={2}
                            step={0.02}
                            value={activeExtraLayer.fontScale}
                            onChange={(e) =>
                              handleUpdateExtraLayer(activeExtraLayer.id, {
                                fontScale: Number(e.target.value),
                              })
                            }
                            className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                            <span>{isEn ? 'Letter Spacing' : '자간'}</span>
                            <span className="font-mono-code text-zinc-200">
                              {Math.round(activeExtraLayer.letterSpacing * 100)}
                            </span>
                          </div>
                          <input
                            type="range"
                            min={0}
                            max={0.22}
                            step={0.01}
                            value={activeExtraLayer.letterSpacing}
                            onChange={(e) =>
                              handleUpdateExtraLayer(activeExtraLayer.id, {
                                letterSpacing: Number(e.target.value),
                              })
                            }
                            className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                          />
                        </div>
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                            <span>{isEn ? 'Tilt' : '기울기'}</span>
                            <span className="font-mono-code text-zinc-200">
                              {Math.round(activeExtraLayer.rotationDeg ?? 0)}°
                            </span>
                          </div>
                          <input
                            type="range"
                            min={-30}
                            max={30}
                            step={1}
                            value={activeExtraLayer.rotationDeg ?? 0}
                            onChange={(e) =>
                              handleUpdateExtraLayer(activeExtraLayer.id, {
                                rotationDeg: Number(e.target.value),
                              })
                            }
                            className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                          />
                        </div>
                      </div>

                      {/* Text Effect Pills */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="mr-1 text-[10.5px] font-bold text-zinc-400">
                          {isEn ? 'Effect' : '글자 효과'}
                        </span>
                        {PHOTO_TEXT_EFFECT_OPTIONS.map((ef) => {
                          const active = (activeExtraLayer.effect ?? 'none') === ef.id;
                          return (
                            <button
                              key={ef.id}
                              type="button"
                              onClick={() =>
                                handleUpdateExtraLayer(activeExtraLayer.id, { effect: ef.id })
                              }
                              className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                                active
                                  ? 'border-[#1ed760]/60 bg-[#1ed760]/18 text-[#4ade80]'
                                  : 'border-white/10 bg-[#0b0b0f] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              {isEn ? ef.en : ef.ko}
                            </button>
                          );
                        })}
                      </div>

                      {/* Color Swatches & Center Reset */}
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          {penSwatches.map((hex, i) => {
                            const active = activeExtraLayer.color.toLowerCase() === hex.toLowerCase();
                            return (
                              <button
                                key={`${hex}-${i}`}
                                type="button"
                                onClick={() =>
                                  handleUpdateExtraLayer(activeExtraLayer.id, { color: hex })
                                }
                                aria-label={hex}
                                className={`h-5 w-5 rounded-full border transition ${
                                  active
                                    ? 'scale-110 border-[#1ed760] ring-2 ring-[#1ed760]/40'
                                    : 'border-white/25'
                                }`}
                                style={{ backgroundColor: hex }}
                              />
                            );
                          })}
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            handleUpdateExtraLayer(activeExtraLayer.id, {
                              x: 0.5,
                              y: 0.5,
                              rotationDeg: 0,
                            })
                          }
                          className="rounded-md border border-white/12 bg-white/[0.04] px-2.5 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.08]"
                        >
                          {isEn ? 'Center' : '가운데 정렬'}
                        </button>
                      </div>
                      <p className="text-[11px] text-zinc-400">
                        {isEn
                          ? 'Drag directly in "Move" canvas mode to place this layer anywhere.'
                          : '왼쪽 캔버스 [요소 이동] 모드에서 화면 어디든 자유롭게 드래그하세요.'}
                      </p>
                    </div>
                  ) : (
                    <>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <input
                          type="text"
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          maxLength={48}
                          placeholder={isEn ? 'Album / Track Title' : '앨범명 또는 곡명'}
                          className="w-full rounded-xl border border-white/[0.12] bg-[#0b0b0f] px-3 py-2 text-[13px] font-semibold text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/60 focus:outline-none lg:py-1.5"
                        />
                        <input
                          type="text"
                          value={artist}
                          onChange={(e) => setArtist(e.target.value)}
                          maxLength={36}
                          placeholder={isEn ? 'Artist Name' : '아티스트명'}
                          className="w-full rounded-xl border border-white/[0.12] bg-[#0b0b0f] px-3 py-2 text-[13px] font-semibold text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/60 focus:outline-none lg:py-1.5"
                        />
                      </div>

                      {/* Layout Style Pills */}
                      <div className="flex flex-wrap gap-1.5">
                        {PHOTO_TYPO_OPTIONS.map((opt) => {
                          const active = typoStyle === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              onClick={() => {
                                setTypoStyle(opt.id);
                                setActiveLookbook('custom');
                              }}
                              className={`rounded-lg border px-2.5 py-1.5 text-[11.5px] font-bold transition ${
                                active
                                  ? 'border-[#1ed760]/65 bg-[#1ed760]/15 text-[#4ade80]'
                                  : 'border-white/[0.1] bg-[#0b0b0f] text-zinc-400 hover:text-zinc-200'
                              }`}
                            >
                              {isEn ? opt.en : opt.ko}
                            </button>
                          );
                        })}
                      </div>

                      {typoStyle !== 'none' && (
                        <>
                          {/* Pro Font Picker */}
                          <div className="flex flex-wrap gap-1.5">
                            {PHOTO_FONT_OPTIONS.map((f) => {
                              const active = fontFamily === f.id;
                              return (
                                <button
                                  key={f.id}
                                  type="button"
                                  onClick={() => {
                                    setFontFamily(f.id);
                                    setActiveLookbook('custom');
                                  }}
                                  style={{ fontFamily: f.cssFamily }}
                                  className={`rounded-lg border px-2.5 py-1 text-[12px] font-bold transition ${
                                    active
                                      ? 'border-[#1ed760]/65 bg-[#1ed760]/15 text-[#4ade80]'
                                      : 'border-white/[0.08] bg-[#0b0b0f] text-zinc-300 hover:border-white/20'
                                  }`}
                                >
                                  {isEn ? f.en : f.ko}
                                </button>
                              );
                            })}
                          </div>

                          {/* Core Text Size Slider */}
                          <div className="space-y-1">
                            <div className="flex items-center justify-between text-[11.5px] font-semibold text-zinc-400">
                              <span>{isEn ? 'Text Size' : '글자 크기'}</span>
                              <span className="font-mono-code text-zinc-200">
                                {Math.round(fontScale * 100)}%
                              </span>
                            </div>
                            <input
                              type="range"
                              min={0.7}
                              max={1.5}
                              step={0.02}
                              value={fontScale}
                              onChange={(e) => setFontScale(Number(e.target.value))}
                              className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                            />
                          </div>
                        </>
                      )}

                      {/* Collapsible Advanced Typography Controls */}
                      <div className="rounded-xl border border-white/[0.08] bg-[#0b0b0f]/70">
                        <button
                          type="button"
                          onClick={() => setShowAdvTypo((v) => !v)}
                          aria-expanded={showAdvTypo || extraTexts.length > 0 || mainTextEffect !== 'none'}
                          className="flex w-full items-center justify-between gap-2 px-3 py-2 text-[11.5px] font-bold text-zinc-300 transition hover:text-white cursor-pointer"
                        >
                          <span>
                            {isEn
                              ? 'Advanced Typography (Spacing · Effects · Extra Text)'
                              : '고급 타이포 설정 (자간 · 글자 효과 · 추가 문구)'}
                          </span>
                          <ChevronDown
                            className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform ${
                              showAdvTypo || extraTexts.length > 0 || mainTextEffect !== 'none'
                                ? 'rotate-180'
                                : ''
                            }`}
                          />
                        </button>
                        {(showAdvTypo || extraTexts.length > 0 || mainTextEffect !== 'none') && (
                          <div className="space-y-3 border-t border-white/[0.07] px-3 py-2.5">
                            {/* Text Layer Strip: Main Title + Added Layers + Add Button */}
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setActiveTextId('main')}
                                className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                  activeTextId === 'main'
                                    ? 'border-[#1ed760]/65 bg-[#1ed760]/16 text-[#4ade80]'
                                    : 'border-white/10 bg-[#0b0b0f] text-zinc-400 hover:text-zinc-200'
                                }`}
                              >
                                {isEn ? 'Main Title' : '메인 제목'}
                              </button>
                              {extraTexts.map((layer, idx) => {
                                const active = activeTextId === layer.id;
                                const label = layer.text.trim()
                                  ? layer.text.trim().slice(0, 10)
                                  : isEn
                                    ? `Text ${idx + 1}`
                                    : `텍스트 ${idx + 1}`;
                                return (
                                  <span
                                    key={layer.id}
                                    className={`inline-flex items-center gap-1 rounded-lg border py-1 pl-2.5 pr-1 text-[11px] font-bold transition ${
                                      active
                                        ? 'border-[#1ed760]/65 bg-[#1ed760]/18 text-[#4ade80]'
                                        : 'border-white/10 bg-[#0b0b0f] text-zinc-300 hover:border-white/25'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={() => setActiveTextId(layer.id)}
                                      className="cursor-pointer"
                                    >
                                      {label}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleDeleteExtraLayer(layer.id)}
                                      aria-label={isEn ? 'Delete layer' : '텍스트 삭제'}
                                      className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-red-300"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </span>
                                );
                              })}
                              <button
                                type="button"
                                disabled={extraTexts.length >= 6}
                                onClick={handleAddTextLayer}
                                className="inline-flex items-center gap-1 rounded-lg border border-dashed border-[#1ed760]/45 bg-[#1ed760]/[0.07] px-2.5 py-1 text-[11px] font-bold text-[#4ade80] transition hover:bg-[#1ed760]/15 disabled:opacity-40"
                              >
                                <Plus className="h-3 w-3" />
                                <span>{isEn ? 'Add Text' : '텍스트 추가'}</span>
                              </button>
                            </div>

                            {typoStyle !== 'none' && (
                              <>
                                {/* Tracking Slider */}
                                <div className="space-y-1">
                                  <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                                    <span>{isEn ? 'Letter Spacing' : '자간'}</span>
                                    <span className="font-mono-code text-zinc-200">
                                      {Math.round(letterSpacing * 100)}
                                    </span>
                                  </div>
                                  <input
                                    type="range"
                                    min={0}
                                    max={0.22}
                                    step={0.01}
                                    value={letterSpacing}
                                    onChange={(e) => setLetterSpacing(Number(e.target.value))}
                                    className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                                  />
                                </div>

                                {/* Text Effect Pills */}
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="mr-1 text-[11px] font-bold text-zinc-400">
                                    {isEn ? 'Effect' : '글자 효과'}
                                  </span>
                                  {PHOTO_TEXT_EFFECT_OPTIONS.map((ef) => {
                                    const active = mainTextEffect === ef.id;
                                    return (
                                      <button
                                        key={ef.id}
                                        type="button"
                                        onClick={() => setMainTextEffect(ef.id)}
                                        className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold transition ${
                                          active
                                            ? 'border-[#1ed760]/60 bg-[#1ed760]/16 text-[#4ade80]'
                                            : 'border-white/10 bg-[#0b0b0f] text-zinc-400 hover:text-zinc-200'
                                        }`}
                                      >
                                        {isEn ? ef.en : ef.ko}
                                      </button>
                                    );
                                  })}
                                </div>

                                {/* Position, Color, Scrim */}
                                <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px]">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {typoStyle !== 'gallery' &&
                                      (['bottom', 'top'] as const).map((pos) => (
                                        <button
                                          key={pos}
                                          type="button"
                                          onClick={() => {
                                            setTypoPosition(pos);
                                            setTextOffsetY(0);
                                          }}
                                          className={`rounded-md border px-2 py-1 font-semibold transition ${
                                            typoPosition === pos
                                              ? 'border-[#1ed760]/60 bg-[#1ed760]/16 text-[#4ade80]'
                                              : 'border-white/10 bg-[#0b0b0f] text-zinc-400'
                                          }`}
                                        >
                                          {pos === 'bottom' ? (isEn ? 'Bottom' : '하단') : isEn ? 'Top' : '상단'}
                                        </button>
                                      ))}
                                    {(['auto', 'white', 'black'] as const).map((col) => (
                                      <button
                                        key={col}
                                        type="button"
                                        onClick={() => setTypoColor(col)}
                                        className={`rounded-md border px-2 py-1 font-semibold transition ${
                                          typoColor === col
                                            ? 'border-[#1ed760]/60 bg-[#1ed760]/16 text-[#4ade80]'
                                            : 'border-white/10 bg-[#0b0b0f] text-zinc-400'
                                        }`}
                                      >
                                        {col === 'auto'
                                          ? isEn
                                            ? 'Auto Color'
                                            : '자동 색상'
                                          : col === 'white'
                                            ? isEn
                                              ? 'White'
                                              : '화이트'
                                            : isEn
                                              ? 'Black'
                                              : '블랙'}
                                      </button>
                                    ))}
                                    {(Math.abs(textOffsetX) > 0.005 || Math.abs(textOffsetY) > 0.005) && (
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setTextOffsetX(0);
                                          setTextOffsetY(0);
                                        }}
                                        className="rounded-md border border-white/12 bg-white/[0.04] px-2 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.08]"
                                      >
                                        {isEn ? 'Reset pos' : '위치 초기화'}
                                      </button>
                                    )}
                                  </div>
                                  <label className="inline-flex cursor-pointer items-center gap-1.5 text-zinc-300">
                                    <input
                                      type="checkbox"
                                      checked={autoScrim}
                                      onChange={(e) => setAutoScrim(e.target.checked)}
                                      className="accent-[#1ed760]"
                                    />
                                    <span>{isEn ? 'Auto Scrim' : '가독성 음영'}</span>
                                  </label>
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              ) : detailTab === 'grade' ? (
                <div className="space-y-2.5">
                  {/* Genre palette & 6 Grades */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-zinc-300">
                      {isEn ? 'Color Grade' : '필름 · 시네마 색보정'}
                    </span>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        {palette.slice(0, 3).map((hex, idx) => (
                          <span
                            key={`${hex}-${idx}`}
                            className="h-3 w-3 rounded-full border border-white/25"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      <select
                        value={selectedGenre}
                        onChange={(e) => setSelectedGenre(e.target.value)}
                        aria-label={isEn ? 'Genre color palette' : '장르 색감 팔레트'}
                        className="rounded-lg border border-white/[0.12] bg-[#0b0b0f] px-2 py-1 text-[11px] font-semibold text-zinc-200 focus:border-[#1ed760]/60 focus:outline-none"
                      >
                        {DEFAULT_GENRE_OPTIONS.map((g) => (
                          <option key={g.value} value={g.value}>
                            {isEn ? g.en : g.ko}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                    {PHOTO_GRADE_PRESETS.map((gp) => {
                      const active = preset === gp.id;
                      return (
                        <button
                          key={gp.id}
                          type="button"
                          onClick={() => {
                            setPreset(gp.id);
                            setActiveLookbook('custom');
                          }}
                          className={`rounded-lg border px-2.5 py-1.5 text-left transition ${
                            active
                              ? 'border-[#1ed760]/65 bg-[#1ed760]/12 text-white'
                              : 'border-white/[0.08] bg-[#0b0b0f] text-zinc-300 hover:border-white/20'
                          }`}
                        >
                          <div className="text-[11.5px] font-bold">{isEn ? gp.en : gp.ko}</div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Sleeve Editions & Album Textures */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-zinc-300">
                        {isEn ? 'Sleeve Frame' : '프레임 에디션'}
                      </span>
                      {(edition === 'gallery' || edition === 'polaroid' || edition === 'poster_split') && (
                        <button
                          type="button"
                          onClick={() => setGalleryDark((v) => !v)}
                          className="rounded-md border border-white/15 bg-white/[0.04] px-2 py-0.5 text-[10.5px] font-semibold text-zinc-200 hover:bg-white/[0.08]"
                        >
                          {galleryDark
                            ? isEn
                              ? 'Mat: Dark'
                              : '여백: 다크'
                            : isEn
                              ? 'Mat: Ivory'
                              : '여백: 아이보리'}
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                      {PHOTO_EDITION_OPTIONS.map((ed) => {
                        const active = edition === ed.id;
                        return (
                          <button
                            key={ed.id}
                            type="button"
                            onClick={() => {
                              setEdition(ed.id);
                              setActiveLookbook('custom');
                            }}
                            className={`rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                              active
                                ? 'border-[#1ed760]/65 bg-[#1ed760]/15 text-[#4ade80]'
                                : 'border-white/[0.1] bg-[#0b0b0f] text-zinc-400 hover:text-zinc-200'
                            }`}
                          >
                            {isEn ? ed.en : ed.ko}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Core 2 Tone Sliders */}
                  <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
                    {[
                      { labelKo: '색보정 강도', labelEn: 'Grade', val: gradeStrength, set: setGradeStrength, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%` },
                      { labelKo: '밝기', labelEn: 'Exposure', val: exposure, set: setExposure, min: -0.4, max: 0.4, step: 0.02, fmt: (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}` },
                    ].map((s) => (
                      <div key={s.labelEn} className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                          <span>{isEn ? s.labelEn : s.labelKo}</span>
                          <span className="font-mono-code text-zinc-200">{s.fmt(s.val)}</span>
                        </div>
                        <input
                          type="range"
                          min={s.min}
                          max={s.max}
                          step={s.step}
                          value={s.val}
                          onChange={(e) => {
                            s.set(Number(e.target.value));
                            setActiveLookbook('custom');
                          }}
                          className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                        />
                      </div>
                    ))}
                  </div>

                  {/* Collapsible Advanced Tone & Optical Effects */}
                  <div className="rounded-xl border border-white/[0.08] bg-[#0b0b0f]/70">
                    <button
                      type="button"
                      onClick={() => setShowAdvGrade((v) => !v)}
                      aria-expanded={showAdvGrade}
                      className="flex w-full items-center justify-between gap-2 px-3 py-2 text-[11.5px] font-bold text-zinc-300 transition hover:text-white cursor-pointer"
                    >
                      <span>
                        {isEn
                          ? 'Advanced Tone & Effects (Texture · Grain · Glow · RGB)'
                          : '고급 색감 · 특수효과 (질감 · 그레인 · 글로우 · 색수차)'}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 shrink-0 text-zinc-400 transition-transform ${
                          showAdvGrade ? 'rotate-180' : ''
                        }`}
                      />
                    </button>
                    {showAdvGrade && (
                      <div className="space-y-3 border-t border-white/[0.07] px-3 py-2.5">
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-zinc-300">
                            {isEn ? 'Analog Sleeve Texture' : '음반 질감 오버레이'}
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {PHOTO_TEXTURE_OPTIONS.map((tx) => {
                              const active = texture === tx.id;
                              return (
                                <button
                                  key={tx.id}
                                  type="button"
                                  onClick={() => {
                                    setTexture(tx.id);
                                    setActiveLookbook('custom');
                                  }}
                                  className={`rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                                    active
                                      ? 'border-[#1ed760]/65 bg-[#1ed760]/15 text-[#4ade80]'
                                      : 'border-white/[0.1] bg-[#0b0b0f] text-zinc-400 hover:text-zinc-200'
                                  }`}
                                >
                                  {isEn ? tx.en : tx.ko}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          {[
                            { labelKo: '대비', labelEn: 'Contrast', val: contrast, set: setContrast, min: -0.3, max: 0.4, step: 0.02, fmt: (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}` },
                            { labelKo: '색온도', labelEn: 'Warmth', val: warmth, set: setWarmth, min: -0.4, max: 0.4, step: 0.02, fmt: (v: number) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}` },
                            { labelKo: '필름 그레인', labelEn: 'Grain', val: grainAmount, set: setGrainAmount, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%` },
                            { labelKo: '비네팅', labelEn: 'Vignette', val: vignette, set: setVignette, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%` },
                            { labelKo: '드림 글로우', labelEn: 'Dream Glow', val: softFocus, set: setSoftFocus, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%` },
                            { labelKo: 'RGB 색수차', labelEn: 'RGB Split', val: rgbSplit, set: setRgbSplit, min: 0, max: 1, step: 0.02, fmt: (v: number) => `${Math.round(v * 100)}%` },
                          ].map((s) => (
                            <div key={s.labelEn} className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                                <span>{isEn ? s.labelEn : s.labelKo}</span>
                                <span className="font-mono-code text-zinc-200">{s.fmt(s.val)}</span>
                              </div>
                              <input
                                type="range"
                                min={s.min}
                                max={s.max}
                                step={s.step}
                                value={s.val}
                                onChange={(e) => {
                                  s.set(Number(e.target.value));
                                  setActiveLookbook('custom');
                                }}
                                className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                              />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-bold text-zinc-300">
                      {isEn ? 'Vector Album Stickers (click to add)' : '벡터 앨범 스티커 (클릭해서 추가)'}
                    </span>
                    <span className="font-mono-code text-[10.5px] text-zinc-400">
                      {stickers.length}/6
                    </span>
                  </div>

                  {/* 4x2 Compact Sticker Pack Grid */}
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {PHOTO_STICKER_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={stickers.length >= 6}
                        onClick={() => handleAddSticker(opt.id)}
                        className="flex flex-col items-center justify-center rounded-xl border border-white/[0.09] bg-[#0b0b0f] px-2 py-2.5 text-center transition hover:border-[#1ed760]/60 hover:bg-[#1ed760]/10 disabled:opacity-40"
                      >
                        <span className="font-mono-code text-[12px] font-extrabold tracking-wide text-zinc-100">
                          {opt.badge}
                        </span>
                        <span className="mt-0.5 text-[10px] font-semibold text-zinc-400">
                          {isEn ? opt.en : opt.ko}
                        </span>
                      </button>
                    ))}
                  </div>

                  {/* Active Stickers Chips */}
                  {stickers.length > 0 ? (
                    <div className="space-y-2.5 rounded-xl border border-[#1ed760]/30 bg-[#1ed760]/[0.04] p-2.5">
                      <div className="flex flex-wrap gap-1.5">
                        {stickers.map((s) => {
                          const meta = PHOTO_STICKER_OPTIONS.find((o) => o.id === s.kind);
                          const active = activeStickerId === s.id;
                          return (
                            <span
                              key={s.id}
                              className={`inline-flex items-center gap-1 rounded-lg border py-1 pl-2.5 pr-1 text-[11px] font-bold transition ${
                                active
                                  ? 'border-[#1ed760]/65 bg-[#1ed760]/18 text-[#4ade80]'
                                  : 'border-white/10 bg-[#0b0b0f] text-zinc-300 hover:border-white/25'
                              }`}
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveStickerId(s.id);
                                  if (photo) setCanvasMode('text');
                                }}
                                className="cursor-pointer"
                              >
                                {isEn ? meta?.en || s.kind : meta?.ko || s.kind}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSticker(s.id)}
                                aria-label={isEn ? 'Remove sticker' : '스티커 삭제'}
                                className="rounded p-0.5 text-zinc-400 hover:bg-white/10 hover:text-red-300"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </span>
                          );
                        })}
                      </div>

                      {activeSticker && (
                        <div className="space-y-2.5 border-t border-white/[0.08] pt-2.5">
                          <div className="grid grid-cols-2 gap-3">
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                                <span>{isEn ? 'Size' : '크기'}</span>
                                <span className="font-mono-code text-zinc-200">
                                  {Math.round(activeSticker.scale * 100)}%
                                </span>
                              </div>
                              <input
                                type="range"
                                min={0.5}
                                max={2}
                                step={0.05}
                                value={activeSticker.scale}
                                onChange={(e) =>
                                  handleUpdateSticker(activeSticker.id, {
                                    scale: Number(e.target.value),
                                  })
                                }
                                className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                              />
                            </div>
                            <div className="space-y-1">
                              <div className="flex items-center justify-between text-[11px] font-semibold text-zinc-400">
                                <span>{isEn ? 'Angle' : '각도'}</span>
                                <span className="font-mono-code text-zinc-200">
                                  {Math.round(activeSticker.rotationDeg ?? 0)}°
                                </span>
                              </div>
                              <input
                                type="range"
                                min={-30}
                                max={30}
                                step={1}
                                value={activeSticker.rotationDeg ?? 0}
                                onChange={(e) =>
                                  handleUpdateSticker(activeSticker.id, {
                                    rotationDeg: Number(e.target.value),
                                  })
                                }
                                className="h-1.5 w-full cursor-pointer accent-[#1ed760]"
                              />
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-1.5">
                              {penSwatches.map((hex, i) => {
                                const active = activeSticker.color.toLowerCase() === hex.toLowerCase();
                                return (
                                  <button
                                    key={`${hex}-${i}`}
                                    type="button"
                                    onClick={() =>
                                      handleUpdateSticker(activeSticker.id, { color: hex })
                                    }
                                    aria-label={hex}
                                    className={`h-5 w-5 rounded-full border transition ${
                                      active
                                        ? 'scale-110 border-[#1ed760] ring-2 ring-[#1ed760]/40'
                                        : 'border-white/25'
                                    }`}
                                    style={{ backgroundColor: hex }}
                                  />
                                );
                              })}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() =>
                                  handleUpdateSticker(activeSticker.id, {
                                    x: 0.5,
                                    y: 0.5,
                                    rotationDeg: 0,
                                  })
                                }
                                className="rounded-md border border-white/12 bg-white/[0.04] px-2 py-1 text-[11px] font-semibold text-zinc-300 hover:bg-white/[0.08]"
                              >
                                {isEn ? 'Center' : '가운데'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteSticker(activeSticker.id)}
                                className="inline-flex items-center gap-1 rounded-md border border-red-400/30 bg-red-500/10 px-2 py-1 text-[11px] font-bold text-red-300 hover:bg-red-500/20"
                              >
                                <Trash2 className="h-3 w-3" />
                                <span>{isEn ? 'Delete' : '삭제'}</span>
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                      <p className="text-[10.5px] text-zinc-400">
                        {isEn
                          ? 'Drag stickers freely in "Move" canvas mode.'
                          : '캔버스 [요소 이동] 모드에서 스티커를 원하는 위치로 자유롭게 드래그하세요.'}
                      </p>
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-white/12 bg-[#0b0b0f]/60 px-3 py-3 text-center text-[11.5px] text-zinc-400">
                      {isEn
                        ? 'Crisp 100% vector stickers — stays razor-sharp at 3000×3000 export.'
                        : '위 스티커를 눌러 추가하세요. 3000×3000 저장 시에도 선명한 벡터로 합성됩니다.'}
                    </div>
                  )}
                </div>
              )}
              </div>
            </div>

            {/* 3. Simplified Export Dock */}
            <div className="space-y-2.5 rounded-2xl border border-white/[0.08] bg-[#121216] p-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-extrabold text-zinc-100">
                  {isEn ? 'Export' : '내보내기'}
                </span>
                <button
                  type="button"
                  disabled={!photo || Boolean(exporting)}
                  onClick={() => void handleExportPng()}
                  className="text-[11px] font-medium text-zinc-400 underline underline-offset-4 transition hover:text-zinc-200 disabled:opacity-40"
                >
                  {exporting === 'png'
                    ? isEn
                      ? 'Saving PNG...'
                      : 'PNG 저장 중...'
                    : isEn
                      ? 'Save as lossless PNG'
                      : '무손실 PNG로 저장'}
                </button>
              </div>
              <div
                aria-disabled={!photo}
                className={`space-y-2 transition ${
                  !photo ? 'pointer-events-none select-none opacity-45' : ''
                }`}
              >

              <button
                type="button"
                disabled={Boolean(exporting)}
                onClick={() => void handleExportJpg()}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#1ed760] px-4 py-3 text-[13.5px] font-extrabold text-[#09090b] shadow-[0_8px_24px_rgba(30,215,96,0.22)] transition hover:brightness-105 disabled:opacity-50 lg:py-2.5"
              >
                <Download className="h-4 w-4 shrink-0" />
                <span>
                  {exporting === 'jpg'
                    ? isEn
                      ? 'Saving...'
                      : '저장 중...'
                    : !user
                      ? isEn
                        ? 'Sign In & Save Cover'
                        : '로그인하고 커버 저장'
                      : isEn
                        ? 'Save Album Cover'
                        : '앨범 커버 저장'}
                </span>
              </button>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleSendToRelease()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#1ed760]/45 bg-[#1ed760]/12 px-3 py-2.5 text-[12px] font-bold text-[#4ade80] transition hover:bg-[#1ed760]/20 disabled:opacity-50 lg:py-2"
                >
                  <Send className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {exporting === 'release'
                      ? isEn
                        ? 'Sending...'
                        : '전달 중...'
                      : isEn
                        ? 'Release →'
                        : '릴리즈로 보내기 →'}
                  </span>
                </button>
                <button
                  type="button"
                  disabled={Boolean(exporting)}
                  onClick={() => void handleExportStory()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/12 bg-white/[0.04] px-3 py-2.5 text-[12px] font-semibold text-zinc-200 transition hover:bg-white/[0.08] disabled:opacity-50 lg:py-2"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">
                    {exporting === 'story'
                      ? isEn
                        ? 'Rendering...'
                        : '생성 중...'
                      : isEn
                        ? '9:16 Story'
                        : '9:16 스토리 저장'}
                  </span>
                </button>
              </div>
              </div>
            </div>
          </div>
      </div>

      {/* Confirmation Modal for Photo Reset / Photo Replace */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
          onClick={() => setConfirmAction(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-white/[0.12] bg-[#15151c] p-5 shadow-[0_24px_64px_rgba(0,0,0,0.6)]"
          >
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-amber-400/35 bg-amber-500/12 text-amber-300">
                <AlertTriangle className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <h4 className="text-[15px] font-extrabold text-white">
                  {confirmAction === 'reset'
                    ? isEn
                      ? 'Reset Cover?'
                      : '사진 초기화'
                    : isEn
                      ? 'Replace Photo?'
                      : '사진 교체'}
                </h4>
                <p className="mt-1.5 text-[13px] font-semibold text-zinc-100">
                  {isEn
                    ? 'All current edits will be reset.'
                    : '현재 진행 중인 편집이 모두 초기화됩니다.'}
                </p>
                <p className="mt-1 text-[11.5px] leading-relaxed text-zinc-400">
                  {confirmAction === 'reset'
                    ? isEn
                      ? 'The uploaded photo, text, stickers, drawings, and color adjustments will return to the initial state.'
                      : '업로드된 사진과 텍스트·스티커·손글씨·보정 내용이 모두 처음 상태로 돌아갑니다.'
                    : isEn
                      ? 'Loading a new photo will clear all current text, stickers, drawings, and color adjustments.'
                      : '새 사진을 불러오면 기존 텍스트·스티커·손글씨·보정 내용이 모두 초기화됩니다.'}
                </p>
              </div>
            </div>
            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-xl border border-white/12 bg-white/[0.04] px-4 py-2 text-[12px] font-bold text-zinc-200 transition hover:bg-white/[0.08]"
              >
                {isEn ? 'Cancel' : '취소'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const action = confirmAction;
                  setConfirmAction(null);
                  if (action === 'reset') {
                    handleFullResetPhoto();
                    toast.success(
                      isEn ? 'Cover reset to initial state.' : '처음 상태로 초기화되었습니다.',
                    );
                  } else {
                    resetAllOnNextLoadRef.current = true;
                    fileInputRef.current?.click();
                  }
                }}
                className={`rounded-xl px-4 py-2 text-[12px] font-extrabold transition ${
                  confirmAction === 'reset'
                    ? 'bg-red-500 text-white hover:bg-red-400'
                    : 'bg-[#1ed760] text-[#09090b] hover:brightness-105'
                }`}
              >
                {confirmAction === 'reset'
                  ? isEn
                    ? 'Reset All'
                    : '확인 및 초기화'
                  : isEn
                    ? 'Continue'
                    : '확인 및 교체'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default PhotoCoverEditor;
