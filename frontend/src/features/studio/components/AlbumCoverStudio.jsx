import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';
import { getFreshAccessToken } from '../supabaseClient';
import { resolveApiUrl } from '../../release/api/client';
import { useHubEconomy } from '../../../shared/economy/HubEconomyContext';
import { useRegisterWorkGuard } from '../../../shared/guard/WorkGuardContext';
import { useStudioPipeline } from '../../../shared/pipeline/StudioPipelineContext';
import { trackFunnel } from '../../../shared/analytics/ga4';
import ShellConfirmModal from './ShellConfirmModal';
import {
  KkiriBusyBanner,
  KKIRI_BUSY_MSG,
  isKkiriBusyError,
} from '../../../shared/components/KkiriBusyBanner';

const API_BASE_URL =
  import.meta.env.VITE_COVER_API_URL ||
  import.meta.env.VITE_API_URL ||
  'https://kkiri722-kkiri722-hit-backend.hf.space';
const PAYWALL_ENABLED = String(import.meta.env.VITE_ENABLE_PAYWALL).toLowerCase() === 'true';

const ART_STYLES = [
  {
    id: 'auto',
    label: 'AI 자동 디렉팅',
    desc: '16,004곡 차트 색감과 곡 DNA를 분석해 실사·3D·일러스트 중 최적 화풍을 자동 결정',
  },
  { id: 'analog_film', label: '필름 실사', desc: '35mm 아날로그 사진 질감' },
  { id: 'y2k_chrome', label: '3D 크롬 · 오브제', desc: '유리·메탈 스튜디오 입체감' },
  { id: 'emotional_anime', label: '감성 일러스트', desc: '수채·애니 시네마 화풍' },
  { id: 'minimal_typo', label: '미니멀 여백', desc: '갤러리 오브제 · 여백 구도' },
  { id: 'dark_cyberpunk', label: '시네마 네온', desc: '어두운 야경 · 네온 림라이트' },
];

const ART_STYLES_EN = [
  {
    id: 'auto',
    label: 'AI Auto Direction',
    desc: 'Auto-selects the best visual medium (photo, 3D, or illustration) from chart trends & track DNA',
  },
  { id: 'analog_film', label: '35mm Film Photo', desc: 'Authentic analog film grain' },
  { id: 'y2k_chrome', label: '3D Chrome / Object', desc: 'Glass & liquid-metal studio' },
  { id: 'emotional_anime', label: 'Dreamy Illustration', desc: 'Painterly cinema anime' },
  { id: 'minimal_typo', label: 'Minimal Gallery', desc: 'Sculpted subject & clean space' },
  { id: 'dark_cyberpunk', label: 'Cinematic Neon', desc: 'Moody night & neon rim light' },
];

const COVER_SAMPLE_IMAGES = {
  auto: {
    src: '/assets/studio/cover-samples/auto.webp',
    gradient: 'radial-gradient(circle at 30% 25%, rgba(30,215,96,0.34), transparent 58%), radial-gradient(circle at 78% 72%, rgba(244,114,182,0.22), transparent 55%), linear-gradient(145deg, #101815 0%, #0d0d12 65%, #16101b 100%)',
    shortKo: '차트 트렌드 자동',
    shortEn: 'Chart Auto',
  },
  analog_film: {
    src: '/assets/studio/cover-samples/analog_film.webp',
    gradient: 'radial-gradient(circle at 72% 28%, rgba(251,191,36,0.30), transparent 55%), linear-gradient(145deg, #241b13 0%, #12100e 65%, #1c1510 100%)',
    shortKo: '35mm 필름 그레인',
    shortEn: '35mm Film Grain',
  },
  y2k_chrome: {
    src: '/assets/studio/cover-samples/y2k_chrome.webp',
    gradient: 'radial-gradient(circle at 35% 30%, rgba(226,232,240,0.28), transparent 50%), radial-gradient(circle at 75% 75%, rgba(56,189,248,0.24), transparent 55%), linear-gradient(145deg, #161922 0%, #0c0d12 68%, #101a22 100%)',
    shortKo: '메탈 · 유리 오브제',
    shortEn: 'Liquid Chrome',
  },
  emotional_anime: {
    src: '/assets/studio/cover-samples/emotional_anime.webp',
    gradient: 'radial-gradient(circle at 50% 24%, rgba(244,114,182,0.26), transparent 56%), radial-gradient(circle at 25% 80%, rgba(99,102,241,0.26), transparent 58%), linear-gradient(145deg, #1b1428 0%, #10111a 65%, #1d1524 100%)',
    shortKo: '시네마 일러스트',
    shortEn: 'Cinema Anime',
  },
  minimal_typo: {
    src: '/assets/studio/cover-samples/minimal_typo.webp',
    gradient: 'radial-gradient(circle at 65% 22%, rgba(244,244,245,0.18), transparent 48%), linear-gradient(145deg, #1c1c20 0%, #0e0e11 72%, #151518 100%)',
    shortKo: '갤러리 여백 구도',
    shortEn: 'Gallery Minimal',
  },
  dark_cyberpunk: {
    src: '/assets/studio/cover-samples/dark_cyberpunk.webp',
    gradient: 'radial-gradient(circle at 28% 35%, rgba(34,211,238,0.28), transparent 52%), radial-gradient(circle at 76% 70%, rgba(16,185,129,0.24), transparent 52%), linear-gradient(145deg, #0b161b 0%, #09090d 65%, #0d1a16 100%)',
    shortKo: '야경 네온 림라이트',
    shortEn: 'Neon Night',
  },
};

const COVER_COMPOSITIONS_KO = [
  { id: 'auto', label: '자동 구도' },
  { id: 'center_object', label: '중앙 오브제' },
  { id: 'wide_scene', label: '공간 · 풍경' },
  { id: 'macro_detail', label: '클로즈업' },
  { id: 'minimal_space', label: '미니멀 여백' },
];

const COVER_COMPOSITIONS_EN = [
  { id: 'auto', label: 'Auto' },
  { id: 'center_object', label: 'Center Icon' },
  { id: 'wide_scene', label: 'Wide Scene' },
  { id: 'macro_detail', label: 'Macro Detail' },
  { id: 'minimal_space', label: 'Minimal Space' },
];

const PROMPT_STRENGTH_OPTIONS_KO = [
  {
    id: 'artistic',
    short: '약 · 아트 해석',
    badge: '추천',
    desc: "'컵' 같은 짧은 단어도 단독 제품사진이 아니라, 곡 무드·조명·공간 속에 녹인 앨범 아트워크로 재해석해요.",
  },
  {
    id: 'balanced',
    short: '중 · 균형',
    badge: '',
    desc: '입력한 대상을 중심 피사체로 분명하게 살리면서 시네마틱한 배경과 조명 무드를 함께 구성해요.',
  },
  {
    id: 'strict',
    short: '강 · 그대로',
    badge: '',
    desc: '직접 길게 적은 장면·소품·조명 설명을 AI 임의 변형 없이 최우선으로 충실히 반영해요.',
  },
];

const PROMPT_STRENGTH_OPTIONS_EN = [
  {
    id: 'artistic',
    short: 'Soft · Artistic',
    badge: 'REC',
    desc: 'Weaves even a single word like "cup" into atmospheric album-cover lighting & space instead of a plain product shot.',
  },
  {
    id: 'balanced',
    short: 'Mid · Balanced',
    badge: '',
    desc: 'Keeps your subject clearly recognizable while adding cinematic album-jacket mood and lighting.',
  },
  {
    id: 'strict',
    short: 'High · Strict',
    badge: '',
    desc: 'Follows your detailed scene description closely with minimal artistic deviation.',
  },
];

const SCENE_PRESETS_KO = [
  {
    label: '실버 크롬 하트·유리 오브제',
    prompt: '어두운 스튜디오 공간에 떠 있는 액체 실버 크롬 하트와 투명 유리 구슬, 프리즘 빛 반사',
  },
  {
    label: '창가 LP 턴테이블·오후 햇살',
    prompt: '따뜻한 오후 햇살이 스며드는 창가 원목 테이블 위의 빈티지 LP 턴테이블과 헤드폰',
  },
  {
    label: '빗방울 차창·도심 네온 야경',
    prompt: '빗방울이 맺힌 어두운 차창 너머로 흐릿하게 번지는 도심 네온사인 야경과 보케 빛망울',
  },
  {
    label: '노을 해변·잔잔한 파도',
    prompt: '핑크빛과 오렌지빛 노을이 내려앉은 고요한 바닷가 수평선과 반짝이는 파도 물결',
  },
  {
    label: '새벽 골목·가로등과 젖은 도로',
    prompt: '안개 낀 새벽 한적한 골목길, 따뜻한 주황빛 가로등 불빛이 반사되는 비 젖은 아스팔트',
  },
  {
    label: '어쿠스틱 기타·창가 들꽃',
    prompt: '하얀 커튼 사이로 햇빛이 드는 방 한쪽, 벽에 기댄 어쿠스틱 기타와 유리병 속 들꽃',
  },
  {
    label: '거대한 보름달·보라빛 구름',
    prompt: '깊은 밤하늘 거대한 보름달 아래 은빛 구름과 별빛이 흐르는 몽환적인 하늘 풍경',
  },
  {
    label: '투명 카세트·네온 빛줄기',
    prompt: '젖은 검은 유리판 위에 놓인 투명 크리스탈 카세트테이프와 시안·마젠타 네온 빛줄기',
  },
];

const SCENE_PRESETS_EN = [
  {
    label: 'Chrome Heart & Glass Orbs',
    prompt: 'Liquid silver chrome heart and clear glass orbs floating in a dark studio with prism light reflections',
  },
  {
    label: 'Sunlit Vinyl Turntable',
    prompt: 'Vintage vinyl turntable and studio headphones on a warm oak table bathed in afternoon window sunlight',
  },
  {
    label: 'Rain-Streaked Neon Window',
    prompt: 'Raindrop-covered dark car window overlooking blurred midnight city neon lights and bokeh',
  },
  {
    label: 'Pastel Sunset Shoreline',
    prompt: 'Calm ocean horizon and shimmering ripples beneath a soft pink and amber sunset sky',
  },
  {
    label: 'Foggy Midnight Streetlight',
    prompt: 'Misty empty dawn alley with warm amber streetlight reflections across wet asphalt',
  },
  {
    label: 'Acoustic Guitar & Wildflowers',
    prompt: 'Acoustic guitar leaning against a sunlit white wall beside wildflowers in a clear glass vase',
  },
  {
    label: 'Giant Full Moon & Clouds',
    prompt: 'Dreamy deep night sky with a luminous giant full moon framed by silver-violet drifting clouds',
  },
  {
    label: 'Crystal Cassette & Neon',
    prompt: 'Transparent crystal cassette tape resting on wet black glass reflecting cyan and magenta neon beams',
  },
];

// 오프라인/로딩 전에도 즉시 보여줄 장르별 TF-IDF 시그니처 컬러 기본값 (16,004곡 DB 실측치)
const DEFAULT_GENRE_SIGNATURE = {
  'k-pop': { kr: ['#e156bb', '#5767a8', '#d7622f'], global: ['#db6882', '#48ba96', '#dd49b3'], n: 1083 },
  pop: { kr: ['#e35d8a', '#4f7bd9', '#f2a649'], global: ['#d95b78', '#4a89dc', '#e89b48'], n: 1746 },
  'hip-hop': { kr: ['#454623', '#a947bf', '#5fc5b6'], global: ['#5b362a', '#be6b51', '#2c4655'], n: 899 },
  'r-n-b': { kr: ['#56372b', '#68a9c3', '#5a74b4'], global: ['#593427', '#b97054', '#c8a669'], n: 1401 },
  'indie-pop': { kr: ['#7ba892', '#d48a6a', '#6b7eb8'], global: ['#6b9b8a', '#c97f62', '#5e72a8'], n: 1340 },
  edm: { kr: ['#273259', '#6db6ce', '#702550'], global: ['#c36347', '#223257', '#c4384d'], n: 3221 },
  rock: { kr: ['#93a92f', '#338fbf', '#1a4c5d'], global: ['#5a392e', '#c8ac61', '#5a222a'], n: 1507 },
  jazz: { kr: ['#8c6239', '#2b3a4a', '#d4a373'], global: ['#7c5229', '#1b2a3a', '#c49363'], n: 920 },
  acoustic: { kr: ['#c9ab67', '#cb8d6d', '#5b392a'], global: ['#573528', '#c9ac68', '#b87357'], n: 3147 },
  'singer-songwriter': { kr: ['#b8926a', '#6b7d8c', '#8c5a44'], global: ['#a8825a', '#5b6d7c', '#7c4a34'], n: 1480 },
};

const COVER_LOADING_STEPS = [
  '차트 음원 스펙 & 앨범 커버 빅데이터에서 시그니처 컬러를 추출하고 있어요...',
  'KKIRI가 당신의 음악 DNA에 딱 맞는 전용 물감을 팔레트에 짜서 섞고 있어요!',
  '캔버스 위에 마스터 앨범 아트워크 1장을 정성껏 그리고 있어요...',
  '조명과 색감 디테일을 다듬고 타이포그래피 각인을 선명하게 마무리하고 있어요!',
  '유통사 등록용 3000px급 마스터 화질로 코팅 중이에요! 거의 다 완성됐어요!',
];

const COVER_LOADING_STEPS_EN = [
  'Extracting signature chart palettes from chart audio & cover big data...',
  'Mixing custom pigments tuned specifically to your track’s sonic DNA...',
  'Painting your master album artwork on studio canvas...',
  'Refining lighting contrast and crisp release typography...',
  'Upscaling to 3000x3000 distributor-ready master quality...',
];

const GENRE_ALIAS = { indie: 'indie-pop' };
const VALID_GENRES = ['k-pop', 'pop', 'hip-hop', 'r-n-b', 'indie-pop', 'edm', 'rock', 'jazz', 'acoustic', 'singer-songwriter'];
const COVER_GENRE_OPTIONS = [
  { value: 'k-pop', ko: 'K-POP', en: 'K-POP' },
  { value: 'pop', ko: 'POP', en: 'POP' },
  { value: 'hip-hop', ko: '힙합 (Hip-Hop)', en: 'Hip-Hop' },
  { value: 'r-n-b', ko: 'R&B / 소울', en: 'R&B / Soul' },
  { value: 'acoustic', ko: '발라드 · 어쿠스틱', en: 'Ballad / Acoustic' },
  { value: 'indie-pop', ko: '인디팝', en: 'Indie Pop' },
  { value: 'edm', ko: 'EDM / 일렉트로닉', en: 'EDM / Electronic' },
  { value: 'rock', ko: '록 / 밴드', en: 'Rock / Band' },
  { value: 'jazz', ko: '재즈 (Jazz)', en: 'Jazz' },
  { value: 'singer-songwriter', ko: '싱어송라이터', en: 'Singer-Songwriter' },
];

