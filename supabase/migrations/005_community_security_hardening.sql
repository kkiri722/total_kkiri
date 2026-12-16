-- Community security hardening: server-enforced edit tracking, immutable score/status fields,
-- and 3-report auto-hide trigger for comments as well as posts.
-- Run this once in Supabase SQL Editor.

CREATE OR REPLACE FUNCTION public.fn_guard_community_post_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('kkiri.internal_moderation', true) = 'on'
     OR auth.uid() IS NULL
     OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF OLD.status <> 'active' THEN
    RAISE EXCEPTION 'Cannot edit hidden or removed post';
  END IF;

  -- Lock protected / server-managed fields against client tampering
  NEW.user_id := OLD.user_id;
  NEW.status := OLD.status;
  NEW.report_count := OLD.report_count;
  NEW.studio_score := OLD.studio_score;
  NEW.lufs_value := OLD.lufs_value;
  NEW.r2_preview_key := OLD.r2_preview_key;
  NEW.created_at := OLD.created_at;

  -- Server-enforce edited_at whenever user-visible fields change
  IF NEW.title IS DISTINCT FROM OLD.title
     OR NEW.summary IS DISTINCT FROM OLD.summary
     OR NEW.category IS DISTINCT FROM OLD.category
     OR NEW.embed_url IS DISTINCT FROM OLD.embed_url THEN
    NEW.edited_at := NOW();
    NEW.updated_at := NOW();
  ELSE
    NEW.edited_at := OLD.edited_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_community_post_update ON public.community_posts;
CREATE TRIGGER trg_guard_community_post_update
  BEFORE UPDATE ON public.community_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_community_post_update();

CREATE OR REPLACE FUNCTION public.fn_guard_community_comment_update()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF current_setting('kkiri.internal_moderation', true) = 'on'
     OR auth.uid() IS NULL
     OR COALESCE(auth.role(), '') = 'service_role' THEN
    RETURN NEW;
  END IF;

  IF OLD.status <> 'active' THEN
    RAISE EXCEPTION 'Cannot edit hidden or removed comment';
  END IF;

  -- Lock protected / server-managed fields against client tampering
  NEW.post_id := OLD.post_id;
  NEW.user_id := OLD.user_id;
  NEW.listened_seconds := OLD.listened_seconds;
  NEW.is_helpful := OLD.is_helpful;
  NEW.status := OLD.status;
  NEW.created_at := OLD.created_at;

  -- Server-enforce edited_at whenever body changes
  IF NEW.body IS DISTINCT FROM OLD.body THEN
    NEW.edited_at := NOW();
    NEW.updated_at := NOW();
  ELSE
    NEW.edited_at := OLD.edited_at;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_community_comment_update ON public.community_comments;
CREATE TRIGGER trg_guard_community_comment_update
  BEFORE UPDATE ON public.community_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_guard_community_comment_update();

-- Extend 3-report auto-blind trigger to cover both posts and comments
CREATE OR REPLACE FUNCTION public.fn_auto_hide_reported_post()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cnt INTEGER;
BEGIN
  PERFORM set_config('kkiri.internal_moderation', 'on', true);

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
  ELSIF NEW.target_type = 'comment' THEN
    SELECT COUNT(DISTINCT reporter_id)
      INTO v_cnt
      FROM public.community_reports
     WHERE target_type = 'comment'
       AND target_id = NEW.target_id;

    UPDATE public.community_comments
       SET status = CASE WHEN v_cnt >= 3 AND status = 'active' THEN 'auto_hidden' ELSE status END,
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
