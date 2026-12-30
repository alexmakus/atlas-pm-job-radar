import { rolesRegion, classifyTitle, type Platform } from '@radar/shared';
import { adapters } from './adapters/index.js';
import { isSuspiciousDrop, mayCloseRoles } from './completeness.js';
import { HttpError } from './http.js';
import { normalizeJob, type NormalizedRole } from './normalize.js';
import type { Board, FetchCtx, RawJob } from './types.js';

export type BoardOutcome = 'success_complete' | 'success_truncated' | 'failed' | 'skipped';

export interface BoardResult {
  board: Board;
  outcome: BoardOutcome;
  roles: NormalizedRole[];
  items: number | null;
  total: number | null;
  durationMs: number;
  httpStatus: number | null;
  error: string | null;
  /**
   * The read looked complete but found none, or fewer than half, of the roles the board had
   * open, so it is reported as truncated and closes nothing.
   */
  suspiciousDrop: boolean;
}

/** Detail pages read per board and night, for vague locations like "3 Locations". */
const MAX_DETAILS = 25;

/** Sees every job read from a board, in scope or not, with vague locations resolved. */
export type InspectJobs = (board: Board, jobs: readonly RawJob[]) => void;

export async function crawlBoard(
  board: Board,
  ctx: FetchCtx,
  inspect?: InspectJobs,
): Promise<BoardResult> {
  const started = Date.now();
  const done = (r: Partial<BoardResult> & { outcome: BoardOutcome }): BoardResult => ({
    board,
    roles: [],
    items: null,
    total: null,
    httpStatus: null,
    error: null,
    suspiciousDrop: false,
    ...r,
    durationMs: Date.now() - started,
  });
  const adapter = adapters[board.platform as Platform];
  if (!adapter) return done({ outcome: 'skipped', error: `no adapter for ${board.platform}` });
  try {
    const result = await adapter.fetchBoard(board, ctx);
    let details = 0;
    // If a vague location can't be resolved, the main one still places the role. Without a
    // main one in the US or Canada, the role is unreadable tonight, not gone.
    let unresolved = false;
    const settle = (job: RawJob) => {
      const main = job.primaryLocation;
      if (main && rolesRegion([main]) === 'us_ca') job.locations = [main];
      else unresolved = true;
    };
    for (const job of result.jobs) {
      if (!job.detailRef || !adapter.getJob || !classifyTitle(job.title).inScope) continue;
      if (rolesRegion(job.locations) !== 'unknown') continue;
      if (details++ >= MAX_DETAILS) {
        settle(job);
        continue;
      }
      try {
        const detail = await adapter.getJob(board, job.detailRef, ctx);
        // A lookup that answers with nothing is no better than one that failed: the role is
        // still listed, so without a place for it tonight's read must not count it as gone.
        if (detail?.locations.length) job.locations = detail.locations;
        else settle(job);
        if (detail?.descriptionHtml) job.descriptionHtml = detail.descriptionHtml;
        if (detail?.workplaceHint) job.workplaceHint = detail.workplaceHint;
      } catch {
        settle(job);
      }
    }
    inspect?.(board, result.jobs);
    const roles = new Map<string, NormalizedRole>();
    for (const job of result.jobs) {
      const role = normalizeJob(job);
      if (role) roles.set(role.external_id, role);
    }
    const complete = mayCloseRoles(adapter.completeness(result)) && !unresolved;
    // Never the other way round: this can only take away the right to count absences.
    const suspiciousDrop = complete && isSuspiciousDrop(board.openRoles, roles.size);
    return done({
      outcome: complete && !suspiciousDrop ? 'success_complete' : 'success_truncated',
      suspiciousDrop,
      roles: [...roles.values()],
      items: result.jobs.length,
      total: result.reportedTotal ?? null,
    });
  } catch (err) {
    // Throttled is "not reached", not "broken": crawlAll tries it again at the end,
    // and if that fails too it goes to the front tomorrow.
    if (err instanceof HttpError && err.status === 429) {
      return done({ outcome: 'skipped', httpStatus: 429, error: 'throttled' });
    }
    return done({
      outcome: 'failed',
      httpStatus: err instanceof HttpError ? err.status : null,
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Crawl boards with bounded concurrency until the deadline; the rest are `skipped`.
 * Throttled boards get one more try at the end, one at a time, once any pause is over.
 * Each board is reported exactly once, with its final result.
 */
export async function crawlAll(
  boards: Board[],
  ctx: FetchCtx,
  onResult: (r: BoardResult) => Promise<void>,
  opts: { concurrency?: number; deadline?: number; inspect?: InspectJobs } = {},
): Promise<void> {
  const late = () => opts.deadline !== undefined && Date.now() > opts.deadline;
  const throttled: BoardResult[] = [];
  let next = 0;
  const worker = async () => {
    for (let b = boards[next++]; b; b = boards[next++]) {
      const result: BoardResult = late()
        ? {
            board: b,
            outcome: 'skipped',
            roles: [],
            items: null,
            total: null,
            durationMs: 0,
            httpStatus: null,
            error: 'run budget used up',
            suspiciousDrop: false,
          }
        : await crawlBoard(b, ctx, opts.inspect);
      if (isThrottled(result)) throttled.push(result);
      else await onResult(result);
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency ?? 12 }, worker));

  if (!throttled.length) return;
  if (!late()) await ctx.waitForPauses();
  ctx.log.info('trying throttled boards again', { boards: throttled.length });
  let recovered = 0;
  for (const first of throttled) {
    const result = late() ? first : await crawlBoard(first.board, ctx, opts.inspect);
    if (result.outcome.startsWith('success')) recovered++;
    await onResult(result);
  }
  ctx.log.info('throttled boards tried again', { boards: throttled.length, recovered });
}

const isThrottled = (r: BoardResult) => r.outcome === 'skipped' && r.httpStatus === 429;

/** Run different platforms side by side instead of queueing 300 boards of one host. */
export function interleave(boards: Board[]): Board[] {
  const groups = new Map<string, Board[]>();
  for (const b of boards) groups.set(b.platform, [...(groups.get(b.platform) ?? []), b]);
  return [...groups.values()]
    .flatMap((g) => g.map((board, i) => ({ board, at: (i + 0.5) / g.length })))
    .sort((a, b) => a.at - b.at)
    .map((x) => x.board);
}
