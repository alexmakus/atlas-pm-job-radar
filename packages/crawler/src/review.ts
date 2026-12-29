import { decodeEntities, textOf } from './html.js';
import type { Board, RawJob } from './types.js';

const EXCERPT_CHARS = 700;
const AROUND_PAY = 120;

/**
 * What the rules see for one job, for checking them against real postings. Covers every
 * title that mentions product work, so wrongly excluded roles show up too. Keeps an
 * excerpt and the text around dollar amounts, never the full description
 * (SECURITY_PRIVACY §4). Returns null for unrelated titles.
 */
export function reviewRecord(board: Board, company: string, job: RawJob) {
  if (!/\bproducts?\b|\b(cpo|apm|gpm|pm)\b/i.test(job.title)) return null;
  const text = textOf(decodeEntities(job.descriptionHtml ?? ''));
  const pay: string[] = [];
  let end = 0;
  for (const m of text.matchAll(/\$\s?\d/g)) {
    if (m.index < end) continue;
    end = m.index + AROUND_PAY;
    pay.push(text.slice(Math.max(0, m.index - AROUND_PAY), end));
    if (pay.length === 5) break;
  }
  return {
    company,
    platform: board.platform,
    title: job.title,
    url: job.url,
    locations: job.locations,
    workplaceHint: job.workplaceHint ?? null,
    employmentType: job.employmentType ?? null,
    postedAt: job.postedAt ?? null,
    pay: job.pay ?? null,
    payText: pay,
    excerpt: text.slice(0, EXCERPT_CHARS),
  };
}
