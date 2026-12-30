import { describe, expect, it } from 'vitest';
import { defaultCompleteness, isSuspiciousDrop, mayCloseRoles } from './completeness.js';
import type { RawJob } from './types.js';

const job = (id: string): RawJob => ({
  externalId: id,
  title: 'PM',
  url: 'https://x',
  locations: [],
});

describe('defaultCompleteness', () => {
  it('is complete when the reported total is met', () => {
    expect(defaultCompleteness({ jobs: [job('1'), job('2')], reportedTotal: 2 })).toBe('complete');
  });

  it('is truncated when fewer jobs than reported came back', () => {
    expect(defaultCompleteness({ jobs: [job('1')], reportedTotal: 2 })).toBe('truncated');
  });

  it('counts distinct jobs, so a repeated row does not stand in for a missing one', () => {
    const rows = [job('1'), job('2'), job('2')];
    expect(defaultCompleteness({ jobs: rows, reportedTotal: 3 })).toBe('truncated');
    expect(defaultCompleteness({ jobs: rows, reportedTotal: 2 })).toBe('complete');
  });

  it('uses the end marker when there is no total', () => {
    expect(defaultCompleteness({ jobs: [], sawEndMarker: true })).toBe('complete');
    expect(defaultCompleteness({ jobs: [], sawEndMarker: false })).toBe('truncated');
  });

  it('is unknown without evidence', () => {
    expect(defaultCompleteness({ jobs: [job('1')] })).toBe('unknown');
  });
});

describe('mayCloseRoles (ADR-0006: absence is not evidence)', () => {
  it('only allows closing roles after a complete fetch', () => {
    expect(mayCloseRoles('complete')).toBe(true);
    expect(mayCloseRoles('truncated')).toBe(false);
    expect(mayCloseRoles('unknown')).toBe(false);
  });
});

describe('isSuspiciousDrop', () => {
  it.each([
    [undefined, 0, false],
    [0, 0, false],
    [2, 0, false],
    [3, 0, true],
    [3, 1, true],
    [3, 2, false],
    [10, 4, true],
    [10, 5, false],
    [10, 40, false],
  ])('%s open, %s found → %s', (open, found, drop) => {
    expect(isSuspiciousDrop(open, found)).toBe(drop);
  });
});
