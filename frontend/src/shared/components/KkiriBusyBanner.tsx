import { useLanguage } from '../i18n/LanguageContext';

export type KkiriBusyContext =
  | 'single'
  | 'mixing'
  | 'mastering'
  | 'title'
  | 'cover'
  | 'rhyme'
  | 'release';

export const KKIRI_BUSY_MSG =
  '접속자가 몰려 순서대로 처리 중이에요! 잠시만 기다려 주세요!';
export const KKIRI_BUSY_MSG_EN =
  'High traffic right now — processing requests in order, hang tight!';

const BUSY_QUOTES_KO: Record<KkiriBusyContext, { badge: string; quote: string }> = {
  single: {
    badge: '끼리가 귀 기울이는 중!',
    quote:
      '헤드폰 끼고 꼼꼼하게 듣느라 줄이 조금 길어졌어요~ 잠시만 기다려 주시면 금방 분석해 드릴게요!',
  },
  mixing: {
    badge: '끼리가 콘솔 앞에서 땀 뻘뻘!',
    quote:
      '제가 조금만 더 서둘러서 손 빠르게 움직일게요~ 보컬·비트가 따로 있다면 2트랙 AI 믹스는 대기 없이 0초 만에 바로 가능해요!',
  },
  mastering: {
    badge: '끼리가 음압 다듬는 중!',
    quote:
      '음압이랑 사운드 결을 정성껏 맞추느라 조금 붐비네요~ 제가 조금만 더 서둘러서 깔끔하게 뽑아드릴게요!',
  },
  title: {
    badge: '끼리가 차트 심사 중!',
    quote:
      '곡들을 하나하나 비교하느라 땀이 삐질 나네요~ 순위표 얼른 정리해서 가져올게요!',
  },
  cover: {
    badge: '끼리가 팔레트 챙기는 중!',
    quote:
      '물감 얼른 가져올게요~ 붓 들고 대기 중이니 잠시 후 다시 한 번만 눌러주세요!',
  },
  rhyme: {
    badge: '끼리가 라임 노트 뒤적이는 중!',
    quote:
      '비슷한 라임 단어 찾느라 줄이 잠깐 밀렸어요~ 금방 가볍게 정리해서 돌아올게요!',
  },
  release: {
    badge: '끼리가 서류 폴더 정리 중!',
    quote:
      '유통 서류를 차곡차곡 맞추느라 잠깐 숨 고르고 있어요~ 잠시만 기다려 주시면 바로 이어서 도와드릴게요!',
  },
};

const BUSY_QUOTES_EN: Record<KkiriBusyContext, { badge: string; quote: string }> = {
  single: {
    badge: 'KKIRI is listening closely!',
    quote:
      "The queue got a little busy while I listen carefully with my headphones on — I'll finish your scan right away!",
  },
  mixing: {
    badge: 'KKIRI is hustling at the console!',
    quote:
      "I'm working as fast as I can! If you have separate vocal & beat stems, 2-Track AI Mix runs locally with 0s wait.",
  },
  mastering: {
    badge: 'KKIRI is dialing loudness!',
    quote:
      "Tuning loudness and stereo tone takes a tiny moment during rush hour — I'll hurry and render cleanly!",
  },
  title: {
    badge: 'KKIRI is judging the chart board!',
    quote:
      "Comparing your tracks side by side right now — I'll bring back your ranked shortlist shortly!",
  },
  cover: {
    badge: 'KKIRI is prepping the palette!',
    quote:
      'Mixing paints right now — please tap once more in a few seconds if the queue stays busy!',
  },
  rhyme: {
    badge: 'KKIRI is flipping through the rhyme book!',
    quote:
      "Finding tight multi-syllable rhymes hit a short queue — I'll be right back!",
  },
  release: {
    badge: 'KKIRI is organizing release docs!',
    quote:
      'Double-checking distributor sheet fields right now — hang tight for a quick second!',
  },
};

