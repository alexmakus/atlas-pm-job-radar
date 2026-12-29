import { CA_PROVINCES, US_STATES, matchUsCa } from './location.js';

/** A location ready for `role_locations` (CRAWLER §6). */
export interface ParsedLocation {
  raw: string;
  country: 'US' | 'CA' | null;
  region: string | null;
  city: string | null;
  county_fips: string | null;
  ca_hub: string | null;
  in_philly_metro: boolean;
  is_remote: boolean;
}

/**
 * Municipalities and postal places in the nine Greater Philadelphia counties (PRD §5.2),
 * by state and county FIPS. Employers write postal names ("Conshohocken", "Mt. Laurel"),
 * so this lists those rather than every census place. Matched only together with the state.
 */
const PHILLY: Record<'PA' | 'NJ' | 'DE', Record<string, string>> = {
  PA: {
    '42101': 'philadelphia',
    '42017':
      'bensalem,bristol,buckingham,chalfont,doylestown,fairless hills,feasterville,feasterville-trevose,furlong,holland,ivyland,jamison,langhorne,levittown,morrisville,new britain,new hope,newtown,perkasie,quakertown,richboro,sellersville,southampton,trevose,warminster,warrington,washington crossing,yardley',
    '42029':
      'avondale,berwyn,chester springs,chesterbrook,coatesville,devon,downingtown,exton,frazer,glenmoore,kennett square,lionville,malvern,oxford,paoli,parkesburg,phoenixville,thorndale,tredyffrin,uwchlan,wayne,west chester,west goshen,west grove',
    '42045':
      'aldan,aston,boothwyn,brookhaven,broomall,chadds ford,chester,clifton heights,collingdale,concordville,drexel hill,eddystone,essington,folcroft,folsom,garnet valley,glen mills,haverford,havertown,holmes,lansdowne,lester,marcus hook,media,morton,newtown square,norwood,prospect park,radnor,ridley park,springfield,swarthmore,trainer,upper darby,villanova,wallingford,yeadon',
    '42091':
      'abington,ambler,ardmore,audubon,bala cynwyd,blue bell,bridgeport,bryn mawr,cheltenham,collegeville,colmar,conshohocken,dresher,east norriton,elkins park,flourtown,fort washington,gladwyne,glenside,gwynedd,gwynedd valley,harleysville,hatboro,hatfield,horsham,huntingdon valley,jenkintown,king of prussia,lafayette hill,lansdale,limerick,lower gwynedd,maple glen,merion,montgomeryville,narberth,norristown,north wales,oaks,oreland,plymouth meeting,pottstown,royersford,schwenksville,skippack,souderton,spring house,springhouse,telford,trooper,upper gwynedd,west conshohocken,west point,willow grove,wyncote,wynnewood',
  },
  NJ: {
    '34005':
      'beverly,bordentown,burlington,cinnaminson,delran,evesham,florence,lumberton,maple shade,marlton,medford,moorestown,mount holly,mount laurel,mt laurel,palmyra,riverside,riverton,westampton,willingboro',
    '34007':
      'atco,audubon,bellmawr,berlin,blackwood,camden,cherry hill,clementon,collingswood,gibbsboro,gloucester city,haddon heights,haddonfield,lindenwold,merchantville,pennsauken,runnemede,sicklerville,somerdale,stratford,voorhees,west berlin,winslow',
    '34015':
      'bridgeport,clayton,deptford,glassboro,logan township,mantua,mullica hill,paulsboro,pitman,sewell,swedesboro,thorofare,turnersville,washington township,wenonah,west deptford,williamstown,woodbury',
  },
  DE: {
    '10003':
      'bear,christiana,claymont,delaware city,greenville,hockessin,middletown,new castle,newark,newport,odessa,townsend,wilmington',
  },
};
const PHILLY_BY_PLACE = new Map<string, string>();
for (const [state, counties] of Object.entries(PHILLY)) {
  for (const [fips, places] of Object.entries(counties)) {
    for (const place of places.split(',')) PHILLY_BY_PLACE.set(`${place}|${state}`, fips);
  }
}
const names = (codes: Record<string, string>): Array<[RegExp, string]> =>
  Object.entries(codes)
    // "West Virginia" before "Virginia".
    .sort((a, b) => b[1].length - a[1].length)
    .map(([code, name]) => [new RegExp(`\\b${name}\\b`), code]);
