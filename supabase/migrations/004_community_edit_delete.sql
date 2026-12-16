-- Community post & comment edit/delete support + edited_at tracking
-- Run this once in Supabase SQL Editor.

ALTER TABLE public.community_posts
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

ALTER TABLE public.community_comments
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;

DROP POLICY IF EXISTS "community_comments_update_own" ON public.community_comments;
CREATE POLICY "community_comments_update_own"
  ON public.community_comments FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "community_comments_delete_own" ON public.community_comments;
CREATE POLICY "community_comments_delete_own"
  ON public.community_comments FOR DELETE
  USING (auth.uid() = user_id);
