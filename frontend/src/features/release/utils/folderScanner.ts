import type { AudioFileQAReport, CoverArtQAReport } from '../types/release';

let cachedJSZip: typeof import('jszip') | null = null;
async function loadJSZip() {
  if (!cachedJSZip) {
    const mod = await import('jszip');
    cachedJSZip = mod.default;
  }
  return cachedJSZip;
}
import {
  classifyImageFile,
  classifyTemplateFilenameHeuristic,
  classifyTextFile,
  type ClassifiedFileItem,
  type DetectedTemplateItem,
} from './fileClassifier';
import {
  formatDuration,
  parseCoverImage,
  parseFlacHeader,
  parseWavHeader,
} from './localMediaParser';

export interface FileWithRelPath {
  file: File;
  relativePath: string;
}

export interface IgnoredFileItem {
  filename: string;
  reason: string;
}

export interface InferredAudioTrack {
  trackNo: number;
  title: string;
  durationStr: string;
  filename: string;
  hasExplicitTrackNo?: boolean;
  isInstrumental?: boolean;
}

export interface DuplicateAudioCandidate {
  file: File;
  filename: string;
  relativePath: string;
  report: AudioFileQAReport;
  lastModified: number;
  score: number;
  badges: string[];
}

export interface DuplicateAudioGroup {
  id: string;
  trackLabel: string;
  candidates: DuplicateAudioCandidate[];
  recommendedFilename: string;
}

export interface FolderScanResult {
  rootFolderName: string | null;
  audioReports: AudioFileQAReport[];
  audioFilesMap: Record<string, File>;
  duplicateAudioGroups: DuplicateAudioGroup[];
  audioTrackHints: InferredAudioTrack[];
  coverFile: File | null;
  coverReport: CoverArtQAReport | null;
  memoText: string;
  memoFiles: string[];
  lyricsFiles: Record<string, string>;
  artistBioText: string;
  profileImageFiles: File[];
  profileImageCount: number;
  sensitiveDocs: string[];
  detectedTemplate: { base64: string; filename: string } | null;
  detectedTemplates: DetectedTemplateItem[];
  classifiedFiles: ClassifiedFileItem[];
  ignoredFiles: IgnoredFileItem[];
  inferredArtist: string;
  inferredArtistEn: string;
  inferredAlbumTitle: string;
}

interface FileSystemEntryLike {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  fullPath?: string;
  file?: (success: (f: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (
      success: (entries: FileSystemEntryLike[]) => void,
      error?: (err: unknown) => void
    ) => void;
  };
}

async function readAllDirectoryEntries(
  reader: NonNullable<FileSystemEntryLike['createReader']> extends () => infer R
    ? R
    : never
): Promise<FileSystemEntryLike[]> {
  const all: FileSystemEntryLike[] = [];
  while (true) {
    const batch = await new Promise<FileSystemEntryLike[]>((resolve, reject) => {
      reader.readEntries(resolve, reject);
    });
    if (batch.length === 0) break;
    all.push(...batch);
  }
  return all;
}

async function traverseEntry(
  entry: FileSystemEntryLike,
  prefix = ''
): Promise<FileWithRelPath[]> {
  const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
  if (entry.isFile && entry.file) {
    const f = await new Promise<File>((resolve, reject) => {
      entry.file!(resolve, reject);
    });
    return [{ file: f, relativePath: rel }];
  }
  if (entry.isDirectory && entry.createReader) {
    const reader = entry.createReader();
    const children = await readAllDirectoryEntries(reader);
    const out: FileWithRelPath[] = [];
    for (const child of children) {
      out.push(...(await traverseEntry(child, rel)));
    }
    return out;
  }
  return [];
}

export async function extractFilesFromDropEvent(
  dataTransfer: DataTransfer
): Promise<{ files: FileWithRelPath[]; rootFolderName: string | null }> {
  const items = Array.from(dataTransfer.items || []);
  const entries: FileSystemEntryLike[] = [];
  for (const item of items) {
    const fn = (item as DataTransferItem & { webkitGetAsEntry?: () => unknown })
      .webkitGetAsEntry;
    if (fn) {
      const ent = fn.call(item) as FileSystemEntryLike | null;
      if (ent) entries.push(ent);
    }
  }

  if (entries.length > 0) {
    let rootFolderName: string | null = null;
    if (entries.length === 1 && entries[0].isDirectory) {
      rootFolderName = entries[0].name;
    }
    const collected: FileWithRelPath[] = [];
    for (const ent of entries) {
      collected.push(...(await traverseEntry(ent)));
    }
    return { files: collected, rootFolderName };
  }

  const rawFiles = Array.from(dataTransfer.files || []).map((f) => ({
    file: f,
    relativePath: f.name,
  }));
  return { files: rawFiles, rootFolderName: null };
}

export function extractFilesFromInput(fileList: FileList): {
  files: FileWithRelPath[];
  rootFolderName: string | null;
} {
  const arr = Array.from(fileList);
  let rootFolderName: string | null = null;
  const files = arr.map((f) => {
    const rel = f.webkitRelativePath || f.name;
    if (!rootFolderName && rel.includes('/')) {
      rootFolderName = rel.split('/')[0];
    }
    return { file: f, relativePath: rel };
  });
  return { files, rootFolderName };
}

function decodeTextBuffer(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const res = String(reader.result || '');
      const idx = res.indexOf(',');
      resolve(idx >= 0 ? res.slice(idx + 1) : res);
    };
    reader.onerror = () => reject(new Error('파일 인코딩 실패'));
    reader.readAsDataURL(file);
  });
}

