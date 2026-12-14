-- Additive-only migration: daily 1-track AI mix/polish counter on hub_daily_passes
ALTER TABLE public.hub_daily_passes
  ADD COLUMN IF NOT EXISTS mix_used INTEGER NOT NULL DEFAULT 0;
