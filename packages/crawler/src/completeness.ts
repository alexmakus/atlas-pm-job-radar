import type { Completeness, ListResult, RawJob } from './types.js';

/** How many different jobs a list holds, by external id. */
export const distinctJobs = (jobs: readonly RawJob[]): number =>
  new Set(jobs.map((j) => j.externalId)).size;

/**
 * Default completeness rule. A board only counts as complete when there is positive
 * evidence; anything else is `truncated` or `unknown`, and neither may close roles
 * (ADR-0006).
 */
export function defaultCompleteness(result: ListResult): Completeness {
  if (result.reportedTotal !== undefined) {
    // Distinct jobs, not rows: a page that repeats a job stands in for one that went unread.
    return distinctJobs(result.jobs) >= result.reportedTotal ? 'complete' : 'truncated';
  }
  if (result.sawEndMarker === true) return 'complete';
  if (result.sawEndMarker === false) return 'truncated';
  return 'unknown';
}

/** Only a complete fetch may be used to close roles. */
export const mayCloseRoles = (c: Completeness): boolean => c === 'complete';

/** Below this many known open roles a board is too small to judge a drop. */
export const DROP_MIN_OPEN_ROLES = 3;

/**
 * A board that had roles open and now shows none, or fewer than half, more likely served an
 * empty or cut-down page than closed them all at once. The crawl names such boards in its summary; `ingest_board` holds
 * their absences for the first nights (ADR-0006). Unknown `openRoles` means the check is off.
 */
export const isSuspiciousDrop = (openRoles: number | undefined, found: number): boolean =>
  openRoles !== undefined && openRoles >= DROP_MIN_OPEN_ROLES && found * 2 < openRoles;
