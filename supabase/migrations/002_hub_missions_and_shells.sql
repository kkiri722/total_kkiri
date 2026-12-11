-- =====================================================================
-- KKIRI the plug 통합웹 일일 패스 · 오늘의 미션 · 미션 조개 스키마
-- 주의: 기존 KKIRI AI 라이브 테이블(user_wallets 등)은 절대 수정하지 않습니다.
-- 모든 신규 user_id FK는 탈퇴 시 자동 파기(ON DELETE CASCADE)됩니다.
-- =====================================================================

-- 1) 기존 hub_daily_passes 확장 (1곡 분석 10회 · 마스터링 사용/보너스 · 타이틀/커버 일일 상한)
ALTER TABLE public.hub_daily_passes
  ADD COLUMN IF NOT EXISTS single_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS master_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS master_bonus INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS title_used INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS cover_used INTEGER NOT NULL DEFAULT 0;

-- 2) 통합웹 전용 미션 조개 지갑 (최대 보유 20개 하드 캡 · 지급일 기준 30일 순차 소멸)
CREATE TABLE IF NOT EXISTS public.hub_mission_wallets (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tokens INTEGER NOT NULL DEFAULT 0 CHECK (tokens >= 0 AND tokens <= 20),
  last_activity_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 기존 10개 상한 제약이 이미 적용된 DB에서도 안전하게 20개 상한으로 갱신
ALTER TABLE public.hub_mission_wallets
  DROP CONSTRAINT IF EXISTS hub_mission_wallets_tokens_check;
ALTER TABLE public.hub_mission_wallets
  ADD CONSTRAINT hub_mission_wallets_tokens_check CHECK (tokens >= 0 AND tokens <= 20);

-- 2-1) 미션 조개 로트별(획득일시/만료일시) FIFO 잔액 테이블 (예: 11/1 지급분 -> 12/1 만료)
CREATE TABLE IF NOT EXISTS public.hub_mission_shell_lots (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL CHECK (amount > 0),
  remaining INTEGER NOT NULL CHECK (remaining >= 0),
  source TEXT NOT NULL,
  earned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_hub_shell_lots_user_exp
  ON public.hub_mission_shell_lots (user_id, expires_at);

ALTER TABLE public.hub_mission_shell_lots ENABLE ROW LEVEL SECURITY;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename = 'hub_mission_shell_lots'
      AND policyname = 'hub_mission_shell_lots_own_select'
  ) THEN
    CREATE POLICY hub_mission_shell_lots_own_select
      ON public.hub_mission_shell_lots
      FOR SELECT
      USING (auth.uid() = user_id);
  END IF;
END $$;

ALTER TABLE public.hub_mission_wallets ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hub_mission_wallets_select_own" ON public.hub_mission_wallets;
CREATE POLICY "hub_mission_wallets_select_own"
  ON public.hub_mission_wallets FOR SELECT
  USING (auth.uid() = user_id);

-- 3) 오늘의 미션 일일 달성 원장 (KST 날짜별 1회 멱등 지급 보장)
CREATE TABLE IF NOT EXISTS public.hub_daily_missions (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  mission_date DATE NOT NULL DEFAULT (timezone('Asia/Seoul', now()))::date,
  mission_key TEXT NOT NULL,
  reward_shells INTEGER NOT NULL DEFAULT 0,
  reward_master_bonus INTEGER NOT NULL DEFAULT 0,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, mission_date, mission_key)
);

CREATE INDEX IF NOT EXISTS idx_hub_daily_missions_user_date
  ON public.hub_daily_missions (user_id, mission_date);

ALTER TABLE public.hub_daily_missions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hub_daily_missions_select_own" ON public.hub_daily_missions;
CREATE POLICY "hub_daily_missions_select_own"
  ON public.hub_daily_missions FOR SELECT
  USING (auth.uid() = user_id);
