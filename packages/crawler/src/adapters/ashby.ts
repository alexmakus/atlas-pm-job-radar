import { defaultCompleteness } from '../completeness.js';
import { getJson } from '../http.js';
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
  completeness: defaultCompleteness,
};
