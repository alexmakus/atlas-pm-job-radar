import { describe, expect, it } from 'vitest';
import { matchUsCa, rolesRegion } from './location.js';

describe('matchUsCa', () => {
  it.each([
    'Austin, TX',
    'New York, NY',
    'San Francisco',
    'NYC',
    'Remote - US',
    'Remote (US)',
    'Remote, United States',
    'United States',
    'USA',
    'Toronto, ON',
    'Vancouver, British Columbia',
    'Remote - Canada',
    'Philadelphia, Pennsylvania',
    'Conshohocken, PA',
    'North America',
    'Seattle or Remote',
    'Boise, ID',
    'Wilmington, DE',
    'Athens, GA',
    'US-PA-Philadelphia',
  ])('%s is US/CA', (loc) => expect(matchUsCa(loc)).toBe('us_ca'));

  it.each([
    'London, UK',
    'Kuala Lumpur, Malaysia',
    'Bengaluru',
    'Singapore',
    'Berlin, Germany',
    'Remote - EMEA',
    'São Paulo',
    'Dubai',
    'Jakarta, ID',
    'Berlin, DE',
    'Tel Aviv, IL',
    'Bengaluru, KA, IN',
  ])('%s is elsewhere', (loc) => expect(matchUsCa(loc)).toBe('other'));

  it.each(['Remote', 'Anywhere', 'Hybrid', '', 'HQ'])('%s is unknown', (loc) =>
    expect(matchUsCa(loc)).toBe('unknown'),
  );

  it('does not read words that merely contain a code as a state', () => {
    expect(matchUsCa('Campus')).toBe('unknown');
    expect(matchUsCa('Paris, France')).toBe('other');
  });
});

describe('rolesRegion', () => {
  it('counts a role for US/CA if any location is US/CA', () => {
    expect(rolesRegion(['London, UK', 'New York, NY'])).toBe('us_ca');
    expect(rolesRegion(['London, UK', 'Berlin'])).toBe('other');
    expect(rolesRegion(['Remote'])).toBe('unknown');
    expect(rolesRegion([])).toBe('unknown');
  });
});