/** The code behind a full state or province name. "Washington, D.C." is not the state. */
const STATE_NAMES = names(US_STATES);
const PROVINCE_NAMES = names({ ...CA_PROVINCES, QC: 'qu[eé]bec' });
/**
 * Cities employers write without a state. Only names with one obvious reading: a bare
 * "Portland", "Columbus", "Arlington", "Wilmington" or "Kansas City" stays without a state.
 */
const CITY_STATES: Array<[RegExp, string]> = (
  [
    ['DC', 'washington,? d\\.?c'],
    ['NY', 'new york|nyc|brooklyn|manhattan'],
    [
      'CA',
      'san francisco|sf|(sf )?bay area|silicon valley|palo alto|mountain view|menlo park|sunnyvale|san jose|redwood city|san mateo|culver city|oakland|los angeles|santa monica|san diego',
    ],
    ['WA', 'seattle|bellevue|redmond'],
    ['TX', 'austin|dallas|houston'],
    ['CO', 'denver|boulder'],
    ['IL', 'chicago'],
    ['MA', 'boston'],
    ['GA', 'atlanta'],
    ['FL', 'miami'],
    ['PA', 'philadelphia|pittsburgh'],
    ['NC', 'raleigh|durham|charlotte'],
    ['TN', 'nashville'],
    ['UT', 'salt lake city|lehi'],
    ['AZ', 'phoenix'],
    ['MI', 'detroit'],
    ['MN', 'minneapolis'],
    ['MD', 'baltimore'],
  ] as const
).map(([code, cities]) => [new RegExp(`\\b(${cities})\\b`), code]);

const CA_CITIES: Array<[RegExp, string]> = [
  [/\bedmonton\b/, 'AB'],
  [/\bwinnipeg\b/, 'MB'],
  [/\bhalifax\b/, 'NS'],
];
const HUB_PROVINCE: Record<string, string> = {
  toronto: 'ON',
  vancouver: 'BC',
  montreal: 'QC',
  ottawa: 'ON',
  waterloo: 'ON',
  calgary: 'AB',
};
const HUBS: Array<[RegExp, string]> = [
  [/\b(toronto|mississauga|markham|brampton|vaughan|oakville|richmond hill)\b/, 'toronto'],
  [/\b(vancouver|burnaby|surrey, (bc|british)|richmond, (bc|british))\b/, 'vancouver'],
  [/\b(montreal|montréal|laval)\b/, 'montreal'],
  [/\b(ottawa|gatineau|kanata)\b/, 'ottawa'],
  [/\b(waterloo|kitchener|cambridge, on)\b/, 'waterloo'],
  [/\bcalgary\b/, 'calgary'],
];
const CANADA =
  /\b(canada|ontario|quebec|québec|british columbia|alberta|manitoba|saskatchewan|nova scotia|new brunswick|newfoundland)\b/;
const CODES = new RegExp(
  `(?:^|[,/(\\-–]\\s*|[a-z.]\\s+(?=[A-Z]{2}\\s*(?:$|[,(])))(${[...Object.keys(US_STATES), ...Object.keys(CA_PROVINCES)].join('|')})(?=\\s*[,()/\\-–]|\\s+\\d{5}\\b|\\s+(?:USA?|United States)\\b|\\s*$)`,
);

