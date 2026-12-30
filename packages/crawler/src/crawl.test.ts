import { describe, expect, it, vi } from 'vitest';
import { crawlAll, crawlBoard, interleave, type BoardResult } from './crawl.js';
import { createDb, describeFetchError, projectUrl } from './db.js';
import { normalizeJob } from './normalize.js';
import { board, fakeCtx } from './test-utils.js';
import type { RawJob } from './types.js';

const raw = (over: Partial<RawJob> = {}): RawJob => ({
  externalId: '1',
  title: 'Senior Product Manager',
  url: 'https://x.test/1',
  locations: ['Philadelphia, PA'],
  ...over,
});

describe('normalizeJob', () => {
  it('keeps PM roles in the US and Canada only', () => {
    expect(normalizeJob(raw())).toMatchObject({ level: 'senior', workplace_type: 'unknown' });
    expect(normalizeJob(raw({ title: 'Data Engineer' }))).toBeNull();
    expect(normalizeJob(raw({ locations: ['London, UK'] }))).toBeNull();
    expect(normalizeJob(raw({ locations: ['Remote'] }))?.remote_scope).toBeNull();
    expect(normalizeJob(raw({ locations: [] }))).not.toBeNull();
  });
  it('drops foreign places from a mixed list', () => {
    const r = normalizeJob(raw({ locations: ['London, UK', 'Remote - US', 'Toronto, ON'] }));
    expect(r?.locations.map((l) => l.raw)).toEqual(['Remote - US', 'Toronto, ON']);
    expect(r).toMatchObject({ workplace_type: 'remote', remote_scope: 'us_ca' });
  });
  it.each([
    ['The range is $180,000 - $220,000 per year', 180000, 220000, 'USD'],
    ['Base: $150K–$190K plus equity', 150000, 190000, 'USD'],
    ['CA$140,000 to CA$170,000', 140000, 170000, 'CAD'],
    ['Zone 1 $200,000-$240,000, Zone 2 $170,000-$210,000', 170000, 240000, 'USD'],
    ['We raised $50,000,000 and pay $45 - $60 an hour', null, null, null],
  ])('pay: %s', (text, pay_min, pay_max, pay_currency) => {
    expect(normalizeJob(raw({ descriptionHtml: `&lt;p&gt;${text}&lt;/p&gt;` }))).toMatchObject({
      pay_min,
      pay_max,
      pay_currency,
    });
  });
});

describe('crawlBoard', () => {
  const postings = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: String(i),
      text: 'Product Manager',
      hostedUrl: 'https://x',
      categories: { location: 'Austin, TX' },
    }));
  it('reports a complete read', async () => {
    const r = await crawlBoard(
      board('lever', 'a'),
      fakeCtx(() => ({ body: postings(3) })),
    );
    expect(r).toMatchObject({ outcome: 'success_complete', items: 3 });
    expect(r.roles).toHaveLength(3);
  });
  it('reports failure with no roles', async () => {
    const r = await crawlBoard(
      board('lever', 'a'),
      fakeCtx(() => undefined),
    );
    expect(r).toMatchObject({ outcome: 'failed', httpStatus: 404, roles: [] });
  });
  it('treats throttling as not reached', async () => {
    const r = await crawlBoard(
      board('lever', 'a'),
      fakeCtx(() => ({ status: 429 })),
    );
    expect(r).toMatchObject({ outcome: 'skipped', roles: [] });
  });
  it('is not complete when a vague location could not be resolved', async () => {
    const ctx = fakeCtx((u) =>
      u.pathname.endsWith('/jobs')
        ? {
            body: {
              total: 1,
              jobPostings: [
                {
                  title: 'Product Manager',
                  externalPath: '/job/a_1',
                  locationsText: '2 Locations',
                },
              ],
            },
          }
        : { status: 500 },
    );
    const r = await crawlBoard(board('workday', 'a|wd1|b'), ctx);
    expect(r.outcome).toBe('success_truncated');
  });
});

