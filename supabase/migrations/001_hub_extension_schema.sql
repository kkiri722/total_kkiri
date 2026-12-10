-- =====================================================================
-- KKIRI the plug 통합 웹서비스 확장 스키마 (Additive & Idempotent)
-- 주의: 기존 KKIRI AI 라이브 테이블(user_wallets, attendance_logs,
--       analysis_history, shell_purchases 등)은 일절 수정하지 않습니다.
-- 모든 신규 user_id FK는 회원 탈퇴(Google Play 정책) 시 자동 파기되도록
-- ON DELETE CASCADE로 설정됩니다.
-- =====================================================================

-- 1) 일일 패스 (자정 KST 기준 리셋되는 무료 이용권 카운터)
CREATE TABLE IF NOT EXISTS public.hub_daily_passes (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  pass_date DATE NOT NULL DEFAULT (timezone('Asia/Seoul', now()))::date,
  master_preview_used INTEGER NOT NULL DEFAULT 0,
  master_full_used INTEGER NOT NULL DEFAULT 0,
  deep_coach_used INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, pass_date)
);

ALTER TABLE public.hub_daily_passes ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hub_daily_passes_select_own" ON public.hub_daily_passes;
CREATE POLICY "hub_daily_passes_select_own"
  ON public.hub_daily_passes FOR SELECT
  USING (auth.uid() = user_id);

-- 2) 웹 출석 스트릭 & 300 Cap 리워드 상태
CREATE TABLE IF NOT EXISTS public.hub_attendance_streaks (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  last_attend_date DATE,
  freeze_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hub_attendance_streaks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hub_attendance_streaks_select_own" ON public.hub_attendance_streaks;
CREATE POLICY "hub_attendance_streaks_select_own"
  ON public.hub_attendance_streaks FOR SELECT
  USING (auth.uid() = user_id);

-- 3) 커뮤니티(UGC) 약관 최초 1회 동의 기록
CREATE TABLE IF NOT EXISTS public.hub_community_agreements (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  terms_version TEXT NOT NULL DEFAULT '2026-12-10-v1',
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.hub_community_agreements ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "hub_community_agreements_own" ON public.hub_community_agreements;
CREATE POLICY "hub_community_agreements_own"
  ON public.hub_community_agreements FOR ALL
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

-- 4) 커뮤니티 게시글 (DAW / AI / COLLAB 분리 + 원본 WAV 제로 호스팅)
CREATE TABLE IF NOT EXISTS public.community_posts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  category TEXT NOT NULL CHECK (category IN ('DAW', 'AI', 'COLLAB')),
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  embed_url TEXT,
  r2_preview_key TEXT,
  studio_score NUMERIC(4,1),
  lufs_value NUMERIC(5,2),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'auto_hidden', 'removed')),
  report_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_community_posts_feed
  ON public.community_posts (category, status, created_at DESC);

ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "community_posts_read_active" ON public.community_posts;
CREATE POLICY "community_posts_read_active"
  ON public.community_posts FOR SELECT
  USING (status = 'active' OR auth.uid() = user_id);

DROP POLICY IF EXISTS "community_posts_insert_own" ON public.community_posts;
CREATE POLICY "community_posts_insert_own"
  ON public.community_posts FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "community_posts_update_own" ON public.community_posts;
CREATE POLICY "community_posts_update_own"
  ON public.community_posts FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "community_posts_delete_own" ON public.community_posts;
CREATE POLICY "community_posts_delete_own"
  ON public.community_posts FOR DELETE
  USING (auth.uid() = user_id);

-- 5) 커뮤니티 구조화 피드백 댓글 (60초 청취 + 50자 이상)
CREATE TABLE IF NOT EXISTS public.community_comments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id UUID NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  listened_seconds INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  is_helpful BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'auto_hidden', 'removed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_community_comments_post
  ON public.community_comments (post_id, created_at ASC);

ALTER TABLE public.community_comments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "community_comments_read_active" ON public.community_comments;
CREATE POLICY "community_comments_read_active"
  ON public.community_comments FOR SELECT
  USING (status = 'active' OR auth.uid() = user_id);

DROP POLICY IF EXISTS "community_comments_insert_own" ON public.community_comments;
CREATE POLICY "community_comments_insert_own"
  ON public.community_comments FOR INSERT
  WITH CHECK (auth.uid() = user_id);

-- 6) UGC & AI 결과물 신고 + 3건 누적 자동 블라인드 트리거
CREATE TABLE IF NOT EXISTS public.community_reports (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('post', 'comment', 'user', 'ai_output')),
  target_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (reporter_id, target_type, target_id)
);

ALTER TABLE public.community_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "community_reports_insert_own" ON public.community_reports;
CREATE POLICY "community_reports_insert_own"
  ON public.community_reports FOR INSERT
  WITH CHECK (auth.uid() = reporter_id);

DROP POLICY IF EXISTS "community_reports_select_own" ON public.community_reports;
CREATE POLICY "community_reports_select_own"
  ON public.community_reports FOR SELECT
  USING (auth.uid() = reporter_id);

CREATE OR REPLACE FUNCTION public.fn_auto_hide_reported_post()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cnt INTEGER;
BEGIN
  IF NEW.target_type = 'post' THEN
    SELECT COUNT(DISTINCT reporter_id)
      INTO v_cnt
      FROM public.community_reports
     WHERE target_type = 'post'
       AND target_id = NEW.target_id;

    UPDATE public.community_posts
       SET report_count = v_cnt,
           status = CASE WHEN v_cnt >= 3 AND status = 'active' THEN 'auto_hidden' ELSE status END,
           updated_at = NOW()
     WHERE id::text = NEW.target_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_auto_hide_reported_post ON public.community_reports;
CREATE TRIGGER trg_auto_hide_reported_post
  AFTER INSERT ON public.community_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_auto_hide_reported_post();

-- 7) 유저 차단 (즉시 숨김 처리용)
CREATE TABLE IF NOT EXISTS public.community_user_blocks (
  blocker_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  blocked_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (blocker_id, blocked_id)
);

ALTER TABLE public.community_user_blocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "community_user_blocks_own" ON public.community_user_blocks;
CREATE POLICY "community_user_blocks_own"
  ON public.community_user_blocks FOR ALL
  USING (auth.uid() = blocker_id)
  WITH CHECK (auth.uid() = blocker_id);
