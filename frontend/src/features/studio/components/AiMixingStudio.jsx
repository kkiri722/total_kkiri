import { useEffect, useRef, useState } from 'react';
import { API_BASE_URL } from './SingleAnalyzer';
import { getFreshAccessToken } from '../supabaseClient';
import { validateAudioFileClient } from '../utils/audioValidation';
import { toast } from 'sonner';

const INTENSITY_OPTIONS = [
  { id: 'gentle', ko: '약하게', en: 'Gentle', desc: '원본 톤 최대 보존 (65%)' },
  { id: 'standard', ko: '표준 (추천)', en: 'Standard', desc: '균형 잡힌 보컬·저역 정리 (100%)' },
  { id: 'strong', ko: '강하게', en: 'Strong', desc: '적극적 먹먹함 컷 & 펀치 (130%)' },
];

function decodeBase64JsonHeader(rawB64) {
  if (!rawB64) return null;
  try {
    const bin = atob(rawB64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      bytes[i] = bin.charCodeAt(i);
    }
    const text = new TextDecoder('utf-8').decode(bytes);
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function fmtSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export default function AiMixingStudio({
  user = null,
  lang = 'ko',
  incomingTrack = null,
  onConsumeIncomingTrack = null,
  onOpenMasterWithTrack = null,
  onOpenAuth = null,
  onPreviewPublicView = null,
}) {
  const isEn = lang === 'en';
  const fileInputRef = useRef(null);
  const audioRef = useRef(null);
  const abortRef = useRef(null);
  const previewCacheRef = useRef(new Map());
  const beforeUrlCacheRef = useRef({ file: null, previewId: '', beforeUrl: '' });

  const [file, setFile] = useState(null);
  const [analysisPayload, setAnalysisPayload] = useState(null);
  const [highlightOffset, setHighlightOffset] = useState(null);
  const [intensity, setIntensity] = useState('standard');

  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState('');
  const [previewData, setPreviewData] = useState(null);

  const [abMode, setAbMode] = useState('after');
  const [isPlaying, setIsPlaying] = useState(false);
  const [playTime, setPlayTime] = useState(0);
  const [playDur, setPlayDur] = useState(30);

  const [renderLoading, setRenderLoading] = useState(''); // '' | 'wav' | 'master'
  const [renderError, setRenderError] = useState('');
  const [lastDownload, setLastDownload] = useState(null);

  useEffect(() => {
    return () => {
      if (abortRef.current) abortRef.current.abort();
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      if (lastDownload?.url) {
        try {
          URL.revokeObjectURL(lastDownload.url);
        } catch {
          /* ignore */
        }
      }
    };
  }, [lastDownload]);

  const stopAudio = () => {
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setIsPlaying(false);
    setPlayTime(0);
  };

  const runMixPreview = async (targetFile, targetAnalysis, targetIntensity, targetOffset = null) => {
    if (!(targetFile instanceof File)) return;
    const cached = previewCacheRef.current.get(targetIntensity);
    if (cached) {
      stopAudio();
      setPreviewData(cached);
      setPreviewError('');
      setAbMode('after');
      setPlayDur(Number(cached.clip_duration || 30));
      return;
    }

    if (abortRef.current) abortRef.current.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;

    stopAudio();
    setPreviewLoading(true);
    setPreviewError('');

    const sendReq = async (usePid) => {
      const fd = new FormData();
      fd.append('intensity', targetIntensity);
      if (targetAnalysis && typeof targetAnalysis === 'object') {
        fd.append('analysis_json', JSON.stringify(targetAnalysis));
      }
      fd.append('file_name', targetFile.name || 'track.wav');

      if (usePid && beforeUrlCacheRef.current.previewId) {
        fd.append('preview_id', beforeUrlCacheRef.current.previewId);
        if (beforeUrlCacheRef.current.beforeUrl) {
          fd.append('skip_before', '1');
        }
      } else {
        fd.append('file', targetFile);
        if (targetOffset !== null && targetOffset !== undefined && Number.isFinite(Number(targetOffset))) {
          fd.append('highlight_offset', String(targetOffset));
        }
      }

      return fetch(`${API_BASE_URL}/api/mix/preview`, {
        method: 'POST',
        body: fd,
        signal: ctrl.signal,
      });
    };

    try {
      const canUsePid = Boolean(
        beforeUrlCacheRef.current.file === targetFile && beforeUrlCacheRef.current.previewId
      );
      let res = await sendReq(canUsePid);
      if (canUsePid && res.status === 404) {
        beforeUrlCacheRef.current.previewId = '';
        res = await sendReq(false);
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || 'AI 믹싱 미리듣기 생성에 실패했습니다.');
      }

      if (data.preview_id) {
        beforeUrlCacheRef.current.file = targetFile;
        beforeUrlCacheRef.current.previewId = data.preview_id;
      }
      if (data.before_audio_url) {
        beforeUrlCacheRef.current.beforeUrl = data.before_audio_url;
      }
      const merged =
        !data.before_audio_url && beforeUrlCacheRef.current.beforeUrl
          ? { ...data, before_audio_url: beforeUrlCacheRef.current.beforeUrl }
          : data;

      previewCacheRef.current.set(targetIntensity, merged);
      setPreviewData(merged);
      setAbMode('after');
      setPlayDur(Number(merged.clip_duration || 30));
    } catch (err) {
      if (err?.name === 'AbortError') return;
      setPreviewError(err?.message || 'AI 믹싱 미리듣기 처리 중 오류가 발생했습니다.');
    } finally {
      if (abortRef.current === ctrl) {
        setPreviewLoading(false);
      }
    }
  };

  useEffect(() => {
    if (!incomingTrack?.file) return;
    const f = incomingTrack.file;
    const hl = incomingTrack.highlightOffset ?? null;
    const pid = incomingTrack.masterPreviewId || '';
    const anal = incomingTrack.analysisResult || null;

    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: f, previewId: pid, beforeUrl: '' };

    setFile(f);
    setAnalysisPayload(anal);
    setHighlightOffset(hl);
    setIntensity('standard');
    setLastDownload(null);
    setRenderError('');
    runMixPreview(f, anal, 'standard', hl);
    onConsumeIncomingTrack?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [incomingTrack]);

  const handleSelectFile = async (rawFile) => {
    if (!rawFile) return;
    const check = await validateAudioFileClient(rawFile, isEn);
    if (!check.ok) {
      toast.error(check.error || '지원하지 않는 오디오 파일입니다.');
      return;
    }
    previewCacheRef.current.clear();
    beforeUrlCacheRef.current = { file: rawFile, previewId: '', beforeUrl: '' };
    setFile(rawFile);
    setAnalysisPayload(null);
    setHighlightOffset(null);
    setLastDownload(null);
    setRenderError('');
    runMixPreview(rawFile, null, intensity, null);
  };

  const handleIntensityChange = (nextInt) => {
    setIntensity(nextInt);
    if (file instanceof File) {
      runMixPreview(file, analysisPayload, nextInt, highlightOffset);
    }
  };

  const startAudioUrl = (url, seekSec = 0) => {
    if (!url) return;
    if (audioRef.current) {
      audioRef.current.pause();
    }
    const audio = new Audio(url);
    audio.onloadedmetadata = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setPlayDur(audio.duration);
        if (seekSec > 0 && seekSec < audio.duration - 0.1) {
          audio.currentTime = seekSec;
        }
      }
    };
    audio.ontimeupdate = () => setPlayTime(audio.currentTime || 0);
    audio.onended = () => {
      setIsPlaying(false);
      setPlayTime(0);
    };
    audioRef.current = audio;
    audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  const togglePlay = () => {
    if (!previewData) return;
    const url = abMode === 'before' ? previewData.before_audio_url : previewData.after_audio_url;
    if (!url) return;
    if (isPlaying && audioRef.current) {
      audioRef.current.pause();
      setIsPlaying(false);
    } else if (audioRef.current && audioRef.current.src === url) {
      audioRef.current.play().then(() => setIsPlaying(true)).catch(() => {});
    } else {
      startAudioUrl(url, playTime);
    }
  };

  const handleSwitchAb = (nextMode) => {
    if (nextMode === abMode || !previewData) return;
    const curSec = audioRef.current ? audioRef.current.currentTime : playTime;
    const wasPlaying = isPlaying;
    setAbMode(nextMode);
    if (wasPlaying) {
      const nextUrl = nextMode === 'before' ? previewData.before_audio_url : previewData.after_audio_url;
      startAudioUrl(nextUrl, curSec);
    }
  };

  const handleRenderFull = async (forMastering) => {
    if (!(file instanceof File)) return;
    if (!user) {
      onOpenAuth?.();
      return;
    }
    setRenderLoading(forMastering ? 'master' : 'wav');
    setRenderError('');
    try {
      const token = await getFreshAccessToken();
      if (!token) {
        onOpenAuth?.();
        setRenderError('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
        return;
      }

      const fd = new FormData();
      fd.append('file', file);
      fd.append('intensity', intensity);
      fd.append('output_format', 'wav');
      fd.append('for_mastering', forMastering ? '1' : '0');
      if (analysisPayload && typeof analysisPayload === 'object') {
        fd.append('analysis_json', JSON.stringify(analysisPayload));
      }

      const res = await fetch(`${API_BASE_URL}/api/mix/render`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: fd,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.detail || '풀트랙 AI 믹싱 렌더링에 실패했습니다.');
      }

      const blob = await res.blob();
      const metricsObj = decodeBase64JsonHeader(res.headers.get('X-KKIRI-Mix-Metrics'));
      const handoffObj = decodeBase64JsonHeader(res.headers.get('X-KKIRI-Mix-Handoff'));
      const stem = (file.name || 'track').replace(/\.[^.]+$/, '');
      const outName = `${stem}_KKIRI_MIX_${intensity}.wav`;

      if (forMastering) {
        const mixedFile = new File([blob], outName, { type: 'audio/wav' });
        toast.success('AI 믹싱 완료! 이중 EQ/과압축 보호 모드로 마스터링에 연결합니다.');
        onOpenMasterWithTrack?.({
          file: mixedFile,
          fileName: outName,
          highlightOffset,
          mixHandoff: handoffObj,
        });
        return;
      }

      if (lastDownload?.url) {
        URL.revokeObjectURL(lastDownload.url);
      }
      const dlUrl = URL.createObjectURL(blob);
      setLastDownload({ url: dlUrl, name: outName, metrics: metricsObj });
      const a = document.createElement('a');
      a.href = dlUrl;
      a.download = outName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success('24-bit WAV 풀트랙 AI 믹싱 저장이 시작되었습니다.');
    } catch (err) {
      setRenderError(err?.message || '풀트랙 렌더링 중 오류가 발생했습니다.');
    } finally {
      setRenderLoading('');
    }
  };

  const m = previewData?.metrics;
  const beforeM = m?.before || {};
  const afterM = m?.after || {};
  const recipe = previewData?.recipe || {};

  return (
    <div className="mx-auto w-full max-w-4xl space-y-5">
      {/* Admin Beta Guard Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-4 py-2.5 text-[12px] text-amber-200">
        <div className="flex items-center gap-2">
          <span className="font-mono-code rounded bg-amber-400/20 px-2 py-0.5 text-[10.5px] font-bold text-amber-300">
            ADMIN BETA
          </span>
          <span>현재 관리자 전용 테스트 모드입니다. 일반 유저에게는 &ldquo;공사중&rdquo; 화면이 그대로 보입니다.</span>
        </div>
        {onPreviewPublicView && (
          <button
            type="button"
            onClick={onPreviewPublicView}
            className="rounded-lg border border-white/15 bg-black/30 px-2.5 py-1 text-[11.5px] font-medium text-zinc-200 transition hover:bg-white/10"
          >
            일반 유저 &ldquo;공사중&rdquo; 화면 보기
          </button>
        )}
      </div>

      {/* Main Card */}
      <div className="rounded-2xl border border-white/[0.08] bg-[#101014] p-5 shadow-[0_12px_40px_rgba(0,0,0,0.45)] sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono-code rounded border border-[#1ed760]/35 bg-[#1ed760]/12 px-2 py-0.5 text-[10.5px] font-semibold text-[#4ade80]">
                M/S DYNAMIC DSP
              </span>
              {analysisPayload && (
                <span className="font-mono-code rounded border border-sky-400/35 bg-sky-500/10 px-2 py-0.5 text-[10.5px] font-semibold text-sky-300">
                  1곡 분석 진단 JSON 연동됨
                </span>
              )}
            </div>
            <h2 className="mt-2 text-[19px] font-bold tracking-tight text-zinc-100">
              KKIRI AI 믹싱 (진단 연동형 M/S 보정)
            </h2>
            <p className="mt-0.5 text-[12.5px] text-zinc-400">
              볼륨 착시 없는 동일 음압(LUFS-Matched) 기준으로 먹먹함·보컬 포켓·치찰음·저역 위상을 정밀 보정합니다.
            </p>
          </div>
          {file && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="rounded-lg border border-white/10 bg-[#18181d] px-3 py-1.5 text-[12px] font-medium text-zinc-200 transition hover:border-white/25"
            >
              다른 음원 선택
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,.flac,.ogg,.aac"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void handleSelectFile(f);
          }}
        />

        {!file ? (
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="mt-5 flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-[#1ed760]/35 bg-[#141419] px-6 py-12 text-center transition hover:border-[#1ed760]/60 hover:bg-[#17171d]"
          >
            <span className="text-[15px] font-semibold text-zinc-100">
              AI 믹싱을 테스트할 데모 음원(.wav / .mp3 / .flac)을 선택하세요
            </span>
            <span className="mt-1.5 text-[12.5px] text-zinc-400">
              1곡 분석 완료 후 [처방대로 AI 믹싱]으로 넘어오면 분석 수치 그대로 더 정밀하게 보정됩니다.
            </span>
          </button>
        ) : (
          <div className="mt-5 space-y-5">
            {/* Intensity Selector */}
            <div>
              <div className="mb-2 flex items-center justify-between text-[12px]">
                <span className="font-semibold text-zinc-300">보정 강도 ({file.name})</span>
                {recipe.is_instrumental && (
                  <span className="text-sky-300">인스트루멘탈 분기 적용 (보컬 포켓 자동 해제)</span>
                )}
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                {INTENSITY_OPTIONS.map((opt) => {
                  const active = intensity === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={previewLoading}
                      onClick={() => handleIntensityChange(opt.id)}
                      className={`rounded-xl border px-4 py-3 text-left transition ${
                        active
                          ? 'border-[#1ed760]/60 bg-[#1ed760]/12 text-zinc-100'
                          : 'border-white/[0.08] bg-[#16161c] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                      }`}
                    >
                      <div className="text-[13.5px] font-bold">{opt.ko}</div>
                      <div className="mt-0.5 text-[11.5px] opacity-80">{opt.desc}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Loading / Error */}
            {previewLoading && (
              <div className="rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.06] px-4 py-5 text-center text-[13px] text-zinc-200">
                30초 하이라이트 구간에 7단계 M/S 다이나믹 믹싱과 LUFS 동일 매칭을 적용하는 중...
              </div>
            )}
            {previewError && (
              <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                {previewError}
              </div>
            )}

            {/* A/B Player & Delta Metrics */}
            {previewData && !previewLoading && (
              <>
                <div className="rounded-xl border border-white/[0.08] bg-[#15151b] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSwitchAb('before')}
                        className={`rounded-lg px-3.5 py-2 text-[12.5px] font-bold transition ${
                          abMode === 'before'
                            ? 'bg-zinc-200 text-zinc-950'
                            : 'bg-[#1f1f27] text-zinc-300 hover:bg-[#272731]'
                        }`}
                      >
                        원본 (Before)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSwitchAb('after')}
                        className={`rounded-lg px-3.5 py-2 text-[12.5px] font-bold transition ${
                          abMode === 'after'
                            ? 'bg-[#1ed760] text-[#09090b]'
                            : 'bg-[#1f1f27] text-zinc-300 hover:bg-[#272731]'
                        }`}
                      >
                        AI 믹싱 (After)
                      </button>
                      <button
                        type="button"
                        onClick={togglePlay}
                        className="ml-1 rounded-lg border border-white/15 bg-[#1d1d24] px-4 py-2 text-[12.5px] font-semibold text-white hover:bg-[#282832]"
                      >
                        {isPlaying ? '일시정지' : '재생'}
                      </button>
                    </div>
                    <div className="font-mono-code text-[12px] text-zinc-400">
                      {fmtSec(playTime)} / {fmtSec(playDur)} · LUFS 동일 비교
                      {Number(m?.ab_ref_trim_db || 0) < -0.1 && (
                        <span className="ml-1.5 text-amber-300">
                          (과음압 대칭 트림 {m.ab_ref_trim_db}dB)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Summary Actions */}
                {Array.isArray(m?.summary_actions) && m.summary_actions.length > 0 && (
                  <div className="rounded-xl border border-white/[0.08] bg-[#141419] p-4">
                    <div className="mb-2 text-[12px] font-semibold text-zinc-300">
                      실제 적용된 M/S 다이나믹 처방 ({m.elapsed_sec}초 처리)
                    </div>
                    <ul className="space-y-1.5 text-[12.5px] text-zinc-200">
                      {m.summary_actions.map((act, idx) => (
                        <li key={idx} className="flex items-start gap-2">
                          <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-[#1ed760]" />
                          <span>{act}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Before / After Comparison Grid */}
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                    <div className="text-[11px] text-zinc-400">음압 (LUFS 매칭)</div>
                    <div className="font-mono-code mt-1 text-[13.5px] font-bold text-zinc-100">
                      {beforeM.lufs ?? '-'} → {afterM.lufs ?? '-'}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                    <div className="text-[11px] text-zinc-400">True Peak (안전 상한)</div>
                    <div className="font-mono-code mt-1 text-[13.5px] font-bold text-[#4ade80]">
                      {beforeM.true_peak_dbtp ?? '-'} → {afterM.true_peak_dbtp ?? '-'} dBTP
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                    <div className="text-[11px] text-zinc-400">120Hz↓ 저역 Side 비중</div>
                    <div className="font-mono-code mt-1 text-[13.5px] font-bold text-zinc-100">
                      {beforeM.sub_120hz_side_pct ?? '-'}% → {afterM.sub_120hz_side_pct ?? '-'}%
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/[0.07] bg-[#141419] p-3">
                    <div className="text-[11px] text-zinc-400">보컬 vs 머드 분리도</div>
                    <div className="font-mono-code mt-1 text-[13.5px] font-bold text-sky-300">
                      {beforeM.vocal_vs_mud_db ?? '-'} → {afterM.vocal_vs_mud_db ?? '-'} dB
                    </div>
                  </div>
                </div>

                {renderError && (
                  <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-[12.5px] text-rose-200">
                    {renderError}
                  </div>
                )}

                {/* Export / Send to Mastering CTAs */}
                <div className="flex flex-col gap-3 sm:flex-row">
                  <button
                    type="button"
                    disabled={Boolean(renderLoading)}
                    onClick={() => handleRenderFull(false)}
                    className="flex-1 rounded-xl border border-white/15 bg-[#18181f] px-4 py-3 text-[13.5px] font-semibold text-zinc-100 transition hover:bg-[#22222c] disabled:opacity-50"
                  >
                    {renderLoading === 'wav' ? '풀트랙 24-bit WAV 렌더링 중...' : '풀트랙 24-bit WAV 저장'}
                  </button>
                  {onOpenMasterWithTrack && (
                    <button
                      type="button"
                      disabled={Boolean(renderLoading)}
                      onClick={() => handleRenderFull(true)}
                      className="flex-1 rounded-xl bg-[#1ed760] px-4 py-3 text-[13.5px] font-bold text-[#09090b] transition hover:bg-[#32e572] disabled:opacity-50"
                    >
                      {renderLoading === 'master'
                        ? 'AI 마스터링 핸드오프 렌더링 중...'
                        : '이 상태로 AI 마스터링 넘기기 →'}
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
