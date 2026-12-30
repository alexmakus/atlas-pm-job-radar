import { defaultCompleteness } from '../completeness.js';
import { getJson } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

/** SmartRecruiters public postings API. Skipped when robots.txt disallows it. */
interface SrPosting {
  id: string;
  name: string;
  releasedDate?: string;
  company?: { name?: string };
  location?: { city?: string; region?: string; country?: string; remote?: boolean };
  typeOfEmployment?: { label?: string };
}
interface SrList {
  totalFound?: number;
  content?: SrPosting[];
}

const PAGE = 100;
const MAX_JOBS = 3000;

export const smartrecruiters: Adapter = {
  platform: 'smartrecruiters',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    const token = encodeURIComponent(board.token);
    const base = `https://api.smartrecruiters.com/v1/companies/${token}/postings`;
    if (!(await ctx.robotsAllowed(base))) throw new Error('disallowed by robots.txt');
    // By external id: paging by offset can repeat a posting when the list shifts.
    const jobs = new Map<string, RawJob>();
    let rows = 0;
    let total = 0;
    let boardName: string | undefined;
    for (let offset = 0; offset < (board.sampleLimit ?? MAX_JOBS); offset += PAGE) {
      const data = await getJson<SrList>(ctx, `${base}?limit=${PAGE}&offset=${offset}&q=product`);
      if (typeof data.totalFound !== 'number') {
        throw new Error(`unexpected SmartRecruiters response for ${board.token}`);
      }
      total = data.totalFound;
      const postings = data.content ?? [];
      for (const p of postings) {
        boardName ??= p.company?.name;
        const l = p.location;
        const place = [l?.city, l?.region, l?.country?.toUpperCase()].filter(Boolean).join(', ');
        const job: RawJob = {
          externalId: p.id,
          title: p.name,
          url: `https://jobs.smartrecruiters.com/${token}/${p.id}`,
          locations: place ? [place] : [],
        };
        if (l?.remote) job.workplaceHint = 'Remote';
        if (p.typeOfEmployment?.label) job.employmentType = p.typeOfEmployment.label;
        if (p.releasedDate) job.postedAt = { value: p.releasedDate, precision: 'exact' };
        if (!jobs.has(job.externalId)) jobs.set(job.externalId, job);
      }
      rows += postings.length;
      if (postings.length < PAGE || rows >= total) break;
    }
    // Fewer distinct jobs than the total reads as truncated (completeness.ts).
    const result: BoardFetchResult = { jobs: [...jobs.values()], reportedTotal: total };
    if (boardName) result.boardName = boardName;
    return result;
  },
  completeness: defaultCompleteness,
};
