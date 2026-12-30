import { describe, expect, it } from 'vitest';
import { createFetchCtx, HttpError, parseRobots, TooLargeError, type RobotsCache } from './http.js';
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

  it('follows a job site to another address unless told not to', async () => {
    const asked: Array<RequestInit['redirect']> = [];
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      asked.push(init?.redirect);
      return new Response(null, { status: 302, headers: { location: 'https://other.test/' } });
    }) as typeof fetch;
    const options = { contactUrl: 'https://example.test', fetchImpl, log: silentLog };

    // The real fetch follows by itself; nothing here stands in its way.
    await createFetchCtx(options).fetch('https://x.test/a');
    expect(asked).toEqual([undefined]);

    const strict = createFetchCtx({ ...options, refuseRedirects: true });
    const refused = await strict.fetch('https://x.test/a').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(HttpError);
    expect(refused).toMatchObject({ status: 302 });
    expect(String(refused)).toContain('not followed');
    expect(asked).toEqual([undefined, 'manual']);
    // robots.txt that sends us elsewhere isn't followed either.
    expect(await strict.robotsAllowed('https://x.test/a')).toBe(true);
  });

  describe('with a longest answer', () => {
    const answering = (answer: () => Response) =>
      createFetchCtx({
        contactUrl: 'https://example.test',
        fetchImpl: (async () => answer()) as typeof fetch,
        maxBytes: 1000,
        log: silentLog,
      });

    it('passes on an answer that fits', async () => {
      const ctx = answering(() => Response.json({ text: 'a'.repeat(900) }, { status: 201 }));
      const res = await ctx.fetch('https://x.test/');
      expect(res.status).toBe(201);
      expect(res.headers.get('content-type')).toContain('json');
      expect(await res.json()).toEqual({ text: 'a'.repeat(900) });
      const empty = await answering(() => new Response(null, { status: 204 })).fetch(
        'https://x.test/',
      );
      expect(empty.status).toBe(204);
    });

    it('refuses one that says it is longer, without reading it', async () => {
      let cancelled = false;
      const body = new ReadableStream({ cancel: () => void (cancelled = true) });
      const ctx = answering(() => new Response(body, { headers: { 'content-length': '1001' } }));
      await expect(ctx.fetch('https://x.test/')).rejects.toBeInstanceOf(TooLargeError);
      expect(cancelled).toBe(true);
    });

    it('stops reading one that turns out longer', async () => {
      let sent = 0;
      const endless = () =>
        new ReadableStream<Uint8Array>({
          pull(controller) {
            sent++;
            controller.enqueue(new Uint8Array(400));
          },
        });
      const res = await answering(() => new Response(endless())).fetch('https://x.test/');
      await expect(res.text()).rejects.toBeInstanceOf(TooLargeError);
      expect(sent).toBeLessThan(10);
    });
  });

  it('keeps robots.txt rules for an hour when given somewhere to keep them', async () => {
    let clock = 0;
    let robots = 0;
    let answer = () => new Response('User-agent: *\nDisallow: /private');
    const robotsCache: RobotsCache = new Map();
    // A new context each time, as the MCP server makes one for each request.
    const allowed = (path: string) =>
      createFetchCtx({
        contactUrl: 'https://example.test',
        fetchImpl: (async () => {
          robots++;
          return answer();
        }) as typeof fetch,
        robotsCache,
        maxRetries: 0,
        log: silentLog,
        now: () => clock,
        sleep: async () => {},
      }).robotsAllowed(`https://x.test${path}`);

    expect(await allowed('/private/1')).toBe(false);
    expect(await allowed('/jobs/1')).toBe(true);
    expect(robots).toBe(1);

    clock += 60 * 60_000;
    expect(await allowed('/private/1')).toBe(false);
    expect(robots).toBe(2);

    // A failure isn't kept: the next request asks again.
    clock += 60 * 60_000;
    answer = () => new Response('', { status: 503 });
    expect(await allowed('/private/1')).toBe(true);
    expect(await allowed('/private/1')).toBe(true);
    expect(robots).toBe(4);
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
