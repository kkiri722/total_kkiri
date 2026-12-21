export type RoomThemeId = 'room_wood' | 'room_loft' | 'room_sunlight' | 'room_neon';
export type LightingMoodId = 'warm' | 'emerald' | 'dawn' | 'vintage';
export type StudioItemLayer = 'floor_rug' | 'wall' | 'floor';
export type StudioUnlockSource = 'starter' | 'shell_shop' | 'trophy';
export type StudioItemCategory = 'gear' | 'cozy' | 'music' | 'vibe' | 'pro' | 'trophy';

export interface StudioSignAnchor {
  x: number;
  y: number;
  innerW: number;
  innerH: number;
  skewY: number;
}

export interface StudioWallFrameAnchor {
  x: number;
  y: number;
  size: number;
}

export interface StudioRoomThemeMeta {
  id: RoomThemeId;
  name: string;
  subtitle: string;
  assetUrl: string;
  bleedTop: string;
  bleedBottom: string;
  signTextColor: string;
  signGlowColor: string;
  floorCornerY: number;
  wallSlope: number;
  signAnchor: StudioSignAnchor;
  wallFrameAnchors: StudioWallFrameAnchor[];
  unlockSource: StudioUnlockSource;
  shellCost: number;
}

export interface StudioMoodMeta {
  id: LightingMoodId;
  name: string;
  swatch: string;
  overlayColor: string;
  overlayComposite: GlobalCompositeOperation;
}

export interface StudioItemMeta {
  id: string;
  name: string;
  category: StudioItemCategory;
  layer: StudioItemLayer;
  assetUrl: string;
  basePx: number;
  defaultScale: number;
  unlockSource: StudioUnlockSource;
  shellCost: number;
  trophyHint?: string;
}

export interface StudioKkiriMeta {
  id: string;
  name: string;
  assetUrl: string | null;
  unlockSource: StudioUnlockSource;
  shellCost: number;
  trophyHint?: string;
}

export interface PlacedStudioItem {
  uid: string;
  itemId: string;
  x: number;
  y: number;
  scale: number;
  flipX: boolean;
  flipY?: boolean;
  rotation?: number;
}

export interface StudioKkiriPos {
  x: number;
  y: number;
  scale: number;
  flipX: boolean;
}

export interface StudioWallFrame {
  slot: 0 | 1 | 2;
  title: string;
  memo: string;
  coverDataUrl: string | null;
  x?: number;
  y?: number;
  scale?: number;
}

export interface StudioRoomData {
  user_id?: string;
  display_name?: string;
  room_name: string;
  room_theme: RoomThemeId;
  lighting_mood: LightingMoodId;
  kkiri_id: string;
  kkiri_pos: StudioKkiriPos;
  placed_items: PlacedStudioItem[];
  wall_frames: StudioWallFrame[];
  is_public: boolean;
  heart_count: number;
  hearted_by_me?: boolean;
  updated_at?: string;
}

export interface StudioLifetimeStats {
  total_analyses: number;
  total_mix_masters: number;
  total_covers: number;
  total_actions: number;
  longest_streak: number;
}

export const WALK_SHEET_URL = '/assets/studio/kkiri/kkiri-walk-sheet.webp';

