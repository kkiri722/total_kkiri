import { AlertOctagon, ShieldAlert } from 'lucide-react';
import type { RiskGates } from '../types/release';

interface RiskGatePanelProps {
  riskGates: RiskGates;
  onChangeRiskGates: (next: RiskGates) => void;
}

export function RiskGatePanel({
  riskGates,
  onChangeRiskGates,
}: RiskGatePanelProps) {
  const badMelonUrl =
    riskGates.has_prev_melon_release &&
    Boolean(riskGates.melon_artist_url) &&
    /albumId|songId|album\/detail|song\/detail/i.test(
      riskGates.melon_artist_url || ''
    );

  const toggleLeasedBeat = (checked: boolean) => {
    onChangeRiskGates({
      ...riskGates,
      uses_leased_beat_or_nonexclusive_sample: checked,
      youtube_content_id: checked ? false : riskGates.youtube_content_id,
      meta_rights_manager: checked ? false : riskGates.meta_rights_manager,
    });
  };

  return (
    <section className="rounded-xl border border-[#25252D] bg-[#101014] p-3.5 shadow-lg">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-bold text-[#F1F2F2]">권리 · 발매 보호 체크</h2>
        <ShieldAlert className="h-4 w-4 text-[#10B981]" />
      </div>

      <div className="mt-2.5 space-y-2">
        {/* Gate 1: Leased Beats */}
        <div className="rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs">
              <input
                id="risk-gate-leased-beat"
                name="usesLeasedBeat"
                type="checkbox"
                checked={riskGates.uses_leased_beat_or_nonexclusive_sample}
                onChange={(e) => toggleLeasedBeat(e.target.checked)}
                className="h-4 w-4 accent-emerald-500"
              />
              <span className="font-bold text-[#F2F6FC]">
                리스 비트 / 비독점 샘플 사용
              </span>
            </label>

            {!riskGates.uses_leased_beat_or_nonexclusive_sample && (
              <div className="flex gap-2.5 text-[11px] text-[#B4C0CE]">
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    id="risk-gate-cid"
                    name="youtubeContentId"
                    type="checkbox"
                    checked={riskGates.youtube_content_id}
                    onChange={(e) =>
                      onChangeRiskGates({
                        ...riskGates,
                        youtube_content_id: e.target.checked,
                      })
                    }
                    className="accent-emerald-500"
                  />
                  CID
                </label>
                <label className="flex cursor-pointer items-center gap-1">
                  <input
                    id="risk-gate-meta-rm"
                    name="metaRightsManager"
                    type="checkbox"
                    checked={riskGates.meta_rights_manager}
                    onChange={(e) =>
                      onChangeRiskGates({
                        ...riskGates,
                        meta_rights_manager: e.target.checked,
                      })
                    }
                    className="accent-emerald-500"
                  />
                  Meta RM
                </label>
              </div>
            )}
          </div>

          {riskGates.uses_leased_beat_or_nonexclusive_sample && (
            <div className="mt-1.5 flex items-center gap-1.5 rounded-lg border border-rose-500/50 bg-rose-500/15 px-2 py-1 text-[11px] font-semibold text-rose-200">
              <AlertOctagon className="h-3.5 w-3.5 shrink-0 text-rose-400" />
              Content ID / Meta RM 강제 해제됨 (라이선스 PDF 보관)
            </div>
          )}
        </div>

        {/* Gate 2: Existing Melon Artist URL */}
        <div className="rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-2">
          <label className="flex cursor-pointer items-center gap-2 text-xs">
            <input
              id="risk-gate-prev-melon"
              name="hasPrevMelonRelease"
              type="checkbox"
              checked={riskGates.has_prev_melon_release}
              onChange={(e) =>
                onChangeRiskGates({
                  ...riskGates,
                  has_prev_melon_release: e.target.checked,
                })
              }
              className="h-4 w-4 accent-emerald-500"
            />
            <span className="font-bold text-[#F2F6FC]">
              기존 멜론 발매 이력 있음 (동명이인 방지 URL)
            </span>
          </label>

          {riskGates.has_prev_melon_release && (
            <div className="mt-1.5">
              <input
                id="risk-gate-melon-url"
                name="melonArtistUrl"
                aria-label="기존 멜론 아티스트 URL"
                type="url"
                value={riskGates.melon_artist_url || ''}
                onChange={(e) =>
                  onChangeRiskGates({
                    ...riskGates,
                    melon_artist_url: e.target.value,
                  })
                }
                placeholder="https://www.melon.com/artist/timeline.htm?artistId=..."
                className="w-full rounded-lg border border-[#26262E] bg-[#101014] px-2.5 py-1 text-xs text-[#F1F2F2] placeholder-[#52525B] focus:border-[#22C55E] focus:outline-none"
              />
              {badMelonUrl && (
                <p className="mt-1 text-[11px] font-semibold text-rose-300">
                  앨범/곡 URL이 아닌 아티스트 페이지 URL(artistId)을 입력하세요.
                </p>
              )}
            </div>
          )}
        </div>

        {/* Gate 3: Cover Artwork Generative AI Disclosure */}
        <div className="rounded-lg border border-[#25252D] bg-[#1A1A20] px-3 py-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold text-[#F2F6FC]">
              앨범 커버 아트워크 AI 사용 여부
            </span>
            <div className="flex items-center gap-1 text-[11px]">
              {(
                [
                  { value: 'NONE', label: '미사용' },
                  { value: 'PARTIAL', label: '일부 AI' },
                  { value: 'FULL', label: '전체 AI' },
                ] as const
              ).map((opt) => {
                const active = (riskGates.ai_usage_artwork || 'NONE') === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() =>
                      onChangeRiskGates({
                        ...riskGates,
                        ai_usage_artwork: opt.value,
                      })
                    }
                    className={`rounded-md px-2 py-0.5 font-bold transition cursor-pointer ${
                      active
                        ? opt.value === 'NONE'
                          ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                          : 'bg-amber-400 text-[#1A1200]'
                        : 'bg-[#101014] text-[#9AA8BA] border border-[#25252D] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
          {(riskGates.ai_usage_artwork === 'PARTIAL' ||
            riskGates.ai_usage_artwork === 'FULL') && (
            <p className="mt-1 text-[11px] text-amber-200/85">
              커버 이미지에 생성형 AI 사용이 신고됨 (DDEX · YouTube 신고 카드에 자동 반영)
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
