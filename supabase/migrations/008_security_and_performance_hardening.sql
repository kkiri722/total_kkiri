-- =====================================================================
-- 008_security_and_performance_hardening.sql
-- KKIRI-HITSONG (jinythhqgbrklnbabklx) Security & Performance Hardening
--
-- 실행 안내 (중요):
--   - 이 파일은 AGENTS.md 규칙에 따라 에이전트가 자동 실행하지 않습니다.
--   - 내용을 직접 확인한 뒤 Supabase SQL Editor에서 1회 실행하세요.
--   - 전체가 BEGIN ... COMMIT 트랜잭션으로 묶여 있어 중간 오류 시 자동 롤백됩니다.
--   - 모든 DROP POLICY / CREATE INDEX 등은 재실행 가능한(Idempotent) 형태입니다.
--
-- 해결 대상 (Supabase Security & Performance Advisors 기준):
--   [보안 1] user_wallets / attendance_logs 레거시 ALL 정책 제거 (조개·차단·출석 조작 차단)
--   [보안 2] analysis_history 중복 레거시 정책 제거
--   [보안 3] user_studio_rooms / studio_room_hearts 클라이언트 직접 쓰기 정책 제거
--            (backend/app/core/studio_room.py가 service_role로 처리함)
--   [보안 4] anon, authenticated 역할의 TRUNCATE 권한 회수 (RLS 우회 방지)
--   [보안 5] handle_new_user() search_path 고정 (lint 0011)
--   [보안 6] sync_studio_wallet() 관리자 이메일 판별 시 JWT 클레임만 신뢰 (p_email 위조 차단)
--   [보안 7] SECURITY DEFINER 함수 12개 EXECUTE 권한 최소화 (lint 0028, 0029)
--   [성능 1] 외래키 및 마이페이지 조회 누락 인덱스 5개 추가 (lint 0001, 탈퇴 502 예방)
--   [성능 2] 잔여 RLS 정책 22개 auth.uid() -> (SELECT auth.uid()) 최적화 (lint 0003)
--   [성능 3] 중복 Permissive 정책 제거 (lint 0006)
-- =====================================================================

BEGIN;

-- =====================================================================
-- 1. 레거시 및 클라이언트 직접 쓰기 RLS 정책 제거 + TRUNCATE 회수
-- =====================================================================

-- 1-1) 구버전 ALL 정책 제거 (조회 전용 정책 wallets_select_own, attendance_select_own 유지)
DROP POLICY IF EXISTS "Users can view and update own wallet" ON public.user_wallets;
DROP POLICY IF EXISTS "Users can manage own attendance" ON public.attendance_logs;
DROP POLICY IF EXISTS "Users can manage own history" ON public.analysis_history;

-- 1-2) 나만의 작업실: 쓰기/하트 토글은 백엔드(service_role) 전용이므로 클라이언트 직접 쓰기 차단
--      (SELECT 정책 user_studio_rooms_select, studio_room_hearts_select_all은 그대로 유지)
DROP POLICY IF EXISTS "user_studio_rooms_insert_own" ON public.user_studio_rooms;
DROP POLICY IF EXISTS "user_studio_rooms_update_own" ON public.user_studio_rooms;
DROP POLICY IF EXISTS "studio_room_hearts_insert_own" ON public.studio_room_hearts;
DROP POLICY IF EXISTS "studio_room_hearts_delete_own" ON public.studio_room_hearts;

-- 1-3) RLS를 우회하는 TRUNCATE 권한을 클라이언트 역할에서 회수
REVOKE TRUNCATE ON ALL TABLES IN SCHEMA public FROM anon, authenticated;

-- =====================================================================
-- 2. SECURITY DEFINER 함수 하드닝 (search_path, JWT 검증, EXECUTE 권한)
-- =====================================================================

-- 2-1) handle_new_user() search_path 고정 (lint 0011_function_search_path_mutable)
ALTER FUNCTION public.handle_new_user() SET search_path = public;

