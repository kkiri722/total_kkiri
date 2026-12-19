import JSZip from 'jszip';
import { describe, expect, it } from 'vitest';
import type { CanonicalRelease, SheetCellPreview, TrackMetadata } from '../types/release';
import { extractTrackInfoFromFilename } from './folderScanner';
import { exportReleaseAsZip } from './folderExporter';
import { parseCoverImage } from './localMediaParser';
import {
  applyFieldFixToRelease,
  applyQuickMetaAndAudioToRelease,
  selectExportTargets,
} from './releaseHelpers';

function ef<T>(val: T) {
  return { value: val, mode: 'EXPLICIT' as const, confidence: 1 };
}

function emptyStr() {
  return { value: null, mode: 'MISSING' as const, confidence: 0 };
}

function emptyArr() {
  return { value: [] as string[], mode: 'MISSING' as const, confidence: 0 };
}

function makeTrack(trackNo: number, titleKr: string, isInst = false): TrackMetadata {
  return {
    disc_no: 1,
    track_no: trackNo,
    is_title_track: trackNo === 1,
    title_kr: ef(titleKr),
    title_en: emptyStr(),
    version: emptyStr(),
    primary_artists: ef(['테스트아티스트']),
    is_permanent_group: false,
    featured_artists: emptyArr(),
    with_artists: emptyArr(),
    remixer: emptyArr(),
    lyricist: emptyArr(),
    composer: emptyArr(),
    arranger: emptyArr(),
    producer: emptyArr(),
    mixer: emptyArr(),
    masterer: emptyArr(),
    rights_shares: {},
    isrc: emptyStr(),
    uci: emptyStr(),
    track_code: emptyStr(),
    explicit: 'NOT_EXPLICIT',
    is_instrumental: isInst,
    is_cover: false,
    language_audio: ef('한국어'),
    lyrics: isInst ? emptyStr() : ef(`${titleKr} 가사 첫 줄`),
    audio_filename: emptyStr(),
    duration: emptyStr(),
    remarks: emptyStr(),
  };
}

function makeRelease(tracks: TrackMetadata[]): CanonicalRelease {
  return {
    album: {
      title_kr: ef('테스트 앨범'),
      title_en: ef('Test Album'),
      primary_artists: ef(['테스트아티스트']),
      primary_artists_en: ef(['Test Artist']),
      is_permanent_group: false,
      melon_artist_url: emptyStr(),
      album_type: ef('싱글'),
      release_date: ef('2027-04-01'),
      release_time: ef('12:00'),
      service_date: emptyStr(),
      release_country: ef('KR'),
      label_name: ef('끼리뮤직'),
      p_line: emptyStr(),
      c_line: emptyStr(),
      genre_primary: ef('힙합/랩'),
      genre_sub: emptyStr(),
      upc: emptyStr(),
      uci: emptyStr(),
      album_code: emptyStr(),
      release_category: emptyStr(),
      description: ef('앨범 소개입니다.'),
      instagram_url: emptyStr(),
      youtube_url: emptyStr(),
      cover_designer: emptyStr(),
    },
    tracks,
    risk_gates: {
      uses_leased_beat_or_nonexclusive_sample: false,
      youtube_content_id: false,
      meta_rights_manager: false,
      ai_usage_audio: 'NONE',
      ai_usage_composition: 'NONE',
      ai_usage_artwork: 'NONE',
      has_prev_melon_release: false,
      melon_artist_url: null,
      komca_alias_registered: false,
      komca_planned: false,
      target_tidal: false,
    },
    unmapped_spans: [],
    raw_memo: '트랙 리스트',
  };
}

function makeMinimalPngBytes(opts: {
  width: number;
  height: number;
  iTxtPayload?: string;
  targetSizeBytes?: number;
}): Uint8Array {
  const chunks: Uint8Array[] = [];
  const pushChunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    chunks.push(out);
  };

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, opts.width, false);
  ihdrView.setUint32(4, opts.height, false);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB (no alpha)
  pushChunk('IHDR', ihdr);

  if (opts.iTxtPayload) {
    const encoder = new TextEncoder();
    pushChunk('iTXt', encoder.encode(opts.iTxtPayload));
  }

  pushChunk('IEND', new Uint8Array(0));

  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const baseLen = sig.length + chunks.reduce((acc, c) => acc + c.length, 0);
  const totalLen = Math.max(baseLen, opts.targetSizeBytes || baseLen);
  const full = new Uint8Array(totalLen);
  full.set(sig, 0);
  let pos = sig.length;
  for (const c of chunks) {
    full.set(c, pos);
    pos += c.length;
  }
  return full;
}

