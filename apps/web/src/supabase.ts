import { AuthClient } from '@supabase/auth-js';
import { PostgrestClient } from '@supabase/postgrest-js';

export interface Supabase {
  auth: InstanceType<typeof AuthClient>;
  /** The database, asked as whoever is signed in. */
  db: PostgrestClient;
}

/**
 * The two parts of Supabase the site uses, put together as `createClient` in supabase-js does.
 * That one also brings live updates, file storage and functions, which every visitor would
 * download for nothing. Returns null when the site was built without its Supabase settings.
 */
export function createSupabase(
  url: string | undefined,
  anonKey: string | undefined,
): Supabase | null {
  if (!url || !anonKey) return null;
  const { origin, hostname } = new URL(url);
  const auth = new AuthClient({
    url: `${origin}/auth/v1`,
    headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}` },
    // The name supabase-js uses. With another one, everyone would have to sign in again.
    storageKey: `sb-${hostname.split('.')[0]}-auth-token`,
    // Invites sent from the Supabase dashboard can't use PKCE, and a PKCE link only
    // works in the browser that asked for it. Members often open email elsewhere.
    flowType: 'implicit',
    detectSessionInUrl: true,
    persistSession: true,
    autoRefreshToken: true,
  });
  const db = new PostgrestClient(`${origin}/rest/v1`, {
    schema: 'public',
    wrapFetch: (send) => async (input, init) => {
      // Also renews a session that has run out.
      const { data } = await auth.getSession();
      const headers = new Headers(init?.headers);
      headers.set('apikey', anonKey);
      headers.set('Authorization', `Bearer ${data.session?.access_token ?? anonKey}`);
      return send(input, { ...init, headers });
    },
  });
  return { auth, db };
}
