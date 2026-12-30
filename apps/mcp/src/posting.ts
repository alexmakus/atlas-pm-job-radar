import {
  adapters,
  createFetchCtx,
  decodeEntities,
  HttpError,
  parseWorkdayToken,
  readableText,
  type FetchCtx,
  type RawJob,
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

/** Asks once and doesn't wait long: somebody is waiting for the answer. */
export const politeFetch = (contactUrl: string): FetchCtx =>
  createFetchCtx({ contactUrl, maxRetries: 0, timeoutMs: 10_000 });

/** Reads one posting in full from the employer's job site. Nothing is kept. */
export async function readPosting(source: PostingSource, ctx: FetchCtx) {
  const { platform, token, external_id: id } = source;
  const link = webLink(source.url);
  const instead = `Open ${link ?? "the employer's site"} instead, or ask the member to paste the posting.`;
  const getJob = adapters[platform]?.getJob;
  if (!getJob) throw new BadInput(`Postings on this job site can't be read here. ${instead}`);

  let job: RawJob | null;
  try {
    // Workday finds a posting by its address, not its number.
    const ref = platform === 'workday' ? source.url.slice(parseWorkdayToken(token).web.length) : id;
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
