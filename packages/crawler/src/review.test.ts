import { describe, expect, it } from 'vitest';
import { reviewRecord } from './review.js';
import type { Board, RawJob } from './types.js';

const board: Board = { id: 1, companyId: 0, platform: 'lever', token: 'acme' };
const job = (over: Partial<RawJob>): RawJob => ({
  externalId: '1',
  title: 'Product Manager',
  url: 'https://x.test/1',
  locations: ['Malvern, PA'],
  ...over,
});

describe('reviewRecord', () => {
  it('keeps every product title, in scope or not, and skips the rest', () => {
    expect(reviewRecord(board, 'acme', job({}))?.company).toBe('acme');
    expect(reviewRecord(board, 'acme', job({ title: 'Product Designer' }))).not.toBeNull();
    expect(reviewRecord(board, 'acme', job({ title: 'Sr PM, Growth' }))).not.toBeNull();
    expect(reviewRecord(board, 'acme', job({ title: 'Production Engineer' }))).toBeNull();
  });

  it('keeps an excerpt and pay snippets, not the full description', () => {
    const filler = 'word '.repeat(2000);
    const r = reviewRecord(
      board,
      'acme',
      job({ descriptionHtml: `<p>${filler}</p><p>Pay: $120,000 - $150,000</p>${filler}` }),
    );
    expect(r?.excerpt).toHaveLength(700);
    expect(r?.payText).toHaveLength(1);
    expect(r?.payText[0]).toContain('$120,000 - $150,000');
    expect(r?.payText[0]?.length).toBeLessThanOrEqual(240);
  });
});