export function isKkiriBusyError(errOrMsg: unknown): boolean {
  if (!errOrMsg) return false;
  if (typeof errOrMsg === 'object' && errOrMsg !== null) {
    const rec = errOrMsg as Record<string, unknown>;
    if (Number(rec.status) === 503) return true;
  }
  const text =
    typeof errOrMsg === 'string'
      ? errOrMsg
      : errOrMsg instanceof Error
        ? errOrMsg.message
        : String(errOrMsg);
  return /503|접속자가\s*몰려|요청이\s*몰려|순서대로\s*처리|서버가\s*혼잡|briefly\s*busy/i.test(
    text,
  );
}

interface KkiriBusyBannerProps {
  context: KkiriBusyContext;
  retryStatus?: string;
  actionLabel?: string;
  onAction?: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  className?: string;
}

export function KkiriBusyBanner({
  context,
  retryStatus = '',
  actionLabel,
  onAction,
  secondaryLabel,
  onSecondary,
  className = '',
}: KkiriBusyBannerProps) {
  const { isEn } = useLanguage();
  const quotes = isEn ? BUSY_QUOTES_EN : BUSY_QUOTES_KO;
  const copy = quotes[context] ?? quotes.single;
  const busyMsg = isEn ? KKIRI_BUSY_MSG_EN : KKIRI_BUSY_MSG;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`relative overflow-hidden rounded-2xl border border-[#8b5cf6]/35 bg-gradient-to-r from-[#8b5cf6]/[0.12] via-[#131319] to-[#1ed760]/[0.09] p-4 shadow-[0_10px_30px_rgba(0,0,0,0.38)] ${className}`}
    >
      <div className="pointer-events-none absolute -left-8 -top-10 h-28 w-28 rounded-full bg-[#8b5cf6]/20 blur-2xl" />
      <div className="pointer-events-none absolute -bottom-10 right-6 h-24 w-24 rounded-full bg-[#1ed760]/15 blur-2xl" />

      <div className="relative flex flex-col items-center gap-3.5 sm:flex-row sm:items-center sm:gap-4">
        <img
          src="/assets/kkiri-busy.webp"
          alt={isEn ? 'KKIRI working hard' : '열심히 뛰어다니는 끼리'}
          width={88}
          height={88}
          loading="eager"
          className="h-20 w-auto shrink-0 select-none object-contain drop-shadow-[0_8px_18px_rgba(139,92,246,0.32)] sm:h-[88px]"
        />

        <div className="min-w-0 flex-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center gap-2 sm:justify-start">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#8b5cf6]/45 bg-[#8b5cf6]/20 px-2.5 py-0.5 text-[11px] font-bold text-violet-200">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#1ed760]" />
              {copy.badge}
            </span>
            {retryStatus && (
              <span className="rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#4ade80]">
                {retryStatus}
              </span>
            )}
          </div>

          <div className="mt-1.5 text-[14px] font-bold tracking-tight text-zinc-50">
            {busyMsg}
          </div>
          <p className="mt-1 text-[12.5px] leading-relaxed text-zinc-300">
            &ldquo;{copy.quote}&rdquo;
          </p>

          {(onAction || onSecondary) && (
            <div className="mt-3 flex flex-wrap items-center justify-center gap-2 sm:justify-start">
              {onAction && actionLabel && (
                <button
                  type="button"
                  onClick={onAction}
                  className="rounded-lg bg-[#1ed760] px-3 py-1.5 text-[12px] font-bold text-[#09090b] transition hover:brightness-105"
                >
                  {actionLabel}
                </button>
              )}
              {onSecondary && secondaryLabel && (
                <button
                  type="button"
                  onClick={onSecondary}
                  className="rounded-lg border border-white/15 bg-[#191922] px-3 py-1.5 text-[12px] font-semibold text-zinc-200 transition hover:bg-[#232330]"
                >
                  {secondaryLabel}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
