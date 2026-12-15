/**
 * Qualification scan (COMPANY_LIST §3): reads candidate CSVs, fetches each board from
 * its live ATS, and adds boards with open in-scope PM roles to data/companies.yaml.
 *
 *   pnpm discovery:qualify --candidates data/candidates/x.csv[=source] [...]
 *     [--platforms greenhouse,lever,ashby] [--offset 0] [--limit 500]
 *     [--registry data/companies.yaml] [--report data/candidates/report.json]
 *
 * Needs CRAWLER_CONTACT_URL (used in the User-Agent).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { createFetchCtx, consoleLogger } from '../http.js';
import { loadRegistry, saveRegistry, validateRegistry } from '../registry.js';
import {
  candidatesFromRows,
  mergeQualified,
  parseCsv,
  prepareCandidates,
  qualifyAll,
  summarize,
} from '../discovery/qualify.js';

const { values } = parseArgs({
  options: {
    candidates: { type: 'string', multiple: true, default: [] },
    platforms: { type: 'string', default: 'greenhouse,lever,ashby,workday' },
    offset: { type: 'string', default: '0' },
    limit: { type: 'string', default: '100000' },
    registry: { type: 'string', default: 'data/companies.yaml' },
    schema: { type: 'string', default: 'data/schema/companies.schema.json' },
    report: { type: 'string', default: 'data/candidates/qualify-report.json' },
    concurrency: { type: 'string', default: '8' },
  },
});

const contactUrl = process.env.CRAWLER_CONTACT_URL;
if (!contactUrl) {
  console.error('CRAWLER_CONTACT_URL is not set');
  process.exit(1);
}

const platforms = new Set(values.platforms.split(',').map((p) => p.trim()));
const all = values.candidates.flatMap((spec) => {
  const [path = '', source = path] = spec.split('=');
  return candidatesFromRows(parseCsv(readFileSync(path, 'utf8')), source);
});
const candidates = prepareCandidates(all)
  .filter((c) => platforms.has(c.platform))
  .slice(Number(values.offset), Number(values.offset) + Number(values.limit));

consoleLogger.info('qualification scan starting', {
  candidates: candidates.length,
  platforms: [...platforms],
});

const ctx = createFetchCtx({
  contactUrl,
  perHostIntervalMs: 500,
  // ATS reference notes: Greenhouse rate-limits hard on parallel calls.
  hostIntervalMs: { 'boards-api.greenhouse.io': 1000 },
});

const results = await qualifyAll(candidates, ctx, Number(values.concurrency), (r, done) => {
  if (done % 50 === 0) consoleLogger.info('progress', { done, of: candidates.length });
  if (r.outcome === 'error')
    consoleLogger.warn('board error', {
      board: `${r.candidate.platform}:${r.candidate.token}`,
      error: r.error,
    });
});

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
