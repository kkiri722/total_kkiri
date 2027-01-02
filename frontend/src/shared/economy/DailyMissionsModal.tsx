import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  CalendarCheck,
  Check,
  Clock,
  Flame,
  LogIn,
  Sparkles,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { KkiriShellIcon } from '../components/KkiriShellIcon';
import { filterMissionsForAppMode } from '../studioHistorySync';
import { useLanguage } from '../i18n/LanguageContext';
import { useHubEconomy, type HubMissionKey } from './HubEconomyContext';

const MISSION_EN_COPY: Record<
  HubMissionKey,
  { title: string; description: string; ctaLabel: string }
> = {
  attendance: {
    title: 'Daily Check-In',
    description: 'Check in once a day for streak bonuses (3d +2 · 7d +4 Shells)',
    ctaLabel: 'Check In',
  },
  single_analysis: {
    title: '1 Track Scan',
    description: 'Complete a track scan in Studio for +1 bonus AI Mastering pass',
    ctaLabel: 'Go to Studio',
  },
  rhyme_checker: {
    title: 'Rhyme Checker Run',
    description: 'Analyze demo lyrics in Rhyme Checker',
    ctaLabel: 'Open Rhyme',
  },
  community_activity: {
    title: 'Community Feedback',
    description: 'Post a track or leave a helpful comment in Community',
    ctaLabel: 'Open Board',
  },
  release_compile: {
    title: 'Release Sheet Check',
    description: 'Preview or compile a release package in Release workspace',
    ctaLabel: 'Open Release',
  },
  daily_quiz: {
    title: "Today's Quiz",
    description: 'Pass the Daily 3-Min Quiz (2/3+ correct)',
    ctaLabel: 'Take Quiz',
  },
};

function pickMissionKkiriAsset(isAdmin: boolean, currentStreak: number): string {
  if (isAdmin || currentStreak >= 7) return '/assets/studio/kkiri/kkiri-crown.webp';
  if (currentStreak >= 3) return '/assets/studio/kkiri/kkiri-dj.webp';
  if (new Date().getHours() < 6) return '/assets/studio/kkiri/kkiri-pajama.webp';
  return '/assets/studio/kkiri/kkiri-classic.webp';
}

