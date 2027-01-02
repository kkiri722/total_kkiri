import type { CanonicalRelease, LocalMediaQAReport } from '../types/release';
import {
  classifyTrackAI,
  formatAILevelLabel,
  formatPartLabel,
} from './aiDisclosure';

export interface WritableFileStreamLike {
  write: (data: Blob | BufferSource | string) => Promise<void>;
  close: () => Promise<void>;
}

export interface FileHandleLike {
  name: string;
  createWritable: () => Promise<WritableFileStreamLike>;
}

export interface DirectoryHandleLike {
  name: string;
  getDirectoryHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<DirectoryHandleLike>;
  getFileHandle: (
    name: string,
    options?: { create?: boolean }
  ) => Promise<FileHandleLike>;
  queryPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

type DirectoryPickerFn = (options?: {
  id?: string;
  mode?: 'read' | 'readwrite';
  startIn?: string;
}) => Promise<DirectoryHandleLike>;

function getDirectoryPicker(): DirectoryPickerFn | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { showDirectoryPicker?: DirectoryPickerFn };
  return typeof w.showDirectoryPicker === 'function' ? w.showDirectoryPicker : null;
}

export function isDirectoryExportSupported(): boolean {
  return getDirectoryPicker() !== null;
}

export async function ensureDirectoryWritePermission(
  handle: DirectoryHandleLike
): Promise<boolean> {
  try {
    if (typeof handle.queryPermission === 'function') {
      const state = await handle.queryPermission({ mode: 'readwrite' });
      if (state === 'granted') return true;
    }
    if (typeof handle.requestPermission === 'function') {
      const next = await handle.requestPermission({ mode: 'readwrite' });
      return next === 'granted';
    }
    return true;
  } catch {
    return false;
  }
}

export async function pickExportParentDirectory(): Promise<DirectoryHandleLike | null> {
  const picker = getDirectoryPicker();
  if (!picker) return null;
  try {
    return await picker({ id: 'kkiri-export', mode: 'readwrite', startIn: 'documents' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return null;
    }
    if (
      err &&
      typeof err === 'object' &&
      'name' in err &&
      (err as { name?: string }).name === 'AbortError'
    ) {
      return null;
    }
    throw err;
  }
}

export function sanitizeFsName(name: string, maxLen = 90): string {
  const cleaned = name
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/g, '');
  if (!cleaned) return 'untitled';
  if (cleaned.length <= maxLen) return cleaned;
  return cleaned.slice(0, maxLen).replace(/[. ]+$/g, '') || 'untitled';
}

