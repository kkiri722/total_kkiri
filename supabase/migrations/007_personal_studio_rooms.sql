-- =====================================================================
-- KKIRI Personal Studio Room (나만의 작업실) — Permanent Storage Schema
-- Note: Zero-Retention principle untouched! No audio files are stored here.
-- Only lightweight room layout, unlocked items, wall album metadata, and hearts
-- persist permanently (ON DELETE CASCADE strictly on account deletion).
-- =====================================================================

-- 1) Personal studio room layout & settings (permanent per user)
CREATE TABLE IF NOT EXISTS public.user_studio_rooms (
  user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL DEFAULT '아티스트',
  room_name TEXT NOT NULL DEFAULT 'MY STUDIO',
  room_theme TEXT NOT NULL DEFAULT 'room_neon',
  lighting_mood TEXT NOT NULL DEFAULT 'warm',
  kkiri_id TEXT NOT NULL DEFAULT 'kkiri_classic',
  kkiri_pos JSONB NOT NULL DEFAULT '{"x":0.52,"y":0.85,"scale":1,"flipX":false}'::jsonb,
  placed_items JSONB NOT NULL DEFAULT '[]'::jsonb,
  wall_frames JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_public BOOLEAN NOT NULL DEFAULT FALSE,
  heart_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_studio_rooms_public
  ON public.user_studio_rooms (is_public, heart_count DESC, updated_at DESC);

ALTER TABLE public.user_studio_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_studio_rooms_select" ON public.user_studio_rooms;
CREATE POLICY "user_studio_rooms_select"
  ON public.user_studio_rooms FOR SELECT
  USING (is_public = TRUE OR (SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_studio_rooms_insert_own" ON public.user_studio_rooms;
CREATE POLICY "user_studio_rooms_insert_own"
  ON public.user_studio_rooms FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "user_studio_rooms_update_own" ON public.user_studio_rooms;
CREATE POLICY "user_studio_rooms_update_own"
  ON public.user_studio_rooms FOR UPDATE
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

-- 2) Permanent owned studio inventory (starter, shell shop purchases, trophies)
CREATE TABLE IF NOT EXISTS public.user_studio_inventory (
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'shell_shop' CHECK (source IN ('starter', 'shell_shop', 'trophy')),
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, item_id)
);

ALTER TABLE public.user_studio_inventory ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "user_studio_inventory_select_own" ON public.user_studio_inventory;
CREATE POLICY "user_studio_inventory_select_own"
  ON public.user_studio_inventory FOR SELECT
  USING ((SELECT auth.uid()) = user_id);

-- 3) Public room visitor hearts (no chat, pure encouragement)
CREATE TABLE IF NOT EXISTS public.studio_room_hearts (
  room_owner_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  visitor_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_owner_id, visitor_id)
);

CREATE INDEX IF NOT EXISTS idx_studio_room_hearts_visitor
  ON public.studio_room_hearts (visitor_id);

ALTER TABLE public.studio_room_hearts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "studio_room_hearts_select_all" ON public.studio_room_hearts;
CREATE POLICY "studio_room_hearts_select_all"
  ON public.studio_room_hearts FOR SELECT
  USING (TRUE);

DROP POLICY IF EXISTS "studio_room_hearts_insert_own" ON public.studio_room_hearts;
CREATE POLICY "studio_room_hearts_insert_own"
  ON public.studio_room_hearts FOR INSERT
  WITH CHECK ((SELECT auth.uid()) = visitor_id AND room_owner_id <> (SELECT auth.uid()));

DROP POLICY IF EXISTS "studio_room_hearts_delete_own" ON public.studio_room_hearts;
CREATE POLICY "studio_room_hearts_delete_own"
  ON public.studio_room_hearts FOR DELETE
  USING ((SELECT auth.uid()) = visitor_id);
