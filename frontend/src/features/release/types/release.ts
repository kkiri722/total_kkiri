export type TargetMarket = 'KR' | 'GLOBAL' | 'BOTH';
export type CellSeverity = 'PASS' | 'AUTO_FIXED' | 'WARN' | 'ERROR';
export type ExtractionMode = 'EXPLICIT' | 'INFERRED' | 'MISSING';
export type TrustTier = 'green_auto' | 'yellow_check' | 'red_manual';
export type AIUsageLevel = 'NONE' | 'PARTIAL' | 'FULL';
export type TrackAIParticipation = 'HUMAN' | 'HUMAN_AND_AI' | 'AI';
export type TrackAIParticipationOpt = 'HUMAN' | 'HUMAN_AND_AI' | 'AI' | 'NA';
export type ExplicitStatus = 'NOT_EXPLICIT' | 'EXPLICIT' | 'CLEAN';

export interface TrackAIDisclosure {
  used_ai: boolean;
  composition: TrackAIParticipation;
  lyrics: TrackAIParticipationOpt;
  vocal: TrackAIParticipationOpt;
  arrangement: TrackAIParticipation;
}
export type ColorMode = 'RGB' | 'CMYK' | 'YCCK' | 'GRAYSCALE' | 'UNKNOWN';
export type LayoutType = 'MULTI_TABLE' | 'FLAT_ROW' | 'UNKNOWN';

export interface ExtractedField<T = string> {
  value: T | null;
  original_value?: T | null;
  source_quote?: string | null;
  char_start?: number | null;
  char_end?: number | null;
  mode: ExtractionMode;
  confidence: number;
  trust_tier?: TrustTier;
  trust_warnings?: string[];
}

export interface RiskGates {
  uses_leased_beat_or_nonexclusive_sample: boolean;
  youtube_content_id: boolean;
  meta_rights_manager: boolean;
  ai_usage_audio: AIUsageLevel | null;
  ai_usage_composition: AIUsageLevel | null;
  ai_usage_artwork: AIUsageLevel | null;
  has_prev_melon_release: boolean;
  melon_artist_url?: string | null;
  komca_alias_registered: boolean;
  komca_planned: boolean;
  target_tidal: boolean;
}

export interface TrackMetadata {
  disc_no: number;
  track_no: number;
  is_title_track: boolean;
  title_kr: ExtractedField<string>;
  title_en: ExtractedField<string>;
  version: ExtractedField<string>;
  primary_artists: ExtractedField<string[]>;
  is_permanent_group: boolean;
  featured_artists: ExtractedField<string[]>;
  with_artists: ExtractedField<string[]>;
  remixer: ExtractedField<string[]>;
  lyricist: ExtractedField<string[]>;
  composer: ExtractedField<string[]>;
  arranger: ExtractedField<string[]>;
  producer: ExtractedField<string[]>;
  mixer: ExtractedField<string[]>;
  masterer: ExtractedField<string[]>;
  rights_shares: Record<string, number>;
  isrc: ExtractedField<string>;
  uci: ExtractedField<string>;
  track_code: ExtractedField<string>;
  explicit: ExplicitStatus;
  is_instrumental: boolean;
  is_cover: boolean;
  language_audio: ExtractedField<string>;
  lyrics: ExtractedField<string>;
  audio_filename: ExtractedField<string>;
  duration: ExtractedField<string>;
  remarks: ExtractedField<string>;
  ai_disclosure?: TrackAIDisclosure | null;
}

export interface AlbumMetadata {
  title_kr: ExtractedField<string>;
  title_en: ExtractedField<string>;
  primary_artists: ExtractedField<string[]>;
  primary_artists_en: ExtractedField<string[]>;
  is_permanent_group: boolean;
  melon_artist_url: ExtractedField<string>;
  album_type: ExtractedField<string>;
  release_date: ExtractedField<string>;
  release_time: ExtractedField<string>;
  service_date: ExtractedField<string>;
  release_country: ExtractedField<string>;
  label_name: ExtractedField<string>;
  label_name_en?: ExtractedField<string>;
  p_line: ExtractedField<string>;
  c_line: ExtractedField<string>;
  genre_primary: ExtractedField<string>;
  genre_sub: ExtractedField<string>;
  upc: ExtractedField<string>;
  uci: ExtractedField<string>;
  album_code: ExtractedField<string>;
  release_category: ExtractedField<string>;
  description: ExtractedField<string>;
  artist_bio?: ExtractedField<string>;
  instagram_url: ExtractedField<string>;
  youtube_url: ExtractedField<string>;
  cover_designer: ExtractedField<string>;
}

