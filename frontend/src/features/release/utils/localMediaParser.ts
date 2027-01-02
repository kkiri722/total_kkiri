import { injectJpegXmpPacket } from '../../studio/utils/photoCoverEngine';
import type {
  AudioFileQAReport,
  ColorMode,
  CoverArtQAReport,
} from '../types/release';

function readAscii(view: DataView, offset: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) {
    if (offset + i >= view.byteLength) break;
    out += String.fromCharCode(view.getUint8(offset + i));
  }
  return out;
}

export function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '00:00';
  const total = Math.round(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Zero-Upload WAV binary header parser using File.slice + DataView.
 * Walks RIFF chunks (skipping JUNK, bext, FLLR, LIST) without decodeAudioData().
 */
export async function parseWavHeader(file: File): Promise<AudioFileQAReport> {
  const headerLen = Math.min(file.size, 512 * 1024);
  const buf = await file.slice(0, headerLen).arrayBuffer();
  const view = new DataView(buf);

  if (view.byteLength < 12 || readAscii(view, 0, 4) !== 'RIFF' || readAscii(view, 8, 4) !== 'WAVE') {
    return {
      filename: file.name,
      sample_rate: 0,
      bit_depth: 0,
      channels: 0,
      format_tag: 0,
      duration_sec: 0,
      status: 'ERROR',
      issues: ['유효한 RIFF/WAVE 파일이 아닙니다.'],
    };
  }

  let formatTag = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitDepth = 0;
  let dataSize = 0;
  let foundFmt = false;
  let offset = 12;

  while (offset + 8 <= view.byteLength) {
    const chunkId = readAscii(view, offset, 4);
    const chunkSize = view.getUint32(offset + 4, true);
    const payloadOffset = offset + 8;

    if (chunkId === 'fmt ') {
      if (payloadOffset + 16 <= view.byteLength) {
        formatTag = view.getUint16(payloadOffset, true);
        channels = view.getUint16(payloadOffset + 2, true);
        sampleRate = view.getUint32(payloadOffset + 4, true);
        bitDepth = view.getUint16(payloadOffset + 14, true);

        // WAVE_FORMAT_EXTENSIBLE (0xFFFE)
        if (formatTag === 0xfffe && payloadOffset + 26 <= view.byteLength) {
          const validBits = view.getUint16(payloadOffset + 18, true);
          const subFormatTag = view.getUint16(payloadOffset + 24, true);
          if (validBits > 0) bitDepth = validBits;
          if (subFormatTag === 1 || subFormatTag === 3) {
            formatTag = subFormatTag;
          }
        }
        foundFmt = true;
      }
    } else if (chunkId === 'data') {
      dataSize = chunkSize;
      if (foundFmt) break;
    }

    // RIFF chunks are word-aligned (even byte boundary)
    const padded = chunkSize + (chunkSize % 2);
    offset = payloadOffset + padded;
  }

  const bytesPerSec = sampleRate * channels * (bitDepth / 8);
  const durationSec = bytesPerSec > 0 && dataSize > 0 ? dataSize / bytesPerSec : 0;

  const issues: string[] = [];
  let status: 'PASS' | 'WARN' | 'ERROR' = 'PASS';

  if (!foundFmt) {
    issues.push('fmt 청크를 찾을 수 없습니다.');
    status = 'ERROR';
  } else {
    if (channels !== 2) {
      issues.push(`채널 수 ${channels}ch (스테레오 2ch 필수)`);
      status = 'ERROR';
    }
    if (sampleRate < 44100) {
      issues.push(`샘플레이트 ${sampleRate}Hz (최소 44,100Hz 필수)`);
      status = 'ERROR';
    }
    if (bitDepth !== 16 && bitDepth !== 24) {
      issues.push(`비트뎁스 ${bitDepth}-bit (16bit 또는 24bit 필수)`);
      status = 'ERROR';
    }
    if (formatTag === 3) {
      issues.push('32-bit IEEE Float WAV 포맷 (일부 유통사 반려, PCM 16/24bit 권장)');
      status = 'ERROR';
    }
    if (status === 'PASS' && durationSec > 0 && durationSec < 30) {
      issues.push(`재생시간 ${durationSec.toFixed(1)}초 (30초 미만 초단기 트랙 주의)`);
      status = 'WARN';
    }
  }

  return {
    filename: file.name,
    sample_rate: sampleRate,
    bit_depth: bitDepth,
    channels,
    format_tag: formatTag,
    duration_sec: durationSec,
    status,
    issues,
  };
}

/**
 * Zero-Upload FLAC STREAMINFO parser (first 64 bytes).
 */
export async function parseFlacHeader(file: File): Promise<AudioFileQAReport> {
  const buf = await file.slice(0, 128).arrayBuffer();
  const view = new DataView(buf);

  if (view.byteLength < 42 || readAscii(view, 0, 4) !== 'fLaC') {
    return {
      filename: file.name,
      sample_rate: 0,
      bit_depth: 0,
      channels: 0,
      format_tag: 0,
      duration_sec: 0,
      status: 'ERROR',
      issues: ['유효한 FLAC 파일이 아닙니다.'],
    };
  }

  // STREAMINFO block starts at byte 8 (4 bytes fLaC + 4 bytes metadata header)
  const b10 = view.getUint8(18);
  const b11 = view.getUint8(19);
  const b12 = view.getUint8(20);
  const b13 = view.getUint8(21);
  const b14 = view.getUint8(22);
  const b15 = view.getUint8(23);
  const b16 = view.getUint8(24);
  const b17 = view.getUint8(25);

  const sampleRate = (b10 << 12) | (b11 << 4) | (b12 >> 4);
  const channels = ((b12 >> 1) & 0x07) + 1;
  const bitDepth = (((b12 & 0x01) << 4) | (b13 >> 4)) + 1;
  const totalSamples =
    ((b13 & 0x0f) * 2 ** 32) +
    ((b14 << 24) >>> 0) +
    (b15 << 16) +
    (b16 << 8) +
    b17;
  const durationSec = sampleRate > 0 ? totalSamples / sampleRate : 0;

  const issues: string[] = [];
  let status: 'PASS' | 'WARN' | 'ERROR' = 'PASS';
  if (channels !== 2) {
    issues.push(`채널 수 ${channels}ch (스테레오 2ch 필수)`);
    status = 'ERROR';
  }
  if (sampleRate < 44100) {
    issues.push(`샘플레이트 ${sampleRate}Hz (최소 44,100Hz 필수)`);
    status = 'ERROR';
  }
  if (bitDepth !== 16 && bitDepth !== 24) {
    issues.push(`비트뎁스 ${bitDepth}-bit (16bit 또는 24bit 필수)`);
    status = 'ERROR';
  }
  if (status === 'PASS' && durationSec > 0 && durationSec < 30) {
    issues.push(`재생시간 ${durationSec.toFixed(1)}초 (30초 미만 주의)`);
    status = 'WARN';
  }

  return {
    filename: file.name,
    sample_rate: sampleRate,
    bit_depth: bitDepth,
    channels,
    format_tag: 1,
    duration_sec: durationSec,
    status,
    issues,
  };
}

/**
 * Zero-Upload JPEG SOF/APP14/APP1/APP2 & PNG IHDR parser.
 */
export async function parseCoverImage(file: File): Promise<CoverArtQAReport> {
  const fileSizeMb = Number((file.size / (1024 * 1024)).toFixed(2));
  const sliceLen = Math.min(file.size, 512 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const view = new DataView(buf);

  let width = 0;
  let height = 0;
  let colorMode: ColorMode = 'UNKNOWN';
  let hasTransparency = false;
  let hasExifOrientation = false;
  let hasEmbeddedIcc = false;
  let hasAiMetadata = false;

  // PNG check: 89 50 4E 47 0D 0A 1A 0A
  if (
    view.byteLength >= 29 &&
    view.getUint32(0, false) === 0x89504e47 &&
    view.getUint32(4, false) === 0x0d0a1a0a
  ) {
    width = view.getUint32(16, false);
    height = view.getUint32(20, false);
    const colorType = view.getUint8(25);
    if (colorType === 0 || colorType === 4) colorMode = 'GRAYSCALE';
    else if (colorType === 2 || colorType === 6) colorMode = 'RGB';

    // Walk PNG chunks to inspect iCCP / tRNS / iTXt / tEXt
    let off = 8;
    let hasAlphaChannel = colorType === 4 || colorType === 6;
    while (off + 12 <= view.byteLength) {
      const len = view.getUint32(off, false);
      const ctype = readAscii(view, off + 4, 4);
      if (ctype === 'iCCP') hasEmbeddedIcc = true;
      if (ctype === 'tRNS') hasAlphaChannel = true;
      if (ctype === 'iTXt' || ctype === 'tEXt') {
        const safeLen = Math.min(len, 32768, Math.max(0, view.byteLength - (off + 8)));
        const txt = readAscii(view, off + 8, safeLen).toLowerCase();
        if (txt.includes('trainedalgorithmicmedia')) {
          hasAiMetadata = true;
        }
      }
      if (ctype === 'IDAT' || ctype === 'IEND') break;
      off += 12 + len;
    }

    if (hasAlphaChannel) {
      hasTransparency = await checkCanvasAlphaTransparency(file);
    }
  } else if (view.byteLength >= 4 && view.getUint16(0, false) === 0xffd8) {
    // JPEG marker walk
    let off = 2;
    let numComponents = 3;
    let app14Transform: number | null = null;

    while (off + 4 <= view.byteLength) {
      if (view.getUint8(off) !== 0xff) {
        off++;
        continue;
      }
      const marker = view.getUint8(off + 1);
      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if (marker === 0x00 || marker === 0xff || (marker >= 0xd0 && marker <= 0xd7)) {
        off += 2;
        continue;
      }
      if (off + 4 > view.byteLength) break;
      const segLen = view.getUint16(off + 2, false);
      const segStart = off + 4;

      // SOF0 / SOF1 / SOF2 / SOF3
      if (marker >= 0xc0 && marker <= 0xc3 && segStart + 6 <= view.byteLength) {
        height = view.getUint16(segStart + 1, false);
        width = view.getUint16(segStart + 3, false);
        numComponents = view.getUint8(segStart + 5);
      } else if (marker === 0xe1 && segStart + 6 <= view.byteLength) {
        // APP1 Exif / XMP check
        const head4 = readAscii(view, segStart, 4);
        if (head4 === 'Exif') {
          hasExifOrientation = checkExifOrientationNon1(view, segStart + 6);
        } else if (head4 === 'http') {
          const safeLen = Math.min(Math.max(0, segLen - 2), 32768, view.byteLength - segStart);
          const xmp = readAscii(view, segStart, safeLen).toLowerCase();
          if (xmp.includes('trainedalgorithmicmedia')) {
            hasAiMetadata = true;
          }
        }
      } else if (marker === 0xe2 && segStart + 11 <= view.byteLength) {
        // APP2 ICC_PROFILE
        if (readAscii(view, segStart, 11) === 'ICC_PROFILE') {
          hasEmbeddedIcc = true;
        }
      } else if (marker === 0xee && segStart + 12 <= view.byteLength) {
        // APP14 Adobe marker
        if (readAscii(view, segStart, 5) === 'Adobe') {
          app14Transform = view.getUint8(segStart + 11);
        }
      }

      if (segLen < 2) break;
      off += 2 + segLen;
    }

    if (numComponents === 4) {
      colorMode = app14Transform === 2 ? 'YCCK' : 'CMYK';
    } else if (numComponents === 1) {
      colorMode = 'GRAYSCALE';
    } else if (numComponents === 3) {
      colorMode = 'RGB';
    }
  }

  const issues: string[] = [];
  let status: 'PASS' | 'WARN' | 'ERROR' = 'PASS';

  if (width === 0 || height === 0) {
    issues.push('이미지 해상도를 판독할 수 없습니다 (JPG/PNG만 지원).');
    status = 'ERROR';
  } else {
    if (width !== height) {
      issues.push(`1:1 정사각형 비율 아님 (${width}×${height})`);
      status = 'ERROR';
    }
    if (width < 3000 || height < 3000) {
      issues.push(`해상도 3,000px 미만 (${width}×${height}) — 업스케일 금지, 원본 재제작 필요`);
      status = 'ERROR';
    }
  }
  if (colorMode === 'CMYK' || colorMode === 'YCCK' || colorMode === 'GRAYSCALE') {
    issues.push(`색공간 ${colorMode} 감지 — 웹/음원 플랫폼 필수 규격 sRGB JPG로 변환 필요`);
    status = 'ERROR';
  }
  if (fileSizeMb > 10) {
    issues.push(`파일 용량 ${fileSizeMb}MB (10MB 이하 필수)`);
    status = 'ERROR';
  } else if (fileSizeMb > 8) {
    issues.push(`파일 용량 ${fileSizeMb}MB (국내 유통사 권장 8MB 이하 — JPG 압축 권장)`);
    if (status === 'PASS') status = 'WARN';
  }
  if (hasTransparency) {
    issues.push('PNG 투명 픽셀 감지 — Apple Music 반려 사유 (JPG 권장)');
    status = 'ERROR';
  }
  if (hasExifOrientation || hasEmbeddedIcc) {
    const flags = [
      hasExifOrientation ? 'EXIF 회전 태그' : '',
      hasEmbeddedIcc ? '내장 ICC 프로파일' : '',
    ].filter(Boolean);
    issues.push(`${flags.join(' 및 ')} 감지 — sRGB JPG 재인코딩으로 제거 권장`);
    if (status === 'PASS') status = 'WARN';
  }

  return {
    filename: file.name,
    width,
    height,
    color_mode: colorMode,
    file_size_mb: fileSizeMb,
    has_transparency: hasTransparency,
    has_exif_orientation: hasExifOrientation,
    has_embedded_icc: hasEmbeddedIcc,
    has_ai_metadata: hasAiMetadata,
    status,
    issues,
  };
}

function checkExifOrientationNon1(view: DataView, tiffOffset: number): boolean {
  if (tiffOffset + 8 > view.byteLength) return false;
  const endian = readAscii(view, tiffOffset, 2);
  const le = endian === 'II';
  if (!le && endian !== 'MM') return false;
  const ifd0Rel = view.getUint32(tiffOffset + 4, le);
  const ifd0 = tiffOffset + ifd0Rel;
  if (ifd0 + 2 > view.byteLength) return false;
  const count = view.getUint16(ifd0, le);
  for (let i = 0; i < count; i++) {
    const entry = ifd0 + 2 + i * 12;
    if (entry + 12 > view.byteLength) break;
    const tag = view.getUint16(entry, le);
    if (tag === 0x0112) {
      const val = view.getUint16(entry + 8, le);
      return val !== 1;
    }
  }
  return false;
}

async function checkCanvasAlphaTransparency(file: File): Promise<boolean> {
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      try {
        const w = Math.min(img.width, 256);
        const h = Math.min(img.height, 256);
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(false);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        for (let i = 3; i < data.length; i += 4) {
          if (data[i] < 250) {
            resolve(true);
            return;
          }
        }
        resolve(false);
      } catch {
        resolve(false);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(false);
    };
    img.src = url;
  });
}

