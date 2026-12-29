import { describe, expect, it } from 'vitest';
import { parseLocation, parseLocations } from './places.js';

describe('parseLocation: Greater Philadelphia', () => {
  it.each([
    ['Philadelphia, PA', '42101'],
    ['Philadelphia', '42101'],
    ['Malvern, Pennsylvania', '42029'],
    ['Conshohocken, PA, United States', '42091'],
    ['Horsham, PA 19044', '42091'],
    ['US-PA-Philadelphia', '42101'],
    ['Mt. Laurel, NJ', '34005'],
    ['Wilmington, DE', '10003'],
    ['Newark, Delaware', '10003'],
    ['Camden, NJ', '34007'],
  ])('%s is in the metro', (raw, fips) =>
    expect(parseLocation(raw)).toMatchObject({
      in_philly_metro: true,
      county_fips: fips,
      country: 'US',
    }),
  );
  it.each([
    'Newark, NJ',
    'Wilmington, NC',
    'New Philadelphia, OH',
    'Pittsburgh, PA',
    'Springfield, IL',
    'Remote - US',
  ])('%s is not', (raw) =>
    expect(parseLocation(raw)).toMatchObject({ in_philly_metro: false, country: 'US' }),
  );
});

describe('parseLocation: countries', () => {
  it.each([
    ['Toronto, ON', 'CA', 'toronto'],
    ['Remote - Canada', 'CA', null],
    ['Vancouver, British Columbia', 'CA', 'vancouver'],
    ['Vancouver, WA', 'US', null],
    ['Ontario, CA', 'US', null],
    ['San Francisco', 'US', null],
    ['London, UK', null, null],
    ['Berlin, DE', null, null],
    ['Remote', null, null],
  ])('%s → %s', (raw, country, ca_hub) =>
    expect(parseLocation(raw)).toMatchObject({ country, ca_hub }),
  );
});

it('splits several places and spots remote', () => {
  const l = parseLocations(['New York, NY; Remote (US)', 'New York, NY']);
  expect(l.map((x) => [x.raw, x.is_remote])).toEqual([
    ['New York, NY', false],
    ['Remote (US)', true],
  ]);
});

it.each([
  // State from a full name, a well-known city, or a code without the usual comma
  ['Austin, Texas, United States', 'US', 'TX', false],
  ['Charleston, West Virginia', 'US', 'WV', false],
  ['NYC', 'US', 'NY', false],
  ['Seattle', 'US', 'WA', false],
  ['Washington, D.C.', 'US', 'DC', false],
  ['Toronto, Ontario', 'CA', 'ON', false],
  ['Vancouver, Washington', 'US', 'WA', false],
  ['Ontario, California', 'US', 'CA', false],
  ['Kansas City, MO', 'US', 'MO', false],
  ['Kansas City', 'US', null, false],
  ['Portland', 'US', null, false],
  ['Conshohocken, PA (Hybrid)', 'US', 'PA', true],
  ['Horsham PA 19044', 'US', 'PA', true],
  ['Philadelphia PA', 'US', 'PA', true],
  ['Mount Laurel Township, NJ', 'US', 'NJ', true],
  ['San Mateo, CA United States', 'US', 'CA', false],
  ['Canada - Toronto', 'CA', 'ON', false],
  ['Edmonton', 'CA', 'AB', false],
  ['South & Central America', null, null, false],
  ['Remote (non-US)', null, null, false],
  ['Guadalajara - Remote', null, null, false],
  ['Tbilisi, Georgia', null, null, false],
  ['Bangalore IN', null, null, false],
])('places %s', (raw, country, region, philly) => {
  expect(parseLocation(raw)).toMatchObject({ country, region, in_philly_metro: philly });
});

it('opens "US/Canada" roles in both countries', () => {
  expect(parseLocations(['Remote - US/Canada']).map((l) => l.country)).toEqual(['US', 'CA']);
  expect(parseLocations(['Remote, North America']).map((l) => l.country)).toEqual(['US', 'CA']);
  expect(parseLocations(['Toronto, Canada']).map((l) => l.country)).toEqual(['CA']);
});