export interface UnmappedSpan {
  text: string;
  char_start: number;
  char_end: number;
  hint?: string | null;
}

export interface ParticipantProfile {
  name: string;
  real_name?: string | null;
  role?: string | null;
  is_new?: boolean | null;
  melon_url?: string | null;
  spotify_url?: string | null;
  apple_music_url?: string | null;
  youtube_music_url?: string | null;
  party_id?: string | null;
  ddex_roles?: string[];
  isni?: string | null;
  ipi?: string | null;
}

export interface EditorialPitchMeta {
  primary_mood?: string | null;
  key_instruments?: string[];
  language_iso?: string;
  marketing_drivers?: string | null;
}

export interface CanonicalRelease {
  album: AlbumMetadata;
  tracks: TrackMetadata[];
  risk_gates: RiskGates;
  participants?: ParticipantProfile[];
  editorial_pitch?: EditorialPitchMeta;
  unmapped_spans: UnmappedSpan[];
  raw_memo: string;
}

export interface QAIssue {
  rule_id: string;
  severity: 'ERROR' | 'WARN';
  cell_ref?: string | null;
  field_key: string;
  message: string;
  suggestion_value?: string | null;
  can_apply_all: boolean;
}

export interface QASummary {
  error_count: number;
  warn_count: number;
  auto_fixed_count: number;
  pass_count: number;
  can_export_clean: boolean;
}

export interface AudioFileQAReport {
  filename: string;
  sample_rate: number;
  bit_depth: number;
  channels: number;
  format_tag: number;
  duration_sec: number;
  true_peak_dbtp?: number | null;
  integrated_lufs?: number | null;
  has_hard_clipping?: boolean;
  leading_silence_sec?: number | null;
  trailing_silence_sec?: number | null;
  sha256?: string | null;
  byte_size?: number | null;
  status: 'PASS' | 'WARN' | 'ERROR';
  issues: string[];
}

export interface CoverArtQAReport {
  filename: string;
  width: number;
  height: number;
  color_mode: ColorMode;
  file_size_mb: number;
  has_transparency?: boolean;
  has_exif_orientation?: boolean;
  has_embedded_icc?: boolean;
  ocr_detected_text?: string[];
  is_blurry?: boolean;
  has_ai_metadata?: boolean;
  sha256?: string | null;
  byte_size?: number | null;
  status: 'PASS' | 'WARN' | 'ERROR';
  issues: string[];
}

export interface LocalMediaQAReport {
  audio_files: AudioFileQAReport[];
  cover_art?: CoverArtQAReport | null;
}

export interface ProvenanceSpan {
  char_start: number;
  char_end: number;
}

export interface SheetCellPreview {
  ref: string;
  row: number;
  col: number;
  value: string;
  original_value?: string | null;
  row_span: number;
  col_span: number;
  is_header: boolean;
  mapped_key?: string | null;
  track_index?: number | null;
  severity: CellSeverity;
  trust_tier?: TrustTier | null;
  trust_warnings?: string[];
  issue?: QAIssue | null;
  provenance?: ProvenanceSpan | null;
  bg_hex?: string | null;
  is_bold?: boolean;
  text_align?: 'left' | 'center' | 'right' | string | null;
}

export interface ColumnMapping {
  header_ref: string;
  header_text: string;
  mapped_key: string;
  confidence: number;
  trust_tier?: TrustTier | null;
  source: 'FINGERPRINT' | 'SYNONYM' | 'LLM' | 'USER_OVERRIDE' | 'UNMAPPED';
  target_cell_ref?: string | null;
  col_index?: number | null;
  row_index?: number | null;
}

export interface SheetPreview {
  name: string;
  max_row: number;
  max_col: number;
  layout_type: LayoutType;
  cells: SheetCellPreview[];
  column_mappings: ColumnMapping[];
  data_validations: Record<string, string[]>;
  col_widths?: Record<number, number>;
}