function escapeXmlText(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildAiGeneratedXmpPacket(creatorTool = 'KKIRI Cover Fixer'): string {
  const safeTool = escapeXmlText(creatorTool);
  return (
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" ' +
    'xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ' +
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    '<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>' +
    `<xmp:CreatorTool>${safeTool}</xmp:CreatorTool>` +
    '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">AI-generated cover artwork preserved during format conversion</rdf:li></rdf:Alt></dc:description>' +
    '</rdf:Description>' +
    '</rdf:RDF>' +
    '</x:xmpmeta>' +
    '<?xpacket end="w"?>'
  );
}

/**
 * Header-only AI metadata check (no canvas decode) so callers can preserve
 * IPTC/XMP `trainedAlgorithmicMedia` disclosures across Canvas re-encoding.
 */
export async function inspectImageAiMetadata(file: File): Promise<{ hasAiMetadata: boolean }> {
  const sliceLen = Math.min(file.size, 512 * 1024);
  const buf = await file.slice(0, sliceLen).arrayBuffer();
  const view = new DataView(buf);

  // PNG check: walk iTXt / tEXt before IDAT/IEND
  if (
    view.byteLength >= 29 &&
    view.getUint32(0, false) === 0x89504e47 &&
    view.getUint32(4, false) === 0x0d0a1a0a
  ) {
    let off = 8;
    while (off + 12 <= view.byteLength) {
      const len = view.getUint32(off, false);
      const ctype = readAscii(view, off + 4, 4);
      if (ctype === 'iTXt' || ctype === 'tEXt') {
        const safeLen = Math.min(len, 32768, Math.max(0, view.byteLength - (off + 8)));
        const txt = readAscii(view, off + 8, safeLen).toLowerCase();
        if (txt.includes('trainedalgorithmicmedia')) {
          return { hasAiMetadata: true };
        }
      }
      if (ctype === 'IDAT' || ctype === 'IEND') break;
      off += 12 + len;
    }
    return { hasAiMetadata: false };
  }

  // JPEG check: walk APP1 XMP segments before SOS/EOI
  if (view.byteLength >= 4 && view.getUint16(0, false) === 0xffd8) {
    let off = 2;
    while (off + 4 <= view.byteLength) {
      if (view.getUint8(off) !== 0xff) {
        off++;
        continue;
      }
      const marker = view.getUint8(off + 1);
      if (marker === 0xd9 || marker === 0xda) break;
      if (marker === 0x00 || marker === 0xff || (marker >= 0xd0 && marker <= 0xd7)) {
        off += 2;
        continue;
      }
      if (off + 4 > view.byteLength) break;
      const segLen = view.getUint16(off + 2, false);
      const segStart = off + 4;
      if (marker === 0xe1 && segStart + 6 <= view.byteLength) {
        const head4 = readAscii(view, segStart, 4);
        if (head4 === 'http') {
          const safeLen = Math.min(Math.max(0, segLen - 2), 32768, view.byteLength - segStart);
          const xmp = readAscii(view, segStart, safeLen).toLowerCase();
          if (xmp.includes('trainedalgorithmicmedia')) {
            return { hasAiMetadata: true };
          }
        }
      }
      if (segLen < 2) break;
      off += 2 + segLen;
    }
  }

  return { hasAiMetadata: false };
}

/**
 * Re-encode cover image locally in browser Canvas to pure sRGB JPG (strips CMYK/EXIF/ICC/Alpha).
 */
export async function convertCoverToSrgbJpg(
  file: File
): Promise<{ file: File; report: CoverArtQAReport }> {
  const { hasAiMetadata } = await inspectImageAiMetadata(file);

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    const url = URL.createObjectURL(file);
    el.onload = () => {
      URL.revokeObjectURL(url);
      resolve(el);
    };
    el.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('이미지 디코딩에 실패했습니다.'));
    };
    el.src = url;
  });

  const canvas = document.createElement('canvas');
  canvas.width = img.naturalWidth || img.width;
  canvas.height = img.naturalHeight || img.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D 컨텍스트를 생성할 수 없습니다.');

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);

  const rawBlob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('JPG 인코딩 실패'))),
      'image/jpeg',
      0.95
    );
  });

  const blob = hasAiMetadata
    ? await injectJpegXmpPacket(rawBlob, buildAiGeneratedXmpPacket('KKIRI Cover Fixer'))
    : rawBlob;

  const baseName = file.name.replace(/\.[^.]+$/, '');
  const converted = new File([blob], `${baseName}_srgb.jpg`, { type: 'image/jpeg' });
  const report = await parseCoverImage(converted);
  return { file: converted, report };
}
