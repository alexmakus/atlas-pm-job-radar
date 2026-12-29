import { describe, expect, it, vi } from 'vitest';
import { createApi, parseRolePage, webLink } from './api.js';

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

it('counts roles without reading a full page', async () => {
  const data = { roles: [ROW], total: 412, next_cursor: 'abc' };
  const rpc = vi.fn().mockResolvedValue({ data, error: null });
  const api = createApi({ rpc } as unknown as Client);
  expect(await api.countRoles({ workplace: ['unknown'] })).toBe(412);
  expect(rpc.mock.lastCall?.[1]).toMatchObject({ page_size: 1, after_cursor: null });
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

it('only links to web addresses', () => {
  expect(webLink('https://jobs.example/1')).toBe('https://jobs.example/1');
  expect(webLink('javascript:alert(1)')).toBeNull();
  expect(webLink('not an address')).toBeNull();
});