export function parseLocation(raw: string): ParsedLocation {
  // "Horsham, PA 19044": the ZIP hides the state code from the matchers.
  const text = raw.trim().replace(/\s+\d{5}(-\d{4})?(?=\s*(,|\(|$))/, '');
  // Names that hold another place's name: Kansas City is mostly in Missouri, and
  // Ontario, California is not in Canada.
  const low = text
    .toLowerCase()
    .replace(/\bkansas city\b/, 'kc')
    .replace(/\bontario(?=, calif)/, '');
  const out: ParsedLocation = {
    raw: raw.trim(),
    country: null,
    region: null,
    city: null,
    county_fips: null,
    ca_hub: null,
    in_philly_metro: false,
    is_remote: /\b(remote|work from home|wfh|anywhere|virtual)\b/.test(low),
  };
  const region = matchUsCa(text);
  if (region === 'other') return out;

  const hub = HUBS.find(([re]) => re.test(low))?.[1];
  const code = CODES.exec(text)?.[1];
  const named = (list: Array<[RegExp, string]>) => list.find(([re]) => re.test(low))?.[1];
  // A code beats a name, so "Kansas City, MO" and "Delaware, OH" read right.
  const province = code
    ? code in CA_PROVINCES
      ? code
      : undefined
    : (named(PROVINCE_NAMES) ?? named(CA_CITIES));
  const state = code
    ? code in US_STATES
      ? code
      : undefined
    : province
      ? undefined
      : hub !== undefined
        ? named(STATE_NAMES)
        : (named(CITY_STATES) ?? named(STATE_NAMES));
  // "Vancouver, WA" and "Ontario, CA" are in the US.
  const canadian = CANADA.test(low) || province !== undefined || (hub !== undefined && !state);
  if (
    canadian &&
    !/\b(united states|usa)\b/.test(low) &&
    !(state && !province && !/canada/.test(low))
  ) {
    out.country = 'CA';
    out.region = province ?? (hub ? (HUB_PROVINCE[hub] ?? null) : null);
    out.ca_hub = hub ?? null;
    return out;
  }
  if (region !== 'us_ca') return out;
  out.country = 'US';
  out.region = state ?? null;

  if (state === 'PA' || state === 'NJ' || state === 'DE') {
    const words = low.replace(/\bmt\.?\s/g, 'mount ').replace(/\bft\.?\s/g, 'fort ');
    // Whole segments only: "New Philadelphia" is not Philadelphia.
    for (const part of words.split(/[,/()|;–]|\s-\s|-(?=[a-z])/).map((p) => p.trim())) {
      const fips =
        PHILLY_BY_PLACE.get(`${part}|${state}`) ??
        PHILLY_BY_PLACE.get(`${part.replace(/ (township|twp|borough|boro)\.?$/, '')}|${state}`) ??
        // "Malvern PA": no comma between the town and the state.
        PHILLY_BY_PLACE.get(`${part.replace(/ (pa|nj|de)$/, '')}|${state}`);
      if (fips) {
        out.city = part
          .replace(/ (pa|nj|de)$/, '')
          .replace(/(^|[\s-])[a-z]/g, (c) => c.toUpperCase());
        out.county_fips = fips;
        out.in_philly_metro = true;
        return out;
      }
    }
  }
  if (/\b(greater philadelphia|philadelphia (metro|area))\b/.test(low)) {
    out.region = 'PA';
    out.in_philly_metro = true;
  }
  return out;
}

/** One ATS string can hold several places: "New York, NY; Remote (US)". */
export function parseLocations(raws: readonly string[]): ParsedLocation[] {
  const parts = raws.flatMap((r) => r.split(/\s*(?:;|\||\n|•|\bor\b)\s*/)).filter((p) => p.trim());
  return [...new Set(parts.map((p) => p.trim()))].flatMap((part) => {
    const one = parseLocation(part);
    // "Remote - US/Canada" is open in both countries.
    const low = part.toLowerCase();
    const both =
      /\bnorth america\b/.test(low) ||
      (/\b(us|usa|u\.s\.?|united states)(\b|(?=\W))/.test(low) && /\bcanada\b/.test(low));
    if (!both || one.country === null || one.region || one.ca_hub) return [one];
    return (['US', 'CA'] as const).map((country) => ({ ...one, country }));
  });
}
