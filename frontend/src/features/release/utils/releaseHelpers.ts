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

export interface ExportTargetPlan {
  mode: 'templates' | 'standard';
  templates: DetectedTemplateItem[];
  activeFilename: string | null;
}

/**
 * 내보낼 문서를 단일 기준(detectedTemplates)으로 확정한다.
 * - detectedTemplates에 없는 삭제/이전 uploadedTemplate은 절대 내보내지 않는다.
 * - 사용자가 양식을 1개 이상 넣은 경우 불필요한 표준 시트(standard)를 추가로 끼워 넣지 않는다.
 */
export function selectExportTargets(
  detectedTemplates: DetectedTemplateItem[],
  uploadedTemplate: { base64: string; filename: string } | null
): ExportTargetPlan {
  if (detectedTemplates.length > 0) {
    const activeFilename =
      uploadedTemplate &&
      detectedTemplates.some((t) => t.filename === uploadedTemplate.filename)
        ? uploadedTemplate.filename
        : null;
    return {
      mode: 'templates',
      templates: detectedTemplates,
      activeFilename,
    };
  }
  return {
    mode: 'standard',
    templates: [],
    activeFilename: null,
  };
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
  } else if (next.tracks.length > 0 && audioHints.length > 0) {
    const stripFeat = (s: string) =>
      s
        .replace(/[\(\[]\s*(?:feat\.?|ft\.?|with)\s+[^\)\]]*[\)\]]/gi, '')
        .trim();
    const normTitleKey = (s: string) =>
      stripFeat(s)
        .replace(/[^0-9a-zA-Z가-힣]+/g, '')
        .toLowerCase();
    const splitTokens = (s: string) =>
      stripFeat(s)
        .toLowerCase()
        .split(/[\s_\-.,/()[\]]+/)
        .map((t) => t.replace(/[^0-9a-z가-힣]/g, ''))
        .filter((t) => t.length >= 2);
    const computeJaccard = (a: string, b: string): number => {
      const ta = new Set(splitTokens(a));
      const tb = new Set(splitTokens(b));
      if (ta.size === 0 || tb.size === 0) return 0;
      let inter = 0;
      for (const tok of ta) {
        if (tb.has(tok)) inter += 1;
      }
      const union = ta.size + tb.size - inter;
      return union > 0 ? inter / union : 0;
    };

    const usedHintIndices = new Set<number>();
    const matchedByTrackIdx = new Map<number, InferredAudioTrack>();

    const bindHint = (trackIdx: number, hintIdx: number) => {
      usedHintIndices.add(hintIdx);
      matchedByTrackIdx.set(trackIdx, audioHints[hintIdx]);
    };

    // Pass 0: Preserve existing valid filename binding
    for (let i = 0; i < next.tracks.length; i++) {
      const curName = (next.tracks[i].audio_filename.value || '').trim();
      if (!curName) continue;
      const hIdx = audioHints.findIndex(
        (h, idx) => !usedHintIndices.has(idx) && h.filename === curName
      );
      if (hIdx >= 0) bindHint(i, hIdx);
    }

    // Pass 1: Explicit track number (preferring same instrumental polarity)
    for (let i = 0; i < next.tracks.length; i++) {
      if (matchedByTrackIdx.has(i)) continue;
      const tr = next.tracks[i];
      let bestIdx = -1;
      let bestPolarity = -1;
      for (let hi = 0; hi < audioHints.length; hi++) {
        if (usedHintIndices.has(hi)) continue;
        const h = audioHints[hi];
        if (h.hasExplicitTrackNo === true && h.trackNo === tr.track_no) {
          const sameInst =
            Boolean(h.isInstrumental) === Boolean(tr.is_instrumental) ? 1 : 0;
          if (sameInst > bestPolarity) {
            bestPolarity = sameInst;
            bestIdx = hi;
          }
        }
      }
      if (bestIdx >= 0) bindHint(i, bestIdx);
    }

    // Pass 2: Normalized title similarity for unnumbered / mismatched-order files
    for (let i = 0; i < next.tracks.length; i++) {
      if (matchedByTrackIdx.has(i)) continue;
      const tr = next.tracks[i];
      const trackCandidates = [tr.title_kr.value || '', tr.title_en.value || '']
        .map((s) => s.trim())
        .filter(Boolean);
      if (trackCandidates.length === 0) continue;

      let bestIdx = -1;
      let bestScore = 0;
      for (let hi = 0; hi < audioHints.length; hi++) {
        if (usedHintIndices.has(hi)) continue;
        const h = audioHints[hi];
        const hk = normTitleKey(h.title);
        let maxFieldScore = 0;
        for (const tc of trackCandidates) {
          const tk = normTitleKey(tc);
          let s = 0;
          if (hk && tk && hk === tk) {
            s = 100;
          } else if (
            hk.length >= 2 &&
            tk.length >= 2 &&
            (hk.includes(tk) || tk.includes(hk))
          ) {
            s = 75;
          } else if (computeJaccard(h.title, tc) >= 0.5) {
            s = 55;
          }
          if (s > maxFieldScore) maxFieldScore = s;
        }
        const totalScore =
          maxFieldScore -
          (Boolean(h.isInstrumental) !== Boolean(tr.is_instrumental) ? 40 : 0);
        if (totalScore >= 50 && totalScore > bestScore) {
          bestScore = totalScore;
          bestIdx = hi;
        }
      }
      if (bestIdx >= 0) bindHint(i, bestIdx);
    }

    // Pass 3: Fallback to remaining hints by trackNo or sequential order
    for (let i = 0; i < next.tracks.length; i++) {
      if (matchedByTrackIdx.has(i)) continue;
      const tr = next.tracks[i];
      let hIdx = audioHints.findIndex(
        (h, idx) => !usedHintIndices.has(idx) && h.trackNo === tr.track_no
      );
      if (hIdx < 0) {
        hIdx = audioHints.findIndex((_, idx) => !usedHintIndices.has(idx));
      }
      if (hIdx >= 0) bindHint(i, hIdx);
    }

    for (let i = 0; i < next.tracks.length; i++) {
      const tr = next.tracks[i];
      const hint = matchedByTrackIdx.get(i);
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
  } else if (mkey.startsWith('tracks[].') || /^tracks\[\d+\]\./.test(mkey)) {
    const attr = mkey.slice(mkey.indexOf('.') + 1);
    const fk = mkey.startsWith('tracks[].')
      ? cell?.issue?.field_key || fieldKey || ''
      : mkey;
    const idxMatch = fk.match(/tracks\[(\d+)\]/);
    let targetTrackIdx: number | null =
      mkey.startsWith('tracks[].') &&
      cell &&
      typeof cell.track_index === 'number' &&
      cell.track_index >= 0 &&
      cell.track_index < next.tracks.length
        ? cell.track_index
        : idxMatch
          ? Number(idxMatch[1])
          : null;
    if (targetTrackIdx === null && cell && cell.row >= 2) {
      const fallbackIdx = cell.row - (next.tracks.length > 1 ? 24 : 2);
      if (fallbackIdx >= 0 && fallbackIdx < next.tracks.length) {
        targetTrackIdx = fallbackIdx;
      }
    }
    const tr =
      targetTrackIdx !== null ? next.tracks[targetTrackIdx] : undefined;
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
      } else if (attr === 'mixer') {
        tr.mixer.value = listVal;
      } else if (attr === 'masterer') {
        tr.masterer.value = listVal;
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
