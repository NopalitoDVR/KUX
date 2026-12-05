import { createClient, SupabaseClient } from '@supabase/supabase-js';

const rawUrl = (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() ?? '';
const rawAnonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() ?? '';

function normalizeSupabaseUrl(value: string): string | null {
  const cleaned = value.replace(/^['"]|['"]$/g, '').trim();
  if (!cleaned) return null;
  try {
    const parsed = new URL(cleaned);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

const normalizedSupabaseUrl = normalizeSupabaseUrl(rawUrl);

export const isSupabaseConfigured: boolean = Boolean(
  normalizedSupabaseUrl && rawAnonKey.length > 0
);

export const supabase: SupabaseClient | null =
  isSupabaseConfigured && normalizedSupabaseUrl
    ? createClient(normalizedSupabaseUrl, rawAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
      })
    : null;
