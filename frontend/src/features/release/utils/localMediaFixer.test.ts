import { afterEach, describe, expect, it, vi } from 'vitest';
import { injectJpegXmpPacket } from '../../studio/utils/photoCoverEngine';
import {
  encodeFloat32ToPcm24Wav,
  encodeFloat32ToPcmWav,
  fixCoverArtLocally,
} from './localMediaFixer';
import { buildAiGeneratedXmpPacket, parseCoverImage } from './localMediaParser';

function readAscii(view: DataView, off: number, len: number): string {
  let out = '';
  for (let i = 0; i < len; i++) {
    out += String.fromCharCode(view.getUint8(off + i));
  }
  return out;
}

function makeHotSine(frames: number, amplitude = 1.2): Float32Array {
  const ch = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    ch[i] = amplitude * Math.sin((2 * Math.PI * 440 * i) / 44100);
  }
  return ch;
}

describe('encodeFloat32ToPcmWav', () => {
  it('encodes valid 24-bit PCM WAV and trims hot peaks to -1.0 dBTP without clipping', () => {
    const frames = 1024;
    const hot = makeHotSine(frames, 1.2);
    const { buffer, trimmedDb } = encodeFloat32ToPcmWav([hot, hot], 44100, {
      bitDepth: 24,
      applyDither: true,
      safePeakTrim: true,
    });

    const view = new DataView(buffer);
    expect(buffer.byteLength).toBe(44 + frames * 2 * 3);
    expect(readAscii(view, 0, 4)).toBe('RIFF');
    expect(readAscii(view, 8, 4)).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(44100 * 2 * 3);
    expect(view.getUint16(32, true)).toBe(6);
    expect(view.getUint16(34, true)).toBe(24);
    expect(trimmedDb).toBeLessThan(0);

    let maxAbs = 0;
    for (let pos = 44; pos < buffer.byteLength; pos += 3) {
      let s24 =
        view.getUint8(pos) |
        (view.getUint8(pos + 1) << 8) |
        (view.getUint8(pos + 2) << 16);
      if (s24 & 0x800000) s24 |= ~0xffffff;
      const abs = Math.abs(s24) / 8388607;
      if (abs > maxAbs) maxAbs = abs;
    }
    expect(maxAbs).toBeGreaterThan(0.85);
    expect(maxAbs).toBeLessThanOrEqual(0.90);
  });

  it('encodes valid 16-bit PCM WAV and avoids overflow/wrapping on hot input', () => {
    const frames = 1024;
    const hot = makeHotSine(frames, 1.2);
    const { buffer, trimmedDb } = encodeFloat32ToPcmWav([hot, hot], 44100, {
      bitDepth: 16,
      applyDither: true,
      safePeakTrim: true,
    });

    const view = new DataView(buffer);
    expect(buffer.byteLength).toBe(44 + frames * 2 * 2);
    expect(readAscii(view, 0, 4)).toBe('RIFF');
    expect(readAscii(view, 8, 4)).toBe('WAVE');
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // stereo
    expect(view.getUint32(24, true)).toBe(44100);
    expect(view.getUint32(28, true)).toBe(44100 * 2 * 2);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(trimmedDb).toBeLessThan(0);

    let maxAbs = 0;
    for (let pos = 44; pos < buffer.byteLength; pos += 2) {
      const s16 = view.getInt16(pos, true);
      const abs = Math.abs(s16) / 32767;
      if (abs > maxAbs) maxAbs = abs;
    }
    expect(maxAbs).toBeGreaterThan(0.85);
    expect(maxAbs).toBeLessThanOrEqual(0.90);
  });

  it('keeps encodeFloat32ToPcm24Wav backward compatible', () => {
    const ch = makeHotSine(256, 0.5);
    const { buffer, trimmedDb } = encodeFloat32ToPcm24Wav([ch], 48000, {
      applyDither: false,
      safePeakTrim: true,
    });
    const view = new DataView(buffer);
    expect(buffer.byteLength).toBe(44 + 256 * 2 * 3);
    expect(view.getUint32(24, true)).toBe(48000);
    expect(view.getUint16(34, true)).toBe(24);
    expect(trimmedDb).toBe(0);
  });
});

function buildMinimalJpegBytes(): Uint8Array {
  return new Uint8Array([
    0xff, 0xd8, // SOI
    0xff, 0xc0, 0x00, 0x11, // SOF0 len=17
    0x08, // precision
    0x0b, 0xb8, // height = 3000
    0x0b, 0xb8, // width = 3000
    0x03, // components = RGB
    0x01, 0x22, 0x00,
    0x02, 0x11, 0x01,
    0x03, 0x11, 0x01,
    0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00,
    0xff, 0xd9, // EOI
  ]);
}

describe('fixCoverArtLocally AI XMP preservation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('preserves trainedAlgorithmicMedia XMP metadata through JPEG re-encoding', async () => {
    const bareJpeg = new Blob([new Uint8Array(buildMinimalJpegBytes())], { type: 'image/jpeg' });
    const aiJpegBlob = await injectJpegXmpPacket(
      bareJpeg,
      buildAiGeneratedXmpPacket('Upstream AI Generator'),
    );
    const inputFile = new File([aiJpegBlob], 'ai_cover.jpg', { type: 'image/jpeg' });

    const origBitmap = globalThis.createImageBitmap;
    vi.stubGlobal('createImageBitmap', vi.fn(async () => ({
      width: 3000,
      height: 3000,
      close: () => undefined,
    })));
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: vi.fn(() => 'blob:mock-cover'),
      revokeObjectURL: vi.fn(),
    });

    const mockCtx = {
      fillStyle: '#FFFFFF',
      imageSmoothingEnabled: true,
      imageSmoothingQuality: 'high',
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      getImageData: vi.fn(() => ({ width: 1, height: 1, data: new Uint8ClampedArray(4) })),
      putImageData: vi.fn(),
    };
    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: () => mockCtx,
      toBlob: (cb: (b: Blob | null) => void) => {
        cb(new Blob([new Uint8Array(buildMinimalJpegBytes())], { type: 'image/jpeg' }));
      },
    } as unknown as HTMLCanvasElement;
    vi.stubGlobal('document', {
      createElement: (tag: string) => {
        if (tag === 'canvas') return mockCanvas;
        throw new Error(`Unexpected element: ${tag}`);
      },
    });

    try {
      const result = await fixCoverArtLocally(inputFile, {
        targetSize: 3000,
        applyUnsharp: false,
      });
      expect(result.report.has_ai_metadata).toBe(true);
      const reparsed = await parseCoverImage(result.file);
      expect(reparsed.has_ai_metadata).toBe(true);
      const outputText = new TextDecoder('latin1').decode(await result.file.arrayBuffer());
      expect(outputText).toContain('trainedAlgorithmicMedia');
      expect(outputText).toContain('KKIRI Cover Fixer');
    } finally {
      if (origBitmap) {
        vi.stubGlobal('createImageBitmap', origBitmap);
      }
    }
  });
});
