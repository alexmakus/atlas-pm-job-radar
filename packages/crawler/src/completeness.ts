import type { Completeness, ListResult } from './types.js';

/**
 * Default completeness rule. A board only counts as complete when there is positive
 * evidence; anything else is `truncated` or `unknown`, and neither may close roles
 * (ADR-0006).
 */
export function defaultCompleteness(result: ListResult): Completeness {
  if (result.reportedTotal !== undefined) {
    return result.jobs.length >= result.reportedTotal ? 'complete' : 'truncated';
  }
  if (result.sawEndMarker === true) return 'complete';
  if (result.sawEndMarker === false) return 'truncated';
  return 'unknown';
}

/** Only a complete fetch may be used to close roles. */
export const mayCloseRoles = (c: Completeness): boolean => c === 'complete';