describe('Phase 2 Release Pipeline Seam Contracts', () => {
  it('extractTrackInfoFromFilename strips _KKIRI_* suffixes and preserves boundary words', () => {
    const r1 = extractTrackInfoFromFilename('Instant.wav', 1);
    expect(r1.title).toBe('Instant');
    expect(r1.hasExplicitTrackNo).toBe(false);

    const r2 = extractTrackInfoFromFilename('Masterpiece.wav', 2);
    expect(r2.title).toBe('Masterpiece');
    expect(r2.hasExplicitTrackNo).toBe(false);

    const r3 = extractTrackInfoFromFilename(
      '02. Night Drive (final) (24bit)_KKIRI_MASTER_warm.wav',
      1
    );
    expect(r3.trackNo).toBe(2);
    expect(r3.hasExplicitTrackNo).toBe(true);
    expect(r3.title).toBe('Night Drive');

    const r4 = extractTrackInfoFromFilename('demo_song_KKIRI_POLISH_bright.wav', 1);
    expect(r4.title).toBe('demo song');
    expect(r4.hasExplicitTrackNo).toBe(false);

    const r5 = extractTrackInfoFromFilename('beat_KKIRI_2TRACK_MIX.wav', 1);
    expect(r5.title).toBe('beat');
    expect(r5.hasExplicitTrackNo).toBe(false);
  });

  it('applyQuickMetaAndAudioToRelease matches unnumbered _KKIRI_MASTER files by title similarity', () => {
    const rel = makeRelease([makeTrack(1, 'Zebra'), makeTrack(2, 'Apple')]);
    const hApple = extractTrackInfoFromFilename('Apple_KKIRI_MASTER_clear.wav', 1);
    const hZebra = extractTrackInfoFromFilename('Zebra_KKIRI_MASTER_warm.wav', 2);

    const updated = applyQuickMetaAndAudioToRelease(
      rel,
      {
        artist: '테스트아티스트',
        release_date: '2027-04-01',
        release_time: '12:00',
        genre: '힙합/랩',
        label: '끼리뮤직',
      },
      [
        {
          trackNo: hApple.trackNo,
          title: hApple.title,
          durationStr: '03:10',
          filename: 'Apple_KKIRI_MASTER_clear.wav',
          hasExplicitTrackNo: hApple.hasExplicitTrackNo,
          isInstrumental: hApple.isInstrumental,
        },
        {
          trackNo: hZebra.trackNo,
          title: hZebra.title,
          durationStr: '02:55',
          filename: 'Zebra_KKIRI_MASTER_warm.wav',
          hasExplicitTrackNo: hZebra.hasExplicitTrackNo,
          isInstrumental: hZebra.isInstrumental,
        },
      ]
    );

    expect(updated.tracks[0].audio_filename.value).toBe('Zebra_KKIRI_MASTER_warm.wav');
    expect(updated.tracks[1].audio_filename.value).toBe('Apple_KKIRI_MASTER_clear.wav');
  });

  it('applyFieldFixToRelease uses cell.track_index instead of hardcoded row - 24 math', () => {
    const rel = makeRelease([makeTrack(1, 'Track One'), makeTrack(2, 'Track Two')]);
    const cell: SheetCellPreview = {
      ref: 'B3',
      row: 3,
      col: 2,
      value: 'Track Two',
      row_span: 1,
      col_span: 1,
      is_header: false,
      mapped_key: 'tracks[].title_kr',
      track_index: 1,
      severity: 'PASS',
    };

    const next = applyFieldFixToRelease(rel, 'tracks[].title_kr', cell, 'Updated Track Two');
    expect(next.tracks[0].title_kr.value).toBe('Track One');
    expect(next.tracks[1].title_kr.value).toBe('Updated Track Two');
  });

  it('parseCoverImage detects PNG iTXt trainedAlgorithmicMedia and flags >8MB as WARN', async () => {
    const aiPngBytes = makeMinimalPngBytes({
      width: 3000,
      height: 3000,
      iTxtPayload: 'XML:com.adobe.xmp\0\0\0\0\0<xmp>trainedAlgorithmicMedia</xmp>',
    });
    const aiFile = new File([aiPngBytes.buffer as ArrayBuffer], 'cover_ai.png', {
      type: 'image/png',
    });
    const aiReport = await parseCoverImage(aiFile);
    expect(aiReport.width).toBe(3000);
    expect(aiReport.height).toBe(3000);
    expect(aiReport.has_ai_metadata).toBe(true);
    expect(aiReport.status).toBe('PASS');

    const bigPngBytes = makeMinimalPngBytes({
      width: 3000,
      height: 3000,
      targetSizeBytes: Math.round(8.5 * 1024 * 1024),
    });
    const bigFile = new File([bigPngBytes.buffer as ArrayBuffer], 'cover_big.png', {
      type: 'image/png',
    });
    const bigReport = await parseCoverImage(bigFile);
    expect(bigReport.status).toBe('WARN');
    expect(bigReport.issues.some((x) => x.includes('8MB'))).toBe(true);
  });

  it('exportReleaseAsZip builds a full delivery package with folder structure', async () => {
    const rel = makeRelease([makeTrack(1, 'Sunrise')]);
    rel.tracks[0].audio_filename.value = '01_Sunrise.wav';

    const docBlob = new Blob(['dummy xlsx content'], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const audioFile = new File([new Uint8Array([1, 2, 3, 4])], '01_Sunrise.wav', {
      type: 'audio/wav',
    });
    const coverFile = new File([new Uint8Array([5, 6, 7, 8])], 'cover.jpg', {
      type: 'image/jpeg',
    });

    const result = await exportReleaseAsZip({
      release: rel,
      compiledDocs: [{ filename: '유통양식.xlsx', blob: docBlob }],
      audioFilesMap: { '01_Sunrise.wav': audioFile },
      coverFile,
      profileImageFiles: [],
      lyricsFiles: {},
      artistBioText: '아티스트 소개',
      mediaReport: { audio_files: [], cover_art: null },
      errorCount: 0,
      warnCount: 0,
    });

    expect(result.docCount).toBe(1);
    expect(result.audioCount).toBe(1);
    expect(result.hasCover).toBe(true);
    expect(result.lyricsCount).toBe(1);
    expect(result.zipFilename.endsWith('.zip')).toBe(true);

    const zip = await JSZip.loadAsync(await result.blob.arrayBuffer());
    const entryNames = Object.keys(zip.files);
    expect(entryNames.some((n) => n.includes('/01_유통양식/유통양식.xlsx'))).toBe(true);
    expect(entryNames.some((n) => n.includes('/02_음원마스터/01_Sunrise.wav'))).toBe(true);
    expect(entryNames.some((n) => n.includes('/03_앨범커버/') && n.endsWith('.jpg'))).toBe(true);
    expect(entryNames.some((n) => n.includes('/05_가사_자료/') && n.endsWith('.txt'))).toBe(true);
    expect(entryNames.some((n) => n.endsWith('/먼저 읽어보세요.txt'))).toBe(true);
  });

  it('selectExportTargets never leaks deleted or stale uploadedTemplate (e.g., Sony)', () => {
    const genieTmpl = {
      filename: 'Genie_양식.xlsx',
      relativePath: 'Genie_양식.xlsx',
      base64: 'AAA',
      format: 'xlsx' as const,
      role: 'TARGET_TEMPLATE' as const,
      reason: 'test',
    };
    const staleSony = { base64: 'BBB', filename: 'Sony_앨범양식.xlsx' };

    // 1) 새 폴더 양식(Genie)만 있는 경우 이전 Sony uploadedTemplate은 절대 포함하지 않는다
    const plan1 = selectExportTargets([genieTmpl], staleSony);
    expect(plan1.mode).toBe('templates');
    expect(plan1.templates.map((t) => t.filename)).toEqual(['Genie_양식.xlsx']);
    expect(plan1.activeFilename).toBeNull();

    // 2) detectedTemplates가 비면 staleSony 대신 standard 단일 시트로 전환한다
    const plan2 = selectExportTargets([], staleSony);
    expect(plan2.mode).toBe('standard');
    expect(plan2.templates).toEqual([]);
    expect(plan2.activeFilename).toBeNull();

    // 3) 현재 활성 양식이 detectedTemplates 안에 있으면 중복 없이 activeFilename만 지정한다
    const plan3 = selectExportTargets([genieTmpl], {
      base64: 'AAA',
      filename: 'Genie_양식.xlsx',
    });
    expect(plan3.mode).toBe('templates');
    expect(plan3.templates).toHaveLength(1);
    expect(plan3.activeFilename).toBe('Genie_양식.xlsx');
  });
});
