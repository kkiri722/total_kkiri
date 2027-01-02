import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { toast } from 'sonner';
import { resolveApiUrl } from '../../features/release/api/client';
import { useAuth } from '../auth/AuthContext';
import { getFreshAccessToken } from '../auth/supabaseClient';
import { trackEvent } from '../analytics/ga4';

export type HubFeatureKey =
  | 'single_analysis'
  | 'mastering'
  | 'ai_mixing'
  | 'deep_coach'
  | 'title_picker'
  | 'album_cover';

export type HubMissionKey =
  | 'attendance'
  | 'single_analysis'
  | 'rhyme_checker'
  | 'community_activity'
  | 'release_compile'
  | 'daily_quiz';

export interface HubDailyPassStatus {
  single_used: number;
  single_limit: number;
  single_remaining: number;
  master_used: number;
  master_free_total: number;
  master_free_remaining: number;
  master_extra_shell_cost: number;
  mix_used?: number;
  mix_free_limit?: number;
  mix_free_remaining?: number;
  mix_extra_shell_cost?: number;
  mix_preview_limit?: number;
  mix_preview_remaining?: number;
  deep_coach_used: number;
  deep_coach_free_limit: number;
  deep_coach_free_remaining: number;
  deep_coach_daily_limit: number;
  deep_coach_daily_remaining: number;
  deep_coach_shell_cost: number;
  title_used: number;
  title_ep_shell_cost?: number;
  title_shell_cost: number;
  cover_used: number;
  cover_daily_limit: number;
  cover_daily_remaining: number;
  cover_shell_cost: number;
  cover_free_vouchers?: number;
  studio_cover_event_claimed?: boolean;
}

export interface HubMissionItem {
  key: HubMissionKey;
  title: string;
  description: string;
  reward_shells: number;
  reward_master_bonus: number;
  action_path: string | null;
  cta_label: string;
  completed: boolean;
  completed_at: string | null;
}

export interface HubEconomyStatus {
  kst_date: string;
  is_admin?: boolean;
  mission_shells: number;
  max_shells: number;
  days_until_expiry: number;
  inactivity_expire_days: number;
  expired_recently: boolean;
  expired_shells_recently?: number;
  next_expiry_date?: string | null;
  next_expiry_amount?: number;
  daily_pass: HubDailyPassStatus;
  streak: {
    current: number;
    longest: number;
    attended_today: boolean;
    next_milestone: number;
    day3_bonus: number;
    day7_bonus: number;
  };
  missions: HubMissionItem[];
  remaining_missions_count: number;
}

export interface ConsumeResult {
  allowed: boolean;
  feature: HubFeatureKey;
  used_source: 'daily_pass' | 'mission_shells' | 'admin' | 'event_voucher';
  shells_spent: number;
  delegation_token?: string | null;
  economy: HubEconomyStatus;
}

interface HubEconomyContextValue {
  isHubEconomyActive: boolean;
  economy: HubEconomyStatus | null;
  loading: boolean;
  missionsOpen: boolean;
  openMissionsModal: () => void;
  closeMissionsModal: () => void;
  refreshEconomy: () => Promise<HubEconomyStatus | null>;
  applyEconomyPayload: (next: HubEconomyStatus) => void;
  completeMission: (
    missionKey: HubMissionKey,
    opts?: { silent?: boolean },
  ) => Promise<boolean>;
  consumeFeature: (
    feature: HubFeatureKey,
    options?: { trackCount?: number },
  ) => Promise<ConsumeResult>;
  refundFeature: (feature: HubFeatureKey, shellsSpent: number) => Promise<void>;
}

const NOOP_VALUE: HubEconomyContextValue = {
  isHubEconomyActive: false,
  economy: null,
  loading: false,
  missionsOpen: false,
  openMissionsModal: () => {},
  closeMissionsModal: () => {},
  refreshEconomy: async () => null,
  applyEconomyPayload: () => {},
  completeMission: async () => false,
  consumeFeature: async (feature) => ({
    allowed: true,
    feature,
    used_source: 'daily_pass',
    shells_spent: 0,
    economy: {
      kst_date: '',
      is_admin: false,
      mission_shells: 0,
      max_shells: 20,
      days_until_expiry: 30,
      inactivity_expire_days: 30,
      expired_recently: false,
      expired_shells_recently: 0,
      next_expiry_date: null,
      next_expiry_amount: 0,
      daily_pass: {
        single_used: 0,
        single_limit: 10,
        single_remaining: 10,
        master_used: 0,
        master_free_total: 1,
        master_free_remaining: 1,
        master_extra_shell_cost: 2,
        mix_used: 0,
        mix_free_limit: 0,
        mix_free_remaining: 0,
        mix_extra_shell_cost: 2,
        deep_coach_used: 0,
        deep_coach_free_limit: 1,
        deep_coach_free_remaining: 1,
        deep_coach_daily_limit: 3,
        deep_coach_daily_remaining: 3,
        deep_coach_shell_cost: 3,
        title_used: 0,
        title_shell_cost: 5,
        cover_used: 0,
        cover_daily_limit: 1,
        cover_daily_remaining: 1,
        cover_shell_cost: 5,
      },
      streak: {
        current: 0,
        longest: 0,
        attended_today: false,
        next_milestone: 3,
        day3_bonus: 2,
        day7_bonus: 4,
      },
      missions: [],
      remaining_missions_count: 0,
    },
  }),
  refundFeature: async () => {},
};