// Full-bleed 16:9 interior rooms (jak1..jak4 -> 1600x900 WebP); room_neon is default!
export const ROOM_THEMES: StudioRoomThemeMeta[] = [
  {
    id: 'room_neon',
    name: '에메랄드 프로 랩',
    subtitle: '모던 어쿠스틱 마스터링 룸 (기본)',
    assetUrl: '/assets/studio/rooms/room-neon.webp',
    bleedTop: '#1d221f',
    bleedBottom: '#2d231b',
    signTextColor: '#d9ffe6',
    signGlowColor: 'rgba(30, 215, 96, 0.65)',
    floorCornerY: 0.635,
    wallSlope: 0.54,
    signAnchor: { x: 0.732, y: 0.362, innerW: 235, innerH: 88, skewY: 0.27 },
    wallFrameAnchors: [
      { x: 0.59, y: 0.535, size: 78 },
      { x: 0.7, y: 0.568, size: 78 },
      { x: 0.81, y: 0.6, size: 78 },
    ],
    unlockSource: 'starter',
    shellCost: 0,
  },
  {
    id: 'room_wood',
    name: '심야 우드 스튜디오',
    subtitle: '따뜻한 월넛과 밤하늘 창문',
    assetUrl: '/assets/studio/rooms/room-wood.webp',
    bleedTop: '#241812',
    bleedBottom: '#3c271a',
    signTextColor: '#e8fff0',
    signGlowColor: 'rgba(30, 215, 96, 0.55)',
    floorCornerY: 0.505,
    wallSlope: 0.68,
    signAnchor: { x: 0.728, y: 0.245, innerW: 220, innerH: 82, skewY: 0.34 },
    wallFrameAnchors: [
      { x: 0.585, y: 0.42, size: 84 },
      { x: 0.695, y: 0.46, size: 84 },
      { x: 0.805, y: 0.5, size: 84 },
    ],
    unlockSource: 'starter',
    shellCost: 0,
  },
  {
    id: 'room_loft',
    name: '브루클린 브릭 로프트',
    subtitle: '붉은 벽돌과 도시 야경',
    assetUrl: '/assets/studio/rooms/room-loft.webp',
    bleedTop: '#2a1d17',
    bleedBottom: '#35251c',
    signTextColor: '#fff3d6',
    signGlowColor: 'rgba(245, 158, 11, 0.55)',
    floorCornerY: 0.505,
    wallSlope: 0.68,
    signAnchor: { x: 0.742, y: 0.278, innerW: 210, innerH: 86, skewY: 0.34 },
    wallFrameAnchors: [
      { x: 0.585, y: 0.44, size: 82 },
      { x: 0.695, y: 0.48, size: 82 },
      { x: 0.805, y: 0.52, size: 82 },
    ],
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'room_sunlight',
    name: '햇살 인디 베드룸',
    subtitle: '오후 햇살이 스미는 포근한 방',
    assetUrl: '/assets/studio/rooms/room-sunlight.webp',
    bleedTop: '#d7c4a5',
    bleedBottom: '#c9af8a',
    signTextColor: '#5c4128',
    signGlowColor: 'rgba(245, 195, 110, 0.45)',
    floorCornerY: 0.555,
    wallSlope: 0.64,
    signAnchor: { x: 0.735, y: 0.275, innerW: 240, innerH: 96, skewY: 0.33 },
    wallFrameAnchors: [
      { x: 0.585, y: 0.46, size: 82 },
      { x: 0.695, y: 0.5, size: 82 },
      { x: 0.805, y: 0.54, size: 82 },
    ],
    unlockSource: 'shell_shop',
    shellCost: 4,
  },
];

export const LIGHTING_MOODS: StudioMoodMeta[] = [
  {
    id: 'warm',
    name: '기본 웜 우드',
    swatch: '#e0b882',
    overlayColor: 'rgba(0, 0, 0, 0)',
    overlayComposite: 'source-over',
  },
  {
    id: 'emerald',
    name: '심야 에메랄드',
    swatch: '#1ed760',
    overlayColor: 'rgba(18, 165, 96, 0.14)',
    overlayComposite: 'screen',
  },
  {
    id: 'dawn',
    name: '새벽 블루 로파이',
    swatch: '#5b8def',
    overlayColor: 'rgba(42, 74, 152, 0.22)',
    overlayComposite: 'multiply',
  },
  {
    id: 'vintage',
    name: '빈티지 테이프',
    swatch: '#d97736',
    overlayColor: 'rgba(186, 112, 48, 0.16)',
    overlayComposite: 'soft-light',
  },
];

