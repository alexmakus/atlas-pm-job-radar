/**
 * Qualification scan (COMPANY_LIST §3): reads candidate CSVs, fetches each board from
 * its live ATS, and adds boards with open in-scope PM roles to data/companies.yaml.
 *
 *   pnpm discovery:qualify --candidates data/candidates/x.csv[=source] [...]
 *     [--seeds data/seeds/employers.csv] [--identifiers dir]
 *     [--platforms greenhouse,lever,ashby] [--offset 0] [--limit 500]
 *     [--registry data/companies.yaml] [--report data/candidates/report.json]
 *
 * Needs CRAWLER_CONTACT_URL (used in the User-Agent).
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createFetchCtx, consoleLogger } from '../http.js';
import { loadRegistry, saveRegistry, validateRegistry } from '../registry.js';
import { resolveSeed, seedsFromRows, type IdentifierLists } from '../discovery/resolve.js';
import {
  bestSitePerTenant,
  candidatesFromRows,
  mergeQualified,
  parseCsv,
  prepareCandidates,
  qualifyAll,
  summarize,
  type Candidate,
} from '../discovery/qualify.js';

const { values } = parseArgs({
  options: {
    /** Our own employer list: names and websites, resolved to boards at run time. */
    seeds: { type: 'string', multiple: true, default: [] },
    /** Boards already found for our employers (name,platform,token), waiting to be read. */
    boards: { type: 'string' },
    /** Leave out boards that are already in the registry. */
    'new-only': { type: 'boolean', default: false },
    /** Directory of <platform>_tokens.json identifier lists to look seeds up in. */
    identifiers: { type: 'string' },
    candidates: { type: 'string', multiple: true, default: [] },
    platforms: { type: 'string', default: 'greenhouse,lever,ashby,workday' },
    offset: { type: 'string', default: '0' },
    limit: { type: 'string', default: '100000' },
    registry: { type: 'string', default: 'data/companies.yaml' },
    schema: { type: 'string', default: 'data/schema/companies.schema.json' },
    report: { type: 'string', default: 'data/candidates/qualify-report.json' },
    concurrency: { type: 'string', default: '8' },
    /** Seconds between Workday requests. It throttles shared cloud addresses hard. */
    'workday-interval': { type: 'string', default: '1' },
    /** Stop reading boards after this long, so results are always saved. */
    'max-minutes': { type: 'string', default: '200' },
  },
});

const contactUrl = process.env.CRAWLER_CONTACT_URL;
if (!contactUrl) {
  console.error('CRAWLER_CONTACT_URL is not set');
  process.exit(1);
}

const platforms = new Set(values.platforms.split(',').map((p) => p.trim()));
// `--platforms` filters the candidate CSVs only; seeds are scanned on any readable platform.
const all = values.candidates.flatMap((spec) => {
  const [path = '', source = path] = spec.split('=');
  return candidatesFromRows(parseCsv(readFileSync(path, 'utf8')), source);
});
const listed = prepareCandidates(all)
  .filter((c) => platforms.has(c.platform))
  .slice(Number(values.offset), Number(values.offset) + Number(values.limit));

const started = Date.now();
const workdaySeconds = Number(values['workday-interval']);
const ctx = createFetchCtx({
  contactUrl,
  perHostIntervalMs: 500,
  // ATS reference notes: Greenhouse rate-limits hard on parallel calls.
  // Workday limits by caller across all tenants: 62 of 102 boards got 429 when paced per host.
  hostIntervalMs: { 'boards-api.greenhouse.io': 1000, 'myworkdayjobs.com': workdaySeconds * 1000 },
  hostMaxRetries: { 'myworkdayjobs.com': workdaySeconds > 5 ? 0 : 1 },
  waitOutPauses: workdaySeconds > 5,
});