const KKIRI_STUDIO_SUFFIX_RE =
  /_KKIRI_(?:2TRACK_MIX|(?:POLISH|MIX|MASTER)(?:_[A-Za-z0-9-]+)?)$/i;

export function extractTrackInfoFromFilename(
  filename: string,
  fallbackNo: number
): {
  trackNo: number;
  title: string;
  hasExplicitTrackNo: boolean;
  isInstrumental: boolean;
} {
  const withoutExt = filename.replace(/\.[^.]+$/, '');
  const cleanStem = withoutExt.replace(KKIRI_STUDIO_SUFFIX_RE, '');
  const isInstrumental =
    /[\(\[]\s*(?:inst(?:rumental)?)\s*[\)\]]|(?:^|[\s_\-])(?:inst(?:rumental)?)(?=$|[\s_\-])|인스트|반주/i.test(
      cleanStem
    );
  const numMatch = cleanStem.match(/^\s*(\d{1,2})\s*[\.\-_\s]+\s*(.+)$/);
  const hasExplicitTrackNo = Boolean(numMatch);
  const trackNo = numMatch ? Number(numMatch[1]) : fallbackNo;
  let title = numMatch ? numMatch[2] : cleanStem;
  title = title
    .replace(
      /[\(\[]\s*(?:final|master(?:ed)?|mix(?:ed)?|v\d+|ver\d+|24bit|16bit|44\.?1k(?:hz)?|48k(?:hz)?|inst(?:rumental)?)\s*[\)\]]/gi,
      ''
    )
    .replace(
      /(?:^|[\s_\-])(?:final|master(?:ed)?|v\d+|ver\d+|24bit|16bit|44\.?1k(?:hz)?|48k(?:hz)?|inst(?:rumental)?)(?=$|[\s_\-])/gi,
      ' '
    )
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    trackNo,
    title: title || cleanStem || withoutExt,
    hasExplicitTrackNo,
    isInstrumental,
  };
}

function parseCsvRows(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell.trim());
      if (row.some((v) => v !== '')) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    if (row.some((v) => v !== '')) rows.push(row);
  }
  return rows;
}

