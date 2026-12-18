import { BookmarkCheck } from 'lucide-react';
import type { TrackMetadata } from '../types/release';

export interface QuickMissingMeta {
  artist: string;
  release_date: string;
  release_time: '12:00' | '18:00' | '00:00';
  genre: string;
  label: string;
}

export type QuickTrackEditableField =
  | 'title_kr'
  | 'featured_artists'
  | 'lyricist'
  | 'composer'
  | 'arranger';

interface QuickMissingMetaCardProps {
  sectionMode?: 'all' | 'album' | 'tracks';
  hideCardChrome?: boolean;
  albumTitle?: string;
  onChangeAlbumTitle?: (nextTitle: string) => void;
  meta: QuickMissingMeta;
  onChangeMeta: (next: QuickMissingMeta) => void;
  tracks?: TrackMetadata[];
  onToggleTitleTrack?: (trackIndex: number) => void;
  onToggleExplicit?: (trackIndex: number) => void;
  onBulkExplicit?: (explicit: boolean) => void;
  onUpdateTrackField?: (
    trackIndex: number,
    field: QuickTrackEditableField,
    value: string
  ) => void;
}

const GENRES = [
  '랩·힙합',
  'R&B/Soul',
  '인디음악',
  '발라드',
  '록/메탈',
  '일렉트로니카',
  'POP',
];

function daysUntilRelease(dateStr: string): number | null {
  const m = dateStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}

