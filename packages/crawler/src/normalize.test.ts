import { describe, expect, it } from 'vitest';
import { normalizeJob, parsePay } from './normalize.js';
import type { RawJob } from './types.js';

const job = (over: Partial<RawJob> = {}): RawJob => ({
  externalId: '1',
  title: 'Product Manager',
  url: 'https://x.test/1',
  locations: ['Malvern, PA'],
  ...over,
});
const pay = (text: string, canadian = false) => {
  const p = parsePay(job(), text, canadian);
  return [p.pay_min, p.pay_max, p.pay_currency];
};

describe('parsePay', () => {
  it.each([
    ['USD 120,000 - 150,000', 'USD'],
    ['120,000 - 150,000 CAD', 'CAD'],
    ['$120,000 USD - $150,000 USD', 'USD'],
    ['$120,000 - $150,000 plus bonus', 'USD'],
    ['$120,000 - $150,000 plus $40,000 to $60,000 bonus', 'USD'],
    ['You close $50,000 to $100,000 deals. Pay: $120,000 - $150,000', 'USD'],
  ])('%s', (text, currency) => {
    expect(pay(text)).toEqual([120_000, 150_000, currency]);
  });

  it('needs a currency sign or name', () => {
    expect(pay('serving 120,000 - 150,000 customers')).toEqual([null, null, null]);
    expect(pay('$75.00 - $95.00 per hour')).toEqual([null, null, null]);
  });
});

describe('normalizeJob locations', () => {
  it('drops roles that are remote somewhere else', () => {
    expect(normalizeJob(job({ locations: ['Remote - EMEA'] }))).toBeNull();
    expect(normalizeJob(job({ locations: ['Remote, Germany'] }))).toBeNull();
    expect(normalizeJob(job({ locations: ['Remote - EMEA', 'Remote'] }))?.locations).toHaveLength(
      1,
    );
  });

  it('keeps a role open in both countries as us_ca', () => {
    const r = normalizeJob(job({ locations: ['Remote - US/Canada'] }));
    expect(r?.remote_scope).toBe('us_ca');
  });
});
