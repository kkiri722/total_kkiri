-- Community admin author badge ([관리자]) + report/block immunity
-- Run this once in Supabase SQL Editor.

ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS is_admin_author BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE public.community_comments
  ADD COLUMN IF NOT EXISTS is_admin_author BOOLEAN NOT NULL DEFAULT FALSE;

CREATE OR REPLACE FUNCTION public.fn_is_community_admin(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, auth
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM auth.users
     WHERE id = p_user_id
       AND LOWER(email) = '436dus@gmail.com'
  );
$$;

CREATE OR REPLACE FUNCTION public.fn_stamp_community_admin_author()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  NEW.is_admin_author := public.fn_is_community_admin(NEW.user_id);
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_community_post_admin ON public.community_posts;
CREATE TRIGGER trg_stamp_community_post_admin
  BEFORE INSERT ON public.community_posts
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_stamp_community_admin_author();

DROP TRIGGER IF EXISTS trg_stamp_community_comment_admin ON public.community_comments;
CREATE TRIGGER trg_stamp_community_comment_admin
  BEFORE INSERT ON public.community_comments
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_stamp_community_admin_author();

-- Keep is_admin_author immutable on client updates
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

  NEW.user_id := OLD.user_id;
  NEW.is_admin_author := OLD.is_admin_author;
  NEW.status := OLD.status;
  NEW.report_count := OLD.report_count;
  NEW.studio_score := OLD.studio_score;
  NEW.lufs_value := OLD.lufs_value;
  NEW.r2_preview_key := OLD.r2_preview_key;
  NEW.created_at := OLD.created_at;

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

  NEW.post_id := OLD.post_id;
  NEW.user_id := OLD.user_id;
  NEW.is_admin_author := OLD.is_admin_author;
  NEW.listened_seconds := OLD.listened_seconds;
  NEW.is_helpful := OLD.is_helpful;
  NEW.status := OLD.status;
  NEW.created_at := OLD.created_at;

  IF NEW.body IS DISTINCT FROM OLD.body THEN
    NEW.edited_at := NOW();
    NEW.updated_at := NOW();
  ELSE
    NEW.edited_at := OLD.edited_at;
  END IF;

  RETURN NEW;
END;
$$;

-- Block reporting admin posts, admin comments, or admin user IDs
CREATE OR REPLACE FUNCTION public.fn_prevent_admin_report()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID;
BEGIN
  IF NEW.target_type = 'post' THEN
    IF EXISTS (
      SELECT 1
        FROM public.community_posts p
       WHERE p.id::text = NEW.target_id
         AND (p.is_admin_author = TRUE OR public.fn_is_community_admin(p.user_id))
    ) THEN
      RAISE EXCEPTION '관리자 게시물은 신고할 수 없습니다.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.target_type = 'comment' THEN
    IF EXISTS (
      SELECT 1
        FROM public.community_comments c
       WHERE c.id::text = NEW.target_id
         AND (c.is_admin_author = TRUE OR public.fn_is_community_admin(c.user_id))
    ) THEN
      RAISE EXCEPTION '관리자 댓글은 신고할 수 없습니다.' USING ERRCODE = 'P0001';
    END IF;
  ELSIF NEW.target_type = 'user' THEN
    IF NEW.target_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_uid := NEW.target_id::uuid;
      IF public.fn_is_community_admin(v_uid) THEN
        RAISE EXCEPTION '관리자 계정은 신고할 수 없습니다.' USING ERRCODE = 'P0001';
      END IF;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_report ON public.community_reports;
CREATE TRIGGER trg_prevent_admin_report
  BEFORE INSERT ON public.community_reports
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_admin_report();

-- Block blocking the admin account
CREATE OR REPLACE FUNCTION public.fn_prevent_admin_block()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
BEGIN
  IF public.fn_is_community_admin(NEW.blocked_id) THEN
    RAISE EXCEPTION '관리자 계정은 차단할 수 없습니다.' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_admin_block ON public.community_user_blocks;
CREATE TRIGGER trg_prevent_admin_block
  BEFORE INSERT OR UPDATE ON public.community_user_blocks
  FOR EACH ROW
  EXECUTE FUNCTION public.fn_prevent_admin_block();

-- Backfill existing admin posts/comments without touching edited_at, and clear any blocks against admin
DO $$
BEGIN
  PERFORM set_config('kkiri.internal_moderation', 'on', true);

  UPDATE public.community_posts
     SET is_admin_author = TRUE
   WHERE is_admin_author = FALSE
     AND public.fn_is_community_admin(user_id);

  UPDATE public.community_comments
     SET is_admin_author = TRUE
   WHERE is_admin_author = FALSE
     AND public.fn_is_community_admin(user_id);

  DELETE FROM public.community_user_blocks
   WHERE public.fn_is_community_admin(blocked_id);
END $$;
