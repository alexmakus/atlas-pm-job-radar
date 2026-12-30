import { describe, expect, it } from 'vitest';
import { paceKey } from '../http.js';
import { board, fakeCtx } from '../test-utils.js';
import { bamboohr, icims, oracle, rippling, smartrecruiters, workday } from './index.js';

describe('oracle', () => {
  it('maps requisitions and reports the total', async () => {
    const ctx = fakeCtx(() => ({
      body: {
        items: [
          {
            TotalJobsCount: 1,
            requisitionList: [
              {
                Id: '210',
                Title: 'Product Manager',
                PostedDate: '2026-12-01',
                PrimaryLocation: 'Wilmington, DE, United States',
                secondaryLocations: [{ Name: 'New York, NY, United States' }],
              },
            ],
          },
        ],
      },
    }));
    const r = await oracle.fetchBoard(board('oracle', 'x.fa.oraclecloud.com|CX_1'), ctx);
    expect(oracle.completeness(r)).toBe('complete');
    expect(r.jobs[0]).toMatchObject({
      externalId: '210',
      locations: ['Wilmington, DE, United States', 'New York, NY, United States'],
      postedAt: { precision: 'day' },
    });
  });
  it('counts a requisition listed twice once, and reports the shortfall', async () => {
    const req = (Id: string) => ({ Id, Title: 'Product Manager' });
    const ctx = fakeCtx(() => ({
      body: { items: [{ TotalJobsCount: 3, requisitionList: [req('1'), req('2'), req('2')] }] },
    }));
    const r = await oracle.fetchBoard(board('oracle', 'x.fa.oraclecloud.com|CX_1'), ctx);
    expect(r.jobs.map((j) => j.externalId)).toEqual(['1', '2']);
    expect(oracle.completeness(r)).toBe('truncated');
  });
  it('rejects hosts outside Oracle Cloud', async () => {
    await expect(
      oracle.fetchBoard(
        board('oracle', 'evil.test|CX_1'),
        fakeCtx(() => undefined),
      ),
    ).rejects.toThrow('bad Oracle token');
  });
});

describe('smartrecruiters', () => {
  const list = {
    totalFound: 1,
    content: [
      {
        id: '7',
        name: 'PM',
        company: { name: 'Acme' },
        location: { city: 'Austin', region: 'TX', country: 'us' },
      },
    ],
  };
  it('maps postings', async () => {
    const ctx = fakeCtx((u) => (u.pathname === '/robots.txt' ? { body: '' } : { body: list }));
    const r = await smartrecruiters.fetchBoard(board('smartrecruiters', 'Acme'), ctx);
    expect(r).toMatchObject({ boardName: 'Acme', reportedTotal: 1 });
    expect(r.jobs[0]?.locations).toEqual(['Austin, TX, US']);
  });
  it('counts a posting listed twice once, and reports the shortfall', async () => {
    const twice = { totalFound: 2, content: [list.content[0], list.content[0]] };
    const ctx = fakeCtx((u) => (u.pathname === '/robots.txt' ? { body: '' } : { body: twice }));
    const r = await smartrecruiters.fetchBoard(board('smartrecruiters', 'Acme'), ctx);
    expect(r.jobs).toHaveLength(1);
    expect(smartrecruiters.completeness(r)).toBe('truncated');
  });
  it('stays out when robots.txt disallows it', async () => {
    const ctx = fakeCtx((u) =>
      u.pathname === '/robots.txt' ? { body: 'User-agent: *\nDisallow: /' } : { body: list },
    );
    await expect(smartrecruiters.fetchBoard(board('smartrecruiters', 'Acme'), ctx)).rejects.toThrow(
      'robots.txt',
    );
  });
});

