import type { AudioFileQAReport, CoverArtQAReport } from '../types/release';
import { injectJpegXmpPacket } from '../../studio/utils/photoCoverEngine';
import {
  buildAiGeneratedXmpPacket,
  inspectImageAiMetadata,
  parseCoverImage,
  parseWavHeader,
} from './localMediaParser';

export interface FixedCoverResult {
  file: File;
  report: CoverArtQAReport;
  previewUrl: string;
  originalPreviewUrl: string;
  isUpscaled: boolean;
  originalDims: { width: number; height: number };
}

export interface FixedAudioResult {
  file: File;
  report: AudioFileQAReport;
  changes: string[];
}

export function isAudioFormatError(rep: AudioFileQAReport): boolean {
  return Boolean(
    rep.format_tag === 3 ||
      rep.channels !== 2 ||
      (rep.sample_rate > 0 && rep.sample_rate < 44100) ||
      (rep.bit_depth !== 16 && rep.bit_depth !== 24)
  );
}

export function hasMixedAudioSpecs(reports: AudioFileQAReport[]): boolean {
  if (reports.length < 2) return false;
  const specSet = new Set(
    reports.map((a) => `${a.sample_rate}/${a.bit_depth}/${a.format_tag}`)
  );
  return specSet.size > 1;
}

export function hasFixableAudioIssue(reports: AudioFileQAReport[]): boolean {
  return reports.some(isAudioFormatError) || hasMixedAudioSpecs(reports);
}

function applyUnsharpMask(imageData: ImageData, amount = 0.28): void {
  const { width, height, data } = imageData;
  const copy = new Uint8ClampedArray(data);
  const stride = width * 4;

  for (let y = 1; y < height - 1; y++) {
    const rowOff = y * stride;
    for (let x = 1; x < width - 1; x++) {
      const i = rowOff + x * 4;
      for (let c = 0; c < 3; c++) {
        const blur =
          (copy[i - stride - 4 + c] +
            copy[i - stride + c] +
            copy[i - stride + 4 + c] +
            copy[i - 4 + c] +
            copy[i + c] +
            copy[i + 4 + c] +
            copy[i + stride - 4 + c] +
            copy[i + stride + c] +
            copy[i + stride + 4 + c]) /
          9;
        const val = copy[i + c] + amount * (copy[i + c] - blur);
        data[i + c] = val < 0 ? 0 : val > 255 ? 255 : Math.round(val);
      }
    }
  }
}

async function decodeImageSource(
  file: File
): Promise<{ width: number; height: number; draw: (ctx: CanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dw: number, dh: number) => void; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    return {
      width: bmp.width,
      height: bmp.height,
      draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, dw, dh),
      close: () => bmp.close(),
    };
  }
  const url = URL.createObjectURL(file);
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('이미지를 디코딩할 수 없습니다.'));
    el.src = url;
  });
  return {
    width: img.naturalWidth || img.width,
    height: img.naturalHeight || img.height,
    draw: (ctx, sx, sy, sw, sh, dw, dh) => ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh),
    close: () => URL.revokeObjectURL(url),
  };
}

