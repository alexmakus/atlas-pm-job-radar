import { defaultCompleteness } from '../completeness.js';
import { getJson, HttpError } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

interface AshbyJob {
  id: string;
  title: string;
  jobUrl: string;
  applyUrl?: string;
  location?: string;
  secondaryLocations?: Array<{ location?: string }>;
  isRemote?: boolean;
  workplaceType?: string;
  employmentType?: string;
  publishedAt?: string;
  descriptionHtml?: string;
  isListed?: boolean;
}
interface AshbyBoard {
  jobs?: AshbyJob[];
  apiVersion?: string;
}

const API = 'https://api.ashbyhq.com/posting-api/job-board';

/** The posting's data for search engines (schema.org), as far as it is used here. */
interface JobPosting {
  '@type'?: string;
  title?: string;
  description?: string;
  baseSalary?: {
    currency?: string;
    value?: { minValue?: number; maxValue?: number; unitText?: string };
  };
}

/** Finds the JobPosting in a page's `application/ld+json` scripts. */
export function parseJobPosting(html: string): JobPosting | null {
  for (const [, json] of html.matchAll(
    /<script\b[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi,
  )) {
    try {
      const data = JSON.parse(json ?? '') as JobPosting | null;
      if (data?.['@type'] === 'JobPosting') return data;
    } catch {
      // Something else, or cut off.
    }
  }
  return null;
}

export function mapAshbyJob(j: AshbyJob): RawJob {
  const locations = [j.location, ...(j.secondaryLocations ?? []).map((l) => l.location)]
    .filter((x): x is string => !!x && x.trim() !== '')
    .filter((x, i, a) => a.indexOf(x) === i);
  const job: RawJob = { externalId: j.id, title: j.title, url: j.jobUrl, locations };
  if (j.applyUrl) job.applyUrl = j.applyUrl;
  const hint = j.workplaceType ?? (j.isRemote ? 'Remote' : undefined);
  if (hint) job.workplaceHint = hint;
  if (j.employmentType) job.employmentType = j.employmentType;
  if (j.publishedAt) job.postedAt = { value: j.publishedAt, precision: 'exact' };
  if (j.descriptionHtml) job.descriptionHtml = j.descriptionHtml;
  return job;
}

export const ashby: Adapter = {
  platform: 'ashby',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    const org = encodeURIComponent(board.token);
    const data = await getJson<AshbyBoard>(ctx, `${API}/${org}?includeCompensation=true`);
    const jobs = (data.jobs ?? []).filter((j) => j.isListed !== false).map(mapAshbyJob);
    // A complete response carries apiVersion at the end (ATS reference notes).
    return { jobs, sawEndMarker: data.apiVersion === '1' };
  },
  /**
   * The API only has whole boards, up to megabytes. The posting's own page carries its text for
   * search engines; the rest of the page needs a browser.
   */
  async getJob(board, id, ctx): Promise<RawJob | null> {
    const url = `https://jobs.ashbyhq.com/${encodeURIComponent(board.token)}/${encodeURIComponent(id)}`;
    if (!(await ctx.robotsAllowed(url))) throw new Error('disallowed by robots.txt');
    const res = await ctx.fetch(url, { headers: { accept: 'text/html' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new HttpError(res.status, url);
    // A posting that is gone still gets a page, without the data.
    const posting = parseJobPosting(await res.text());
    if (!posting) return null;
    const job: RawJob = { externalId: id, title: posting.title ?? '', url, locations: [] };
    if (posting.description) job.descriptionHtml = posting.description;
    const { currency, value } = posting.baseSalary ?? {};
    if (value?.minValue !== undefined || value?.maxValue !== undefined) {
      job.pay = { source: 'ats_field' };
      if (value.minValue !== undefined) job.pay.min = value.minValue;
      if (value.maxValue !== undefined) job.pay.max = value.maxValue;
      if (currency) job.pay.currency = currency;
      if (value.unitText) job.pay.period = value.unitText.toLowerCase();
    }
    return job;
  },
  completeness: defaultCompleteness,
};