-- 2-2) sync_studio_wallet() 관리자 이메일 판별 보강
--      - 기존 시그니처/반환 JSON 구조/웰컴 4조개 로직 100% 유지
--      - 관리자 100조개 보정 조건에서 클라이언트 파라미터 p_email 폴백 제거 -> auth.jwt() 클레임만 신뢰
CREATE OR REPLACE FUNCTION public.sync_studio_wallet(
  p_email text DEFAULT NULL::text,
  p_display_name text DEFAULT 'Producer'::text,
  p_provider text DEFAULT 'email'::text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid UUID := auth.uid();
  v_jwt_email TEXT := LOWER(BTRIM(COALESCE(auth.jwt() ->> 'email', '')));
  v_profile_email TEXT := COALESCE(NULLIF(BTRIM(auth.jwt() ->> 'email'), ''), NULLIF(BTRIM(p_email), ''));
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Seoul')::date;
  v_is_new BOOLEAN := FALSE;
  v_already BOOLEAN := FALSE;
  v_welcome_granted BOOLEAN := FALSE;
  v_launch_claimed BOOLEAN := FALSE;
  v_tokens INTEGER := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  INSERT INTO public.user_wallets (user_id, email, display_name, provider, tokens, welcome_granted)
  VALUES (v_uid, v_profile_email, COALESCE(p_display_name, 'Producer'), COALESCE(p_provider, 'email'), 4, TRUE)
  ON CONFLICT (user_id) DO NOTHING;

  SELECT COALESCE(tokens, 0), COALESCE(welcome_granted, FALSE), COALESCE(launch_bonus_claimed, FALSE)
  INTO v_tokens, v_welcome_granted, v_launch_claimed
  FROM public.user_wallets
  WHERE user_id = v_uid
  FOR UPDATE;

  IF NOT v_welcome_granted THEN
    UPDATE public.user_wallets
    SET
      tokens = GREATEST(COALESCE(tokens, 0), 4),
      welcome_granted = TRUE
    WHERE user_id = v_uid
    RETURNING tokens INTO v_tokens;
    v_is_new := TRUE;
  END IF;

  IF v_jwt_email = '436dus@gmail.com' AND COALESCE(v_tokens, 0) < 100 THEN
    UPDATE public.user_wallets
    SET tokens = 100
    WHERE user_id = v_uid
    RETURNING tokens INTO v_tokens;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.attendance_logs
    WHERE user_id = v_uid AND attend_date = v_today
  ) INTO v_already;

  RETURN jsonb_build_object(
    'welcome_bonus', v_is_new,
    'tokens', COALESCE(v_tokens, 0),
    'today_analysis_rewarded', v_already,
    'launch_bonus_claimed', COALESCE(v_launch_claimed, FALSE)
  );
END;
$function$;

-- 2-3) 내부/트리거/통계 전용 함수 9개: PUBLIC, anon, authenticated 실행 차단 (service_role만 허용)
--      (PostgreSQL 트리거는 소유자 권한으로 실행되므로 테이블 이벤트 트리거 동작에는 영향 없음)
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.handle_new_user() TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_auto_hide_reported_post() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.fn_auto_hide_reported_post() TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_guard_community_comment_update() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.fn_guard_community_comment_update() TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_guard_community_post_update() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.fn_guard_community_post_update() TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_is_community_admin(uuid) FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.fn_is_community_admin(uuid) TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_prevent_admin_block() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.fn_prevent_admin_block() TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_prevent_admin_report() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.fn_prevent_admin_report() TO service_role;

REVOKE EXECUTE ON FUNCTION public.fn_stamp_community_admin_author() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.fn_stamp_community_admin_author() TO service_role;

REVOKE EXECUTE ON FUNCTION public.dashboard_stats() FROM PUBLIC, anon, authenticated;
GRANT  EXECUTE ON FUNCTION public.dashboard_stats() TO service_role;

-- 2-4) 유저 JWT 호출 RPC 3개: 비로그인(PUBLIC, anon) 차단, authenticated / service_role만 허용
REVOKE EXECUTE ON FUNCTION public.consume_shells(integer, text, jsonb) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.consume_shells(integer, text, jsonb) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.reward_daily_analysis_shell(text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.reward_daily_analysis_shell(text, text) TO authenticated, service_role;

REVOKE EXECUTE ON FUNCTION public.sync_studio_wallet(text, text, text) FROM PUBLIC, anon;
GRANT  EXECUTE ON FUNCTION public.sync_studio_wallet(text, text, text) TO authenticated, service_role;

-- =====================================================================
-- 3. 누락 외래키 및 조회 커버링 인덱스 5개 추가 (lint 0001)
--    - 마이페이지 분석 기록 조회 가속 + 회원 탈퇴 시 CASCADE/SET NULL 502 타임아웃 예방
-- =====================================================================

CREATE INDEX IF NOT EXISTS idx_analysis_history_user_created
  ON public.analysis_history (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_community_posts_user_id
  ON public.community_posts (user_id);

CREATE INDEX IF NOT EXISTS idx_community_comments_user_id
  ON public.community_comments (user_id);

CREATE INDEX IF NOT EXISTS idx_community_user_blocks_blocked_id
  ON public.community_user_blocks (blocked_id);

CREATE INDEX IF NOT EXISTS idx_launch_bonus_claims_user_id
  ON public.launch_bonus_claims (user_id);

-- =====================================================================
-- 4. 잔여 RLS 정책 22개 auth.uid() -> (SELECT auth.uid()) 최적화 (lint 0003)
--    - 행마다 JWT 함수를 반복 호출하지 않고 쿼리당 1회만 평가되도록 InitPlan 유도
--    - 권한 범위 및 역할(TO public)은 기존 정책과 100% 동일하게 유지
-- =====================================================================

-- 1) public.user_wallets
DROP POLICY IF EXISTS "wallets_select_own" ON public.user_wallets;
CREATE POLICY "wallets_select_own"
  ON public.user_wallets FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 2) public.attendance_logs
