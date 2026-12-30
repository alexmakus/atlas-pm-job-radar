/** Minimal Supabase client for the crawler: RPCs only, over PostgREST (the role has no table grants). */
export interface Db {
  rpc<T>(fn: string, args: Record<string, unknown>): Promise<T>;
  startRun(): Promise<number>;
}

/**
 * Accepts the project URL as people paste it: with or without https://, a trailing
 * slash or /rest/v1, or just the project ref. Also recovers the project ref from
 * values that are easy to paste by mistake: the database host (db.<ref>.supabase.co,
 * which has no IPv4 address and so fails on GitHub runners), a dashboard link, or a
 * Postgres connection string. Never echoes the value (it may hold a password).
 */
export function projectUrl(raw: string): string {
  const s0 = raw.trim().replace(/^["']|["']$/g, '');
  const ref = projectRef(s0);
  if (ref) return `https://${ref}.supabase.co`;
  let s = s0;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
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

const REF = '[a-z0-9]{20}';

/** The 20-character project ref, when the value clearly names a Supabase project. */
function projectRef(s: string): string | undefined {
  const patterns = [
    new RegExp(`^(${REF})$`),
    // https://<ref>.supabase.co or db.<ref>.supabase.co, with or without a scheme or path
    new RegExp(`^(?:https?://)?(?:db\\.)?(${REF})\\.supabase\\.(?:co|in)(?:[:/].*)?$`, 'i'),
    // dashboard link: supabase.com/dashboard/project/<ref>/...
    new RegExp(`supabase\\.com/dashboard/project/(${REF})(?:[/?#].*)?$`, 'i'),
    // postgres connection strings: user postgres.<ref> (pooler) or host db.<ref>.supabase.co
    new RegExp(`^postgres(?:ql)?://postgres\\.(${REF})[:@]`, 'i'),
    new RegExp(`^postgres(?:ql)?://[^@]*@db\\.(${REF})\\.supabase\\.co\\b`, 'i'),
  ];
  for (const re of patterns) {
    const m = re.exec(s);
    if (m?.[1]) return m[1].toLowerCase();
  }
  return undefined;
}

/** A network error with its cause (e.g. ENOTFOUND), and a hint, without the URL. */
export function describeFetchError(err: unknown): string {
  const cause = (err as { cause?: { code?: string; message?: string } })?.cause;
  const code = cause?.code ?? '';
  const hints: Record<string, string> = {
    ENOTFOUND: 'host not found: check SUPABASE_URL is https://<project-ref>.supabase.co',
    EAI_AGAIN: 'DNS lookup failed (temporary); retried',
    ENETUNREACH:
      'network unreachable: the host may be IPv6-only (use https://<project-ref>.supabase.co, not db.<ref>.supabase.co)',
    EHOSTUNREACH:
      'host unreachable: the host may be IPv6-only (use https://<project-ref>.supabase.co, not db.<ref>.supabase.co)',
    ECONNREFUSED: 'connection refused: is the project paused? Restore it in the Supabase dashboard',
    ETIMEDOUT: 'connection timed out: is the project paused?',
    UND_ERR_CONNECT_TIMEOUT: 'connection timed out: is the project paused?',
  };
  const name = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
  if (!code)
    return cause?.message ? `${name} (${cause.message.replace(/https?:\/\/\S+/g, '<url>')})` : name;
  return `${name} (${code}${hints[code] ? `: ${hints[code]}` : ''})`;
}

export function createDb(url: string, key: string, fetchImpl: typeof fetch = fetch): Db {
  const headers: Record<string, string> = { apikey: key, 'content-type': 'application/json' };
  // New-style secret keys (sb_secret_...) aren't JWTs and go in `apikey` only.
  if (!key.startsWith('sb_')) headers.authorization = `Bearer ${key}`;
  const base = `${projectUrl(url)}/rest/v1`;

  /**
   * Retries on network errors, timeouts, 429 and 5xx. After a timeout or a dropped connection
   * the first attempt may already have been applied, so every call made here can reach the
   * database twice. The client cannot tell, and must not try to: the database functions own
   * idempotency. For `ingest_board` that means once per `(run_id, board_id)`: a repeat must
   * not add a second `board_runs` row or count a role as missing twice, or one night could
   * close a role (ADR-0006). The request is sent unchanged, so the database sees the same
   * `(run_id, board_id)` each time.
   */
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
        failure = describeFetchError(err);
      }
      if (!retry || attempt >= 3) throw new Error(`database call ${path} failed: ${failure}`);
      await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
    }
  }
  return {
    rpc: (fn, args) => post(`rpc/${fn}`, args),
    startRun: () => post<number>('rpc/start_run', {}),
  };
}
