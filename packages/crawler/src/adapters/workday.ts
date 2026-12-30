import { defaultCompleteness } from '../completeness.js';
import { HttpError } from '../http.js';
import type { Adapter, Board, BoardFetchResult, FetchCtx, RawJob } from '../types.js';

/**
 * Workday CXS (ATS reference, tier 2). Token: `tenant|wdN|site` (an optional 4th part
 * overrides the search text). Lists are searched for "product", which covers every
 * in-scope title pattern except bare acronyms; that is the documented trade-off.
 */
interface WdPosting {
  title: string;
  externalPath: string;
  locationsText?: string;
  postedOn?: string;
  bulletFields?: string[];
}
interface WdList {
  total?: number;
  jobPostings?: WdPosting[];
}
interface WdDetail {
  jobPostingInfo?: {
    title?: string;
    location?: string;
    additionalLocations?: string[];
    jobReqId?: string;
    externalUrl?: string;
    startDate?: string;
    timeType?: string;
    remoteType?: string;
    jobDescription?: string;
  };
}

const PAGE = 20;
const MAX_JOBS = 2000;

export function parseWorkdayToken(token: string) {
  const [tenant, wd, site, search] = token.split('|');
  // Tenant and site go into the host and the path, so nothing but name characters: a dot,
  // slash, @ or # in a poisoned token would send the request somewhere else.
  const name = /^[A-Za-z0-9_-]+$/;
  if (
    !tenant ||
    !wd ||
    !site ||
    !/^wd\d+$/.test(wd) ||
    !name.test(tenant) ||
    !name.test(site) ||
    // The search text only travels in the JSON body; keep it to a short plain phrase.
    (search !== undefined && !/^[\w][\w &+.'-]{0,59}$/.test(search))
  )
    throw new Error(`bad Workday token: ${token}`);
  const host = `${tenant}.${wd}.myworkdayjobs.com`;
  return {
    tenant,
    site,
    searchText: search ?? 'product',
    api: `https://${host}/wday/cxs/${tenant}/${site}`,
    web: `https://${host}/${site}`,
  };
}

/** "Posted 3 Days Ago" → ISO date relative to `now`; "30+ Days" stays imprecise. */
export function parsePostedOn(text: string | undefined, now: Date): RawJob['postedAt'] {
  if (!text) return undefined;
  const t = text.toLowerCase();
  const day = (offset: number) => {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - offset);
    return d.toISOString().slice(0, 10);
  };
  if (t.includes('today')) return { value: day(0), precision: 'relative' };
  if (t.includes('yesterday')) return { value: day(1), precision: 'relative' };
  const m = /(\d+)(\+)?\s+days?\s+ago/.exec(t);
  if (m?.[1]) return { value: day(Number(m[1])), precision: 'relative' };
  return undefined;
}

function externalIdOf(p: WdPosting): string {
  // A requisition id has no spaces. "2 Locations" or "2026 Summer Internship" also start
  // with digits, and taken as ids they made different postings share one.
  const fromBullet = p.bulletFields?.find((b) => /^[A-Z]*-?\d+/.test(b) && !/\s/.test(b));
  if (fromBullet) return fromBullet;
  const tail = p.externalPath.split('/').pop() ?? p.externalPath;
  const idx = tail.lastIndexOf('_');
  return idx >= 0 ? tail.slice(idx + 1) : tail;
}

/** "/job/New-York-NY/Product-Manager_R1" names the main location: "New York, NY". */
function primaryLocationOf(path: string): string | undefined {
  const slug = /^\/job\/([^/]+)\/[^/]+$/.exec(path)?.[1];
  return slug
    ?.replace(/---/g, ' _ ')
    .replace(/-/g, ' ')
    .replace(/ _ /g, ' - ')
    .replace(/ ([A-Z]{2})$/, ', $1');
}

export function mapWorkdayPosting(p: WdPosting, web: string, now: Date): RawJob {
  const loc = p.locationsText?.trim();
  const job: RawJob = {
    externalId: externalIdOf(p),
    title: p.title,
    url: `${web}${p.externalPath}`,
    // "3 Locations" is a placeholder; getJob resolves the real list.
    locations: loc ? [loc] : [],
    detailRef: p.externalPath,
  };
  const primary = primaryLocationOf(p.externalPath);
  if (primary) job.primaryLocation = primary;
  const posted = parsePostedOn(p.postedOn, now);
  if (posted) job.postedAt = posted;
  return job;
}

async function postJson<T>(ctx: FetchCtx, url: string, body: unknown): Promise<T> {
  const res = await ctx.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new HttpError(res.status, url);
  return (await res.json()) as T;
}

export const workday: Adapter = {
  platform: 'workday',
  async fetchBoard(board: Board, ctx: FetchCtx): Promise<BoardFetchResult> {
    const token = parseWorkdayToken(board.token);
    const { api, web } = token;
    // A sample asks for the most relevant PM postings and stops after one page.
    const searchText = board.sampleLimit ? 'product manager' : token.searchText;
    const max = board.sampleLimit ? PAGE : MAX_JOBS;
    const now = new Date();
    // By external id: paging by offset can repeat a posting when the list shifts.
    const jobs = new Map<string, RawJob>();
    let rows = 0;
    let total: number | undefined;
    for (let offset = 0; offset < max; offset += PAGE) {
      // A failed page throws: a partial board must fail as a whole (ATS reference).
      const page = await postJson<WdList>(ctx, `${api}/jobs`, {
        appliedFacets: {},
        limit: PAGE,
        offset,
        searchText,
      });
      // Workday reports total on the first page only.
      if (offset === 0 && typeof page.total === 'number') total = page.total;
      const postings = page.jobPostings ?? [];
      // Some tenants list placeholder rows without a title.
      for (const p of postings) {
        if (!p.title || !p.externalPath) continue;
        const job = mapWorkdayPosting(p, web, now);
        if (!jobs.has(job.externalId)) jobs.set(job.externalId, job);
      }
      rows += postings.length;
      if (postings.length < PAGE || (total !== undefined && rows >= total)) break;
    }
    // Fewer distinct jobs than the total reads as truncated (completeness.ts).
    const result: BoardFetchResult = { jobs: [...jobs.values()] };
    if (total !== undefined) result.reportedTotal = total;
    return result;
  },
  async getJob(board: Board, externalPath: string, ctx: FetchCtx): Promise<RawJob | null> {
    const { api, web } = parseWorkdayToken(board.token);
    const res = await ctx.fetch(`${api}${externalPath}`, {
      headers: { accept: 'application/json' },
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new HttpError(res.status, `${api}${externalPath}`);
    const info = ((await res.json()) as WdDetail).jobPostingInfo;
    if (!info) return null;
    const locations = [info.location, ...(info.additionalLocations ?? [])].filter(
      (x): x is string => !!x,
    );
    const job: RawJob = {
      externalId: info.jobReqId ?? externalPath,
      title: info.title ?? '',
      url: info.externalUrl ?? `${web}${externalPath}`,
      locations,
    };
    if (info.remoteType) job.workplaceHint = info.remoteType;
    if (info.timeType) job.employmentType = info.timeType;
    if (info.jobDescription) job.descriptionHtml = info.jobDescription;
    return job;
  },
  completeness: defaultCompleteness,
};
