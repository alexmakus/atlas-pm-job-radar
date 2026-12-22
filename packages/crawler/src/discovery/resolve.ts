import type { Industry } from '../registry.js';
import { adapters } from '../adapters/index.js';
import { decodeEntities, textOf } from '../html.js';
import type { FetchCtx } from '../types.js';
import type { Platform } from '@radar/shared';

/** One employer from `data/seeds/*.csv`: a name and website, no job board yet. */
export interface Seed {
  name: string;
  website: string;
  industry?: Industry;
  philly: boolean;
  /** Other identifiers the employer uses on job boards (e.g. a former name). */
  aliases: string[];
  careersUrl?: string;
}

export interface BoardRef {
  platform: string;
  token: string;
}

export interface Resolution {
  seed: Seed;
  boards: BoardRef[];
  method: 'careers_page' | 'identifier' | 'none';
  /** ATS hosts seen on the careers pages that we can't read (yet). */
  otherAts: string[];
  pagesRead: number;
}

/** Public ATS identifier lists by platform, used only to look up a seed's own name. */
export type IdentifierLists = Partial<Record<string, readonly string[]>>;

export function seedsFromRows(rows: Array<Record<string, string>>): Seed[] {
  return rows
    .filter((r) => r.name && r.website)
    .map((r) => {
      const seed: Seed = {
        name: r.name ?? '',
        website: r.website ?? '',
        philly: r.philly === 'yes',
        aliases: (r.aliases ?? '').split(';').filter(Boolean),
      };
      if (r.industry) seed.industry = r.industry as Industry;
      if (r.careers_url) seed.careersUrl = r.careers_url;
      return seed;
    });
}

const NOT_TOKENS = new Set(['embed', 'v1', 'api', 'js', 'jobs', 'job', 'www', 'search', 'assets']);
/** Career sites that aren't the public one. */
const SIDE_SITE =
  /intern(al|s|ship)?(?![a-z]*ational)|universit|campus|student|early|grad|contract|contingent|referral|nonpublic|non-?workday|restricted|retail|store|faculty|alumni|test|apprentic|military/i;

