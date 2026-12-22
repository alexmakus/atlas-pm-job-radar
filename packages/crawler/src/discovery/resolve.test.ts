import { describe, expect, it } from 'vitest';
import { fakeCtx } from '../test-utils.js';
import { bestSitePerTenant, mergeQualified, type QualifyResult } from './qualify.js';
import { careerLinks, extractBoards, resolveSeed, seedsFromRows, type Seed } from './resolve.js';

const seed = (over: Partial<Seed> = {}): Seed => ({
  name: 'Acme',
  website: 'acme.test',
  philly: false,
  aliases: [],
  ...over,
});
const tokens = (html: string) => extractBoards(html).boards.map((b) => `${b.platform}:${b.token}`);

describe('extractBoards', () => {
  it.each([
    ['<a href="https://boards.greenhouse.io/acme/jobs/1">', 'greenhouse:acme'],
    ['<script src="https://boards.greenhouse.io/embed/job_board/js?for=acme">', 'greenhouse:acme'],
    ['{"u":"https:\\/\\/job-boards.greenhouse.io\\/acme"}', 'greenhouse:acme'],
    ['<a href="https://jobs.lever.co/acme">', 'lever:acme'],
    ['<iframe src="https://jobs.ashbyhq.com/acme/embed">', 'ashby:acme'],
    [
      '<a href="https://acme.wd5.myworkdayjobs.com/en-US/Acme_Careers/job/x">',
      'workday:acme|wd5|Acme_Careers',
    ],
    ['https://wd5.myworkdaysite.com/en-US/recruiting/acme/External', 'workday:acme|wd5|External'],
    [
      'https://abcd.fa.us2.oraclecloud.com/hcmUI/CandidateExperience/en/sites/CX_1/jobs',
      'oracle:abcd.fa.us2.oraclecloud.com|CX_1',
    ],
    ['https://careers.smartrecruiters.com/Acme1', 'smartrecruiters:Acme1'],
    ['https://careers-acme.icims.com/jobs/intro', 'icims:careers-acme'],
    ['https://ats.rippling.com/en-US/acme/jobs', 'rippling:acme'],
    ['https://acme.bamboohr.com/careers', 'bamboohr:acme'],
  ])('%s', (html, want) => expect(tokens(html)).toEqual([want]));

  it('skips internal and campus Workday sites', () => {
    expect(tokens('https://acme.wd5.myworkdayjobs.com/University_Jobs')).toEqual([]);
    expect(tokens('https://acme.wd5.myworkdayjobs.com/Internal')).toEqual([]);
    expect(tokens('https://acme.wd5.myworkdayjobs.com/International')).toHaveLength(1);
  });

  it('reports job systems it cannot read', () => {
    expect(extractBoards('https://jobs.jobvite.com/acme').otherAts).toEqual(['jobvite']);
  });
});

describe('careerLinks', () => {
  it('keeps same-site career links, job lists first', () => {
    const html =
      '<a href="/careers/culture">Life</a><a href="/careers/jobs">View jobs</a>' +
      '<a href="https://other.test/jobs">Jobs</a><a href="/pricing">Pricing</a>';
    expect(careerLinks(html, 'https://www.acme.test/', 'acme.test')).toEqual([
      'https://www.acme.test/careers/jobs',
      'https://www.acme.test/careers/culture',
    ]);
  });
});

