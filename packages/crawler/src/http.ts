import type { FetchCtx, Logger } from './types.js';

export interface FetchCtxOptions {
  /** Contact URL for the User-Agent (SECURITY_PRIVACY §4). */
  contactUrl: string;
  /** Minimum gap between requests to the same host. */
  perHostIntervalMs?: number;
  /** Per-host overrides, e.g. Greenhouse 1 req/s. */
  hostIntervalMs?: Record<string, number>;
  maxRetries?: number;
  /** Wait for a paused host instead of answering 429 at once (unhurried scans). */
  waitOutPauses?: boolean;
  /** Per-host retry limits, keyed like `hostIntervalMs`. */
  hostMaxRetries?: Record<string, number>;
  timeoutMs?: number;
  /**
   * Don't follow a job site that sends us on to another address: its answer is refused with
   * an `HttpError`. For requests made while a member waits, where the address was built from
   * the reviewed registry and nothing else should be asked.
   */
  refuseRedirects?: boolean;
  /** Refuse an answer longer than this many bytes, by its header or while it is read. */
  maxBytes?: number;
  /** robots.txt rules that outlive this context, so they aren't asked for every time. */
  robotsCache?: RobotsCache;
  log?: Logger;
  /** Injected for tests. */
  fetchImpl?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

export const consoleLogger: Logger = {
  info: (msg, fields) => console.log(JSON.stringify({ level: 'info', msg, ...fields })),
  warn: (msg, fields) => console.warn(JSON.stringify({ level: 'warn', msg, ...fields })),
  error: (msg, fields) => console.error(JSON.stringify({ level: 'error', msg, ...fields })),
};

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    why?: string,
  ) {
    super(`HTTP ${status} for ${url}${why ? `: ${why}` : ''}`);
  }
}

/** An answer that is longer than `maxBytes`. */
export class TooLargeError extends Error {
  override name = 'TooLargeError';
  constructor(readonly url: string) {
    super(`The answer from ${url} is too long`);
  }
}

/** What a site's robots.txt disallows, by origin, and until when (ms) that is believed. */
export type RobotsCache = Map<string, { rules: string[]; until: number }>;
const ROBOTS_KEPT_MS = 60 * 60_000;

/** The same answer, whose body fails with `TooLargeError` once it is longer than `maxBytes`. */
function capped(res: Response, url: string, maxBytes: number): Response {
  if (Number(res.headers.get('content-length')) > maxBytes) {
    void res.body?.cancel().catch(() => undefined);
    throw new TooLargeError(url);
  }
  if (!res.body) return res;
  let read = 0;
  const body = res.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        read += chunk.byteLength;
        if (read > maxBytes) controller.error(new TooLargeError(url));
        else controller.enqueue(chunk);
      },
    }),
  );
  const { status, statusText, headers } = res;
  const limited = new Response(body, { status, statusText, headers });
  Object.defineProperty(limited, 'url', { value: res.url });
  return limited;
}

/** Requests in a row refused with 429 before a host is paused, and for how long. */
const MAX_STRIKES = 5;
const REST_MS = 5 * 60_000;

