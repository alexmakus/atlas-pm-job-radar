import {
  adapters,
  createFetchCtx,
  decodeEntities,
  HttpError,
  parseWorkdayToken,
  readableText,
  type FetchCtx,
  type RawJob,
  type RobotsCache,
} from '@radar/crawler';
import { webLink, type Platform } from '@radar/shared';
import { BadInput } from './supabase.js';

/** Where the database says a role came from. The board is one of the reviewed registry's. */
export interface PostingSource {
  title: string;
  company: string;
  platform: Platform;
  token: string;
  external_id: string;
  url: string;
}

/** Longer than any real posting. An app pays for each word it reads. */
const MAX_CHARS = 30_000;

/** Far more than a posting, and little enough to read while somebody waits. */
const MAX_BYTES = 2_000_000;

/**
 * Kept between requests for as long as Cloudflare keeps this copy of the Worker, and an hour
 * at most, so that reading an Ashby posting doesn't ask for robots.txt every time.
 */
const robotsCache: RobotsCache = new Map();

/**
 * Asks once and doesn't wait long: somebody is waiting for the answer. The address comes from
 * the reviewed registry, so an answer that sends us elsewhere, or is far too long, is refused.
 */
export const politeFetch = (contactUrl: string): FetchCtx =>
  createFetchCtx({
    contactUrl,
    maxRetries: 0,
    timeoutMs: 10_000,
    refuseRedirects: true,
    maxBytes: MAX_BYTES,
    robotsCache,
  });

/** Reads one posting in full from the employer's job site. Nothing is kept. */
export async function readPosting(source: PostingSource, ctx: FetchCtx) {
  const { platform, token, external_id: id } = source;
  const link = webLink(source.url);
  const instead = `Open ${link ?? "the employer's site"} instead, or ask the member to paste the posting.`;
  const getJob = adapters[platform]?.getJob;
  const unreadable = new BadInput(`Postings on this job site can't be read here. ${instead}`);
  if (!getJob) throw unreadable;

  // Workday finds a posting by its address, not its number.
  let ref = id;
  if (platform === 'workday') {
    const { web } = parseWorkdayToken(token);
    // An address on another site isn't one we can ask this board about.
    if (!source.url.startsWith(`${web}/`)) throw unreadable;
    ref = source.url.slice(web.length);
  }

  let job: RawJob | null;
  try {
    job = await getJob({ id: 0, companyId: 0, platform, token }, ref, ctx);
  } catch (error) {
    // Not the address: logs must not say what a member reads.
    const why = error instanceof HttpError ? error.status : error instanceof Error && error.name;
    console.error(`Reading a posting on ${platform} failed: ${why}`);
    throw new BadInput(`The employer's job site didn't answer. ${instead}`);
  }
  if (!job) {
    throw new BadInput(
      `The posting is no longer on the employer's job site, so the role has probably closed. To check: ${link ?? 'no link'}`,
    );
  }
  // Greenhouse double-encodes its HTML.
  const text = readableText(decodeEntities(job.descriptionHtml ?? ''));
  if (!text) throw new BadInput(`The employer's job site sent no text. ${instead}`);
  return {
    title: source.title,
    company: source.company,
    posting_url: link,
    posted_pay: job.pay
      ? {
          min: job.pay.min ?? null,
          max: job.pay.max ?? null,
          currency: job.pay.currency ?? null,
          period: job.pay.period ?? null,
        }
      : null,
    employer_text: text.slice(0, MAX_CHARS),
    ...(text.length > MAX_CHARS && { cut_off: true }),
  };
}
