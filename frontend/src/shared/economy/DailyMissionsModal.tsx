import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  Clock,
  Flame,
  Gift,
  LogIn,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { KkiriShellIcon } from '../components/KkiriShellIcon';
import { useHubEconomy, type HubMissionKey } from './HubEconomyContext';

export function DailyMissionsModal() {
  const navigate = useNavigate();
  const { user, openAuthModal } = useAuth();
  const { economy, missionsOpen, closeMissionsModal, completeMission } = useHubEconomy();
  const [claimingKey, setClaimingKey] = useState<HubMissionKey | null>(null);

  if (!missionsOpen) return null;

  const shells = economy?.mission_shells ?? 0;
  const maxShells = economy?.max_shells ?? 20;
  const isAdmin = Boolean(economy?.is_admin);
  const pct = Math.min(100, Math.round((shells / maxShells) * 100));
  const pass = economy?.daily_pass;
  const streak = economy?.streak;

  const handleAttendance = async () => {
    if (!user) {
      closeMissionsModal();
      openAuthModal();
      return;
    }
    setClaimingKey('attendance');
    try {
      await completeMission('attendance');
    } finally {
      setClaimingKey(null);
    }
  };

  const isStandaloneStudio =
    (import.meta.env.VITE_APP_MODE || 'hub').trim().toLowerCase() === 'studio';

  const handleGoAction = (path: string | null, missionKey?: HubMissionKey) => {
    closeMissionsModal();
    if (isStandaloneStudio) {
      if (missionKey === 'rhyme_checker' || path?.includes('tab=rhyme')) {
        window.dispatchEvent(new CustomEvent('kkiri:studio-tab', { detail: 'rhyme' }));
        return;
      }
      if (path === '/studio') {
        window.dispatchEvent(new CustomEvent('kkiri:studio-tab', { detail: 'single' }));
        return;
      }
      if (path && (path.startsWith('/community') || path.startsWith('/release'))) {
        window.open(`https://www.kkiriplug.com${path}`, '_blank', 'noopener,noreferrer');
        return;
      }
    }
    if (missionKey === 'rhyme_checker' && (!path || path === '/studio')) {
      navigate('/creative?tab=rhyme');
      return;
    }
    if (path) navigate(path);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
      onClick={closeMissionsModal}
    >
      <div
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#111114] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#1ed760]/35 bg-[#1ed760]/12 text-[#1ed760]">
              <Gift className="h-4.5 w-4.5" strokeWidth={1.8} />
            </div>
            <div>
              <h2 className="text-[16px] font-semibold text-zinc-100">
                오늘의 미션 · 일일 패스
              </h2>
              <p className="mt-0.5 text-[12px] text-zinc-400">
                매일 리셋되는 기본 패스 + 미션 완료 시 조개(최대 {maxShells}개) 지급
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeMissionsModal}
            aria-label="닫기"
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!user ? (
          <div className="mt-5 rounded-xl border border-white/[0.08] bg-[#18181b] p-5 text-center">
            <p className="text-[13.5px] font-medium text-zinc-100">
              로그인하면 매일 무료 이용권과 오늘의 미션 보상을 받을 수 있습니다
            </p>
            <p className="mt-1.5 text-[12px] text-zinc-400">
              기본 혜택: 1곡 분석 일 10회 · AI 마스터링 일 1회 · Deep Coach 일 1회 무료
            </p>
            <button
              type="button"
              onClick={() => {
                closeMissionsModal();
                openAuthModal();
              }}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#1ed760] px-4 py-2 text-[12.5px] font-semibold text-[#09090b] transition hover:brightness-105"
            >
              <LogIn className="h-3.5 w-3.5" />
              <span>로그인하고 미션 시작</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-[#1ed760]/25 bg-[#1ed760]/[0.07] px-3.5 py-2.5 text-[12px] text-zinc-200">
              {isAdmin ? (
                <span>
                  <strong className="text-[#4ade80]">ADMIN 관리자 계정</strong>으로 로그인되어 일일 패스·미션 조개 차감 없이 스튜디오 전체 기능을 무제한으로 사용할 수 있습니다.
                </span>
              ) : (
                '오늘의 미션을 달성해 미션 조개를 모으고, 스튜디오·크리에이티브(Deep Coach · 타이틀 선정 · 앨범 커버 · 마스터링)와 릴리즈 기능을 무료로 활용해 보세요.'
              )}
            </div>
            {/* Wallet & Expiry Card */}
            <div className="rounded-xl border border-white/[0.08] bg-[#16161b] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KkiriShellIcon className="h-4 w-4 text-[#1ed760]" strokeWidth={1.8} />
                  <span className="text-[13px] font-semibold text-zinc-100">
                    보유 미션 조개
                  </span>
                  <span className="font-mono-code rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[12px] font-bold text-[#1ed760]">
                    {shells} / {maxShells}
                  </span>
                  {isAdmin && (
                    <span className="rounded border border-[#1ed760]/45 bg-[#1ed760]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#4ade80]">
                      ADMIN 무제한
                    </span>
                  )}
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <Clock className="h-3 w-3 text-zinc-500" />
                  <span>
                    {shells > 0 && economy?.next_expiry_date
                      ? `다음 소멸 예정: ${economy.next_expiry_date} (${economy.next_expiry_amount ?? 0}개 · D-${economy.days_until_expiry ?? 30})`
                      : '획득일 기준 30일 경과 시 지급분별 순차 소멸'}
                  </span>
                </span>
              </div>

              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-[#1ed760] transition-[width] duration-300"
                  style={{ width: `${pct}%` }}
                />
              </div>

              {/* Daily Pass Grid */}
              <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="text-[10.5px] text-zinc-500">1곡 기본 분석</div>
                  <div className="font-mono-code mt-0.5 text-[12.5px] font-semibold text-zinc-100">
                    {pass?.single_remaining ?? 10} / {pass?.single_limit ?? 10}회
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="text-[10.5px] text-zinc-500">AI 마스터링 무료</div>
                  <div className="font-mono-code mt-0.5 text-[12.5px] font-semibold text-zinc-100">
                    {pass?.master_free_remaining ?? 1} / {pass?.master_free_total ?? 1}회
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="text-[10.5px] text-zinc-500">Deep Coach</div>
                  <div className="font-mono-code mt-0.5 text-[12.5px] font-semibold text-zinc-100">
                    {(pass?.deep_coach_free_remaining ?? 1) > 0
                      ? '무료 1회'
                      : `일 ${pass?.deep_coach_daily_remaining ?? 0}/3회`}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="text-[10.5px] text-zinc-500">앨범 커버 (5조개)</div>
                  <div className="font-mono-code mt-0.5 text-[12.5px] font-semibold text-zinc-100">
                    일 {pass?.cover_daily_remaining ?? 1} / 1회
                  </div>
                </div>
              </div>
            </div>

            {/* Attendance Streak Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#16161b] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Flame className="h-4.5 w-4.5 shrink-0 text-amber-400" />
                <div>
                  <div className="flex items-center gap-2 text-[12.5px] font-semibold text-zinc-100">
                    <span>연속 출석 {streak?.current ?? 0}일차</span>
                    <span className="rounded bg-white/[0.06] px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-300">
                      3일 +{streak?.day3_bonus ?? 2}조개 · 7일 +{streak?.day7_bonus ?? 4}조개
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    매일 자정(KST) 기준으로 일일 패스가 리셋되며, 미션 조개는 최대 {maxShells}개까지 누적됩니다.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(streak?.attended_today) || claimingKey === 'attendance'}
                onClick={() => void handleAttendance()}
                className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition ${
                  streak?.attended_today
                    ? 'border border-white/[0.08] bg-[#18181b] text-zinc-500'
                    : 'bg-[#1ed760] text-[#09090b] hover:brightness-105'
                }`}
              >
                <CalendarCheck className="h-3.5 w-3.5" />
                <span>
                  {streak?.attended_today
                    ? '출석 완료'
                    : claimingKey === 'attendance'
                      ? '처리 중...'
                      : '오늘 출석 체크 (+1)'}
                </span>
              </button>
            </div>

            {/* Mission List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5 text-[12px] font-semibold text-zinc-300">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#1ed760]" />
                  <span>오늘의 미션 체크리스트</span>
                </span>
                <span className="text-[11px] font-normal text-zinc-500">
                  완료 시 불이 꺼지며 즉시 지급됩니다
                </span>
              </div>

              <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-[#16161b]">
                {(economy?.missions ?? []).map((m) => {
                  const done = m.completed;
                  return (
                    <div
                      key={m.key}
                      className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition ${
                        done ? 'bg-[#111114]/70 opacity-55' : 'bg-[#16161b]'
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${
                            done
                              ? 'bg-zinc-600'
                              : 'bg-[#1ed760] shadow-[0_0_8px_rgba(30,215,96,0.75)]'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`text-[12.5px] font-semibold ${
                                done ? 'text-zinc-400 line-through' : 'text-zinc-100'
                              }`}
                            >
                              {m.title}
                            </span>
                            <span className="rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ade80]">
                              조개 +{m.reward_shells}
                              {m.reward_master_bonus > 0
                                ? ` · 마스터링 +${m.reward_master_bonus}회`
                                : ''}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400">{m.description}</p>
                        </div>
                      </div>

                      {done ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.08] bg-[#18181b] px-2.5 py-1 text-[11px] font-medium text-zinc-400">
                          <Check className="h-3 w-3 text-[#1ed760]" />
                          <span>완료 · 지급됨</span>
                        </span>
                      ) : m.key === 'attendance' ? (
                        <button
                          type="button"
                          disabled={claimingKey === 'attendance'}
                          onClick={() => void handleAttendance()}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#1ed760] px-2.5 py-1 text-[11.5px] font-semibold text-[#09090b] transition hover:brightness-105"
                        >
                          <span>{m.cta_label}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleGoAction(m.action_path, m.key)}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-white/[0.1] bg-[#18181b] px-2.5 py-1 text-[11.5px] font-medium text-zinc-200 transition hover:border-[#1ed760]/45 hover:text-[#1ed760]"
                        >
                          <span>{m.cta_label}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Footer Policy Notice */}
            <div className="rounded-lg border border-white/[0.06] bg-[#141418] px-3.5 py-2.5 text-[11px] leading-relaxed text-zinc-400">
              • <strong className="text-zinc-200">일일 패스</strong>(1곡 분석 10회 · 마스터링 1회 · Deep Coach 1회)는 매일 00:00(KST) 초기화됩니다.
              <br />• <strong className="text-zinc-200">미션 조개</strong>는 최대 {maxShells}개까지 적립되며, <strong className="text-zinc-200">지급일로부터 30일이 지난 지급분부터 순차 자동 소멸</strong>됩니다(사용 시 만료 임박분 우선 차감). Deep Coach 추가 3조개(일 최대 3회), 타이틀 선정 5조개, 앨범 커버 1장 생성 5조개(일 최대 1회)가 차감됩니다.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
