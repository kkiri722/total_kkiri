import { describe, expect, it } from 'vitest';
import {
  PHOTO_LOOKBOOK_PRESETS,
  applyAutoToneAndAdjustments,
  applyPixelColorGrading,
  assessPhotoResolution,
  buildAiCompositeXmpPacket,
  buildHumanPhotoXmpPacket,
  checkDistributorCoverText,
  computeCoverCropRect,
  computeWcagContrastRatio,
  findHitTextLayerId,
  normalizeStrokePoint,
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
});
