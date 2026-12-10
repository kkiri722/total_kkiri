import type { QuickMissingMeta } from '../components/QuickMissingMetaCard';
import type {
  AudioFileQAReport,
  CanonicalRelease,
  LocalMediaQAReport,
  RiskGates,
  SheetCellPreview,
  TrackMetadata,
} from '../types/release';
import type { ClassifiedFileItem, DetectedTemplateItem } from './fileClassifier';
import type { IgnoredFileItem, InferredAudioTrack } from './folderScanner';

export const QUICK_META_STORAGE_KEY = 'kkiri_quick_meta_v1';
export const KNOWN_ALIASES_STORAGE_KEY = 'kkiri_known_aliases_v1';

export function loadKnownAliases(): Set<string> {
  try {
    const raw = localStorage.getItem(KNOWN_ALIASES_STORAGE_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.map((x) => String(x))) : new Set();
  } catch {
    return new Set();
  }
}

export const INITIAL_RISK_GATES: RiskGates = {
  uses_leased_beat_or_nonexclusive_sample: false,
  youtube_content_id: false,
  meta_rights_manager: false,
  ai_usage_audio: 'NONE',
  ai_usage_composition: 'NONE',
  ai_usage_artwork: 'NONE',
  has_prev_melon_release: false,
  melon_artist_url: '',
  komca_alias_registered: false,
  komca_planned: false,
  target_tidal: false,
};

export interface UndoSnapshot {
  release: CanonicalRelease | null;
  baseRelease: CanonicalRelease | null;
  quickMeta: QuickMissingMeta;
  riskGates: RiskGates;
  cellOverrides: Record<string, string>;
  dismissedKeys: string[];
}

export function loadInitialQuickMeta(): QuickMissingMeta {
  return {
    artist: '',
    release_date: '',
    release_time: '12:00',
    genre: '',
    label: '',
  };
}

/**
 * 자동 감지된 양식(classifiedFiles 기반)과 사용자가 직접 추가한 양식(최근 양식 칩 포함)을 합친다.
 * 직접 추가한 양식은 classifiedFiles에 없으므로, 다시 계산할 때 여기서 보존해야 사라지지 않는다.
 */
export function mergeTemplates(
  prev: DetectedTemplateItem[],
  derived: DetectedTemplateItem[],
  classified: ClassifiedFileItem[]
): DetectedTemplateItem[] {
  const classifiedNames = new Set(classified.map((f) => f.filename));
  const derivedNames = new Set(derived.map((d) => d.filename));
  const manual = prev.filter(
    (t) => !classifiedNames.has(t.filename) && !derivedNames.has(t.filename)
  );
  return [...derived, ...manual];
}

