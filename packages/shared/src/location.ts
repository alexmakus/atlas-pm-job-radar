/**
 * Coarse US/Canada location check for raw ATS location strings (PRD §5.2).
 * Returns 'us_ca' when the string clearly points to the US or Canada, 'other' when it
 * clearly points elsewhere, and 'unknown' for bare "Remote", "Anywhere", "Hybrid" etc.
 * Full geo-normalization (counties, hubs) is CRAWLER §6; this is for qualification.
 */
export type RegionMatch = 'us_ca' | 'other' | 'unknown';

export const US_STATES: Record<string, string> = {
  AL: 'alabama',
  AK: 'alaska',
  AZ: 'arizona',
  AR: 'arkansas',
  CA: 'california',
  CO: 'colorado',
  CT: 'connecticut',
  DE: 'delaware',
  FL: 'florida',
  GA: 'georgia',
  HI: 'hawaii',
  ID: 'idaho',
  IL: 'illinois',
  IN: 'indiana',
  IA: 'iowa',
  KS: 'kansas',
  KY: 'kentucky',
  LA: 'louisiana',
  ME: 'maine',
  MD: 'maryland',
  MA: 'massachusetts',
  MI: 'michigan',
  MN: 'minnesota',
  MS: 'mississippi',
  MO: 'missouri',
  MT: 'montana',
  NE: 'nebraska',
  NV: 'nevada',
  NH: 'new hampshire',
  NJ: 'new jersey',
  NM: 'new mexico',
  NY: 'new york',
  NC: 'north carolina',
  ND: 'north dakota',
  OH: 'ohio',
  OK: 'oklahoma',
  OR: 'oregon',
  PA: 'pennsylvania',
  RI: 'rhode island',
  SC: 'south carolina',
  SD: 'south dakota',
  TN: 'tennessee',
  TX: 'texas',
  UT: 'utah',
  VT: 'vermont',
  VA: 'virginia',
  WA: 'washington',
  WV: 'west virginia',
  WI: 'wisconsin',
  WY: 'wyoming',
  DC: 'district of columbia',
};
export const CA_PROVINCES: Record<string, string> = {
  AB: 'alberta',
  BC: 'british columbia',
  MB: 'manitoba',
  NB: 'new brunswick',
  NL: 'newfoundland',
  NS: 'nova scotia',
  ON: 'ontario',
  PE: 'prince edward island',
  QC: 'quebec',
  SK: 'saskatchewan',
  YT: 'yukon',
  NT: 'northwest territories',
  NU: 'nunavut',
};

// Well-known cities that often appear without a state (e.g. "San Francisco", "NYC").
const US_CA_CITIES = [
  'new york',
  'nyc',
  'brooklyn',
  'manhattan',
  'san francisco',
  'sf bay area',
  'bay area',
  'silicon valley',
  'palo alto',
  'mountain view',
  'menlo park',
  'sunnyvale',
  'san jose',
  'redwood city',
  'oakland',
  'los angeles',
  'santa monica',
  'san diego',
  'seattle',
  'bellevue',
  'redmond',
  'portland',
  'austin',
  'dallas',
  'houston',
  'denver',
  'boulder',
  'chicago',
  'boston',
  'cambridge, ma',
  'atlanta',
  'miami',
  'philadelphia',
  'pittsburgh',
  'washington, d.c',
  'washington dc',
  'arlington',
  'raleigh',
  'durham',
  'nashville',
  'salt lake city',
  'lehi',
  'phoenix',
  'detroit',
  'minneapolis',
  'columbus',
  'charlotte',
  'st. louis',
  'kansas city',
  'baltimore',
  'wilmington',
  'toronto',
  'vancouver',
  'montreal',
  'montréal',
  'ottawa',
  'waterloo',
  'kitchener',
  'calgary',
  'edmonton',
];

