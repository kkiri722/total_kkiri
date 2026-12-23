import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CanonicalRelease, RiskGates } from '../types/release';
import { buildExportDocsForRelease, type ExportSnapshotInput } from './useReleaseExport';

const exportFileMock = vi.fn();
const parseMemoMock = vi.fn();

vi.mock('../api/client', () => ({
  exportFile: (...args: unknown[]) => exportFileMock(...args),
  parseMemo: (...args: unknown[]) => parseMemoMock(...args),
}));

const RISK_GATES: RiskGates = {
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
};

function makeRelease(): CanonicalRelease {
  return {
    album: {
      title_kr: { value: '내 앨범', mode: 'EXPLICIT', confidence: 1 },
      title_en: { value: 'My Album', mode: 'EXPLICIT', confidence: 1 },
      primary_artists: { value: ['끼리아티스트'], mode: 'EXPLICIT', confidence: 1 },
      primary_artists_en: { value: ['KKIRI'], mode: 'EXPLICIT', confidence: 1 },
      is_permanent_group: false,
      melon_artist_url: { value: null, mode: 'MISSING', confidence: 0 },
      album_type: { value: '싱글', mode: 'EXPLICIT', confidence: 1 },
      release_date: { value: '2027-06-01', mode: 'EXPLICIT', confidence: 1 },
      release_time: { value: '12:00', mode: 'EXPLICIT', confidence: 1 },
      service_date: { value: null, mode: 'MISSING', confidence: 0 },
      release_country: { value: 'KR', mode: 'EXPLICIT', confidence: 1 },
      label_name: { value: '끼리뮤직', mode: 'EXPLICIT', confidence: 1 },
      p_line: { value: null, mode: 'MISSING', confidence: 0 },
      c_line: { value: null, mode: 'MISSING', confidence: 0 },
      genre_primary: { value: '힙합/랩', mode: 'EXPLICIT', confidence: 1 },
      genre_sub: { value: null, mode: 'MISSING', confidence: 0 },
      upc: { value: null, mode: 'MISSING', confidence: 0 },
      uci: { value: null, mode: 'MISSING', confidence: 0 },
      album_code: { value: null, mode: 'MISSING', confidence: 0 },
      release_category: { value: null, mode: 'MISSING', confidence: 0 },
      description: { value: '소개글', mode: 'EXPLICIT', confidence: 1 },
      instagram_url: { value: null, mode: 'MISSING', confidence: 0 },
      youtube_url: { value: null, mode: 'MISSING', confidence: 0 },
      cover_designer: { value: null, mode: 'MISSING', confidence: 0 },
    },
    tracks: [
      {
        disc_no: 1,
        track_no: 1,
        is_title_track: true,
        title_kr: { value: '타이틀곡', mode: 'EXPLICIT', confidence: 1 },
        title_en: { value: null, mode: 'MISSING', confidence: 0 },
        version: { value: null, mode: 'MISSING', confidence: 0 },
        primary_artists: { value: ['끼리아티스트'], mode: 'EXPLICIT', confidence: 1 },
        is_permanent_group: false,
        featured_artists: { value: [], mode: 'MISSING', confidence: 0 },
        with_artists: { value: [], mode: 'MISSING', confidence: 0 },
        remixer: { value: [], mode: 'MISSING', confidence: 0 },
        lyricist: { value: [], mode: 'MISSING', confidence: 0 },
        composer: { value: [], mode: 'MISSING', confidence: 0 },
        arranger: { value: [], mode: 'MISSING', confidence: 0 },
        producer: { value: [], mode: 'MISSING', confidence: 0 },
        mixer: { value: [], mode: 'MISSING', confidence: 0 },
        masterer: { value: [], mode: 'MISSING', confidence: 0 },
        rights_shares: {},
        isrc: { value: null, mode: 'MISSING', confidence: 0 },
        uci: { value: null, mode: 'MISSING', confidence: 0 },
        track_code: { value: null, mode: 'MISSING', confidence: 0 },
        explicit: 'NOT_EXPLICIT',
        is_instrumental: false,
        is_cover: false,
        language_audio: { value: '한국어', mode: 'EXPLICIT', confidence: 1 },
        lyrics: { value: '가사', mode: 'EXPLICIT', confidence: 1 },
        audio_filename: { value: null, mode: 'MISSING', confidence: 0 },
        duration: { value: null, mode: 'MISSING', confidence: 0 },
        remarks: { value: null, mode: 'MISSING', confidence: 0 },
      },
    ],
    risk_gates: RISK_GATES,
    unmapped_spans: [],
    raw_memo: '메모',
  };
}

