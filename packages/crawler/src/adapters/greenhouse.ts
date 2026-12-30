import { defaultCompleteness } from '../completeness.js';
import { getJson, getJsonIfFound } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

interface GhJob {
  id: number;
  title: string;
  absolute_url: string;
  location?: { name?: string };
  offices?: Array<{ name?: string; location?: string | null }>;
  first_published?: string;
  updated_at?: string;
  content?: string;
}
interface GhJobs {
  jobs: GhJob[];
  meta?: { total?: number };
}
interface GhBoard {
  name?: string;
}

const API = 'https://boards-api.greenhouse.io/v1/boards';

export function mapGreenhouseJob(j: GhJob): RawJob {
  const locations = [j.location?.name, ...(j.offices ?? []).map((o) => o.location ?? o.name)]
    .filter((x): x is string => !!x && x.trim() !== '')
    .filter((x, i, a) => a.indexOf(x) === i);
  const job: RawJob = { externalId: String(j.id), title: j.title, url: j.absolute_url, locations };
  if (j.first_published) job.postedAt = { value: j.first_published, precision: 'exact' };
  if (j.content) job.descriptionHtml = j.content;
  return job;
}

export const greenhouse: Adapter = {
  platform: 'greenhouse',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    const token = encodeURIComponent(board.token);
    const data = await getJson<GhJobs>(ctx, ctx.cacheBust(`${API}/${token}/jobs?content=true`));
    const result: BoardFetchResult = { jobs: (data.jobs ?? []).map(mapGreenhouseJob) };
    if (typeof data.meta?.total === 'number') result.reportedTotal = data.meta.total;
    try {
      const meta = await getJson<GhBoard>(ctx, `${API}/${token}`);
      if (meta.name) result.boardName = meta.name;
    } catch {
      // The board name is optional enrichment; the job list is what matters.
    }
    return result;
  },
  async getJob(board, id, ctx): Promise<RawJob | null> {
    const url = `${API}/${encodeURIComponent(board.token)}/jobs/${encodeURIComponent(id)}`;
    const job = await getJsonIfFound<GhJob>(ctx, url);
    return job && mapGreenhouseJob(job);
  },
  completeness: defaultCompleteness,
};