const lists: IdentifierLists = {};
if (values.identifiers) {
  for (const platform of ['greenhouse', 'lever', 'ashby', 'workday', 'icims']) {
    const file = `${values.identifiers}/${platform}_tokens.json`;
    if (existsSync(file)) lists[platform] = JSON.parse(readFileSync(file, 'utf8')) as string[];
  }
}
const employers = values.seeds.flatMap((f) => seedsFromRows(parseCsv(readFileSync(f, 'utf8'))));
const byName = new Map(employers.map((s) => [s.name, s]));
const known = values.boards
  ? candidatesFromRows(parseCsv(readFileSync(values.boards, 'utf8')), 'employer list')
  : [];
for (const c of known) {
  const seed = byName.get(c.name);
  if (seed) c.seed = seed;
}
// With --boards, read just those; without it, look every employer's board up again.
const seeds = values.boards ? [] : employers;
// Careers pages: many hosts, one or two pages each, so fail fast instead of retrying.
const pageCtx = createFetchCtx({ contactUrl, maxRetries: 0, timeoutMs: 12_000 });
const resolved: Candidate[] = [];
let nextSeed = 0;
await Promise.all(
  Array.from({ length: Math.min(16, seeds.length) }, async () => {
    for (let seed = seeds[nextSeed++]; seed; seed = seeds[nextSeed++]) {
      const r = await resolveSeed(seed, pageCtx, ctx, lists);
      consoleLogger.info('resolved', {
        name: seed.name,
        method: r.method,
        boards: r.boards.map((b) => `${b.platform}:${b.token}`),
        otherAts: r.otherAts,
        pages: r.pagesRead,
      });
      for (const b of r.boards) {
        resolved.push({ ...b, name: seed.name, source: `employer list (${r.method})`, seed });
      }
    }
  }),
);
// Seeds first, so their curated facts win over the same board from another list.
const inRegistry = new Set(
  loadRegistry(values.registry).flatMap((c) =>
    c.boards.map((b) => `${b.platform}:${b.token}`.toLowerCase()),
  ),
);
const candidates = prepareCandidates([...known, ...resolved, ...listed]).filter(
  (c) => !values['new-only'] || !inRegistry.has(`${c.platform}:${c.token}`.toLowerCase()),
);
consoleLogger.info('qualification scan starting', {
  seeds: seeds.length,
  fromSeeds: resolved.length,
  candidates: candidates.length,
  platforms: [...platforms],
});

const scanned = await qualifyAll(
  candidates,
  ctx,
  Number(values.concurrency),
  (r, done) => {
    if (done % 50 === 0) consoleLogger.info('progress', { done, of: candidates.length });
    if (r.candidate.seed)
      consoleLogger.info('seed board', {
        name: r.candidate.name,
        board: `${r.candidate.platform}:${r.candidate.token}`,
        outcome: r.outcome,
        jobs: r.totalJobs,
        pm: r.usCaPmRoles,
        sample: r.sampleTitles,
      });
    if (r.outcome === 'error')
      consoleLogger.warn('board error', {
        board: `${r.candidate.platform}:${r.candidate.token}`,
        error: r.error,
      });
  },
  started + Number(values['max-minutes']) * 60_000,
);

const results = bestSitePerTenant(scanned);
const scanDate = new Date().toISOString().slice(0, 10);
const before = loadRegistry(values.registry);
const { registry, added, refreshed } = mergeQualified(before, results, scanDate);
const errors = validateRegistry(registry, values.schema);
if (errors.length) {
  console.error('registry failed validation:\n' + errors.join('\n'));
  process.exit(1);
}
saveRegistry(values.registry, registry);
writeFileSync(
  values.report,
  JSON.stringify({ scanDate, summary: summarize(results), results }, null, 2),
);

const summary = {
  scanDate,
  scanned: results.length,
  ...summarize(results),
  added,
  refreshed,
  registrySize: registry.length,
};
consoleLogger.info('qualification scan finished', summary);
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    '## Qualification scan',
    '',
    '| | |',
    '|---|---|',
    ...Object.entries(summary).map(([k, v]) => `| ${k} | ${v} |`),
  ];
  writeFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n', { flag: 'a' });
}
