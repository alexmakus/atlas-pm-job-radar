import { describe, expect, it } from 'vitest';
import type { BoardOutcome, BoardResult } from './crawl.js';
import { assess, githubOutputs, healthMarkdown, newTally, record } from './health.js';
import { board } from './test-utils.js';
import type { Board } from './types.js';

const result = (
  platform: Board['platform'],
  outcome: BoardOutcome,
  over: Partial<BoardResult> = {},
): BoardResult => ({
  board: board(platform, 'acme'),
  outcome,
  roles: [],
  items: null,
  total: null,
  durationMs: 0,
  httpStatus: null,
  error: null,
  suspiciousDrop: false,
  ...over,
});

const tallyOf = (counts: Partial<Record<BoardOutcome, number>>, platform: Board['platform']) => {
  const tally = newTally();
  for (const [outcome, n] of Object.entries(counts)) {
    for (let i = 0; i < n; i++) record(tally, result(platform, outcome as BoardOutcome));
  }
  return tally;
};

describe('assess', () => {
  it('counts skipped boards in the rate, and truncated ones as read', () => {
    const h = assess(
      tallyOf({ success_complete: 6, success_truncated: 2, failed: 1, skipped: 1 }, 'lever'),
    );
    expect(h).toMatchObject({
      boards: 10,
      succeeded: 8,
      truncated: 2,
      failed: 1,
      skipped: 1,
      successRate: 0.8,
      closedShare: null,
      healthy: true,
      reasons: [],
    });
  });
  it('keeps a normal night healthy: 18 of 759 boards throttled', () => {
    const h = assess(tallyOf({ success_complete: 735, failed: 6, skipped: 18 }, 'workday'));
    expect(h.healthy).toBe(true);
    expect(h.successRate).toBeCloseTo(735 / 759);
  });
  it('is unhealthy under 80%, whether boards failed or were never reached', () => {
    expect(assess(tallyOf({ success_complete: 79, failed: 21 }, 'lever')).healthy).toBe(false);
    const late = assess(tallyOf({ success_complete: 79, skipped: 21 }, 'lever'));
    expect(late.healthy).toBe(false);
    expect(late.reasons[0]).toMatch(/success rate 79\.0% is under 80\.0%/);
    expect(assess(newTally()).healthy).toBe(false);
  });
  it('is unhealthy when a board could not be stored', () => {
    const tally = tallyOf({ success_complete: 10 }, 'lever');
    tally.writeErrors = 1;
    expect(assess(tally)).toMatchObject({ healthy: false, reasons: [expect.stringMatching(/1/)] });
  });
  it('is unhealthy when more than 20% of the open roles closed in one run', () => {
    const tally = tallyOf({ success_complete: 10 }, 'lever');
    tally.openBefore = 1000;
    tally.closed = 200;
    expect(assess(tally)).toMatchObject({ healthy: true, closedShare: 0.2 });
    tally.closed = 201;
    const h = assess(tally);
    expect(h.healthy).toBe(false);
    expect(h.reasons).toEqual(['201 of 1000 open roles closed (20.1%)']);
  });
  it('does not judge closures without knowing how many roles were open', () => {
    const tally = tallyOf({ success_complete: 10 }, 'lever');
    tally.closed = 500;
    expect(assess(tally)).toMatchObject({ healthy: true, closedShare: null });
    tally.openBefore = 0;
    expect(assess(tally)).toMatchObject({ healthy: true, closedShare: null });
  });
});

describe('what the run reports', () => {
  const tally = newTally();
  for (let i = 0; i < 3; i++) record(tally, result('lever', 'success_complete'));
  record(tally, result('workday', 'success_complete'));
  record(tally, result('workday', 'skipped'));
  record(tally, result('workday', 'failed'));
  record(tally, result('workday', 'success_truncated', { suspiciousDrop: true }));
  tally.closed = 4;
  tally.openBefore = 400;

  it('names suspicious drops and gives each platform its own rate', () => {
    const text = healthMarkdown(tally, assess(tally)).join('\n');
    expect(tally.suspiciousDrops).toEqual(['workday:acme']);
    expect(text).toContain('| Boards read | 5 of 7 (71.4%) |');
    expect(text).toContain('| Truncated (read, but closes nothing) | 1 |');
    expect(text).toContain('| Suspicious drops | 1 |');
    expect(text).toContain('| Roles closed | 4 (1.0% of those open) |');
    expect(text).toContain('| lever | 3 | 3 | 100.0% | 0 | 0 | 0 | 0 |');
    expect(text).toContain('| workday | 4 | 2 | 50.0% | 1 | 1 | 1 | 0 |');
    expect(text).toContain('- `workday:acme`');
    expect(text).toMatch(/^\*\*Unhealthy: success rate 71\.4%/);
  });
  it('writes one name=value line per output', () => {
    expect(githubOutputs(tally, assess(tally)).split('\n')).toEqual([
      'healthy=false',
      'success_rate=71.4',
      'failed=1',
      'skipped=1',
      'truncated=1',
      'closed=4',
      'suspicious_drops=1',
      'write_errors=0',
      'reasons=success rate 71.4% is under 80.0%',
      '',
    ]);
  });
});
