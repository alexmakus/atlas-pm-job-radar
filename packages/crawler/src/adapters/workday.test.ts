import { describe, expect, it } from 'vitest';
import { qualifyBoard } from '../discovery/qualify.js';
import { board, fakeCtx } from '../test-utils.js';
import { parsePostedOn, parseWorkdayToken, workday } from './workday.js';

const TOKEN = 'acme|wd5|Acme_Careers';
const posting = (i: number, extra: Record<string, unknown> = {}) => ({
  title: i === 0 ? 'Senior Product Manager' : `Product Analyst ${i}`,
  externalPath: `/job/Philadelphia-PA/Role-${i}_R-${1000 + i}`,
  locationsText: 'Philadelphia, PA',
  postedOn: 'Posted 3 Days Ago',
  bulletFields: [`R-${1000 + i}`],
  ...extra,
});

describe('parseWorkdayToken', () => {
  it('builds API and web URLs and defaults the search text', () => {
    expect(parseWorkdayToken(TOKEN)).toMatchObject({
      api: 'https://acme.wd5.myworkdayjobs.com/wday/cxs/acme/Acme_Careers',
      web: 'https://acme.wd5.myworkdayjobs.com/Acme_Careers',
      searchText: 'product',
    });
    expect(() => parseWorkdayToken('acme|x|site')).toThrow('bad Workday token');
  });
});

describe('parsePostedOn', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  it.each([
    ['Posted Today', '2026-12-15'],
    ['Posted Yesterday', '2026-12-14'],
    ['Posted 3 Days Ago', '2026-12-12'],
    ['Posted 30+ Days Ago', '2026-11-15'],
  ])('%s → %s', (text, date) => {
    expect(parsePostedOn(text, now)).toEqual({ value: date, precision: 'relative' });
  });
  it('ignores unknown text', () => expect(parsePostedOn('Posted recently', now)).toBeUndefined());
});

describe('workday.fetchBoard', () => {
  it('POSTs the search, paginates by total from the first page, and maps postings', async () => {
    const bodies: unknown[] = [];
    const ctx = fakeCtx((u) => {
      if (u.pathname.endsWith('/jobs')) {
        const n = bodies.length;
        bodies.push(n);
        if (n === 0)
          return {
            body: { total: 25, jobPostings: Array.from({ length: 20 }, (_, i) => posting(i)) },
          };
        return {
          body: { total: 0, jobPostings: Array.from({ length: 5 }, (_, i) => posting(20 + i)) },
        };
      }
      return undefined;
    });
    const r = await workday.fetchBoard(board('workday', TOKEN), ctx);
    expect(r.jobs).toHaveLength(25);
    expect(r.reportedTotal).toBe(25);
    expect(workday.completeness(r)).toBe('complete');
    expect(r.jobs[0]).toMatchObject({
      externalId: 'R-1000',
      url: 'https://acme.wd5.myworkdayjobs.com/Acme_Careers/job/Philadelphia-PA/Role-0_R-1000',
      locations: ['Philadelphia, PA'],
      postedAt: { precision: 'relative' },
      detailRef: '/job/Philadelphia-PA/Role-0_R-1000',
    });
  });

  it('fails the board when a page errors', async () => {
    let n = 0;
    const ctx = fakeCtx(() =>
      n++ === 0
        ? { body: { total: 40, jobPostings: Array.from({ length: 20 }, (_, i) => posting(i)) } }
        : { status: 500, body: {} },
    );
    await expect(workday.fetchBoard(board('workday', TOKEN), ctx)).rejects.toThrow('HTTP 500');
  });
});

describe('qualification with Workday detail lookups', () => {
  it('resolves "N Locations" from the detail endpoint', async () => {
    const ctx = fakeCtx((u) => {
      if (u.pathname.endsWith('/jobs'))
        return {
          body: { total: 1, jobPostings: [posting(0, { locationsText: '3 Locations' })] },
        };
      if (u.pathname.includes('/job/'))
        return {
          body: {
            jobPostingInfo: {
              title: 'Senior Product Manager',
              location: 'London, UK',
              additionalLocations: ['Malvern, PA'],
              jobReqId: 'R-1000',
            },
          },
        };
      return undefined;
    });
    const r = await qualifyBoard(
      { name: 'Acme', platform: 'workday', token: TOKEN, source: 't' },
      ctx,
    );
    expect(r).toMatchObject({ outcome: 'qualified', usCaPmRoles: 1 });
  });
});