export interface TemplateInspection {
  filename: string;
  file_format: 'xlsx' | 'csv' | 'docx';
  template_fingerprint: string;
  sheet_names: string[];
  sheets: SheetPreview[];
  matched_from_cache: boolean;
}

export interface WebPortalCopyCard {
  id: string;
  title: string;
  category: string;
  content: string;
  char_count: number;
  recommended_max_chars?: number | null;
  platform_hint?: string | null;
}

export interface WebPortalCopyCardsResponse {
  cards: WebPortalCopyCard[];
}

export interface AutoFixItem {
  rule_id: string;
  field_key: string;
  label: string;
  before: string;
  after: string;
}

export interface ParseMemoResponse {
  release: CanonicalRelease;
  parser_used: 'rule' | 'openai' | 'gemini';
  qa_issues: QAIssue[];
  qa_summary: QASummary;
  auto_fixes?: AutoFixItem[];
  llm_attempted?: boolean;
  llm_error?: string | null;
  llm_model?: string | null;
  cache_hit?: boolean;
}

export interface CompileSheetResponse {
  template_fingerprint: string;
  file_format?: 'xlsx' | 'csv' | 'docx';
  layout_type: LayoutType;
  sheets: SheetPreview[];
  qa_issues: QAIssue[];
  qa_summary: QASummary;
  web_portal_cards: WebPortalCopyCardsResponse;
  patched_xlsx_base64?: string | null;
  patched_docx_base64?: string | null;
  warnings: string[];
}

export interface PresetItem {
  id: string;
  name: string;
  description: string;
  target_market: string;
  filename: string;
  category?: string;
}

export interface ResolvedChangeItem {
  id: string;
  ruleId: string;
  targetLabel: string;
  kind: 'FIXED' | 'DISMISSED';
  beforeValue: string;
  afterValue: string;
  cellRef?: string;
  dismissKey?: string;
  snapshot?: unknown;
  timestamp: number;
}

export const CANONICAL_KEY_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'UNMAPPED', label: '매핑 해제 (UNMAPPED)' },
  { key: 'album.title_kr', label: 'album.title_kr (앨범명)' },
  { key: 'album.title_en', label: 'album.title_en (영문 앨범명)' },
  { key: 'album.primary_artists', label: 'album.primary_artists (앨범 아티스트)' },
  { key: 'album.type', label: 'album.type (앨범타입)' },
  { key: 'album.release_date', label: 'album.release_date (발매일)' },
  { key: 'album.label_name', label: 'album.label_name (레이블/기획사)' },
  { key: 'album.genre_primary', label: 'album.genre_primary (대표장르)' },
  { key: 'album.upc', label: 'album.upc (UPC/바코드)' },
  { key: 'album.album_code', label: 'album.album_code (앨범코드)' },
  { key: 'album.description', label: 'album.description (앨범 소개글)' },
  { key: 'tracks[].disc_no', label: 'tracks[].disc_no (Disk#)' },
  { key: 'tracks[].track_no', label: 'tracks[].track_no (Track#)' },
  { key: 'tracks[].title_kr', label: 'tracks[].title_kr (트랙명)' },
  { key: 'tracks[].title_en', label: 'tracks[].title_en (영문 트랙명)' },
  { key: 'tracks[].primary_artists', label: 'tracks[].primary_artists (트랙 아티스트)' },
  { key: 'tracks[].featured_artists', label: 'tracks[].featured_artists (피처링)' },
  { key: 'tracks[].lyricist', label: 'tracks[].lyricist (작사자)' },
  { key: 'tracks[].composer', label: 'tracks[].composer (작곡자)' },
  { key: 'tracks[].arranger', label: 'tracks[].arranger (편곡자)' },
  { key: 'tracks[].producer', label: 'tracks[].producer (프로듀서)' },
  { key: 'tracks[].isrc', label: 'tracks[].isrc (ISRC 코드)' },
  { key: 'tracks[].explicit', label: 'tracks[].explicit (19금 여부)' },
  { key: 'tracks[].is_title_track', label: 'tracks[].is_title_track (타이틀곡)' },
  { key: 'tracks[].remarks', label: 'tracks[].remarks (비고)' },
];
