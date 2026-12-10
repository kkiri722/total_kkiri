export interface GuidedTrack {
  track_no: number;
  title: string;
  featuring: string;
  lyricist: string;
  composer: string;
  arranger: string;
  is_title_track: boolean;
  is_explicit: boolean;
  is_instrumental: boolean;
  lyrics: string;
}

export interface GuidedFormState {
  album_title: string;
  artist: string;
  album_type: '싱글' | '미니' | '정규';
  release_date: string;
  release_time: '12:00' | '18:00' | '00:00';
  genre: string;
  label: string;
  description: string;
  tracks: GuidedTrack[];
}

export function createEmptyGuidedForm(): GuidedFormState {
  return {
    album_title: '',
    artist: '',
    album_type: '싱글',
    release_date: '',
    release_time: '12:00',
    genre: '랩·힙합',
    label: '',
    description: '',
    tracks: [
      {
        track_no: 1,
        title: '',
        featuring: '',
        lyricist: '',
        composer: '',
        arranger: '',
        is_title_track: true,
        is_explicit: false,
        is_instrumental: false,
        lyrics: '',
      },
    ],
  };
}

export function guidedFormToMemoAndLyrics(form: GuidedFormState): {
  rawMemo: string;
  lyricsFiles: Record<string, string>;
} {
  const lines: string[] = [];
  if (form.album_title.trim()) lines.push(`앨범명: ${form.album_title.trim()}`);
  if (form.artist.trim()) lines.push(`아티스트: ${form.artist.trim()}`);
  lines.push(`앨범타입: ${form.album_type}`);
  if (form.release_date.trim()) {
    lines.push(`발매일: ${form.release_date.trim()} ${form.release_time}`.trim());
  }
  if (form.genre.trim()) lines.push(`장르: ${form.genre.trim()}`);
  if (form.label.trim()) lines.push(`레이블: ${form.label.trim()}`);

  const allNotExplicit = form.tracks.every((t) => !t.is_explicit);
  if (allNotExplicit && form.tracks.length > 0) {
    lines.push('19금 아님');
  }

  if (form.description.trim()) {
    lines.push('');
    lines.push('앨범 소개:');
    lines.push(form.description.trim());
  }

  const lyricsFiles: Record<string, string> = {};
  const validTracks = form.tracks.filter(
    (t) => t.title.trim() || t.lyricist.trim() || t.composer.trim() || t.lyrics.trim()
  );

  if (validTracks.length > 0) {
    lines.push('');
    lines.push('크레딧:');
    for (const tr of validTracks) {
      const baseTitle = tr.title.trim() || `Track ${tr.track_no}`;
      const featSuffix = tr.featuring.trim() ? ` (feat. ${tr.featuring.trim()})` : '';
      lines.push(`${tr.track_no}. ${baseTitle}${featSuffix}`);
      if (tr.composer.trim() && tr.composer.trim() === tr.arranger.trim()) {
        lines.push(`Prod by ${tr.composer.trim()}`);
      } else {
        if (tr.composer.trim()) lines.push(`Composed by ${tr.composer.trim()}`);
        if (tr.arranger.trim()) lines.push(`Arranged by ${tr.arranger.trim()}`);
      }
      if (!tr.is_instrumental && tr.lyricist.trim()) {
        lines.push(`Written by ${tr.lyricist.trim()}`);
      }
      lines.push('');

      if (tr.is_instrumental) {
        lyricsFiles[`${tr.track_no}. ${baseTitle} 가사.txt`] = '(가사 없음)';
      } else if (tr.lyrics.trim()) {
        lyricsFiles[`${tr.track_no}. ${baseTitle} 가사.txt`] = tr.lyrics.trim();
      }
    }
  }

  return {
    rawMemo: lines.join('\n').trim(),
    lyricsFiles,
  };
}