function makeSnapshot(overrides: Partial<ExportSnapshotInput> = {}): ExportSnapshotInput {
  return {
    release: makeRelease(),
    rawMemo: '앨범명: 내 앨범',
    lyricsFiles: {},
    targetMarket: 'BOTH',
    riskGates: RISK_GATES,
    quickMeta: {
      artist: '끼리아티스트',
      release_date: '2027-06-01',
      release_time: '12:00',
      genre: '힙합/랩',
      label: '끼리뮤직',
    },
    audioTrackHints: [],
    artistBioText: '',
    inferredArtistEn: '',
    mediaReport: { audio_files: [], cover_art: null },
    detectedTemplates: [],
    uploadedTemplate: null,
    selectedPresetId: 'standard',
    columnOverrides: { B2: 'album.title_kr' },
    cellOverrides: { C3: '수정값' },
    cellOverridesByTemplate: {},
    ...overrides,
  };
}

describe('useReleaseExport buildExportDocsForRelease', () => {
  beforeEach(() => {
    exportFileMock.mockReset();
    parseMemoMock.mockReset();
  });

  it('calls exportFile(xlsx) with standard preset and latest overrides when no custom template', async () => {
    const fakeBlob = new Blob(['xlsx'], { type: 'application/octet-stream' });
    exportFileMock.mockResolvedValueOnce(fakeBlob);

    const updatedRiskGates: RiskGates = { ...RISK_GATES, ai_usage_artwork: 'FULL' };
    const result = await buildExportDocsForRelease(makeSnapshot({ riskGates: updatedRiskGates }));

    expect(exportFileMock).toHaveBeenCalledTimes(1);
    const [kind, payload] = exportFileMock.mock.calls[0];
    expect(kind).toBe('xlsx');
    expect(payload.preset_id).toBe('standard');
    expect(payload.template_base64).toBeNull();
    expect(payload.column_overrides).toEqual({ B2: 'album.title_kr' });
    expect(payload.cell_overrides).toEqual({ C3: '수정값' });
    expect(payload.release.risk_gates.ai_usage_artwork).toBe('FULL');
    expect(result.compiledDocs).toHaveLength(1);
    expect(result.compiledDocs[0].blob).toBe(fakeBlob);
  });

  it('exports multiple templates (xlsx + docx) with per-template cell overrides', async () => {
    exportFileMock
      .mockResolvedValueOnce(new Blob(['xlsx-data']))
      .mockResolvedValueOnce(new Blob(['docx-data']));

    const result = await buildExportDocsForRelease(
      makeSnapshot({
        uploadedTemplate: { base64: 'AAA', filename: 'sheet_a.xlsx' },
        detectedTemplates: [
          {
            filename: 'sheet_a.xlsx',
            relativePath: 'sheet_a.xlsx',
            base64: 'AAA',
            format: 'xlsx',
            role: 'TARGET_TEMPLATE',
            reason: 'test',
          },
          {
            filename: 'info_b.docx',
            relativePath: 'info_b.docx',
            base64: 'BBB',
            format: 'docx',
            role: 'TARGET_TEMPLATE',
            reason: 'test',
          },
        ],
        columnOverrides: { D1: 'tracks[].title_kr' },
        cellOverrides: { D2: '활성 수정값' },
        cellOverridesByTemplate: {
          'info_b.docx': { B4: '비활성 워드 수정값' },
        },
      })
    );

    expect(exportFileMock).toHaveBeenCalledTimes(2);
    const callA = exportFileMock.mock.calls[0];
    expect(callA[0]).toBe('xlsx');
    expect(callA[1].template_base64).toBe('AAA');
    expect(callA[1].column_overrides).toEqual({ D1: 'tracks[].title_kr' });
    expect(callA[1].cell_overrides).toEqual({ D2: '활성 수정값' });

    const callB = exportFileMock.mock.calls[1];
    expect(callB[0]).toBe('docx');
    expect(callB[1].template_base64).toBe('BBB');
    expect(callB[1].column_overrides).toEqual({});
    expect(callB[1].cell_overrides).toEqual({ B4: '비활성 워드 수정값' });
    expect(result.compiledDocs).toHaveLength(2);
  });

  it('falls back to parseMemo(use_llm: false) when exporting before initial parse', async () => {
    const parsedRelease = makeRelease();
    parseMemoMock.mockResolvedValueOnce({ release: parsedRelease });
    exportFileMock.mockResolvedValueOnce(new Blob(['xlsx']));

    const result = await buildExportDocsForRelease(
      makeSnapshot({ release: null, columnOverrides: {}, cellOverrides: {} })
    );

    expect(parseMemoMock).toHaveBeenCalledTimes(1);
    expect(parseMemoMock.mock.calls[0][0].use_llm).toBe(false);
    expect(exportFileMock).toHaveBeenCalledTimes(1);
    expect(result.compiledDocs).toHaveLength(1);
  });

  it('propagates exportFile errors cleanly without swallowing them', async () => {
    exportFileMock.mockRejectedValueOnce(new Error('HTTP 429: too many requests'));

    await expect(buildExportDocsForRelease(makeSnapshot())).rejects.toThrow('HTTP 429');
  });
});
