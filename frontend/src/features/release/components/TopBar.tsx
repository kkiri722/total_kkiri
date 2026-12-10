import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, AudioLines, ShieldCheck, Sparkles, User } from 'lucide-react';
import type { StudioProfile } from './StudioLoginModal';

const STUDIO_TIP_SEEN_KEY = 'kkiri_studio_tip_seen_v1';

interface TopBarProps {
  vaultCount: number;
  recentTemplatesCount: number;
  studioProfile: StudioProfile | null;
  onGoHome: () => void;
  onOpenLogin: () => void;
}

export function TopBar({
  vaultCount,
  recentTemplatesCount,
  studioProfile,
  onGoHome,
  onOpenLogin,
}: TopBarProps) {
  const [showZeroUploadInfo, setShowZeroUploadInfo] = useState(false);
  const zeroUploadRef = useRef<HTMLDivElement | null>(null);
  const [showStudioTip, setShowStudioTip] = useState<boolean>(() => {
    try {
      return localStorage.getItem(STUDIO_TIP_SEEN_KEY) !== '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!showZeroUploadInfo) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (zeroUploadRef.current && !zeroUploadRef.current.contains(e.target as Node)) {
        setShowZeroUploadInfo(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowZeroUploadInfo(false);
    };
    window.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [showZeroUploadInfo]);

  const dismissStudioTip = () => {
    setShowStudioTip(false);
    try {
      localStorage.setItem(STUDIO_TIP_SEEN_KEY, '1');
    } catch {
      // ignore
    }
  };

  const totalSavedCount = vaultCount + recentTemplatesCount;

  return (
    <header className="relative z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#1C1C22] bg-transparent px-4 py-2 sm:px-5">
      {/* Left: Brand */}
      <button
        type="button"
        onClick={() => {
          setShowZeroUploadInfo(false);
          onGoHome();
        }}
        className="flex items-center gap-2.5 text-left transition hover:opacity-90 cursor-pointer"
      >
        <div className="flex h-8 w-8 items-center justify-center overflow-hidden rounded-lg border border-[#22C55E]/60 bg-[#1A1A1E]">
          <img
            src="/assets/kkiri-avatar.jpg"
            alt="KKIRI AI"
            className="h-full w-full object-cover"
          />
        </div>
        <div className="flex flex-col leading-none">
          <span className="font-mono-code text-[14px] font-extrabold tracking-tight text-[#F1F2F2]">
            KKIRI
          </span>
          <span className="mt-0.5 font-mono-code text-[9px] font-semibold tracking-[0.18em] text-[#8E8E98]">
            The Plug
          </span>
        </div>
      </button>

      {/* Center: Hardware LED Security Pill */}
      <div ref={zeroUploadRef} className="relative hidden md:block">
        <button
          type="button"
          aria-expanded={showZeroUploadInfo}
          onClick={() => setShowZeroUploadInfo((v) => !v)}
          className="inline-flex items-center gap-2 rounded-md border border-[#2E2E34] bg-[#101014] px-3 py-1 text-[12px] font-medium text-[#D4D4D8] transition hover:border-[#4A4A54] cursor-pointer"
        >
          <ShieldCheck className="h-3.5 w-3.5 text-[#A1A1AA]" />
          <span>100% 로컬 처리 · 파일 유출 제로</span>
        </button>

        {showZeroUploadInfo && (
          <div className="absolute left-1/2 top-full z-50 mt-2 w-80 -translate-x-1/2 rounded-lg border border-[#2A2A32] bg-[#101014] p-3.5 text-xs text-[#D4D4D8] shadow-2xl">
            <p className="font-semibold text-[#F1F2F2]">Zero-Upload 브라우저 로컬 검수</p>
            <p className="mt-1.5 leading-relaxed text-[#9E9EA8]">
              미발매 WAV·FLAC 음원과 커버 이미지는 외부 서버로 전송되지 않고 내 컴퓨터 브라우저 안에서만 분석·변환됩니다.
            </p>
          </div>
        )}
      </div>

      {/* Right: KKIRI AI Family Link + Unified Studio Hub Button + First-Time Tip */}
      <div className="relative flex items-center gap-2">
        <a
          href="https://kkiri-ai.netlify.app/"
          target="_blank"
          rel="noopener noreferrer"
          title="KKIRI AI — 곡 분석 · 음압 체크 · AI 마스터링 (새 창)"
          className="group inline-flex items-center gap-1.5 rounded-lg border border-[#25252D] bg-[#101014] px-2.5 py-1.5 text-xs font-semibold text-[#D4D4D8] transition hover:border-[#22C55E]/55 hover:bg-[#222228] hover:text-[#F4F4F5] sm:px-3 sm:text-[13px]"
        >
          <AudioLines className="h-3.5 w-3.5 shrink-0 text-[#4ADE80]" />
          <span className="font-mono-code font-bold tracking-tight text-[#F1F2F2]">
            KKIRI AI
          </span>
          <span className="hidden text-[11px] font-medium text-[#8E8E98] lg:inline">
            곡분석·마스터링
          </span>
          <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-[#8E8E98] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-[#4ADE80]" />
        </a>

        <button
          type="button"
          onClick={() => {
            setShowZeroUploadInfo(false);
            dismissStudioTip();
            onOpenLogin();
          }}
          title="스튜디오 설정 · 최근 작업 서류 · 자주 쓰는 유통 서식"
          className={`inline-flex items-center gap-2 rounded-lg border px-3.5 py-1.5 text-xs font-bold transition cursor-pointer sm:text-[13px] ${
            studioProfile
              ? 'border-[#22C55E]/65 bg-[#22C55E]/12 text-[#F4F4F5] hover:bg-[#22C55E]/20'
              : 'border-[#2A2A32] bg-[#101014] text-[#F1F2F2] hover:border-[#22C55E]/60 hover:bg-[#222228]'
          }`}
        >
          <User className="h-4 w-4 text-[#4ADE80]" />
          <span className="max-w-[140px] truncate">
            {studioProfile
              ? studioProfile.labelName || studioProfile.displayName
              : '내 스튜디오'}
          </span>
          {totalSavedCount > 0 && (
            <span className="rounded bg-[#2A2A32] px-1.5 py-0.5 font-mono-code text-[10px] font-bold text-[#F4F4F5]">
              {totalSavedCount}
            </span>
          )}
          {studioProfile && (
            <span className="h-1.5 w-1.5 rounded-full bg-[#22C55E]" />
          )}
        </button>

        {showStudioTip && (
          <div className="absolute right-0 top-full z-50 mt-2 w-72 rounded-lg border border-[#22C55E]/55 bg-[#101014] p-3 text-xs text-[#E4E4E7] shadow-2xl shadow-black/70">
            <div className="flex items-start gap-2">
              <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-[#4ADE80]" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-[#F4F4F5]">처음 오셨나요?</p>
                <p className="mt-1 text-[11px] leading-relaxed text-[#A1A1AA]">
                  최근 작업 서류와 자주 쓰는 유통 서식은 여기{' '}
                  <strong className="whitespace-nowrap text-[#4ADE80]">[내 스튜디오]</strong>에 자동 저장돼요.
                </p>
                <div className="mt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={dismissStudioTip}
                    className="rounded bg-[#22C55E] px-2.5 py-1 text-[11px] font-bold text-[#0B0B0C] hover:bg-[#34D673] cursor-pointer"
                  >
                    확인
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </header>
  );
}
