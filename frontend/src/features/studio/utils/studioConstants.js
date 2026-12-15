export const API_BASE_URL =
  import.meta.env.VITE_AI_API_BASE_URL ||
  import.meta.env.VITE_API_URL ||
  'https://kkiri722-kkiri722-hit-backend.hf.space';

export const GENRE_LIST = [
  { value: 'auto', label: '✨ AI 자동 장르 감지 (추천)' },
  { value: 'k-pop', label: 'K-Pop (케이팝)' },
  { value: 'pop', label: 'Pop (글로벌 팝)' },
  { value: 'hip-hop', label: 'Hip-Hop (힙합/랩)' },
  { value: 'r-n-b', label: 'R&B / Soul (알앤비)' },
  { value: 'indie', label: 'Indie Pop (인디 팝)' },
  { value: 'edm', label: 'EDM / Dance (일렉트로닉)' },
  { value: 'rock', label: 'Rock / Band (록/밴드)' },
  { value: 'acoustic', label: 'Acoustic / Folk (어쿠스틱)' },
  { value: 'jazz', label: 'Jazz / Groove (재즈)' },
];

export const GENRE_LIST_EN = [
  { value: 'auto', label: '✨ AI Auto-Detect Genre (Recommended)' },
  { value: 'k-pop', label: 'K-Pop' },
  { value: 'pop', label: 'Pop (Global)' },
  { value: 'hip-hop', label: 'Hip-Hop / Rap' },
  { value: 'r-n-b', label: 'R&B / Soul' },
  { value: 'indie', label: 'Indie Pop' },
  { value: 'edm', label: 'EDM / Dance' },
  { value: 'rock', label: 'Rock / Band' },
  { value: 'acoustic', label: 'Acoustic / Folk' },
  { value: 'jazz', label: 'Jazz / Groove' },
];

export const getKeyName = (keyCode, mode) => {
  const keys = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
  const root = keys[keyCode] || 'C';
  const modeStr = mode === 1 ? 'Major' : 'Minor';
  return `${root} ${modeStr}`;
};
