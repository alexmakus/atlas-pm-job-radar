/**
 * Nightly crawl (CRAWLER §4): syncs data/companies.yaml to the database, reads every
 * enabled board, stores in-scope roles, and closes the run with totals.
 *
 *   pnpm crawl            needs SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, CRAWLER_CONTACT_URL
 *   pnpm crawl --dry-run  reads boards and prints counts; no database
 *   pnpm crawl --dry-run --review-out jobs.jsonl  also saves what the rules see for every
 *                         title with "product" in it (TEST_PLAN §3)
 *   Options: --limit N, --platforms a,b, --max-minutes 170
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { parseArgs } from 'node:util';
import { crawlAll, interleave, type BoardOutcome } from '../crawl.js';
import { createDb } from '../db.js';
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

const outcomes: Record<BoardOutcome, number> = {
  success_complete: 0,
  success_truncated: 0,
  failed: 0,
  skipped: 0,
};
const byPlatform: Record<string, { ok: number; failed: number; roles: number }> = {};
const counts = { opened: 0, updated: 0, closed: 0 };
let roles = 0;
let done = 0;
let writeErrors = 0;

await crawlAll(
  boards,
  ctx,
  async (r) => {
    const name = `${r.board.platform}:${r.board.token}`;
    outcomes[r.outcome]++;
    const p = (byPlatform[r.board.platform] ??= { ok: 0, failed: 0, roles: 0 });
    if (r.outcome === 'failed') p.failed++;
    else if (r.outcome !== 'skipped') p.ok++;
    p.roles += r.roles.length;
    roles += r.roles.length;
    if (r.outcome === 'failed') consoleLogger.warn('board failed', { board: name, error: r.error });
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
        writeErrors++;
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
          const record = reviewRecord(board, company?.slug ?? '', job);
          if (record) appendFileSync(reviewOut, `${JSON.stringify(record)}\n`);
        }
      },
    }),
  },
);

const attempted = done - outcomes.skipped;
const successRate = attempted ? 1 - outcomes.failed / attempted : 0;
// Health threshold from CRAWLER §9 is 97%; below 80% something systemic is wrong.
const healthy = successRate >= 0.8 && writeErrors === 0;
const totals = db
  ? await db.rpc<Record<string, number>>('finalize_run', {
      p_run_id: runId,
      p_status: healthy ? 'succeeded' : 'failed',
      p_counts: counts,
    })
  : {};
const summary = {
  runId,
  minutes: Math.round((Date.now() - started) / 60_000),
  ...outcomes,
  successRate: `${(successRate * 100).toFixed(1)}%`,
  rolesRead: roles,
  ...counts,
  writeErrors,
  ...totals,
};
consoleLogger.info('crawl finished', { ...summary, byPlatform });
if (process.env.GITHUB_STEP_SUMMARY) {
  writeFileSync(
    process.env.GITHUB_STEP_SUMMARY,
    [
      '## Nightly crawl',
      '',
      '| | |',
      '|---|---|',
      ...Object.entries(summary).map(([k, v]) => `| ${k} | ${v} |`),
      '',
      '| Platform | Boards read | Failed | Roles |',
      '|---|---|---|---|',
      ...Object.entries(byPlatform).map(
        ([k, v]) => `| ${k} | ${v.ok} | ${v.failed} | ${v.roles} |`,
      ),
      '',
    ].join('\n'),
    { flag: 'a' },
  );
}
if (!healthy) process.exit(1);