const normGenre = (g) => {
  const k = String(g || 'pop').toLowerCase();
  const m = GENRE_ALIAS[k] || k;
  return VALID_GENRES.includes(m) ? m : 'pop';
};

export function stripKkiriExportSuffix(rawName) {
  return String(rawName || '')
    .replace(/\.[^.]+$/, '')
    .replace(/_KKIRI_(?:2TRACK_MIX|(?:POLISH|MIX|MASTER)(?:_[a-z0-9]+)?)$/i, '')
    .trim();
}

function buildTracksFromSources(analysisHistory = null) {
  const tracks = [];
  const seen = new Set();
  const push = (data, key) => {
    if (!data || typeof data !== 'object') return;
    const f = data.extracted_features || {};
    const name = data.file_name || `Track ${key}`;
    if (seen.has(name)) return;
    seen.add(name);
    tracks.push({
      key: String(key),
      name,
      genre: normGenre(data.detected_genre || data.genre),
      tempo: Number(f.tempo ?? 110),
      valence: Number(f.valence ?? 0.5),
      energy: Number(f.energy ?? 0.5),
      acousticness: Number(f.acousticness ?? 0.3),
    });
  };
  if (Array.isArray(analysisHistory)) {
    analysisHistory.forEach((h, i) => push(h?.data || h, h?.id ?? i));
    return tracks;
  }
  try {
    const last = JSON.parse(localStorage.getItem('anr_last_active_result') || 'null');
    if (last) push(last.data || last, 'last');
  } catch { /* ignore */ }
  try {
    const hist = JSON.parse(localStorage.getItem('anr_studio_history') || '[]');
    hist.forEach((h, i) => push(h.data, h.id ?? i));
  } catch { /* ignore */ }
  return tracks;
}

const loadImage = (src) =>
  new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });

const AI_COVER_NOTICE_SESSION_KEY = 'kkiri_ai_cover_notice_ack_v1';

// PNG CRC32 table & IPTC/XMP metadata injector (preserves DigitalSourceType=trainedAlgorithmicMedia on Canvas export)
let _crcTable = null;
function getCrcTable() {
  if (_crcTable) return _crcTable;
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  _crcTable = table;
  return table;
}