// Clear non-US/CA signals. Checked only when no US/CA signal is present.
const OTHER = [
  'united kingdom',
  'uk',
  'england',
  'london',
  'ireland',
  'dublin',
  'germany',
  'berlin',
  'munich',
  'france',
  'paris',
  'spain',
  'madrid',
  'barcelona',
  'portugal',
  'lisbon',
  'netherlands',
  'amsterdam',
  'poland',
  'warsaw',
  'sweden',
  'stockholm',
  'denmark',
  'switzerland',
  'zurich',
  'italy',
  'israel',
  'tel aviv',
  'india',
  'bangalore',
  'bengaluru',
  'hyderabad',
  'pune',
  'mumbai',
  'delhi',
  'gurgaon',
  'gurugram',
  'singapore',
  'malaysia',
  'kuala lumpur',
  'indonesia',
  'jakarta',
  'philippines',
  'vietnam',
  'thailand',
  'hong kong',
  'china',
  'shanghai',
  'beijing',
  'japan',
  'tokyo',
  'korea',
  'seoul',
  'taiwan',
  'australia',
  'sydney',
  'melbourne',
  'new zealand',
  'brazil',
  'são paulo',
  'sao paulo',
  'mexico',
  'argentina',
  'colombia',
  'chile',
  'uae',
  'dubai',
  'saudi',
  'south africa',
  'nigeria',
  'kenya',
  'egypt',
  'turkey',
  'istanbul',
  'emea',
  'apac',
  'latam',
  'selangor',
  'petaling jaya',
  'chennai',
  'noida',
  'haifa',
  'herzliya',
  'jerusalem',
  'hamburg',
  'frankfurt',
  'cologne',
  'bogota',
  'bogotá',
  'medellin',
  'medellín',
  'buenos aires',
  'krakow',
  'kraków',
  'bucharest',
  'romania',
  'budapest',
  'hungary',
  'prague',
  'czech',
  'ukraine',
  'kyiv',
  'belgium',
  'brussels',
  'austria',
  'vienna',
  'norway',
  'oslo',
  'finland',
  'helsinki',
  'greece',
  'rio de janeiro',
  'curitiba',
  'cancún',
  'cancun',
  'guadalajara',
  'monterrey',
  'athens',
  'costa rica',
  'pakistan',
  'bangladesh',
  'sri lanka',
  'europe',
  'asia',
];

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = (s: string) => new RegExp(`(^|[^a-z])${escape(s)}([^a-z]|$)`);
const US_CA_WORDS = [
  'united states',
  'usa',
  'u.s.',
  'u.s.a',
  'us',
  'america',
  'north america',
  'canada',
  'canadian',
  ...Object.values(US_STATES),
  ...Object.values(CA_PROVINCES),
  ...US_CA_CITIES,
].map(word);
const OTHER_WORDS = OTHER.map(word);
// "Austin, TX", "Toronto, ON", "Remote - US/CA": code after a comma, dash or slash, or alone.
// "Malvern, PA (Hybrid)" and "Malvern PA" count too.
const CODE = new RegExp(
  `(^|[,/(\\-–]\\s*|[a-z.]\\s+(?=[A-Z]{2}\\s*(?:$|[,(])))(${[...Object.keys(US_STATES), ...Object.keys(CA_PROVINCES)].join('|')})(\\s*[,()/\\-–]|\\s*$)`,
);

/** State codes that are also ISO codes of countries with large tech hubs. */
const COUNTRY_CODES = new Set(['DE', 'IN', 'ID', 'IL', 'CO', 'AR']);
const NAMES_US_CA = /\b(usa?|united states|canada)\b/;

export function matchUsCa(raw: string): RegionMatch {
  const original = raw.trim();
  if (!original) return 'unknown';
  // The country, not the state.
  if (/\b(tbilisi|batumi)\b/i.test(original)) return 'other';
  if (/\bnon-us\b|\boutside (of )?the us\b/i.test(original)) return 'other';
  if (/\b(south|central|latin) america\b/i.test(original) && !/\bnorth\b/i.test(original))
    return 'other';
  const code = CODE.exec(original)?.[2];
  // "Jakarta, ID" or "Berlin, DE": these state codes are also country codes, so a
  // foreign place name next to one means the country.
  const lower = original.toLowerCase();
  const foreign =
    code !== undefined && COUNTRY_CODES.has(code) && OTHER_WORDS.some((re) => re.test(lower));
  if (foreign && !NAMES_US_CA.test(lower)) return 'other';
  if (code !== undefined) return 'us_ca';
  const s = original.toLowerCase();
  // "Georgia" (country) and "Washington" are ambiguous; state lists win, which is fine here.
  if (US_CA_WORDS.some((re) => re.test(s))) return 'us_ca';
  if (OTHER_WORDS.some((re) => re.test(s))) return 'other';
  return 'unknown';
}

/** A role counts for US/CA if any of its locations does. */
export function rolesRegion(locations: readonly string[]): RegionMatch {
  const matches = locations.map(matchUsCa);
  if (matches.includes('us_ca')) return 'us_ca';
  if (matches.length > 0 && matches.every((m) => m === 'other')) return 'other';
  return 'unknown';
}