export const STUDIO_ITEMS: StudioItemMeta[] = [
  // Gear (4)
  {
    id: 'desk_midi',
    name: 'MIDI 데스크',
    category: 'gear',
    layer: 'floor',
    assetUrl: '/assets/studio/items/desk-midi.webp',
    basePx: 175,
    defaultScale: 1.0,
    unlockSource: 'starter',
    shellCost: 0,
  },
  {
    id: 'turntable_console',
    name: 'DJ 턴테이블',
    category: 'gear',
    layer: 'floor',
    assetUrl: '/assets/studio/items/turntable-console.webp',
    basePx: 175,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'monitor_speaker',
    name: '모니터 스피커',
    category: 'gear',
    layer: 'floor',
    assetUrl: '/assets/studio/items/monitor-speaker.webp',
    basePx: 122,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 2,
  },
  {
    id: 'lp_crate',
    name: 'LP 수납장',
    category: 'gear',
    layer: 'floor',
    assetUrl: '/assets/studio/items/lp-crate.webp',
    basePx: 118,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 2,
  },
  // Cozy (4)
  {
    id: 'rug_emerald',
    name: '딥그린 러그',
    category: 'cozy',
    layer: 'floor_rug',
    assetUrl: '/assets/studio/items/rug-emerald.webp',
    basePx: 300,
    defaultScale: 1.0,
    unlockSource: 'starter',
    shellCost: 0,
  },
  {
    id: 'floor_lamp',
    name: '스탠딩 램프',
    category: 'cozy',
    layer: 'floor',
    assetUrl: '/assets/studio/items/floor-lamp.webp',
    basePx: 172,
    defaultScale: 1.0,
    unlockSource: 'starter',
    shellCost: 0,
  },
  {
    id: 'monstera_plant',
    name: '몬스테라 화분',
    category: 'cozy',
    layer: 'floor',
    assetUrl: '/assets/studio/items/monstera-plant.webp',
    basePx: 128,
    defaultScale: 1.0,
    unlockSource: 'starter',
    shellCost: 0,
  },
  {
    id: 'cozy_armchair',
    name: '크림 소파 체어',
    category: 'cozy',
    layer: 'floor',
    assetUrl: '/assets/studio/items/cozy-armchair.webp',
    basePx: 155,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  // Music (4)
  {
    id: 'acoustic_guitar',
    name: '어쿠스틱 기타',
    category: 'music',
    layer: 'floor',
    assetUrl: '/assets/studio/items/acoustic-guitar.webp',
    basePx: 132,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'analog_synth',
    name: '아날로그 신스',
    category: 'music',
    layer: 'floor',
    assetUrl: '/assets/studio/items/analog-synth.webp',
    basePx: 152,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 4,
  },
  {
    id: 'condenser_mic',
    name: '콘덴서 마이크',
    category: 'music',
    layer: 'floor',
    assetUrl: '/assets/studio/items/condenser-mic.webp',
    basePx: 148,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 2,
  },
  {
    id: 'coffee_table',
    name: '커피·헤드폰 테이블',
    category: 'music',
    layer: 'floor',
    assetUrl: '/assets/studio/items/coffee-table.webp',
    basePx: 110,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 2,
  },
  // Vibe (4)
  {
    id: 'reel_tape',
    name: '릴투릴 테이프',
    category: 'vibe',
    layer: 'floor',
    assetUrl: '/assets/studio/items/reel-tape.webp',
    basePx: 148,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 4,
  },
  {
    id: 'neon_note',
    name: '에메랄드 음표 네온',
    category: 'vibe',
    layer: 'wall',
    assetUrl: '/assets/studio/items/neon-note.webp',
    basePx: 102,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'studio_cat',
    name: '잠든 스튜디오 고양이',
    category: 'vibe',
    layer: 'floor',
    assetUrl: '/assets/studio/items/studio-cat.webp',
    basePx: 106,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 5,
  },
  {
    id: 'rug_boho',
    name: '보호 오벌 러그',
    category: 'vibe',
    layer: 'floor_rug',
    assetUrl: '/assets/studio/items/rug-boho.webp',
    basePx: 270,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  // Pro (4)
  {
    id: 'mpc_pad',
    name: 'MPC 드럼 패드',
    category: 'pro',
    layer: 'floor',
    assetUrl: '/assets/studio/items/mpc-pad.webp',
    basePx: 124,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'guitar_amp',
    name: '빈티지 기타 앰프',
    category: 'pro',
    layer: 'floor',
    assetUrl: '/assets/studio/items/guitar-amp.webp',
    basePx: 112,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'wall_shelf',
    name: '미니 월 책선반',
    category: 'pro',
    layer: 'wall',
    assetUrl: '/assets/studio/items/wall-shelf.webp',
    basePx: 140,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 2,
  },
  {
    id: 'sunset_orb',
    name: '선셋 오브 무드등',
    category: 'pro',
    layer: 'floor',
    assetUrl: '/assets/studio/items/sunset-orb.webp',
    basePx: 92,
    defaultScale: 1.0,
    unlockSource: 'shell_shop',
    shellCost: 2,
  },
  // Trophies (4)
  {
    id: 'trophy_bronze',
    name: '브론즈 사운드 트로피',
    category: 'trophy',
    layer: 'floor',
    assetUrl: '/assets/studio/items/trophy-bronze.webp',
    basePx: 90,
    defaultScale: 1.0,
    unlockSource: 'trophy',
    shellCost: 0,
    trophyHint: '1곡 분석 1회 이상 달성',
  },
  {
    id: 'trophy_gold_lp',
    name: '골드 LP 액자',
    category: 'trophy',
    layer: 'wall',
    assetUrl: '/assets/studio/items/trophy-gold-lp.webp',
    basePx: 98,
    defaultScale: 1.0,
    unlockSource: 'trophy',
    shellCost: 0,
    trophyHint: '스튜디오 누적 작업 5회',
  },
  {
    id: 'trophy_platinum_lp',
    name: '플래티넘 디스크 액자',
    category: 'trophy',
    layer: 'wall',
    assetUrl: '/assets/studio/items/trophy-platinum-lp.webp',
    basePx: 100,
    defaultScale: 1.0,
    unlockSource: 'trophy',
    shellCost: 0,
    trophyHint: '스튜디오 누적 작업 15회',
  },
  {
    id: 'trophy_emerald_shell',
    name: '에메랄드 조개 트로피',
    category: 'trophy',
    layer: 'floor',
    assetUrl: '/assets/studio/items/trophy-emerald-shell.webp',
    basePx: 92,
    defaultScale: 1.0,
    unlockSource: 'trophy',
    shellCost: 0,
    trophyHint: '출석 연속 3일 달성',
  },
];

export const STUDIO_KKIRI_EDITIONS: StudioKkiriMeta[] = [
  {
    id: 'kkiri_classic',
    name: '클래식 끼리 (4방향 걷기)',
    assetUrl: '/assets/studio/kkiri/kkiri-classic.webp',
    unlockSource: 'starter',
    shellCost: 0,
  },
  {
    id: 'kkiri_hoodie',
    name: '비트메이커 후드 끼리',
    assetUrl: '/assets/studio/kkiri/kkiri-hoodie.webp',
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'kkiri_indie',
    name: '어쿠스틱 인디 끼리',
    assetUrl: '/assets/studio/kkiri/kkiri-indie.webp',
    unlockSource: 'shell_shop',
    shellCost: 3,
  },
  {
    id: 'kkiri_dj',
    name: '선글라스 DJ 끼리',
    assetUrl: '/assets/studio/kkiri/kkiri-dj.webp',
    unlockSource: 'shell_shop',
    shellCost: 4,
  },
  {
    id: 'kkiri_artist',
    name: '베레모 아티스트 끼리',
    assetUrl: '/assets/studio/kkiri/kkiri-artist.webp',
    unlockSource: 'shell_shop',
    shellCost: 4,
  },
  {
    id: 'kkiri_engineer',
    name: '심야 엔지니어 끼리',
    assetUrl: '/assets/studio/kkiri/kkiri-engineer.webp',
    unlockSource: 'trophy',
    shellCost: 0,
    trophyHint: '1곡 분석 누적 3회',
  },
  {
    id: 'kkiri_pajama',
    name: '새벽 3시 파자마 끼리',
    assetUrl: '/assets/studio/kkiri/kkiri-pajama.webp',
    unlockSource: 'trophy',
    shellCost: 0,
    trophyHint: '출석 연속 5일 달성',
  },
  {
    id: 'kkiri_crown',
    name: '레전드 크라운 끼리',
    assetUrl: '/assets/studio/kkiri/kkiri-crown.webp',
    unlockSource: 'trophy',
    shellCost: 0,
    trophyHint: '스튜디오 누적 작업 20회',
  },
  {
    id: 'none',
    name: '피규어 숨기기',
    assetUrl: null,
    unlockSource: 'starter',
    shellCost: 0,
  },
];

export const ITEM_BY_ID: Record<string, StudioItemMeta> = Object.fromEntries(
  STUDIO_ITEMS.map((item) => [item.id, item]),
);

export const ROOM_THEME_BY_ID: Record<RoomThemeId, StudioRoomThemeMeta> = Object.fromEntries(
  ROOM_THEMES.map((r) => [r.id, r]),
) as Record<RoomThemeId, StudioRoomThemeMeta>;

export const MOOD_BY_ID: Record<LightingMoodId, StudioMoodMeta> = Object.fromEntries(
  LIGHTING_MOODS.map((m) => [m.id, m]),
) as Record<LightingMoodId, StudioMoodMeta>;

export const KKIRI_BY_ID: Record<string, StudioKkiriMeta> = Object.fromEntries(
  STUDIO_KKIRI_EDITIONS.map((k) => [k.id, k]),
);

export const STARTER_OWNED_IDS = [
  'room_neon',
  'room_wood',
  'desk_midi',
  'rug_emerald',
  'floor_lamp',
  'monstera_plant',
  'kkiri_classic',
];

/**
 * Clamp floor coordinates neatly across the ENTIRE full-bleed 16:9 interior floor
 * respecting the left & right wall baseboard slopes of the active room theme.
 */
export function clampToIsometricFloor(
  x: number,
  y: number,
  roomTheme: RoomThemeId = 'room_neon',
): { x: number; y: number } {
  const theme = ROOM_THEME_BY_ID[roomTheme] ?? ROOM_THEME_BY_ID.room_neon;
  const nx = Math.max(0.06, Math.min(0.94, Number.isFinite(x) ? x : 0.5));
  const minFloorY = theme.floorCornerY + Math.abs(nx - 0.5) * theme.wallSlope + 0.025;
  const ny = Math.max(minFloorY, Math.min(0.96, Number.isFinite(y) ? y : 0.82));
  return { x: nx, y: ny };
}

/**
 * Clamp wall decor items freely along either the LEFT or RIGHT interior wall above the baseboard.
 */
export function clampToRightWall(
  x: number,
  y: number,
  roomTheme: RoomThemeId = 'room_neon',
): { x: number; y: number } {
  const theme = ROOM_THEME_BY_ID[roomTheme] ?? ROOM_THEME_BY_ID.room_neon;
  const rawX = Number.isFinite(x) ? x : 0.68;
  const nx =
    rawX < 0.5
      ? Math.max(0.08, Math.min(0.46, rawX))
      : Math.max(0.54, Math.min(0.92, rawX));
  const baseboardY = theme.floorCornerY + Math.abs(nx - 0.5) * theme.wallSlope;
  const minY = 0.14;
  const maxY = Math.max(minY + 0.08, baseboardY - 0.06);
  const ny = Math.max(minY, Math.min(maxY, Number.isFinite(y) ? y : maxY * 0.68));
  return { x: nx, y: ny };
}

/**
 * Re-clamp KKIRI, placed items, and positioned wall frames to the active room theme
 * so rooms loaded from legacy themes or stale coordinates never float onto walls.
 */
export function normalizeRoomPositions(room: StudioRoomData): StudioRoomData {
  const themeId: RoomThemeId = ROOM_THEME_BY_ID[room.room_theme] ? room.room_theme : 'room_neon';
  const kkiri = clampToIsometricFloor(room.kkiri_pos.x, room.kkiri_pos.y, themeId);
  return {
    ...room,
    room_theme: themeId,
    kkiri_pos: {
      ...room.kkiri_pos,
      x: kkiri.x,
      y: kkiri.y,
    },
    placed_items: (room.placed_items || []).map((it) => {
      const meta = ITEM_BY_ID[it.itemId];
      const pos =
        meta?.layer === 'wall'
          ? clampToRightWall(it.x, it.y, themeId)
          : clampToIsometricFloor(it.x, it.y, themeId);
      return { ...it, x: pos.x, y: pos.y };
    }),
    wall_frames: (room.wall_frames || []).map((fr) => {
      if (fr.x === undefined || fr.y === undefined) return fr;
      const pos = clampToRightWall(fr.x, fr.y, themeId);
      return { ...fr, x: pos.x, y: pos.y };
    }),
  };
}

/**
 * Pick row & flipX for the 16-frame 4x4 kkiri-walk-sheet.webp.
 * Row 0: front walk, Row 1: right profile (flipX for left), Row 2: back walk, Row 3: vibing
 */
export function resolveWalkSpriteRowAndFlip(
  dx: number,
  dy: number,
  isMoving: boolean,
): { row: 0 | 1 | 2 | 3; flipX: boolean } {
  if (!isMoving) {
    return { row: 3, flipX: false };
  }
  const len = Math.hypot(dx, dy);
  if (len < 0.0005) {
    return { row: 3, flipX: false };
  }
  const ndx = dx / len;
  const ndy = dy / len;
  if (ndy > 0.35) return { row: 0, flipX: false };
  if (ndy < -0.35) return { row: 2, flipX: false };
  return { row: 1, flipX: ndx < 0 };
}

export type StudioDrawableEntry =
  | {
      kind: 'item';
      uid: string;
      itemId: string;
      x: number;
      y: number;
      scale: number;
      flipX: boolean;
      flipY: boolean;
      rotation: number;
      layer: StudioItemLayer;
    }
  | {
      kind: 'kkiri';
      uid: 'kkiri';
      itemId: string;
      x: number;
      y: number;
      scale: number;
      flipX: boolean;
      flipY: false;
      rotation: 0;
      layer: 'floor';
    };

/**
 * Deterministic painter's algorithm: rugs first -> wall decor -> floor props & KKIRI sorted by Y.
 */
export function sortStudioDrawables(
  placedItems: PlacedStudioItem[],
  kkiriId: string,
  kkiriPos: StudioKkiriPos,
): StudioDrawableEntry[] {
  const rugs: StudioDrawableEntry[] = [];
  const wallItems: StudioDrawableEntry[] = [];
  const floorItems: StudioDrawableEntry[] = [];

  for (const item of placedItems) {
    const meta = ITEM_BY_ID[item.itemId];
    if (!meta) continue;
    const entry: StudioDrawableEntry = {
      kind: 'item',
      uid: item.uid,
      itemId: item.itemId,
      x: item.x,
      y: item.y,
      scale: item.scale,
      flipX: item.flipX,
      flipY: Boolean(item.flipY),
      rotation: Number(item.rotation || 0),
      layer: meta.layer,
    };
    if (meta.layer === 'floor_rug') rugs.push(entry);
    else if (meta.layer === 'wall') wallItems.push(entry);
    else floorItems.push(entry);
  }

  if (kkiriId !== 'none' && KKIRI_BY_ID[kkiriId]?.assetUrl) {
    floorItems.push({
      kind: 'kkiri',
      uid: 'kkiri',
      itemId: kkiriId,
      x: kkiriPos.x,
      y: kkiriPos.y,
      scale: kkiriPos.scale,
      flipX: kkiriPos.flipX,
      flipY: false,
      rotation: 0,
      layer: 'floor',
    });
  }

  rugs.sort((a, b) => a.y - b.y);
  wallItems.sort((a, b) => a.x - b.x);
  floorItems.sort((a, b) => a.y - b.y);

  return [...rugs, ...wallItems, ...floorItems];
}

export function createDefaultStudioRoom(displayName = '아티스트'): StudioRoomData {
  const clean = displayName.trim().slice(0, 12) || 'MY';
  return {
    room_name: `${clean}'s STUDIO`,
    room_theme: 'room_neon',
    lighting_mood: 'warm',
    kkiri_id: 'kkiri_classic',
    kkiri_pos: { x: 0.52, y: 0.85, scale: 1.0, flipX: false },
    placed_items: [
      { uid: 'starter_rug', itemId: 'rug_emerald', x: 0.5, y: 0.83, scale: 1.0, flipX: false, flipY: false, rotation: 0 },
      { uid: 'starter_lamp', itemId: 'floor_lamp', x: 0.5, y: 0.7, scale: 1.0, flipX: false, flipY: false, rotation: 0 },
      { uid: 'starter_desk', itemId: 'desk_midi', x: 0.37, y: 0.775, scale: 1.0, flipX: false, flipY: false, rotation: 0 },
      { uid: 'starter_plant', itemId: 'monstera_plant', x: 0.64, y: 0.775, scale: 1.0, flipX: false, flipY: false, rotation: 0 },
    ],
    wall_frames: [],
    is_public: false,
    heart_count: 0,
  };
}