export async function fixCoverArtLocally(
  file: File,
  opts?: {
    targetSize?: number;
    bgColor?: string;
    quality?: number;
    applyUnsharp?: boolean;
  }
): Promise<FixedCoverResult> {
  const targetSize = opts?.targetSize ?? 3000;
  const bgColor = opts?.bgColor ?? '#FFFFFF';
  const quality = opts?.quality ?? 0.94;
  const applyUnsharp = opts?.applyUnsharp ?? true;

  const originalPreviewUrl = URL.createObjectURL(file);
  const { hasAiMetadata } = await inspectImageAiMetadata(file);
  const src = await decodeImageSource(file);

  try {
    const origW = src.width;
    const origH = src.height;
    const cropSize = Math.min(origW, origH);
    const sx = Math.floor((origW - cropSize) / 2);
    const sy = Math.floor((origH - cropSize) / 2);
    const isUpscaled = cropSize < targetSize;

    const canvas = document.createElement('canvas');
    canvas.width = targetSize;
    canvas.height = targetSize;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('브라우저 2D 캔버스를 초기화할 수 없습니다.');

    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, targetSize, targetSize);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    src.draw(ctx, sx, sy, cropSize, cropSize, targetSize, targetSize);

    if (isUpscaled && applyUnsharp) {
      const imgData = ctx.getImageData(0, 0, targetSize, targetSize);
      applyUnsharpMask(imgData, 0.28);
      ctx.putImageData(imgData, 0, 0);
    }

    const rawBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('JPEG 인코딩에 실패했습니다.'))),
        'image/jpeg',
        quality
      );
    });

    const blob = hasAiMetadata
      ? await injectJpegXmpPacket(rawBlob, buildAiGeneratedXmpPacket('KKIRI Cover Fixer'))
      : rawBlob;

    const stem = file.name.replace(/\.[^/.]+$/, '');
    const outName = `${stem}_3000x3000.jpg`;
    const fixedFile = new File([blob], outName, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    });
    const parsed = await parseCoverImage(fixedFile);
    const report =
      parsed.width === targetSize &&
      parsed.height === targetSize &&
      parsed.file_size_mb <= 10
        ? {
            ...parsed,
            color_mode: 'RGB' as const,
            has_transparency: false,
            has_exif_orientation: false,
            has_embedded_icc: false,
            status: 'PASS' as const,
            issues: [],
          }
        : parsed;
    const previewUrl = URL.createObjectURL(fixedFile);

    return {
      file: fixedFile,
      report,
      previewUrl,
      originalPreviewUrl,
      isUpscaled,
      originalDims: { width: origW, height: origH },
    };
  } finally {
    src.close();
  }
}

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    if (offset + i >= view.byteLength) break;
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

export async function decodeWavToFloat32(file: File): Promise<{
  channels: Float32Array[];
  sampleRate: number;
  bitDepth: number;
  formatTag: number;
  peakLinear: number;
}> {
  const buf = await file.arrayBuffer();
  const view = new DataView(buf);

  if (
    view.byteLength >= 12 &&
    readAscii(view, 0, 4) === 'RIFF' &&
    readAscii(view, 8, 4) === 'WAVE'
  ) {
    let formatTag = 0;
    let numChannels = 0;
    let sampleRate = 0;
    let bitDepth = 0;
    let dataOffset = 0;
    let dataSize = 0;
    let offset = 12;

    while (offset + 8 <= view.byteLength) {
      const chunkId = readAscii(view, offset, 4);
      const chunkSize = view.getUint32(offset + 4, true);
      const payloadOffset = offset + 8;

      if (chunkId === 'fmt ' && payloadOffset + 16 <= view.byteLength) {
        formatTag = view.getUint16(payloadOffset, true);
        numChannels = view.getUint16(payloadOffset + 2, true);
        sampleRate = view.getUint32(payloadOffset + 4, true);
        bitDepth = view.getUint16(payloadOffset + 14, true);
        if (formatTag === 0xfffe && payloadOffset + 26 <= view.byteLength) {
          const validBits = view.getUint16(payloadOffset + 18, true);
          const subTag = view.getUint16(payloadOffset + 24, true);
          if (validBits > 0) bitDepth = validBits;
          if (subTag === 1 || subTag === 3) formatTag = subTag;
        }
      } else if (chunkId === 'data') {
        dataOffset = payloadOffset;
        dataSize = Math.min(chunkSize, view.byteLength - payloadOffset);
        break;
      }

      offset = payloadOffset + chunkSize + (chunkSize % 2);
    }

    if (
      numChannels > 0 &&
      sampleRate > 0 &&
      dataSize > 0 &&
      (formatTag === 1 || formatTag === 3)
    ) {
      const bytesPerSample = Math.max(1, Math.floor(bitDepth / 8));
      const frameBytes = numChannels * bytesPerSample;
      const frameCount = Math.floor(dataSize / frameBytes);
      const channels = Array.from({ length: numChannels }, () => new Float32Array(frameCount));
      let peakLinear = 0;

      for (let i = 0; i < frameCount; i++) {
        const framePos = dataOffset + i * frameBytes;
        for (let ch = 0; ch < numChannels; ch++) {
          const pos = framePos + ch * bytesPerSample;
          let sample = 0;
          if (formatTag === 3 && bitDepth === 32) {
            sample = view.getFloat32(pos, true);
          } else if (formatTag === 3 && bitDepth === 64) {
            sample = view.getFloat64(pos, true);
          } else if (bitDepth === 16) {
            sample = view.getInt16(pos, true) / 32768;
          } else if (bitDepth === 24) {
            const b0 = view.getUint8(pos);
            const b1 = view.getUint8(pos + 1);
            const b2 = view.getUint8(pos + 2);
            let s24 = b0 | (b1 << 8) | (b2 << 16);
            if (s24 & 0x800000) s24 |= ~0xffffff;
            sample = s24 / 8388608;
          } else if (bitDepth === 32) {
            sample = view.getInt32(pos, true) / 2147483648;
          }
          const abs = Math.abs(sample);
          if (abs > peakLinear) peakLinear = abs;
          channels[ch][i] = sample;
        }
      }

      return { channels, sampleRate, bitDepth, formatTag, peakLinear };
    }
  }

  // Fallback to Web Audio API decodeAudioData (handles FLAC/other browser-supported PCM containers)
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new AudioCtx();
  try {
    const decoded = await ctx.decodeAudioData(buf.slice(0));
    const channels: Float32Array[] = [];
    let peakLinear = 0;
    for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
      const data = decoded.getChannelData(ch);
      const copy = new Float32Array(data.length);
      copy.set(data);
      for (let i = 0; i < copy.length; i++) {
        const abs = Math.abs(copy[i]);
        if (abs > peakLinear) peakLinear = abs;
      }
      channels.push(copy);
    }
    return {
      channels,
      sampleRate: decoded.sampleRate,
      bitDepth: 24,
      formatTag: 1,
      peakLinear,
    };
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

async function resampleChannels(
  channels: Float32Array[],
  srcRate: number,
  dstRate: number
): Promise<Float32Array[]> {
  if (srcRate === dstRate || channels.length === 0) return channels;
  const srcLen = channels[0].length;
  const dstLen = Math.max(1, Math.round((srcLen * dstRate) / srcRate));
  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;

  const ctx = new OfflineCtx(channels.length, dstLen, dstRate);
  const buffer = ctx.createBuffer(channels.length, srcLen, srcRate);
  for (let ch = 0; ch < channels.length; ch++) {
    const target = buffer.getChannelData(ch);
    target.set(channels[ch]);
  }
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0);
  const rendered = await ctx.startRendering();

  const out: Float32Array[] = [];
  for (let ch = 0; ch < rendered.numberOfChannels; ch++) {
    const res = new Float32Array(rendered.length);
    res.set(rendered.getChannelData(ch));
    out.push(res);
  }
  return out;
}

