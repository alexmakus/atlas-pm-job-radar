/** Minimal Supabase client for the crawler: RPCs and one insert, over PostgREST. */
export interface Db {
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>;
  startRun(): Promise<number>;
}

/**
 * Accepts the project URL as people paste it: with or without https://, a trailing
 * slash or /rest/v1, or just the project ref. Never echoes the value in the error.
 */
export function projectUrl(raw: string): string {
  let s = raw.trim().replace(/^["']|["']$/g, '');
  if (/^[a-z]{20}$/.test(s)) s = `${s}.supabase.co`;
  if (!/^[a-z]+:\/\//i.test(s)) s = `https://${s}`;
  let url: URL | undefined;
  try {
    url = new URL(s);
  } catch {
    // Reported below without the value.
  }
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) {
    throw new Error('SUPABASE_URL should look like https://<project-ref>.supabase.co');
  }
  return url.origin;
}

export function createDb(url: string, key: string, fetchImpl: typeof fetch = fetch): Db {
  const headers: Record<string, string> = { apikey: key, 'content-type': 'application/json' };
  // New-style secret keys (sb_secret_...) aren't JWTs and go in `apikey` only.
  if (!key.startsWith('sb_')) headers.authorization = `Bearer ${key}`;
  const base = `${projectUrl(url)}/rest/v1`;

  async function post<T>(
    path: string,
    body: unknown,
    extra: Record<string, string> = {},
  ): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      let failure: string;
      let retry = true;
      try {
        const res = await fetchImpl(`${base}/${path}`, {
          method: 'POST',
          headers: { ...headers, ...extra },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(60_000),
        });
        if (res.ok) return (await res.json()) as T;
        failure = `${res.status} ${(await res.text()).slice(0, 300)}`;
        retry = res.status >= 500 || res.status === 429;
      } catch (err) {
        failure = String(err);
      }
      if (!retry || attempt >= 3) throw new Error(`database call ${path} failed: ${failure}`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  return {
    rpc: (fn, args) => post(`rpc/${fn}`, args),
    async startRun() {
      const rows = await post<Array<{ id: number }>>(
        'crawl_runs?select=id',
        {},
        {
          prefer: 'return=representation',
        },
      );
      const id = rows[0]?.id;
      if (id === undefined) throw new Error('could not create a crawl run');
      return id;
    },
  };
}
