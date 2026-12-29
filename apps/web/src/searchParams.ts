import {
  defaultSort,
  FAMILIES,
  isSort,
  LEVELS,
  PAY_FLOORS,
  PLACES,
  POSTED_WITHIN,
  WORKPLACE_TYPES,
  type Family,
  type Level,
  type RoleFilters,
  type Sort,
  type WorkplaceType,
} from '@radar/shared';

/** What the address of the results page can hold. */
export interface SearchParams {
  q?: string | undefined;
  sort?: Sort | undefined;
  /** Only roles that are new since the member's last visit. */
  new?: '1' | undefined;
  where?: string[] | undefined;
  workplace?: WorkplaceType[] | undefined;
  level?: Level[] | undefined;
  /** Role type. */
  type?: Family[] | undefined;
  company?: string[] | undefined;
  pay?: number | undefined;
  /** Leaves out roles that post no pay. Only together with `pay`. */
  nopay?: 'hide' | undefined;
  /** Posted within this many days. */
  posted?: number | undefined;
  ghosts?: 'hide' | undefined;
}

/** What "Clear all" takes out of the address. The keywords, sort and "New" switch stay. */
export const NO_FILTERS = {
  where: undefined,
  workplace: undefined,
  level: undefined,
  type: undefined,
  company: undefined,
  pay: undefined,
  nopay: undefined,
  posted: undefined,
  ghosts: undefined,
} satisfies SearchParams;

const PLACE_VALUES = PLACES.map((place) => place.value);
const POSTED_DAYS = Object.keys(POSTED_WITHIN).map(Number);
const MAX_COMPANIES = 50;

/** A list is text with commas in the address, and a list once it has been read. */
const items = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];

/** The allowed values that are present, always in the same order. */
function pick<T>(allowed: readonly T[], value: unknown): T[] | undefined {
  const given = items(value);
  const found = allowed.filter((option) => given.includes(option));
  return found.length ? found : undefined;
}

function pickNumber(allowed: readonly number[], value: unknown): number | undefined {
  return allowed.find((option) => String(option) === String(value));
}

function readCompanies(value: unknown): string[] | undefined {
  const slugs = items(value).filter(
    (slug): slug is string => typeof slug === 'string' && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug),
  );
  return slugs.length ? [...new Set(slugs)].slice(0, MAX_COMPANIES) : undefined;
}

/**
 * Keeps only what `search_roles` accepts. A dropped value has to be present as undefined,
 * because the router lays this over the raw address, which would otherwise show through.
 */
export function readSearchParams(raw: Record<string, unknown>): SearchParams {
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 200) : '';
  const sort = isSort(raw.sort) ? raw.sort : undefined;
  // Best match needs words to match.
  const keepSort = sort !== defaultSort(q) && (q || sort !== 'relevance');
  const pay = pickNumber(PAY_FLOORS, raw.pay);
  return {
    q: q || undefined,
    sort: keepSort ? sort : undefined,
    new: raw.new === '1' ? '1' : undefined,
    where: pick(PLACE_VALUES, raw.where),
    workplace: pick(WORKPLACE_TYPES, raw.workplace),
    level: pick(LEVELS, raw.level),
    type: pick(FAMILIES, raw.type),
    company: readCompanies(raw.company),
    pay,
    nopay: pay && raw.nopay === 'hide' ? 'hide' : undefined,
    posted: pickNumber(POSTED_DAYS, raw.posted),
    ghosts: raw.ghosts === 'hide' ? 'hide' : undefined,
  };
}

export function toFilters(params: SearchParams, since: number | null): RoleFilters {
  return {
    ...(params.q && { q: params.q }),
    ...(params.sort && { sort: params.sort }),
    ...(params.new && since !== null && { first_seen_since: new Date(since).toISOString() }),
    ...(params.where && { region: params.where }),
    ...(params.workplace && { workplace: params.workplace }),
    ...(params.level && { level: params.level }),
    ...(params.type && { family: params.type }),
    ...(params.company && { company: params.company }),
    ...(params.pay && { pay_min: params.pay, include_unknown_pay: !params.nopay }),
    ...(params.posted && { posted_within_days: params.posted }),
    ...(params.ghosts && { hide_ghost: true }),
  };
}

/** The same search for roles that don't state a workplace, or null when none are left out. */
export function unstatedFilters(filters: RoleFilters): RoleFilters | null {
  if (!filters.workplace || filters.workplace.includes('unknown')) return null;
  return { ...filters, workplace: ['unknown'] };
}
