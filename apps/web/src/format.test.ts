import { describe, expect, it } from 'vitest';
import {
  comparisonText,
  countText,
  durationText,
  employmentText,
  excerptText,
  momentText,
  listedText,
  openText,
  payText,
  placeText,
  postedText,
  sinceText,
  whenText,
  withDate,
} from './format.js';
import { role } from './testing.js';

describe('payText', () => {
  it.each([
    [165000, 205000, 'USD', '$165k–205k'],
    [115000, 140500, 'CAD', 'CA$115k–140.5k'],
    [150000, 150000, 'USD', '$150k'],
    [null, 120000, 'USD', 'Up to $120k'],
    [150000, null, 'USD', 'From $150k'],
    [null, null, null, 'Pay not posted'],
  ])('%s to %s %s', (pay_min, pay_max, pay_currency, text) => {
    expect(payText(role(1, { pay_min, pay_max, pay_currency }))).toBe(text);
  });
});

describe('placeText', () => {
  const place = (workplace_type: string, ...raws: string[]) =>
    placeText(
      role(1, {
        workplace_type,
        locations: raws.map((raw) => ({ raw, is_remote: /remote/i.test(raw) })),
      }),
    );

  it('says where and how, once', () => {
    expect(place('onsite', 'Malvern, PA')).toBe('Malvern, PA (on site)');
    expect(place('unknown', 'Austin, TX', 'Denver, CO')).toBe('Austin, TX and 1 more');
    expect(place('remote', 'Remote - US/Canada', 'Remote - US/Canada')).toBe('Remote - US/Canada');
    expect(place('remote', 'Boston, MA')).toBe('Boston, MA (remote)');
    expect(place('remote')).toBe('Location not stated (remote)');
  });
});

describe('listedText', () => {
  const now = new Date(2026, 11, 29, 9);
  const at = (date: Date) => date.toISOString();

  it('counts calendar days', () => {
    const late = at(new Date(2026, 11, 28, 23, 30));
    expect(listedText(role(1, { listed_at: late, employer_posted_at: late }), now)).toBe(
      'Yesterday',
    );
  });

  it('reads a date without a time as that day everywhere', () => {
    const day = '2026-12-29T00:00:00+00:00';
    const changes = { listed_at: day, employer_posted_at: day, posted_at_precision: 'day' };
    expect(listedText(role(1, changes), now)).toBe('Today');
  });

  it('says so when the date is only when we first saw it', () => {
    const listed_at = at(new Date(2026, 11, 26, 9));
    expect(listedText(role(1, { listed_at, employer_posted_at: null }), now)).toBe(
      'Seen 3 days ago',
    );
  });
});

describe('sinceText', () => {
  const now = new Date(2026, 11, 29, 18);
  it.each([
    [new Date(2026, 11, 29, 9, 5), '9:05 AM'],
    [new Date(2026, 11, 28, 23), 'yesterday'],
    [new Date(2026, 11, 25, 12), 'Friday'],
    [new Date(2026, 11, 12, 12), 'Dec 12'],
  ])('%s', (since, text) => {
    expect(sinceText(since.getTime(), now)).toBe(text);
  });
});

it('writes counts', () => {
  expect([countText(1), countText(2344)]).toEqual(['1 role', '2,344 roles']);
});

describe('dates on a role', () => {
  const now = new Date(2026, 11, 29, 18);

  it('gives the date once it is more than a day ago', () => {
    expect(whenText(new Date(2026, 11, 29, 9).toISOString(), false, now)).toBe('Today');
    expect(whenText(new Date(2026, 10, 25, 9).toISOString(), false, now)).toBe(
      '34 days ago (Nov 25)',
    );
    expect(withDate('2025-11-25T00:00:00Z', true, now)).toBe('Nov 25, 2025');
  });

  it.each([
    ['2026-12-28T00:00:00Z', 'day', 'Yesterday'],
    ['2026-11-25T00:00:00Z', 'day', '34 days ago (Nov 25)'],
    ['2026-12-29T00:00:00Z', 'relative', 'Today'],
    ['2026-11-29T00:00:00Z', 'relative', 'About 30 days ago'],
    [null, 'none', 'Date not published by employer'],
  ])('posted %s (%s)', (employer_posted_at, posted_at_precision, text) => {
    expect(postedText({ employer_posted_at, posted_at_precision }, now)).toBe(text);
  });

  it('counts days for a date without a time, also when the employer only gave words', () => {
    const at = '2026-12-29T00:00:00Z';
    const listed = { listed_at: at, employer_posted_at: at, posted_at_precision: 'relative' };
    expect(listedText(role(1, listed), now)).toBe('Today');
  });
});

it('tidies words from the posting', () => {
  expect([0, 1, 112].map(openText)).toEqual(['First day open', 'Open 1 day', 'Open 112 days']);
  expect(['FullTime', 'full-time', 'FULL_TIME', 'Full time'].map(employmentText)).toEqual(
    Array(4).fill('Full time'),
  );
  expect(['', 'Done.', 'He said “go.”', 'Cut of'].map(excerptText)).toEqual([
    '',
    'Done.',
    'He said “go.”',
    'Cut of…',
  ]);
});

it('writes moments and durations', () => {
  const now = new Date(2026, 11, 29, 18, 0);
  expect(momentText(new Date(2026, 11, 29, 15, 34).toISOString(), now)).toBe('Today at 3:34 PM');
  expect(momentText(new Date(2026, 11, 28, 9, 5).toISOString(), now)).toBe('Yesterday at 9:05 AM');
  expect(momentText(new Date(2026, 10, 25, 9, 5).toISOString(), now)).toBe('Nov 25 at 9:05 AM');
  expect([10_000, 48 * 60_000, 60 * 60_000, 125 * 60_000].map(durationText)).toEqual([
    '1 minute',
    '48 minutes',
    '1 h',
    '2 h 5 min',
  ]);
});

describe('comparisonText', () => {
  const compare = (pay_min: number | null, pay_max: number | null, pay_currency = 'USD') =>
    comparisonText(
      { pay_min, pay_max, pay_currency, pay_comparison: { others: 1041, median: 182000 } },
      'Senior',
    );

  it('compares the middle of the range', () => {
    expect(compare(180000, 220000)).toEqual({
      verdict: '$18k above similar roles',
      basis: '1,041 other Senior roles post pay. Their median is $182k',
      compared: 'We compare it with the middle of this range.',
    });
    expect(compare(150000, 180000)?.verdict).toBe('$17k below similar roles');
    expect(compare(170000, 190000)?.verdict).toBe('About the same as similar roles');
  });

  it('uses a single amount as it is, and names Canadian dollars', () => {
    expect(compare(null, 200000)).toMatchObject({
      verdict: '$18k above similar roles',
      compared: 'We compare it with the posted amount.',
    });
    expect(compare(200000, 200000, 'CAD')).toMatchObject({
      verdict: 'CA$18k above similar roles',
      basis: '1,041 other Senior roles post pay in Canadian dollars. Their median is CA$182k',
    });
  });

  it('says nothing without pay or without a comparison', () => {
    expect(compare(null, null)).toBeNull();
    const pay = { pay_min: 1, pay_max: 2, pay_currency: 'USD', pay_comparison: null };
    expect(comparisonText(pay, 'Senior')).toBeNull();
  });
});
