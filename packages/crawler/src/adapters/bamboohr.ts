import { defaultCompleteness } from '../completeness.js';
import { getJson, getJsonIfFound } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

/** BambooHR careers list JSON. No publish date in the list. */
interface BhJob {
  id: string | number;
  jobOpeningName: string;
  employmentStatusLabel?: string;
  location?: { city?: string | null; state?: string | null };
  atsLocation?: { country?: string | null; state?: string | null; city?: string | null };
  isRemote?: boolean | null;
}
interface BhList {
  meta?: { totalCount?: number };
  result?: BhJob[];
}

interface BhDetails {
  result?: {
    jobOpening?: { jobOpeningName?: string; description?: string; compensation?: string | null };
  };
}

function careersPage(token: string): string {
  if (!/^[a-z0-9-]+$/i.test(token)) throw new Error(`bad BambooHR token: ${token}`);
  return `https://${token}.bamboohr.com/careers`;
}

export const bamboohr: Adapter = {
  platform: 'bamboohr',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    const base = careersPage(board.token);
    const data = await getJson<BhList>(ctx, `${base}/list`);
    if (!Array.isArray(data.result)) {
      throw new Error(`unexpected BambooHR response for ${board.token}`);
    }
    const jobs = data.result.map((j): RawJob => {
      const place = [
        j.location?.city ?? j.atsLocation?.city,
        j.location?.state ?? j.atsLocation?.state,
        j.atsLocation?.country,
      ]
        .filter(Boolean)
        .join(', ');
      const job: RawJob = {
        externalId: String(j.id),
        title: j.jobOpeningName,
        url: `${base}/${j.id}`,
        locations: place ? [place] : [],
      };
      if (j.isRemote) job.workplaceHint = 'Remote';
      if (j.employmentStatusLabel) job.employmentType = j.employmentStatusLabel;
      return job;
    });
    const result: BoardFetchResult = { jobs };
    if (typeof data.meta?.totalCount === 'number') result.reportedTotal = data.meta.totalCount;
    return result;
  },
  async getJob(board, id, ctx): Promise<RawJob | null> {
    const url = `${careersPage(board.token)}/${encodeURIComponent(id)}`;
    const job = (await getJsonIfFound<BhDetails>(ctx, `${url}/detail`))?.result?.jobOpening;
    if (!job) return null;
    return {
      externalId: id,
      title: job.jobOpeningName ?? '',
      url,
      locations: [],
      descriptionHtml: [job.description, job.compensation].filter(Boolean).join('<br>'),
    };
  },
  completeness: defaultCompleteness,
};
