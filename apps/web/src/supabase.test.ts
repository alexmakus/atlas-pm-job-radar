import { afterEach, expect, it, vi } from 'vitest';
import { createSupabase } from './supabase.js';

afterEach(() => {
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

const answer = () =>
  vi.fn<typeof fetch>(
    async () => new Response('true', { headers: { 'content-type': 'application/json' } }),
  );

function connect() {
  const supabase = createSupabase('https://abc.supabase.co/', 'anon-key');
  if (!supabase) throw new Error('Expected a client');
  return supabase;
}

it('needs both settings', () => {
  expect(createSupabase(undefined, 'key')).toBeNull();
  expect(createSupabase('https://abc.supabase.co', undefined)).toBeNull();
});

it('asks the database as the member signed in earlier with supabase-js', async () => {
  const fetch = answer();
  vi.stubGlobal('fetch', fetch);
  window.localStorage.setItem(
    'sb-abc-auth-token',
    JSON.stringify({
      access_token: 'member-token',
      refresh_token: 'r',
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 'u' },
    }),
  );
  const supabase = connect();
  const { data } = await supabase.db.rpc('is_admin');
  expect(data).toBe(true);
  const [url, init] = fetch.mock.lastCall ?? [];
  expect(String(url)).toBe('https://abc.supabase.co/rest/v1/rpc/is_admin');
  const headers = new Headers(init?.headers);
  expect(headers.get('authorization')).toBe('Bearer member-token');
  expect(headers.get('apikey')).toBe('anon-key');
  await supabase.auth.stopAutoRefresh();
});

it('falls back to the public key when nobody is signed in', async () => {
  const fetch = answer();
  vi.stubGlobal('fetch', fetch);
  const supabase = connect();
  await supabase.db.rpc('is_admin');
  expect(new Headers(fetch.mock.lastCall?.[1]?.headers).get('authorization')).toBe(
    'Bearer anon-key',
  );
  await supabase.auth.stopAutoRefresh();
});
