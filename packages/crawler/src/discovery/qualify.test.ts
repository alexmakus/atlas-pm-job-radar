import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { validateRegistry } from '../registry.js';
import { board as _board, fakeCtx } from '../test-utils.js';
import {
  candidatesFromRows,
  cleanCompanyName,
  mergeQualified,
  parseCsv,
  prepareCandidates,
  qualifyAll,
  type Candidate,
} from './qualify.js';

void _board;
const SCHEMA = fileURLToPath(
  new URL('../../../../data/schema/companies.schema.json', import.meta.url),
);

describe('candidate loading', () => {
  it('parses quoted CSV and accepts company or name columns', () => {
    const rows = parseCsv('company,token,platform\n"Acme, Inc.",acme,Greenhouse\nBeta,,lever\n');
    expect(candidatesFromRows(rows, 'test')).toEqual([
      { name: 'Acme, Inc.', platform: 'greenhouse', token: 'acme', source: 'test' },
    ]);
  });

  it('dedupes by platform:token and drops prohibited sources', () => {
    const c = (platform: string, token: string): Candidate => ({
      name: token,
      platform,
      token,
      source: 's',
    });
    const out = prepareCandidates([
      c('lever', 'a'),
      c('lever', 'a'),
      c('apple', 'apple'),
      c('ashby', 'a'),
    ]);
    expect(out.map((x) => `${x.platform}:${x.token}`)).toEqual(['lever:a', 'ashby:a']);
  });
});

describe('qualifyAll + mergeQualified', () => {
  const ctx = fakeCtx((u) => {
    if (u.hostname === 'boards-api.greenhouse.io') {
      if (u.pathname === '/v1/boards/pmco/jobs')
        return {
          body: {
            jobs: [
              {
                id: 1,
                title: 'Senior Product Manager',
                absolute_url: 'https://x/1',
                location: { name: 'New York, NY' },
              },
              { id: 2, title: 'Software Engineer', absolute_url: 'https://x/2' },
            ],
            meta: { total: 2 },
          },
        };
      if (u.pathname === '/v1/boards/pmco') return { body: { name: 'PM Co' } };
      if (u.pathname === '/v1/boards/engco/jobs')
        return {
          body: {
            jobs: [{ id: 3, title: 'Data Engineer', absolute_url: 'https://x/3' }],
            meta: { total: 1 },
          },
        };
      if (u.pathname === '/v1/boards/emptyco/jobs')
        return { body: { jobs: [], meta: { total: 0 } } };
      const one = (loc: string) => ({
        body: {
          jobs: [
            {
              id: 9,
              title: 'Product Manager',
              absolute_url: 'https://x/9',
              location: { name: loc },
            },
          ],
          meta: { total: 1 },
        },
      });
      if (u.pathname === '/v1/boards/asiaco/jobs') return one('Kuala Lumpur, Malaysia');
      if (u.pathname === '/v1/boards/remoteco/jobs') return one('Remote');
    }
    return undefined;
  });
  const cands: Candidate[] = [
    'pmco',
    'engco',
    'emptyco',
    'goneco',
    'asiaco',
    'remoteco',
    'jobgether',
  ].map((t) => ({
    name: t.toUpperCase(),
    platform: 'greenhouse',
    token: t,
    source: 'test',
  }));
  cands.push({ name: 'Jv', platform: 'jobvite', token: 'x', source: 'test' });

  it('classifies outcomes', async () => {
    const results = await qualifyAll(cands, ctx, 2);
    expect(results.map((r) => r.outcome)).toEqual([
      'qualified',
      'no_pm_roles',
      'dormant',
      'not_found',
      'pm_roles_outside_us_ca',
      'pm_roles_location_unclear',
      'excluded',
      'unsupported',
    ]);
    expect(results[0]).toMatchObject({
      pmRoles: 1,
      usCaPmRoles: 1,
      totalJobs: 2,
      boardName: 'PM Co',
      completeness: 'complete',
    });
  });

  it('adds only qualified boards, refreshes existing ones, and keeps the registry valid', async () => {
    const results = await qualifyAll(cands, ctx, 2);
    const first = mergeQualified([], results, '2026-12-15');
    expect(first.added).toBe(1);
    expect(first.registry[0]).toMatchObject({
      slug: 'pm-co',
      name: 'PM Co',
      status: 'active',
      boards: [{ platform: 'greenhouse', token: 'pmco', enabled: true, open_pm_roles_at_scan: 1 }],
    });
    expect(validateRegistry(first.registry, SCHEMA)).toEqual([]);

    const second = mergeQualified(first.registry, results, '2026-12-22');
    expect(second.added).toBe(0);
    expect(second.refreshed).toBe(1);
    expect(second.registry[0]?.boards[0]?.last_qualified_at).toBe('2026-12-22');
  });
});

describe('cleanCompanyName', () => {
  it.each([
    ['Kaseya Careers', 'Kaseya'],
    ['Sony Music Global Job Board', 'Sony Music'],
    ['Bjakcareer', 'Bjak'],
    ['HackerRank Careers', 'HackerRank'],
    ['Acme - Careers', 'Acme'],
    ['Careers at Acme', 'Acme'],
    ['Justworks', 'Justworks'],
    ['Workstream AI', 'Workstream AI'],
  ])('%s → %s', (raw, clean) => expect(cleanCompanyName(raw)).toBe(clean));
});

describe('validateRegistry', () => {
  it('rejects duplicate boards and bad slugs', () => {
    const company = (slug: string) => ({
      slug,
      name: 'X',
      status: 'active',
      inclusion_reason: 'r',
      boards: [{ platform: 'lever', token: 'x', enabled: true }],
    });
    const errors = validateRegistry([company('ok'), company('Bad Slug')], SCHEMA);
    expect(errors.some((e) => e.includes('duplicate board'))).toBe(true);
    expect(errors.some((e) => e.includes('pattern'))).toBe(true);
  });
});