function crc32(bytes) {
  const table = getCrcTable();
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    c = table[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function buildAiCoverXmpPacket() {
  return (
    '<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?>' +
    '<x:xmpmeta xmlns:x="adobe:ns:meta/">' +
    '<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">' +
    '<rdf:Description rdf:about="" ' +
    'xmlns:Iptc4xmpExt="http://iptc.org/std/Iptc4xmpExt/2008-02-29/" ' +
    'xmlns:xmp="http://ns.adobe.com/xap/1.0/" ' +
    'xmlns:dc="http://purl.org/dc/elements/1.1/">' +
    '<Iptc4xmpExt:DigitalSourceType>http://cv.iptc.org/newscodes/digitalsourcetype/trainedAlgorithmicMedia</Iptc4xmpExt:DigitalSourceType>' +
    '<xmp:CreatorTool>KKIRI AI Album Cover Studio</xmp:CreatorTool>' +
    '<dc:description><rdf:Alt><rdf:li xml:lang="x-default">Generated with Generative AI (KKIRI AI)</rdf:li></rdf:Alt></dc:description>' +
    '</rdf:Description>' +
    '</rdf:RDF>' +
    '</x:xmpmeta>' +
    '<?xpacket end="w"?>'
  );
}

async function injectPngXmpMetadata(pngBlob) {
  try {
    const buf = new Uint8Array(await pngBlob.arrayBuffer());
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    if (buf.length < 33 || sig.some((b, i) => buf[i] !== b)) return pngBlob;
    // Ensure first chunk at offset 12..15 is IHDR (8B sig + 4B len + 4B 'IHDR' + 13B data + 4B CRC = 33)
    const isIhdr = buf[12] === 0x49 && buf[13] === 0x48 && buf[14] === 0x44 && buf[15] === 0x52;
    if (!isIhdr) return pngBlob;

    const enc = new TextEncoder();
    const keyword = enc.encode('XML:com.adobe.xmp');
    const xmpBytes = enc.encode(buildAiCoverXmpPacket());
    // iTXt payload: keyword + NUL + compFlag(0) + compMethod(0) + langTag(empty) + NUL + transKeyword(empty) + NUL + text
    const chunkData = new Uint8Array(keyword.length + 5 + xmpBytes.length);
    chunkData.set(keyword, 0);
    let pos = keyword.length;
    chunkData[pos++] = 0; // NUL after keyword
    chunkData[pos++] = 0; // compression flag = uncompressed
    chunkData[pos++] = 0; // compression method = 0
    chunkData[pos++] = 0; // empty language tag NUL
    chunkData[pos++] = 0; // empty translated keyword NUL
    chunkData.set(xmpBytes, pos);

    const typeAndData = new Uint8Array(4 + chunkData.length);
    typeAndData.set([0x69, 0x54, 0x58, 0x74], 0); // 'iTXt'
    typeAndData.set(chunkData, 4);

    const fullChunk = new Uint8Array(4 + typeAndData.length + 4);
    const dv = new DataView(fullChunk.buffer);
    dv.setUint32(0, chunkData.length, false);
    fullChunk.set(typeAndData, 4);
    dv.setUint32(4 + typeAndData.length, crc32(typeAndData), false);

    return new Blob([buf.subarray(0, 33), fullChunk, buf.subarray(33)], { type: 'image/png' });
  } catch {
    return pngBlob;
  }
}

const downloadCanvas = (canvas, filename, { embedAiXmp = true } = {}) => {
  canvas.toBlob(async (blob) => {
    if (!blob) return;
    const finalBlob = embedAiXmp ? await injectPngXmpMetadata(blob) : blob;
    const url = URL.createObjectURL(finalBlob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  }, 'image/png');
};

const TYPO_PRESETS = [
  { id: 'editorial', ko: '에디토리얼', en: 'Editorial' },
  { id: 'modern', ko: '모던 볼드', en: 'Modern Bold' },
  { id: 'minimal', ko: '미니멀 상단', en: 'Minimal Top' },
  { id: 'none', ko: '글자 끄기', en: 'Text Off' },
];

const FINISH_PRESETS = [
  { id: 'original', ko: '원본', en: 'Original' },
  { id: 'analog', ko: '아날로그 필름', en: 'Analog Film' },
  { id: 'cinematic', ko: '시네마틱', en: 'Cinematic' },
  { id: 'crisp', ko: '선명·글로시', en: 'Vivid Pop' },
];

let _cachedGrainTile = null;
function getGrainTileCanvas() {
  if (_cachedGrainTile) return _cachedGrainTile;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const gctx = c.getContext('2d');
  const imgData = gctx.createImageData(256, 256);
  const d = imgData.data;
  let seed = 1337;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = 96 + ((seed >>> 24) & 0x3f); // 96..159 neutral luminance noise
    d[i] = v;
    d[i + 1] = v;
    d[i + 2] = v;
    d[i + 3] = 255;
  }
  gctx.putImageData(imgData, 0, 0);
  _cachedGrainTile = c;
  return c;
}

function wrapCanvasLines(ctx, text, maxWidth, maxLines = 2) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (ctx.measureText(clean).width <= maxWidth) return [clean];
  const tokens = clean.includes(' ') ? clean.split(/\s+/) : Array.from(clean);
  const joiner = clean.includes(' ') ? ' ' : '';
  const lines = [];
  let cur = '';
  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const test = cur ? `${cur}${joiner}${tok}` : tok;
    if (ctx.measureText(test).width <= maxWidth) {
      cur = test;
    } else if (lines.length < maxLines - 1) {
      if (cur) lines.push(cur);
      cur = tok;
    } else {
      let clipped = cur || tok;
      while (clipped.length > 1 && ctx.measureText(`${clipped}…`).width > maxWidth) {
        clipped = clipped.slice(0, -1);
      }
      lines.push(`${clipped}…`);
      return lines;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, maxLines);
}

function drawParentalAdvisory(ctx, size) {
  const w = Math.round(size * 0.165);
  const h = Math.round(w * 0.62);
  const pad = Math.round(size * 0.055);
  const x = size - w - pad;
  const y = size - h - pad;
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = Math.max(4, size * 0.01);
  ctx.fillStyle = '#09090b';
  ctx.fillRect(x, y, w, h);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = Math.max(1.5, size * 0.0045);
  ctx.strokeRect(x + ctx.lineWidth / 2, y + ctx.lineWidth / 2, w - ctx.lineWidth, h - ctx.lineWidth);

  const innerPad = Math.max(2, Math.round(w * 0.08));
  const midY = y + Math.round(h * 0.44);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(x + innerPad, midY, w - innerPad * 2, Math.round(h * 0.25));

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `900 ${Math.round(h * 0.2)}px "Pretendard", Arial, sans-serif`;
  ctx.fillText('PARENTAL', x + w / 2, y + h * 0.25, w - innerPad * 2.2);

  ctx.fillStyle = '#09090b';
  ctx.font = `900 ${Math.round(h * 0.18)}px "Pretendard", Arial, sans-serif`;
  ctx.fillText('ADVISORY', x + w / 2, midY + h * 0.13, w - innerPad * 2.4);

  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(h * 0.14)}px "Pretendard", Arial, sans-serif`;
  ctx.fillText('EXPLICIT CONTENT', x + w / 2, y + h * 0.83, w - innerPad * 2.2);
  ctx.restore();
}

function hexToRgbTuple(hex, fallback = [30, 215, 96]) {
  const clean = String(hex || '').replace('#', '').trim();
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return fallback;
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function drawBaseEditionToCanvas(ctx, img, size, edition = 'full', palette = [], filterStr = 'none') {
  const s = Math.min(img.width, img.height);
  const sx = (img.width - s) / 2;
  const sy = (img.height - s) / 2;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (edition === 'framed') {
    // Edition B: Blurred atmospheric sleeve + centered framed square artwork
    if ('filter' in ctx) {
      ctx.filter = `blur(${Math.max(12, Math.round(size * 0.032))}px) brightness(0.42) saturate(1.18)`;
    }
    const pad = Math.round(size * 0.06);
    ctx.drawImage(img, sx, sy, s, s, -pad, -pad, size + pad * 2, size + pad * 2);
    if ('filter' in ctx) ctx.filter = 'none';

    const p0 = hexToRgbTuple(palette[0], [30, 215, 96]);
    const glow = ctx.createRadialGradient(size * 0.5, size * 0.45, size * 0.05, size * 0.5, size * 0.5, size * 0.65);
    glow.addColorStop(0, `rgba(${p0[0]}, ${p0[1]}, ${p0[2]}, 0.22)`);
    glow.addColorStop(1, 'rgba(6, 6, 10, 0.45)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, size, size);

    const frameSize = Math.round(size * 0.64);
    const fx = Math.round((size - frameSize) / 2);
    const fy = Math.round((size - frameSize) / 2);

    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.72)';
    ctx.shadowBlur = Math.max(16, Math.round(size * 0.045));
    ctx.shadowOffsetY = Math.round(size * 0.016);
    ctx.fillStyle = '#09090b';
    ctx.fillRect(fx, fy, frameSize, frameSize);
    ctx.restore();

    ctx.save();
    if ('filter' in ctx && filterStr !== 'none') ctx.filter = filterStr;
    ctx.drawImage(img, sx, sy, s, s, fx, fy, frameSize, frameSize);
    if ('filter' in ctx) ctx.filter = 'none';
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    ctx.lineWidth = Math.max(1.5, size * 0.0028);
    ctx.strokeRect(fx, fy, frameSize, frameSize);
    ctx.restore();
  } else if (edition === 'duotone') {
    // Edition C: 1.38x macro zoom crop + chart-palette high-contrast duotone grading
    const cropS = Math.round(s / 1.38);
    const csx = Math.round((img.width - cropS) / 2);
    const csy = Math.round((img.height - cropS) * 0.42);
    const workSize = Math.min(size, 1080);
    const off = document.createElement('canvas');
    off.width = workSize;
    off.height = workSize;
    const octx = off.getContext('2d');
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'high';
    if ('filter' in octx && filterStr !== 'none') octx.filter = filterStr;
    octx.drawImage(img, csx, csy, cropS, cropS, 0, 0, workSize, workSize);
    if ('filter' in octx) octx.filter = 'none';

    const imgData = octx.getImageData(0, 0, workSize, workSize);
    const d = imgData.data;
    const c0 = hexToRgbTuple(palette[0], [22, 34, 68]);
    const c1 = hexToRgbTuple(palette[1] || palette[2], [110, 231, 183]);
    // Deep shadow anchor & luminous highlight anchor derived from chart signature palette
    const sh = [Math.round(c0[0] * 0.22), Math.round(c0[1] * 0.22), Math.round(c0[2] * 0.26)];
    const hi = [
      Math.min(255, Math.round(c1[0] * 0.62 + 96)),
      Math.min(255, Math.round(c1[1] * 0.62 + 96)),
      Math.min(255, Math.round(c1[2] * 0.62 + 96)),
    ];
    for (let i = 0; i < d.length; i += 4) {
      const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
      // Smooth S-curve contrast boost
      const t = lum * lum * (3 - 2 * lum);
      d[i] = Math.round(sh[0] + (hi[0] - sh[0]) * t);
      d[i + 1] = Math.round(sh[1] + (hi[1] - sh[1]) * t);
      d[i + 2] = Math.round(sh[2] + (hi[2] - sh[2]) * t);
    }
    octx.putImageData(imgData, 0, 0);
    ctx.drawImage(off, 0, 0, workSize, workSize, 0, 0, size, size);
  } else {
    // Edition A: Original full-bleed square artwork
    if ('filter' in ctx && filterStr !== 'none') ctx.filter = filterStr;
    ctx.drawImage(img, sx, sy, s, s, 0, 0, size, size);
    if ('filter' in ctx) ctx.filter = 'none';
  }

  ctx.restore();
}

function drawFinishedCoverToCanvas(ctx, img, size, { finishPreset = 'original', typoStyle = 'editorial', title = '', artist = '', showExplicit = false, edition = 'full', palette = [] } = {}) {
  const filters = {
    original: 'none',
    analog: 'contrast(1.06) saturate(1.04)',
    cinematic: 'contrast(1.12) saturate(1.08) brightness(0.98)',
    crisp: 'contrast(1.08) saturate(1.14) brightness(1.02)',
  };
  drawBaseEditionToCanvas(ctx, img, size, edition, palette, filters[finishPreset] || 'none');

  // Analog/Cinematic tint + radial vignette (works across 100% of mobile WebViews)
  if (finishPreset === 'analog' || finishPreset === 'cinematic') {
    if (finishPreset === 'analog') {
      ctx.save();
      ctx.fillStyle = 'rgba(245, 195, 130, 0.05)';
      ctx.fillRect(0, 0, size, size);
      ctx.restore();
    }
    const vigAlpha = finishPreset === 'cinematic' ? 0.34 : 0.22;
    const vig = ctx.createRadialGradient(size * 0.5, size * 0.48, size * 0.34, size * 0.5, size * 0.5, size * 0.74);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, `rgba(10,8,6,${vigAlpha})`);
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, size, size);
  } else if (finishPreset === 'crisp') {
    const sheen = ctx.createLinearGradient(0, 0, size, size);
    sheen.addColorStop(0, 'rgba(255,255,255,0.04)');
    sheen.addColorStop(0.5, 'rgba(255,255,255,0)');
    sheen.addColorStop(1, 'rgba(0,0,0,0.08)');
    ctx.fillStyle = sheen;
    ctx.fillRect(0, 0, size, size);
  }

  // Fine cached film grain pattern (<5ms even at 3000px)
  const grainAlpha = finishPreset === 'analog' ? 0.075 : finishPreset === 'cinematic' ? 0.045 : 0;
  if (grainAlpha > 0) {
    ctx.save();
    const pattern = ctx.createPattern(getGrainTileCanvas(), 'repeat');
    if (pattern) {
      ctx.globalCompositeOperation = 'overlay';
      ctx.globalAlpha = grainAlpha;
      const grainScale = Math.max(1, size / 900);
      if (ctx.scale) {
        ctx.scale(grainScale, grainScale);
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, size / grainScale, size / grainScale);
      } else {
        ctx.fillStyle = pattern;
        ctx.fillRect(0, 0, size, size);
      }
    }
    ctx.restore();
  }

  // Pro Canvas Typography Overlay
  const cleanTitle = String(title || '').trim();
  const cleanArtist = String(artist || '').trim();
  if (typoStyle !== 'none' && (cleanTitle || cleanArtist)) {
    const padX = Math.round(size * 0.075);
    const maxW = showExplicit && typoStyle === 'modern' ? size * 0.68 : size - padX * 2;
    ctx.save();

    if (typoStyle === 'minimal') {
      const scrim = ctx.createLinearGradient(0, 0, 0, size * 0.34);
      scrim.addColorStop(0, 'rgba(0,0,0,0.52)');
      scrim.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, 0, size, size * 0.34);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.shadowColor = 'rgba(0,0,0,0.55)';
      ctx.shadowBlur = size * 0.015;
      ctx.fillStyle = 'rgba(255,255,255,0.96)';

      let curY = Math.round(size * 0.068);
      if (cleanArtist) {
        ctx.font = `600 ${Math.round(size * 0.025)}px "Pretendard", sans-serif`;
        ctx.fillText(cleanArtist.toUpperCase().split('').join(' '), size / 2, curY, maxW);
        curY += Math.round(size * 0.042);
      }
      if (cleanTitle) {
        let fSize = cleanTitle.length > 16 ? Math.round(size * 0.042) : Math.round(size * 0.052);
        ctx.font = `700 ${fSize}px "Pretendard", sans-serif`;
        const lines = wrapCanvasLines(ctx, cleanTitle, maxW, 2);
        lines.forEach((ln) => {
          ctx.fillText(ln, size / 2, curY);
          curY += Math.round(fSize * 1.18);
        });
      }
    } else if (typoStyle === 'modern') {
      const scrim = ctx.createLinearGradient(0, size * 0.56, 0, size);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(1, 'rgba(0,0,0,0.68)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, size * 0.56, size, size * 0.44);

      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = 'rgba(0,0,0,0.65)';
      ctx.shadowBlur = size * 0.02;

      let bottomY = size - Math.round(size * 0.065);
      if (cleanArtist) {
        ctx.fillStyle = 'rgba(244,244,245,0.88)';
        ctx.font = `700 ${Math.round(size * 0.028)}px "Pretendard", sans-serif`;
        ctx.fillText(cleanArtist.toUpperCase(), padX, bottomY, maxW);
        bottomY -= Math.round(size * 0.045);
      }
      if (cleanTitle) {
        let fSize = cleanTitle.length > 18 ? Math.round(size * 0.064) : cleanTitle.length > 11 ? Math.round(size * 0.078) : Math.round(size * 0.092);
        ctx.fillStyle = '#ffffff';
        ctx.font = `900 ${fSize}px "Pretendard", -apple-system, sans-serif`;
        const lines = wrapCanvasLines(ctx, cleanTitle, maxW, 2);
        for (let i = lines.length - 1; i >= 0; i -= 1) {
          ctx.fillText(lines[i], padX, bottomY);
          bottomY -= Math.round(fSize * 1.08);
        }
      }
    } else {
      // 'editorial' (default serif showcase)
      const scrim = ctx.createLinearGradient(0, size * 0.55, 0, size);
      scrim.addColorStop(0, 'rgba(0,0,0,0)');
      scrim.addColorStop(1, 'rgba(0,0,0,0.66)');
      ctx.fillStyle = scrim;
      ctx.fillRect(0, size * 0.55, size, size * 0.45);

      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.shadowColor = 'rgba(0,0,0,0.62)';
      ctx.shadowBlur = size * 0.022;

      const safeMaxW = showExplicit ? size * 0.66 : maxW;
      let bottomY = size - Math.round(size * 0.064);
      if (cleanArtist) {
        ctx.fillStyle = 'rgba(244,244,245,0.86)';
        ctx.font = `600 ${Math.round(size * 0.025)}px "Pretendard", sans-serif`;
        const spaced = cleanArtist.length <= 18 ? cleanArtist.toUpperCase().split('').join(' ') : cleanArtist.toUpperCase();
        ctx.fillText(spaced, size / 2, bottomY, safeMaxW);
        bottomY -= Math.round(size * 0.045);
      }
      if (cleanTitle) {
        let fSize = cleanTitle.length > 18 ? Math.round(size * 0.058) : cleanTitle.length > 11 ? Math.round(size * 0.072) : Math.round(size * 0.086);
        ctx.fillStyle = '#ffffff';
        ctx.font = `700 ${fSize}px "Playfair Display", "Noto Serif KR", Georgia, serif`;
        const lines = wrapCanvasLines(ctx, cleanTitle, safeMaxW, 2);
        for (let i = lines.length - 1; i >= 0; i -= 1) {
          ctx.fillText(lines[i], size / 2, bottomY);
          bottomY -= Math.round(fSize * 1.12);
        }
      }
    }
    ctx.restore();
  }

  if (showExplicit) {
    drawParentalAdvisory(ctx, size);
  }
}

const sampleGradient = (colors, i) =>
  `linear-gradient(${135 + i * 40}deg, ${colors[i % colors.length]}, ${colors[(i + 1) % colors.length]} 60%, ${colors[(i + 2) % colors.length]})`;

const labelStyle = { fontSize: '12px', fontWeight: 800, color: '#d4d4d8', marginBottom: '6px', display: 'block' };
const inputStyle = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '10px 12px',
  borderRadius: '9px',
  border: '1px solid rgba(255,255,255,0.12)',
  background: 'rgba(0,0,0,0.35)',
  color: '#fff',
  fontSize: '13px',
  outline: 'none',
};

function Badge({ children, color = '#1ed760' }) {
  return (
    <span
      style={{
        fontSize: '11.5px',
        fontWeight: 800,
        padding: '4px 9px',
        borderRadius: '999px',
        color,
        border: `1px solid ${color}55`,
        background: `${color}1f`,
      }}
    >
      {children}
    </span>
  );
}

const COVER_SHELL_COST = 5;

export default function AlbumCoverStudio({
  isPro: isProProp = false,
  hubEmbedded = false,
  user = null,
  shellTokens = 0,
  lang = 'ko',
  isActive = false,
  analysisHistory = null,
  historyLoading = false,
  onGoSingle = null,
  incomingTrack = null,
  onConsumeIncomingTrack = null,
  onConsumeShells,
  onSyncShellTokens = null,
  onOpenAuth,
  onOpenShop = null,
  onSwitchToPhotoCover = null,
  onSendToPhotoCover = null,
}) {
  const isEn = lang === 'en';
  const navigate = useNavigate();
  const { enqueueFile } = useStudioPipeline();
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.getElementById('kkiri-cover-serif-fonts')) return;
    const link = document.createElement('link');
    link.id = 'kkiri-cover-serif-fonts';
    link.rel = 'stylesheet';
    link.href =
      'https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@500;700&family=Playfair+Display:ital,wght@0,600;0,700;1,600&display=swap';
    document.head.appendChild(link);
  }, []);
  const {
    isHubEconomyActive,
    economy: hubEconomy,
    applyEconomyPayload,
    openMissionsModal,
  } = useHubEconomy();
  const useUnifiedEconomy = Boolean(hubEmbedded || isHubEconomyActive);
  const isHubAdmin = Boolean(useUnifiedEconomy && hubEconomy?.is_admin);
  const hasFreeCoverVoucher = Boolean(
    useUnifiedEconomy && !isHubAdmin && (hubEconomy?.daily_pass?.cover_free_vouchers ?? 0) > 0,
  );
  const effectiveCost = useUnifiedEconomy
    ? isHubAdmin || hasFreeCoverVoucher
      ? 0
      : 5
    : COVER_SHELL_COST;
  const coverDailyRemaining = isHubAdmin ? 999 : (hubEconomy?.daily_pass?.cover_daily_remaining ?? 1);
  const activeArtStyles = isEn ? ART_STYLES_EN : ART_STYLES;
  const activeScenePresets = isEn ? SCENE_PRESETS_EN : SCENE_PRESETS_KO;
  const activeCoverSteps = isEn ? COVER_LOADING_STEPS_EN : COVER_LOADING_STEPS;

  const [tracks, setTracks] = useState(() => buildTracksFromSources(analysisHistory));
  const [directTrack, setDirectTrack] = useState(null);
  const [trackKey, setTrackKey] = useState(() => buildTracksFromSources(analysisHistory)[0]?.key || '');
  const [selectedGenre, setSelectedGenre] = useState(() => buildTracksFromSources(analysisHistory)[0]?.genre || 'k-pop');

  const [market, setMarket] = useState('kr'); // 'kr' (국내 K-Chart 가중) | 'global' (글로벌 21개국)
  const [trendStats, setTrendStats] = useState(null);

  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [typography, setTypography] = useState(true);
  const [userPrompt, setUserPrompt] = useState('');
  const [artStyle, setArtStyle] = useState('auto');
  const [promptStrength, setPromptStrength] = useState('artistic');
  const [composition, setComposition] = useState('auto');
  const [failedSampleIds, setFailedSampleIds] = useState({});
  const [wizardStep, setWizardStep] = useState(1); // 1: 비주얼 예시 쇼케이스 -> 2: 올인원 설정 & 즉시 생성
  const [hoveredStyleId, setHoveredStyleId] = useState(null);
  const [waveIdx, setWaveIdx] = useState(0);
  const lastAutoTitleRef = useRef('');

  const activeCompositions = isEn ? COVER_COMPOSITIONS_EN : COVER_COMPOSITIONS_KO;
  const activeStrengthOptions = isEn ? PROMPT_STRENGTH_OPTIONS_EN : PROMPT_STRENGTH_OPTIONS_KO;
  const activeStrengthObj =
    activeStrengthOptions.find((o) => o.id === promptStrength) || activeStrengthOptions[0];
  const activeCompositionObj =
    activeCompositions.find((c) => c.id === composition) || activeCompositions[0];

  const markSampleFailed = (id) => {
    setFailedSampleIds((prev) => (prev[id] ? prev : { ...prev, [id]: true }));
  };

  const [loading, setLoading] = useState(false);
  const [loadingStep, setLoadingStep] = useState(0);
  const [loadingElapsedSec, setLoadingElapsedSec] = useState(0);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (loading || result || wizardStep !== 1 || hoveredStyleId !== null) return undefined;
    if (
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      return undefined;
    }
    const timer = window.setInterval(() => {
      setWaveIdx((prev) => (prev + 1) % ART_STYLES.length);
    }, 2100);
    return () => window.clearInterval(timer);
  }, [loading, result, wizardStep, hoveredStyleId]);
  const [selectedId, setSelectedId] = useState('A');
  const [mockupMode, setMockupMode] = useState('spotify');
  const [typoStyle, setTypoStyle] = useState('editorial');
  const [finishPreset, setFinishPreset] = useState('original');
  const [showExplicit, setShowExplicit] = useState(false);
  const [finishedPreviewUrl, setFinishedPreviewUrl] = useState('');
  const [exporting, setExporting] = useState('');
  const [pendingExportType, setPendingExportType] = useState(''); // '' | 'square' | 'vertical'

  const [localPro, setLocalPro] = useState(() => localStorage.getItem('anr_is_pro') === 'true');
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [showShellConfirm, setShowShellConfirm] = useState(false);

  const isAiCoverProcessing = Boolean(loading || exporting);
  const hasAiCoverWork = Boolean(
    isAiCoverProcessing || result || userPrompt.trim().length > 0,
  );
  useRegisterWorkGuard('creative-ai-cover', {
    active: hasAiCoverWork,
    processing: isAiCoverProcessing,
    labelKo: 'AI 아트워크',
    labelEn: 'AI Artwork',
  });
  const isPro = Boolean(isProProp || localPro);
  const locked = PAYWALL_ENABLED && !isPro;

  const refreshTracks = () => {
    const t = buildTracksFromSources(analysisHistory);
    setTracks(t);
    if (t.length === 0) {
      setTrackKey('');
      setWizardStep(1);
    } else if (!t.find((x) => x.key === trackKey)) {
      setTrackKey(t[0]?.key || '');
      if (t[0]?.genre) setSelectedGenre(t[0].genre);
    }
  };

  useEffect(() => {
    const onStorage = () => refreshTracks();
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey, analysisHistory]);

  // 같은 탭에서 1곡 분석 · 타이틀 선정 · 로그인 동기화 → 앨범 커버 전환 시 분석 곡 자동 동기화
  useEffect(() => {
    const freshTracks = buildTracksFromSources(analysisHistory);
    setTracks(freshTracks);

    const incomingTitle = String(incomingTrack?.title || '').trim();
    const incomingGenre = incomingTrack?.genre ? normGenre(incomingTrack.genre) : '';
    const incomingMoodPrompt = String(incomingTrack?.moodPrompt || '').trim();
    const cleanStem = (v) => stripKkiriExportSuffix(v).replace(/[_]+/g, ' ').trim().toLowerCase();
    const targetName = cleanStem(incomingTrack?.fileName || incomingTitle);

    const matched = targetName
      ? freshTracks.find(
          (t) =>
            cleanStem(t.name) === targetName ||
            t.name.toLowerCase() === String(incomingTrack?.fileName || '').toLowerCase()
        )
      : null;

    if (incomingTrack && !matched) {
      const fallbackTitle =
        incomingTitle ||
        stripKkiriExportSuffix(incomingTrack?.fileName)
          .replace(/[_]+/g, ' ')
          .trim();
      const synthTrack = {
        key: `direct:${targetName || Date.now()}`,
        name: incomingTrack.fileName || fallbackTitle || 'Untitled Track',
        genre: incomingGenre || 'pop',
        tempo: 118,
        valence: 0.55,
        energy: 0.65,
        acousticness: 0.25,
        isDirect: true,
      };
      setDirectTrack(synthTrack);
      setTrackKey(synthTrack.key);
      if (synthTrack.genre) setSelectedGenre(synthTrack.genre);
      if (fallbackTitle && (!title || title === lastAutoTitleRef.current)) {
        lastAutoTitleRef.current = fallbackTitle;
        setTitle(fallbackTitle);
      }
      if (incomingMoodPrompt && !userPrompt.trim()) {
        setUserPrompt(incomingMoodPrompt);
      }
      onConsumeIncomingTrack?.();
      return;
    }

    if (freshTracks.length === 0) {
      if (!directTrack) {
        setTrackKey('');
        setWizardStep(1);
      }
      return;
    }

    if (!isActive && !incomingTrack && Array.isArray(analysisHistory)) {
      if (!trackKey || (!freshTracks.some((x) => x.key === trackKey) && directTrack?.key !== trackKey)) {
        setTrackKey(freshTracks[0].key);
        if (freshTracks[0].genre) setSelectedGenre(freshTracks[0].genre);
      }
      return;
    }

    const chosen = matched || freshTracks[0];
    if (incomingTrack || !trackKey || (!freshTracks.some((x) => x.key === trackKey) && directTrack?.key !== trackKey)) {
      setTrackKey(chosen.key);
      if (incomingGenre) {
        setSelectedGenre(incomingGenre);
      } else if (chosen.genre) {
        setSelectedGenre(chosen.genre);
      }
      const nextAutoTitle =
        incomingTitle ||
        stripKkiriExportSuffix(chosen.name).replace(/[_]+/g, ' ').trim();
      if (nextAutoTitle && (!title || title === lastAutoTitleRef.current)) {
        lastAutoTitleRef.current = nextAutoTitle;
        setTitle(nextAutoTitle);
      }
      if (incomingMoodPrompt && !userPrompt.trim()) {
        setUserPrompt(incomingMoodPrompt);
      }
    }
    if (incomingTrack) {
      onConsumeIncomingTrack?.();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive, incomingTrack, analysisHistory]);

  // 백엔드 16,004곡 차트 커버 통계 로드 (실패 시 내장 실측치 사용)
  useEffect(() => {
    fetch(`${API_BASE_URL}/api/cover-trends-stats`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.status === 'success') setTrendStats(d);
      })
      .catch(() => {});
  }, []);

  // 로딩 중 단계별 감성 문구 자동 순환 ("KKIRI가 물감을 묻혀서 그리고 있어요" 등)
  useEffect(() => {
    if (!loading) {
      setLoadingStep(0);
      setLoadingElapsedSec(0);
      return;
    }
    const timer = setInterval(() => {
      setLoadingStep((prev) => (prev < COVER_LOADING_STEPS.length - 1 ? prev + 1 : prev));
    }, 2800);
    const secTimer = setInterval(() => {
      setLoadingElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => {
      clearInterval(timer);
      clearInterval(secTimer);
    };
  }, [loading]);

  const effectiveTracks = useMemo(() => {
    if (directTrack && !tracks.some((t) => t.key === directTrack.key)) {
      return [directTrack, ...tracks];
    }
    return tracks;
  }, [tracks, directTrack]);
  const hasAnalyzedTrack = effectiveTracks.length > 0;
  const activeTrack = useMemo(
    () => effectiveTracks.find((t) => t.key === trackKey) || null,
    [effectiveTracks, trackKey]
  );
  const dna = useMemo(
    () => ({
      name: activeTrack?.name || '',
      tempo: activeTrack?.tempo ?? 122,
      valence: activeTrack?.valence ?? 0.68,
      energy: activeTrack?.energy ?? 0.78,
      acousticness: activeTrack?.acousticness ?? 0.15,
      genre: selectedGenre,
    }),
    [activeTrack, selectedGenre]
  );

  useEffect(() => {
    if (dna.name && !title) {
      const autoTitle = dna.name.replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim();
      lastAutoTitleRef.current = autoTitle;
      setTitle(autoTitle);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackKey]);

  // 현재 장르 + 마켓(국내/글로벌)의 TF-IDF 시그니처 컬러 및 표본 곡 수
  const genreTrendInfo = useMemo(() => {
    const fallback = DEFAULT_GENRE_SIGNATURE[dna.genre] || DEFAULT_GENRE_SIGNATURE.pop;
    const apiScope = trendStats?.[market]?.[dna.genre];
    const sigColors =
      apiScope?.colors?.length >= 3
        ? apiScope.colors.map((c) => c[0])
        : fallback[market] || fallback.kr;
    const sampleCount = apiScope?.n || fallback.n || 1083;
    const totalDbCount = trendStats?.meta?.total_rows || 16004;
    return { sigColors, sampleCount, totalDbCount };
  }, [dna.genre, market, trendStats]);

  // 16,004곡 DB 시그니처 컬러 팔레트
  const palette = useMemo(
    () => genreTrendInfo.sigColors.slice(0, 3),
    [genreTrendInfo.sigColors]
  );

  const pct = (v) => `${Math.round(v * 100)}%`;

  const applyScenePreset = (presetPrompt) => {
    setUserPrompt((prev) => {
      const cur = (prev || '').trim();
      if (!cur) return presetPrompt.slice(0, 280);
      if (cur.includes(presetPrompt)) return prev;
      const combined = `${cur}, ${presetPrompt}`;
      return combined.length <= 280 ? combined : presetPrompt.slice(0, 280);
    });
  };

  const handleRequestGenerate = () => {
    if (!hasAnalyzedTrack) {
      setError(
        isEn
          ? 'Please analyze at least 1 track in Track Scan first.'
          : '먼저 곡 분석을 1회 이상 완료해야 AI 아트워크를 생성할 수 있습니다.'
      );
      return;
    }
    if (locked) {
      setShowUpgrade(true);
      return;
    }
    if (!user) {
      setError(
        isEn
          ? `Please sign in to generate 1 custom AI Cover Art (${effectiveCost} 🐚 Shells per run).`
          : `AI 앨범 커버 생성은 로그인 후 이용할 수 있습니다. (1회 🐚 조개 ${effectiveCost}개 필요)`
      );
      onOpenAuth?.();
      return;
    }
    if (useUnifiedEconomy && !isHubAdmin && coverDailyRemaining <= 0) {
      setError('AI 앨범 커버는 조개를 보유해도 하루 최대 1회만 생성할 수 있습니다. 내일 0시(KST)에 리셋됩니다.');
      return;
    }
    if (!isHubAdmin && Number(shellTokens) < effectiveCost) {
      setError(
        useUnifiedEconomy
          ? isEn
            ? `Not enough Mission Shells (${shellTokens}/${effectiveCost} · Complete daily missions to earn more)`
            : `미션 조개가 부족합니다! (현재 ${shellTokens}개 / 필요 ${effectiveCost}개 · 오늘의 미션으로 조개를 모아보세요)`
          : isEn
            ? `Insufficient 🐚 Shells (${shellTokens}/${effectiveCost} · Earn +1 daily on track analysis)`
            : `🐚 조개가 부족합니다! (현재 ${shellTokens}개 / 필요 ${effectiveCost}개 · 매일 1곡 분석 시 +1개 적립)`
      );
      if (useUnifiedEconomy) {
        openMissionsModal();
      } else {
        onOpenShop?.({
          requiredShells: effectiveCost,
          featureName: isEn ? 'AI Cover Art Studio' : 'AI 앨범 커버 1장 생성',
        });
      }
      return;
    }
    setError('');
    setShowShellConfirm(true);
  };

  const executeGenerate = async () => {
    if (loading) return;
    setShowShellConfirm(false);
    setLoading(true);
    setLoadingStep(0);
    setError('');
    trackFunnel('artwork', 'start');
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      const fd = new FormData();
      fd.append('genre', dna.genre);
      fd.append('valence', dna.valence);
      fd.append('energy', dna.energy);
      fd.append('acousticness', dna.acousticness);
      fd.append('tempo', dna.tempo);
      fd.append('album_title', title);
      fd.append('artist_name', artist);
      fd.append('include_typography', typography ? 'true' : 'false');
      fd.append('user_prompt', userPrompt);
      fd.append('art_style', artStyle);
      fd.append('prompt_strength', promptStrength);
      fd.append('composition', composition);
      if (Array.isArray(genreTrendInfo?.sigColors) && genreTrendInfo.sigColors.length > 0) {
        fd.append('signature_colors', genreTrendInfo.sigColors.slice(0, 3).join(','));
      }
      fd.append('market', market);

      const accessToken = await getFreshAccessToken();
      if (!accessToken) {
        onOpenAuth?.();
        throw new Error(isEn ? 'Session expired. Please sign in again.' : '로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
      }

      const endpointUrl = useUnifiedEconomy
        ? resolveApiUrl('/api/hub/generate-cover-single')
        : `${API_BASE_URL}/api/generate-cover`;

      // Mock 모드에서도 유저가 KKIRI 페인팅 연출을 최소 2.4초간 감상할 수 있도록 보장
      const fetchWithRetry = async (retries = 2) => {
        for (let attempt = 0; attempt <= retries; attempt++) {
          try {
            return await fetch(endpointUrl, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${accessToken}`,
              },
              body: fd,
            });
          } catch (err) {
            if (attempt === retries) throw err;
            await sleep(2500);
          }
        }
      };

      const [res] = await Promise.all([
        fetchWithRetry(2),
        sleep(2400),
      ]);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.status !== 'success') {
        if (res.status === 503) throw new Error(data.detail || KKIRI_BUSY_MSG);
        throw new Error(data.detail || (isEn ? 'Generation failed' : '생성 실패'));
      }
      if (useUnifiedEconomy && data.economy) {
        applyEconomyPayload(data.economy);
      } else if (data.tokens_remaining !== undefined && data.tokens_remaining !== null) {
        onSyncShellTokens?.(data.tokens_remaining);
      } else if (!useUnifiedEconomy && onConsumeShells) {
        const spent = await onConsumeShells(effectiveCost);
        if (spent === false) {
          throw new Error(isEn ? 'Failed to deduct shells. Please check your balance.' : '조개 차감에 실패했어요. 보유 조개를 확인해 주세요.');
        }
      }
      if (Array.isArray(data.covers) && data.covers.length > 1) {
        data.covers = data.covers.slice(0, 1);
      }
      setResult(data);
      setSelectedId(data.covers?.[0]?.id || 'A');
      trackFunnel('artwork', 'success');
      if (!typography) {
        setTypoStyle('none');
      } else if (artStyle === 'y2k_chrome' || artStyle === 'dark_cyberpunk' || artStyle === 'minimal_typo') {
        setTypoStyle('modern');
      } else {
        setTypoStyle('editorial');
      }
      if (artStyle === 'analog_film') {
        setFinishPreset('analog');
      } else if (artStyle === 'dark_cyberpunk') {
        setFinishPreset('cinematic');
      } else {
        setFinishPreset('original');
      }
      setShowExplicit(false);
    } catch (e) {
      trackFunnel('artwork', 'fail');
      const msg = e?.message || String(e);
      if (msg.includes('Failed to fetch') || msg.includes('NetworkError') || e?.name === 'TypeError') {
        setError(
          isEn
            ? 'AI server is waking up or experiencing delay. Please retry in 10–20 seconds! (Failed to fetch)'
            : 'AI 서버가 절전 모드에서 깨어나는 중이거나 연결이 지연되고 있습니다. 10~20초 후 다시 한 번 눌러주세요! (Failed to fetch)'
        );
      } else {
        setError(isEn ? `Cover generation error: ${msg}` : `커버 생성 중 오류: ${msg}`);
      }
    } finally {
      setLoading(false);
    }
  };

  const selected = result?.covers?.find((c) => c.id === selectedId);

  useEffect(() => {
    const srcImg = selected?.baseImage || selected?.image;
    if (!srcImg) {
      setFinishedPreviewUrl('');
      return undefined;
    }
    let cancelled = false;
    (async () => {
      try {
        if (document.fonts?.ready) {
          await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 600))]);
        }
        const img = await loadImage(srcImg);
        if (cancelled) return;
        const size = 720;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        drawFinishedCoverToCanvas(ctx, img, size, {
          finishPreset,
          typoStyle,
          title,
          artist,
          showExplicit,
          edition: selected?.edition || 'full',
          palette: result?.palette || [],
        });
        if (!cancelled) {
          setFinishedPreviewUrl(canvas.toDataURL('image/jpeg', 0.92));
        }
      } catch {
        if (!cancelled) setFinishedPreviewUrl('');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selected, result, finishPreset, typoStyle, title, artist, showExplicit]);

  const buildSquareCoverFile = async () => {
    if (!selected) throw new Error('선택된 커버가 없습니다.');
    if (document.fonts?.ready) {
      await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 600))]);
    }
    const img = await loadImage(selected.baseImage || selected.image);
    const size = 3000;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    drawFinishedCoverToCanvas(ctx, img, size, {
      finishPreset,
      typoStyle,
      title,
      artist,
      showExplicit,
      edition: selected.edition || 'full',
      palette: result?.palette || [],
    });
    const rawBlob = await new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error('PNG 인코딩에 실패했습니다.'));
      }, 'image/png');
    });
    const finalBlob = result?.mode !== 'mock' ? await injectPngXmpMetadata(rawBlob) : rawBlob;
    const safeStem = (title || artist || selected.id || 'cover')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim()
      .slice(0, 32) || 'cover';
    const fname = `${safeStem}_KKIRI_COVER_3000x3000.png`;
    return new File([finalBlob], fname, { type: 'image/png' });
  };

  const runExportSquare = async () => {
    if (!selected) return;
    setExporting('square');
    try {
      const coverFile = await buildSquareCoverFile();
      const url = URL.createObjectURL(coverFile);
      const a = document.createElement('a');
      a.href = url;
      a.download = `album_cover_${selected.id}_3000x3000.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch {
      toast.error(isEn ? 'Failed to export image.' : '이미지 저장 중 오류가 발생했습니다.');
    } finally {
      setExporting('');
    }
  };

  const handleSendCoverToRelease = async () => {
    if (!selected || exporting) return;
    if (result?.mode === 'mock') {
      toast.info(
        isEn
          ? 'Sample preview cover cannot be sent to Release. Generate your own album cover first!'
          : '샘플 미리보기 커버입니다. 직접 AI 앨범 커버를 생성하면 릴리즈로 보낼 수 있어요!'
      );
      return;
    }
    setExporting('release');
    try {
      const coverFile = await buildSquareCoverFile();
      enqueueFile('cover', coverFile, coverFile.name);
      toast.success(
        isEn
          ? '3000×3000 AI cover queued for Release.'
          : '3000×3000 AI 앨범 커버를 릴리즈 대기열에 담았습니다.',
        {
          action: {
            label: isEn ? 'Open Release' : '릴리즈로 이동',
            onClick: () => navigate('/release'),
          },
        }
      );
    } catch {
      toast.error(isEn ? 'Failed to prepare cover for Release.' : '커버를 릴리즈에 전달하는 중 오류가 발생했습니다.');
    } finally {
      setExporting('');
    }
  };

  const handleSendToPhotoCover = async () => {
    if (!selected || !onSendToPhotoCover || exporting) return;
    if (result?.mode === 'mock') {
      toast.info(
        isEn
          ? 'Sample preview cover cannot be sent to Cover Editor. Generate your own album cover first!'
          : '샘플 미리보기 커버입니다. 직접 AI 앨범 커버를 생성하면 커버 에디터로 보낼 수 있어요!'
      );
      return;
    }
    setExporting('editor');
    try {
      const res = await fetch(selected.image);
      const blob = await res.blob();
      const safeStem = (title || activeTrack?.name || 'album_cover')
        .replace(/\.[^.]+$/, '')
        .replace(/[\\/:*?"<>|]+/g, '_')
        .trim() || 'album_cover';
      const file = new File([blob], `${safeStem}_ai_artwork.png`, {
        type: blob.type || 'image/png',
      });
      onSendToPhotoCover({
        file,
        title: title || '',
        artist: artist || '',
        genre: selectedGenre,
        isAiOrigin: true,
        ts: Date.now(),
      });
    } catch {
      toast.error(
        isEn
          ? 'Could not load AI artwork into Cover Editor. Please download and upload it manually.'
          : 'AI 아트워크를 커버 에디터로 넘기지 못했습니다. 저장 후 직접 업로드해 주세요.',
      );
    } finally {
      setExporting('');
    }
  };

  const runExportVertical = async () => {
    if (!selected) return;
    setExporting('vertical');
    try {
      if (document.fonts?.ready) {
        await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 600))]);
      }
      const img = await loadImage(selected.baseImage || selected.image);
      const sqSize = 1080;
      const finishedSquare = document.createElement('canvas');
      finishedSquare.width = sqSize;
      finishedSquare.height = sqSize;
      drawFinishedCoverToCanvas(finishedSquare.getContext('2d'), img, sqSize, {
        finishPreset,
        typoStyle,
        title,
        artist,
        showExplicit,
        edition: selected.edition || 'full',
        palette: result?.palette || [],
      });

      const W = 1080;
      const H = 1920;
      const canvas = document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      const s = Math.min(img.width, img.height);
      const scale = H / s;
      ctx.filter = 'blur(40px) brightness(0.52)';
      ctx.drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, -(s * scale - W) / 2, 0, s * scale, H);
      ctx.filter = 'none';
      const cs = 920;
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 60;
      ctx.shadowOffsetY = 24;
      ctx.drawImage(finishedSquare, 0, 0, sqSize, sqSize, (W - cs) / 2, 380, cs, cs);
      ctx.shadowColor = 'transparent';
      downloadCanvas(canvas, `album_cover_${selected.id}_1080x1920.png`, { embedAiXmp: result?.mode !== 'mock' });
    } catch {
      toast.error(isEn ? 'Failed to export image.' : '이미지 저장 중 오류가 발생했습니다.');
    } finally {
      setExporting('');
    }
  };

  const handleRequestExport = (type) => {
    if (!selected || exporting) return;
    let acknowledged = false;
    try {
      acknowledged = sessionStorage.getItem(AI_COVER_NOTICE_SESSION_KEY) === '1';
    } catch { /* ignore */ }
    if (result?.mode !== 'mock' && !acknowledged) {
      setPendingExportType(type);
      return;
    }
    if (type === 'square') runExportSquare();
    else runExportVertical();
  };

  const confirmAiNoticeAndExport = () => {
    const type = pendingExportType;
    setPendingExportType('');
    try {
      sessionStorage.setItem(AI_COVER_NOTICE_SESSION_KEY, '1');
    } catch { /* ignore */ }
    if (type === 'square') runExportSquare();
    else if (type === 'vertical') runExportVertical();
  };

  const activatePro = () => {
    localStorage.setItem('anr_is_pro', 'true');
    setLocalPro(true);
    setShowUpgrade(false);
  };

  const isSpotify = mockupMode === 'spotify';
  const mockTitle = title || (isEn ? 'Track Title' : '곡 제목');
  const mockArtist = artist || (isEn ? 'Artist Name' : '아티스트');
  const activeGenreLabel =
    COVER_GENRE_OPTIONS.find((g) => g.value === selectedGenre)?.[isEn ? 'en' : 'ko'] ||
    selectedGenre.toUpperCase();
  const activeStyleLabel =
    activeArtStyles.find((s) => s.id === artStyle)?.label || artStyle;

  const canEnterComposer = Boolean(user && hasAnalyzedTrack);
  const currentStep = canEnterComposer && wizardStep === 2 ? 2 : 1;

  const handleSelectShowcaseStyle = (styleId) => {
    setArtStyle(styleId);
    if (!user) {
      onOpenAuth?.();
      return;
    }
    if (!hasAnalyzedTrack) {
      toast.info(
        isEn
          ? 'Analyze 1 track first to unlock AI Artwork generation.'
          : '먼저 1곡 분석을 진행하면 해당 화풍으로 바로 제작할 수 있어요.'
      );
      if (onGoSingle) onGoSingle();
      else navigate('/studio');
      return;
    }
    setWizardStep(2);
  };

  const renderSampleVisual = (styleId, compact = false) => {
    const sample = COVER_SAMPLE_IMAGES[styleId] || COVER_SAMPLE_IMAGES.auto;
    const isFailed = Boolean(failedSampleIds[styleId]);
    if (!isFailed) {
      return (
        <img
          src={sample.src}
          alt={styleId}
          loading="eager"
          decoding="async"
          onError={() => markSampleFailed(styleId)}
          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
        />
      );
    }
    const fallbackPalette = (DEFAULT_GENRE_SIGNATURE[dna.genre] || DEFAULT_GENRE_SIGNATURE.pop)[market] || DEFAULT_GENRE_SIGNATURE.pop.kr;
    return (
      <div
        className="relative flex h-full w-full items-center justify-center overflow-hidden"
        style={{ background: sample.gradient }}
      >
        <div
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(rgba(255,255,255,0.06)_1px,transparent_1px)] [background-size:18px_18px]"
          aria-hidden="true"
        />
        <div className="relative z-10 flex flex-col items-center gap-2">
          <div className="flex items-center -space-x-1.5">
            {fallbackPalette.slice(0, 3).map((hex, idx) => (
              <span
                key={`${styleId}-${hex}-${idx}`}
                className={`${compact ? 'h-4 w-4' : 'h-7 w-7'} rounded-full border border-white/25 shadow-lg`}
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
          {!compact && (
            <span className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-black/35 px-2.5 py-0.5 text-[10px] font-semibold text-zinc-300 backdrop-blur-sm">
              <ImageIcon className="h-3 w-3 text-[#4ade80]" />
              {isEn ? sample.shortEn : sample.shortKo}
            </span>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      className={
        hubEmbedded
          ? 'app-stage-container rounded-2xl border border-white/[0.08] bg-[#121216] p-4 shadow-[0_12px_36px_rgba(0,0,0,0.32)] sm:px-5 sm:py-4'
          : 'app-stage-container'
      }
      style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}
    >
      {/* Compact Header + 2-Step Nav */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.07] pb-2.5">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[17px] font-extrabold tracking-[-0.02em] text-white sm:text-[18px]">
              {isEn ? 'Generate AI Album Cover Art' : '곡 분위기에 맞춘 앨범커버 생성'}
            </h2>
            {useUnifiedEconomy && (
              <span className="rounded-full border border-[#1ed760]/35 bg-[#0d2918] px-2 py-0.5 text-[10.5px] font-bold text-[#4ade80]">
                {hasFreeCoverVoucher
                  ? isEn ? 'Free Voucher' : '무료 이용권'
                  : isEn ? `${effectiveCost} Shells · 1/day` : `조개 ${effectiveCost}개 · 일 1회`}
              </span>
            )}
          </div>
          {onSwitchToPhotoCover && (
            <button
              type="button"
              onClick={onSwitchToPhotoCover}
              className="mt-1 inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-zinc-400 underline underline-offset-4 transition hover:text-zinc-200"
            >
              <span>
                {isEn
                  ? 'Have your own photo? Open Cover Editor'
                  : '직접 찍은 사진이 있다면? 커버 에디터로 이동'}
              </span>
              <ArrowRight className="h-3 w-3" />
            </button>
          )}
        </div>

        {!loading && !result && (
          <div
            role="tablist"
            aria-label={isEn ? 'Artwork steps' : 'AI 아트워크 단계'}
            className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/[0.08] bg-[#0d0d11] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={currentStep === 1}
              onClick={() => setWizardStep(1)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-[12px] font-bold transition ${
                currentStep === 1
                  ? 'border border-[#1ed760]/45 bg-[#0d2918] text-white'
                  : 'border border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {isEn ? '01 Style Showcase' : '01 스타일 예시'}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={currentStep === 2}
              onClick={() => {
                if (!user) {
                  onOpenAuth?.();
                  return;
                }
                if (!hasAnalyzedTrack) {
                  if (onGoSingle) onGoSingle();
                  else navigate('/studio');
                  return;
                }
                setWizardStep(2);
              }}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-[12px] font-bold transition ${
                currentStep === 2
                  ? 'border border-[#1ed760]/45 bg-[#0d2918] text-white'
                  : 'border border-transparent text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {isEn ? '02 Setup · Generate' : '02 설정 · 바로 생성'}
            </button>
          </div>
        )}
      </div>

      {/* Mandatory Generative AI Notice Banner (compact 1-line) */}
      <div className="rounded-xl border border-white/[0.07] bg-[#0d0d11] px-3 py-2 text-[11px] leading-snug text-zinc-400">
        {isEn
          ? 'Generative AI Notice: Artwork is created using generative AI. Downloaded PNG files embed AI provenance metadata (IPTC/XMP), and pure AI images may have copyright registration limits.'
          : '생성형 AI 사전 고지: 본 스튜디오는 생성형 AI를 활용해 앨범 커버를 제작합니다. 저장 파일에는 AI 생성 식별 메타데이터(IPTC/XMP)가 자동 포함되며, 순수 AI 생성물은 단독 저작권 등록이 제한될 수 있습니다.'}
      </div>

      {/* STEP 1: Visual Showcase Gallery (minimal copy, shown to everyone!) */}
      {!loading && !result && currentStep === 1 && (
        <div className="space-y-4">
          {!user ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[#1ed760]/30 bg-[#0d2918]/50 px-4 py-2.5 text-[12px]">
              <span className="font-medium text-zinc-200">
                {isEn
                  ? 'Pick a style below — sign in to craft your own cover.'
                  : '원하는 화풍을 골라 보세요. 로그인 후 내 곡에 맞춰 바로 제작할 수 있어요.'}
              </span>
              <button
                type="button"
                onClick={() => onOpenAuth?.()}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[11.5px] font-extrabold text-[#04150a] transition hover:brightness-105"
              >
                <span>{isEn ? 'Sign In' : '로그인하기'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : historyLoading && !hasAnalyzedTrack ? (
            <div className="rounded-xl border border-white/[0.08] bg-[#0d0d11] px-4 py-2.5 text-[12px] text-zinc-400">
              {isEn ? 'Checking your analyzed tracks...' : '기존 곡 분석 기록을 확인하고 있어요...'}
            </div>
          ) : !hasAnalyzedTrack ? (
            <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-amber-400/30 bg-amber-500/[0.08] px-4 py-2.5 text-[12px]">
              <span className="font-medium text-amber-100">
                {isEn
                  ? 'Analyze 1 track first so KKIRI can match colors & mood to your song.'
                  : '먼저 1곡 분석을 진행하면 곡 분위기와 색감을 반영해 제작할 수 있어요.'}
              </span>
              <button
                type="button"
                onClick={() => (onGoSingle ? onGoSingle() : navigate('/studio'))}
                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-lg bg-[#1ed760] px-3 py-1.5 text-[11.5px] font-extrabold text-[#04150a] transition hover:brightness-105"
              >
                <span>{isEn ? 'Go to Track Scan' : '1곡 분석하러 가기'}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2 px-0.5 text-[12px] text-zinc-400">
              <span>
                {isEn
                  ? 'Click any style to jump directly into setup & generation.'
                  : '마음에 드는 화풍 카드를 누르면 바로 설정 · 생성 화면으로 이동해요.'}
              </span>
              <span className="truncate font-semibold text-zinc-200">
                {activeTrack?.name ? `${activeTrack.name}` : ''}
              </span>
            </div>
          )}

          {/* 6-Card Showcase: Single-Row Fanned Poker Hand (Desktop) + 2-Col Grid (Mobile) */}
          {(() => {
            const fanAngles = [-7, -4.2, -1.5, 1.5, 4.2, 7];
            const fanDrops = [18, 7, 0, 0, 7, 18];
            const hoveredIdx = hoveredStyleId
              ? activeArtStyles.findIndex((x) => x.id === hoveredStyleId)
              : -1;
            const activeShowcaseIdx =
              hoveredIdx >= 0 ? hoveredIdx : waveIdx % activeArtStyles.length;
            const spotlightStyle = activeArtStyles[activeShowcaseIdx] || activeArtStyles[0];
            const spotlightSample =
              COVER_SAMPLE_IMAGES[spotlightStyle.id] || COVER_SAMPLE_IMAGES.auto;

            return (
              <>
                {/* Desktop: Single-Row Fanned Poker-Hand Showcase with Sequential Wave Lift */}
                <div className="hidden md:block">
                  <div className="relative mx-auto flex w-full max-w-[1140px] items-center justify-center px-3 pb-7 pt-9">
                    {activeArtStyles.map((s, idx) => {
                      const isHovered = hoveredStyleId === s.id;
                      const isWaveActive =
                        hoveredStyleId === null && waveIdx % activeArtStyles.length === idx;
                      const isLifted = isHovered || isWaveActive;
                      const isSelected = artStyle === s.id;
                      const spreadX =
                        hoveredIdx >= 0 && !isHovered ? (idx < hoveredIdx ? -12 : 12) : 0;
                      const baseRotate = fanAngles[idx] ?? 0;
                      const baseY = fanDrops[idx] ?? 0;
                      const rotateDeg = isHovered
                        ? 0
                        : isWaveActive
                          ? baseRotate * 0.35
                          : baseRotate;
                      const translateY = isHovered ? -26 : isWaveActive ? baseY - 16 : baseY;
                      const scale = isHovered ? 1.07 : isWaveActive ? 1.03 : 1;
                      const zIndex = isHovered ? 40 : isWaveActive ? 25 : 10 + idx;
                      const sample = COVER_SAMPLE_IMAGES[s.id] || COVER_SAMPLE_IMAGES.auto;

                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => handleSelectShowcaseStyle(s.id)}
                          onMouseEnter={() => setHoveredStyleId(s.id)}
                          onMouseLeave={() => setHoveredStyleId(null)}
                          onFocus={() => setHoveredStyleId(s.id)}
                          onBlur={() => setHoveredStyleId(null)}
                          className={`group relative aspect-square w-[21%] min-w-[164px] max-w-[254px] shrink-0 cursor-pointer overflow-hidden rounded-2xl border text-left will-change-transform transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] ${idx > 0 ? '-ml-[5.6%]' : ''} ${
                            isHovered
                              ? 'border-[#1ed760] shadow-[0_22px_48px_rgba(0,0,0,0.72),0_0_0_1px_rgba(30,215,96,0.55)]'
                              : isWaveActive
                                ? 'border-[#1ed760]/70 shadow-[0_18px_38px_rgba(0,0,0,0.62),0_0_0_1px_rgba(30,215,96,0.35)]'
                                : isSelected
                                  ? 'border-[#1ed760]/55 shadow-[0_14px_30px_rgba(0,0,0,0.55)]'
                                  : 'border-white/[0.14] shadow-[0_12px_28px_rgba(0,0,0,0.5)]'
                          }`}
                          style={{
                            transform: `translate3d(${spreadX}px, ${translateY}px, 0) rotate(${rotateDeg}deg) scale(${scale})`,
                            zIndex,
                          }}
                        >
                          {renderSampleVisual(s.id, false)}

                          {/* Top subtle badges */}
                          <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-2.5">
                            {s.id === 'auto' ? (
                              <span className="inline-flex items-center gap-1 rounded-full bg-[#1ed760] px-2 py-0.5 text-[10px] font-extrabold text-[#04150a]">
                                <Sparkles className="h-2.5 w-2.5" />
                                {isEn ? 'REC' : '추천'}
                              </span>
                            ) : (
                              <span />
                            )}
                            {isSelected && (
                              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1ed760] text-[#04150a] shadow">
                                <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                              </span>
                            )}
                          </div>

                          {/* Clean bottom scrim */}
                          <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/92 via-black/55 to-transparent px-3 pb-2.5 pt-9">
                            <div className="flex items-end justify-between gap-2">
                              <div className="min-w-0">
                                <div className="truncate text-[13px] font-extrabold text-white">
                                  {s.label}
                                </div>
                                <div className="truncate text-[10.5px] font-medium text-zinc-300">
                                  {isEn ? sample.shortEn : sample.shortKo}
                                </div>
                              </div>
                              <ArrowRight
                                className={`h-3.5 w-3.5 shrink-0 transition ${
                                  isLifted
                                    ? 'translate-x-0.5 text-[#4ade80]'
                                    : 'text-white/75 group-hover:translate-x-0.5 group-hover:text-[#4ade80]'
                                }`}
                              />
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Compact Spotlight Indicator Strip */}
                  <div className="mt-1 flex items-center justify-between gap-3 rounded-xl border border-white/[0.07] bg-[#0d0d11]/90 px-3.5 py-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="h-2 w-2 shrink-0 rounded-full bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.7)]" />
                      <span className="truncate text-[12.5px] font-extrabold text-white">
                        {spotlightStyle.label}
                      </span>
                      <span className="text-zinc-600">·</span>
                      <span className="truncate text-[11.5px] text-zinc-400">
                        {isEn ? spotlightSample.shortEn : spotlightSample.shortKo}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {activeArtStyles.map((s, i) => (
                        <button
                          key={`dot-${s.id}`}
                          type="button"
                          aria-label={s.label}
                          onMouseEnter={() => setHoveredStyleId(s.id)}
                          onMouseLeave={() => setHoveredStyleId(null)}
                          onClick={() => handleSelectShowcaseStyle(s.id)}
                          className={`h-1.5 cursor-pointer rounded-full transition-all duration-300 ${
                            activeShowcaseIdx === i
                              ? 'w-5 bg-[#1ed760]'
                              : 'w-2 bg-white/20 hover:bg-white/40'
                          }`}
                        />
                      ))}
                    </div>
                  </div>
                </div>

                {/* Mobile Fallback: 2-Column Grid */}
                <div className="grid grid-cols-2 gap-2.5 md:hidden">
                  {activeArtStyles.map((s) => {
                    const isSelected = artStyle === s.id;
                    const sample = COVER_SAMPLE_IMAGES[s.id] || COVER_SAMPLE_IMAGES.auto;
                    return (
                      <button
                        key={`mobile-${s.id}`}
                        type="button"
                        onClick={() => handleSelectShowcaseStyle(s.id)}
                        className={`group relative aspect-square w-full cursor-pointer overflow-hidden rounded-2xl border text-left transition ${
                          isSelected
                            ? 'border-[#1ed760]/75 shadow-[0_0_0_1px_rgba(30,215,96,0.35),0_12px_28px_rgba(0,0,0,0.4)]'
                            : 'border-white/[0.1] hover:border-[#1ed760]/55'
                        }`}
                      >
                        {renderSampleVisual(s.id, false)}

                        <div className="pointer-events-none absolute inset-x-0 top-0 flex items-center justify-between p-2.5">
                          {s.id === 'auto' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#1ed760] px-2 py-0.5 text-[10px] font-extrabold text-[#04150a]">
                              <Sparkles className="h-2.5 w-2.5" />
                              {isEn ? 'REC' : '추천'}
                            </span>
                          ) : (
                            <span />
                          )}
                          {isSelected && (
                            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[#1ed760] text-[#04150a] shadow">
                              <Check className="h-3.5 w-3.5" strokeWidth={2.8} />
                            </span>
                          )}
                        </div>

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/55 to-transparent px-3 pb-3 pt-10">
                          <div className="flex items-end justify-between gap-2">
                            <div className="min-w-0">
                              <div className="truncate text-[13.5px] font-extrabold text-white">
                                {s.label}
                              </div>
                              <div className="truncate text-[11px] font-medium text-zinc-300">
                                {isEn ? sample.shortEn : sample.shortKo}
                              </div>
                            </div>
                            <ArrowRight className="h-4 w-4 shrink-0 text-white/75 transition group-hover:translate-x-0.5 group-hover:text-[#4ade80]" />
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </>
            );
          })()}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-3.5">
            <span className="text-[11.5px] text-zinc-500">
              {isEn
                ? '16,004 chart color signatures applied automatically.'
                : '16,004곡 차트 시그니처 색감이 곡에 맞춰 자동 적용됩니다.'}
            </span>
            {canEnterComposer && (
              <button
                type="button"
                onClick={() => setWizardStep(2)}
                className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl bg-[#1ed760] px-4 py-2 text-[12.5px] font-extrabold text-[#04150a] transition hover:brightness-105"
              >
                <span>{isEn ? 'Customize & Generate' : '선택 화풍으로 바로 설정'}</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* STEP 2: 7:5 All-in-One Directing & Instant Generation Workbench */}
      {!loading && !result && currentStep === 2 && canEnterComposer && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-stretch">
          {/* Left 7 Cols: Compact Single-Screen Settings */}
          <section className="flex flex-col gap-3 rounded-2xl border border-white/[0.08] bg-[#0d0d11] p-3.5 sm:p-4 lg:col-span-7">
            {/* 1. Track · Market · Genre Compact Bar */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-12 sm:items-end">
              <div className="sm:col-span-6">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label className="text-[11px] font-bold text-zinc-300">
                    {isEn ? 'Analyzed Track' : '분석 곡'}
                  </label>
                  <button
                    type="button"
                    onClick={refreshTracks}
                    className="inline-flex cursor-pointer items-center gap-1 text-[10.5px] font-semibold text-zinc-400 hover:text-zinc-200"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    <span>{isEn ? 'Refresh' : '새로고침'}</span>
                  </button>
                </div>
                <select
                  value={trackKey}
                  aria-label={isEn ? 'Select analyzed track' : '앨범 커버를 만들 분석 곡 선택'}
                  onChange={(e) => {
                    const nextKey = e.target.value;
                    setTrackKey(nextKey);
                    const picked = effectiveTracks.find((t) => t.key === nextKey);
                    if (picked?.genre) setSelectedGenre(picked.genre);
                    setTitle('');
                  }}
                  style={{ ...inputStyle, padding: '7px 10px', fontSize: '12px' }}
                >
                  {effectiveTracks.map((t) => (
                    <option key={t.key} value={t.key}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-bold text-zinc-300">
                  {isEn ? 'Chart Mood' : '차트 감성'}
                </label>
                <div className="grid grid-cols-2 gap-1 rounded-lg border border-white/[0.1] bg-[#14141a] p-0.5">
                  {[
                    { id: 'kr', label: 'KR' },
                    { id: 'global', label: 'GLOBAL' },
                  ].map((mOpt) => {
                    const on = market === mOpt.id;
                    return (
                      <button
                        key={mOpt.id}
                        type="button"
                        onClick={() => setMarket(mOpt.id)}
                        className={`cursor-pointer rounded-md py-1 text-[11px] font-extrabold transition ${
                          on
                            ? 'bg-[#1ed760] text-[#04150a]'
                            : 'text-zinc-400 hover:text-zinc-100'
                        }`}
                      >
                        {mOpt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="sm:col-span-3">
                <label className="mb-1 block text-[11px] font-bold text-zinc-300">
                  {isEn ? 'Genre' : '커버 장르'}
                </label>
                <select
                  value={selectedGenre}
                  onChange={(e) => setSelectedGenre(e.target.value)}
                  aria-label={isEn ? 'Cover Genre' : '커버 장르'}
                  style={{ ...inputStyle, padding: '7px 10px', fontSize: '12px' }}
                >
                  {COVER_GENRE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {isEn ? opt.en : opt.ko}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 2. Compact Horizontal Style Strip */}
            <div className="border-t border-white/[0.06] pt-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-zinc-300">
                  {isEn ? 'Art Direction' : '화풍 선택'}
                </span>
                <span className="text-[10.5px] font-semibold text-[#4ade80]">
                  {activeStyleLabel}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                {activeArtStyles.map((s) => {
                  const on = artStyle === s.id;
                  return (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setArtStyle(s.id)}
                      className={`flex cursor-pointer items-center gap-2 rounded-xl border px-2 py-1.5 text-left transition ${
                        on
                          ? 'border-[#1ed760] bg-[#0d2918]/75'
                          : 'border-white/[0.08] bg-[#14141a] hover:border-white/25'
                      }`}
                    >
                      <div className="relative h-8 w-8 shrink-0 overflow-hidden rounded-lg border border-white/[0.08]">
                        {renderSampleVisual(s.id, true)}
                      </div>
                      <span
                        className={`min-w-0 flex-1 truncate text-[11.5px] font-bold ${
                          on ? 'text-white' : 'text-zinc-300'
                        }`}
                      >
                        {s.label.replace(' 디렉팅', '').replace(' · 오브제', '')}
                      </span>
                      {on && (
                        <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[#1ed760] text-[#04150a]">
                          <Check className="h-2.5 w-2.5" strokeWidth={3} />
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 3. Inline Core Composition */}
            <div className="flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5">
              <span className="mr-1 text-[11px] font-bold text-zinc-300">
                {isEn ? 'Composition' : '핵심 구도'}
              </span>
              {activeCompositions.map((comp) => {
                const active = composition === comp.id;
                return (
                  <button
                    key={comp.id}
                    type="button"
                    onClick={() => setComposition(comp.id)}
                    className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                      active
                        ? 'border-[#1ed760]/60 bg-[#0d2918] text-[#4ade80]'
                        : 'border-white/[0.1] bg-[#14141a] text-zinc-400 hover:border-white/25 hover:text-zinc-200'
                    }`}
                  >
                    {comp.label}
                  </button>
                );
              })}
            </div>

            {/* 4. Scene Prompt + Single-Row Presets */}
            <div className="border-t border-white/[0.06] pt-2.5">
              <div className="mb-1 flex items-center justify-between gap-2">
                <label className="text-[11px] font-bold text-zinc-300">
                  {isEn ? 'Scene Keyword or Prompt (Optional)' : '넣고 싶은 장면 · 키워드 (선택)'}
                </label>
                <div className="flex items-center gap-2 text-[10.5px] text-zinc-500">
                  <span>{userPrompt.length}/280</span>
                  {userPrompt.trim() && (
                    <button
                      type="button"
                      onClick={() => setUserPrompt('')}
                      className="cursor-pointer rounded border border-white/12 px-1.5 py-0.5 text-zinc-300 hover:border-white/25"
                    >
                      {isEn ? 'Clear' : '지우기'}
                    </button>
                  )}
                </div>
              </div>
              <textarea
                rows={1}
                style={{
                  ...inputStyle,
                  resize: 'none',
                  lineHeight: 1.45,
                  minHeight: '42px',
                  padding: '8px 10px',
                  fontSize: '12px',
                }}
                value={userPrompt}
                onChange={(e) => setUserPrompt(e.target.value)}
                placeholder={
                  isEn
                    ? 'e.g. a coffee cup, rainy night window, neon city lights...'
                    : '예: 컵 / 빗방울 맺힌 차창 너머 도심 네온 야경 (비우면 곡 분위기에 맞춰 자동 구성)'
                }
                maxLength={280}
              />
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                {activeScenePresets.slice(0, 3).map((preset) => {
                  const isSelected = userPrompt.includes(preset.prompt);
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => applyScenePreset(preset.prompt)}
                      className={`shrink-0 cursor-pointer whitespace-nowrap rounded-full border px-2.5 py-1 text-[10.5px] font-semibold transition ${
                        isSelected
                          ? 'border-[#1ed760]/60 bg-[#0d2918] text-[#4ade80]'
                          : 'border-white/[0.1] bg-[#14141a] text-zinc-400 hover:border-white/25 hover:text-zinc-200'
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 5. Prompt Fidelity Strength (Compact 3-level) */}
            <div className="rounded-xl border border-white/[0.08] bg-[#121216] p-2.5">
              <div className="mb-1.5 flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-zinc-200">
                  {isEn ? 'Prompt Strength' : '프롬프트 반영 강도'}
                </span>
                <span className="text-[10px] font-medium text-zinc-500">
                  {isEn ? 'Album art vs literal' : '아트커버 해석 ↔ 설명 그대로'}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                {activeStrengthOptions.map((opt) => {
                  const active = promptStrength === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setPromptStrength(opt.id)}
                      className={`cursor-pointer rounded-lg border px-2 py-1.5 text-center text-[11px] font-bold transition ${
                        active
                          ? 'border-[#1ed760]/65 bg-[#0d2918] text-white'
                          : 'border-white/[0.08] bg-[#17171f] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                      }`}
                    >
                      <span>{opt.short}</span>
                      {opt.badge && (
                        <span className="ml-1 text-[9.5px] font-extrabold text-[#4ade80]">
                          {opt.badge}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
              <p
                title={activeStrengthObj.desc}
                className="mt-1.5 truncate text-[10.5px] leading-snug text-zinc-400"
              >
                {activeStrengthObj.desc}
              </p>
            </div>
          </section>

          {/* Right 5 Cols: Merged Preview + Typography + Instant Generate Dock */}
          <aside className="flex flex-col justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0d0d11] p-3.5 sm:p-4 lg:col-span-5">
            <div className="space-y-2.5">
              {/* Merged Preview + Signature Colors Card */}
              <div className="rounded-xl border border-white/[0.07] bg-[#121216] p-3">
                <div className="flex items-start gap-3">
                  <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-xl border border-white/[0.12]">
                    {renderSampleVisual(artStyle, true)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate text-[10px] font-bold uppercase tracking-wide text-[#4ade80]">
                        {market === 'global' ? 'GLOBAL 21-MARKET' : 'KR K-CHART'} · {activeGenreLabel}
                      </span>
                      <button
                        type="button"
                        onClick={() => setWizardStep(1)}
                        className="inline-flex shrink-0 cursor-pointer items-center gap-0.5 rounded-md border border-white/[0.1] bg-[#18181f] px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300 transition hover:border-white/25 hover:text-white"
                      >
                        <ArrowLeft className="h-2.5 w-2.5" />
                        <span>{isEn ? 'Styles' : '예시'}</span>
                      </button>
                    </div>
                    <div className="mt-0.5 truncate text-[14.5px] font-extrabold text-white">
                      {activeStyleLabel}
                    </div>
                    <div className="mt-0.5 flex flex-wrap gap-1.5 text-[10.5px] text-zinc-400">
                      <span>{Math.round(dna.tempo)} BPM</span>
                      <span>·</span>
                      <span>
                        {dna.valence >= 0.65
                          ? isEn ? 'Bright' : '밝은 무드'
                          : dna.valence >= 0.4
                            ? isEn ? 'Balanced' : '밸런스 무드'
                            : isEn ? 'Moody' : '차분한 무드'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="mt-2.5 border-t border-white/[0.06] pt-2.5">
                  <div className="mb-1.5 flex items-center justify-between text-[10.5px]">
                    <span className="font-bold text-zinc-300">
                      {isEn ? 'Chart Signature Colors' : '적용될 시그니처 컬러'}
                    </span>
                    <span className="font-mono-code text-zinc-400">
                      {genreTrendInfo.sampleCount.toLocaleString()} {isEn ? 'tracks' : '곡 DB'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {genreTrendInfo.sigColors.map((c, idx) => (
                      <div key={c + idx} className="flex-1 text-center">
                        <div
                          className="mb-0.5 h-5 rounded-md border border-white/15"
                          style={{ backgroundColor: c }}
                        />
                        <span className="font-mono-code text-[9.5px] text-zinc-400">{c}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Compact 2-Column Live Brief Pills */}
              <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#121216] px-2.5 py-2">
                  <span className="text-zinc-400">{isEn ? 'Composition' : '핵심 구도'}</span>
                  <span className="truncate font-semibold text-zinc-100">{activeCompositionObj.label}</span>
                </div>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#121216] px-2.5 py-2">
                  <span className="text-zinc-400">{isEn ? 'Strength' : '반영 강도'}</span>
                  <span className="truncate font-semibold text-[#4ade80]">{activeStrengthObj.short}</span>
                </div>
              </div>

              {/* Cover Text Overlay Card (Moved from Left Column) */}
              <div className="rounded-xl border border-white/[0.07] bg-[#121216] p-2.5">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-zinc-300">
                    {isEn ? 'Cover Typography (Optional)' : '커버 텍스트 (선택)'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setTypography((v) => !v)}
                    aria-pressed={typography}
                    className={`cursor-pointer rounded-md border px-2 py-0.5 text-[10px] font-extrabold transition ${
                      typography
                        ? 'border-[#1ed760]/50 bg-[#0d2918] text-[#4ade80]'
                        : 'border-white/[0.12] bg-[#18181f] text-zinc-400 hover:text-zinc-200'
                    }`}
                  >
                    {typography ? 'ON' : 'OFF'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    style={{ ...inputStyle, padding: '6.5px 9px', fontSize: '12px' }}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    aria-label={isEn ? 'Album Title (Optional)' : '앨범 타이틀 (선택)'}
                    placeholder={isEn ? 'Title (optional)' : '타이틀 (선택)'}
                    maxLength={40}
                  />
                  <input
                    style={{ ...inputStyle, padding: '6.5px 9px', fontSize: '12px' }}
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                    aria-label={isEn ? 'Artist Name' : '아티스트명'}
                    placeholder={isEn ? 'Artist name' : '아티스트명'}
                    maxLength={30}
                  />
                </div>
              </div>
            </div>

            {/* Bottom Generate Dock */}
            <div className="space-y-2 border-t border-white/[0.07] pt-2.5">
              <div className="flex items-center justify-between rounded-lg border border-white/[0.07] bg-[#121216] px-2.5 py-1.5 text-[11px]">
                <span className="text-zinc-300">
                  {useUnifiedEconomy ? (
                    hasFreeCoverVoucher ? (
                      <strong className="text-[#4ade80]">
                        {isEn ? 'Free Event Voucher Applied' : '오픈 이벤트 무료 이용권 적용'}
                      </strong>
                    ) : (
                      <>
                        {isEn ? 'Shells ' : '미션 조개 '}
                        <strong
                          className={`font-mono-code ${
                            Number(shellTokens) >= effectiveCost ? 'text-[#4ade80]' : 'text-amber-300'
                          }`}
                        >
                          {shellTokens}/{hubEconomy?.max_shells ?? 20}
                        </strong>
                        {isEn ? ` · Cost ${effectiveCost}` : ` · 1장 ${effectiveCost}개`}
                      </>
                    )
                  ) : (
                    <>
                      🐚 {shellTokens} / {effectiveCost}
                    </>
                  )}
                </span>
                <span className="font-mono-code text-[10.5px] text-zinc-400">
                  {useUnifiedEconomy
                    ? isHubAdmin
                      ? '∞'
                      : isEn
                        ? `${coverDailyRemaining}/1 left`
                        : `오늘 ${coverDailyRemaining}/1회`
                    : ''}
                </span>
              </div>

              {error && (
                isKkiriBusyError(error) ? (
                  <KkiriBusyBanner context="cover" />
                ) : (
                  <div className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2 text-[11.5px] font-medium text-rose-300">
                    {error}
                  </div>
                )
              )}

              <button
                type="button"
                onClick={handleRequestGenerate}
                disabled={loading}
                className={`flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl px-4 py-3 text-[13px] font-extrabold transition disabled:cursor-wait disabled:opacity-65 ${
                  (!isHubAdmin && Number(shellTokens) < effectiveCost) ||
                  (useUnifiedEconomy && !isHubAdmin && coverDailyRemaining <= 0)
                    ? 'border border-white/[0.12] bg-[#1f1f26] text-zinc-200 hover:border-white/25'
                    : 'bg-[#1ed760] text-[#04150a] shadow-[0_0_24px_rgba(30,215,96,0.22)] hover:bg-[#34e272]'
                }`}
              >
                {useUnifiedEconomy && !isHubAdmin && coverDailyRemaining <= 0 ? (
                  <span>{isEn ? 'Daily Limit Reached (00:00 KST)' : '오늘 생성 완료 (내일 0시 리셋)'}</span>
                ) : !isHubAdmin && Number(shellTokens) < effectiveCost ? (
                  <span>
                    {isEn
                      ? `Need ${Math.max(1, effectiveCost - Number(shellTokens))} more Shells`
                      : `조개 ${Math.max(1, effectiveCost - Number(shellTokens))}개 더 필요 (미션 적립)`}
                  </span>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4" />
                    <span>
                      {hasFreeCoverVoucher
                        ? isEn ? 'Generate Free with Voucher' : '무료 이용권으로 생성하기'
                        : isEn ? 'Generate AI Album Artwork' : 'AI 앨범 아트워크 생성하기'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* 생성 중 & 결과 쇼케이스 */}
      {(loading || result) && (
        <div className="glass-panel cover-step-card" style={{ padding: '16px', display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {loading && (
            <div style={{ padding: '28px 20px', borderRadius: '12px', background: 'rgba(15, 15, 22, 0.75)', border: '1px solid rgba(30,215,96,0.35)', textAlign: 'center' }}>
              <div className="kkiri-loading-stage" style={{ width: '84px', height: '84px', marginBottom: '10px' }}>
                <img src="/assets/studio/kkiri/kkiri-artist.webp" alt="KKIRI" style={{ objectFit: 'contain' }} />
              </div>

              <div style={{ fontSize: '15px', fontWeight: 900, color: '#1ed760', marginBottom: '6px' }}>
                {isEn ? 'KKIRI Studio is painting your custom album cover!' : 'KKIRI가 당신에게 딱 맞는 앨범 커버를 그리고 있어요!'}
              </div>
              <div style={{ fontSize: '13px', fontWeight: 800, color: '#ffffff', minHeight: '22px', marginBottom: '10px' }}>
                {activeCoverSteps[loadingStep]}
              </div>

              <div style={{ display: 'flex', justifyContent: 'center', gap: '8px', marginBottom: '12px' }}>
                {genreTrendInfo.sigColors.map((c, idx) => (
                  <span
                    key={c + idx}
                    style={{
                      width: '22px',
                      height: '22px',
                      borderRadius: '50%',
                      background: c,
                      border: '2px solid rgba(255,255,255,0.7)',
                      boxShadow: `0 0 12px ${c}`,
                      display: 'inline-block',
                    }}
                  />
                ))}
              </div>

              <div className="loading-step-bar" style={{ maxWidth: '460px', margin: '0 auto 10px' }}>
                <div
                  className="loading-step-fill"
                  style={{
                    width: `${Math.min(95, Math.round(8 + 87 * (1 - Math.exp(-loadingElapsedSec / 10))))}%`,
                    transition: 'width 0.5s ease',
                  }}
                />
              </div>
              <div style={{ fontSize: '11px', color: '#a1a1aa', marginBottom: '14px' }}>
                {isEn
                  ? `Elapsed ${loadingElapsedSec}s · Usually takes 10–20s`
                  : `경과 ${loadingElapsedSec}초 · 보통 10~20초 소요`}
              </div>

              <div className="stepper-checklist" style={{ maxWidth: '460px', margin: '0 auto', textAlign: 'left', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {activeCoverSteps.map((msg, idx) => (
                  <div
                    key={idx}
                    className={`stepper-item ${loadingStep === idx ? 'active' : loadingStep > idx ? 'done' : ''}`}
                    style={{
                      fontSize: '11.5px',
                      padding: '7px 10px',
                      borderRadius: '8px',
                      background: loadingStep === idx ? 'rgba(30,215,96,0.14)' : 'rgba(255,255,255,0.03)',
                      color: loadingStep === idx ? '#1ed760' : loadingStep > idx ? '#d4d4d8' : '#71717a',
                      fontWeight: loadingStep === idx ? 800 : 600,
                    }}
                  >
                    {loadingStep > idx ? '✓ ' : loadingStep === idx ? '▶ ' : '• '}
                    {msg}
                  </div>
                ))}
              </div>
            </div>
          )}

          {!loading && result && (
            <>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  className="cover-wizard-back-btn"
                  onClick={() => {
                    setResult(null);
                    setWizardStep(2);
                  }}
                >
                  {isEn ? '← New Cover Settings' : '← 설정 바꿔서 새로 만들기'}
                </button>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                  <Badge color="#38bdf8">
                    {result.market === 'global'
                      ? (isEn ? 'Global Chart Spec' : '글로벌 차트 기준')
                      : (isEn ? 'K-Chart Spec' : '국내 K-차트 기준')}
                  </Badge>
                  {result.mode === 'mock' && <Badge color="#fbbf24">{isEn ? 'Sample Preview' : '샘플(Mock) 모드'}</Badge>}
                </div>
              </div>
              <div style={{ fontSize: '14.5px', fontWeight: 900, color: '#e4e4e7' }}>
                {isEn
                  ? 'Custom Cover Ready · Tune Typography & Preview Mockups Below'
                  : '마스터 앨범 커버 완성 · 아래에서 타이포·마감 필터와 목업을 확인하세요'}
              </div>
              {result.covers.length > 1 && (
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(3, 1fr)',
                    gap: '8px',
                  }}
                >
                  {result.covers.map((c) => {
                    const on = c.id === selectedId;
                    return (
                      <div key={c.id} onClick={() => setSelectedId(c.id)} style={{ cursor: 'pointer' }}>
                        <img src={c.image} alt={c.label} style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: '10px', border: on ? '3px solid #1ed760' : '3px solid transparent', boxShadow: on ? '0 0 18px rgba(30,215,96,0.45)' : 'none', display: 'block', boxSizing: 'border-box' }} />
                        <div style={{ fontSize: '10.5px', fontWeight: 800, textAlign: 'center', marginTop: '5px', color: on ? '#1ed760' : '#a1a1aa' }}>{c.label}</div>
                      </div>
                    );
                  })}
                </div>
              )}

              {selected && (
                <>
                  {/* 실시간 아트워크 마감 & 타이포 스튜디오 */}
                  <div className="cover-finish-panel">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '13px', fontWeight: 900, color: '#ffffff' }}>
                        {isEn ? 'Pro Typography & Finish Studio' : '실시간 타이포 & 아트워크 마감 스튜디오'}
                      </span>
                      <span style={{ fontSize: '11px', fontWeight: 700, color: '#1ed760' }}>
                        {isEn ? 'Free real-time tuning · 3000px lossless' : '조개 소모 없이 실시간 수정 · 3000px 적용'}
                      </span>
                    </div>

                    <div className="cover-finish-hero">
                      <img
                        src={finishedPreviewUrl || selected.image}
                        alt={selected.label}
                        className="cover-finish-hero-img"
                      />
                    </div>

                    <div>
                      <div className="cover-finish-section-label">
                        {isEn ? 'Typography Layout' : '타이포 레이아웃'}
                      </div>
                      <div className="cover-finish-pills">
                        {TYPO_PRESETS.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            className={`cover-finish-pill ${typoStyle === p.id ? 'active' : ''}`}
                            onClick={() => setTypoStyle(p.id)}
                          >
                            {isEn ? p.en : p.ko}
                          </button>
                        ))}
                      </div>
                    </div>

                    {typoStyle !== 'none' && (
                      <div className="cover-finish-inputs">
                        <input
                          style={inputStyle}
                          value={title}
                          onChange={(e) => setTitle(e.target.value)}
                          placeholder={isEn ? 'Edit Title...' : '타이틀 입력/수정'}
                          maxLength={40}
                          aria-label={isEn ? 'Cover Title' : '커버 타이틀'}
                        />
                        <input
                          style={inputStyle}
                          value={artist}
                          onChange={(e) => setArtist(e.target.value)}
                          placeholder={isEn ? 'Edit Artist...' : '아티스트 입력/수정'}
                          maxLength={30}
                          aria-label={isEn ? 'Cover Artist' : '커버 아티스트'}
                        />
                      </div>
                    )}

                    <div>
                      <div className="cover-finish-section-label">
                        {isEn ? 'Artwork Finishing Filter' : '아트워크 마감 필터'}
                      </div>
                      <div className="cover-finish-pills">
                        {FINISH_PRESETS.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            className={`cover-finish-pill ${finishPreset === f.id ? 'active' : ''}`}
                            onClick={() => setFinishPreset(f.id)}
                          >
                            {isEn ? f.en : f.ko}
                          </button>
                        ))}
                        <button
                          type="button"
                          className={`cover-finish-pill ${showExplicit ? 'active' : ''}`}
                          onClick={() => setShowExplicit((v) => !v)}
                        >
                          {showExplicit ? '✓ Explicit' : '+ Explicit'}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '6px' }}>
                    {(isEn ? [['spotify', 'Spotify'], ['melon', 'Melon']] : [['spotify', '스포티파이'], ['melon', '멜론']]).map(([k, l]) => (
                      <button key={k} type="button" onClick={() => setMockupMode(k)} style={{ flex: 1, padding: '7px', borderRadius: '8px', cursor: 'pointer', fontSize: '12px', fontWeight: 800, color: mockupMode === k ? '#1ed760' : '#a1a1aa', background: mockupMode === k ? 'rgba(30,215,96,0.12)' : 'transparent', border: mockupMode === k ? '1px solid rgba(30,215,96,0.5)' : '1px solid rgba(255,255,255,0.1)' }}>
                        {l}
                      </button>
                    ))}
                  </div>

                  {/* 모바일 스트리밍 플레이어 목업 */}
                  <div style={{ width: '250px', margin: '0 auto', borderRadius: '34px', padding: '10px', background: '#0b0b0f', border: '3px solid #27272a', boxShadow: '0 10px 40px rgba(0,0,0,0.6)' }}>
                    <div style={{ borderRadius: '26px', padding: '18px 16px 16px', background: isSpotify ? `linear-gradient(180deg, ${palette[0]}55, #121212 70%)` : 'linear-gradient(180deg, #1a2e1a, #0d0d0d 70%)', color: '#fff' }}>
                      <div style={{ fontSize: '10px', textAlign: 'center', opacity: 0.7, marginBottom: '12px' }}>
                        {isSpotify ? (isEn ? '▾  Now Playing' : '▾  지금 재생 중') : (isEn ? '‹  Melon Player' : '‹  멜론 플레이어')}
                      </div>
                      <img src={finishedPreviewUrl || selected.image} alt="mockup cover" style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'cover', borderRadius: isSpotify ? '6px' : '50%', boxShadow: '0 8px 24px rgba(0,0,0,0.5)', display: 'block' }} />
                      <div style={{ marginTop: '14px', textAlign: isSpotify ? 'left' : 'center' }}>
                        <div style={{ fontSize: '15px', fontWeight: 800, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{mockTitle}</div>
                        <div style={{ fontSize: '12px', opacity: 0.7 }}>{mockArtist}</div>
                      </div>
                      <div style={{ height: '4px', borderRadius: '2px', background: 'rgba(255,255,255,0.2)', marginTop: '12px' }}>
                        <div style={{ width: '38%', height: '100%', borderRadius: '2px', background: isSpotify ? '#fff' : '#00cd3c' }} />
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '9px', opacity: 0.6, marginTop: '4px' }}><span>1:14</span><span>3:12</span></div>
                      <div style={{ display: 'flex', justifyContent: 'space-around', alignItems: 'center', marginTop: '8px', fontSize: '18px' }}>
                        <span>⏮</span>
                        <span style={{ width: '40px', height: '40px', borderRadius: '50%', background: isSpotify ? '#fff' : '#00cd3c', color: '#000', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '16px' }}>▶</span>
                        <span>⏭</span>
                      </div>
                    </div>
                  </div>

                  <button type="button" onClick={() => handleRequestExport('square')} disabled={!!exporting} style={{ padding: '12px', borderRadius: '10px', border: 'none', cursor: 'pointer', background: '#1ed760', color: '#04130a', fontWeight: 900, fontSize: '12.5px' }}>
                    {exporting === 'square'
                      ? (isEn ? 'Exporting...' : '저장 중...')
                      : (isEn ? '↓ Export 3000px Master Artwork (1:1 PNG)' : '↓ 유통사 등록용 고해상도 자켓 다운로드 (1:1 정사각형 PNG)')}
                  </button>
                  <button type="button" onClick={() => handleRequestExport('vertical')} disabled={!!exporting} style={{ padding: '12px', borderRadius: '10px', cursor: 'pointer', background: '#16161d', border: '1px solid rgba(255,255,255,0.14)', color: '#f4f4f5', fontWeight: 800, fontSize: '12.5px' }}>
                    {exporting === 'vertical'
                      ? (isEn ? 'Exporting...' : '저장 중...')
                      : (isEn ? '↓ Export Vertical Promo Canvas (9:16 PNG)' : '↓ 릴스·쇼츠·틱톡 배경용 세로 버전 저장 (9:16 세로형 PNG)')}
                  </button>
                  {hubEmbedded && onSendToPhotoCover && (
                    <button
                      type="button"
                      onClick={() => void handleSendToPhotoCover()}
                      disabled={!!exporting}
                      style={{
                        padding: '11px',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        background: 'rgba(56,189,248,0.14)',
                        border: '1px solid rgba(56,189,248,0.48)',
                        color: '#bae6fd',
                        fontWeight: 900,
                        fontSize: '12.5px',
                      }}
                    >
                      {exporting === 'editor'
                        ? (isEn ? 'Opening Cover Editor...' : '커버 에디터로 여는 중...')
                        : (isEn ? 'Edit in Cover Editor →' : '커버 에디터에서 꾸미기 →')}
                    </button>
                  )}
                  {hubEmbedded && (
                    <button
                      type="button"
                      onClick={() => void handleSendCoverToRelease()}
                      disabled={!!exporting}
                      style={{
                        padding: '11px',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        background: 'rgba(30,215,96,0.12)',
                        border: '1px solid rgba(30,215,96,0.45)',
                        color: '#4ade80',
                        fontWeight: 900,
                        fontSize: '12.5px',
                      }}
                    >
                      {exporting === 'release'
                        ? (isEn ? 'Sending to Release...' : '릴리즈 대기열로 보내는 중...')
                        : (isEn ? 'Send Cover to Release →' : '릴리즈 커버로 보내기 →')}
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}

      {/* 업그레이드 모달 */}
      {showUpgrade && (
        <div onClick={() => setShowUpgrade(false)} style={{ position: 'fixed', inset: 0, zIndex: 1000, background: 'rgba(0,0,0,0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}>
          <div onClick={(e) => e.stopPropagation()} className="glass-panel" style={{ maxWidth: '360px', width: '100%', padding: '22px', borderRadius: '16px', background: '#14141a', border: '1px solid rgba(30,215,96,0.4)' }}>
            <div style={{ fontSize: '17px', fontWeight: 900, color: '#1ed760', marginBottom: '8px' }}>
              {isEn ? 'Mission Shells Required' : '미션 조개로 무료 이용'}
            </div>
            <div style={{ fontSize: '13px', color: '#d4d4d8', lineHeight: 1.7, marginBottom: '16px' }}>
              {isEn
                ? 'Big-Data AI Cover Art & 3000px PNG export use 5 free Mission Shells (max 1/day). Earn Shells free in Today’s Missions.'
                : '빅데이터 AI 앨범 커버 생성과 고해상도 PNG 다운로드는 무료 미션 조개(🐚 5개 · 일 최대 1회)로 이용할 수 있어요. 오늘의 미션에서 무료로 조개를 모아 보세요.'}
            </div>
            <button
              type="button"
              onClick={() => {
                setShowUpgrade(false);
                if (useUnifiedEconomy) {
                  openMissionsModal();
                } else if (onOpenShop) {
                  onOpenShop({ featureName: isEn ? 'AI Album Cover' : 'AI 앨범 아트워크' });
                } else {
                  toast.info(
                    isEn
                      ? 'Complete daily missions to earn free Shells and unlock AI artwork.'
                      : '오늘의 미션으로 무료 조개를 모아 AI 아트워크를 이용해 보세요.',
                  );
                }
              }}
              style={{ width: '100%', padding: '12px', borderRadius: '10px', border: 'none', background: '#1ed760', color: '#04130a', fontWeight: 900, cursor: 'pointer', marginBottom: '8px' }}
            >
              {useUnifiedEconomy
                ? (isEn ? 'Open Daily Missions' : '오늘의 미션 열기')
                : (isEn ? 'Get Shells' : '조개 상점 열기')}
            </button>
            {import.meta.env.DEV && (
              <button type="button" onClick={activatePro} style={{ width: '100%', padding: '10px', borderRadius: '10px', border: '1px dashed #71717a', background: 'transparent', color: '#a1a1aa', cursor: 'pointer', marginBottom: '8px', fontSize: '12px' }}>
                {isEn ? '(DEV) Enable PRO Preview' : '(개발용) PRO 체험 활성화'}
              </button>
            )}
            <button type="button" onClick={() => setShowUpgrade(false)} style={{ width: '100%', padding: '8px', background: 'transparent', border: 'none', color: '#71717a', cursor: 'pointer', fontSize: '12px' }}>
              {isEn ? 'Close' : '닫기'}
            </button>
          </div>
        </div>
      )}

      {/* AI 생성물 다운로드 1회 법적 고지 모달 */}
      {pendingExportType && (
        <div
          onClick={() => setPendingExportType('')}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 1100,
            background: 'rgba(0, 0, 0, 0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '16px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{
              maxWidth: '390px',
              width: '100%',
              padding: '20px',
              borderRadius: '16px',
              background: '#14141a',
              border: '1px solid rgba(56, 189, 248, 0.45)',
            }}
          >
            <div style={{ fontSize: '15.5px', fontWeight: 900, color: '#38bdf8', marginBottom: '10px' }}>
              {isEn ? 'AI Artwork Download Notice' : '생성형 AI 아트워크 다운로드 안내'}
            </div>
            <div style={{ fontSize: '12.5px', color: '#e4e4e7', lineHeight: 1.65, marginBottom: '14px' }}>
              {isEn ? (
                <>
                  <p style={{ margin: '0 0 8px' }}>• This artwork was created using generative AI.</p>
                  <p style={{ margin: '0 0 8px' }}>• An IPTC/XMP provenance tag (<strong>trainedAlgorithmicMedia</strong>) is automatically embedded in the PNG file.</p>
                  <p style={{ margin: 0 }}>• Pure AI-generated images may have copyright registration limits; please check your distributor&apos;s AI cover guidelines.</p>
                </>
              ) : (
                <>
                  <p style={{ margin: '0 0 8px' }}>• 본 이미지는 <strong>생성형 AI를 활용하여 제작</strong>되었습니다.</p>
                  <p style={{ margin: '0 0 8px' }}>• 다운로드되는 PNG 파일 내부에는 법적 표시 기준에 맞춘 AI 식별 메타데이터(<strong>IPTC/XMP trainedAlgorithmicMedia</strong>)가 자동 삽입됩니다.</p>
                  <p style={{ margin: 0 }}>• 순수 AI 생성물은 단독 저작권 등록이 제한될 수 있으며, 음원 유통사별 AI 커버 정책을 함께 확인해 주세요.</p>
                </>
              )}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                onClick={() => setPendingExportType('')}
                style={{
                  flex: 1,
                  padding: '10px',
                  borderRadius: '10px',
                  border: '1px solid rgba(255,255,255,0.14)',
                  background: 'transparent',
                  color: '#a1a1aa',
                  fontWeight: 700,
                  cursor: 'pointer',
                  fontSize: '12.5px',
                }}
              >
                {isEn ? 'Cancel' : '취소'}
              </button>
              <button
                type="button"
                onClick={confirmAiNoticeAndExport}
                style={{
                  flex: 1.6,
                  padding: '10px',
                  borderRadius: '10px',
                  border: 'none',
                  background: '#1ed760',
                  color: '#04130a',
                  fontWeight: 900,
                  cursor: 'pointer',
                  fontSize: '12.5px',
                }}
              >
                {isEn ? 'Confirm & Download' : '확인하고 다운로드'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ShellConfirmModal
        isOpen={showShellConfirm}
        onClose={() => setShowShellConfirm(false)}
        onConfirm={executeGenerate}
        cost={effectiveCost}
        currentBalance={Number(shellTokens ?? 0)}
        lang={lang}
        onOpenShop={onOpenShop}
        title={
          useUnifiedEconomy
            ? hasFreeCoverVoucher
              ? isEn
                ? 'Use Free Event Voucher (0 Shells)'
                : '🎁 오픈 이벤트 무료 이용권 사용'
              : isEn
                ? `Use ${effectiveCost} Mission Shells`
                : `미션 조개 ${effectiveCost}개 사용`
            : isEn
              ? `🐚 ${effectiveCost} Shells required`
              : `🐚 조개 ${effectiveCost}개가 필요해요!`
        }
        message={
          useUnifiedEconomy
            ? hasFreeCoverVoucher
              ? isEn
                ? 'Use your 1-time My Studio launch event voucher to generate 1 custom album cover with 0 Shells. (1/day limit)\nReady to start?'
                : '내 작업실 공개 이벤트 무료 이용권으로 조개 소모 없이 앨범 커버 1장을 정밀 생성합니다. (하루 최대 1회 제한)\n지금 바로 시작할까요?'
              : isEn
                ? `Create 1 custom album cover artwork using ${effectiveCost} Mission Shells. (1/day limit)\nReady to start?`
                : `미션 조개 ${effectiveCost}개로 앨범 커버 1장을 정밀 생성합니다. (하루 최대 1회 제한)\n지금 바로 시작할까요?`
            : isEn
              ? 'KKIRI will paint 1 custom cover artwork.\nReady to start?'
              : 'KKIRI가 물감 풀어서 앨범 커버 1장을 그려드릴게요.\n지금 바로 시작할까요?'
        }
        confirmLabel={
          useUnifiedEconomy
            ? hasFreeCoverVoucher
              ? isEn
                ? 'Generate Free (0 Shells)'
                : '무료 이용권으로 생성 시작'
              : isEn
                ? `Spend ${effectiveCost} Shells & Start`
                : `미션 조개 ${effectiveCost}개 쓰고 시작`
            : isEn
              ? `🐚 Spend ${effectiveCost} & Start`
              : `🐚 ${effectiveCost}개 쓰고 시작`
        }
        cancelLabel={isEn ? 'Cancel' : '취소'}
      />
    </div>
  );
}