/** Hosts that share one rate limit are paced as one (every Workday tenant is one service). */
export function paceKey(host: string): string {
  return host.endsWith('.myworkdayjobs.com') ? 'myworkdayjobs.com' : host;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * A polite fetch: one request at a time per host with a minimum interval, a clear
 * User-Agent, a timeout, and exponential backoff on 429 / 5xx (honouring Retry-After).
 */
export function createFetchCtx(opts: FetchCtxOptions): FetchCtx {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const sleep = opts.sleep ?? defaultSleep;
  const now = opts.now ?? Date.now;
  const log = opts.log ?? consoleLogger;
  const defaultInterval = opts.perHostIntervalMs ?? 500;
  const maxRetries = opts.maxRetries ?? 3;
  const timeoutMs = opts.timeoutMs ?? 30_000;
  const userAgent = `AtlasPMJobRadar/1.0 (+${opts.contactUrl})`;

  // Per-host serialization: each host has a promise chain and a next-allowed time.
  const queues = new Map<string, Promise<unknown>>();
  const nextAt = new Map<string, number>();
  // A host that keeps answering 429 is left alone for a while instead of being asked again.
  const strikes = new Map<string, number>();
  const restUntil = new Map<string, number>();
  const robotsCache = new Map<string, Promise<string[]>>();

  function intervalFor(host: string): number {
    return opts.hostIntervalMs?.[host] ?? defaultInterval;
  }

  async function oneRequest(url: string, init: RequestInit | undefined): Promise<Response> {
    const host = paceKey(new URL(url).host);
    const wait = (nextAt.get(host) ?? 0) - now();
    if (wait > 0) await sleep(wait);
    nextAt.set(host, now() + intervalFor(host));
    const headers = new Headers(init?.headers);
    headers.set('user-agent', userAgent);
    if (!headers.has('accept')) headers.set('accept', 'application/json, text/html;q=0.8');
    return fetchImpl(url, {
      ...init,
      ...(opts.refuseRedirects && { redirect: 'manual' as const }),
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
  }

  async function withRetries(url: string, init: RequestInit | undefined): Promise<Response> {
    const key = paceKey(new URL(url).host);
    const retries = opts.hostMaxRetries?.[key] ?? maxRetries;
    const rest = (restUntil.get(key) ?? 0) - now();
    if (rest > 0) {
      if (!opts.waitOutPauses) return new Response(null, { status: 429 });
      await sleep(rest);
    }
    for (let attempt = 0; ; attempt++) {
      let res: Response | undefined;
      try {
        res = await oneRequest(url, init);
      } catch (err) {
        if (attempt >= retries) throw err;
        log.warn('fetch error, retrying', { url, attempt, error: String(err) });
        await sleep(1000 * 2 ** attempt);
        continue;
      }
      if (res.status !== 429) strikes.delete(key);
      if (res.status !== 429 && res.status < 500) return res;
      if (attempt >= retries) {
        if (res.status === 429) {
          const n = (strikes.get(key) ?? 0) + 1;
          strikes.set(key, n);
          if (n >= MAX_STRIKES) {
            strikes.delete(key);
            restUntil.set(key, now() + REST_MS);
            log.warn('host keeps throttling, pausing it', { host: key, minutes: REST_MS / 60_000 });
          }
        }
        return res;
      }
      const retryAfter = Number(res.headers.get('retry-after'));
      const backoff =
        Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1000 * 2 ** attempt;
      log.warn('throttled or server error, backing off', {
        url,
        status: res.status,
        attempt,
        backoff,
      });
      await sleep(Math.min(backoff, 60_000));
    }
  }

  function politeFetch(url: string, init?: RequestInit): Promise<Response> {
    const host = paceKey(new URL(url).host);
    const prev = queues.get(host) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(() => withRetries(url, init));
    queues.set(host, next);
    return next.then((res) => {
      const sentOn = res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400);
      if (opts.refuseRedirects && sentOn) {
        void res.body?.cancel().catch(() => undefined);
        throw new HttpError(res.status, url, 'sent on to another address, which is not followed');
      }
      return opts.maxBytes === undefined ? res : capped(res, url, opts.maxBytes);
    });
  }

  async function disallowedPaths(origin: string): Promise<string[]> {
    const kept = opts.robotsCache?.get(origin);
    if (kept && kept.until > now()) return kept.rules;
    let cached = robotsCache.get(origin);
    if (!cached) {
      cached = (async () => {
        try {
          const res = await politeFetch(`${origin}/robots.txt`);
          if (!res.ok) return [];
          const rules = parseRobots(await res.text());
          // Only rules that were read: a failure is asked about again next time.
          opts.robotsCache?.set(origin, { rules, until: now() + ROBOTS_KEPT_MS });
          return rules;
        } catch {
          return [];
        }
      })();
      robotsCache.set(origin, cached);
    }
    return cached;
  }

  return {
    fetch: politeFetch,
    cacheBust(url: string): string {
      const u = new URL(url);
      u.searchParams.set('nc', Math.floor(now() / 60_000).toString(36));
      return u.toString();
    },
    async robotsAllowed(url: string): Promise<boolean> {
      const u = new URL(url);
      const rules = await disallowedPaths(u.origin);
      return !rules.some((p) => p !== '' && u.pathname.startsWith(p));
    },
    async waitForPauses(): Promise<void> {
      const rest = Math.max(0, ...restUntil.values()) - now();
      if (rest > 0) await sleep(rest);
    },
    log,
  };
}

/** Disallow rules that apply to `User-agent: *` (simple prefix semantics). */
export function parseRobots(text: string): string[] {
  const rules: string[] = [];
  let applies = false;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();
    if (key === 'user-agent') {
      const matches = value === '*' || value.toLowerCase().startsWith('atlaspmjobradar');
      applies = lastWasAgent ? applies || matches : matches;
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (applies && key === 'disallow') rules.push(value);
  }
  return rules;
}

/** GET the JSON of one posting: null when it is gone. */
export async function getJsonIfFound<T>(ctx: FetchCtx, url: string): Promise<T | null> {
  try {
    return await getJson<T>(ctx, url);
  } catch (error) {
    if (error instanceof HttpError && (error.status === 404 || error.status === 410)) return null;
    throw error;
  }
}

/** GET JSON, throwing HttpError on a non-2xx status. */
export async function getJson<T>(ctx: FetchCtx, url: string): Promise<T> {
  const res = await ctx.fetch(url);
  if (!res.ok) throw new HttpError(res.status, url);
  return (await res.json()) as T;
}