const HubEconomyContext = createContext<HubEconomyContextValue>(NOOP_VALUE);

async function parseErrorDetail(res: Response, fallback: string): Promise<string> {
  try {
    const json = (await res.json()) as { detail?: string; message?: string };
    if (json?.detail) return String(json.detail);
    if (json?.message) return String(json.message);
  } catch {
    // ignore JSON error
  }
  return fallback;
}

const ECON_SNAP_PREFIX = 'kkiri_econ_snap_v1:';

function readEconomySnapshot(userId: string): HubEconomyStatus | null {
  try {
    const raw = sessionStorage.getItem(`${ECON_SNAP_PREFIX}${userId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as HubEconomyStatus;
    if (!parsed || typeof parsed.mission_shells !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeEconomySnapshot(userId: string | undefined, payload: HubEconomyStatus | null): void {
  if (!userId) return;
  try {
    if (!payload) {
      sessionStorage.removeItem(`${ECON_SNAP_PREFIX}${userId}`);
      return;
    }
    sessionStorage.setItem(`${ECON_SNAP_PREFIX}${userId}`, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

export function HubEconomyProvider({ children }: { children: ReactNode }) {
  const { user, openAuthModal } = useAuth();
  const [economy, setEconomy] = useState<HubEconomyStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [missionsOpen, setMissionsOpen] = useState(false);
  const expiryNotifiedRef = useRef<string | null>(null);
  const autoAttendKeyRef = useRef<string | null>(null);

  const openMissionsModal = useCallback(() => setMissionsOpen(true), []);
  const closeMissionsModal = useCallback(() => setMissionsOpen(false), []);

  const applyEconomyPayload = useCallback(
    (next: HubEconomyStatus) => {
      setEconomy(next);
      writeEconomySnapshot(user?.id, next);
    },
    [user?.id],
  );

  const completeMission = useCallback(
    async (missionKey: HubMissionKey, opts?: { silent?: boolean }): Promise<boolean> => {
      if (!user?.id) return false;
      const token = await getFreshAccessToken();
      if (!token) return false;
      try {
        const res = await fetch(
          resolveApiUrl(`/api/hub/missions/${encodeURIComponent(missionKey)}/complete`),
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` },
          },
        );
        if (!res.ok) return false;
        const data = (await res.json()) as {
          newly_completed: boolean;
          shells_awarded: number;
          streak_bonus_shells: number;
          master_bonus_awarded: number;
          capped_at_max: boolean;
          economy: HubEconomyStatus;
        };
        setEconomy(data.economy);
        writeEconomySnapshot(user?.id, data.economy);
        if (data.newly_completed) {
          trackEvent('mission_complete', {
            mission_key: missionKey,
            shells_awarded: data.shells_awarded ?? 0,
          });
        }
        if (data.newly_completed && !opts?.silent) {
          const parts: string[] = [];
          if (data.shells_awarded > 0) parts.push(`미션 조개 +${data.shells_awarded}`);
          if (data.streak_bonus_shells > 0) {
            parts.push(`연속 출석 보너스 +${data.streak_bonus_shells}`);
          }
          if (data.master_bonus_awarded > 0) {
            parts.push(`AI 마스터링 +${data.master_bonus_awarded}회`);
          }
          if (data.capped_at_max) {
            parts.push(`최대 보유 한도(${data.economy?.max_shells ?? 20}개) 도달`);
          }
          if (missionKey === 'attendance') {
            const day = data.economy?.streak?.current ?? 1;
            toast.success(
              parts.length > 0
                ? `출석 체크 완료 (${day}일차) · ${parts.join(' · ')}`
                : `오늘 출석 체크가 완료되었습니다. (${day}일차)`,
            );
          } else {
            toast.success(
              parts.length > 0
                ? `미션 완료 · ${parts.join(' · ')}`
                : '오늘의 미션이 완료되었습니다.',
            );
          }
        }
        return data.newly_completed;
      } catch {
        return false;
      }
    },
    [user?.id],
  );

  const refreshEconomy = useCallback(async (): Promise<HubEconomyStatus | null> => {
    if (!user?.id) {
      setEconomy(null);
      return null;
    }
    const token = await getFreshAccessToken();
    if (!token) {
      setEconomy(null);
      return null;
    }
    setLoading(true);
    try {
      const res = await fetch(resolveApiUrl('/api/hub/economy'), {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as HubEconomyStatus;
      setEconomy(data);
      writeEconomySnapshot(user?.id, data);
      if (data.expired_recently && expiryNotifiedRef.current !== data.kst_date) {
        expiryNotifiedRef.current = data.kst_date;
        const expiredCnt = data.expired_shells_recently ?? 0;
        toast.info(
          expiredCnt > 0
            ? `획득 후 30일이 지난 미션 조개 ${expiredCnt}개가 순차 자동 소멸되었습니다.`
            : '획득 후 30일이 지난 미션 조개가 순차 자동 소멸되었습니다.',
        );
      }
      if (data.kst_date && data.streak && !data.streak.attended_today) {
        const attendGuardKey = `${user.id}:${data.kst_date}`;
        if (autoAttendKeyRef.current !== attendGuardKey) {
          autoAttendKeyRef.current = attendGuardKey;
          void completeMission('attendance');
        }
      }
      return data;
    } catch {
      return null;
    } finally {
      setLoading(false);
    }
  }, [user?.id, completeMission]);

  useEffect(() => {
    if (!user?.id) {
      setEconomy(null);
      setLoading(false);
      expiryNotifiedRef.current = null;
      autoAttendKeyRef.current = null;
      return;
    }
    const snap = readEconomySnapshot(user.id);
    setEconomy(snap);
    setLoading(true);
    void refreshEconomy();
  }, [user?.id, refreshEconomy]);

  const consumeFeature = useCallback(
    async (
      feature: HubFeatureKey,
      options?: { trackCount?: number },
    ): Promise<ConsumeResult> => {
      if (!user?.id) {
        openAuthModal();
        throw new Error('로그인이 필요합니다.');
      }
      const token = await getFreshAccessToken();
      if (!token) {
        openAuthModal();
        throw new Error('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
      }
      const payload: { feature: HubFeatureKey; track_count?: number } = { feature };
      if (options?.trackCount && options.trackCount > 0) {
        payload.track_count = Math.round(options.trackCount);
      }
      let res = await fetch(resolveApiUrl('/api/hub/passes/consume'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        const refreshed = await getFreshAccessToken(true);
        if (refreshed) {
          res = await fetch(resolveApiUrl('/api/hub/passes/consume'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${refreshed}`,
            },
            body: JSON.stringify(payload),
          });
        }
      }
      if (res.status === 401) {
        openAuthModal();
        throw new Error('로그인 세션이 만료되었습니다. 다시 로그인해 주세요.');
      }
      if (!res.ok) {
        const msg = await parseErrorDetail(res, '이용 한도 또는 미션 조개를 확인해 주세요.');
        if (res.status === 402) {
          setMissionsOpen(true);
        }
        throw new Error(msg);
      }
      const data = (await res.json()) as ConsumeResult;
      setEconomy(data.economy);
      writeEconomySnapshot(user?.id, data.economy);
      return data;
    },
    [user?.id, openAuthModal],
  );

  const refundFeature = useCallback(
    async (feature: HubFeatureKey, shellsSpent: number): Promise<void> => {
      if (!user?.id) return;
      const token = await getFreshAccessToken();
      if (!token) return;
      try {
        let res = await fetch(resolveApiUrl('/api/hub/passes/refund'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ feature, shells_spent: shellsSpent }),
        });
        if (res.status === 401) {
          const refreshed = await getFreshAccessToken(true);
          if (refreshed) {
            res = await fetch(resolveApiUrl('/api/hub/passes/refund'), {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${refreshed}`,
              },
              body: JSON.stringify({ feature, shells_spent: shellsSpent }),
            });
          }
        }
        if (!res.ok) return;
        const data = (await res.json()) as { economy?: HubEconomyStatus };
        if (data.economy) {
          setEconomy(data.economy);
          writeEconomySnapshot(user?.id, data.economy);
        }
      } catch {
        // ignore refund network error
      }
    },
    [user?.id],
  );

  return (
    <HubEconomyContext.Provider
      value={{
        isHubEconomyActive: true,
        economy,
        loading,
        missionsOpen,
        openMissionsModal,
        closeMissionsModal,
        refreshEconomy,
        applyEconomyPayload,
        completeMission,
        consumeFeature,
        refundFeature,
      }}
    >
      {children}
    </HubEconomyContext.Provider>
  );
}

export function useHubEconomy(): HubEconomyContextValue {
  return useContext(HubEconomyContext);
}
