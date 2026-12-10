import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, Check, Play, Square } from 'lucide-react';
import type { DuplicateAudioGroup } from '../utils/folderScanner';
import { formatDuration } from '../utils/localMediaParser';

interface DuplicateMasterResolverProps {
  groups: DuplicateAudioGroup[];
  onResolveGroup: (groupId: string, chosenFilename: string) => void;
}

function formatModTime(ms: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

export function DuplicateMasterResolver({
  groups,
  onResolveGroup,
}: DuplicateMasterResolverProps) {
  const [choices, setChoices] = useState<Record<string, string>>({});
  const [playingFile, setPlayingFile] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const activeUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const g of groups) {
      next[g.id] = choices[g.id] || g.recommendedFilename;
    }
    setChoices(next);
  }, [groups]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (activeUrlRef.current) {
        URL.revokeObjectURL(activeUrlRef.current);
        activeUrlRef.current = null;
      }
    };
  }, []);

  if (groups.length === 0) return null;

  const togglePlay = (filename: string, file: File) => {
    if (playingFile === filename) {
      audioRef.current?.pause();
      setPlayingFile(null);
      return;
    }

    if (audioRef.current) {
      audioRef.current.pause();
    }
    if (activeUrlRef.current) {
      URL.revokeObjectURL(activeUrlRef.current);
      activeUrlRef.current = null;
    }

    const url = URL.createObjectURL(file);
    activeUrlRef.current = url;
    const el = new Audio(url);
    el.onended = () => setPlayingFile(null);
    audioRef.current = el;
    void el.play();
    setPlayingFile(filename);
  };

  return (
    <div className="space-y-2.5 rounded-xl border border-amber-500/35 bg-amber-500/[0.05] p-3.5 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-amber-200">
          <AlertTriangle className="h-4 w-4 text-amber-400" />
          <span>중복 마스터 음원 감지 ({groups.length}곡) — 최종본을 선택해 주세요</span>
        </div>
        <span className="text-[11px] text-[#9AA6B2]">브라우저 로컬 ▶ 미리듣기 지원</span>
      </div>

      <div className="space-y-2.5">
        {groups.map((grp) => {
          const picked = choices[grp.id] || grp.recommendedFilename;
          return (
            <div
              key={grp.id}
              className="rounded-xl border border-white/10 bg-[#10151C] p-3 space-y-2"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-[#F3F6FA]">
                  트랙 후보: <span className="text-emerald-300">{grp.trackLabel}</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (playingFile && grp.candidates.some((c) => c.filename === playingFile)) {
                      audioRef.current?.pause();
                      setPlayingFile(null);
                    }
                    onResolveGroup(grp.id, picked);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-500 px-3 py-1 text-[11px] font-bold text-[#04150A] hover:bg-emerald-400 cursor-pointer"
                >
                  <Check className="h-3.5 w-3.5" />
                  선택한 파일로 확정
                </button>
              </div>

              <div className="space-y-1.5">
                {grp.candidates.map((cand) => {
                  const isPicked = picked === cand.filename;
                  const isPlaying = playingFile === cand.filename;
                  const isRec = cand.filename === grp.recommendedFilename;
                  return (
                    <div
                      key={cand.filename}
                      onClick={() =>
                        setChoices((prev) => ({ ...prev, [grp.id]: cand.filename }))
                      }
                      className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-2.5 py-2 transition cursor-pointer ${
                        isPicked
                          ? 'border-emerald-500/55 bg-emerald-500/[0.08]'
                          : 'border-white/8 bg-[#151C25] hover:border-white/20'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2">
                        <input
                          type="radio"
                          name={`dup-${grp.id}`}
                          checked={isPicked}
                          onChange={() =>
                            setChoices((prev) => ({ ...prev, [grp.id]: cand.filename }))
                          }
                          className="accent-emerald-500 cursor-pointer"
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-medium text-[#F3F6FA]">
                              {cand.filename}
                            </span>
                            {isRec && (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                                추천
                              </span>
                            )}
                            {cand.badges.slice(0, 2).map((b) => (
                              <span
                                key={b}
                                className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10px] text-[#9AA6B2]"
                              >
                                {b}
                              </span>
                            ))}
                          </div>
                          <p className="mt-0.5 text-[10px] text-[#7A8694]">
                            {cand.report.bit_depth}bit / {(cand.report.sample_rate / 1000).toFixed(1)}kHz ·{' '}
                            {formatDuration(cand.report.duration_sec)}
                            {cand.lastModified ? ` · 수정 ${formatModTime(cand.lastModified)}` : ''}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePlay(cand.filename, cand.file);
                        }}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition cursor-pointer ${
                          isPlaying
                            ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                            : 'border-white/12 bg-[#10151C] text-[#CBD5E1] hover:border-white/25'
                        }`}
                      >
                        {isPlaying ? (
                          <>
                            <Square className="h-3 w-3 fill-current" /> 정지
                          </>
                        ) : (
                          <>
                            <Play className="h-3 w-3 fill-current" /> 듣기
                          </>
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
