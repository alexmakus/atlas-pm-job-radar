import { defaultCompleteness } from '../completeness.js';
import { getJson, getJsonIfFound } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

/** Oracle Recruiting Cloud (ATS reference, tier 1). Token: `host|site[|keyword]`. */
interface OrcReq {
  Id: string | number;
  Title: string;
  PostedDate?: string;
  PrimaryLocation?: string;
  WorkplaceType?: string;
  secondaryLocations?: Array<{ Name?: string }>;
}
interface OrcList {
  items?: Array<{ TotalJobsCount?: number; requisitionList?: OrcReq[] }>;
}

interface OrcDetails {
  items?: Array<{
    Title?: string;
    ExternalDescriptionStr?: string;
    ExternalResponsibilitiesStr?: string;
    ExternalQualificationsStr?: string;
    OrganizationDescriptionStr?: string;
    CorporateDescriptionStr?: string;
  }>;
}

const PAGE = 200;
const MAX_JOBS = 2000;

export function parseOracleToken(token: string) {
  const [host, site, keyword] = token.split('|');
  if (!host || !site || !/^[a-z0-9.-]+\.oraclecloud\.com$/i.test(host)) {
    throw new Error(`bad Oracle token: ${token}`);
  }
  return { host, site, keyword: keyword ?? 'product' };
}

export const oracle: Adapter = {
  platform: 'oracle',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    const { host, site, keyword } = parseOracleToken(board.token);
    const max = board.sampleLimit ?? MAX_JOBS;
    // By external id: paging by offset can repeat a requisition when the list shifts.
    const jobs = new Map<string, RawJob>();
    let rows = 0;
    let total: number | undefined;
    for (let offset = 0; offset < max; offset += PAGE) {
      const finder = `findReqs;siteNumber=${site},keyword=${encodeURIComponent(keyword)},limit=${PAGE},offset=${offset}`;
      const data = await getJson<OrcList>(
        ctx,
        `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?onlyData=true&expand=requisitionList.secondaryLocations&finder=${finder}`,
      );
      const item = data.items?.[0];
      if (!item) throw new Error(`unexpected Oracle response for ${board.token}`);
      if (typeof item.TotalJobsCount === 'number') total = item.TotalJobsCount;
      const reqs = item.requisitionList ?? [];
      for (const r of reqs) {
        const job: RawJob = {
          externalId: String(r.Id),
          title: r.Title,
          url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${r.Id}`,
          locations: [r.PrimaryLocation, ...(r.secondaryLocations ?? []).map((l) => l.Name)].filter(
            (x): x is string => !!x,
          ),
        };
        if (r.WorkplaceType) job.workplaceHint = r.WorkplaceType;
        if (r.PostedDate) job.postedAt = { value: r.PostedDate, precision: 'day' };
        if (!jobs.has(job.externalId)) jobs.set(job.externalId, job);
      }
      rows += reqs.length;
      if (reqs.length < PAGE || (total !== undefined && rows >= total)) break;
    }
    // Fewer distinct jobs than the total reads as truncated (completeness.ts).
    const result: BoardFetchResult = { jobs: [...jobs.values()] };
    if (total !== undefined) result.reportedTotal = total;
    return result;
  },
  async getJob(board, id, ctx): Promise<RawJob | null> {
    const { host, site } = parseOracleToken(board.token);
    if (!/^[\w-]+$/.test(id)) throw new Error(`bad Oracle job: ${id}`);
    const finder = `ById;Id=%22${id}%22,siteNumber=${encodeURIComponent(site)}`;
    const data = await getJsonIfFound<OrcDetails>(
      ctx,
      `https://${host}/hcmRestApi/resources/latest/recruitingCEJobRequisitionDetails?expand=all&onlyData=true&finder=${finder}`,
    );
    const item = data?.items?.[0];
    if (!item) return null;
    const parts = [
      item.ExternalDescriptionStr,
      item.ExternalResponsibilitiesStr,
      item.ExternalQualificationsStr,
      item.OrganizationDescriptionStr,
      item.CorporateDescriptionStr,
    ];
    return {
      externalId: id,
      title: item.Title ?? '',
      url: `https://${host}/hcmUI/CandidateExperience/en/sites/${site}/job/${id}`,
      locations: [],
      descriptionHtml: parts.filter(Boolean).join('<br>'),
    };
  },
  completeness: defaultCompleteness,
};