function sanitizeFilenameWithExt(filename: string, maxBaseLen = 90): string {
  const m = filename.match(/^(.*?)(\.[A-Za-z0-9]{1,8})$/);
  if (!m) return sanitizeFsName(filename, maxBaseLen);
  const base = sanitizeFsName(m[1], maxBaseLen);
  const ext = m[2].replace(/[<>:"/\\|?*\x00-\x1f]/g, '');
  return `${base}${ext}`;
}

export function buildKkiriFolderName(
  release: CanonicalRelease,
  fallbackFolderName?: string | null
): string {
  const artist = (release.album.primary_artists.value || [])
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ');
  const album =
    (release.album.title_kr.value || '').trim() ||
    (release.album.title_en.value || '').trim();

  if (artist && album) {
    return sanitizeFsName(`[KKIRI] ${artist} - ${album}`, 100);
  }
  if (album) {
    return sanitizeFsName(`[KKIRI] ${album}`, 100);
  }
  if (artist) {
    return sanitizeFsName(`[KKIRI] ${artist}`, 100);
  }
  if (fallbackFolderName && fallbackFolderName.trim()) {
    return sanitizeFsName(`[KKIRI] ${fallbackFolderName.trim()}`, 100);
  }
  return '[KKIRI] 음원유통_납품패키지';
}

export function buildCompiledDocFilename(
  originalTemplateFilename: string | null,
  ext: 'xlsx' | 'docx' | 'csv',
  release: CanonicalRelease
): string {
  const artist = (release.album.primary_artists.value || [])
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ');
  const album =
    (release.album.title_kr.value || '').trim() ||
    (release.album.title_en.value || '').trim();

  if (originalTemplateFilename && originalTemplateFilename.trim()) {
    const raw = originalTemplateFilename.trim();
    const withoutExt = raw.replace(/\.(xlsx|xls|csv|docx)$/i, '');
    let nextName = withoutExt;

    if (artist) {
      nextName = nextName.replace(/아티스트명|아티스트|가수명|가수/g, artist);
    }
    if (album) {
      nextName = nextName.replace(/앨범명|앨범/g, album);
    }

    // 예: "1. 바끼리 - HELL of the scream (국내)" 같이 기존 예시 아티스트/앨범명이 박힌 양식 치환
    if (nextName === withoutExt && (artist || album)) {
      const replacementLabel = [artist, album].filter(Boolean).join(' - ');
      const numberedExampleRe = /^(\d+\.\s*)([^-\n]+?)\s*-\s*([^_(.[\n]+)(.*)$/;
      const m = nextName.match(numberedExampleRe);
      if (m && replacementLabel) {
        nextName = `${m[1]}${replacementLabel}${m[4]}`;
      }
    }

    if (nextName === withoutExt) {
      const prefix = [artist, album].filter(Boolean).join('_');
      if (prefix && !withoutExt.includes(artist || '__NONE__')) {
        nextName = `${prefix}_${withoutExt}`;
      } else {
        const suffix = [artist, album].filter(Boolean).join('_') || '완성본';
        nextName = `${withoutExt}_${suffix}`;
      }
    }

    return sanitizeFilenameWithExt(`${nextName}.${ext}`, 100);
  }

  const prefix = [artist, album].filter(Boolean).join('_');
  return sanitizeFilenameWithExt(
    prefix ? `${prefix}_유통신청서.${ext}` : `유통신청서.${ext}`,
    100
  );
}

export interface ExportPackageBaseOptions {
  release: CanonicalRelease;
  fallbackFolderName?: string | null;
  compiledDocs: Array<{ filename: string; blob: Blob }>;
  audioFilesMap: Record<string, File>;
  coverFile: File | null;
  profileImageFiles: File[];
  lyricsFiles: Record<string, string>;
  artistBioText: string;
  mediaReport: LocalMediaQAReport;
  errorCount: number;
  warnCount: number;
  fixedCoverSummary?: string | null;
  fixedAudioCount?: number;
}

export interface ExportFolderOptions extends ExportPackageBaseOptions {
  parentHandle: DirectoryHandleLike;
}

export interface ExportFolderSummary {
  folderName: string;
  docCount: number;
  audioCount: number;
  hasCover: boolean;
  profileCount: number;
  lyricsCount: number;
}

interface PackageTargetWriter {
  writeFile: (
    subdir: string | null,
    preferredFilename: string,
    data: Blob | File | string,
    usedNames: Set<string>
  ) => Promise<string>;
}

async function createUniqueSubdir(
  parent: DirectoryHandleLike,
  preferredName: string
): Promise<DirectoryHandleLike> {
  return parent.getDirectoryHandle(sanitizeFsName(preferredName, 100), {
    create: true,
  });
}

function allocUniqueFilename(
  preferredFilename: string,
  usedNames: Set<string>,
  maxBaseLen = 110
): string {
  const safe = sanitizeFilenameWithExt(preferredFilename, maxBaseLen);
  let candidate = safe;
  let counter = 2;
  const m = safe.match(/^(.*?)(\.[A-Za-z0-9]{1,8})$/);
  const base = m ? m[1] : safe;
  const ext = m ? m[2] : '';

  while (usedNames.has(candidate.toLowerCase())) {
    candidate = `${base} (${counter})${ext}`;
    counter += 1;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

async function writeBlobToDir(
  dir: DirectoryHandleLike,
  preferredFilename: string,
  data: Blob | File | string,
  usedNames: Set<string>
): Promise<string> {
  const candidate = allocUniqueFilename(preferredFilename, usedNames, 110);
  const fileHandle = await dir.getFileHandle(candidate, { create: true });
  const writable = await fileHandle.createWritable();
  try {
    await writable.write(data);
  } finally {
    await writable.close();
  }
  return candidate;
}

function buildAlbumLinerNotesText(release: CanonicalRelease): string {
  const desc = (release.album.description.value || '').trim();
  const creditLines: string[] = [];

  if (release.tracks.length > 0) {
    creditLines.push('[Credit]');
    for (const tr of release.tracks) {
      let title = tr.title_kr.value || tr.title_en.value || `Track ${tr.track_no}`;
      const feats = (tr.featured_artists.value || []).map((s) => s.trim()).filter(Boolean);
      if (feats.length > 0 && !/\b(feat\.?|ft\.?)\b/i.test(title)) {
        title = `${title} (feat. ${feats.join(', ')})`;
      }
      creditLines.push(`${tr.track_no}. ${title}`);
      if (tr.producer.value && tr.producer.value.length > 0) {
        creditLines.push(`Produced by ${tr.producer.value.join(', ')}`);
      }
      if (!tr.is_instrumental && tr.lyricist.value && tr.lyricist.value.length > 0) {
        creditLines.push(`Lyrics by ${tr.lyricist.value.join(', ')}`);
      }
      if (tr.composer.value && tr.composer.value.length > 0) {
        creditLines.push(`Composed by ${tr.composer.value.join(', ')}`);
      }
      if (tr.arranger.value && tr.arranger.value.length > 0) {
        creditLines.push(`Arranged by ${tr.arranger.value.join(', ')}`);
      }
      creditLines.push('');
    }

    const mixers = Array.from(
      new Set(release.tracks.flatMap((t) => t.mixer.value || []).filter(Boolean))
    );
    const masterers = Array.from(
      new Set(release.tracks.flatMap((t) => t.masterer.value || []).filter(Boolean))
    );
    if (mixers.length > 0) creditLines.push(`Mixed by ${mixers.join(', ')}`);
    if (masterers.length > 0) creditLines.push(`Mastered by ${masterers.join(', ')}`);
    if (release.album.cover_designer.value) {
      creditLines.push(`Artwork by ${release.album.cover_designer.value}`);
    }
  }

  const credBlock = creditLines.join('\n').trim();
  if (desc && credBlock && !desc.toLowerCase().includes('[credit]')) {
    return `${desc}\n\n${credBlock}`.trim();
  }
  return desc || credBlock;
}

function stripLyricsSectionLabels(text: string): string {
  const sectionLineRe =
    /^\s*(?:\[|\()?(?:verse|chorus|pre-?chorus|post-?chorus|bridge|hook|intro|outro|interlude|rap|refrain|drop|coda|solo|narration|spoken|\d+절|후렴구?|간주|랩|브릿지|브리지|인트로|아웃트로|코러스|프리코러스|벌스|작사|작곡|곡\s*가사)\b[^\n]*$/im;
  const cleanedLines = text
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !sectionLineRe.test(line));
  return cleanedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function formatSummaryDate(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function populateReleasePackage(
  opts: ExportPackageBaseOptions,
  folderName: string,
  writer: PackageTargetWriter
): Promise<ExportFolderSummary> {
  // 1. 01_유통양식
  let docCount = 0;
  const docSummaryLines: string[] = [];
  if (opts.compiledDocs.length > 0) {
    const usedDocNames = new Set<string>();
    for (const doc of opts.compiledDocs) {
      const savedDocName = await writer.writeFile(
        '01_유통양식',
        doc.filename,
        doc.blob,
        usedDocNames
      );
      docSummaryLines.push(`  - ${savedDocName}`);
      docCount += 1;
    }
  }

  // 2. 02_음원마스터
  const audioEntries = Object.entries(opts.audioFilesMap);
  let audioCount = 0;
  const writtenAudioFilenames = new Set<string>();
  const audioSummaryLines: string[] = [];

  if (audioEntries.length > 0) {
    const usedAudioNames = new Set<string>();

    // First write tracks matched in release.tracks order
    for (const tr of opts.release.tracks) {
      const matchedName = tr.audio_filename.value;
      const file = matchedName ? opts.audioFilesMap[matchedName] : undefined;
      if (!matchedName || !file || writtenAudioFilenames.has(matchedName)) continue;
      writtenAudioFilenames.add(matchedName);

      const extMatch = matchedName.match(/\.(wav|flac)$/i);
      const ext = extMatch ? extMatch[0].toLowerCase() : '.wav';
      const title =
        (tr.title_kr.value || '').trim() ||
        (tr.title_en.value || '').trim() ||
        matchedName.replace(/\.(wav|flac)$/i, '');
      const feats = (tr.featured_artists.value || []).map((s) => s.trim()).filter(Boolean);
      const hasFeatAlready = /\b(feat\.?|ft\.?)\b/i.test(title);
      const featSuffix =
        feats.length > 0 && !hasFeatAlready ? ` (feat. ${feats.join(', ')})` : '';
      const outName = `${String(tr.track_no).padStart(2, '0')}_${title}${featSuffix}${ext}`;

      const finalName = await writer.writeFile(
        '02_음원마스터',
        outName,
        file,
        usedAudioNames
      );
      audioSummaryLines.push(`  - ${finalName}`);
      audioCount += 1;
    }

    // Write any remaining unmatched audio files
    for (const [origName, file] of audioEntries) {
      if (writtenAudioFilenames.has(origName)) continue;
      writtenAudioFilenames.add(origName);
      const finalName = await writer.writeFile(
        '02_음원마스터',
        origName,
        file,
        usedAudioNames
      );
      audioSummaryLines.push(`  - ${finalName}`);
      audioCount += 1;
    }
  }

  // 3. 03_앨범커버
  let hasCover = false;
  let coverSavedName = '';
  if (opts.coverFile) {
    const usedCoverNames = new Set<string>();
    const extMatch = opts.coverFile.name.match(/\.(jpe?g|png)$/i);
    const ext = extMatch ? extMatch[0].toLowerCase() : '.jpg';
    const artist = (opts.release.album.primary_artists.value || [])
      .map((s) => s.trim())
      .filter(Boolean)
      .join(', ');
    const album =
      (opts.release.album.title_kr.value || '').trim() ||
      (opts.release.album.title_en.value || '').trim();
    const coverPrefix = [artist, album].filter(Boolean).join('_');
    const targetCoverName = coverPrefix ? `${coverPrefix}_Cover${ext}` : `Cover${ext}`;
    coverSavedName = await writer.writeFile(
      '03_앨범커버',
      targetCoverName,
      opts.coverFile,
      usedCoverNames
    );
    hasCover = true;
  }

  // 4. 04_프로필사진
  let profileCount = 0;
  if (opts.profileImageFiles.length > 0) {
    const usedProfileNames = new Set<string>();
    for (const pf of opts.profileImageFiles) {
      await writer.writeFile('04_프로필사진', pf.name, pf, usedProfileNames);
      profileCount += 1;
    }
  }

  // 5. 05_가사_자료
  const mainArtist = (opts.release.album.primary_artists.value || [])
    .map((s) => s.trim())
    .filter(Boolean)
    .join(', ');
  const trackLyricsItems = opts.release.tracks
    .map((tr) => {
      const raw = (tr.lyrics?.value || '').trim();
      const cleaned = stripLyricsSectionLabels(raw) || raw;
      if (!cleaned) return null;
      const trackNo = String(tr.track_no || 1).padStart(2, '0');
      const trackTitle =
        (tr.title_kr.value || '').trim() ||
        (tr.title_en.value || '').trim() ||
        `Track${trackNo}`;
      const fname = mainArtist
        ? `${trackNo}. ${mainArtist}_${trackTitle}.txt`
        : `${trackNo}. ${trackTitle}.txt`;
      return { fname, text: cleaned };
    })
    .filter((x): x is { fname: string; text: string } => Boolean(x));

  const lyricsEntries = Object.entries(opts.lyricsFiles).filter(
    ([rawName, txt]) =>
      txt.trim() &&
      !/\[양식\]/.test(rawName)
  );
  const hasBio = Boolean(opts.artistBioText && opts.artistBioText.trim());
  const linerNotesText = buildAlbumLinerNotesText(opts.release);
  const hasLinerNotes = Boolean(linerNotesText);
  let lyricsCount = 0;
  let linerNotesSavedName = '';
  if (trackLyricsItems.length > 0 || lyricsEntries.length > 0 || hasBio || hasLinerNotes) {
    const usedInfoNames = new Set<string>();
    if (trackLyricsItems.length > 0) {
      // 트랙별 표준 규격 ({트랙번호}. {아티스트명}_{트랙명}.txt)으로 개별 생성
      for (const item of trackLyricsItems) {
        await writer.writeFile(
          '05_가사_자료',
          item.fname,
          new Blob(['\uFEFF' + item.text.replace(/\r?\n/g, '\r\n')], {
            type: 'text/plain;charset=utf-8',
          }),
          usedInfoNames
        );
        lyricsCount += 1;
      }
    } else {
      for (const [rawName, txt] of lyricsEntries) {
        const fname = /\.txt$/i.test(rawName) ? rawName : `${rawName}.txt`;
        const cleanedLyrics = stripLyricsSectionLabels(txt) || txt.trim();
        await writer.writeFile(
          '05_가사_자료',
          fname,
          new Blob(['\uFEFF' + cleanedLyrics.replace(/\r?\n/g, '\r\n')], {
            type: 'text/plain;charset=utf-8',
          }),
          usedInfoNames
        );
        lyricsCount += 1;
      }
    }
    if (hasLinerNotes) {
      const albShort =
        (opts.release.album.title_kr.value || '').trim() ||
        (opts.release.album.title_en.value || '').trim();
      const targetLinerName = albShort ? `앨범해설_${albShort}.txt` : '앨범해설.txt';
      linerNotesSavedName = await writer.writeFile(
        '05_가사_자료',
        targetLinerName,
        new Blob(['\uFEFF' + linerNotesText.replace(/\r?\n/g, '\r\n')], {
          type: 'text/plain;charset=utf-8',
        }),
        usedInfoNames
      );
    }
    if (hasBio) {
      await writer.writeFile(
        '05_가사_자료',
        '아티스트_앨범소개.txt',
        new Blob(['\uFEFF' + opts.artistBioText.trim().replace(/\r?\n/g, '\r\n')], {
          type: 'text/plain;charset=utf-8',
        }),
        usedInfoNames
      );
    }
  }

  // 6. 먼저 읽어보세요.txt
  const artistDisplay =
    (opts.release.album.primary_artists.value || []).join(', ') || '미입력';
  const albumTitleKr = opts.release.album.title_kr.value || '';
  const albumTitleEn = opts.release.album.title_en.value || '';
  const albumDisplay = [albumTitleKr, albumTitleEn && albumTitleEn !== albumTitleKr ? `(${albumTitleEn})` : '']
    .filter(Boolean)
    .join(' ') || '미입력';
  const releaseDateDisplay = [
    opts.release.album.release_date.value || '미정',
    opts.release.album.release_time.value || '',
  ]
    .filter(Boolean)
    .join(' ');
  const labelDisplay = opts.release.album.label_name.value || '미입력';
  const genreDisplay = opts.release.album.genre_primary.value || '미입력';

  const trackLines = opts.release.tracks.map((tr) => {
    const title = tr.title_kr.value || tr.title_en.value || `Track ${tr.track_no}`;
    const feats = (tr.featured_artists.value || []).join(', ');
    const featTxt = feats ? ` (feat. ${feats})` : '';
    const dur = tr.duration.value ? ` [${tr.duration.value}]` : '';
    const tag = tr.is_title_track ? ' ★타이틀' : '';
    const exp = tr.explicit === 'EXPLICIT' ? ' [19금]' : '';
    return `  ${String(tr.track_no).padStart(2, '0')}. ${title}${featTxt}${dur}${tag}${exp}`;
  });

  const aiDisclosureLines = opts.release.tracks.map((tr) => {
    const title = tr.title_kr.value || tr.title_en.value || `Track ${tr.track_no}`;
    const disc = tr.ai_disclosure;
    const lvl = classifyTrackAI(disc, tr.is_instrumental);
    const num = String(tr.track_no).padStart(2, '0');
    if (lvl === 'NONE' || !disc) {
      return `  ${num}. ${title} : 아니요 (생성형 AI 미사용)`;
    }
    const comp = formatPartLabel(disc.composition);
    const lyr = formatPartLabel(tr.is_instrumental ? 'NA' : disc.lyrics);
    const voc = formatPartLabel(tr.is_instrumental ? 'NA' : disc.vocal);
    const arr = formatPartLabel(disc.arrangement);
    return `  ${num}. ${title} : 예 (${formatAILevelLabel(lvl)} | 작곡 ${comp} · 작사 ${lyr} · 보컬 ${voc} · 편곡 ${arr})`;
  });

  const qaStatusLine =
    opts.errorCount > 0
      ? `반려 오류 ${opts.errorCount}건 남아 있음 (주의 ${opts.warnCount}건)`
      : opts.warnCount > 0
        ? `출고 가능 (주의 ${opts.warnCount}건 확인)`
        : '모든 검수 통과 (오류 0건 · 즉시 납품 가능)';

  const fixNotes: string[] = [];
  if (opts.fixedCoverSummary) {
    fixNotes.push(`앨범 커버 로컬 보정 적용: ${opts.fixedCoverSummary} sRGB JPG`);
  }
  if (opts.fixedAudioCount && opts.fixedAudioCount > 0) {
    fixNotes.push(`음원 마스터 로컬 변환 적용: ${opts.fixedAudioCount}곡`);
  }
  if (opts.mediaReport.cover_art && !opts.fixedCoverSummary) {
    fixNotes.push(
      `원본 커버 규격: ${opts.mediaReport.cover_art.width}×${opts.mediaReport.cover_art.height} (${opts.mediaReport.cover_art.file_size_mb}MB)`
    );
  }

  const summaryLines = [
    '============================================================',
    'KKIRI — the plug | 유통사 제출 전 먼저 읽어보세요',
    '============================================================',
    `생성 일시 : ${formatSummaryDate(new Date())}`,
    `폴더 이름 : ${folderName}`,
    '',
    '[중요] 제출 전 반드시 파일별로 한 번씩 확인해 주세요',
    '자동 채우기 및 영문 변환(해외발매용 영문 곡명·아티스트명·작가 로마자·',
    '장르 등)은 유통사 양식 특성이나 표기 관행에 따라 오탈자·어색한 표현·',
    '미기입 항목이 남아 있을 수 있습니다.',
    '유통사에 최종 전달하기 전에 아래 항목을 파일별로 꼭 직접 확인해 주세요.',
    '',
    '[ ] 01_유통양식',
    '    엑셀/워드 파일을 직접 열어 국내·해외(영문) 표기, 아티스트 및 작가',
    '    크레딧(실명·예명), 발매일시, 타이틀곡·19금(Explicit) 여부를 확인해 주세요.',
    '[ ] 02_음원마스터',
    '    트랙 번호·파일명 순서가 맞는지, 재생 시 잡음·끊김이 없는지 확인해 주세요.',
    '    (로컬 변환을 적용한 경우 변환된 WAV 음질을 한 번 들어보시는 것을 권장합니다.)',
    '[ ] 03_앨범커버',
    '    이미지 해상도·색감·깨짐(확대 보정 시 화질)을 열어 확인해 주세요.',
    '[ ] 04_프로필사진 / 05_가사_자료',
    '    오탈자·누락된 트랙 가사나 불필요한 파일이 없는지 확인해 주세요.',
    '',
    '※ 확인이 끝나면 유통사 전달 시 이 파일(먼저 읽어보세요.txt)은 제외하고',
    '   제출하셔도 됩니다.',
    '',
    '[앨범 기본 정보]',
    `- 아티스트 : ${artistDisplay}`,
    `- 앨범명   : ${albumDisplay}`,
    `- 발매일시 : ${releaseDateDisplay}`,
    `- 제작사   : ${labelDisplay}`,
    `- 장르     : ${genreDisplay}`,
    `- 검수결과 : ${qaStatusLine}`,
    '',
    `[트랙 구성 (${opts.release.tracks.length}곡)]`,
    ...(trackLines.length > 0 ? trackLines : ['  (트랙 정보 없음)']),
    '',
    '[생성형 AI 사용 신고 (트랙별)]',
    ...(aiDisclosureLines.length > 0 ? aiDisclosureLines : ['  (트랙 정보 없음)']),
    '',
    '[포함된 파일 구성]',
    `- 01_유통양식   : ${docCount}개 문서`,
    ...(docSummaryLines.length > 0 ? docSummaryLines : []),
    `- 02_음원마스터 : ${audioCount}곡`,
    ...(audioSummaryLines.length > 0 ? audioSummaryLines : []),
    `- 03_앨범커버   : ${hasCover ? coverSavedName : '미포함'}`,
    `- 04_프로필사진 : ${profileCount}장`,
    `- 05_가사_자료  : 가사 ${lyricsCount}곡${linerNotesSavedName ? ` + ${linerNotesSavedName}` : ''}${hasBio ? ' + 아티스트_앨범소개.txt' : ''}`,
    ...(fixNotes.length > 0 ? ['', '[미디어 규격 · 보정 내역]', ...fixNotes.map((n) => `- ${n}`)] : []),
    '',
    '------------------------------------------------------------',
    'Prepared locally with KKIRI — the plug',
    '0-Byte Audio/Cover Server Upload',
    '------------------------------------------------------------',
    '',
  ];

  const rootUsedNames = new Set<string>();
  await writer.writeFile(
    null,
    '먼저 읽어보세요.txt',
    new Blob(['\uFEFF' + summaryLines.join('\r\n')], { type: 'text/plain;charset=utf-8' }),
    rootUsedNames
  );

  return {
    folderName,
    docCount,
    audioCount,
    hasCover,
    profileCount,
    lyricsCount,
  };
}

export async function exportReleaseToDirectory(
  opts: ExportFolderOptions
): Promise<ExportFolderSummary> {
  const folderName = buildKkiriFolderName(opts.release, opts.fallbackFolderName);
  const rootDir = await createUniqueSubdir(opts.parentHandle, folderName);
  const dirCache = new Map<string, DirectoryHandleLike>();

  return populateReleasePackage(opts, folderName, {
    writeFile: async (subdir, preferredFilename, data, usedNames) => {
      if (!subdir) {
        return writeBlobToDir(rootDir, preferredFilename, data, usedNames);
      }
      let targetDir = dirCache.get(subdir);
      if (!targetDir) {
        targetDir = await rootDir.getDirectoryHandle(subdir, { create: true });
        dirCache.set(subdir, targetDir);
      }
      return writeBlobToDir(targetDir, preferredFilename, data, usedNames);
    },
  });
}

export async function exportReleaseAsZip(
  opts: ExportPackageBaseOptions
): Promise<ExportFolderSummary & { blob: Blob; zipFilename: string }> {
  const folderName = buildKkiriFolderName(opts.release, opts.fallbackFolderName);
  const { default: JSZip } = await import('jszip');
  const zip = new JSZip();
  const rootZip = zip.folder(folderName) || zip;

  const summary = await populateReleasePackage(opts, folderName, {
    writeFile: async (subdir, preferredFilename, data, usedNames) => {
      const candidate = allocUniqueFilename(preferredFilename, usedNames, 110);
      const targetFolder = subdir ? rootZip.folder(subdir) || rootZip : rootZip;
      targetFolder.file(candidate, data);
      return candidate;
    },
  });

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'STORE',
  });

  return {
    ...summary,
    blob,
    zipFilename: `${folderName}.zip`,
  };
}