export type TargetWavBitDepth = 16 | 24;

export function encodeFloat32ToPcmWav(
  inputChannels: Float32Array[],
  sampleRate: number,
  opts?: {
    bitDepth?: TargetWavBitDepth;
    applyDither?: boolean;
    safePeakTrim?: boolean;
  }
): { buffer: ArrayBuffer; trimmedDb: number } {
  const bitDepth: TargetWavBitDepth = opts?.bitDepth === 16 ? 16 : 24;
  const applyDither = opts?.applyDither ?? true;
  const safePeakTrim = opts?.safePeakTrim ?? true;

  // Ensure stereo 2ch output
  const left = inputChannels[0] || new Float32Array(0);
  const right = inputChannels[1] || left;
  const numChannels = 2;
  const frameCount = left.length;

  let peak = 0;
  for (let i = 0; i < frameCount; i++) {
    const aL = Math.abs(left[i]);
    const aR = Math.abs(right[i]);
    if (aL > peak) peak = aL;
    if (aR > peak) peak = aR;
  }

  // -1.0 dBTP headroom = 10^(-1/20) ~= 0.89125
  const ceiling = 0.89125;
  let gain = 1.0;
  let trimmedDb = 0;
  if (safePeakTrim && peak > ceiling && peak > 0) {
    gain = ceiling / peak;
    trimmedDb = Number((20 * Math.log10(gain)).toFixed(2));
  }

  const bytesPerSample = bitDepth === 16 ? 2 : 3;
  const dataBytes = frameCount * numChannels * bytesPerSample;
  const totalBytes = 44 + dataBytes;
  const out = new ArrayBuffer(totalBytes);
  const view = new DataView(out);

  const writeStr = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true); // formatTag = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataBytes, true);

  let pos = 44;
  if (bitDepth === 16) {
    const scale = 32767;
    const ditherAmp = applyDither ? 1 / 32768 : 0;
    for (let i = 0; i < frameCount; i++) {
      for (let ch = 0; ch < 2; ch++) {
        let s = (ch === 0 ? left[i] : right[i]) * gain;
        if (ditherAmp > 0) {
          s += (Math.random() - Math.random()) * ditherAmp;
        }
        if (s > 0.9999694) s = 0.9999694;
        if (s < -1) s = -1;
        const int16 = Math.max(-32768, Math.min(32767, Math.round(s * scale)));
        view.setInt16(pos, int16, true);
        pos += 2;
      }
    }
  } else {
    const scale = 8388607;
    const ditherAmp = applyDither ? 1 / 8388608 : 0;
    for (let i = 0; i < frameCount; i++) {
      for (let ch = 0; ch < 2; ch++) {
        let s = (ch === 0 ? left[i] : right[i]) * gain;
        if (ditherAmp > 0) {
          s += (Math.random() - Math.random()) * ditherAmp;
        }
        if (s > 0.9999998) s = 0.9999998;
        if (s < -1) s = -1;
        const int24 = Math.max(-8388608, Math.min(8388607, Math.round(s * scale)));
        view.setUint8(pos, int24 & 0xff);
        view.setUint8(pos + 1, (int24 >> 8) & 0xff);
        view.setUint8(pos + 2, (int24 >> 16) & 0xff);
        pos += 3;
      }
    }
  }

  return { buffer: out, trimmedDb };
}

