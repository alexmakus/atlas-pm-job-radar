import { CA_PROVINCES, US_STATES } from './location.js';
import type { Family, Level, WorkplaceType } from './taxonomy.js';

export const SORTS = ['newest', 'relevance', 'pay'] as const;
export type Sort = (typeof SORTS)[number];

export const isSort = (v: unknown): v is Sort => (SORTS as readonly unknown[]).includes(v);

/**
 * The filters `search_roles` accepts, as far as the app uses them. It rejects any other name.
 * Values inside a list are alternatives; separate filters must all match.
 */
export interface RoleFilters {
  q?: string;
  sort?: Sort;
  /** Values from PLACES. */
  region?: string[];
  workplace?: WorkplaceType[];
  level?: Level[];
  family?: Family[];
  /** Company slugs. */
  company?: string[];
  /** In the posting's own currency. The top of the posted range has to reach it. */
  pay_min?: number;
  /** With pay_min, also keep roles that post no pay. */
  include_unknown_pay?: boolean;
  posted_within_days?: number;
  hide_ghost?: boolean;
  /** ISO time: only roles we first saw since then. */
  first_seen_since?: string;
}

/** What `search_roles` sorts by when no sort is given. */
export const defaultSort = (q: string | undefined): Sort => (q ? 'relevance' : 'newest');

export const LEVEL_LABELS: Record<Level, string> = {
  apm: 'Associate PM',
  pm: 'PM',
  senior: 'Senior',
  lead_principal_staff: 'Lead, Principal or Staff',
  group_manager: 'Group PM',
  director: 'Director',
  senior_director: 'Senior Director',
  vp: 'VP',
  head_cpo: 'Head of Product or CPO',
};

export const FAMILY_LABELS: Record<Family, string> = {
  pm: 'Product manager',
  po: 'Product owner',
  tpm: 'Technical product manager',
  leadership: 'Product leadership',
};

export const WORKPLACE_LABELS: Record<WorkplaceType, string> = {
  remote: 'Remote',
  hybrid: 'Hybrid',
  onsite: 'On site',
  unknown: 'Not stated',
};

export const PAY_FLOORS = [100, 125, 150, 175, 200, 225, 250, 275, 300, 325].map((k) => k * 1000);

/** Days, and how the filter says it. */
export const POSTED_WITHIN: Record<number, string> = {
  1: 'Past day',
  3: 'Past 3 days',
  7: 'Past week',
  14: 'Past 2 weeks',
  30: 'Past month',
};

export interface Option {
  value: string;
  label: string;
}

// Names that are also a city's.
const STATE_LABELS: Record<string, string> = {
  NY: 'New York State',
  WA: 'Washington State',
  DC: 'Washington, DC',
};

const regions: Option[] = Object.entries({ ...US_STATES, ...CA_PROVINCES })
  .map(([value, name]) => ({
    value,
    label: STATE_LABELS[value] ?? name.replace(/\b[a-z]/g, (c) => c.toUpperCase()),
  }))
  .sort((a, b) => a.label.localeCompare(b.label));

/** Every place the database can filter by: the values of `region`. */
export const PLACES: Option[] = [
  { value: 'philly', label: 'Greater Philadelphia' },
  { value: 'philly_remote', label: 'Philadelphia employers, remote' },
  { value: 'toronto', label: 'Toronto area' },
  { value: 'vancouver', label: 'Vancouver area' },
  { value: 'montreal', label: 'Montreal area' },
  { value: 'ottawa', label: 'Ottawa area' },
  { value: 'waterloo', label: 'Kitchener-Waterloo area' },
  { value: 'calgary', label: 'Calgary area' },
  ...regions,
];
