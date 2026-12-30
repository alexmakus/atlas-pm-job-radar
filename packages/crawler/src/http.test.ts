import { describe, expect, it } from 'vitest';
import { createFetchCtx, parseRobots } from './http.js';
import { silentLog } from './test-utils.js';

describe('createFetchCtx', () => {
  it('sends the crawler User-Agent, spaces requests per host, and retries 429 with Retry-After', async () => {
    const sleeps: number[] = [];
    let clock = 0;
    const seen: Array<{ url: string; ua: string | null }> = [];
    let n = 0;
    const fetchImpl = (async (url: string, init?: RequestInit) => {
      seen.push({ url, ua: new Headers(init?.headers).get('user-agent') });
      n++;
      if (n === 1) return new Response('', { status: 429, headers: { 'retry-after': '2' } });
      return new Response('{}', { status: 200 });
    }) as typeof fetch;
    const ctx = createFetchCtx({
      contactUrl: 'https://example.test/radar',
      perHostIntervalMs: 1000,
      fetchImpl,
      log: silentLog,
      now: () => clock,
      sleep: async (ms) => {
        sleeps.push(ms);
        clock += ms;
      },
    });
    const a = await ctx.fetch('https://api.example.test/a');
    const b = await ctx.fetch('https://api.example.test/b');
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(seen[0]?.ua).toBe('AtlasPMJobRadar/1.0 (+https://example.test/radar)');
    expect(sleeps).toContain(2000); // Retry-After honoured
    expect(seen).toHaveLength(3);
  });

  it('leaves a host alone after repeated 429s, then tries again', async () => {
    let clock = 0;
    let calls = 0;
    const ctx = createFetchCtx({
      contactUrl: 'https://example.test',
      fetchImpl: (async () => {
        calls++;
        return new Response('', { status: 429 });
      }) as typeof fetch,
      hostMaxRetries: { 'myworkdayjobs.com': 0 },
      log: silentLog,
      now: () => clock,
      sleep: async (ms) => void (clock += ms),
    });
    for (let i = 0; i < 20; i++) await ctx.fetch(`https://t${i}.wd1.myworkdayjobs.com/`);
    expect(calls).toBe(5);
    clock += 5 * 60_000;
    await ctx.fetch('https://z.wd1.myworkdayjobs.com/');
    expect(calls).toBe(6);
  });

  it('can wait out a pause so every request is still made', async () => {
    let clock = 0;
    let calls = 0;
    const ctx = createFetchCtx({
      contactUrl: 'https://example.test',
      fetchImpl: (async () => {
        calls++;
        return new Response('', { status: calls <= 5 ? 429 : 200 });
      }) as typeof fetch,
      maxRetries: 0,
      waitOutPauses: true,
      log: silentLog,
      now: () => clock,
      sleep: async (ms) => void (clock += ms),
    });
    for (let i = 0; i < 6; i++) await ctx.fetch('https://t.test/');
    expect(calls).toBe(6);
    expect(clock).toBeGreaterThanOrEqual(5 * 60_000);
  });

  it('waits for a pause to end, and not at all without one', async () => {
    let clock = 0;
    let calls = 0;
    const ctx = createFetchCtx({
      contactUrl: 'https://example.test',
      fetchImpl: (async () => {
        calls++;
        return new Response('', { status: calls <= 5 ? 429 : 200 });
      }) as typeof fetch,
      maxRetries: 0,
      log: silentLog,
      now: () => clock,
      sleep: async (ms) => void (clock += ms),
    });
    await ctx.waitForPauses();
    expect(clock).toBe(0);
    for (let i = 0; i < 5; i++) await ctx.fetch('https://t.test/');
    const pausedAt = clock;
    expect((await ctx.fetch('https://t.test/')).status).toBe(429);
    await ctx.waitForPauses();
    expect(clock - pausedAt).toBe(5 * 60_000);
    expect((await ctx.fetch('https://t.test/')).status).toBe(200);
    expect(calls).toBe(6);
  });

  it('gives up after maxRetries and returns the last response', async () => {
    const fetchImpl = (async () => new Response('', { status: 503 })) as typeof fetch;
    const ctx = createFetchCtx({
      contactUrl: 'https://example.test',
      fetchImpl,
      maxRetries: 2,
      log: silentLog,
      sleep: async () => {},
    });
    expect((await ctx.fetch('https://x.test/')).status).toBe(503);
  });
});

describe('parseRobots', () => {
  it('collects Disallow rules for * and our agent only', () => {
    const rules = parseRobots(
      [
        'User-agent: Googlebot',
        'Disallow: /private',
        '',
        'User-agent: *',
        'Disallow: /search',
        'Disallow:',
      ].join('\n'),
    );
    expect(rules).toEqual(['/search', '']);
  });
});