describe('suspicious drops (ADR-0006: an empty answer is not a closed board)', () => {
  const postings = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      id: String(i),
      text: 'Product Manager',
      hostedUrl: 'https://x',
      categories: { location: 'Austin, TX' },
    }));
  const read = (platform: 'lever' | 'rippling' | 'workday', body: unknown, openRoles?: number) =>
    crawlBoard(
      {
        ...board(platform, platform === 'workday' ? 'a|wd1|b' : 'a'),
        ...(openRoles && { openRoles }),
      },
      fakeCtx(() => ({ body })),
    );
  it.each([
    ['lever', []],
    ['rippling', []],
    ['workday', { total: 0, jobPostings: [] }],
  ] as const)('an empty %s board that had open roles closes nothing', async (platform, body) => {
    const r = await read(platform, body, 5);
    expect(r).toMatchObject({ outcome: 'success_truncated', suspiciousDrop: true, roles: [] });
  });
  it('fewer than half the known roles is a drop; half is not', async () => {
    expect(await read('lever', postings(2), 6)).toMatchObject({
      outcome: 'success_truncated',
      suspiciousDrop: true,
    });
    expect((await read('lever', postings(2), 6)).roles).toHaveLength(2);
    expect(await read('lever', postings(3), 6)).toMatchObject({
      outcome: 'success_complete',
      suspiciousDrop: false,
    });
  });
  it('counts in-scope roles, not rows', async () => {
    const others = postings(9).map((p) => ({ ...p, text: 'Data Engineer' }));
    expect(await read('lever', others, 4)).toMatchObject({
      outcome: 'success_truncated',
      suspiciousDrop: true,
      items: 9,
    });
  });
  it('leaves small boards alone', async () => {
    expect(await read('lever', [], 2)).toMatchObject({
      outcome: 'success_complete',
      suspiciousDrop: false,
    });
  });
  it('is off when the open-role count is not known', async () => {
    expect(await read('lever', [])).toMatchObject({
      outcome: 'success_complete',
      suspiciousDrop: false,
    });
  });
  it('never turns a failure or a truncated read into anything else', async () => {
    const failed = await crawlBoard(
      { ...board('lever', 'a'), openRoles: 5 },
      fakeCtx(() => ({ status: 500 })),
    );
    expect(failed).toMatchObject({ outcome: 'failed', suspiciousDrop: false });
    // Already truncated (fewer jobs than the reported total): not a drop on top of that.
    const cut = await read('workday', { total: 9, jobPostings: [] }, 5);
    expect(cut).toMatchObject({ outcome: 'success_truncated', suspiciousDrop: false });
  });
});

describe('a detail lookup that yields no locations', () => {
  const ctxFor = (externalPath: string, detail: { status?: number; body?: unknown }) =>
    fakeCtx((u) =>
      u.pathname.endsWith('/jobs')
        ? {
            body: {
              total: 1,
              jobPostings: [
                { title: 'Product Manager', externalPath, locationsText: '2 Locations' },
              ],
            },
          }
        : detail,
    );
  const elsewhere = '/job/United-Kingdom---Remote/PM_R1';
  it.each([
    ['is gone (404)', { status: 404 }],
    ['has no posting', { body: {} }],
    ['has no locations', { body: { jobPostingInfo: { title: 'Product Manager' } } }],
  ])('keeps the board from closing roles when the detail %s', async (_, detail) => {
    const r = await crawlBoard(board('workday', 'a|wd1|b'), ctxFor(elsewhere, detail));
    expect(r).toMatchObject({ outcome: 'success_truncated', roles: [] });
  });
  it('falls back to the main location, which keeps the role and the board complete', async () => {
    const r = await crawlBoard(
      board('workday', 'a|wd1|b'),
      ctxFor('/job/New-York-NY/PM_R1', { status: 404 }),
    );
    expect(r.outcome).toBe('success_complete');
    expect(r.roles[0]?.locations[0]).toMatchObject({ raw: 'New York, NY' });
  });
  it('still drops a role whose detail names places elsewhere', async () => {
    const r = await crawlBoard(
      board('workday', 'a|wd1|b'),
      ctxFor(elsewhere, { body: { jobPostingInfo: { location: 'London, UK' } } }),
    );
    expect(r).toMatchObject({ outcome: 'success_complete', roles: [] });
  });
});

