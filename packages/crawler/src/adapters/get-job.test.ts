import { describe, expect, it } from 'vitest';
import { readableText } from '../html.js';
import { board, fakeCtx } from '../test-utils.js';
import type { Board } from '../types.js';
import { adapters } from './index.js';

/** Reads one posting from a job site that answers only at the given address. */
async function read(
  platform: Board['platform'],
  token: string,
  ref: string,
  at: string,
  body: unknown,
) {
  const ctx = fakeCtx((url) => (decodeURIComponent(url.href) === at ? { body } : undefined));
  const job = await adapters[platform]?.getJob?.(board(platform, token), ref, ctx);
  return { job, text: readableText(job?.descriptionHtml ?? ''), calls: ctx.calls };
}

describe('getJob', () => {
  it('reads Greenhouse', async () => {
    const at = 'https://boards-api.greenhouse.io/v1/boards/acme/jobs/42';
    const { text } = await read('greenhouse', 'acme', '42', at, { id: 42, content: '<p>All</p>' });
    expect(text).toBe('All');
  });

  it("reads Lever's lists as well as its description", async () => {
    const at = 'https://api.lever.co/v0/postings/acme/a-1?mode=json';
    const { text } = await read('lever', 'acme', 'a-1', at, {
      id: 'a-1',
      text: 'PM',
      description: '<div>About</div>',
      descriptionPlain: 'About',
      lists: [{ text: 'You have', content: '<li>Grit</li><li>Wit</li>' }],
      additional: '<div>Benefits</div>',
    });
    expect(text).toBe('About\n\nYou have\n- Grit\n- Wit\n\nBenefits');
  });

  it('reads Ashby from the data on the page', async () => {
    const data = {
      '@type': 'JobPosting',
      title: 'PM',
      description: '<p>All</p>',
      baseSalary: { currency: 'USD', value: { minValue: 1, maxValue: 2, unitText: 'YEAR' } },
    };
    const page = `<script type="application/ld+json">{oops</script>
      <script type="application/ld+json">${JSON.stringify(data)}</script>`;
    const at = 'https://jobs.ashbyhq.com/acme/a-1';
    const { job, text, calls } = await read('ashby', 'acme', 'a-1', at, page);
    expect(text).toBe('All');
    expect(job?.pay).toEqual({
      source: 'ats_field',
      min: 1,
      max: 2,
      currency: 'USD',
      period: 'year',
    });
    expect(calls[0]).toBe('https://jobs.ashbyhq.com/robots.txt');
    // A closed posting has a page without the data.
    expect((await read('ashby', 'acme', 'a-1', at, '<html></html>')).job).toBeNull();
  });

  it("obeys Ashby's robots.txt", async () => {
    const ctx = fakeCtx((url) =>
      url.pathname === '/robots.txt' ? { body: 'User-agent: *\nDisallow: /' } : { body: '' },
    );
    await expect(adapters.ashby?.getJob?.(board('ashby', 'acme'), 'a-1', ctx)).rejects.toThrow(
      'robots.txt',
    );
    expect(ctx.calls).toHaveLength(1);
  });

  it('reads Oracle, and refuses an id that would change the question', async () => {
    const at =
      'https://x.fa.oraclecloud.com/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=ById;Id="210",siteNumber=CX_1';
    const token = 'x.fa.oraclecloud.com|CX_1';
    const { text } = await read('oracle', token, '210', at, {
      items: [
        { ExternalDescriptionStr: '<p>Role</p>', ExternalQualificationsStr: '<p>Skills</p>' },
      ],
    });
    expect(text).toBe('Role\n\nSkills');
    expect((await read('oracle', token, '210', at, { items: [] })).job).toBeNull();
    await expect(read('oracle', token, '1",x', at, {})).rejects.toThrow('bad Oracle job');
  });

  it('reads Rippling and BambooHR', async () => {
    const rippling = 'https://api.rippling.com/platform/api/ats/v1/board/acme/jobs/a-1';
    const description = { role: '<p>Role</p>', company: '<p>Us</p>' };
    expect((await read('rippling', 'acme', 'a-1', rippling, { description })).text).toBe(
      'Role\n\nUs',
    );
    const bamboohr = 'https://acme.bamboohr.com/careers/7/detail';
    const result = { jobOpening: { description: '<p>Role</p>', compensation: '$1' } };
    expect((await read('bamboohr', 'acme', '7', bamboohr, { result })).text).toBe('Role\n\n$1');
  });

  it('answers null when the posting is gone', async () => {
    const tokens = { workday: 'acme|wd5|Careers', oracle: 'x.fa.oraclecloud.com|CX_1' };
    for (const platform of Object.keys(adapters) as Array<Board['platform']>) {
      if (!adapters[platform]?.getJob) continue;
      const token = (tokens as Record<string, string>)[platform] ?? 'acme';
      expect((await read(platform, token, 'gone', '', null)).job, platform).toBeNull();
    }
  });
});

describe('readableText', () => {
  it('keeps paragraphs and lists, and drops what nobody sees', () => {
    const html = `<style>p{}</style><h2>We&nbsp;are</h2><p>One<br/>two</p><!-- hi -->
      <ul>
        <li><p>First</p></li>
        <li>Second &amp; third</li>
      </ul><p></p><p>End</p><script>x()</script>`;
    expect(readableText(html)).toBe('We are\n\nOne\ntwo\n- First\n- Second & third\n\nEnd');
  });
});
