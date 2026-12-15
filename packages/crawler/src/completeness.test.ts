import { describe, expect, it } from 'vitest';
import { defaultCompleteness, mayCloseRoles } from './completeness.js';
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