export function applyQuickMetaAndAudioToRelease(
  base: CanonicalRelease,
  meta: QuickMissingMeta,
  audioHints: InferredAudioTrack[],
  artistBio?: string,
  artistEn?: string
): CanonicalRelease {
  const next: CanonicalRelease = structuredClone(base);

  if (
    artistEn &&
    artistEn.trim() &&
    (!next.album.primary_artists_en.value ||
      next.album.primary_artists_en.value.length === 0)
  ) {
    next.album.primary_artists_en = {
      ...next.album.primary_artists_en,
      value: [artistEn.trim()],
      mode: 'INFERRED',
      confidence: 0.85,
    };
  }

  if (meta.artist.trim()) {
    const artists = meta.artist
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    next.album.primary_artists = {
      ...next.album.primary_artists,
      value: artists,
      mode: 'EXPLICIT',
      confidence: 1,
    };
    for (const tr of next.tracks) {
      if (
        !tr.primary_artists.value ||
        tr.primary_artists.value.length === 0 ||
        tr.primary_artists.mode === 'INFERRED'
      ) {
        tr.primary_artists = {
          ...tr.primary_artists,
          value: artists,
          mode: 'EXPLICIT',
          confidence: 1,
        };
      }
    }
  }

  if (meta.release_date.trim()) {
    next.album.release_date = {
      ...next.album.release_date,
      value: meta.release_date.trim(),
      mode: 'EXPLICIT',
      confidence: 1,
    };
    next.album.release_time = {
      ...next.album.release_time,
      value: meta.release_time,
      mode: 'EXPLICIT',
      confidence: 1,
    };
  }

  if (meta.genre.trim()) {
    next.album.genre_primary = {
      ...next.album.genre_primary,
      value: meta.genre.trim(),
      mode: 'EXPLICIT',
      confidence: 1,
    };
  }

  if (meta.label.trim()) {
    next.album.label_name = {
      ...next.album.label_name,
      value: meta.label.trim(),
      mode: 'EXPLICIT',
      confidence: 1,
    };
  }

  if (next.tracks.length === 0 && audioHints.length > 0) {
    const emptyStr = () => ({ value: null, mode: 'MISSING' as const, confidence: 0 });
    const emptyArr = () => ({
      value: [] as string[],
      mode: 'MISSING' as const,
      confidence: 0,
    });
    const albumArtists = (next.album.primary_artists.value || []).filter((x) =>
      x.trim()
    );
    next.tracks = audioHints.map((hint, idx): TrackMetadata => {
      const isInst = /\b(inst|instrumental)\b|인스트|반주/i.test(hint.filename);
      return {
        disc_no: 1,
        track_no: hint.trackNo || idx + 1,
        is_title_track: idx === 0,
        title_kr: { value: hint.title, mode: 'INFERRED', confidence: 0.7 },
        title_en: emptyStr(),
        version: emptyStr(),
        primary_artists:
          albumArtists.length > 0
            ? { value: albumArtists, mode: 'INFERRED', confidence: 0.7 }
            : emptyArr(),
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
        language_audio: emptyStr(),
        lyrics: isInst
          ? { value: '가사 없음', mode: 'INFERRED', confidence: 0.9 }
          : emptyStr(),
        audio_filename: { value: hint.filename, mode: 'EXPLICIT', confidence: 1 },
        duration: { value: hint.durationStr, mode: 'EXPLICIT', confidence: 1 },
        remarks: emptyStr(),
      };
    });
  } else {
    for (let i = 0; i < next.tracks.length; i++) {
      const tr = next.tracks[i];
      const hint =
        audioHints.find((h) => h.trackNo === tr.track_no) || audioHints[i];
      if (hint) {
        tr.audio_filename = {
          value: hint.filename,
          mode: 'EXPLICIT',
          confidence: 1,
        };
        tr.duration = {
          value: hint.durationStr,
          mode: 'EXPLICIT',
          confidence: 1,
        };
      }
    }
  }

  if (artistBio && artistBio.trim()) {
    next.album.artist_bio = {
      ...next.album.artist_bio,
      value: artistBio.trim(),
      mode: 'EXPLICIT',
      confidence: 1,
    };
  }

  return next;
}

export function readCurrentValueFromRelease(
  rel: CanonicalRelease | null,
  fieldKey: string,
  cell?: SheetCellPreview
): string {
  if (cell && cell.value) return cell.value;
  if (!rel) return '';
  if (fieldKey === 'album.primary_artists')
    return (rel.album.primary_artists.value || []).join(', ');
  if (fieldKey === 'album.title_kr') return rel.album.title_kr.value || '';
  if (fieldKey === 'album.title_en') return rel.album.title_en.value || '';
  if (fieldKey === 'album.release_date') return rel.album.release_date.value || '';
  if (fieldKey === 'album.upc') return rel.album.upc.value || '';
  if (fieldKey === 'album.album_code') return rel.album.album_code.value || '';
  const m = fieldKey.match(/^tracks\[(\d+)\]\.(.+)$/);
  if (m) {
    const tr = rel.tracks[Number(m[1])];
    const attr = m[2];
    if (!tr) return '';
    if (attr === 'title_kr') return tr.title_kr.value || '';
    if (attr === 'title_en') return tr.title_en.value || '';
    if (attr === 'lyrics') return tr.lyrics.value || '';
    if (attr === 'lyricist') return (tr.lyricist.value || []).join(', ');
    if (attr === 'composer') return (tr.composer.value || []).join(', ');
    if (attr === 'arranger') return (tr.arranger.value || []).join(', ');
    if (attr === 'isrc') return tr.isrc.value || '';
    if (attr === 'explicit') return tr.explicit;
  }
  return '';
}

