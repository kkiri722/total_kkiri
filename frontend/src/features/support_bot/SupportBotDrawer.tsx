import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react';
import {
  ArrowRight,
  ExternalLink,
  LogIn,
  MessageCircle,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../../shared/auth/AuthContext';
import { useLanguage } from '../../shared/i18n/LanguageContext';
import {
  fetchSupportQuota,
  sendSupportChat,
  SupportApiError,
  type SupportQuotaInfo,
} from './supportBotApi';
import {
  findQuickOrConciergeChip,
  KAKAO_OPENCHAT_URL,
  KKIRI_BOT_HELPER_FACE_IMG,
  KKIRI_BOT_HELPER_IMG,
  KKIRI_BOT_OOS_FACE_IMG,
  KKIRI_BOT_OOS_IMG,
  SUPPORT_QUICK_CHIPS,
  type SupportDeepLink,
  type SupportQuickChip,
} from './supportBotQuickData';
import {
  buildRequestHistory,
  clearAllSupportMessages,
  clearSupportMessages,
  loadDailySupportMessages,
  saveDailySupportMessages,
  type SupportChatMessage,
} from './supportBotStorage';

interface SupportBotDrawerProps {
  open: boolean;
  onClose: () => void;
  initialQuestion?: string | null;
  onConsumeInitialQuestion?: () => void;
  initialChipId?: string | null;
  onConsumeInitialChip?: () => void;
  onNavigate: (path: string) => void;
}

function makeMsgId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Recursive inline markdown renderer supporting nested `**bold with `code`**`,
 * `` `code` ``, and `*italic*` cleanly — zero raw symbols and zero HTML injection.
 */
function renderInlineTokens(text: string, keyPrefix = 't'): ReactNode[] {
  const nodes: ReactNode[] = [];
  const tokenRe = /(\*\*[^*]+?\*\*|`[^`]+?`|\*[^*\n]+?\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let i = 0;

  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(<span key={`${keyPrefix}-p-${i}`}>{text.slice(lastIndex, match.index)}</span>);
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
      const inner = token.slice(2, -2);
      nodes.push(
        <strong key={`${keyPrefix}-b-${i}`} className="font-bold text-zinc-50">
          {renderInlineTokens(inner, `${keyPrefix}-b-${i}`)}
        </strong>,
      );
    } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
      nodes.push(
        <code
          key={`${keyPrefix}-c-${i}`}
          className="rounded border border-white/10 bg-black/35 px-1 py-0.5 font-mono text-[11px] font-medium text-[#86efac]"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith('*') && token.endsWith('*') && token.length > 2) {
      const inner = token.slice(1, -1);
      nodes.push(
        <span key={`${keyPrefix}-i-${i}`} className="text-[11.5px] text-zinc-400">
          {renderInlineTokens(inner, `${keyPrefix}-i-${i}`)}
        </span>,
      );
    } else {
      nodes.push(<span key={`${keyPrefix}-r-${i}`}>{token}</span>);
    }
    lastIndex = match.index + token.length;
    i += 1;
  }

  if (lastIndex < text.length) {
    nodes.push(<span key={`${keyPrefix}-end`}>{text.slice(lastIndex)}</span>);
  }
  return nodes;
}

function renderFormattedText(raw: string): ReactNode {
  const lines = raw.split('\n');
  return (
    <div className="space-y-1 text-[12.5px] leading-relaxed text-zinc-200 sm:text-[13px]">
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) return <div key={idx} className="h-1" />;
        if (trimmed === '---') {
          return <hr key={idx} className="my-2 border-white/[0.08]" />;
        }
        // Indented continuation line right under a bullet
        if (/^\s{2,}[^\s-•]/.test(line)) {
          return (
            <p key={idx} className="pl-3 text-[12px] leading-relaxed text-zinc-300">
              {renderInlineTokens(trimmed, `sub-${idx}`)}
            </p>
          );
        }
        if (/^[-•]\s+/.test(trimmed)) {
          return (
            <div key={idx} className="flex items-start gap-1.5 pl-0.5 pt-0.5">
              <span className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-[#1ed760]" />
              <span className="min-w-0 flex-1">
                {renderInlineTokens(trimmed.replace(/^[-•]\s+/, ''), `ul-${idx}`)}
              </span>
            </div>
          );
        }
        if (/^\d+\.\s+/.test(trimmed)) {
          const match = trimmed.match(/^(\d+\.)\s+(.*)$/);
          if (match) {
            return (
              <div key={idx} className="flex items-start gap-1.5 pl-0.5">
                <span className="shrink-0 font-semibold text-[#4ade80]">{match[1]}</span>
                <span className="min-w-0 flex-1">
                  {renderInlineTokens(match[2], `ol-${idx}`)}
                </span>
              </div>
            );
          }
        }
        return <p key={idx}>{renderInlineTokens(trimmed, `p-${idx}`)}</p>;
      })}
    </div>
  );
}

export function SupportBotDrawer({
  open,
  onClose,
  initialQuestion,
  onConsumeInitialQuestion,
  initialChipId,
  onConsumeInitialChip,
  onNavigate,
}: SupportBotDrawerProps) {
  const { user, openAuthModal } = useAuth();
  const { isEn, lang } = useLanguage();
  const userId = user?.id ?? null;

  const [messages, setMessages] = useState<SupportChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [quota, setQuota] = useState<SupportQuotaInfo | null>(null);
  const [quotaLoading, setQuotaLoading] = useState(false);

  const prevUserIdRef = useRef<string | null>(userId);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const prev = prevUserIdRef.current;
    if (prev && !userId) {
      clearAllSupportMessages();
      setMessages([]);
      setQuota(null);
    } else if (userId) {
      setMessages(loadDailySupportMessages(userId));
    } else {
      setMessages([]);
      setQuota(null);
    }
    prevUserIdRef.current = userId;
  }, [userId]);

  useEffect(() => {
    if (userId) {
      saveDailySupportMessages(userId, messages);
    }
  }, [userId, messages]);

  useEffect(() => {
    if (!open || !userId) return;
    let cancelled = false;
    setQuotaLoading(true);
    fetchSupportQuota()
      .then((q) => {
        if (!cancelled && q) setQuota(q);
      })
      .catch(() => {
        // Keep last known quota quietly
      })
      .finally(() => {
        if (!cancelled) setQuotaLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, userId]);

  useEffect(() => {
    if (!open) return;
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [open, messages.length, sending]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const sendMessageToServer = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || sending) return;

      if (!userId) {
        openAuthModal();
        return;
      }

      const historySnapshot = buildRequestHistory(messages);
      const userMsg: SupportChatMessage = {
        id: makeMsgId(),
        role: 'user',
        text: trimmed,
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setSending(true);

      try {
        const res = await sendSupportChat({
          message: trimmed,
          lang: isEn ? 'en' : 'ko',
          history: historySnapshot,
        });
        setQuota(res.quota);
        const botMsg: SupportChatMessage = {
          id: makeMsgId(),
          role: 'assistant',
          text: res.answer,
          status: res.status,
          deepLinks: res.deep_links,
          showLegalNotice: res.show_legal_notice,
          suggestedQuestions: res.suggested_questions,
          usedLlm: res.used_llm,
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, botMsg]);
      } catch (err) {
        if (err instanceof SupportApiError) {
          if (err.quota) setQuota(err.quota);
          const errMsg: SupportChatMessage = {
            id: makeMsgId(),
            role: 'assistant',
            text: err.message,
            status:
              err.status === 429 && err.code === 'SUPPORT_QUOTA_EXCEEDED'
                ? 'quota_exceeded'
                : 'error',
            deepLinks: err.deepLinks,
            createdAt: new Date().toISOString(),
          };
          setMessages((prev) => [...prev, errMsg]);
        } else {
          setMessages((prev) => [
            ...prev,
            {
              id: makeMsgId(),
              role: 'assistant',
              text: isEn
                ? 'Network error. Please try again in a moment or reach out via KakaoTalk!'
                : '일시적인 연결 오류가 생겼어요. 잠시 후 다시 시도하거나 1:1 오픈카톡으로 문의해 주세요!',
              status: 'error',
              deepLinks: [
                {
                  label: isEn ? 'Go to My · Support' : '마이 · 고객지원 이동',
                  href: '/mypage?tab=support',
                },
              ],
              createdAt: new Date().toISOString(),
            },
          ]);
        }
      } finally {
        setSending(false);
      }
    },
    [isEn, messages, openAuthModal, sending, userId],
  );

  useEffect(() => {
    if (!open || !initialQuestion) return;
    const q = initialQuestion.trim();
    onConsumeInitialQuestion?.();
    if (!q) return;
    if (userId) {
      void sendMessageToServer(q);
    } else {
      setInput(q);
    }
  }, [initialQuestion, onConsumeInitialQuestion, open, sendMessageToServer, userId]);

  const handleQuickChip = useCallback(
    (chip: SupportQuickChip) => {
      const q = isEn ? chip.questionEn : chip.questionKo;
      if (chip.requiresAuthForLive && userId) {
        void sendMessageToServer(q);
        return;
      }
      const nowIso = new Date().toISOString();
      setMessages((prev) => [
        ...prev,
        { id: makeMsgId(), role: 'user', text: q, createdAt: nowIso },
        {
          id: makeMsgId(),
          role: 'assistant',
          text: isEn ? chip.answerEn : chip.answerKo,
          status: 'local_quick',
          deepLinks: isEn ? chip.deepLinksEn : chip.deepLinksKo,
          showLegalNotice: chip.showLegalNotice,
          usedLlm: false,
          createdAt: nowIso,
        },
      ]);
    },
    [isEn, sendMessageToServer, userId],
  );

  useEffect(() => {
    if (!open || !initialChipId) return;
    const chip = findQuickOrConciergeChip(initialChipId);
    onConsumeInitialChip?.();
    if (!chip) return;
    handleQuickChip(chip);
  }, [handleQuickChip, initialChipId, onConsumeInitialChip, open]);

  const handleClearChat = () => {
    setMessages([]);
    if (userId) clearSupportMessages(userId);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || sending) return;
    void sendMessageToServer(input);
  };

  const handleDeepLinkClick = (link: SupportDeepLink) => {
    if (link.external || link.href.endsWith('.html') || link.href.startsWith('http')) {
      window.open(link.href, '_blank', 'noopener,noreferrer');
      return;
    }
    onNavigate(link.href);
    onClose();
  };

  if (!open) return null;

  const quotaExhausted = Boolean(userId && quota && quota.remaining <= 0);
  const lastAssistantMsgId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/65 backdrop-blur-sm sm:items-center sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={isEn ? 'Kkiri Manager' : '끼리 매니저'}
    >
      <div
        className="flex h-[88vh] w-full flex-col overflow-hidden rounded-t-2xl border-t border-white/[0.14] bg-[#0f1014] shadow-2xl sm:h-[min(700px,82vh)] sm:max-w-[560px] sm:rounded-2xl sm:border sm:border-white/[0.14] sm:shadow-[0_28px_90px_rgba(0,0,0,0.8)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header with bold face-closeup avatar */}
        <header className="flex shrink-0 items-center justify-between gap-2 border-b border-white/[0.08] bg-[#13141a] px-4 py-3 sm:px-5 sm:py-3.5">
          <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
            <img
              src={KKIRI_BOT_HELPER_FACE_IMG}
              alt="Kkiri Manager"
              className="h-9 w-9 shrink-0 rounded-full border border-[#1ed760]/45 bg-[#18181b] object-cover sm:h-10 sm:w-10"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <h2 className="truncate text-[13.5px] font-bold text-zinc-100 sm:text-[14.5px]">
                  {isEn ? 'Kkiri Manager' : '끼리 매니저'}
                </h2>
              </div>
              <div className="text-[10.5px] text-zinc-400">
                {userId ? (
                  quotaLoading && !quota ? (
                    <span className="animate-pulse font-mono-code">AI --/10</span>
                  ) : quota ? (
                    <span className="font-mono-code">
                      {isEn
                        ? `Today AI ${quota.remaining}/${quota.limit}`
                        : `오늘 AI 질문 ${quota.remaining}/${quota.limit}회 남음`}
                    </span>
                  ) : (
                    <span className="font-mono-code">AI --/10</span>
                  )
                ) : (
                  <span>{isEn ? 'Sign in required for free chat' : '자유 질문은 로그인 필요'}</span>
                )}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClearChat}
                title={isEn ? 'Clear today’s chat' : '대화 지우기 (일일 횟수는 유지)'}
                aria-label={isEn ? 'Clear chat' : '대화 지우기'}
                className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
              >
                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.8} />
              </button>
            )}
            <span className="mr-0.5 hidden rounded border border-white/[0.1] bg-white/[0.04] px-1.5 py-0.5 font-mono-code text-[9.5px] font-semibold text-zinc-400 sm:inline-block">
              ESC
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label={isEn ? 'Close Kkiri Manager' : '끼리 매니저 닫기'}
              className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
            >
              <X className="h-4 w-4" strokeWidth={1.8} />
            </button>
          </div>
        </header>

        {/* Body */}
        <div className="flex-1 space-y-3 overflow-y-auto px-3.5 py-3.5 sm:px-5 sm:py-4">
          {/* Welcome Card with waist-up illustration */}
          <div className="rounded-xl border border-white/[0.08] bg-[#141519] p-3">
            <div className="flex items-start gap-2.5">
              <img
                src={KKIRI_BOT_HELPER_IMG}
                alt="Kkiri Manager"
                className="h-14 w-14 shrink-0 rounded-xl border border-[#1ed760]/25 bg-[#0f1311] object-contain p-0.5"
              />
              <div className="min-w-0 space-y-0.5">
                <div className="text-[12.5px] font-bold text-zinc-100">
                  {isEn
                    ? "Hi! I'm Kkiri Manager — here to clear up your questions!"
                    : '안녕하세요! 궁금증을 풀어드리는 끼리 매니저예요!'}
                </div>
                <p className="text-[11.5px] leading-relaxed text-zinc-400">
                  {isEn
                    ? "From release timelines, title picks, and mix choices to your live passes & shells — I'll point you to the right next step. Basic guides & balance lookups are free; only personalized AI coaching uses your daily quota."
                    : '발매 일정 · 타이틀 고민 · 믹스 방향부터 남은 패스·조개까지 한 번에 정리해 드릴게요. 기본 기능 안내·잔액 조회는 차감 없이 바로 답해 드리고, 맞춤 AI 상담만 일일 횟수가 차감돼요.'}
                </p>
              </div>
            </div>

            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {SUPPORT_QUICK_CHIPS.map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => handleQuickChip(chip)}
                  className="rounded-full border border-white/[0.1] bg-[#1a1c22] px-2.5 py-1 text-[11px] font-medium text-zinc-200 transition hover:border-[#1ed760]/45 hover:bg-[#1ed760]/10 hover:text-[#86efac]"
                >
                  {isEn ? chip.labelEn : chip.labelKo}
                </button>
              ))}
            </div>
          </div>

          {/* Messages */}
          {messages.map((msg) => {
            if (msg.role === 'user') {
              return (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[85%] rounded-2xl rounded-br-sm border border-[#1ed760]/30 bg-[#1ed760]/[0.12] px-3 py-2 text-[12.5px] leading-relaxed text-zinc-100">
                    {msg.text}
                  </div>
                </div>
              );
            }

            const isSpecialRefusal =
              msg.status === 'out_of_scope' || msg.status === 'security_refusal';

            return (
              <div key={msg.id} className="flex items-start gap-2">
                <img
                  src={isSpecialRefusal ? KKIRI_BOT_OOS_FACE_IMG : KKIRI_BOT_HELPER_FACE_IMG}
                  alt="Kkiri Manager"
                  className="mt-0.5 h-8 w-8 shrink-0 rounded-full border border-white/[0.14] bg-[#18181b] object-cover"
                />
                <div
                  className={`min-w-0 max-w-[86%] rounded-2xl rounded-tl-sm border px-3 py-2.5 ${
                    isSpecialRefusal
                      ? 'border-amber-400/30 bg-amber-400/[0.06]'
                      : msg.status === 'error' || msg.status === 'quota_exceeded'
                        ? 'border-rose-400/30 bg-rose-500/[0.07]'
                        : 'border-white/[0.08] bg-[#17191d]'
                  }`}
                >
                  <div className="mb-1.5 flex items-center gap-1.5">
                    {isSpecialRefusal ? (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-400/15 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-200">
                        <ShieldAlert className="h-2.5 w-2.5" />
                        {msg.status === 'security_refusal'
                          ? isEn ? 'Read-Only Guard' : '요청 불가 · 읽기 전용'
                          : isEn ? 'Out of Scope' : '안내 불가 · 범위 밖'}
                      </span>
                    ) : msg.usedLlm ? (
                      <span className="inline-flex items-center gap-1 rounded bg-[#1ed760]/15 px-1.5 py-0.5 text-[9.5px] font-bold text-[#4ade80]">
                        <Sparkles className="h-2.5 w-2.5" />
                        {isEn ? 'AI Answer' : 'AI 안내'}
                      </span>
                    ) : msg.status === 'local_quick' ||
                      msg.status === 'answered_parsed' ||
                      msg.status === 'answered_fallback' ? (
                      <span className="rounded bg-white/[0.07] px-1.5 py-0.5 text-[9.5px] font-semibold text-zinc-300">
                        {isEn ? 'Instant · No quota used' : '즉시 안내 · 미차감'}
                      </span>
                    ) : null}
                  </div>

                  {isSpecialRefusal ? (
                    <div className="flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-black/20 p-2">
                      <img
                        src={KKIRI_BOT_OOS_IMG}
                        alt="Kkiri Out of Scope"
                        className="h-14 w-14 shrink-0 object-contain"
                      />
                      <div className="min-w-0 flex-1">{renderFormattedText(msg.text)}</div>
                    </div>
                  ) : (
                    renderFormattedText(msg.text)
                  )}

                  {msg.id === lastAssistantMsgId &&
                    msg.suggestedQuestions &&
                    msg.suggestedQuestions.length > 0 && (
                      <div className="mt-2.5 border-t border-white/[0.06] pt-2">
                        <div className="mb-1.5 text-[10px] font-medium text-zinc-400">
                          {isEn ? 'Continue asking' : '이어서 물어보기'}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {msg.suggestedQuestions.map((sq) => (
                            <button
                              key={sq}
                              type="button"
                              disabled={sending}
                              onClick={() => void sendMessageToServer(sq)}
                              className="inline-flex items-center gap-1 rounded-full border border-white/[0.12] bg-[#1e2027] px-2.5 py-1 text-[10.5px] font-medium text-zinc-200 transition hover:border-[#1ed760]/45 hover:text-[#86efac] disabled:opacity-50"
                            >
                              <span className="text-zinc-500" aria-hidden="true">
                                ↳
                              </span>
                              <span>{sq}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                  {msg.deepLinks && msg.deepLinks.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {msg.deepLinks.map((dl) => (
                        <button
                          key={`${dl.href}-${dl.label}`}
                          type="button"
                          onClick={() => handleDeepLinkClick(dl)}
                          className="inline-flex items-center gap-1 rounded-lg border border-[#1ed760]/30 bg-[#1ed760]/[0.08] px-2 py-1 text-[10.5px] font-semibold text-[#86efac] transition hover:border-[#1ed760]/60 hover:bg-[#1ed760]/[0.15]"
                        >
                          <span>{dl.label}</span>
                          {dl.external || dl.href.endsWith('.html') ? (
                            <ExternalLink className="h-2.5 w-2.5" />
                          ) : (
                            <ArrowRight className="h-2.5 w-2.5" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {msg.showLegalNotice && (
                    <p className="mt-2 border-t border-white/[0.06] pt-1.5 text-[10px] leading-snug text-zinc-400">
                      {isEn
                        ? 'Summary is for guidance only; official policy documents take legal precedence.'
                        : '요약 안내는 이해를 돕기 위한 것이며, 법적 최종 효력은 원문 문서 기준입니다.'}
                    </p>
                  )}
                </div>
              </div>
            );
          })}

          {sending && (
            <div className="flex items-start gap-2">
              <img
                src={KKIRI_BOT_HELPER_FACE_IMG}
                alt="Kkiri Manager"
                className="h-8 w-8 shrink-0 rounded-full border border-white/[0.14] bg-[#18181b] object-cover"
              />
              <div className="rounded-2xl rounded-tl-sm border border-white/[0.08] bg-[#17191d] px-3 py-2 text-[12px] text-zinc-400">
                <span className="animate-pulse">
                  {lang === 'en' ? 'Checking my studio notes...' : '안내 노트 찾아보는 중이에요...'}
                </span>
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Footer */}
        <footer className="shrink-0 border-t border-white/[0.08] bg-[#111114] p-3">
          {!userId ? (
            <div className="space-y-2 rounded-xl border border-white/[0.08] bg-[#17191d] p-3">
              <p className="text-[11.5px] leading-relaxed text-zinc-300">
                {isEn
                  ? 'Free-text chat requires signing in. Guests can use quick chips above or contact us on KakaoTalk.'
                  : '자유 질문은 로그인 후 이용하실 수 있어요. 비로그인 문의는 1:1 오픈카톡을 이용해 주세요!'}
              </p>
              <div className="grid grid-cols-2 gap-2">
                <a
                  href={KAKAO_OPENCHAT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#FEE500] px-2.5 py-2 text-[11.5px] font-bold text-[#191919] transition hover:brightness-95"
                >
                  <MessageCircle className="h-3.5 w-3.5 fill-current" />
                  <span>{isEn ? 'KakaoTalk 1:1' : '오픈카톡 문의'}</span>
                </a>
                <button
                  type="button"
                  onClick={openAuthModal}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1ed760] px-2.5 py-2 text-[11.5px] font-bold text-[#09090b] transition hover:brightness-105"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>{isEn ? 'Sign In' : '로그인하기'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
                <input
                  ref={inputRef}
                  type="text"
                  maxLength={500}
                  value={input}
                  disabled={sending || quotaExhausted}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={
                    quotaExhausted
                      ? isEn
                        ? 'Daily AI limit reached (resets 00:00 KST)'
                        : '오늘 AI 질문 한도 소진 (00:00 KST 리셋)'
                      : isEn
                        ? 'Ask Kkiri Manager anything about KKIRI...'
                        : '끼리 매니저에게 편하게 물어보세요...'
                  }
                  className="min-w-0 flex-1 rounded-xl border border-white/[0.12] bg-[#0a0b0d] px-3.5 py-2.5 text-[12.5px] text-zinc-100 placeholder:text-zinc-500 focus:border-[#1ed760]/60 focus:outline-none disabled:opacity-50 sm:text-[13px]"
                />
                <button
                  type="submit"
                  disabled={sending || quotaExhausted || !input.trim()}
                  aria-label={isEn ? 'Send' : '전송'}
                  className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1ed760] text-[#09090b] transition hover:brightness-105 disabled:opacity-40"
                >
                  <Send className="h-4 w-4" strokeWidth={2.2} />
                </button>
              </form>
              <div className="flex items-center justify-between px-0.5 text-[10px] text-zinc-500">
                <span>
                  {isEn
                    ? 'Today’s chat stays in your browser only.'
                    : '대화 원문은 서버에 저장되지 않아요 · 자정 자동 정리'}
                </span>
                <a
                  href="/terms.html"
                  target="_blank"
                  rel="noreferrer"
                  className="underline decoration-zinc-700 underline-offset-2 hover:text-zinc-300"
                >
                  {isEn ? 'Terms' : '약관 원문'}
                </a>
              </div>
            </div>
          )}
        </footer>
      </div>
    </div>
  );
}