export function DailyMissionsModal() {
  const navigate = useNavigate();
  const { isEn } = useLanguage();
  const { user, openAuthModal } = useAuth();
  const { economy, missionsOpen, closeMissionsModal, completeMission } = useHubEconomy();
  const [claimingKey, setClaimingKey] = useState<HubMissionKey | null>(null);

  useEffect(() => {
    if (!missionsOpen) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeMissionsModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [missionsOpen, closeMissionsModal]);

  if (!missionsOpen) return null;

  const isEconomyLoading = Boolean(user && !economy);
  const visibleMissions = filterMissionsForAppMode(
    economy?.missions ?? [],
    import.meta.env.VITE_APP_MODE === 'studio'
  );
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
    const resolvedPath =
      missionKey === 'daily_quiz' && (!path || path === '/community')
        ? '/community?tab=quiz'
        : missionKey === 'rhyme_checker' && (!path || path === '/studio')
          ? '/creative?tab=rhyme'
          : path;

    if (isStandaloneStudio) {
      if (missionKey === 'rhyme_checker' || resolvedPath?.includes('tab=rhyme')) {
        window.dispatchEvent(new CustomEvent('kkiri:studio-tab', { detail: 'rhyme' }));
        return;
      }
      if (resolvedPath === '/studio') {
        window.dispatchEvent(new CustomEvent('kkiri:studio-tab', { detail: 'single' }));
        return;
      }
      if (resolvedPath && (resolvedPath.startsWith('/community') || resolvedPath.startsWith('/release'))) {
        window.open(`https://www.kkiriplug.com${resolvedPath}`, '_blank', 'noopener,noreferrer');
        return;
      }
    }
    if (resolvedPath) navigate(resolvedPath);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 px-4 py-6 backdrop-blur-xs"
      onClick={closeMissionsModal}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={isEn ? "Today's Missions · Daily Pass" : '오늘의 미션 · 일일 패스'}
        className="max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-white/[0.12] bg-[#111114] p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/[0.08] pb-4">
          <div className="flex items-center gap-2.5">
            <img
              src={pickMissionKkiriAsset(isAdmin, streak?.current ?? 0)}
              alt="KKIRI"
              className="h-12 w-12 shrink-0 object-contain drop-shadow-[0_4px_12px_rgba(30,215,96,0.25)]"
            />
            <div>
              <h2 className="text-[16px] font-semibold text-zinc-100">
                {isEn ? "Today's Missions · Daily Pass" : '오늘의 미션 · 일일 패스'}
              </h2>
              <p className="mt-0.5 text-[12px] text-zinc-400">
                {isEn
                  ? `Daily passes reset every day · Earn up to ${maxShells} Mission Shells`
                  : `매일 리셋되는 기본 패스 + 미션 완료 시 조개(최대 ${maxShells}개) 지급`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={closeMissionsModal}
            aria-label={isEn ? 'Close' : '닫기'}
            className="rounded-lg p-1.5 text-zinc-400 transition hover:bg-white/[0.06] hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {!user ? (
          <div className="mt-5 rounded-xl border border-white/[0.08] bg-[#18181b] p-5 text-center">
            <p className="text-[13.5px] font-medium text-zinc-100">
              {isEn
                ? 'Sign in for daily free passes and Mission Shell rewards'
                : '로그인하면 매일 무료 이용권과 오늘의 미션 보상을 받을 수 있습니다'}
            </p>
            <p className="mt-1.5 text-[12px] text-zinc-400">
              {isEn
                ? 'Included daily: 10 Track Scans · 1 AI Mastering · 1 Deep Coach free'
                : '기본 혜택: 1곡 분석 일 10회 · AI 마스터링 일 1회 · Deep Coach 일 1회 무료'}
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
              <span>{isEn ? 'Sign In & Start Missions' : '로그인하고 미션 시작'}</span>
            </button>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            {/* Wallet & Expiry Card */}
            <div className="rounded-xl border border-white/[0.08] bg-[#16161b] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <KkiriShellIcon className="h-4 w-4 text-[#1ed760]" strokeWidth={1.8} />
                  <span className="text-[13px] font-semibold text-zinc-100">
                    {isEn ? 'Mission Shells' : '보유 미션 조개'}
                  </span>
                  <span className="font-mono-code rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-2 py-0.5 text-[12px] font-bold text-[#1ed760]">
                    {isEconomyLoading ? `-- / ${maxShells}` : `${shells} / ${maxShells}`}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <Clock className="h-3 w-3 text-zinc-500" />
                  <span>
                    {shells > 0 && economy?.next_expiry_date
                      ? isEn
                        ? `Next expiry: ${economy.next_expiry_date} (${economy.next_expiry_amount ?? 0} · D-${economy.days_until_expiry ?? 30})`
                        : `다음 소멸 예정: ${economy.next_expiry_date} (${economy.next_expiry_amount ?? 0}개 · D-${economy.days_until_expiry ?? 30})`
                      : isEn
                        ? 'Each reward expires 30 days after credit (FIFO)'
                        : '획득일 기준 30일 경과 시 지급분별 순차 소멸'}
                  </span>
                </span>
              </div>

              <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                <div
                  className="h-full rounded-full bg-[#1ed760] transition-[width] duration-300"
                  style={{ width: `${isEconomyLoading ? 0 : pct}%` }}
                />
              </div>

              {/* Daily Pass Grid */}
              <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="truncate whitespace-nowrap text-[10.5px] text-zinc-500">
                    {isEn ? 'Track Scan' : '1곡 기본 분석'}
                  </div>
                  <div className="font-mono-code mt-0.5 whitespace-nowrap text-[12.5px] font-semibold text-zinc-100">
                    {pass?.single_remaining ?? 10} / {pass?.single_limit ?? 10}
                    {isEn ? '' : '회'}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="truncate whitespace-nowrap text-[10.5px] text-zinc-500">
                    {isEn ? 'AI Mastering' : 'AI 마스터링 무료'}
                  </div>
                  <div className="font-mono-code mt-0.5 whitespace-nowrap text-[12.5px] font-semibold text-zinc-100">
                    {pass?.master_free_remaining ?? 1} / {pass?.master_free_total ?? 1}
                    {isEn ? '' : '회'}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="truncate whitespace-nowrap text-[10.5px] text-zinc-500">
                    {(pass?.deep_coach_free_remaining ?? 1) > 0
                      ? 'Deep Coach'
                      : isEn
                        ? 'Deep Coach (+3)'
                        : 'Deep Coach (추가 3조개)'}
                  </div>
                  <div className="font-mono-code mt-0.5 whitespace-nowrap text-[12.5px] font-semibold text-zinc-100">
                    {(pass?.deep_coach_free_remaining ?? 1) > 0
                      ? isEn ? '1 Free' : '무료 1회'
                      : isEn
                        ? `${pass?.deep_coach_daily_remaining ?? 0} / 3 day`
                        : `일 ${pass?.deep_coach_daily_remaining ?? 0} / 3회`}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="truncate whitespace-nowrap text-[10.5px] text-zinc-500">
                    {isEn ? '1-Track Compare' : '1트랙 비교 · 일 6회 무료'}
                  </div>
                  <div className="font-mono-code mt-0.5 whitespace-nowrap text-[12.5px] font-semibold text-zinc-100">
                    {pass?.mix_preview_remaining !== undefined
                      ? `${pass.mix_preview_remaining} / ${pass.mix_preview_limit ?? 6}`
                      : isEn
                        ? `${pass?.mix_preview_limit ?? 6} free/day`
                        : `일 ${pass?.mix_preview_limit ?? 6}회 무료`}
                  </div>
                </div>
                <div className="rounded-lg border border-white/[0.06] bg-[#111114] px-2.5 py-2">
                  <div className="truncate whitespace-nowrap text-[10.5px] text-zinc-500">
                    {isEn ? 'Cover (5 🐚)' : '앨범 커버 (5조개)'}
                  </div>
                  <div className="font-mono-code mt-0.5 whitespace-nowrap text-[12.5px] font-semibold text-zinc-100">
                    {isEn
                      ? `${pass?.cover_daily_remaining ?? 1} / 1 day`
                      : `일 ${pass?.cover_daily_remaining ?? 1} / 1회`}
                  </div>
                </div>
              </div>
            </div>

            {/* Attendance Streak Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/[0.08] bg-[#16161b] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <Flame className="h-4.5 w-4.5 shrink-0 text-amber-400" />
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[12.5px] font-semibold text-zinc-100">
                    <span>
                      {isEn
                        ? `${streak?.current ?? 0}-Day Streak`
                        : `연속 출석 ${streak?.current ?? 0}일차`}
                    </span>
                    <span className="whitespace-nowrap rounded bg-white/[0.06] px-1.5 py-0.5 text-[10.5px] font-medium text-zinc-300">
                      {isEn
                        ? `3d +${streak?.day3_bonus ?? 2} · 7d +${streak?.day7_bonus ?? 4} 🐚`
                        : `3일 +${streak?.day3_bonus ?? 2}조개 · 7일 +${streak?.day7_bonus ?? 4}조개`}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-400">
                    {isEn
                      ? `Daily passes reset at 00:00 KST. Mission Shells stack up to ${maxShells}.`
                      : `매일 자정(KST) 기준으로 일일 패스가 리셋되며, 미션 조개는 최대 ${maxShells}개까지 누적됩니다.`}
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={Boolean(streak?.attended_today) || claimingKey === 'attendance'}
                onClick={() => void handleAttendance()}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-[12px] font-semibold transition ${
                  streak?.attended_today
                    ? 'border border-white/[0.08] bg-[#18181b] text-zinc-500'
                    : 'bg-[#1ed760] text-[#09090b] hover:brightness-105'
                }`}
              >
                <CalendarCheck className="h-3.5 w-3.5" />
                <span>
                  {streak?.attended_today
                    ? isEn ? 'Checked In' : '출석 완료'
                    : claimingKey === 'attendance'
                      ? isEn ? 'Claiming...' : '처리 중...'
                      : isEn ? 'Check In Today (+1)' : '오늘 출석 체크 (+1)'}
                </span>
              </button>
            </div>

            {/* Mission List */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-0.5 text-[12px] font-semibold text-zinc-300">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#1ed760]" />
                  <span>{isEn ? "Today's Missions" : '오늘의 미션 체크리스트'}</span>
                </span>
                <span className="text-[11px] font-normal text-zinc-500">
                  {isEn ? 'Rewards credit immediately on completion' : '완료 시 불이 꺼지며 즉시 지급됩니다'}
                </span>
              </div>

              <div className="divide-y divide-white/[0.06] overflow-hidden rounded-xl border border-white/[0.08] bg-[#16161b]">
                {visibleMissions.length === 0 ? (
                  <div className="px-4 py-6 text-center text-[12px] leading-relaxed text-zinc-400">
                    {isEconomyLoading
                      ? isEn
                        ? 'Loading today’s missions... If you are offline or the server is waking up, please check back shortly.'
                        : '오늘의 미션 정보를 불러오는 중입니다. 오프라인이거나 서버가 깨어나는 중이면 잠시 후 다시 확인해 주세요.'
                      : isEn
                        ? 'No missions are available right now. Please try again in a moment.'
                        : '현재 표시할 미션이 없습니다. 잠시 후 다시 시도해 주세요.'}
                  </div>
                ) : (
                  visibleMissions.map((m) => {
                  const done = m.completed;
                  const enCopy = MISSION_EN_COPY[m.key];
                  const mTitle = isEn && enCopy ? enCopy.title : m.title;
                  const mDesc = isEn && enCopy ? enCopy.description : m.description;
                  const mCta = isEn && enCopy ? enCopy.ctaLabel : m.cta_label;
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
                              {mTitle}
                            </span>
                            <span className="whitespace-nowrap rounded border border-[#1ed760]/30 bg-[#1ed760]/10 px-1.5 py-0.5 text-[10px] font-semibold text-[#4ade80]">
                              {isEn ? `+${m.reward_shells} 🐚` : `조개 +${m.reward_shells}`}
                              {m.reward_master_bonus > 0
                                ? isEn
                                  ? ` · +${m.reward_master_bonus} Master`
                                  : ` · 마스터링 +${m.reward_master_bonus}회`
                                : ''}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[11px] text-zinc-400">{mDesc}</p>
                        </div>
                      </div>

                      {done ? (
                        <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/[0.08] bg-[#18181b] px-2.5 py-1 text-[11px] font-medium text-zinc-400">
                          <Check className="h-3 w-3 text-[#1ed760]" />
                          <span>{isEn ? 'Claimed' : '완료 · 지급됨'}</span>
                        </span>
                      ) : m.key === 'attendance' ? (
                        <button
                          type="button"
                          disabled={claimingKey === 'attendance'}
                          onClick={() => void handleAttendance()}
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg bg-[#1ed760] px-2.5 py-1 text-[11.5px] font-semibold text-[#09090b] transition hover:brightness-105"
                        >
                          <span>{mCta}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleGoAction(m.action_path, m.key)}
                          className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg border border-white/[0.1] bg-[#18181b] px-2.5 py-1 text-[11.5px] font-medium text-zinc-200 transition hover:border-[#1ed760]/45 hover:text-[#1ed760]"
                        >
                          <span>{mCta}</span>
                          <ArrowRight className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  );
                })
                )}
              </div>
            </div>

            {/* Footer Policy Notice */}
            <div className="rounded-lg border border-white/[0.06] bg-[#141418] px-3.5 py-2.5 text-[11px] leading-relaxed text-zinc-400">
              {isEn ? (
                <>
                  • <strong className="text-zinc-200">Daily Pass</strong> (10 Scans · 1 Mastering · 1 Deep Coach) resets daily at 00:00 KST.
                  <br />• <strong className="text-zinc-200">Mission Shells</strong> stack up to {maxShells} and expire 30 days after each credit (oldest spent first). Extra uses: Deep Coach 3 🐚 (max 3/day), AI Polish WAV 2 🐚, Extra Master 2 🐚, Title Picker 3–5 🐚 (2–5 tracks: 3 · 6–10: 5), AI Artwork 5 🐚 (max 1/day).
                  <br />• <strong className="text-zinc-200">Sample tryouts excluded:</strong> Built-in samples (sample track, sample photo, rhyme sample verses, release sample folder) do not count toward Today&apos;s Missions. Please run with your own track, lyrics, or release materials.
                </>
              ) : (
                <>
                  • <strong className="text-zinc-200">일일 패스</strong>(1곡 분석 10회 · 마스터링 1회 · Deep Coach 1회)는 매일 00:00(KST) 초기화됩니다.
                  <br />• <strong className="text-zinc-200">미션 조개</strong>(결제 없는 무료 적립 포인트)는 최대 {maxShells}개까지 적립되며, <strong className="text-zinc-200">지급일로부터 30일이 지난 지급분부터 순차 자동 소멸</strong>됩니다(사용 시 만료 임박분 우선 차감). 사용처: 1트랙 보정 WAV 2 · 마스터링 추가 2 · Deep Coach 추가 3(일 3회) · 타이틀 선정 3~5(2~5곡 3 · 6~10곡 5) · AI 아트워크 5(일 1회).
                  <br />• <strong className="text-zinc-200">샘플 체험 제외:</strong> 샘플 곡 · 샘플 사진 · 라임 체커 샘플 가사 · 릴리즈 샘플 폴더 등 기본 샘플 체험은 오늘의 미션 달성에서 제외됩니다. 본인 음원·가사·발매 자료로 실행해 주세요.
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
