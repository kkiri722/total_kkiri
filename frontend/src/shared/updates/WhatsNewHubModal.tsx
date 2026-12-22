import { useCallback, useEffect } from 'react';
import { Bell, CheckCircle2, Info, Sparkles, X } from 'lucide-react';
import { useLanguage } from '../i18n/LanguageContext';
import {
  getHubUpdates,
  getLatestHubUpdate,
  markHubUpdateSeen,
  snoozeHubUpdateForWeek,
} from './hubUpdatesData';

interface WhatsNewHubModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function WhatsNewHubModal({ isOpen, onClose }: WhatsNewHubModalProps) {
  const { lang, isEn } = useLanguage();
  const updates = getHubUpdates(lang);
  const latest = getLatestHubUpdate(lang);

  const handleConfirm = useCallback(() => {
    if (latest) {
      markHubUpdateSeen(latest.id);
    }
    onClose();
  }, [latest, onClose]);

  const handleSnoozeWeek = useCallback(() => {
    if (latest) {
      snoozeHubUpdateForWeek(latest.id);
    }
    onClose();
  }, [latest, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleConfirm]);

  if (!isOpen || !latest) return null;

  const previousUpdates = updates.slice(1);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
      onClick={handleConfirm}
      role="dialog"
      aria-modal="true"
      aria-labelledby="whats-new-hub-title"
    >
      <div
        className="flex max-h-[88vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-white/[0.12] bg-[#111114] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] px-5 py-4 sm:px-6">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#1ed760]/35 bg-[#1ed760]/12 text-[#1ed760]">
              <Bell className="h-4.5 w-4.5" strokeWidth={1.8} />
            </div>
            <div>
              <h2 id="whats-new-hub-title" className="text-[16px] font-semibold text-zinc-100">
                {isEn ? "KKIRI What's New" : 'KKIRI 새소식'}
              </h2>
              <p className="mt-0.5 text-[12px] text-zinc-400">
                {isEn ? 'Latest studio updates & key improvements' : '웹사이트 업데이트 및 주요 개선사항 안내'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleConfirm}
            aria-label={isEn ? 'Close' : '닫기'}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4 sm:px-6">
          <div className="space-y-3.5 rounded-xl border border-white/[0.08] bg-[#18181b]/70 p-4">
            {latest.badge ? (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#1ed760]/35 bg-[#1ed760]/12 px-2.5 py-0.5 text-[11px] font-bold tracking-wide text-[#1ed760]">
                    <Sparkles className="h-3 w-3" strokeWidth={2} />
                    {latest.badge}
                  </span>
                  <span className="font-mono-code text-[11.5px] text-zinc-400">{latest.date}</span>
                </div>
                <h3 className="text-[15.5px] font-semibold leading-snug text-zinc-50">
                  {latest.title}
                </h3>
              </>
            ) : (
              <div className="flex items-start justify-between gap-3">
                <h3 className="text-[15.5px] font-semibold leading-snug text-zinc-50">
                  {latest.title}
                </h3>
                <span className="font-mono-code shrink-0 pt-0.5 text-[11.5px] text-zinc-400">
                  {latest.date}
                </span>
              </div>
            )}

            {latest.reassuranceTitle && (
              <div className="rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.07] px-3 py-2">
                <p className="text-[12px] font-semibold text-[#4ade80]">
                  {latest.reassuranceTitle}
                </p>
                {latest.reassuranceBody && (
                  <p className="mt-0.5 text-[11.5px] leading-snug text-zinc-300">
                    {latest.reassuranceBody}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2.5 pt-0.5">
              {latest.highlights.map((item) => (
                <div
                  key={item.title}
                  className="flex items-start gap-2.5 rounded-lg border border-white/[0.06] bg-[#111114]/80 px-3 py-2.5"
                >
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-[#1ed760]"
                    strokeWidth={1.9}
                  />
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-zinc-100">{item.title}</p>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-zinc-400">
                      {item.description}
                    </p>
                    {item.linkUrl && (
                      <a
                        href={item.linkUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-1.5 inline-block text-[12.5px] font-semibold text-[#1ed760] underline-offset-2 hover:underline"
                      >
                        {item.linkLabel ?? item.linkUrl}
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {latest.factNoteTitle && (
              <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/25 bg-amber-500/[0.07] px-3.5 py-3">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" strokeWidth={1.9} />
                <div className="min-w-0">
                  <p className="text-[12.5px] font-semibold text-amber-200">
                    {latest.factNoteTitle}
                  </p>
                  {latest.factNoteBody && (
                    <p className="mt-1 text-[12px] leading-relaxed text-zinc-300">
                      {latest.factNoteBody}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          {previousUpdates.length > 0 && (
            <div className="space-y-2 pt-1">
              <p className="text-[11.5px] font-semibold tracking-wide text-zinc-500">
                {isEn ? 'Previous Updates' : '이전 업데이트'}
              </p>
              <div className="space-y-2">
                {previousUpdates.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-xl border border-white/[0.06] bg-[#18181b]/40 px-3.5 py-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[12.5px] font-semibold text-zinc-200">
                        {entry.title}
                      </span>
                      <span className="font-mono-code shrink-0 text-[11px] text-zinc-500">
                        {entry.date}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-white/[0.08] bg-[#111114] px-5 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleSnoozeWeek}
              className="whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#18181b] px-3 py-2 text-[12px] font-medium text-zinc-300 transition hover:border-white/25 hover:text-white"
            >
              {isEn ? 'Hide for 7 days' : '일주일 동안 보지 않기'}
            </button>
            <div className="flex items-center gap-2.5">
              <span className="hidden text-[11px] text-zinc-500 sm:inline">
                {isEn ? 'Reopen anytime from [News] at top-right' : '우측 상단 [새소식]에서 언제든 다시 확인 가능'}
              </span>
              <button
                type="button"
                onClick={handleConfirm}
                className="whitespace-nowrap rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
              >
                {isEn ? 'Got It' : '확인 완료'}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
