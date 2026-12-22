import { describe, expect, it } from 'vitest';
import {
  ROOM_THEMES,
  STARTER_OWNED_IDS,
  STUDIO_ITEMS,
  STUDIO_KKIRI_EDITIONS,
  clampToIsometricFloor,
  clampToRightWall,
  createDefaultStudioRoom,
  detachStackChildren,
  isInsideFootprints,
  normalizeRoomPositions,
  normalizeRotationDeg,
  parseSignLink,
  pushOutOfFootprints,
  resolveKkiriStep,
  resolveWalkSpriteRowAndFlip,
  sortStudioDrawables,
  type FloorFootprint,
} from './studioRoomCatalog';

describe('studioRoomCatalog', () => {
  it('defines all 7 room themes, 36 props/trophies (4 season), and 8 KKIRI editions + none', () => {
    expect(ROOM_THEMES).toHaveLength(7);
    const snowy = ROOM_THEMES.find((t) => t.id === 'room_snowy_night');
    expect(snowy?.shellCost).toBe(0);
    expect(snowy?.unlockSource).toBe('starter');
    expect(snowy?.snowWindowPoly).toHaveLength(4);
    expect(STARTER_OWNED_IDS).toContain('room_snowy_night');
    expect(STUDIO_ITEMS).toHaveLength(36);
    expect(STUDIO_ITEMS.filter((i) => i.category === 'season')).toHaveLength(4);
    expect(STUDIO_ITEMS.filter((i) => i.category === 'trophy')).toHaveLength(4);
    expect(STUDIO_KKIRI_EDITIONS).toHaveLength(9);

    const newFreeIds = [
      'xmas_tree',
      'gift_stack',
      'snow_globe',
      'neon_2027',
      'producer_desk',
      'record_sideboard',
      'oak_side_table',
      'keyboard_stand',
      'kkiri_mug',
      'audio_interface',
      'daw_laptop',
      'metronome',
    ];
    for (const id of newFreeIds) {
      expect(STARTER_OWNED_IDS).toContain(id);
      const found = STUDIO_ITEMS.find((i) => i.id === id);
      expect(found?.shellCost).toBe(0);
      expect(found?.unlockSource).toBe('starter');
    }
  });

  it('clamps floor items cleanly across full-bleed rooms with per-theme baseboard slopes', () => {
    expect(clampToIsometricFloor(0.5, 0.78, 'room_wood')).toEqual({ x: 0.5, y: 0.78 });

    // Trying to walk up onto the wall pushes back below baseboard
    const woodWallClamp = clampToIsometricFloor(0.5, 0.2, 'room_wood');
    const neonWallClamp = clampToIsometricFloor(0.5, 0.2, 'room_neon');
    expect(woodWallClamp.y).toBeGreaterThan(0.5);
    // room_neon has a slightly lower baseboard corner than room_wood
    expect(neonWallClamp.y).toBeGreaterThan(woodWallClamp.y);
  });

  it('allows wall decor on either the left or right wall above baseboard', () => {
    const right = clampToRightWall(0.99, 0.05, 'room_wood');
    expect(right.x).toBeLessThanOrEqual(0.92);
    expect(right.y).toBeGreaterThanOrEqual(0.14);

    const left = clampToRightWall(0.01, 0.9, 'room_wood');
    expect(left.x).toBeGreaterThanOrEqual(0.08);
    expect(left.x).toBeLessThan(0.5);
  });

  it('resolves 16-frame walk sprite row and horizontal flip cleanly', () => {
    expect(resolveWalkSpriteRowAndFlip(0, 1, false)).toEqual({ row: 3, flipX: false });
    expect(resolveWalkSpriteRowAndFlip(0, 1, true)).toEqual({ row: 0, flipX: false });
    expect(resolveWalkSpriteRowAndFlip(0, -1, true)).toEqual({ row: 2, flipX: false });
    expect(resolveWalkSpriteRowAndFlip(1, 0, true)).toEqual({ row: 1, flipX: false });
    expect(resolveWalkSpriteRowAndFlip(-1, 0, true)).toEqual({ row: 1, flipX: true });
  });

  it('sorts rugs first, wall decor second, and floor props/kkiri by Y ascending', () => {
    const sorted = sortStudioDrawables(
      [
        { uid: 'f2', itemId: 'desk_midi', x: 0.4, y: 0.85, scale: 1, flipX: false },
        { uid: 'w1', itemId: 'neon_note', x: 0.68, y: 0.35, scale: 1, flipX: false },
        { uid: 'r1', itemId: 'rug_emerald', x: 0.5, y: 0.77, scale: 1, flipX: false },
        { uid: 'f1', itemId: 'lp_crate', x: 0.55, y: 0.66, scale: 1, flipX: false },
      ],
      'kkiri_classic',
      { x: 0.5, y: 0.78, scale: 1, flipX: false },
    );

    expect(sorted.map((s) => s.uid)).toEqual(['r1', 'w1', 'f1', 'kkiri', 'f2']);
  });

  it('normalizes legacy wall-stuck KKIRI and floor items down below room_neon baseboard', () => {
    const base = createDefaultStudioRoom('Tester');
    const normalized = normalizeRoomPositions({
      ...base,
      room_theme: 'room_neon',
      kkiri_pos: { x: 0.5, y: 0.55, scale: 1, flipX: false },
      placed_items: [
        { uid: 'stuck_desk', itemId: 'desk_midi', x: 0.5, y: 0.55, scale: 1, flipX: false },
        { uid: 'wall_neon', itemId: 'neon_note', x: 0.72, y: 0.35, scale: 1, flipX: false },
      ],
      wall_frames: [{ slot: 0, title: 'EP', memo: '', coverDataUrl: null, x: 0.5, y: 0.9 }],
    });

    expect(normalized.kkiri_pos.y).toBeGreaterThan(0.635);
    expect(normalized.placed_items[0].y).toBeGreaterThan(0.635);
    expect(normalized.placed_items[1].y).toBe(0.35);
    expect(normalized.wall_frames[0].x).toBeGreaterThanOrEqual(0.54);
    expect(normalized.wall_frames[0].y).toBeLessThan(0.635);
  });

  it('normalizes fine rotation angles into [-180, 179]', () => {
    expect(normalizeRotationDeg(90)).toBe(90);
    expect(normalizeRotationDeg(270)).toBe(-90);
    expect(normalizeRotationDeg(17.4)).toBe(17);
    expect(normalizeRotationDeg(Number.NaN)).toBe(0);
    expect(normalizeRotationDeg(-190)).toBe(170);
  });

  it('pushes KKIRI out of furniture footprints and slides/escapes cleanly', () => {
    const fps: FloorFootprint[] = [{ cx: 0.5, cy: 0.8, rx: 0.08, ry: 0.05 }];
    expect(isInsideFootprints(0.5, 0.8, fps)).toBe(true);

    const pushed = pushOutOfFootprints(0.5, 0.8, fps, 'room_neon');
    expect(isInsideFootprints(pushed.x, pushed.y, fps)).toBe(false);

    // Stepping from outside into footprint slides along one free axis
    const slide = resolveKkiriStep(0.41, 0.8, 0.48, 0.81, fps);
    expect(slide.blocked).toBe(false);
    expect(isInsideFootprints(slide.x, slide.y, fps)).toBe(false);

    // Stepping directly into center with neither single-axis move free blocks
    const block = resolveKkiriStep(0.41, 0.8, 0.5, 0.8, fps);
    expect(block.blocked).toBe(true);
    expect(block.x).toBe(0.41);
    expect(block.y).toBe(0.8);

    // Starting inside a footprint allows escaping
    const escape = resolveKkiriStep(0.5, 0.8, 0.4, 0.8, fps);
    expect(escape).toEqual({ x: 0.4, y: 0.8, blocked: false });
  });

  it('sorts, normalizes, and detaches stacked items properly', () => {
    const sorted = sortStudioDrawables(
      [
        { uid: 'desk', itemId: 'desk_midi', x: 0.4, y: 0.7, scale: 1, flipX: false },
        { uid: 'spk', itemId: 'monitor_speaker', x: 0.4, y: 0.9, scale: 1, flipX: false, parentUid: 'desk' },
      ],
      'kkiri_classic',
      { x: 0.5, y: 0.75, scale: 1, flipX: false },
    );
    expect(sorted.map((s) => s.uid)).toEqual(['desk', 'spk', 'kkiri']);

    const base = createDefaultStudioRoom('Stack');
    const normalized = normalizeRoomPositions({
      ...base,
      room_theme: 'room_neon',
      placed_items: [
        { uid: 'desk', itemId: 'desk_midi', x: 0.4, y: 0.76, scale: 1, flipX: false },
        { uid: 'spk_ok', itemId: 'monitor_speaker', x: 0.4, y: 0.9, scale: 1, flipX: false, parentUid: 'desk' },
        { uid: 'spk_orphan', itemId: 'monitor_speaker', x: 0.6, y: 0.82, scale: 1, flipX: false, parentUid: 'missing' },
        { uid: 'plant', itemId: 'monstera_plant', x: 0.5, y: 0.8, scale: 1, flipX: false },
        { uid: 'spk_bad_parent', itemId: 'monitor_speaker', x: 0.5, y: 0.8, scale: 1, flipX: false, parentUid: 'plant' },
        { uid: 'lamp_bad_child', itemId: 'floor_lamp', x: 0.4, y: 0.8, scale: 1, flipX: false, parentUid: 'desk' },
      ],
    });
    const byUid = Object.fromEntries(normalized.placed_items.map((it) => [it.uid, it]));
    expect(byUid.spk_ok.parentUid).toBe('desk');
    expect(byUid.spk_ok.y).toBe(byUid.desk.y);
    expect(byUid.spk_orphan.parentUid).toBeNull();
    expect(byUid.spk_bad_parent.parentUid).toBeNull();
    expect(byUid.lamp_bad_child.parentUid).toBeNull();

    const detached = detachStackChildren(normalized.placed_items, 'desk');
    expect(detached.find((it) => it.uid === 'spk_ok')?.parentUid).toBeNull();
  });

  it('strictly validates YouTube and SoundCloud signboard links', () => {
    expect(parseSignLink('https://youtu.be/dQw4w9WgXcQ')).toMatchObject({
      kind: 'youtube',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      youtubeId: 'dQw4w9WgXcQ',
      host: 'youtu.be',
    });

    const noScheme = parseSignLink('youtube.com/watch?v=dQw4w9WgXcQ&t=10');
    expect(noScheme?.kind).toBe('youtube');
    expect(noScheme?.url.startsWith('https://youtube.com/watch')).toBe(true);
    expect(noScheme?.youtubeId).toBe('dQw4w9WgXcQ');

    expect(parseSignLink('https://www.youtube.com/@kkiri')).toMatchObject({
      kind: 'youtube',
      youtubeId: null,
    });
    expect(parseSignLink('https://music.youtube.com/watch?v=dQw4w9WgXcQ')?.youtubeId).toBe(
      'dQw4w9WgXcQ',
    );
    expect(parseSignLink('https://soundcloud.com/artist/track')).toMatchObject({
      kind: 'soundcloud',
      youtubeId: null,
      host: 'soundcloud.com',
    });

    expect(parseSignLink('https://youtube.com.evil.com/x')).toBeNull();
    expect(parseSignLink('javascript:alert(1)')).toBeNull();
    expect(parseSignLink('https://evil.com')).toBeNull();
    expect(parseSignLink('https://user@youtube.com/')).toBeNull();
    expect(parseSignLink('https://youtube.com:8080/')).toBeNull();
  });

  it('uses flat economy pricing for paid rooms (4) and props (1 or 2)', () => {
    for (const theme of ROOM_THEMES) {
      if (theme.unlockSource === 'shell_shop') {
        expect(theme.shellCost).toBe(4);
      } else {
        expect(theme.shellCost).toBe(0);
      }
    }
    for (const item of STUDIO_ITEMS) {
      if (item.unlockSource === 'shell_shop') {
        expect([1, 2]).toContain(item.shellCost);
      } else {
        expect(item.shellCost).toBe(0);
      }
    }
  });
});