/** Find job-board references in a page's HTML (links, embeds and inline JSON). */
export function extractBoards(html: string): { boards: BoardRef[]; otherAts: string[] } {
  let s = decodeEntities(html)
    .replace(/\\u002[fF]/g, '/')
    .replace(/\\\//g, '/');
  s = s.replace(/%2F/gi, '/').replace(/%3A/gi, ':').replace(/%3F/gi, '?').replace(/%3D/gi, '=');
  const found = new Map<string, BoardRef>();
  const add = (platform: string, token: string | undefined) => {
    if (!token || NOT_TOKENS.has(token.toLowerCase())) return;
    found.set(`${platform}:${token.toLowerCase()}`, { platform, token });
  };
  const each = (re: RegExp, fn: (m: RegExpMatchArray) => void) => {
    for (const m of s.matchAll(re)) fn(m);
  };
  each(
    /(?:boards|job-boards)\.greenhouse\.io\/(?:embed\/job_(?:board|app)[^"'\s]*?[?&]for=)?([a-z0-9_-]+)/gi,
    (m) => add('greenhouse', m[1]?.toLowerCase()),
  );
  each(/boards-api\.greenhouse\.io\/v1\/boards\/([a-z0-9_-]+)/gi, (m) =>
    add('greenhouse', m[1]?.toLowerCase()),
  );
  each(/(?:jobs\.lever\.co|api\.lever\.co\/v0\/postings)\/([a-z0-9._-]+)/gi, (m) =>
    add('lever', m[1]),
  );
  each(/jobs\.ashbyhq\.com\/([a-z0-9._%-]+)/gi, (m) => add('ashby', decodeURIComponentSafe(m[1])));
  each(
    /([a-z0-9_-]+)\.(wd\d+)\.myworkdayjobs\.com\/(?:wday\/cxs\/[a-z0-9_-]+\/)?(?:[a-z]{2}-[A-Z]{2}\/)?([a-z0-9_-]+)/gi,
    (m) => {
      if (m[3] && !/^wday$/i.test(m[3]) && !SIDE_SITE.test(m[3])) {
        add('workday', `${m[1]?.toLowerCase()}|${m[2]?.toLowerCase()}|${m[3]}`);
      }
    },
  );
  each(
    /(wd\d+)\.myworkdaysite\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?recruiting\/([a-z0-9_-]+)\/([a-z0-9_-]+)/gi,
    (m) => {
      if (m[3] && !SIDE_SITE.test(m[3])) {
        add('workday', `${m[2]?.toLowerCase()}|${m[1]?.toLowerCase()}|${m[3]}`);
      }
    },
  );
  each(
    /([a-z0-9-]+(?:\.[a-z0-9-]+)*\.oraclecloud\.com)\/hcmUI\/CandidateExperience\/(?:[a-z-]+\/)?sites\/([a-z0-9_-]+)/gi,
    (m) => add('oracle', `${m[1]?.toLowerCase()}|${m[2]}`),
  );
  each(/(?:careers|jobs)\.smartrecruiters\.com\/([a-z0-9_-]+)/gi, (m) =>
    add('smartrecruiters', m[1]),
  );
  each(/([a-z0-9-]+)\.icims\.com/gi, (m) => {
    const t = m[1]?.toLowerCase();
    if (t && /career|job|homeoffice|external/.test(t) && !SIDE_SITE.test(t)) add('icims', t);
  });
  each(/ats\.rippling\.com\/(?:[a-z]{2}-[A-Z]{2}\/)?([a-z0-9_-]+)/g, (m) => add('rippling', m[1]));
  each(/([a-z0-9-]+)\.bamboohr\.com/gi, (m) => {
    const t = m[1]?.toLowerCase();
    if (t && !['documentation', 'resources', 'help', 'app', 'partners'].includes(t))
      add('bamboohr', t);
  });
  const others: Array<[RegExp, string]> = [
    [/jobvite\.com/i, 'jobvite'],
    [/apply\.workable\.com|\.workable\.com/i, 'workable'],
    [/successfactors\.(com|eu)|jobs\.hr\.cloud\.sap|rmkcdn/i, 'successfactors'],
    [/eightfold\.ai/i, 'eightfold'],
    [/phenompeople\.com|phenom\.com\/.*careers|cdn\.phenom/i, 'phenom'],
    [/radancy|talentbrew|tbcdn/i, 'radancy'],
    [/avature\.net/i, 'avature'],
    [/paylocity\.com\/recruiting/i, 'paylocity'],
    [/ultipro\.com|recruiting\.ukg/i, 'ukg'],
    [/dayforcehcm\.com/i, 'dayforce'],
    [/taleo\.net/i, 'taleo'],
    [/workforcenow\.adp|myjobs\.adp/i, 'adp'],
    [/teamtailor\.com/i, 'teamtailor'],
    [/jobs\.gem\.com/i, 'gem'],
    [/breezy\.hr/i, 'breezy'],
    [/recruitee\.com/i, 'recruitee'],
    [/comeet\.co/i, 'comeet'],
    [/pinpointhq\.com/i, 'pinpoint'],
  ];
  return {
    boards: [...found.values()],
    otherAts: others.filter(([re]) => re.test(s)).map(([, n]) => n),
  };
}

function decodeURIComponentSafe(s: string | undefined): string | undefined {
  try {
    return s === undefined ? undefined : decodeURIComponent(s);
  } catch {
    return s;
  }
}

/** Links on the page that look like they lead to the job list. */
export function careerLinks(html: string, pageUrl: string, site: string): string[] {
  const out: string[] = [];
  for (const m of html.matchAll(/<a\b[^>]*href=["']([^"'#]+)["'][^>]*>([\s\S]{0,300}?)<\/a>/gi)) {
    const href = decodeEntities(m[1] ?? '');
    const label = textOf(m[2] ?? '');
    if (!/career|jobs?\b|join|opening|position|opportunit|vacanc/i.test(`${href} ${label}`))
      continue;
    let url: URL;
    try {
      url = new URL(href, pageUrl);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    if (url.hostname !== site && !url.hostname.endsWith(`.${site}`)) continue;
    if (/\.(pdf|png|jpe?g|svg|mp4)$/i.test(url.pathname)) continue;
    // Job lists first, culture pages last.
    const text = `${href} ${label}`;
    const u = url.toString();
    if (/search|openings?|open-|positions?|all-jobs|view.*jobs|jobs/i.test(text)) out.unshift(u);
    else out.push(u);
  }
  return [...new Set(out)];
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Tokens the seed could plausibly use: aliases, the name, and the domain label. */
export function tokenGuesses(seed: Seed): string[] {
  const label = seed.website.split('.')[0] ?? '';
  return [...new Set([...seed.aliases, norm(seed.name), label].map((t) => t.toLowerCase()))].filter(
    (t) => t.length > 1,
  );
}

function fromIdentifiers(seed: Seed, lists: IdentifierLists): BoardRef[] {
  const guesses = new Set(tokenGuesses(seed).map(norm));
  const refs: BoardRef[] = [];
  for (const [platform, ids] of Object.entries(lists)) {
    for (const id of ids ?? []) {
      if (platform === 'workday') {
        const [tenant = '', , site = ''] = id.split('|');
        if (guesses.has(norm(tenant)) && !SIDE_SITE.test(site)) refs.push({ platform, token: id });
      } else if (platform === 'icims') {
        const bare = norm(id.replace(/^(careers?|jobs?)-|-(careers?|jobs?)$/g, ''));
        if (guesses.has(bare))
          refs.push({ platform, token: id.includes('-') ? id : `careers-${id}` });
      } else if (guesses.has(norm(id))) refs.push({ platform, token: id });
    }
  }
  // The three open APIs are cheap to probe directly.
  for (const guess of tokenGuesses(seed).slice(0, 3)) {
    for (const platform of ['greenhouse', 'lever', 'ashby']) {
      if (!refs.some((r) => r.platform === platform && r.token.toLowerCase() === guess)) {
        refs.push({ platform, token: guess });
      }
    }
  }
  return refs;
}

/**
 * A guessed board only counts when the board itself names the employer: the
 * Greenhouse board name, or the employer's name in the postings.
 */
export async function boardNamesEmployer(
  ref: BoardRef,
  seed: Seed,
  ctx: FetchCtx,
): Promise<boolean> {
  const adapter = adapters[ref.platform];
  if (!adapter) return false;
  try {
    const board = {
      id: 0,
      companyId: 0,
      platform: ref.platform as Platform,
      token: ref.token,
      sampleLimit: 20,
    };
    const result = await adapter.fetchBoard(board, ctx);
    if (result.jobs.length === 0) return false;
    const want = norm(seed.name);
    const got = norm(result.boardName ?? '');
    if (got)
      return got === want || (want.length > 4 && (got.startsWith(want) || want.startsWith(got)));
    if (ref.platform === 'workday' || ref.platform === 'icims') return true;
    const sample = result.jobs.slice(0, 10);
    const hits = sample.filter((j) => {
      const text = textOf(decodeEntities(j.descriptionHtml ?? ''));
      return text.includes(seed.name) || text.toLowerCase().includes(seed.website);
    }).length;
    return hits * 2 >= sample.length;
  } catch {
    return false;
  }
}

/** Find an employer's job boards: its own careers pages first, then known identifiers. */
export async function resolveSeed(
  seed: Seed,
  pageCtx: FetchCtx,
  atsCtx: FetchCtx,
  lists: IdentifierLists = {},
  maxPages = 9,
): Promise<Resolution> {
  const site = seed.website;
  const queue = [
    ...(seed.careersUrl ? [seed.careersUrl] : []),
    `https://www.${site}/careers`,
    `https://careers.${site}/`,
    `https://${site}/`,
    `https://www.${site}/company/careers`,
    `https://jobs.${site}/`,
  ];
  const visited = new Set<string>();
  const otherAts = new Set<string>();
  let pagesRead = 0;
  while (queue.length && visited.size < maxPages) {
    const url = queue.shift() ?? '';
    if (visited.has(url)) continue;
    visited.add(url);
    try {
      if (!(await pageCtx.robotsAllowed(url))) continue;
      const res = await pageCtx.fetch(url, { headers: { accept: 'text/html' } });
      if (!res.ok) continue;
      const html = `${res.url} ${await res.text()}`;
      pagesRead++;
      const { boards, otherAts: others } = extractBoards(html);
      others.forEach((o) => otherAts.add(o));
      if (boards.length) {
        return {
          seed,
          boards: boards.slice(0, 6),
          method: 'careers_page',
          otherAts: [...otherAts],
          pagesRead,
        };
      }
      queue.unshift(...careerLinks(html, res.url || url, site).slice(0, 3));
    } catch {
      // Unreachable guesses are expected.
    }
  }
  const verified: BoardRef[] = [];
  for (const ref of fromIdentifiers(seed, lists).slice(0, 14)) {
    if (await boardNamesEmployer(ref, seed, atsCtx)) verified.push(ref);
  }
  return {
    seed,
    boards: verified,
    method: verified.length ? 'identifier' : 'none',
    otherAts: [...otherAts],
    pagesRead,
  };
}
