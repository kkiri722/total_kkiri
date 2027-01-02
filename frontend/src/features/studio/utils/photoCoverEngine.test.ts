import { describe, expect, it } from 'vitest';
import {
  PHOTO_EDITION_OPTIONS,
  PHOTO_LOOKBOOK_PRESETS,
  PHOTO_STICKER_OPTIONS,
  applyAutoToneAndAdjustments,
  applyPixelColorGrading,
  applyRgbSplitEffect,
  assessPhotoResolution,
  buildAiCompositeXmpPacket,
  buildHumanPhotoXmpPacket,
  checkDistributorCoverText,
  computeCoverCropRect,
  computeWcagContrastRatio,
  findHitStickerLayerId,
  findHitTextLayerId,
  injectJpegXmpPacket,
  mapPanToSourceSpace,
  normalizeStrokePoint,
  snapNormalizedCoord,
} from './photoCoverEngine';

describe('photoCoverEngine', () => {
  it('computes clamped square crop rects across zoom and pan boundaries', () => {
    // 4000x3000 landscape centered
    const c0 = computeCoverCropRect(4000, 3000, 1, 0, 0);
    expect(c0).toEqual({ sx: 500, sy: 0, sw: 3000, sh: 3000 });

    // Extreme pan stays strictly inside bounds
    const cRight = computeCoverCropRect(4000, 3000, 1, 5, -5);
    expect(cRight.sx).toBe(1000);
    expect(cRight.sy).toBe(0);
    expect(cRight.sw).toBe(3000);

    // 2x zoom halves side length and stays within image dimensions
    const cZoom = computeCoverCropRect(2000, 4000, 2, 0, 1);
    expect(cZoom.sw).toBe(1000);
    expect(cZoom.sh).toBe(1000);
    expect(cZoom.sy + cZoom.sh).toBeLessThanOrEqual(4000);
    expect(cZoom.sx + cZoom.sw).toBeLessThanOrEqual(2000);
  });

  it('classifies photo resolution tiers accurately', () => {
    expect(assessPhotoResolution(2400).tier).toBe('optimal');
    expect(assessPhotoResolution(1200).tier).toBe('good');
    expect(assessPhotoResolution(800).tier).toBe('low');
  });

  it('flags distributor-banned COV-02 text patterns', () => {
    expect(checkDistributorCoverText('Midnight Breeze', 'RAY')).toEqual([]);

    const warnings = checkDistributorCoverText('Love @ray_official Spotify', 'www.ray.com');
    const tokens = warnings.map((w) => w.token.toLowerCase());
    expect(tokens).toContain('@ray_official');
    expect(tokens).toContain('spotify');
    expect(tokens).toContain('www.ray.com');
  });

  it('calculates exact WCAG 2.1 contrast ratio', () => {
    expect(computeWcagContrastRatio([0, 0, 0], [255, 255, 255])).toBe(21);
    expect(computeWcagContrastRatio([128, 128, 128], [128, 128, 128])).toBe(1);
    expect(computeWcagContrastRatio([20, 20, 24], [255, 255, 255])).toBeGreaterThan(15);
  });

  it('applies all 6 color grading presets cleanly without corrupting alpha', () => {
    const base = new Uint8ClampedArray([
      20, 30, 40, 255,
      128, 120, 110, 255,
      235, 215, 195, 255,
    ]);

    // Clean is exact no-op
    const clean = new Uint8ClampedArray(base);
    applyPixelColorGrading(clean, 'clean', ['#1ed760', '#8b5cf6'], 1);
    expect(Array.from(clean)).toEqual(Array.from(base));

    // Noir enforces grayscale R=G=B
    const noir = new Uint8ClampedArray(base);
    applyPixelColorGrading(noir, 'noir', ['#1ed760', '#8b5cf6'], 1);
    for (let i = 0; i < noir.length; i += 4) {
      expect(noir[i]).toBe(noir[i + 1]);
      expect(noir[i + 1]).toBe(noir[i + 2]);
      expect(noir[i + 3]).toBe(255);
    }

    // Film / indie / cinema / duotone all produce valid RGBA values and modify tones
    for (const preset of ['film35', 'indie_fade', 'cinematic_night', 'chart_duotone'] as const) {
      const buf = new Uint8ClampedArray(base);
      applyPixelColorGrading(buf, preset, ['#223366', '#eeaa55'], 0.9);
      expect(Array.from(buf)).not.toEqual(Array.from(base));
      expect(buf[3]).toBe(255);
      expect(buf[7]).toBe(255);
      expect(buf[11]).toBe(255);
    }
  });

  it('builds human photography XMP metadata without AI generation tags', () => {
    const edited = buildHumanPhotoXmpPacket(true);
    expect(edited).toContain('humanEdits');
    expect(edited).not.toContain('trainedAlgorithmicMedia');

    const raw = buildHumanPhotoXmpPacket(false);
    expect(raw).toContain('digitalCapture');
    expect(raw).not.toContain('trainedAlgorithmicMedia');

    const aiComposite = buildAiCompositeXmpPacket();
    expect(aiComposite).toContain('compositeWithTrainedAlgorithmicMedia');
  });

  it('exposes 6 curated one-click lookbook presets with valid ranges', () => {
    expect(PHOTO_LOOKBOOK_PRESETS).toHaveLength(6);
    const ids = new Set(PHOTO_LOOKBOOK_PRESETS.map((l) => l.id));
    expect(ids.size).toBe(6);
    for (const lb of PHOTO_LOOKBOOK_PRESETS) {
      expect(lb.config.gradeStrength).toBeGreaterThanOrEqual(0);
      expect(lb.config.gradeStrength).toBeLessThanOrEqual(1);
      expect(lb.config.fontScale).toBeGreaterThanOrEqual(0.7);
      expect(lb.config.fontScale).toBeLessThanOrEqual(1.5);
    }
  });

  it('applies auto-tone and manual exposure/contrast/warmth within RGBA bounds', () => {
    const darkLowContrast = new Uint8ClampedArray([
      42, 44, 48, 255,
      64, 62, 60, 255,
      86, 84, 80, 255,
      110, 108, 106, 255,
    ]);
    const copy = new Uint8ClampedArray(darkLowContrast);
    applyAutoToneAndAdjustments(copy, {
      autoTone: true,
      exposure: 0.1,
      contrast: 0.12,
      warmth: 0.15,
    });
    expect(Array.from(copy)).not.toEqual(Array.from(darkLowContrast));
    for (let i = 0; i < copy.length; i += 4) {
      expect(Number.isFinite(copy[i])).toBe(true);
      expect(copy[i]).toBeGreaterThanOrEqual(0);
      expect(copy[i]).toBeLessThanOrEqual(255);
      expect(copy[i + 3]).toBe(255);
    }
    // Highest pixel should be lifted/expanded brighter than original 110
    expect(copy[12]).toBeGreaterThan(darkLowContrast[12]);
  });

  it('clamps normalized stroke coordinates and stylus pressure safely', () => {
    const rect = { left: 100, top: 200, width: 400, height: 400 };
    expect(normalizeStrokePoint(300, 400, rect, 0.7)).toEqual({ x: 0.5, y: 0.5, p: 0.7 });
    expect(normalizeStrokePoint(-50, 999, rect, 2.5)).toEqual({ x: 0, y: 1, p: 1 });
    expect(normalizeStrokePoint(100, 200, rect, 0)).toEqual({ x: 0, y: 0, p: 0.5 });
    expect(normalizeStrokePoint(100, 200, rect, 0.05)).toEqual({ x: 0, y: 0, p: 0.25 });
  });

  it('hit-tests extra text layers topmost-first and audits COV-02 text inside them', () => {
    const layers = [
      {
        id: 'layer_1',
        text: 'feat. Moon',
        x: 0.5,
        y: 0.35,
        fontFamily: 'caveat' as const,
        fontScale: 1,
        letterSpacing: 0,
        color: '#ffffff',
      },
      {
        id: 'layer_2',
        text: '2026',
        x: 0.52,
        y: 0.36,
        fontFamily: 'bebas' as const,
        fontScale: 1.2,
        letterSpacing: 0.04,
        color: '#ffffff',
      },
    ];
    expect(findHitTextLayerId(layers, 0.51, 0.355)).toBe('layer_2');
    expect(findHitTextLayerId(layers, 0.1, 0.9)).toBeNull();

    const warnings = checkDistributorCoverText('Clean Title', 'RAY', ['@spam_id', 'spotify']);
    const tokens = warnings.map((w) => w.token.toLowerCase());
    expect(tokens).toContain('@spam_id');
    expect(tokens).toContain('spotify');
  });

  it('exposes 6 sleeve editions and 8 vector album stickers', () => {
    expect(PHOTO_EDITION_OPTIONS.map((e) => e.id)).toEqual([
      'full',
      'framed',
      'gallery',
      'polaroid',
      'film_strip',
      'poster_split',
    ]);
    expect(PHOTO_STICKER_OPTIONS).toHaveLength(8);
    expect(new Set(PHOTO_STICKER_OPTIONS.map((s) => s.id)).size).toBe(8);
  });

  it('snaps normalized coordinates magnetically only within threshold', () => {
    expect(snapNormalizedCoord(0.512, 0.5, 0.02)).toEqual({ value: 0.5, snapped: true });
    expect(snapNormalizedCoord(0.48, 0.5, 0.02)).toEqual({ value: 0.5, snapped: true });
    expect(snapNormalizedCoord(0.55, 0.5, 0.02)).toEqual({ value: 0.55, snapped: false });
    expect(snapNormalizedCoord(0.12, 0.5, 0.02)).toEqual({ value: 0.12, snapped: false });
  });

  it('hit-tests vector stickers topmost-first and ignores misses', () => {
    const stickers = [
      { id: 'stk_1', kind: 'stereo' as const, x: 0.5, y: 0.5, scale: 1, color: '#ffffff' },
      { id: 'stk_2', kind: 'heart' as const, x: 0.52, y: 0.51, scale: 1.1, color: '#ef4444' },
    ];
    expect(findHitStickerLayerId(stickers, 0.51, 0.505)).toBe('stk_2');
    expect(findHitStickerLayerId(stickers, 0.1, 0.1)).toBeNull();
  });

  it('shifts red and blue channels horizontally in applyRgbSplitEffect without altering alpha', () => {
    const width = 10;
    const height = 1;
    const data = new Uint8ClampedArray(width * 4);
    for (let x = 0; x < width; x += 1) {
      const i = x * 4;
      data[i] = x === 4 ? 255 : 0; // Red spike at x=4
      data[i + 1] = 100; // Green constant
      data[i + 2] = x === 4 ? 255 : 0; // Blue spike at x=4
      data[i + 3] = 255;
    }
    applyRgbSplitEffect(data, width, height, 1);
    // Green & Alpha stay intact everywhere
    for (let x = 0; x < width; x += 1) {
      expect(data[x * 4 + 1]).toBe(100);
      expect(data[x * 4 + 3]).toBe(255);
    }
    // Red shifted right in dst (sampling left from x-dx), Blue shifted left in dst (sampling right from x+dx)
    expect(data[5 * 4]).toBe(255);
    expect(data[3 * 4 + 2]).toBe(255);
  });

  it('maps UI pan coordinates back into source photo space under flipX and 90/180/270 rotations', () => {
    expect(mapPanToSourceSpace(0.3, -0.2, 0, false)).toEqual([0.3, -0.2]);
    expect(mapPanToSourceSpace(0.3, -0.2, 0, true)).toEqual([-0.3, -0.2]);
    expect(mapPanToSourceSpace(0.3, -0.2, 90, false)).toEqual([-0.2, -0.3]);
    expect(mapPanToSourceSpace(0.3, -0.2, 180, false)).toEqual([-0.3, 0.2]);
    expect(mapPanToSourceSpace(0.3, -0.2, 270, false)).toEqual([0.2, 0.3]);
    expect(mapPanToSourceSpace(0.3, -0.2, 90, true)).toEqual([-0.2, 0.3]);
  });

  it('injects Adobe XMP APP1 segment right after JPEG SOI and matches localMediaParser format', async () => {
    const minimalJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xd9]);
    const jpegBlob = new Blob([minimalJpeg], { type: 'image/jpeg' });
    const aiXmp = buildAiCompositeXmpPacket();

    const injected = await injectJpegXmpPacket(jpegBlob, aiXmp);
    const out = new Uint8Array(await injected.arrayBuffer());
    const dv = new DataView(out.buffer);

    expect(injected.type).toBe('image/jpeg');
    expect(out[0]).toBe(0xff);
    expect(out[1]).toBe(0xd8);
    expect(out[2]).toBe(0xff);
    expect(out[3]).toBe(0xe1);

    const segLen = dv.getUint16(4, false);
    const segStart = 6;
    const ns = 'http://ns.adobe.com/xap/1.0/\0';
    const xmpBytes = new TextEncoder().encode(aiXmp);
    expect(segLen).toBe(2 + ns.length + xmpBytes.length);

    let segAscii = '';
    for (let i = 0; i < segLen - 2; i += 1) {
      segAscii += String.fromCharCode(out[segStart + i]);
    }
    expect(segAscii.slice(0, 4)).toBe('http');
    expect(segAscii.startsWith(ns)).toBe(true);
    expect(segAscii.toLowerCase()).toContain('trainedalgorithmicmedia');

    // Original content preserved immediately after APP1 segment
    expect(Array.from(out.subarray(4 + segLen))).toEqual(Array.from(minimalJpeg.subarray(2)));

    // Human photo XMP omits trainedalgorithmicmedia
    const humanInjected = await injectJpegXmpPacket(jpegBlob, buildHumanPhotoXmpPacket(true));
    const humanOut = new Uint8Array(await humanInjected.arrayBuffer());
    const humanSegLen = new DataView(humanOut.buffer).getUint16(4, false);
    let humanAscii = '';
    for (let i = 0; i < humanSegLen - 2; i += 1) {
      humanAscii += String.fromCharCode(humanOut[6 + i]);
    }
    expect(humanAscii.slice(0, 4)).toBe('http');
    expect(humanAscii.toLowerCase()).not.toContain('trainedalgorithmicmedia');
    expect(humanAscii).toContain('humanEdits');
  });

  it('returns original blob unchanged for invalid JPEG or oversized XMP packet', async () => {
    const pngHeader = new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a])], {
      type: 'image/png',
    });
    const unchangedInvalid = await injectJpegXmpPacket(pngHeader, buildHumanPhotoXmpPacket(false));
    expect(unchangedInvalid).toBe(pngHeader);

    const minimalJpeg = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], {
      type: 'image/jpeg',
    });
    const oversizedXmp = 'x'.repeat(65536);
    const unchangedOversized = await injectJpegXmpPacket(minimalJpeg, oversizedXmp);
    expect(unchangedOversized).toBe(minimalJpeg);
  });
});
