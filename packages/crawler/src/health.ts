import type { BoardResult } from './crawl.js';

/**
 * Run health (CRAWLER §9): what the nightly crawl counts, when it calls itself unhealthy, and
 * what it tells the workflow. Pure, so the rules are tested without a crawl.
 */
export interface PlatformTally {
  complete: number;
  truncated: number;
  failed: number;
  skipped: number;
  roles: number;
}

export interface RunTally {
  byPlatform: Record<string, PlatformTally>;
  /** `platform:token` of boards whose read looked complete but lost most of their roles. */
  suspiciousDrops: string[];
  writeErrors: number;
  closed: number;
  /** Roles open before the run; null when not known. */
  openBefore: number | null;
}

export const newTally = (): RunTally => ({
  byPlatform: {},
  suspiciousDrops: [],
  writeErrors: 0,
  closed: 0,
  openBefore: null,
});

export function record(tally: RunTally, r: BoardResult): void {
  const p = (tally.byPlatform[r.board.platform] ??= {
    complete: 0,
    truncated: 0,
    failed: 0,
    skipped: 0,
    roles: 0,
  });
  if (r.outcome === 'success_complete') p.complete++;
  else if (r.outcome === 'success_truncated') p.truncated++;
  else if (r.outcome === 'failed') p.failed++;
  else p.skipped++;
  p.roles += r.roles.length;
  if (r.suspiciousDrop) tally.suspiciousDrops.push(`${r.board.platform}:${r.board.token}`);
}

/** Below this share of boards read, something systemic is wrong. */
export const MIN_SUCCESS_RATE = 0.8;
/** More than this share of the open roles closing in one night is not believed. */
export const MAX_CLOSED_SHARE = 0.2;

export interface Health {
  boards: number;
  succeeded: number;
  truncated: number;
  failed: number;
  skipped: number;
  /** Boards read (complete or truncated) out of all boards, skipped ones included. */
  successRate: number;
  /** Roles closed out of roles open before the run; null when that is not known. */
  closedShare: number | null;
  healthy: boolean;
  /** Why the run is unhealthy; empty when it is healthy. */
  reasons: string[];
}

const boardsOf = (p: PlatformTally) => p.complete + p.truncated + p.failed + p.skipped;
const rate = (p: PlatformTally) => (boardsOf(p) ? (p.complete + p.truncated) / boardsOf(p) : 0);
const percent = (x: number) => `${(x * 100).toFixed(1)}%`;

export function assess(tally: RunTally): Health {
  const all: PlatformTally = { complete: 0, truncated: 0, failed: 0, skipped: 0, roles: 0 };
  for (const p of Object.values(tally.byPlatform)) {
    all.complete += p.complete;
    all.truncated += p.truncated;
    all.failed += p.failed;
    all.skipped += p.skipped;
  }
  const successRate = rate(all);
  const closedShare = tally.openBefore ? tally.closed / tally.openBefore : null;
  const reasons: string[] = [];
  if (successRate < MIN_SUCCESS_RATE) {
    reasons.push(`success rate ${percent(successRate)} is under ${percent(MIN_SUCCESS_RATE)}`);
  }
  if (tally.writeErrors > 0) reasons.push(`${tally.writeErrors} boards could not be stored`);
  if (closedShare !== null && closedShare > MAX_CLOSED_SHARE) {
    reasons.push(
      `${tally.closed} of ${tally.openBefore} open roles closed (${percent(closedShare)})`,
    );
  }
  return {
    boards: boardsOf(all),
    succeeded: all.complete + all.truncated,
    truncated: all.truncated,
    failed: all.failed,
    skipped: all.skipped,
    successRate,
    closedShare,
    healthy: reasons.length === 0,
    reasons,
  };
}

/** The health part of the job summary. Counts and board names only. */
export function healthMarkdown(tally: RunTally, health: Health): string[] {
  const drops = tally.suspiciousDrops;
  return [
    `**${health.healthy ? 'Healthy' : `Unhealthy: ${health.reasons.join('; ')}`}**`,
    '',
    '| | |',
    '|---|---|',
    `| Boards read | ${health.succeeded} of ${health.boards} (${percent(health.successRate)}) |`,
    `| Truncated (read, but closes nothing) | ${health.truncated} |`,
    `| Failed | ${health.failed} |`,
    `| Skipped (throttled or out of time) | ${health.skipped} |`,
    `| Suspicious drops | ${drops.length} |`,
    `| Roles closed | ${tally.closed}${health.closedShare === null ? '' : ` (${percent(health.closedShare)} of those open)`} |`,
    `| Boards not stored | ${tally.writeErrors} |`,
    '',
    '| Platform | Boards | Read | Success rate | Truncated | Failed | Skipped | Roles |',
    '|---|---|---|---|---|---|---|---|',
    ...Object.entries(tally.byPlatform).map(
      ([name, p]) =>
        `| ${name} | ${boardsOf(p)} | ${p.complete + p.truncated} | ${percent(rate(p))} | ${p.truncated} | ${p.failed} | ${p.skipped} | ${p.roles} |`,
    ),
    '',
    ...(drops.length
      ? [
          'Suspicious drops (the board returned none, or fewer than half, of the roles it had open; the database holds these absences for the first three nights):',
          '',
          ...drops.slice(0, 50).map((d) => `- \`${d}\``),
          ...(drops.length > 50 ? [`- and ${drops.length - 50} more`] : []),
          '',
        ]
      : []),
  ];
}

/** `name=value` lines for `$GITHUB_OUTPUT`, so the workflow can act on the result. */
export function githubOutputs(tally: RunTally, health: Health): string {
  const out: Record<string, string | number | boolean> = {
    healthy: health.healthy,
    success_rate: (health.successRate * 100).toFixed(1),
    failed: health.failed,
    skipped: health.skipped,
    truncated: health.truncated,
    closed: tally.closed,
    suspicious_drops: tally.suspiciousDrops.length,
    write_errors: tally.writeErrors,
    // One line: reasons are built here from numbers, never from fetched text.
    reasons: health.reasons.join('; '),
  };
  return Object.entries(out)
    .map(([k, v]) => `${k}=${v}\n`)
    .join('');
}