export function memoAndLyricsToGuidedForm(
  rawMemo: string,
  lyricsFiles: Record<string, string>
): GuidedFormState {
  const form = createEmptyGuidedForm();
  if (!rawMemo.trim()) return form;

  const kv = (re: RegExp) => rawMemo.match(re)?.[1]?.trim() || '';
  const albTitle = kv(/^[ \t]*(?:앨범명|음반명|album)[ \t]*[:：][ \t]*([^\n/]+)/im);
  const artist = kv(/^[ \t]*(?:아티스트명?|가수명?|artist)[ \t]*[:：][ \t]*([^\n/]+)/im);
  const label = kv(/^[ \t]*(?:레이블명?|기획사명?|제작사|label)[ \t]*[:：][ \t]*([^\n/]+)/im);
  const genre = kv(/^[ \t]*(?:장르|genre)[ \t]*[:：][ \t]*([^\n/]+)/im);
  const relType = kv(/^[ \t]*(?:앨범\s*타입|앨범\s*유형|형태)[ \t]*[:：][ \t]*([^\n/]+)/im);
  const relDateRaw = kv(/^[ \t]*(?:발매일|발매\s*예정일?|출시일)[ \t]*[:：]?[ \t]*([^\n/]+)/im);

  if (albTitle) {
    form.album_title = albTitle;
  } else if (rawMemo.includes('앨범 소개') || rawMemo.includes('크레딧')) {
    const firstLine = rawMemo.trim().split('\n')[0]?.trim() || '';
    form.album_title = firstLine.replace(/\s*\([가-힣\s]+\)\s*$/, '').trim();
  }
  if (artist) form.artist = artist;
  if (label) form.label = label;
  if (genre) form.genre = genre;
  if (relType.includes('미니') || relType.toUpperCase() === 'EP') form.album_type = '미니';
  else if (relType.includes('정규')) form.album_type = '정규';
  else if (relType.includes('싱글')) form.album_type = '싱글';

  const dMatch = relDateRaw.match(/(\d{4}-\d{2}-\d{2})/);
  if (dMatch) form.release_date = dMatch[1];
  const tMatch = relDateRaw.match(/(12:00|18:00|00:00)/);
  if (tMatch) form.release_time = tMatch[1] as '12:00' | '18:00' | '00:00';

  const descMatch = rawMemo.match(/앨범\s*소개\s*[:：]\s*\n([\s\S]*?)(?=\n\s*크레딧\s*[:：]|$)/);
  if (descMatch) {
    form.description = descMatch[1].trim();
  }

  // Parse numbered tracks from credit section or kakao style
  const credMatch = rawMemo.match(/크레딧\s*[:：]?\s*\n([\s\S]*)$/);
  const searchArea = credMatch ? credMatch[1] : rawMemo;
  const trackMatches = [...searchArea.matchAll(/^(\d+)(?:\.|번\s*트랙)\s+([^\n]+)/gm)];

  if (trackMatches.length > 0) {
    const parsedTracks: GuidedTrack[] = trackMatches.map((m, idx) => {
      const tno = Number(m[1]);
      const fullLine = m[2].trim();
      const start = m.index ?? 0;
      const end = trackMatches[idx + 1]?.index ?? searchArea.length;
      const block = searchArea.slice(start, end);

      let titleClean = fullLine;
      let featuring = '';
      const featM = fullLine.match(/[\(\[]\s*(?:feat\.?|ft\.?|피처링)\s*([^\)\]]+)[\)\]]/i);
      if (featM) {
        featuring = featM[1].trim();
        titleClean = fullLine.replace(featM[0], '').trim();
      }

      const prod = block.match(/^(?:Prod(?:uced)?\s+by)\s+([^\n]+)/im)?.[1]?.trim() || '';
      const comp = block.match(/^(?:Composed\s+by)\s+([^\n]+)/im)?.[1]?.trim() || prod;
      const arr = block.match(/^(?:Arranged\s+by)\s+([^\n]+)/im)?.[1]?.trim() || prod;
      const writ = block.match(/^(?:Written|Lyrics)\s+by\s+([^\n]+)/im)?.[1]?.trim() || '';
      const kakaoLyr = block.match(/작사\s*[:：]?\s*([^\n,/]+)/)?.[1]?.trim() || '';
      const kakaoCmp = block.match(/작곡\s*[:：]?\s*([^\n,/]+)/)?.[1]?.trim() || '';
      const kakaoArr = block.match(/편곡\s*[:：]?\s*([^\n,/]+)/)?.[1]?.trim() || '';

      const lyricKey = Object.keys(lyricsFiles).find(
        (k) => k.startsWith(`${tno}.`) || k.toLowerCase().includes(titleClean.toLowerCase())
      );
      const lyrContent = lyricKey ? lyricsFiles[lyricKey] : '';
      const isInst = lyrContent.includes('가사 없음');

      return {
        track_no: tno,
        title: titleClean,
        featuring,
        lyricist: writ || kakaoLyr,
        composer: comp || kakaoCmp,
        arranger: arr || kakaoArr,
        is_title_track: idx === 0,
        is_explicit: false,
        is_instrumental: isInst,
        lyrics: isInst ? '' : lyrContent,
      };
    });

    form.tracks = parsedTracks;
    if (parsedTracks.length >= 7) form.album_type = '정규';
    else if (parsedTracks.length >= 4) form.album_type = '미니';
  }

  return form;
}

export function detectMemoFields(
  rawMemo: string,
  lyricsFiles: Record<string, string>
): {
  hasAlbumTitle: boolean;
  hasArtist: boolean;
  hasDate: boolean;
  hasTracks: boolean;
  hasDescription: boolean;
  hasLyrics: boolean;
} {
  return {
    hasAlbumTitle:
      /(?:앨범명|음반명|album)\s*[:：]/i.test(rawMemo) ||
      (rawMemo.includes('앨범 소개') && rawMemo.trim().length > 0),
    hasArtist: /(?:아티스트명?|가수명?|artist)\s*[:：]/i.test(rawMemo),
    hasDate: /(?:발매일|발매\s*예정|출시일|\d{4}-\d{2}-\d{2}|\d{1,2}월\s*\d{1,2}일)/.test(
      rawMemo
    ),
    hasTracks: /(?:^|\n)\s*\d+(?:\.|번\s*트랙)\s+\S+/m.test(rawMemo),
    hasDescription: /앨범\s*소개\s*[:：]/.test(rawMemo),
    hasLyrics: Object.keys(lyricsFiles).length > 0,
  };
}