function rowsToStructuredMemo(rows: string[][], fallbackText?: string): string | null {
  if (rows.length < 2) return fallbackText ?? null;
  const firstRowJoined = rows[0].join(',').toLowerCase();
  const isSheetStyle =
    rows[0].length >= 4 &&
    /(아티스트|앨범|곡명|트랙|작사|작곡|편곡|artist|album|title|track|composer|lyricist)/.test(
      firstRowJoined
    );
  const metaHeaderPrefixes = [
    '앨범명',
    '아티스트명',
    '아티스트',
    '앨범 아티스트',
    '발매일',
    '발매희망일',
    '장르',
    '레이블',
    '기획사',
  ];

  // Key-Value 쌍이 행(row[0]~row[n])에 들어 있는 혼합 시트(예: 1행 앨범 메타 + 2행부터 트랙 헤더) 처리
  const out: string[] = [];
  let tableHeaderIdx = 0;
  if (rows.length >= 3) {
    const r0 = rows[0].map((v) => v.trim());
    const r1 = rows[1].map((v) => v.trim());
    const r0HasTrackHdr = r0.some((c) => /^(트랙번호|곡번호|track#|곡명|트랙명)$/i.test(c));
    const r1HasTrackHdr = r1.some((c) => /^(트랙번호|곡번호|track#|곡명|트랙명)$/i.test(c));
    if (!r0HasTrackHdr && r1HasTrackHdr) {
      for (let i = 0; i + 1 < r0.length; i += 2) {
        const k = r0[i];
        const v = r0[i + 1];
        if (k && v && metaHeaderPrefixes.some((p) => k.includes(p))) {
          out.push(`${k}: ${v}`);
        }
      }
      tableHeaderIdx = 1;
    }
  }

  const headers = rows[tableHeaderIdx].map((h) => h.trim().toLowerCase());
  const findCol = (cands: string[]) =>
    headers.findIndex((h) => cands.some((c) => h.includes(c)));

  const iAlbum = findCol(['앨범명', 'album']);
  const iArtist = findCol(['앨범 아티스트', '아티스트', 'album artist', 'artist']);
  const iType = findCol(['타입', '유형', 'type']);
  const iDate = findCol(['발매일', 'release date', 'date']);
  const iLabel = findCol(['레이블', '기획사', 'label']);
  const iGenre = findCol(['장르', 'genre']);
  const iTrackNo = findCol(['트랙번호', '곡번호', 'track#', 'track no', '번호']);
  const iTrackTitle = findCol(['트랙명', '곡명', 'track title', 'title']);
  const iTitleFlag = findCol(['타이틀', 'title 여부']);
  const iFeat = findCol(['피처링', 'featured']);
  const iLyricist = findCol(['작사', 'lyricist']);
  const iComposer = findCol(['작곡', 'composer']);
  const iArranger = findCol(['편곡', 'arranger']);

  // 앨범/트랙/크레딧 관련 헤더가 전혀 없으면 정산·영수증 등 무관 시트로 차단
  if (
    out.length === 0 &&
    !isSheetStyle &&
    iAlbum < 0 &&
    iArtist < 0 &&
    iTrackTitle < 0 &&
    iComposer < 0 &&
    iLyricist < 0 &&
    iArranger < 0
  ) {
    return null;
  }

  const dataRows = rows.slice(tableHeaderIdx + 1);
  if (dataRows.length > 0 && out.length === 0) {
    const first = dataRows[0];
    if (iAlbum >= 0 && first[iAlbum]) out.push(`앨범명: ${first[iAlbum]}`);
    if (iArtist >= 0 && first[iArtist]) out.push(`아티스트: ${first[iArtist]}`);
    if (iType >= 0 && first[iType]) out.push(`앨범타입: ${first[iType]}`);
    if (iDate >= 0 && first[iDate]) out.push(`발매일: ${first[iDate]}`);
    if (iLabel >= 0 && first[iLabel]) out.push(`레이블: ${first[iLabel]}`);
    if (iGenre >= 0 && first[iGenre]) out.push(`장르: ${first[iGenre]}`);
  }

  out.push('');
  out.push('크레딧:');
  dataRows.forEach((r, idx) => {
    const tno = (iTrackNo >= 0 && r[iTrackNo]) || String(idx + 1);
    const title = (iTrackTitle >= 0 && r[iTrackTitle]) || `Track ${tno}`;
    const feat = iFeat >= 0 && r[iFeat] ? ` (feat. ${r[iFeat]})` : '';
    const isTitleFlag =
      iTitleFlag >= 0 &&
      /^(y|yes|true|1|o|v|title|타이틀)$/i.test((r[iTitleFlag] || '').trim());
    const titleTag = isTitleFlag ? ' [Title]' : '';
    out.push(`${tno}. ${title}${feat}${titleTag}`);
    if (iComposer >= 0 && r[iComposer]) out.push(`Composed by ${r[iComposer]}`);
    if (iArranger >= 0 && r[iArranger]) out.push(`Arranged by ${r[iArranger]}`);
    if (iLyricist >= 0 && r[iLyricist]) out.push(`Written by ${r[iLyricist]}`);
    out.push('');
  });
  return out.join('\n').trim();
}

function csvToStructuredMemo(csvText: string): string | null {
  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ''));
  return rowsToStructuredMemo(rows, csvText);
}

async function extractXlsxMemoText(file: File): Promise<string | null> {
  try {
    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const ssEntry = zip.file('xl/sharedStrings.xml');
    const shared: string[] = [];
    if (ssEntry) {
      const ssXml = await ssEntry.async('string');
      const ssDoc = new DOMParser().parseFromString(ssXml, 'application/xml');
      for (const si of Array.from(ssDoc.getElementsByTagNameNS('*', 'si'))) {
        const txt = Array.from(si.getElementsByTagNameNS('*', 't'))
          .map((t) => t.textContent || '')
          .join('');
        shared.push(txt);
      }
    }
    const sheetNames = Object.keys(zip.files)
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort();
    for (const sName of sheetNames) {
      const sXml = await zip.file(sName)!.async('string');
      const sDoc = new DOMParser().parseFromString(sXml, 'application/xml');
      const rows: string[][] = [];
      for (const rowEl of Array.from(sDoc.getElementsByTagNameNS('*', 'row'))) {
        const rowArr: string[] = [];
        for (const cEl of Array.from(rowEl.getElementsByTagNameNS('*', 'c'))) {
          const ref = cEl.getAttribute('r') || '';
          const colMatch = ref.match(/^[A-Z]+/i);
          let colIdx = rowArr.length;
          if (colMatch) {
            colIdx = colMatch[0]
              .toUpperCase()
              .split('')
              .reduce((acc, ch) => acc * 26 + (ch.charCodeAt(0) - 64), 0) - 1;
          }
          while (rowArr.length <= colIdx) rowArr.push('');
          const cType = cEl.getAttribute('t') || '';
          let val = '';
          if (cType === 's') {
            const vEl = cEl.getElementsByTagNameNS('*', 'v')[0];
            const idx = Number(vEl?.textContent || '-1');
            val = idx >= 0 && idx < shared.length ? shared[idx] : '';
          } else if (cType === 'inlineStr') {
            val = Array.from(cEl.getElementsByTagNameNS('*', 't'))
              .map((t) => t.textContent || '')
              .join('');
          } else {
            const vEl = cEl.getElementsByTagNameNS('*', 'v')[0];
            val = vEl?.textContent || '';
          }
          rowArr[colIdx] = val.trim();
        }
        if (rowArr.some((v) => v !== '')) rows.push(rowArr);
      }
      const parsed = rowsToStructuredMemo(rows);
      if (parsed) return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

async function extractDocxMemoText(file: File): Promise<string> {
  try {
    const JSZip = await loadJSZip();
    const zip = await JSZip.loadAsync(await file.arrayBuffer());
    const docEntry = zip.file('word/document.xml');
    if (!docEntry) return '';
    const xmlStr = await docEntry.async('string');
    const doc = new DOMParser().parseFromString(xmlStr, 'application/xml');
    const paras = Array.from(doc.getElementsByTagNameNS('*', 'p'));
    const lines: string[] = [];
    for (const p of paras) {
      const texts = Array.from(p.getElementsByTagNameNS('*', 't'))
        .map((el) => el.textContent || '')
        .join('')
        .trim();
      if (texts) lines.push(texts);
    }
    return lines.join('\n');
  } catch {
    return '';
  }
}

export async function scanReleaseFiles(
  entries: FileWithRelPath[],
  rootFolderName: string | null,
  existing?: {
    audioReports?: AudioFileQAReport[];
    audioFilesMap?: Record<string, File>;
    coverFile?: File | null;
    coverReport?: CoverArtQAReport | null;
    memoText?: string;
    memoFiles?: string[];
    lyricsFiles?: Record<string, string>;
    artistBioText?: string;
    profileImageFiles?: File[];
    classifiedFiles?: ClassifiedFileItem[];
    ignoredFiles?: IgnoredFileItem[];
  }
): Promise<FolderScanResult> {
  const audioMap = new Map<string, AudioFileQAReport>();
  for (const a of existing?.audioReports || []) {
    audioMap.set(a.filename, a);
  }
  const audioFilesMap: Record<string, File> = { ...(existing?.audioFilesMap || {}) };
  const audioRelPaths = new Map<string, string>();

  const imageCandidates: Array<{
    file: File;
    relativePath: string;
    report: CoverArtQAReport;
    classification: ReturnType<typeof classifyImageFile>;
  }> = [];
  const textBuffer: Array<{
    filename: string;
    relativePath: string;
    text: string;
  }> = [];
  const memoChunks: string[] = existing?.memoText ? [existing.memoText] : [];
  const memoFiles: string[] = [...(existing?.memoFiles || [])];
  const lyricsFiles: Record<string, string> = { ...(existing?.lyricsFiles || {}) };
  let artistBioText = existing?.artistBioText || '';
  const profileImageFiles: File[] = existing?.profileImageFiles ? [...existing.profileImageFiles] : [];
  const profileSeen = new Set(profileImageFiles.map((f) => `${f.name}::${f.size}`));
  const pushProfileFile = (f: File) => {
    const key = `${f.name}::${f.size}`;
    if (profileSeen.has(key)) return;
    profileSeen.add(key);
    profileImageFiles.push(f);
  };
  let profileImageCount = profileImageFiles.length;
  const sensitiveDocs: string[] = [];
  const ignoredMap = new Map<string, IgnoredFileItem>();
  for (const ig of existing?.ignoredFiles || []) {
    ignoredMap.set(ig.filename, ig);
  }
  const classifiedMap = new Map<string, ClassifiedFileItem>();
  for (const cf of existing?.classifiedFiles || []) {
    classifiedMap.set(cf.id, cf);
  }
  const pushClassified = (item: ClassifiedFileItem) => {
    classifiedMap.set(item.id, item);
  };
  const pushIgnored = (item: IgnoredFileItem) => {
    ignoredMap.set(item.filename, item);
  };

  // Pass 1: Media headers, templates, and buffer text files
  for (const { file, relativePath } of entries) {
    const name = file.name;
    const low = name.toLowerCase();
    const id = `${relativePath}::${file.size}`;

    if (
      name === '.DS_Store' ||
      low === 'thumbs.db' ||
      low === 'desktop.ini' ||
      name.startsWith('~$') ||
      name.startsWith('._')
    ) {
      pushIgnored({ filename: name, reason: 'OS/임시 시스템 파일 제외' });
      continue;
    }

    if (/\.(mp3|m4a|aac|ogg|wma)$/.test(low)) {
      const reason = '손실 압축 음원 제외 (무손실 WAV/FLAC만 유통 가능)';
      pushIgnored({ filename: name, reason });
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'IGNORED',
        predictedRole: 'IGNORED',
        confidence: 1,
        reason,
      });
      continue;
    }

    if (/\.(zip|rar|7z|tar|gz)$/.test(low)) {
      const reason = '끼리 안내: 압축 파일은 먼저 압축을 풀고 폴더째 넣어주세요!';
      pushIgnored({ filename: name, reason });
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'IGNORED',
        predictedRole: 'IGNORED',
        confidence: 1,
        reason,
      });
      continue;
    }

    if (/\.(hwp|hwpx|doc|pages|numbers|odt|ods)$/.test(low)) {
      const reason = '끼리 안내: 엑셀(.xlsx) 또는 워드(.docx) 형식으로 저장해 올려주세요!';
      pushIgnored({ filename: name, reason });
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'IGNORED',
        predictedRole: 'IGNORED',
        confidence: 1,
        reason,
      });
      continue;
    }

    if (low.endsWith('.pdf')) {
      const reason = '끼리 안내: PDF는 칸을 채울 수 없어요. 원본 .xlsx/.docx 양식이나 텍스트 메모로 넣어주세요!';
      pushIgnored({ filename: name, reason });
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'IGNORED',
        predictedRole: 'IGNORED',
        confidence: 1,
        reason,
      });
      continue;
    }

    if (/\.(flp|als|ptx|logicx|cpr|rpp|psd|ai|mp4|mov)$/.test(low)) {
      const reason = 'DAW 프로젝트/비대상 파일 제외';
      pushIgnored({ filename: name, reason });
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'IGNORED',
        predictedRole: 'IGNORED',
        confidence: 1,
        reason,
      });
      continue;
    }

    if (low.endsWith('.wav') || low.endsWith('.flac')) {
      const rep = low.endsWith('.wav')
        ? await parseWavHeader(file)
        : await parseFlacHeader(file);

      const isKkiriStudioOutput =
        /_KKIRI_(?:2TRACK_MIX|(?:POLISH|MIX|MASTER)(?:_[A-Za-z0-9-]+)?)\.(wav|flac)$/i.test(
          name
        );
      const isNoiseAudioName =
        !isKkiriStudioOutput &&
        /(미수록|demo|데모|sketch|스케치|backup|백업|참고용|reference|레퍼런스|rough|premaster|unmastered|_old|_폐기)/i.test(
          name
        );
      if (
        isNoiseAudioName ||
        (!isKkiriStudioOutput &&
          rep.duration_sec > 0 &&
          rep.duration_sec < 15 &&
          /demo|미수록|스케치|backup/i.test(name))
      ) {
        const reason = '미수록 데모·백업·참고용 음원 제외';
        pushIgnored({ filename: name, reason });
        pushClassified({
          id,
          filename: name,
          relativePath,
          role: 'IGNORED',
          predictedRole: 'IGNORED',
          confidence: 0.96,
          reason,
        });
        continue;
      }

      audioMap.set(rep.filename, rep);
      audioFilesMap[rep.filename] = file;
      audioRelPaths.set(rep.filename, relativePath);
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'AUDIO_MASTER',
        predictedRole: 'AUDIO_MASTER',
        confidence: 1,
        reason: `무손실 마스터 (${rep.sample_rate}Hz/${rep.bit_depth}bit)`,
      });
      continue;
    }

    if (/\.(jpg|jpeg|png)$/.test(low)) {
      const rep = await parseCoverImage(file);
      const cls = classifyImageFile(name, relativePath, rep.width, rep.height);
      imageCandidates.push({ file, relativePath, report: rep, classification: cls });
      continue;
    }

    if (low.endsWith('.xlsx') || low.endsWith('.docx')) {
      if (
        low.endsWith('.xlsx') &&
        /(작업시트|트랙정리|발매정리|크레딧정리|아티스트.*참고)/i.test(name) &&
        !/(유통|신청서|필수서류|계약서|양식)/i.test(name)
      ) {
        const xlsxText = await extractXlsxMemoText(file);
        if (xlsxText && xlsxText.trim()) {
          memoChunks.push(xlsxText);
          if (!memoFiles.includes(name)) memoFiles.push(name);
          pushClassified({
            id,
            filename: name,
            relativePath,
            role: 'ALBUM_MEMO',
            predictedRole: 'ALBUM_MEMO',
            confidence: 0.9,
            reason: 'Excel(.xlsx) 작업시트 텍스트 파싱',
            textContent: xlsxText,
          });
          continue;
        }
      }
      if (
        low.endsWith('.docx') &&
        /(보도자료|소개|메모|정리|프로필|바이오|발매정보)/i.test(name) &&
        !/(유통|신청서|필수서류|계약서|양식)/i.test(name)
      ) {
        const docText = await extractDocxMemoText(file);
        if (docText.trim()) {
          memoChunks.push(docText);
          if (!memoFiles.includes(name)) memoFiles.push(name);
          pushClassified({
            id,
            filename: name,
            relativePath,
            role: 'ALBUM_MEMO',
            predictedRole: 'ALBUM_MEMO',
            confidence: 0.9,
            reason: 'Word(.docx) 발매정보/보도자료 텍스트 파싱',
            textContent: docText,
          });
          continue;
        }
      }
      const b64 = await fileToBase64(file);
      const fmt: 'xlsx' | 'docx' = low.endsWith('.docx') ? 'docx' : 'xlsx';
      const heur = classifyTemplateFilenameHeuristic(name, relativePath);
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: heur.role,
        predictedRole: heur.role,
        confidence: 0.85,
        reason: heur.reason,
        base64: b64,
        format: fmt,
      });
      continue;
    }

    if (low.endsWith('.xls')) {
      const head = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      const isOle =
        head.length >= 4 &&
        head[0] === 0xd0 &&
        head[1] === 0xcf &&
        head[2] === 0x11 &&
        head[3] === 0xe0;
      if (isOle || head.includes(0)) {
        const reason = '끼리 안내: 구버전 .xls 파일이에요. 엑셀에서 .xlsx로 다시 저장해 주세요!';
        pushIgnored({ filename: name, reason });
        pushClassified({
          id,
          filename: name,
          relativePath,
          role: 'IGNORED',
          predictedRole: 'IGNORED',
          confidence: 1,
          reason,
        });
        continue;
      }
      const text = decodeTextBuffer(await file.arrayBuffer());
      const structured = csvToStructuredMemo(text);
      if (!structured) {
        const reason = '앨범/크레딧과 무관한 시트 제외';
        pushIgnored({ filename: name, reason });
        pushClassified({
          id,
          filename: name,
          relativePath,
          role: 'IGNORED',
          predictedRole: 'IGNORED',
          confidence: 0.95,
          reason,
        });
        continue;
      }
      memoChunks.push(structured);
      if (!memoFiles.includes(name)) memoFiles.push(name);
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'ALBUM_MEMO',
        predictedRole: 'ALBUM_MEMO',
        confidence: 0.9,
        reason: 'CSV 호환 .xls 발매 시트 텍스트 파싱',
        textContent: structured,
      });
      continue;
    }

    if (low.endsWith('.csv')) {
      const text = decodeTextBuffer(await file.arrayBuffer());
      const structured = csvToStructuredMemo(text);
      if (!structured) {
        const reason = '앨범/크레딧과 무관한 CSV 제외';
        pushIgnored({ filename: name, reason });
        pushClassified({
          id,
          filename: name,
          relativePath,
          role: 'IGNORED',
          predictedRole: 'IGNORED',
          confidence: 0.95,
          reason,
        });
        continue;
      }
      memoChunks.push(structured);
      if (!memoFiles.includes(name)) memoFiles.push(name);
      pushClassified({
        id,
        filename: name,
        relativePath,
        role: 'ALBUM_MEMO',
        predictedRole: 'ALBUM_MEMO',
        confidence: 0.9,
        reason: 'CSV 발매 시트 텍스트 파싱',
        textContent: structured,
      });
      continue;
    }

    if (low.endsWith('.txt') || low.endsWith('.md')) {
      const text = decodeTextBuffer(await file.arrayBuffer());
      textBuffer.push({ filename: name, relativePath, text });
      continue;
    }

    pushIgnored({ filename: name, reason: '미지원 파일 형식 제외' });
  }

  // Sort audio reports by track number in filename
  const audioReports = Array.from(audioMap.values()).sort((a, b) => {
    const ta = extractTrackInfoFromFilename(a.filename, 999).trackNo;
    const tb = extractTrackInfoFromFilename(b.filename, 999).trackNo;
    return ta - tb || a.filename.localeCompare(b.filename);
  });

  const audioTrackHints: InferredAudioTrack[] = audioReports.map((a, i) => {
    const info = extractTrackInfoFromFilename(a.filename, i + 1);
    return {
      trackNo: info.trackNo,
      title: info.title,
      durationStr: formatDuration(a.duration_sec),
      filename: a.filename,
      hasExplicitTrackNo: info.hasExplicitTrackNo,
      isInstrumental: info.isInstrumental,
    };
  });
  const audioTrackTitles = audioTrackHints.map((h) => h.title);

  // Pass 2a: Classify images cleanly (Cover vs Profile vs Sensitive Doc)
  let coverFile: File | null = existing?.coverFile ?? null;
  let coverReport: CoverArtQAReport | null = existing?.coverReport ?? null;
  const existingCoverScore =
    existing?.coverFile && existing?.coverReport
      ? classifyImageFile(
          existing.coverFile.name,
          existing.coverFile.name,
          existing.coverReport.width,
          existing.coverReport.height
        ).coverScore
      : -1;
  const coverPool = imageCandidates.filter(
    (x) => x.classification.role === 'COVER_ART'
  );
  coverPool.sort((a, b) => b.classification.coverScore - a.classification.coverScore);

  if (coverPool.length > 0) {
    const topCover = coverPool[0];
    const shouldReplaceExisting =
      !coverFile ||
      !coverReport ||
      topCover.classification.coverScore >= existingCoverScore;
    if (shouldReplaceExisting) {
      coverFile = topCover.file;
      coverReport = topCover.report;
      pushClassified({
        id: `${topCover.relativePath}::${topCover.file.size}`,
        filename: topCover.file.name,
        relativePath: topCover.relativePath,
        role: 'COVER_ART',
        predictedRole: 'COVER_ART',
        confidence: 0.96,
        reason: topCover.classification.reason,
      });
    } else {
      pushProfileFile(topCover.file);
      profileImageCount = profileImageFiles.length;
      pushClassified({
        id: `${topCover.relativePath}::${topCover.file.size}`,
        filename: topCover.file.name,
        relativePath: topCover.relativePath,
        role: 'PROFILE_IMAGE',
        predictedRole: 'PROFILE_IMAGE',
        confidence: 0.85,
        reason: `기존 고해상도 커버 유지 (${topCover.report.width}×${topCover.report.height}) — 보조 이미지 분류`,
      });
    }
    for (const extra of coverPool.slice(1)) {
      pushProfileFile(extra.file);
      profileImageCount = profileImageFiles.length;
      pushClassified({
        id: `${extra.relativePath}::${extra.file.size}`,
        filename: extra.file.name,
        relativePath: extra.relativePath,
        role: 'PROFILE_IMAGE',
        predictedRole: 'PROFILE_IMAGE',
        confidence: 0.85,
        reason: `대표 커버 외 정사각 이미지 (${extra.report.width}×${extra.report.height}) — 프로필 사진 분류`,
      });
    }
  }

  for (const img of imageCandidates) {
    if (img.classification.role === 'COVER_ART') continue;
    const id = `${img.relativePath}::${img.file.size}`;
    if (img.classification.role === 'PROFILE_IMAGE') {
      pushProfileFile(img.file);
      profileImageCount = profileImageFiles.length;
    } else if (img.classification.role === 'SENSITIVE_DOC') {
      sensitiveDocs.push(img.file.name);
    } else {
      pushIgnored({
        filename: img.file.name,
        reason: img.classification.reason,
      });
    }
    pushClassified({
      id,
      filename: img.file.name,
      relativePath: img.relativePath,
      role: img.classification.role,
      predictedRole: img.classification.role,
      confidence: 0.9,
      reason: img.classification.reason,
    });
  }

  // Pass 2b: Classify text files using feature-vector scorer + audio title matching
  for (const item of textBuffer) {
    const res = classifyTextFile(
      item.filename,
      item.relativePath,
      item.text,
      audioTrackTitles
    );
    const id = `${item.relativePath}::${item.text.length}`;
    if (res.role === 'LYRICS') {
      lyricsFiles[item.filename] = item.text;
    } else if (res.role === 'ARTIST_BIO') {
      if (!artistBioText.includes(item.text.trim())) {
        artistBioText = artistBioText
          ? `${artistBioText}\n\n${item.text.trim()}`
          : item.text.trim();
      }
    } else if (res.role === 'ALBUM_MEMO') {
      if (!memoChunks.some((m) => m.trim() === item.text.trim())) {
        memoChunks.push(item.text);
      }
      if (!memoFiles.includes(item.filename)) memoFiles.push(item.filename);
    } else {
      pushIgnored({ filename: item.filename, reason: res.reason });
    }
    pushClassified({
      id,
      filename: item.filename,
      relativePath: item.relativePath,
      role: res.role,
      predictedRole: res.role,
      confidence: res.confidence,
      reason: res.reason,
      features: res.features as unknown as Record<string, number>,
      textContent: item.text,
    });
  }

  // Infer artist & album title from root folder name (e.g. "낯선유통사_테스트_루나(LUNA)")
  let inferredArtist = '';
  let inferredArtistEn = '';
  let inferredAlbumTitle = '';
  if (rootFolderName) {
    const cleanFolder = rootFolderName.replace(/^\d+\.\s*/, '').trim();
    const parArtistMatch = cleanFolder.match(/([가-힣A-Za-z0-9]+)\s*\(([A-Za-z][A-Za-z0-9\s.&'\-]{1,})\)/);
    if (parArtistMatch) {
      inferredArtist = parArtistMatch[1].trim();
      inferredArtistEn = parArtistMatch[2].trim();
    }
    if (cleanFolder.includes(' - ')) {
      const [aPart, tPart] = cleanFolder.split(' - ', 2);
      inferredArtist = inferredArtist || aPart.trim();
      inferredAlbumTitle = tPart.trim();
    } else {
      inferredAlbumTitle = cleanFolder;
    }
  }

  // Detect duplicate master audio candidates (e.g. v2 vs final vs 진짜최종)
  const duplicateAudioGroups: DuplicateAudioGroup[] = [];
  if (audioReports.length > 1) {
    const normalizeAudioKey = (fname: string) => {
      const noExt = fname
        .replace(/\.(wav|flac)$/i, '')
        .replace(KKIRI_STUDIO_SUFFIX_RE, '');
      const hasInst =
        /[\(\[]\s*(?:inst(?:rumental)?)\s*[\)\]]|(?:^|[\s_\-])(?:inst(?:rumental)?)(?=$|[\s_\-])|인스트|반주/i.test(
          noExt
        );
      const trackNoMatch = noExt.match(/^\s*(?:트랙|track|no\.?)?\s*0?(\d{1,2})(?:\s*(?:번|트랙)?[.\s_\-])/i);
      const explicitTrackNo = trackNoMatch ? Number(trackNoMatch[1]) : null;
      let base = noExt
        .replace(/^\s*(?:트랙|track|no\.?)?\s*0?\d{1,2}(?:\s*(?:번|트랙)?[.\s_\-])+/i, '')
        .replace(
          /[\(\[]\s*(?:진짜최종|최종본?|최종|완본|마스터|수정본?|재수정|가이드|러프|데모|final|master(?:ed)?|mix(?:ed)?|rough|demo|edit|ver\d+|v\d+)\s*[\)\]]/gi,
          ''
        )
        .replace(
          /(?:^|[\s_\-])(?:진짜최종|최종본?|최종|완본|마스터|수정본?|재수정|가이드|러프|데모|final|master(?:ed)?|mix(?:ed)?|rough|demo|edit|ver\d+|v\d+)(?=$|[\s_\-])/gi,
          ''
        )
        .replace(/[^0-9a-z가-힣]+/gi, '')
        .toLowerCase();
      return { base, hasInst, explicitTrackNo };
    };

    const groupedByKey = new Map<string, AudioFileQAReport[]>();
    for (const rep of audioReports) {
      if (!audioFilesMap[rep.filename]) continue;
      const { base, hasInst, explicitTrackNo } = normalizeAudioKey(rep.filename);
      const key =
        base.length >= 2
          ? `title::${base}::${hasInst ? 'inst' : 'voc'}`
          : explicitTrackNo !== null
            ? `tno::${explicitTrackNo}::${hasInst ? 'inst' : 'voc'}`
            : `unique::${rep.filename}`;
      const list = groupedByKey.get(key) || [];
      list.push(rep);
      groupedByKey.set(key, list);
    }

    // Also merge pairs sharing same explicitTrackNo + inst polarity when neither matched by title yet
    const byTrackNo = new Map<string, AudioFileQAReport[]>();
    for (const rep of audioReports) {
      if (!audioFilesMap[rep.filename]) continue;
      const { hasInst, explicitTrackNo } = normalizeAudioKey(rep.filename);
      if (explicitTrackNo === null) continue;
      const tkey = `tno::${explicitTrackNo}::${hasInst ? 'inst' : 'voc'}`;
      const list = byTrackNo.get(tkey) || [];
      list.push(rep);
      byTrackNo.set(tkey, list);
    }

    const candidateClusters: Array<{ id: string; reports: AudioFileQAReport[] }> = [];
    const seenFilenames = new Set<string>();
    for (const [k, reps] of groupedByKey.entries()) {
      if (reps.length > 1) {
        candidateClusters.push({ id: k, reports: reps });
        for (const r of reps) seenFilenames.add(r.filename);
      }
    }
    for (const [k, reps] of byTrackNo.entries()) {
      if (reps.length > 1 && !reps.every((r) => seenFilenames.has(r.filename))) {
        candidateClusters.push({ id: k, reports: reps });
      }
    }

    for (const cluster of candidateClusters) {
      const candidates: DuplicateAudioCandidate[] = cluster.reports.map((rep) => {
        const f = audioFilesMap[rep.filename];
        const low = rep.filename.toLowerCase();
        const badges: string[] = [];
        let score = 0;

        if (rep.status === 'PASS') {
          score += 30;
          badges.push('규격 PASS');
        }
        if (rep.bit_depth >= 24 && rep.format_tag !== 3) {
          score += 15;
          badges.push('24bit');
        }
        if (/진짜최종|최종|final|master/i.test(low)) {
          score += 20;
          badges.push('최종 키워드');
        }
        if (/rough|demo|가이드|러프|v1\b/i.test(low)) {
          score -= 18;
        }
        const lm = f?.lastModified || 0;
        return {
          file: f,
          filename: rep.filename,
          relativePath: audioRelPaths.get(rep.filename) || rep.filename,
          report: rep,
          lastModified: lm,
          score,
          badges,
        };
      });

      // Bonus for newest lastModified
      const maxLm = Math.max(...candidates.map((c) => c.lastModified));
      for (const c of candidates) {
        if (c.lastModified > 0 && c.lastModified === maxLm) {
          c.score += 15;
          if (!c.badges.includes('최신 수정')) c.badges.unshift('최신 수정');
        }
      }
      candidates.sort((a, b) => b.score - a.score || b.lastModified - a.lastModified);

      const firstInfo = extractTrackInfoFromFilename(candidates[0].filename, 1);
      duplicateAudioGroups.push({
        id: cluster.id,
        trackLabel: firstInfo.title || candidates[0].filename,
        candidates,
        recommendedFilename: candidates[0].filename,
      });
    }
  }

  let memoText = memoChunks.join('\n\n').trim();
  if (!memoText && audioTrackHints.length > 0) {
    const lines: string[] = [];
    if (inferredAlbumTitle) lines.push(`앨범명: ${inferredAlbumTitle}`);
    if (inferredArtist) lines.push(`아티스트: ${inferredArtist}`);
    lines.push('크레딧:');
    for (const h of audioTrackHints) {
      lines.push(`${h.trackNo}. ${h.title}`);
    }
    memoText = lines.join('\n');
  }

  const classifiedFiles = Array.from(classifiedMap.values());
  const ignoredFiles = Array.from(ignoredMap.values());
  const activeTargets: DetectedTemplateItem[] = classifiedFiles
    .filter((f) => Boolean(f.base64) && f.role === 'TARGET_TEMPLATE')
    .map((f) => ({
      filename: f.filename,
      relativePath: f.relativePath,
      base64: f.base64!,
      format: f.format || 'xlsx',
      role: 'TARGET_TEMPLATE' as const,
      reason: f.reason,
    }));
  const firstTarget = activeTargets[0] ?? null;

  return {
    rootFolderName,
    audioReports,
    audioFilesMap,
    duplicateAudioGroups,
    audioTrackHints,
    coverFile,
    coverReport,
    memoText,
    memoFiles,
    lyricsFiles,
    artistBioText,
    profileImageFiles,
    profileImageCount,
    sensitiveDocs,
    detectedTemplate: firstTarget
      ? { base64: firstTarget.base64, filename: firstTarget.filename }
      : null,
    detectedTemplates: activeTargets,
    classifiedFiles,
    ignoredFiles,
    inferredArtist,
    inferredArtistEn,
    inferredAlbumTitle,
  };
}