DROP POLICY IF EXISTS "attendance_select_own" ON public.attendance_logs;
CREATE POLICY "attendance_select_own"
  ON public.attendance_logs FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 3) public.analysis_history
DROP POLICY IF EXISTS "history_all_own" ON public.analysis_history;
CREATE POLICY "history_all_own"
  ON public.analysis_history FOR ALL
  TO public
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- 4) public.shell_purchases
DROP POLICY IF EXISTS "purchases_select_own" ON public.shell_purchases;
CREATE POLICY "purchases_select_own"
  ON public.shell_purchases FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 5) public.shell_usage_logs
DROP POLICY IF EXISTS "usage_logs_select_own" ON public.shell_usage_logs;
CREATE POLICY "usage_logs_select_own"
  ON public.shell_usage_logs FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 6) public.hub_attendance_streaks
DROP POLICY IF EXISTS "hub_attendance_streaks_select_own" ON public.hub_attendance_streaks;
CREATE POLICY "hub_attendance_streaks_select_own"
  ON public.hub_attendance_streaks FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 7) public.hub_community_agreements
DROP POLICY IF EXISTS "hub_community_agreements_own" ON public.hub_community_agreements;
CREATE POLICY "hub_community_agreements_own"
  ON public.hub_community_agreements FOR ALL
  TO public
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- 8) public.hub_daily_missions
DROP POLICY IF EXISTS "hub_daily_missions_select_own" ON public.hub_daily_missions;
CREATE POLICY "hub_daily_missions_select_own"
  ON public.hub_daily_missions FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 9) public.hub_daily_passes
DROP POLICY IF EXISTS "hub_daily_passes_select_own" ON public.hub_daily_passes;
CREATE POLICY "hub_daily_passes_select_own"
  ON public.hub_daily_passes FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 10) public.hub_mission_shell_lots
DROP POLICY IF EXISTS "hub_mission_shell_lots_own_select" ON public.hub_mission_shell_lots;
CREATE POLICY "hub_mission_shell_lots_own_select"
  ON public.hub_mission_shell_lots FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 11) public.hub_mission_wallets
DROP POLICY IF EXISTS "hub_mission_wallets_select_own" ON public.hub_mission_wallets;
CREATE POLICY "hub_mission_wallets_select_own"
  ON public.hub_mission_wallets FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 12~15) public.community_posts
DROP POLICY IF EXISTS "community_posts_read_active" ON public.community_posts;
CREATE POLICY "community_posts_read_active"
  ON public.community_posts FOR SELECT
  TO public
  USING ((status = 'active'::text) OR ((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "community_posts_insert_own" ON public.community_posts;
CREATE POLICY "community_posts_insert_own"
  ON public.community_posts FOR INSERT
  TO public
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "community_posts_update_own" ON public.community_posts;
CREATE POLICY "community_posts_update_own"
  ON public.community_posts FOR UPDATE
  TO public
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "community_posts_delete_own" ON public.community_posts;
CREATE POLICY "community_posts_delete_own"
  ON public.community_posts FOR DELETE
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 16~19) public.community_comments
DROP POLICY IF EXISTS "community_comments_read_active" ON public.community_comments;
CREATE POLICY "community_comments_read_active"
  ON public.community_comments FOR SELECT
  TO public
  USING ((status = 'active'::text) OR ((SELECT auth.uid()) = user_id));

DROP POLICY IF EXISTS "community_comments_insert_own" ON public.community_comments;
CREATE POLICY "community_comments_insert_own"
  ON public.community_comments FOR INSERT
  TO public
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "community_comments_update_own" ON public.community_comments;
CREATE POLICY "community_comments_update_own"
  ON public.community_comments FOR UPDATE
  TO public
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "community_comments_delete_own" ON public.community_comments;
CREATE POLICY "community_comments_delete_own"
  ON public.community_comments FOR DELETE
  TO public
  USING ((SELECT auth.uid()) = user_id);

-- 20~21) public.community_reports (reporter_id 컬럼 기준)
DROP POLICY IF EXISTS "community_reports_select_own" ON public.community_reports;
CREATE POLICY "community_reports_select_own"
  ON public.community_reports FOR SELECT
  TO public
  USING ((SELECT auth.uid()) = reporter_id);

DROP POLICY IF EXISTS "community_reports_insert_own" ON public.community_reports;
CREATE POLICY "community_reports_insert_own"
  ON public.community_reports FOR INSERT
  TO public
  WITH CHECK ((SELECT auth.uid()) = reporter_id);

-- 22) public.community_user_blocks (blocker_id 컬럼 기준)
DROP POLICY IF EXISTS "community_user_blocks_own" ON public.community_user_blocks;
CREATE POLICY "community_user_blocks_own"
  ON public.community_user_blocks FOR ALL
  TO public
  USING ((SELECT auth.uid()) = blocker_id)
  WITH CHECK ((SELECT auth.uid()) = blocker_id);

COMMIT;