describe('vague Workday locations', () => {
  const list = (paths: string[]) => (u: URL) =>
    u.pathname.endsWith('/jobs')
      ? {
          body: {
            total: paths.length,
            jobPostings: paths.map((externalPath) => ({
              title: 'Product Manager',
              externalPath,
              locationsText: '3 Locations',
            })),
          },
        }
      : { status: 500 };
  it('fall back to the main location, which keeps the board complete', async () => {
    const paths = Array.from({ length: 30 }, (_, i) => `/job/New-York-NY/PM_R${100 + i}`);
    const r = await crawlBoard(board('workday', 'a|wd1|b'), fakeCtx(list(paths)));
    expect(r.outcome).toBe('success_complete');
    expect(r.roles).toHaveLength(30);
    expect(r.roles[29]?.locations[0]).toMatchObject({ raw: 'New York, NY', region: 'NY' });
  });
  it('stay unread when the main location is elsewhere', async () => {
    const r = await crawlBoard(
      board('workday', 'a|wd1|b'),
      fakeCtx(list(['/job/United-Kingdom---Remote/PM_R1'])),
    );
    expect(r).toMatchObject({ outcome: 'success_truncated', roles: [] });
  });
});

it('skips boards after the deadline', async () => {
  const seen: BoardResult[] = [];
  await crawlAll(
    [board('lever', 'a')],
    fakeCtx(() => undefined),
    async (r) => void seen.push(r),
    {
      deadline: 0,
    },
  );
  expect(seen.map((r) => r.outcome)).toEqual(['skipped']);
});

describe('throttled boards', () => {
  const ok = {
    body: [{ id: '1', text: 'Product Manager', hostedUrl: 'https://x', categories: {} }],
  };
  const run = async (ctx: ReturnType<typeof fakeCtx>, deadline?: number) => {
    const seen: BoardResult[] = [];
    await crawlAll(
      ['a', 'b', 'c'].map((t) => board('lever', t)),
      ctx,
      async (r) => void seen.push(r),
      deadline === undefined ? {} : { deadline },
    );
    return seen.map((r) => `${r.board.token} ${r.outcome}`);
  };
  it('are tried again after the others and reported once', async () => {
    let waited = false;
    const ctx = fakeCtx((u) => (u.pathname.endsWith('/a') && !waited ? { status: 429 } : ok));
    ctx.waitForPauses = async () => void (waited = true);
    expect(await run(ctx)).toEqual([
      'b success_complete',
      'c success_complete',
      'a success_complete',
    ]);
  });
  it('stay skipped after a second refusal, with no third try', async () => {
    const ctx = fakeCtx((u) => (u.pathname.endsWith('/a') ? { status: 429 } : ok));
    let waits = 0;
    ctx.waitForPauses = async () => void waits++;
    expect(await run(ctx)).toEqual(['b success_complete', 'c success_complete', 'a skipped']);
    expect(waits).toBe(1);
    // Two passes of one request plus three retries.
    expect(ctx.calls.filter((u) => new URL(u).pathname.endsWith('/a'))).toHaveLength(8);
  });
  it('are not tried again once the time is used up', async () => {
    const ctx = fakeCtx(() => ({ status: 429 }));
    ctx.waitForPauses = async () => {
      vi.setSystemTime(Date.now() + 10_000);
    };
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      expect(await run(ctx, Date.now() + 5_000)).toEqual(['a skipped', 'b skipped', 'c skipped']);
    } finally {
      vi.useRealTimers();
    }
    expect(ctx.calls).toHaveLength(12);
  });
});

it('interleaves platforms', () => {
  const order = interleave([board('lever', 'a'), board('lever', 'b'), board('ashby', 'c')]);
  expect(order.map((b) => b.token)).toEqual(['a', 'c', 'b']);
});

describe('projectUrl', () => {
  const ref = 'abcdefghijklmnopqrst';
  it.each([
    `https://${ref}.supabase.co`,
    `${ref}.supabase.co`,
    ` "https://${ref}.supabase.co/" `.trim(),
    `https://${ref}.supabase.co/rest/v1/`,
    ref,
    `db.${ref}.supabase.co`,
    `https://db.${ref}.supabase.co:5432`,
    `https://supabase.com/dashboard/project/${ref}/settings/api`,
    `postgresql://postgres.${ref}:pw@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`,
  ])('%s', (raw) => expect(projectUrl(raw)).toBe(`https://${ref}.supabase.co`));
  it('rejects anything else without repeating it', () => {
    expect(() => projectUrl('postgresql://u:secret@db.test/x')).toThrow(/^SUPABASE_URL should/);
    expect(() => projectUrl('postgresql://u:secret@db.test/x')).not.toThrow(/secret/);
    expect(() => projectUrl('radar')).toThrow(/^SUPABASE_URL should/);
  });
});

