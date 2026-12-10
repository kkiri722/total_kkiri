import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getFreshAccessToken as _getFreshAccessToken,
  supabase as _supabase,
} from '../../features/studio/supabaseClient.js';

export const supabase = _supabase as SupabaseClient | null;

export const getFreshAccessToken = _getFreshAccessToken as (
  forceRefresh?: boolean,
) => Promise<string>;
