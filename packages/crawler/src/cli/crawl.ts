/**
 * Nightly crawl (CRAWLER §4): syncs data/companies.yaml to the database, reads every
 * enabled board, stores in-scope roles, and closes the run with totals.
 *
 *   pnpm crawl            needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRAWLER_CONTACT_URL
 *   pnpm crawl --dry-run  reads boards and prints counts; no database
 *   pnpm crawl --dry-run --review-out jobs.jsonl  also saves what the rules see for every
 *                         title with "product" in it (TEST_PLAN §3)
 *   Options: --limit N, --platforms a,b, --max-minutes 170
 *
 * Exits non-zero when the run is unhealthy (health.ts), and writes `healthy`, `success_rate`,
 * `failed`, `skipped`, `truncated`, `closed`, `suspicious_drops`, `write_errors` and `reasons`
 * to `$GITHUB_OUTPUT` when that is set.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { crawlAll, interleave } from '../crawl.js';
import { createDb } from '../db.js';
import { assess, githubOutputs, healthMarkdown, newTally, record } from '../health.js';
import { consoleLogger, createFetchCtx } from '../http.js';
import { loadRegistry } from '../registry.js';
import { reviewRecord } from '../review.js';
import type { Board, RawJob } from '../types.js';
import type { Platform } from '@radar/shared';

const { values } = parseArgs({
  options: {
    'dry-run': { type: 'boolean', default: false },
    'review-out': { type: 'string' },
    limit: { type: 'string' },
    platforms: { type: 'string' },
    'max-minutes': { type: 'string', default: '170' },
    registry: { type: 'string', default: 'data/companies.yaml' },
  },
});
const env = (name: string): string => {
  const v = process.env[name];
  if (!v) {
    console.error(`${name} is not set`);
    process.exit(1);
  }
  return v;
};

const started = Date.now();
const ctx = createFetchCtx({
  contactUrl: env('CRAWLER_CONTACT_URL'),
  hostIntervalMs: { 'boards-api.greenhouse.io': 1000, 'myworkdayjobs.com': 3000 },
  hostMaxRetries: { 'myworkdayjobs.com': 1 },
});
const db = values['dry-run']
  ? null
  : createDb(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
const registry = loadRegistry(values.registry);

interface BoardRow {
  id: number;
  company_id: number;
  platform: Platform;
  token: string;
  /** Roles open on the board before this run. Sent once `sync_registry` returns it. */
  open_roles?: number | null;
}
const rows: BoardRow[] = db
  ? await db.rpc<BoardRow[]>('sync_registry', { p_companies: registry })
  : registry.flatMap((c, i) =>
      c.boards.map((b, j) => ({
        id: i * 100 + j,
        company_id: i,
        platform: b.platform as Platform,
        token: b.token,
      })),
    );
const only = values.platforms?.split(',');
const boards = interleave(
  rows
    .filter((r) => !only || only.includes(r.platform))
    .slice(0, values.limit ? Number(values.limit) : undefined)
    .map((r): Board => ({
      id: r.id,
      companyId: r.company_id,
      platform: r.platform,
      token: r.token,
      ...(typeof r.open_roles === 'number' && { openRoles: r.open_roles }),
    })),
);
const reviewOut = values['review-out'];
if (reviewOut && db) {
  console.error('--review-out works only with --dry-run');
  process.exit(1);
}
if (reviewOut) {
  mkdirSync(dirname(reviewOut), { recursive: true });
  writeFileSync(reviewOut, '');
}
const runId = db ? await db.startRun() : 0;
consoleLogger.info('crawl starting', { runId, boards: boards.length });

const tally = newTally();
const counts = { opened: 0, updated: 0, closed: 0 };
let roles = 0;
let done = 0;

await crawlAll(
  boards,
  ctx,
  async (r) => {
    const name = `${r.board.platform}:${r.board.token}`;
    record(tally, r);
    roles += r.roles.length;
    if (r.outcome === 'failed') consoleLogger.warn('board failed', { board: name, error: r.error });
    if (r.suspiciousDrop) {
      consoleLogger.warn('suspicious drop: nothing closed', {
        board: name,
        openRoles: r.board.openRoles,
        found: r.roles.length,
      });
    }
    if (db) {
      try {
        const c = await db.rpc<typeof counts>('ingest_board', {
          p_run_id: runId,
          p_board_id: r.board.id,
          p_outcome: r.outcome,
          p_jobs: r.roles,
          p_items: r.items,
          p_total: r.total,
          p_duration_ms: r.durationMs,
          p_http_status: r.httpStatus,
          p_error: r.error,
        });
        counts.opened += c.opened;
        counts.updated += c.updated;
        counts.closed += c.closed;
      } catch (err) {
        tally.writeErrors++;
        consoleLogger.error('could not store board', { board: name, error: String(err) });
      }
    }
    if (++done % 50 === 0) consoleLogger.info('progress', { done, of: boards.length, roles });
  },
  {
    deadline: started + Number(values['max-minutes']) * 60_000,
    ...(reviewOut && {
      inspect: (board: Board, jobs: readonly RawJob[]) => {
        const company = registry[board.companyId];
        for (const job of jobs) {
          const line = reviewRecord(board, company?.slug ?? '', job);
          if (line) appendFileSync(reviewOut, `${JSON.stringify(line)}\n`);
        }
      },
    }),
  },
);

tally.closed = counts.closed;
// Roles open before the run: the boards' own counts when the database sends them.
if (db && boards.length && boards.every((b) => b.openRoles !== undefined)) {
  tally.openBefore = boards.reduce((n, b) => n + (b.openRoles ?? 0), 0);
}
let health = assess(tally);
const finalize = async (ok: boolean): Promise<Record<string, number>> =>
  db
    ? db.rpc<Record<string, number>>('finalize_run', {
        p_run_id: runId,
        p_status: ok ? 'succeeded' : 'failed',
        p_counts: counts,
      })
    : {};
let totals = await finalize(health.healthy);
// Otherwise work it out from the total after the run, and correct the run's status if the
// share of roles closed turns out to be too high.
if (db && tally.openBefore === null && typeof totals.open_roles === 'number') {
  tally.openBefore = totals.open_roles - counts.opened + counts.closed;
  const late = assess(tally);
  if (late.healthy !== health.healthy) totals = await finalize(late.healthy);
  health = late;
}
const summary = {
  runId,
  minutes: Math.round((Date.now() - started) / 60_000),
  boards: health.boards,
  succeeded: health.succeeded,
  truncated: health.truncated,
  failed: health.failed,
  skipped: health.skipped,
  successRate: `${(health.successRate * 100).toFixed(1)}%`,
  suspiciousDrops: tally.suspiciousDrops.length,
  rolesRead: roles,
  ...counts,
  writeErrors: tally.writeErrors,
  ...totals,
};
consoleLogger.info('crawl finished', {
  ...summary,
  healthy: health.healthy,
  reasons: health.reasons,
  byPlatform: tally.byPlatform,
});
if (process.env.GITHUB_STEP_SUMMARY) {
  writeFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      '## Nightly crawl',
      '',
      ...healthMarkdown(tally, health),
      '| | |',
      '|---|---|',
      ...Object.entries(summary).map(([k, v]) => `| ${k} | ${v} |`),
      '',
    ].join('\n'),
    { flag: 'a' },
  );
}
if (process.env.GITHUB_OUTPUT) {
  writeFileSync(process.env.GITHUB_OUTPUT, githubOutputs(tally, health), { flag: 'a' });
}
if (!health.healthy) process.exit(1);