describe('describeFetchError', () => {
  it('names the network cause with a hint and no URL', () => {
    const err = new TypeError('fetch failed', { cause: { code: 'ENOTFOUND' } });
    expect(describeFetchError(err)).toMatch(/ENOTFOUND: host not found/);
    const v6 = new TypeError('fetch failed', { cause: { code: 'ENETUNREACH' } });
    expect(describeFetchError(v6)).toMatch(/IPv6-only/);
    const other = new TypeError('fetch failed', {
      cause: { message: 'bad https://x.supabase.co/a' },
    });
    expect(describeFetchError(other)).not.toMatch(/supabase\.co/);
  });
});

describe('createDb', () => {
  const capture = (key: string) => {
    let headers = new Headers();
    const f = (async (_: string, init?: RequestInit) => {
      headers = new Headers(init?.headers);
      return new Response('7');
    }) as typeof fetch;
    return { db: createDb('https://p.test/', key, f), auth: () => headers.get('authorization') };
  };
  it('sends legacy JWT keys as a bearer token, new secret keys only as apikey', async () => {
    const old = capture('eyJ.x.y');
    expect(await old.db.startRun()).toBe(7);
    expect(old.auth()).toBe('Bearer eyJ.x.y');
    const fresh = capture('sb_secret_x');
    await fresh.db.startRun();
    expect(fresh.auth()).toBeNull();
  });
});

describe('database retries', () => {
  const args = { p_run_id: 7, p_board_id: 3, p_outcome: 'success_complete', p_jobs: [] };
  const dbWith = (answers: Array<() => Response>) => {
    const sent: Array<{ url: string; body: string }> = [];
    const f = (async (url: string, init?: RequestInit) => {
      sent.push({ url, body: String(init?.body) });
      const answer = answers[sent.length - 1];
      if (!answer) throw new Error('unexpected call');
      return answer();
    }) as typeof fetch;
    return { db: createDb('https://p.test/', 'sb_secret_x', f), sent };
  };
  const counts = () => new Response(JSON.stringify({ opened: 0, updated: 0, closed: 0 }));
  const dropped = () => {
    throw new TypeError('fetch failed', { cause: { code: 'ECONNRESET' } });
  };
  const withTimers = async <T>(run: () => Promise<T>): Promise<T> => {
    vi.useFakeTimers();
    try {
      const pending = run();
      pending.catch(() => {});
      await vi.runAllTimersAsync();
      return await pending;
    } finally {
      vi.useRealTimers();
    }
  };

  // The first attempt may have been applied before the connection dropped, so `ingest_board`
  // can run twice for one board. The client sends the same (run_id, board_id) again and
  // relies on the database to apply it once; it must not count a role as missing twice.
  it('sends ingest_board again, unchanged, after a dropped connection or a 5xx', async () => {
    const { db, sent } = dbWith([dropped, () => new Response('busy', { status: 503 }), counts]);
    expect(await withTimers(() => db.rpc('ingest_board', args))).toEqual({
      opened: 0,
      updated: 0,
      closed: 0,
    });
    expect(sent).toHaveLength(3);
    expect(new Set(sent.map((s) => s.url))).toEqual(
      new Set(['https://p.test/rest/v1/rpc/ingest_board']),
    );
    expect(new Set(sent.map((s) => s.body))).toEqual(new Set([JSON.stringify(args)]));
  });
  it('does not retry a request the database rejected', async () => {
    const { db, sent } = dbWith([() => new Response('bad', { status: 400 })]);
    await expect(db.rpc('ingest_board', args)).rejects.toThrow('ingest_board failed: 400');
    expect(sent).toHaveLength(1);
  });
  it('gives up after four attempts', async () => {
    const { db, sent } = dbWith([dropped, dropped, dropped, dropped]);
    await expect(withTimers(() => db.rpc('ingest_board', args))).rejects.toThrow('ECONNRESET');
    expect(sent).toHaveLength(4);
  });
});