export function applyFieldFixToRelease(
  prev: CanonicalRelease,
  fieldKey: string,
  cell: SheetCellPreview | undefined,
  newValue: string
): CanonicalRelease {
  const next: CanonicalRelease = structuredClone(prev);
  const mkey = fieldKey || cell?.mapped_key || '';

  const listVal = newValue
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  if (mkey === 'risk_gates.youtube_content_id') {
    next.risk_gates.youtube_content_id = false;
    next.risk_gates.meta_rights_manager = false;
    return next;
  }
  if (mkey === 'risk_gates.ai_usage_audio') {
    next.risk_gates.ai_usage_audio = next.risk_gates.ai_usage_audio || 'NONE';
    next.risk_gates.ai_usage_composition =
      next.risk_gates.ai_usage_composition || 'NONE';
    next.risk_gates.ai_usage_artwork =
      next.risk_gates.ai_usage_artwork || 'NONE';
    return next;
  }

  if (mkey === 'album.title_kr') next.album.title_kr.value = newValue;
  else if (mkey === 'album.title_en') {
    next.album.title_en.value = newValue;
    if (
      next.album.title_kr.value &&
      /^[A-Za-z0-9\s.'\-()]+$/.test(next.album.title_kr.value)
    ) {
      next.album.title_kr.value = newValue;
    }
  } else if (mkey === 'album.primary_artists') {
    next.album.primary_artists.value = listVal;
    for (const tr of next.tracks) {
      if (tr.primary_artists.mode === 'INFERRED') {
        tr.primary_artists.value = listVal;
      }
    }
  } else if (mkey === 'album.type') next.album.album_type.value = newValue;
  else if (mkey === 'album.release_date')
    next.album.release_date.value = newValue;
  else if (mkey === 'album.label_name') next.album.label_name.value = newValue;
  else if (mkey === 'album.genre_primary')
    next.album.genre_primary.value = newValue;
  else if (mkey === 'album.upc') next.album.upc.value = newValue;
  else if (mkey === 'album.album_code') next.album.album_code.value = newValue;
  else if (mkey === 'album.description') next.album.description.value = newValue;
  else if (mkey === 'album.melon_artist_url') {
    next.album.melon_artist_url.value = newValue;
    next.risk_gates.melon_artist_url = newValue;
  } else if (mkey.startsWith('tracks[')) {
    const idxMatch = mkey.match(/tracks\[(\d+)\]\.(.+)/);
    if (idxMatch) {
      const tr = next.tracks[Number(idxMatch[1])];
      const attr = idxMatch[2];
      if (tr) {
        if (attr === 'title_kr') {
          tr.title_kr.value = newValue;
        } else if (attr === 'title_en') {
          tr.title_en.value = newValue;
          if (
            tr.title_kr.value &&
            /^[A-Za-z0-9\s.'\-()]+$/.test(tr.title_kr.value)
          ) {
            tr.title_kr.value = newValue;
          }
        } else if (attr === 'version') {
          tr.version.value = newValue;
        } else if (attr === 'primary_artists') {
          tr.primary_artists.value = listVal;
        } else if (attr === 'featured_artists') {
          tr.featured_artists.value = listVal;
        } else if (attr === 'lyricist') {
          tr.lyricist.value = listVal;
        } else if (attr === 'composer') {
          tr.composer.value = listVal;
        } else if (attr === 'arranger') {
          tr.arranger.value = listVal;
        } else if (attr === 'producer') {
          tr.producer.value = listVal;
        } else if (attr === 'lyrics') {
          tr.lyrics.value = newValue;
        } else if (attr === 'isrc') {
          tr.isrc.value = newValue;
        } else if (attr === 'track_code') {
          tr.track_code.value = newValue;
        } else if (attr === 'remarks') {
          tr.remarks.value = newValue;
        } else if (attr === 'explicit') {
          tr.explicit =
            newValue === 'EXPLICIT' || newValue === 'CLEAN'
              ? newValue
              : 'NOT_EXPLICIT';
        }
      }
    }
  } else if (mkey.startsWith('tracks[].')) {
    const attr = mkey.split('.')[1];
    const fk = cell?.issue?.field_key || fieldKey || '';
    const idxMatch = fk.match(/tracks\[(\d+)\]/);
    const trackIdx = idxMatch ? Number(idxMatch[1]) : null;
    const targets =
      trackIdx !== null && next.tracks[trackIdx]
        ? [next.tracks[trackIdx]]
        : next.tracks.filter(
            (_, i) =>
              cell &&
              cell.row >= 2 &&
              i === cell.row - (next.tracks.length > 1 ? 24 : 2)
          );
    for (const tr of targets) {
      if (attr === 'title_kr') tr.title_kr.value = newValue;
      else if (attr === 'title_en') tr.title_en.value = newValue;
      else if (attr === 'primary_artists') tr.primary_artists.value = listVal;
      else if (attr === 'featured_artists') tr.featured_artists.value = listVal;
      else if (attr === 'lyricist') tr.lyricist.value = listVal;
      else if (attr === 'composer') tr.composer.value = listVal;
      else if (attr === 'arranger') tr.arranger.value = listVal;
      else if (attr === 'producer') tr.producer.value = listVal;
      else if (attr === 'lyrics') tr.lyrics.value = newValue;
      else if (attr === 'isrc') tr.isrc.value = newValue;
      else if (attr === 'remarks') tr.remarks.value = newValue;
    }
  }
  return next;
}

export function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('파일을 읽을 수 없습니다.'));
    reader.readAsDataURL(file);
  });
}

