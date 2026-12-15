import { createFetchCtx } from './http.js';
import type { Board, FetchCtx, Logger } from './types.js';

export const silentLog: Logger = { info: () => {}, warn: () => {}, error: () => {} };

type Route = (
  url: URL,
) => { status?: number; body?: unknown; headers?: Record<string, string> } | undefined;

/** A FetchCtx backed by an in-memory router; no network, no real sleeping. */
export function fakeCtx(route: Route): FetchCtx & { calls: string[] } {
  const calls: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input : input.url,
    );
    calls.push(url.toString());
    const r = route(url) ?? { status: 404, body: { error: 'not found' } };
    const body = typeof r.body === 'string' ? r.body : JSON.stringify(r.body ?? null);
    return new Response(body, { status: r.status ?? 200, headers: r.headers ?? {} });
  }) as typeof fetch;
  const ctx = createFetchCtx({
    contactUrl: 'https://example.test/radar',
    fetchImpl,
    sleep: async () => {},
    log: silentLog,
  });
  return Object.assign(ctx, { calls });
}

export const board = (platform: Board['platform'], token: string): Board => ({
  id: 1,
  companyId: 1,
  platform,
  token,
});
