import { describe, expect, it } from 'vitest';
import {
  ROOM_THEMES,
  STUDIO_ITEMS,
  STUDIO_KKIRI_EDITIONS,
  clampToIsometricFloor,
  clampToRightWall,
  createDefaultStudioRoom,
  normalizeRoomPositions,
  resolveWalkSpriteRowAndFlip,
  sortStudioDrawables,
} from './studioRoomCatalog';

describe('studioRoomCatalog', () => {
  it('defines all 4 room themes, 24 props/trophies, and 8 KKIRI editions + none', () => {
    expect(ROOM_THEMES).toHaveLength(4);
    expect(STUDIO_ITEMS).toHaveLength(24);
    expect(STUDIO_ITEMS.filter((i) => i.category === 'trophy')).toHaveLength(4);
    expect(STUDIO_KKIRI_EDITIONS).toHaveLength(9);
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
});
