import { describe, expect, it } from 'vitest';
import { board, fakeCtx } from '../test-utils.js';
import { ashby } from './ashby.js';
import { greenhouse } from './greenhouse.js';
import { lever } from './lever.js';

describe('greenhouse', () => {
  it('maps jobs, reports total and board name', async () => {
    const ctx = fakeCtx((u) => {
      if (u.pathname === '/v1/boards/acme/jobs')
        return {
          body: {
            jobs: [
              {
                id: 42,
                title: 'Senior Product Manager',
                absolute_url: 'https://boards.greenhouse.io/acme/jobs/42',
                location: { name: 'Remote - US' },
                offices: [{ name: 'Philadelphia', location: 'Philadelphia, PA' }],
                first_published: '2026-12-01T12:00:00-05:00',
              },
            ],
            meta: { total: 1 },
          },
        };
      if (u.pathname === '/v1/boards/acme') return { body: { name: 'Acme Inc.' } };
      return undefined;
    });
    const r = await greenhouse.fetchBoard(board('greenhouse', 'acme'), ctx);
    expect(r.boardName).toBe('Acme Inc.');
    expect(r.reportedTotal).toBe(1);
    expect(r.jobs[0]).toMatchObject({
      externalId: '42',
      title: 'Senior Product Manager',
      locations: ['Remote - US', 'Philadelphia, PA'],
      postedAt: { precision: 'exact' },
    });
    expect(greenhouse.completeness(r)).toBe('complete');
    expect(ctx.calls[0]).toContain('nc=');
  });

  it('flags a truncated board when fewer jobs arrive than meta.total', async () => {
    const ctx = fakeCtx((u) =>
      u.pathname.endsWith('/jobs') ? { body: { jobs: [], meta: { total: 3 } } } : { body: {} },
    );
    const r = await greenhouse.fetchBoard(board('greenhouse', 'acme'), ctx);
    expect(greenhouse.completeness(r)).toBe('truncated');
  });

  it('throws on 404 so a dead board is never read as empty', async () => {
    const ctx = fakeCtx(() => undefined);
    await expect(greenhouse.fetchBoard(board('greenhouse', 'gone'), ctx)).rejects.toThrow(
      'HTTP 404',
    );
  });
});

describe('lever', () => {
  it('paginates until a short page and maps salary', async () => {
    const page = (n: number, skip: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: `p${skip + i}`,
        text: 'Product Manager',
        hostedUrl: `https://jobs.lever.co/acme/p${skip + i}`,
        createdAt: 1764600000000,
        categories: { location: 'Toronto', commitment: 'Full-time' },
        salaryRange: { min: 150000, max: 180000, currency: 'CAD', interval: 'per-year-salary' },
      }));
    const ctx = fakeCtx((u) => {
      const skip = Number(u.searchParams.get('skip'));
      return { body: skip === 0 ? page(100, 0) : page(5, 100) };
    });
    const r = await lever.fetchBoard(board('lever', 'acme'), ctx);
    expect(r.jobs).toHaveLength(105);
    expect(r.sawEndMarker).toBe(true);
    expect(lever.completeness(r)).toBe('complete');
    expect(r.jobs[0]).toMatchObject({
      locations: ['Toronto'],
      employmentType: 'Full-time',
      pay: { min: 150000, max: 180000, currency: 'CAD', source: 'ats_field' },
    });
  });

  it('fails the whole board when a later page errors', async () => {
    const ctx = fakeCtx((u) =>
      Number(u.searchParams.get('skip')) === 0
        ? {
            body: Array.from({ length: 100 }, (_, i) => ({
              id: `x${i}`,
              text: 'PM',
              hostedUrl: 'https://x',
            })),
          }
        : { status: 500, body: {} },
    );
    await expect(lever.fetchBoard(board('lever', 'acme'), ctx)).rejects.toThrow('HTTP 500');
  });
});

describe('ashby', () => {
  it('maps jobs, skips unlisted ones, and needs the apiVersion marker to be complete', async () => {
    const ctx = fakeCtx(() => ({
      body: {
        jobs: [
          {
            id: 'a1',
            title: 'Group Product Manager',
            jobUrl: 'https://jobs.ashbyhq.com/acme/a1',
            location: 'New York',
            secondaryLocations: [{ location: 'Remote (US)' }],
            workplaceType: 'Hybrid',
            publishedAt: '2026-11-20T00:00:00Z',
          },
          { id: 'a2', title: 'Hidden', jobUrl: 'https://x', isListed: false },
        ],
        apiVersion: '1',
      },
    }));
    const r = await ashby.fetchBoard(board('ashby', 'acme'), ctx);
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]).toMatchObject({
      locations: ['New York', 'Remote (US)'],
      workplaceHint: 'Hybrid',
    });
    expect(ashby.completeness(r)).toBe('complete');

    const partial = fakeCtx(() => ({ body: { jobs: [] } }));
    const p = await ashby.fetchBoard(board('ashby', 'acme'), partial);
    expect(ashby.completeness(p)).toBe('truncated');
  });
});