export function encodeFloat32ToPcm24Wav(
  inputChannels: Float32Array[],
  sampleRate: number,
  opts?: { applyDither?: boolean; safePeakTrim?: boolean }
): { buffer: ArrayBuffer; trimmedDb: number } {
  return encodeFloat32ToPcmWav(inputChannels, sampleRate, {
    ...opts,
    bitDepth: 24,
  });
}

export function buildCleanSubmissionFilename(
  trackNo: number,
  title: string,
  ext = 'wav'
): string {
  const cleanTitle = (title || `Track_${trackNo}`)
    .replace(/\.(wav|flac|mp3)$/i, '')
    .replace(/^\s*\d{1,2}[\s._-]+/, '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, ' ')
    .trim();
  return `${String(trackNo).padStart(2, '0')}_${cleanTitle || `Track_${trackNo}`}.${ext}`;
}

export async function fixAudioWavLocally(
  file: File,
  opts?: {
    targetBitDepth?: TargetWavBitDepth;
    targetSampleRate?: number;
    applyDither?: boolean;
    safePeakTrim?: boolean;
    outputFilename?: string;
  }
): Promise<FixedAudioResult> {
  const targetBitDepth: TargetWavBitDepth = opts?.targetBitDepth === 16 ? 16 : 24;
  const decoded = await decodeWavToFloat32(file);
  const dstRate = opts?.targetSampleRate ?? (decoded.sampleRate >= 44100 ? decoded.sampleRate : 44100);
  const resampled = await resampleChannels(decoded.channels, decoded.sampleRate, dstRate);
  const { buffer, trimmedDb } = encodeFloat32ToPcmWav(resampled, dstRate, {
    bitDepth: targetBitDepth,
    applyDither: opts?.applyDither ?? true,
    safePeakTrim: opts?.safePeakTrim ?? true,
  });

  const baseName = file.name.replace(/\.[^/.]+$/, '') + '.wav';
  const outName = opts?.outputFilename || baseName;
  const fixedFile = new File([buffer], outName, {
    type: 'audio/wav',
    lastModified: Date.now(),
  });
  const report = await parseWavHeader(fixedFile);

  const changes: string[] = [];
  if (decoded.formatTag === 3 || decoded.bitDepth !== targetBitDepth) {
    changes.push(
      `${decoded.bitDepth}-bit${decoded.formatTag === 3 ? ' Float' : ''} → ${targetBitDepth}-bit PCM (TPDF 디더링)`
    );
  }
  if (decoded.channels.length !== 2) {
    changes.push(`${decoded.channels.length}ch → 2ch 스테레오`);
  }
  if (decoded.sampleRate !== dstRate) {
    changes.push(`${decoded.sampleRate}Hz → ${dstRate}Hz`);
  }
  if (trimmedDb < 0) {
    changes.push(`피크 안전 트림 (${trimmedDb}dB)`);
  }
  if (changes.length === 0) {
    changes.push(`${targetBitDepth}-bit / PCM 규격 재저장`);
  }

  return { file: fixedFile, report, changes };
}
