import { defaultCompleteness } from '../completeness.js';
import { getJson, getJsonIfFound } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

interface LeverPosting {
  id: string;
  text: string;
  hostedUrl: string;
  applyUrl?: string;
  createdAt?: number;
  workplaceType?: string;
  categories?: { location?: string; allLocations?: string[]; commitment?: string };
  descriptionPlain?: string;
  description?: string;
  lists?: Array<{ text?: string; content?: string }>;
  additional?: string;
  salaryDescription?: string;
  salaryRange?: { min?: number; max?: number; currency?: string; interval?: string };
}

const API = 'https://api.lever.co/v0/postings';
const PAGE = 100;
const MAX_PAGES = 50;

export function mapLeverPosting(p: LeverPosting): RawJob {
  const locations = (
    p.categories?.allLocations?.length ? p.categories.allLocations : [p.categories?.location]
  ).filter((x): x is string => !!x && x.trim() !== '');
  const job: RawJob = { externalId: p.id, title: p.text, url: p.hostedUrl, locations };
  if (p.applyUrl) job.applyUrl = p.applyUrl;
  if (p.workplaceType) job.workplaceHint = p.workplaceType;
  if (p.categories?.commitment) job.employmentType = p.categories.commitment;
  if (typeof p.createdAt === 'number') {
    job.postedAt = { value: new Date(p.createdAt).toISOString(), precision: 'exact' };
  }
  if (p.salaryRange && (p.salaryRange.min !== undefined || p.salaryRange.max !== undefined)) {
    job.pay = { source: 'ats_field' };
    if (p.salaryRange.min !== undefined) job.pay.min = p.salaryRange.min;
    if (p.salaryRange.max !== undefined) job.pay.max = p.salaryRange.max;
    if (p.salaryRange.currency) job.pay.currency = p.salaryRange.currency;
    if (p.salaryRange.interval) job.pay.period = p.salaryRange.interval;
  }
  if (p.descriptionPlain) job.descriptionHtml = p.descriptionPlain;
  return job;
}

export const lever: Adapter = {
  platform: 'lever',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    const token = encodeURIComponent(board.token);
    const jobs: RawJob[] = [];
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = `${API}/${token}?mode=json&skip=${page * PAGE}&limit=${PAGE}`;
      const batch = await getJson<LeverPosting[]>(ctx, url);
      if (!Array.isArray(batch)) throw new Error(`unexpected Lever response for ${board.token}`);
      jobs.push(...batch.map(mapLeverPosting));
      if (batch.length < PAGE) return { jobs, sawEndMarker: true };
    }
    // Hit the page cap without reaching the end: report as truncated.
    return { jobs, sawEndMarker: false };
  },
  async getJob(board, id, ctx): Promise<RawJob | null> {
    const url = `${API}/${encodeURIComponent(board.token)}/${encodeURIComponent(id)}?mode=json`;
    const p = await getJsonIfFound<LeverPosting>(ctx, url);
    if (!p) return null;
    // The requirements are in the lists, apart from the description.
    const lists = (p.lists ?? []).map((l) => `<h3>${l.text ?? ''}</h3><ul>${l.content ?? ''}</ul>`);
    const parts = [p.description, ...lists, p.salaryDescription, p.additional];
    return { ...mapLeverPosting(p), descriptionHtml: parts.filter(Boolean).join('<br>') };
  },
  completeness: defaultCompleteness,
};
