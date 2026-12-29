import { createClient, type SupabaseClient } from '@supabase/supabase-js';

/** Returns null when the site was built without its Supabase settings. */
export function createSupabase(
  url: string | undefined,
  anonKey: string | undefined,
): SupabaseClient | null {
  if (!url || !anonKey) return null;
  return createClient(url, anonKey, {
    auth: {
      // Invites sent from the Supabase dashboard can't use PKCE, and a PKCE link only
      // works in the browser that asked for it. Members often open email elsewhere.
      flowType: 'implicit',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
    },
  });
}
