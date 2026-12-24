import { matchUsCa } from './location.js';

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
/** The state behind a full state name, for the three states the regional view needs. */
const STATE_NAMES: Array<[RegExp, 'PA' | 'NJ' | 'DE']> = [
  [/\bpennsylvania\b/, 'PA'],
  [/\bnew jersey\b/, 'NJ'],
  [/\bdelaware\b/, 'DE'],
];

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
const PROVINCE = /(?:^|[,/(\-–]\s*)(AB|BC|MB|NB|NL|NS|ON|QC|SK)(?=\s*[,)/\-–]|\s*$)/;
const STATE =
  /(?:^|[,/(\-–]\s*)(A[LKZR]|C[AOT]|D[EC]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ADEINOST]|N[CDEHJMVY]|O[HKR]|PA|RI|S[CD]|T[NX]|UT|V[AT]|W[AIVY])(?=\s*[,)/\-–]|\s+\d{5}\b|\s*$)/;

export function parseLocation(raw: string): ParsedLocation {
  // "Horsham, PA 19044": the ZIP hides the state code from the matchers.
  const text = raw.trim().replace(/\s+\d{5}(-\d{4})?(?=\s*(,|$))/, '');
  const low = text.toLowerCase();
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
  const province = PROVINCE.exec(text)?.[1];
  const state = STATE.exec(text)?.[1] ?? STATE_NAMES.find(([re]) => re.test(low))?.[1];
  // "Vancouver, WA" and "Ontario, CA" are in the US.
  const canadian = CANADA.test(low) || province !== undefined || (hub !== undefined && !state);
  if (
    canadian &&
    !/\b(united states|usa)\b/.test(low) &&
    !(state && !province && !/canada/.test(low))
  ) {
    out.country = 'CA';
    out.region = province ?? null;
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
      const fips = PHILLY_BY_PLACE.get(`${part}|${state}`);
      if (fips) {
        out.city = part.replace(/(^|[\s-])[a-z]/g, (c) => c.toUpperCase());
        out.county_fips = fips;
        out.in_philly_metro = true;
        return out;
      }
    }
  } else if (/\b(greater philadelphia|philadelphia (metro|area))\b/.test(low)) {
    out.region = 'PA';
    out.in_philly_metro = true;
  } else if (/^philadelphia\b/.test(low) && !state) {
    Object.assign(out, {
      region: 'PA',
      city: 'Philadelphia',
      county_fips: '42101',
      in_philly_metro: true,
    });
  }
  return out;
}

/** One ATS string can hold several places: "New York, NY; Remote (US)". */
export function parseLocations(raws: readonly string[]): ParsedLocation[] {
  const parts = raws.flatMap((r) => r.split(/\s*(?:;|\||\n|•|\bor\b)\s*/)).filter((p) => p.trim());
  return [...new Set(parts.map((p) => p.trim()))].map(parseLocation);
}
