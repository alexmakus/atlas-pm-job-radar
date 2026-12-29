/** Normalized role levels (PRD §5.1). */
export const LEVELS = [
  'apm',
  'pm',
  'senior',
  'lead_principal_staff',
  'group_manager',
  'director',
  'senior_director',
  'vp',
  'head_cpo',
] as const;
export type Level = (typeof LEVELS)[number];

/** Job families in scope (PRD §5.1). */
export const FAMILIES = ['pm', 'po', 'tpm', 'leadership'] as const;
export type Family = (typeof FAMILIES)[number];

export const WORKPLACE_TYPES = ['remote', 'hybrid', 'onsite', 'unknown'] as const;
export type WorkplaceType = (typeof WORKPLACE_TYPES)[number];

/** ATS platforms (DATA_MODEL `boards.platform`); `custom:*` is allowed separately. */
export const PLATFORMS = [
  'greenhouse',
  'lever',
  'ashby',
  'workday',
  'oracle',
  'smartrecruiters',
  'icims',
  'successfactors',
  'eightfold',
  'phenom',
  'radancy',
  'bamboohr',
  'jobvite',
  'rippling',
] as const;
export type KnownPlatform = (typeof PLATFORMS)[number];
export type Platform = KnownPlatform | `custom:${string}`;

const has = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);

export const isLevel = (v: string): v is Level => has(LEVELS, v);
export const isFamily = (v: string): v is Family => has(FAMILIES, v);
export const isPlatform = (v: string): v is Platform =>
  has(PLATFORMS, v) || /^custom:[a-z0-9-]+$/.test(v);

/** Counties in the Greater Philadelphia view (PRD §5.2), keyed by state. */
export const PHILLY_METRO_COUNTIES = {
  PA: ['Philadelphia', 'Bucks', 'Chester', 'Delaware', 'Montgomery'],
  NJ: ['Burlington', 'Camden', 'Gloucester'],
  DE: ['New Castle'],
} as const satisfies Record<string, readonly string[]>;

/** The same counties by FIPS code, as stored with each location. */
export const COUNTY_NAMES: Record<string, string> = {
  '42101': 'Philadelphia',
  '42017': 'Bucks',
  '42029': 'Chester',
  '42045': 'Delaware',
  '42091': 'Montgomery',
  '34005': 'Burlington',
  '34007': 'Camden',
  '34015': 'Gloucester',
  '10003': 'New Castle',
};
