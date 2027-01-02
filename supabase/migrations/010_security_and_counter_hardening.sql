-- 010_security_and_counter_hardening.sql
-- Apply manually in Supabase SQL Editor for KKIRI-HITSONG (jinythhqgbrklnbabklx).
-- NOTE: public.dashboard_stats() is intentionally left untouched per operator request.

BEGIN;

-- 1. Revoke public/authenticated direct execution of legacy standalone wallet RPCs.
--    (service_role retains EXECUTE access if ever needed for maintenance.)
REVOKE EXECUTE ON FUNCTION public.consume_shells(integer, text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.reward_daily_analysis_shell(text, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_studio_wallet(text, text, text) FROM PUBLIC, anon, authenticated;

-- 2. Keep denormalized counters accurate on user deletion (CASCADE deletes).
CREATE OR REPLACE FUNCTION public.fn_sync_studio_room_heart_count_on_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  UPDATE public.user_studio_rooms r
     SET heart_count = (
       SELECT COUNT(*)::integer
         FROM public.studio_room_hearts h
        WHERE h.room_owner_id = OLD.room_owner_id
     )
   WHERE r.user_id = OLD.room_owner_id;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_studio_room_heart_count_on_delete ON public.studio_room_hearts;
CREATE TRIGGER trg_sync_studio_room_heart_count_on_delete
AFTER DELETE ON public.studio_room_hearts
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_studio_room_heart_count_on_delete();

CREATE OR REPLACE FUNCTION public.fn_sync_community_report_count_on_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  PERFORM set_config('kkiri.internal_moderation', 'on', true);
  IF OLD.target_type = 'post' THEN
    UPDATE public.community_posts
       SET report_count = (
         SELECT COUNT(DISTINCT reporter_id)::integer
           FROM public.community_reports
          WHERE target_type = 'post'
            AND target_id = OLD.target_id
       )
     WHERE id::text = OLD.target_id;
  END IF;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_community_report_count_on_delete ON public.community_reports;
CREATE TRIGGER trg_sync_community_report_count_on_delete
AFTER DELETE ON public.community_reports
FOR EACH ROW EXECUTE FUNCTION public.fn_sync_community_report_count_on_delete();

-- 3. Remove orphaned community_reports rows when a target post or comment is deleted.
CREATE OR REPLACE FUNCTION public.fn_cleanup_reports_on_post_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM public.community_reports
   WHERE target_type = 'post'
     AND target_id = OLD.id::text;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_cleanup_reports_on_post_delete ON public.community_posts;
CREATE TRIGGER trg_cleanup_reports_on_post_delete
AFTER DELETE ON public.community_posts
FOR EACH ROW EXECUTE FUNCTION public.fn_cleanup_reports_on_post_delete();

CREATE OR REPLACE FUNCTION public.fn_cleanup_reports_on_comment_delete()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  DELETE FROM public.community_reports
   WHERE target_type = 'comment'
     AND target_id = OLD.id::text;
  RETURN OLD;
END;
$$;

DROP TRIGGER IF EXISTS trg_cleanup_reports_on_comment_delete ON public.community_comments;
CREATE TRIGGER trg_cleanup_reports_on_comment_delete
AFTER DELETE ON public.community_comments
FOR EACH ROW EXECUTE FUNCTION public.fn_cleanup_reports_on_comment_delete();

-- 4. Server-side ledger CHECK constraints (safe NOT VALID -> VALIDATE pattern).
ALTER TABLE public.hub_mission_shell_lots
  DROP CONSTRAINT IF EXISTS chk_shell_lots_remaining_le_amount;
ALTER TABLE public.hub_mission_shell_lots
  ADD CONSTRAINT chk_shell_lots_remaining_le_amount CHECK (remaining <= amount) NOT VALID;
ALTER TABLE public.hub_mission_shell_lots
  VALIDATE CONSTRAINT chk_shell_lots_remaining_le_amount;

ALTER TABLE public.hub_daily_passes
  DROP CONSTRAINT IF EXISTS chk_hub_daily_passes_non_negative;
ALTER TABLE public.hub_daily_passes
  ADD CONSTRAINT chk_hub_daily_passes_non_negative CHECK (
    single_used >= 0
    AND master_used >= 0
    AND master_bonus >= 0
    AND mix_used >= 0
    AND deep_coach_used >= 0
    AND title_used >= 0
    AND cover_used >= 0
  ) NOT VALID;
ALTER TABLE public.hub_daily_passes
  VALIDATE CONSTRAINT chk_hub_daily_passes_non_negative;

-- 5. Server-side RRN (주민등록번호) block on community_posts and community_comments.
CREATE OR REPLACE FUNCTION public.fn_block_rrn_in_community_post()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF (COALESCE(NEW.title, '') || ' ' || COALESCE(NEW.summary, '')) ~ '\m[0-9]{6}-[1-4][0-9]{6}\M' THEN
    RAISE EXCEPTION '주민등록번호 등 민감 개인정보는 게시할 수 없습니다.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_rrn_in_community_post ON public.community_posts;
CREATE TRIGGER trg_block_rrn_in_community_post
BEFORE INSERT OR UPDATE ON public.community_posts
FOR EACH ROW EXECUTE FUNCTION public.fn_block_rrn_in_community_post();

CREATE OR REPLACE FUNCTION public.fn_block_rrn_in_community_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  IF COALESCE(NEW.body, '') ~ '\m[0-9]{6}-[1-4][0-9]{6}\M' THEN
    RAISE EXCEPTION '주민등록번호 등 민감 개인정보는 댓글에 작성할 수 없습니다.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_block_rrn_in_community_comment ON public.community_comments;
CREATE TRIGGER trg_block_rrn_in_community_comment
BEFORE INSERT OR UPDATE ON public.community_comments
FOR EACH ROW EXECUTE FUNCTION public.fn_block_rrn_in_community_comment();

-- 6. Revoke direct public/authenticated EXECUTE on internal trigger functions.
REVOKE EXECUTE ON FUNCTION
  public.fn_sync_studio_room_heart_count_on_delete(),
  public.fn_sync_community_report_count_on_delete(),
  public.fn_cleanup_reports_on_post_delete(),
  public.fn_cleanup_reports_on_comment_delete(),
  public.fn_block_rrn_in_community_post(),
  public.fn_block_rrn_in_community_comment()
FROM PUBLIC, anon, authenticated;

COMMIT;