function decodeTextBuffer(buf: ArrayBuffer): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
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

function csvToStructuredMemo(csvText: string): string {
  const rows = parseCsvRows(csvText.replace(/^\uFEFF/, ''));
  if (rows.length < 2) return csvText;

  const headers = rows[0].map((h) => h.toLowerCase());
  const findCol = (candidates: string[]) =>
    headers.findIndex((h) => candidates.some((c) => h.includes(c)));

  const iAlbum = findCol(['앨범명', 'album']);
  const iArtist = findCol(['앨범 아티스트', '아티스트', 'album artist', 'artist']);
  const iType = findCol(['타입', '유형', 'type']);
  const iDate = findCol(['발매일', 'release date', 'date']);
  const iLabel = findCol(['레이블', '기획사', 'label']);
  const iGenre = findCol(['장르', 'genre']);
  const iTrackNo = findCol(['트랙번호', 'track#', 'track no', '번호']);
  const iTrackTitle = findCol(['트랙명', '곡명', 'track title', 'title']);
  const iFeat = findCol(['피처링', 'featured']);
  const iLyricist = findCol(['작사', 'lyricist']);
  const iComposer = findCol(['작곡', 'composer']);
  const iArranger = findCol(['편곡', 'arranger']);

  const first = rows[1];
  const out: string[] = [];
  if (iAlbum >= 0 && first[iAlbum]) out.push(`앨범명: ${first[iAlbum]}`);
  if (iArtist >= 0 && first[iArtist]) out.push(`아티스트: ${first[iArtist]}`);
  if (iType >= 0 && first[iType]) out.push(`앨범타입: ${first[iType]}`);
  if (iDate >= 0 && first[iDate]) out.push(`발매일: ${first[iDate]}`);
  if (iLabel >= 0 && first[iLabel]) out.push(`레이블: ${first[iLabel]}`);
  if (iGenre >= 0 && first[iGenre]) out.push(`장르: ${first[iGenre]}`);

  out.push('');
  out.push('크레딧:');
  rows.slice(1).forEach((r, idx) => {
    const tno = (iTrackNo >= 0 && r[iTrackNo]) || String(idx + 1);
    const title = (iTrackTitle >= 0 && r[iTrackTitle]) || `Track ${tno}`;
    const feat = iFeat >= 0 && r[iFeat] ? ` (feat. ${r[iFeat]})` : '';
    out.push(`${tno}. ${title}${feat}`);
    if (iComposer >= 0 && r[iComposer]) out.push(`Composed by ${r[iComposer]}`);
    if (iArranger >= 0 && r[iArranger]) out.push(`Arranged by ${r[iArranger]}`);
    if (iLyricist >= 0 && r[iLyricist]) out.push(`Written by ${r[iLyricist]}`);
    out.push('');
  });

  return out.join('\n').trim();
}

export async function parseDroppedTextOrCsvFiles(
  files: FileList | File[],
  existingLyrics: Record<string, string>
): Promise<{
  nextMemo?: string;
  nextLyrics: Record<string, string>;
  summaryMsg: string;
}> {
  const nextLyrics = { ...existingLyrics };
  let nextMemo: string | undefined;
  let lyricsAdded = 0;
  let memoName = '';

  for (const file of Array.from(files)) {
    const lower = file.name.toLowerCase();
    const buf = await file.arrayBuffer();
    const content = decodeTextBuffer(buf);

    if (lower.endsWith('.csv')) {
      nextMemo = csvToStructuredMemo(content);
      memoName = file.name;
    } else if (lower.endsWith('.txt') || lower.endsWith('.md')) {
      const looksLikeLyrics =
        /^\s*\d+\.\s*/.test(file.name) ||
        /가사|lyrics/i.test(file.name) ||
        (content.includes('가사 없음') && !content.includes('크레딧:'));
      if (looksLikeLyrics) {
        nextLyrics[file.name] = content;
        lyricsAdded++;
      } else {
        nextMemo = content;
        memoName = file.name;
      }
    }
  }

  const parts: string[] = [];
  if (memoName) parts.push(`메모/시트 파일(${memoName}) 불러옴`);
  if (lyricsAdded > 0) parts.push(`가사 파일 ${lyricsAdded}개 첨부됨`);

  return {
    nextMemo,
    nextLyrics,
    summaryMsg: parts.join(' · ') || '지원되는 .txt / .csv 파일이 없습니다.',
  };
}