describe('rippling and bamboohr', () => {
  it('merges a Rippling job listed in two places', async () => {
    const job = (label: string) => ({
      uuid: 'u',
      name: 'PM',
      url: 'https://x',
      workLocation: { label },
    });
    const ctx = fakeCtx(() => ({ body: [job('Remote (US)'), job('Toronto, ON')] }));
    const r = await rippling.fetchBoard(board('rippling', 'acme'), ctx);
    expect(r.jobs).toHaveLength(1);
    expect(r.jobs[0]?.locations).toEqual(['Remote (US)', 'Toronto, ON']);
  });
  it('maps BambooHR jobs', async () => {
    const ctx = fakeCtx(() => ({
      body: {
        meta: { totalCount: 1 },
        result: [
          { id: 5, jobOpeningName: 'PM', location: { city: 'Malvern', state: 'Pennsylvania' } },
        ],
      },
    }));
    const r = await bamboohr.fetchBoard(board('bamboohr', 'acme'), ctx);
    expect(r.jobs[0]).toMatchObject({
      url: 'https://acme.bamboohr.com/careers/5',
      locations: ['Malvern, Pennsylvania'],
    });
  });
});

describe('icims', () => {
  const row = (id: number, title: string, loc: string) =>
    `<div class="row"><span class="sr-only">Location</span><span>${loc}</span>
     <a href="https://careers-acme.icims.com/jobs/${id}/x/job?in_iframe=1" class="iCIMS_Anchor">
     <span class="sr-only">Title</span><h3>${title}</h3></a><p>About us</p></div>`;
  it('reads pages until one adds nothing new', async () => {
    const ctx = fakeCtx((u) => {
      if (u.pathname === '/robots.txt') return { body: '' };
      const page = Number(u.searchParams.get('pr'));
      const rows = page === 0 ? [1, 2] : page === 1 ? [3] : [3];
      return {
        body: `iCIMS ${rows.map((i) => row(i, `R&amp;D PM ${i}`, 'US-PA-Philadelphia')).join('')}`,
      };
    });
    const r = await icims.fetchBoard(board('icims', 'careers-acme'), ctx);
    expect(r.jobs.map((j) => j.title)).toEqual(['R&D PM 1', 'R&D PM 2', 'R&D PM 3']);
    expect(r.jobs[1]?.locations).toEqual(['US-PA-Philadelphia']);
    expect(icims.completeness(r)).toBe('complete');
  });
  const firstPage = (body: string) =>
    icims.fetchBoard(
      board('icims', 'careers-acme'),
      fakeCtx((u) => (u.pathname === '/robots.txt' ? { body: '' } : { body })),
    );
  it.each([
    ['an empty shell', '<html><body class="iCIMS_Body"></body></html>'],
    ['a changed layout', `<div class="iCIMS_JobsTable"><a href="/jobs/1/pm">PM</a></div>`],
    ['an error page', '<html><title>iCIMS</title><h1>Something went wrong</h1></html>'],
  ])('does not call %s a complete read', async (_, html) => {
    const r = await firstPage(html);
    expect(r.jobs).toEqual([]);
    expect(icims.completeness(r)).toBe('unknown');
  });
  it('is complete with no jobs only when the page says nothing matched', async () => {
    const r = await firstPage(
      '<div class="iCIMS_Message">Sorry, no jobs were found that match your search criteria.</div>',
    );
    expect(r.jobs).toEqual([]);
    expect(icims.completeness(r)).toBe('complete');
  });
});

describe('sampling and pacing', () => {
  it('a sampled Workday board is truncated, so it can never close roles', async () => {
    const ctx = fakeCtx(() => ({
      body: {
        total: 100,
        jobPostings: Array.from({ length: 20 }, (_, i) => ({
          title: 'PM',
          externalPath: `/job/a_${i}`,
        })),
      },
    }));
    const r = await workday.fetchBoard({ ...board('workday', 'a|wd1|b'), sampleLimit: 40 }, ctx);
    expect(r.jobs).toHaveLength(20);
    expect(workday.completeness(r)).toBe('truncated');
  });
  it('paces all Workday tenants together', () => {
    expect(paceKey('a.wd1.myworkdayjobs.com')).toBe(paceKey('b.wd5.myworkdayjobs.com'));
    expect(paceKey('jobs.example.test')).toBe('jobs.example.test');
  });
});