export function QuickMissingMetaCard({
  sectionMode = 'all',
  hideCardChrome = false,
  albumTitle,
  onChangeAlbumTitle,
  meta,
  onChangeMeta,
  tracks = [],
  onToggleTitleTrack,
  onToggleExplicit,
  onBulkExplicit,
  onUpdateTrackField,
}: QuickMissingMetaCardProps) {
  const showAlbum = sectionMode === 'all' || sectionMode === 'album';
  const showTracks =
    (sectionMode === 'all' || sectionMode === 'tracks') &&
    tracks.length > 0 &&
    Boolean(onUpdateTrackField);

  const innerContent = (
    <>
      {showAlbum && (
        <>
          {!hideCardChrome && (
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[#F2F6FC]">앨범 기본 정보</h2>
              <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-300">
                <BookmarkCheck className="h-3.5 w-3.5" />
                서류 전체 즉시 반영
              </span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {onChangeAlbumTitle && (
              <div className="sm:col-span-2">
                <label
                  htmlFor="quick-meta-album-title"
                  className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
                >
                  앨범명
                </label>
                <input
                  id="quick-meta-album-title"
                  name="albumTitle"
                  type="text"
                  value={albumTitle ?? ''}
                  onChange={(e) => onChangeAlbumTitle(e.target.value)}
                  placeholder="예: 유리창"
                  className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-2.5 py-1.5 text-xs font-semibold text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                />
              </div>
            )}
            <div>
              <label
                htmlFor="quick-meta-artist"
                className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
              >
                아티스트명
              </label>
              <input
                id="quick-meta-artist"
                name="artist"
                type="text"
                value={meta.artist}
                onChange={(e) => onChangeMeta({ ...meta, artist: e.target.value })}
                placeholder="예: KKIRI"
                className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-2.5 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="quick-meta-release-date"
                className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
              >
                발매 희망일 / 시각
              </label>
              <div className="flex gap-1.5">
                <input
                  id="quick-meta-release-date"
                  name="releaseDate"
                  type="date"
                  value={meta.release_date}
                  onChange={(e) =>
                    onChangeMeta({ ...meta, release_date: e.target.value })
                  }
                  className="min-w-0 flex-1 rounded-lg border border-[#26262E] bg-[#101014] px-2 py-1 text-xs text-[#F1F2F2] focus:border-[#22C55E] focus:outline-none"
                />
                <select
                  id="quick-meta-release-time"
                  name="releaseTime"
                  aria-label="발매 희망 시각"
                  value={meta.release_time}
                  onChange={(e) =>
                    onChangeMeta({
                      ...meta,
                      release_time: e.target.value as '12:00' | '18:00' | '00:00',
                    })
                  }
                  className="rounded-lg border border-[#26262E] bg-[#101014] px-1.5 py-1 text-xs text-[#F1F2F2] focus:border-[#22C55E] focus:outline-none"
                >
                  <option value="12:00">12:00</option>
                  <option value="18:00">18:00</option>
                  <option value="00:00">00:00</option>
                </select>
              </div>
              {(() => {
                // Informational only: the release date is never changed or flagged as an error.
                const left = daysUntilRelease(meta.release_date);
                if (left === null || left >= 14) return null;
                return (
                  <p className="mt-1.5 text-[11px] leading-relaxed text-[#8E8E98]">
                    {left < 0
                      ? '이미 지난 날짜예요.'
                      : `발매일까지 ${left}일 남았어요.`}{' '}
                    유통사 검수 일정에 따라 달라질 수 있어 참고로만 알려드려요.
                  </p>
                );
              })()}
            </div>

            <div>
              <label
                htmlFor="quick-meta-genre"
                className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
              >
                대표 장르
              </label>
              <select
                id="quick-meta-genre"
                name="genre"
                value={meta.genre}
                onChange={(e) => onChangeMeta({ ...meta, genre: e.target.value })}
                className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-2.5 py-1.5 text-xs text-[#F1F2F2] focus:border-[#22C55E] focus:outline-none"
              >
                <option value="">장르 선택 (미지정)</option>
                {meta.genre && !GENRES.includes(meta.genre) && (
                  <option value={meta.genre}>{meta.genre}</option>
                )}
                {GENRES.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="quick-meta-label"
                className="mb-1 block text-[11px] font-medium text-[#CBD5E1]"
              >
                레이블 / 기획사
              </label>
              <input
                id="quick-meta-label"
                name="label"
                type="text"
                value={meta.label}
                onChange={(e) => onChangeMeta({ ...meta, label: e.target.value })}
                placeholder="예: 끼리유통사 (자가 발매 시 아티스트명)"
                className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-2.5 py-1.5 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
              />
            </div>
          </div>
        </>
      )}

      {showTracks && onUpdateTrackField && (
        <div className={showAlbum ? 'mt-3.5 border-t border-white/10 pt-3' : ''}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-[#F2F6FC]">
                트랙 · 타이틀 · 피처링 · 19금 ({tracks.length}곡)
              </span>
              <span className="hidden sm:inline text-[10px] text-[#9AA8BA]">
                쉼표(,) 구분
              </span>
            </div>
            {onBulkExplicit && tracks.length > 1 && (
              <div className="flex items-center gap-1 text-[10px]">
                <span className="text-[#7A8694]">19금 일괄:</span>
                <button
                  type="button"
                  onClick={() => onBulkExplicit(false)}
                  className="rounded border border-white/10 bg-[#0A0E18] px-1.5 py-0.5 font-semibold text-[#CBD5E1] hover:border-emerald-400/50 hover:text-emerald-200 cursor-pointer"
                >
                  전체 해제
                </button>
                <button
                  type="button"
                  onClick={() => onBulkExplicit(true)}
                  className="rounded border border-white/10 bg-[#0A0E18] px-1.5 py-0.5 font-semibold text-[#CBD5E1] hover:border-rose-400/50 hover:text-rose-200 cursor-pointer"
                >
                  전체 19금
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1.5">
            {tracks.map((tr, idx) => {
              const titleVal = tr.title_kr.value || tr.title_en.value || '';
              const featVal = (tr.featured_artists.value || []).join(', ');
              const lyrVal = (tr.lyricist.value || []).join(', ');
              const cmpVal = (tr.composer.value || []).join(', ');
              const arrVal = (tr.arranger.value || []).join(', ');
              const isExp = tr.explicit === 'EXPLICIT';

              return (
                <div
                  key={`${tr.track_no}-${idx}`}
                  className="rounded-xl border border-white/8 bg-[#0A0E18] p-2"
                >
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="w-4 shrink-0 font-mono-code text-[11px] font-bold text-[#9AA8BA]">
                      {tr.track_no}.
                    </span>
                    <input
                      id={`track-${idx}-title`}
                      name={`track-${idx}-title`}
                      aria-label={`트랙 ${tr.track_no} 곡명`}
                      type="text"
                      value={titleVal}
                      onChange={(e) =>
                        onUpdateTrackField(idx, 'title_kr', e.target.value)
                      }
                      placeholder="곡명"
                      className="min-w-[110px] flex-1 rounded-md border border-[#26262E] bg-[#1A1A20] px-2 py-1 text-xs font-semibold text-[#F1F2F2] focus:border-[#22C55E] focus:outline-none"
                    />
                    <input
                      id={`track-${idx}-feat`}
                      name={`track-${idx}-feat`}
                      aria-label={`트랙 ${tr.track_no} 피처링`}
                      type="text"
                      value={featVal}
                      onChange={(e) =>
                        onUpdateTrackField(idx, 'featured_artists', e.target.value)
                      }
                      placeholder="피처링 (없으면 비움)"
                      className="w-28 sm:w-36 rounded-md border border-[#26262E] bg-[#1A1A20] px-2 py-1 text-[11px] text-[#E4E4E7] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                    />
                    {onToggleTitleTrack && (
                      <button
                        type="button"
                        onClick={() => onToggleTitleTrack(idx)}
                        title="타이틀곡 지정"
                        className={`shrink-0 rounded-md px-1.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                          tr.is_title_track
                            ? 'bg-[#22C55E] text-white'
                            : 'border border-[#26262E] bg-[#1A1A20] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        ★타이틀
                      </button>
                    )}
                    {onToggleExplicit && (
                      <button
                        type="button"
                        onClick={() => onToggleExplicit(idx)}
                        title="19금(Explicit) 여부"
                        className={`shrink-0 rounded-md px-1.5 py-1 text-[10px] font-bold transition cursor-pointer ${
                          isExp
                            ? 'bg-rose-500 text-white'
                            : 'border border-[#26262E] bg-[#1A1A20] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        19금
                      </button>
                    )}
                  </div>

                  <div className="mt-1.5 grid grid-cols-1 gap-1.5 pl-4 sm:grid-cols-3">
                    <input
                      id={`track-${idx}-lyricist`}
                      name={`track-${idx}-lyricist`}
                      aria-label={`트랙 ${tr.track_no} 작사`}
                      type="text"
                      value={tr.is_instrumental ? '' : lyrVal}
                      disabled={tr.is_instrumental}
                      onChange={(e) =>
                        onUpdateTrackField(idx, 'lyricist', e.target.value)
                      }
                      placeholder={tr.is_instrumental ? 'Inst. 작사 없음' : '작사'}
                      className="min-w-0 rounded-md border border-[#26262E] bg-[#1A1A20] px-2 py-1 text-[11px] text-[#E4E4E7] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none disabled:opacity-45"
                    />
                    <input
                      id={`track-${idx}-composer`}
                      name={`track-${idx}-composer`}
                      aria-label={`트랙 ${tr.track_no} 작곡`}
                      type="text"
                      value={cmpVal}
                      onChange={(e) =>
                        onUpdateTrackField(idx, 'composer', e.target.value)
                      }
                      placeholder="작곡"
                      className="min-w-0 rounded-md border border-[#26262E] bg-[#1A1A20] px-2 py-1 text-[11px] text-[#E4E4E7] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                    />
                    <input
                      id={`track-${idx}-arranger`}
                      name={`track-${idx}-arranger`}
                      aria-label={`트랙 ${tr.track_no} 편곡`}
                      type="text"
                      value={arrVal}
                      onChange={(e) =>
                        onUpdateTrackField(idx, 'arranger', e.target.value)
                      }
                      placeholder="편곡"
                      className="min-w-0 rounded-md border border-[#26262E] bg-[#1A1A20] px-2 py-1 text-[11px] text-[#E4E4E7] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );

  if (hideCardChrome) {
    return <div>{innerContent}</div>;
  }

  return (
    <section className="rounded-xl border border-[#25252D] bg-[#101014] p-3.5 shadow-lg">
      {innerContent}
    </section>
  );
}