export function buildKkiriSampleData(): {
  audioReports: AudioFileQAReport[];
  audioTrackHints: InferredAudioTrack[];
  mediaReport: LocalMediaQAReport;
  quickMeta: QuickMissingMeta;
  ignoredFiles: IgnoredFileItem[];
  folderName: string;
  sourceLabel: string;
  memoFiles: string[];
} {
  const sampleTracks: Array<{ filename: string; durationSec: number; durationStr: string }> = [
    { filename: '01_midnight signal.wav', durationSec: 204, durationStr: '03:24' },
    { filename: '02_새벽 주파수 (feat. 플러그).wav', durationSec: 188, durationStr: '03:08' },
    { filename: '03_네온 산책.wav', durationSec: 216, durationStr: '03:36' },
    { filename: '04_Midnight Signal (Inst.).wav', durationSec: 204, durationStr: '03:24' },
  ];

  const audioReports: AudioFileQAReport[] = sampleTracks.map((tr) => ({
    filename: tr.filename,
    sample_rate: 44100,
    bit_depth: 24,
    channels: 2,
    format_tag: 1,
    duration_sec: tr.durationSec,
    status: 'PASS',
    issues: [],
  }));

  const audioTrackHints: InferredAudioTrack[] = sampleTracks.map((tr, idx) => ({
    trackNo: idx + 1,
    title: tr.filename.replace(/^\d+_|\.wav$/g, ''),
    durationStr: tr.durationStr,
    filename: tr.filename,
  }));

  const mediaReport: LocalMediaQAReport = {
    audio_files: audioReports,
    cover_art: {
      filename: 'KKIRI_Midnight_Plug_Cover.jpg',
      width: 3000,
      height: 3000,
      color_mode: 'RGB',
      file_size_mb: 2.8,
      status: 'PASS',
      issues: [],
    },
  };

  const quickMeta: QuickMissingMeta = {
    artist: '끼리',
    release_date: '2027-03-15',
    release_time: '12:00',
    genre: 'R&B/Soul',
    label: '끼리유통사',
  };

  const ignoredFiles: IgnoredFileItem[] = [
    { filename: '01_midnight_signal_guide.mp3', reason: '손실 압축 음원 제외' },
    { filename: '.DS_Store', reason: 'OS/임시 시스템 파일 제외' },
  ];

  return {
    audioReports,
    audioTrackHints,
    mediaReport,
    quickMeta,
    ignoredFiles,
    folderName: '끼리 - 미드나잇 플러그',
    sourceLabel: '끼리 - 미드나잇 플러그 (KKIRI 가상 샘플)',
    memoFiles: ['앨범소개_및_크레딧_메모.txt'],
  };
}