describe('resolveSeed', () => {
  const none = fakeCtx(() => undefined);

  it('follows a careers link to the job board', async () => {
    const pages = fakeCtx((u) => {
      if (u.pathname === '/careers')
        return { body: '<a href="/careers/open-roles">Open roles</a>' };
      if (u.pathname === '/careers/open-roles') return { body: 'https://jobs.lever.co/acme' };
      return undefined;
    });
    const r = await resolveSeed(seed(), pages, none);
    expect(r).toMatchObject({
      method: 'careers_page',
      boards: [{ platform: 'lever', token: 'acme' }],
    });
  });

  it('obeys robots.txt', async () => {
    const pages = fakeCtx((u) =>
      u.pathname === '/robots.txt'
        ? { body: 'User-agent: *\nDisallow: /' }
        : { body: 'https://jobs.lever.co/acme' },
    );
    const r = await resolveSeed(seed(), pages, none);
    expect(r).toMatchObject({ method: 'none', pagesRead: 0 });
  });

  it('accepts a guessed board only when the board names the employer', async () => {
    const gh = (name: string) =>
      fakeCtx((u) => {
        if (u.pathname === '/v1/boards/acme/jobs')
          return { body: { jobs: [{ id: 1, title: 'PM', absolute_url: 'https://x' }] } };
        if (u.pathname === '/v1/boards/acme') return { body: { name } };
        return undefined;
      });
    expect((await resolveSeed(seed(), none, gh('Acme'))).boards).toEqual([
      { platform: 'greenhouse', token: 'acme' },
    ]);
    expect((await resolveSeed(seed(), none, gh('Acme Plumbing of Ohio'))).boards).toEqual([]);
  });

  it('looks an employer up in Workday identifiers by tenant', async () => {
    const wd = fakeCtx((u) =>
      u.hostname === 'acme.wd1.myworkdayjobs.com'
        ? { body: { total: 1, jobPostings: [{ title: 'PM', externalPath: '/job/x_R1' }] } }
        : undefined,
    );
    const lists = { workday: ['acme|wd1|campus', 'acme|wd1|external', 'other|wd1|external'] };
    expect((await resolveSeed(seed(), none, wd, lists)).boards).toEqual([
      { platform: 'workday', token: 'acme|wd1|external' },
    ]);
  });
});

describe('employer list facts', () => {
  const result = (over: Partial<QualifyResult>, token = 'acme', s = seed()): QualifyResult => ({
    candidate: { name: s.name, platform: 'lever', token, source: 't', seed: s },
    outcome: 'qualified',
    totalJobs: 3,
    usCaPmRoles: 1,
    ...over,
  });

  it('reads the CSV columns', () => {
    expect(
      seedsFromRows([
        {
          name: 'A',
          website: 'a.test',
          industry: 'Fintech',
          philly: 'yes',
          aliases: 'x;y',
          careers_url: '',
        },
      ]),
    ).toEqual([
      { name: 'A', website: 'a.test', industry: 'Fintech', philly: true, aliases: ['x', 'y'] },
    ]);
  });

  it('adds website and industry, and groups boards of one employer', () => {
    const s = seed({ industry: 'Fintech' });
    const m = mergeQualified([], [result({}, 'acme', s), result({}, 'acme2', s)], '2026-12-22');
    expect(m.registry).toHaveLength(1);
    expect(m.registry[0]).toMatchObject({ website: 'https://acme.test', industry: 'Fintech' });
    expect(m.registry[0]?.boards).toHaveLength(2);
  });

  it('keeps a Philadelphia employer with a readable board but no PM roles today', () => {
    const s = seed({ philly: true });
    const quiet = result({ outcome: 'no_pm_roles', usCaPmRoles: 0 }, 'acme', s);
    expect(mergeQualified([], [quiet], '2026-12-22').registry[0]?.is_philly_curated).toBe(true);
    const other = result({ outcome: 'no_pm_roles', usCaPmRoles: 0 });
    expect(mergeQualified([], [other], '2026-12-22').registry).toEqual([]);
  });

  it('keeps one Workday site per tenant', () => {
    const wd = (token: string, usCaPmRoles: number): QualifyResult => ({
      candidate: { name: 'A', platform: 'workday', token, source: 't', seed: seed() },
      outcome: 'qualified',
      totalJobs: 5,
      usCaPmRoles,
    });
    expect(
      bestSitePerTenant([wd('a|wd1|x', 1), wd('a|wd1|y', 4)]).map((r) => r.candidate.token),
    ).toEqual(['a|wd1|y']);
  });
});
