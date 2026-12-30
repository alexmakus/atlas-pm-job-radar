import { describe, expect, it } from 'vitest';
import { normalizeJob } from '../normalize.js';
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

  describe('pay', () => {
    const part = (
      compensationType: string,
      minValue: number | null,
      maxValue: number | null,
      more: object = {},
    ) => ({
      compensationType,
      minValue,
      maxValue,
      interval: '1 YEAR',
      currencyCode: 'USD',
      summary: '',
      ...more,
    });
    const read = async (tiers: object[][], country = 'United States') => {
      const ctx = fakeCtx(() => ({
        body: {
          jobs: [
            {
              id: 'a1',
              title: 'Senior Product Manager',
              jobUrl: 'https://jobs.ashbyhq.com/acme/a1',
              location: country,
              address: { postalAddress: { addressCountry: country } },
              compensation: { compensationTiers: tiers.map((components) => ({ components })) },
            },
          ],
          apiVersion: '1',
        },
      }));
      const [job] = (await ashby.fetchBoard(board('ashby', 'acme'), ctx)).jobs;
      if (!job) throw new Error('no job');
      return { pay: job.pay, role: normalizeJob(job) };
    };

    it('reads base salary and leaves out equity, bonus and commission', async () => {
      const { pay, role } = await read([
        [
          part('EquityCashValue', 50000, 90000),
          part('Bonus', 20000, 30000),
          part('Commission', null, null),
          part('Salary', 185300, 297400),
        ],
      ]);
      expect(pay).toEqual({
        min: 185300,
        max: 297400,
        currency: 'USD',
        period: 'year',
        source: 'ats_field',
      });
      expect(role).toMatchObject({ pay_min: 185300, pay_max: 297400, pay_source: 'ats_field' });
    });

    it('spreads several tiers into one range', async () => {
      const { pay } = await read([
        [part('Salary', 179900, 269900)],
        [part('Salary', 168200, 252200)],
      ]);
      expect(pay).toMatchObject({ min: 168200, max: 269900 });
    });

    it("never mixes currencies, and takes the one of the job's country", async () => {
      const tiers = [
        [part('Salary', 90000, 110000, { currencyCode: 'GBP' })],
        [part('Salary', 180000, 220000)],
        [part('Salary', 170000, 200000, { currencyCode: 'CAD' })],
      ];
      expect((await read(tiers)).pay).toMatchObject({ min: 180000, max: 220000, currency: 'USD' });
      expect((await read(tiers, 'Canada')).pay).toMatchObject({
        min: 170000,
        max: 200000,
        currency: 'CAD',
      });
    });

    it('prefers yearly pay, and other periods never become a yearly amount', async () => {
      const hourly = part('Salary', 60, 80, { interval: '1 HOUR' });
      expect((await read([[hourly], [part('Salary', 120000, 150000)]])).pay).toMatchObject({
        min: 120000,
        period: 'year',
      });
      const only = await read([[hourly]]);
      expect(only.pay).toMatchObject({ min: 60, max: 80, period: 'hour' });
      expect(only.role?.pay_min).toBeNull();
      const monthly = await read([[part('Salary', 41000, 45000, { interval: '1 MONTH' })]]);
      expect(monthly.role?.pay_min).toBeNull();
    });

    it.each([
      ['on-target earnings', part('Salary', 383000, 425000, { summary: 'OTE $383K – $425K' })],
      ['total package', part('Salary', 200000, 300000, { summary: 'Total Package $200K – $300K' })],
      ['a one-off payment', part('Salary', 50000, 60000, { interval: '1 TIME' })],
      ['an empty range', part('Salary', null, null)],
    ])('has no pay for %s', async (_, component) => {
      expect((await read([[component]])).pay).toBeUndefined();
    });

    it('has no pay when the employer hides it', async () => {
      expect((await read([])).pay).toBeUndefined();
    });
  });
});
