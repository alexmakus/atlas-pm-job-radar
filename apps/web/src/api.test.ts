import { describe, expect, it, vi } from 'vitest';
import { createApi, parseRoleDetail, parseRolePage, webLink } from './api.js';

const ROW = {
  id: 1,
  title: 'Product Manager',
  company: { slug: 'x', name: 'X', industry: null },
  workplace_type: 'unknown',
  pay_min: null,
  pay_max: null,
  pay_currency: null,
  listed_at: '2026-12-29T00:00:00+00:00',
  first_seen_at: '2026-12-29T00:00:00+00:00',
  employer_posted_at: null,
  posted_at_precision: 'none',
  days_open: 0,
  is_repost: false,
  is_ghost_suspect: false,
  url: 'https://jobs.example/1',
  locations: [{ raw: 'Remote', is_remote: true }],
};

type Client = Parameters<typeof createApi>[0];

describe('searchRoles', () => {
  it('sends the filters and cursor and reads the answer', async () => {
    const data = { roles: [ROW], total: 1, next_cursor: null };
    const rpc = vi.fn().mockResolvedValue({ data, error: null });
    const page = await createApi({ rpc } as unknown as Client).searchRoles({ q: 'ai' }, 'abc');
    expect(rpc).toHaveBeenCalledWith('search_roles', {
      filters: { q: 'ai' },
      after_cursor: 'abc',
      page_size: 50,
    });
    expect(page.roles[0]?.company).toBe('X');
  });

  it('fails when the database refuses', async () => {
    const rpc = vi.fn().mockResolvedValue({ data: null, error: { message: 'no' } });
    await expect(createApi({ rpc } as unknown as Client).searchRoles({}, null)).rejects.toThrow(
      'search_roles failed',
    );
  });
});

describe('countOptions', () => {
  const count = (data: unknown, error: unknown = null) => {
    const rpc = vi.fn().mockResolvedValue({ data, error });
    return { rpc, counts: createApi({ rpc } as unknown as Client).countOptions({ q: 'ai' }) };
  };
  const COUNTS = { level: { pm: 2 }, family: { po: 1 }, workplace: {}, region: { PA: 3 } };

  it('reads the number for each option', async () => {
    const { rpc, counts } = count(COUNTS);
    expect(await counts).toEqual(COUNTS);
    expect(rpc).toHaveBeenCalledWith('search_facets', { filters: { q: 'ai' } });
  });

  it('fails when refused or when a number makes no sense', async () => {
    await expect(count(null, { message: 'no' }).counts).rejects.toThrow('search_facets failed');
    await expect(count({ ...COUNTS, level: { pm: 'two' } }).counts).rejects.toThrow('pm');
    await expect(count({ level: {} }).counts).rejects.toThrow();
  });
});

it('reads all companies, past the limit for one request', async () => {
  const all = Array.from({ length: 1001 }, (_, i) => ({ slug: `c-${i}`, name: `C ${i}` }));
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    range: async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }),
  };
  const from = vi.fn(() => query);
  const companies = await createApi({ from } as unknown as Client).listCompanies();
  expect(companies).toHaveLength(1001);
  expect(from).toHaveBeenCalledTimes(2);
});

describe('lastCrawl', () => {
  const answer = (data: unknown, error: unknown = null) =>
    createApi({ rpc: vi.fn().mockResolvedValue({ data, error }) } as unknown as Client).lastCrawl();

  it('reads the time, or null before the first crawl', async () => {
    const at = '2026-12-29T15:34:00+00:00';
    expect(await answer({ last_crawl_at: at })).toBe(Date.parse(at));
    expect(await answer({ last_crawl_at: null })).toBeNull();
  });

  it('fails when refused or when the time makes no sense', async () => {
    await expect(answer(null, { message: 'no' })).rejects.toThrow('catalog_status failed');
    await expect(answer({ last_crawl_at: 'soon' })).rejects.toThrow('last_crawl_at');
  });
});

it('refuses an answer with a missing or wrong field', () => {
  expect(() => parseRolePage(null)).toThrow();
  expect(() => parseRolePage({ roles: [{ ...ROW, title: null }] })).toThrow('title');
});

describe('getRole', () => {
  const CLOSED = {
    status: 'closed',
    id: 1,
    title: 'PM',
    company: { slug: 'x', name: 'X' },
    listed_at: '2026-12-01T00:00:00+00:00',
    closed_at: '2026-12-20T00:00:00+00:00',
  };
  const OPEN = {
    ...ROW,
    status: 'open',
    family: 'pm',
    level: 'senior',
    remote_scope: null,
    employment_type: null,
    pay_source: null,
    pay_comparison: { others: 41, median: 182000 },
    last_seen_at: '2026-12-29T00:00:00+00:00',
    original_first_seen_at: '2026-12-01T00:00:00+00:00',
    description_excerpt: '<b>Own</b> it.',
    locations: [{ raw: 'Wilmington, DE', is_remote: false, county_fips: '10003' }],
  };
  const get = (data: unknown, error: unknown = null) => {
    const rpc = vi.fn().mockResolvedValue({ data, error });
    return { rpc, role: createApi({ rpc } as unknown as Client).getRole(1) };
  };

  it('reads open, closed and unknown roles', async () => {
    const { rpc, role } = get(OPEN);
    expect(await role).toMatchObject({
      status: 'open',
      company_slug: 'x',
      locations: [{ county_fips: '10003' }],
      pay_comparison: { others: 41, median: 182000 },
      description_excerpt: '<b>Own</b> it.',
    });
    expect(rpc).toHaveBeenCalledWith('role_detail', { role_id: 1 });
    expect(await get(CLOSED).role).toEqual({ ...CLOSED, company: 'X', company_slug: 'x' });
    expect(await get(null).role).toBeNull();
    // The page can be newer than the database for a minute after a release.
    expect(await get({ ...OPEN, pay_comparison: undefined }).role).toMatchObject({
      pay_comparison: null,
    });
  });

  it('fails when refused or when the answer makes no sense', async () => {
    await expect(get(null, { message: 'no' }).role).rejects.toThrow('role_detail failed');
    expect(() => parseRoleDetail({ ...OPEN, status: 'paused' })).toThrow();
    expect(() => parseRoleDetail({ ...CLOSED, closed_at: null })).toThrow('closed_at');
  });
});

it('only links to web addresses', () => {
  expect(webLink('https://jobs.example/1')).toBe('https://jobs.example/1');
  expect(webLink('javascript:alert(1)')).toBeNull();
  expect(webLink('not an address')).toBeNull();
});

describe('admin', () => {
  const api = (data: unknown, error: unknown = null) =>
    createApi({ rpc: vi.fn().mockResolvedValue({ data, error }) } as unknown as Client);
  const empty = { last_crawl_at: null, runs: [], platforms: [], attention: [], attention_total: 0 };

  it('believes only a plain yes', async () => {
    expect(await api(true).isAdmin()).toBe(true);
    expect(await api(false).isAdmin()).toBe(false);
    expect(await api(null).isAdmin()).toBe(false);
    await expect(api(null, { message: 'no' }).isAdmin()).rejects.toThrow('is_admin failed');
  });

  it('tells a refusal from a failure', async () => {
    expect(await api(empty).crawlStatus()).toEqual(empty);
    expect(await api(null, { code: '42501', message: 'admins only' }).crawlStatus()).toBeNull();
    await expect(api(null, { code: '500', message: 'no' }).crawlStatus()).rejects.toThrow(
      'admin_crawl_status failed',
    );
    await expect(api({ ...empty, runs: [{ id: 1 }] }).crawlStatus()).rejects.toThrow('started_at');
  });
});
