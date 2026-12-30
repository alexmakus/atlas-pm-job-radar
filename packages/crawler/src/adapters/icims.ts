import { defaultCompleteness } from '../completeness.js';
import { textOf } from '../html.js';
import { HttpError } from '../http.js';
import type { Adapter, BoardFetchResult, RawJob } from '../types.js';

/**
 * iCIMS job search pages (ATS reference, tier 3). Token: the subdomain, e.g.
 * `careers-acme`. The `in_iframe=1` view is the server-rendered one. No dates.
 */
const MAX_PAGES = 40;

/**
 * What a search page says when nothing matched. Without it, a first page with no rows we can
 * read may be an error page, a bot wall or a new layout, and proves nothing.
 */
const NO_RESULTS = /\bno (?:jobs|positions|openings|results)\b[^.<]{0,60}\b(?:found|match)/i;

export function parseIcimsPage(html: string): RawJob[] {
  const link = /<a\b[^>]*href="([^"]*\/jobs\/(\d+)\/[^"]*\/job[^"]*)"[^>]*>([\s\S]*?)<\/a>/gi;
  const matches = [...html.matchAll(link)];
  const jobs: RawJob[] = [];
  matches.forEach((m, i) => {
    const id = m[2] ?? '';
    // The link text carries a screen-reader label ("Title", "Job Title") before the title.
    const heading = /<h[1-6][^>]*>([\s\S]*?)<\/h[1-6]>/i.exec(m[3] ?? '');
    const title = textOf(heading?.[1] ?? m[3] ?? '').replace(/^(job |posting )?title\s+/i, '');
    if (!title || jobs.some((j) => j.externalId === id)) return;
    // Location codes such as "US-PA-Philadelphia" sit just before or after the link.
    const start = (matches[i - 1]?.index ?? 0) + (matches[i - 1]?.[0].length ?? 0);
    const end = matches[i + 1]?.index ?? html.length;
    const at = m.index;
    const codes = (s: string) =>
      [
        ...textOf(s).matchAll(/\b[A-Z]{2}(?:-[A-Z]{2,3})?-[A-Z][A-Za-z.' ]+|\b(?:US|CA)-Remote\b/g),
      ].map((x) => x[0].trim());
    const before = codes(html.slice(start, at)).slice(-1);
    const locations = before.length ? before : codes(html.slice(at, end)).slice(0, 1);
    jobs.push({ externalId: id, title, url: (m[1] ?? '').split('?')[0] ?? '', locations });
  });
  return jobs;
}

export const icims: Adapter = {
  platform: 'icims',
  async fetchBoard(board, ctx): Promise<BoardFetchResult> {
    if (!/^[a-z0-9-]+$/i.test(board.token)) throw new Error(`bad iCIMS token: ${board.token}`);
    const base = `https://${board.token}.icims.com/jobs/search`;
    if (!(await ctx.robotsAllowed(base))) throw new Error('disallowed by robots.txt');
    const seen = new Map<string, RawJob>();
    for (let page = 0; page < MAX_PAGES; page++) {
      const url = `${base}?ss=1&in_iframe=1&searchKeyword=product&pr=${page}`;
      const res = await ctx.fetch(url, { headers: { accept: 'text/html' } });
      if (!res.ok) throw new HttpError(res.status, url);
      const html = await res.text();
      if (page === 0 && !/icims/i.test(html)) throw new Error('not an iCIMS search page');
      const fresh = parseIcimsPage(html).filter((j) => !seen.has(j.externalId));
      for (const j of fresh) seen.set(j.externalId, j);
      if (fresh.length === 0) {
        // No evidence either way: completeness is unknown, so no role is counted as missing.
        if (page === 0 && !NO_RESULTS.test(textOf(html))) return { jobs: [] };
        return { jobs: [...seen.values()], sawEndMarker: true };
      }
      if (board.sampleLimit && seen.size >= board.sampleLimit) break;
    }
    return { jobs: [...seen.values()], sawEndMarker: false };
  },
  completeness: defaultCompleteness,
};
