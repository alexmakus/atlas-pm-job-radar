import { classifyTitle, rolesRegion } from '@radar/shared';
import { adapters } from '../adapters/index.js';
import type { Seed } from './resolve.js';
import { HttpError } from '../http.js';
import { slugify, type RegistryBoard, type RegistryCompany } from '../registry.js';
import type { Platform } from '@radar/shared';
import type { Board, Completeness, FetchCtx } from '../types.js';

/** One candidate board from a candidate source (COMPANY_LIST §2). */
export interface Candidate {
  name: string;
  platform: string;
  token: string;
  source: string;
  /** Facts from our own employer list; absent for boards from ATS lists. */
  seed?: Seed;
}

export type Outcome =
  | 'qualified'
  | 'pm_roles_location_unclear'
  | 'pm_roles_outside_us_ca'
  | 'no_pm_roles'
  | 'dormant'
  | 'not_found'
  | 'error'
  | 'unsupported'
  | 'excluded';

export interface QualifyResult {
  candidate: Candidate;
  outcome: Outcome;
  completeness?: Completeness;
  totalJobs?: number;
  /** In-scope PM roles anywhere. */
  pmRoles?: number;
  /** In-scope PM roles with at least one US or Canada location. */
  usCaPmRoles?: number;
  /** In-scope PM roles whose location names no country (e.g. bare "Remote"). */
  unclearPmRoles?: number;
  sampleTitles?: string[];
  boardName?: string;
  error?: string;
}

/** Sources whose terms or robots.txt prohibit automated access (CRAWLER §3). Never scanned. */
const EXCLUDED_PLATFORMS = new Set(['apple', 'meta', 'linkedin', 'indeed', 'glassdoor']);

/**
 * Boards that are job aggregators or recruiting agencies rather than employers: they
 * repost other companies' roles (PRD §5.3, ADR-0001). Key: `platform:token`.
 */
/** Jobs read per board where the ATS pages its results (most relevant come first). */
const SAMPLE_LIMIT = 200;
/** Detail requests allowed per board to resolve vague locations. */
const MAX_DETAIL_LOOKUPS = 10;

export const EXCLUDED_BOARDS = new Set([
  'ashby:jobgether',
  'greenhouse:jobgether',
  'lever:jobgether',
]);

/** Strip careers-site suffixes that ATSes leak into company names ("Kaseya Careers"). */
export function cleanCompanyName(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/\s*[-–|:]\s*(careers?|jobs?)( site| page| board)?$/i, '')
    .replace(/\s+(global\s+)?(careers?|jobs?)(\s+(site|page|board))?$/i, '')
    .replace(/^(careers?|jobs?)\s+(at|@)\s+/i, '')
    .replace(/(?<=[a-z])careers?$/i, '')
    .trim();
  return cleaned || raw.trim();
}

/** Parse a CSV with a header row. Handles quoted fields. */
export function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const [header, ...body] = rows.filter((r) => r.some((c) => c.trim() !== ''));
  if (!header) return [];
  const keys = header.map((h) => h.trim().toLowerCase());
  return body.map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] ?? '').trim()])));
}

/** Turn CSV rows into candidates. Accepts `name` or `company` for the name column. */
export function candidatesFromRows(
  rows: Array<Record<string, string>>,
  source: string,
): Candidate[] {
  return rows
    .map((r) => ({
      name: r.name || r.company || '',
      platform: (r.platform || '').toLowerCase(),
      token: r.token || '',
      source,
    }))
    .filter((c) => c.name && c.platform && c.token);
}

/** Deduplicate by platform:token and drop prohibited sources. */
export function prepareCandidates(all: Candidate[]): Candidate[] {
  const seen = new Set<string>();
  const out: Candidate[] = [];
  for (const c of all) {
    if (EXCLUDED_PLATFORMS.has(c.platform)) continue;
    const key = `${c.platform}:${c.token}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

export async function qualifyBoard(candidate: Candidate, ctx: FetchCtx): Promise<QualifyResult> {
  const adapter = adapters[candidate.platform];
  if (!adapter) return { candidate, outcome: 'unsupported' };
  if (EXCLUDED_BOARDS.has(`${candidate.platform}:${candidate.token.toLowerCase()}`)) {
    return { candidate, outcome: 'excluded', error: 'job aggregator or agency' };
  }
  const board: Board = {
    id: 0,
    companyId: 0,
    platform: candidate.platform as Platform,
    token: candidate.token,
    sampleLimit: SAMPLE_LIMIT,
  };
  try {
    const result = await adapter.fetchBoard(board, ctx);
    const completeness = adapter.completeness(result);
    const pmJobs = result.jobs.filter((j) => classifyTitle(j.title).inScope);
    // Resolve vague list locations ("3 Locations") from the detail endpoint, capped per board.
    if (adapter.getJob) {
      let lookups = 0;
      for (const job of pmJobs) {
        if (lookups >= MAX_DETAIL_LOOKUPS) break;
        if (!job.detailRef || rolesRegion(job.locations) !== 'unknown') continue;
        lookups++;
        try {
          const detail = await adapter.getJob(board, job.detailRef, ctx);
          if (detail?.locations.length) job.locations = detail.locations;
        } catch {
          // Keep the list location; the role simply stays "unclear".
        }
      }
    }
    const regions = pmJobs.map((j) => rolesRegion(j.locations));
    const usCa = pmJobs.filter((_, i) => regions[i] === 'us_ca');
    const unclear = regions.filter((r) => r === 'unknown').length;
    // Qualify only on PM roles that are clearly in the US or Canada (PRD §5.2).
    let outcome: Outcome = 'dormant';
    if (usCa.length > 0) outcome = 'qualified';
    else if (unclear > 0) outcome = 'pm_roles_location_unclear';
    else if (pmJobs.length > 0) outcome = 'pm_roles_outside_us_ca';
    else if (result.jobs.length > 0) outcome = 'no_pm_roles';
    const base: QualifyResult = {
      candidate,
      outcome,
      completeness,
      totalJobs: result.jobs.length,
      pmRoles: pmJobs.length,
      usCaPmRoles: usCa.length,
      unclearPmRoles: unclear,
      sampleTitles: usCa.slice(0, 3).map((j) => j.title),
    };
    if (result.boardName) base.boardName = result.boardName;
    return base;
  } catch (err) {
    if (err instanceof HttpError && (err.status === 404 || err.status === 410)) {
      return { candidate, outcome: 'not_found', error: `HTTP ${err.status}` };
    }
    return { candidate, outcome: 'error', error: err instanceof Error ? err.message : String(err) };
  }
}

/** Run with bounded concurrency. Per-host pacing is enforced by the FetchCtx. */
export async function qualifyAll(
  candidates: Candidate[],
  ctx: FetchCtx,
  concurrency = 8,
  onResult?: (r: QualifyResult, done: number) => void,
  deadline = Infinity,
): Promise<QualifyResult[]> {
  const results: QualifyResult[] = new Array(candidates.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < candidates.length) {
      const i = next++;
      const c = candidates[i];
      if (!c) continue;
      results[i] =
        Date.now() > deadline
          ? { candidate: c, outcome: 'error', error: 'out of time' }
          : await qualifyBoard(c, ctx);
      done++;
      onResult?.(results[i], done);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, candidates.length) }, worker));
  return results;
}

/**
 * Add or refresh qualified boards in the registry. Never removes or pauses anything:
 * pruning is a separate, reviewed step (COMPANY_LIST §6).
 */
export function mergeQualified(
  registry: RegistryCompany[],
  results: QualifyResult[],
  scanDate: string,
): { registry: RegistryCompany[]; added: number; refreshed: number } {
  const out = registry.map((c) => ({ ...c, boards: c.boards.map((b) => ({ ...b })) }));
  const byBoard = new Map<string, { company: RegistryCompany; index: number }>();
  const slugs = new Set(out.map((c) => c.slug));
  out.forEach((company) =>
    company.boards.forEach((b, index) =>
      byBoard.set(`${b.platform}:${b.token}`, { company, index }),
    ),
  );

  let added = 0;
  let refreshed = 0;
  for (const r of results) {
    const seed = r.candidate.seed;
    // Curated Philadelphia employers stay on the list whenever their board is readable (§1).
    const readable = r.totalJobs !== undefined && r.totalJobs > 0;
    // Employers we picked ourselves also count when their PM roles just say "Remote".
    const unclear = seed !== undefined && r.outcome === 'pm_roles_location_unclear';
    if (r.outcome !== 'qualified' && !unclear && !(seed?.philly && readable)) continue;
    const key = `${r.candidate.platform}:${r.candidate.token}`;
    const existing = byBoard.get(key);
    if (existing) {
      applySeed(existing.company, seed);
      const b = existing.company.boards[existing.index];
      if (b) {
        b.last_qualified_at = scanDate;
        b.open_pm_roles_at_scan = r.usCaPmRoles ?? 0;
      }
      refreshed++;
      continue;
    }
    const board: RegistryBoard = {
      platform: r.candidate.platform,
      token: r.candidate.token,
      enabled: true,
      last_qualified_at: scanDate,
      open_pm_roles_at_scan: (r.usCaPmRoles ?? 0) + (seed ? (r.unclearPmRoles ?? 0) : 0),
    };
    // A second board of an employer we already list belongs to the same company.
    const owner = seed && out.find((c) => c.website === `https://${seed.website}`);
    if (owner) {
      byBoard.set(key, { company: owner, index: owner.boards.push(board) - 1 });
      added++;
      continue;
    }
    const name = seed ? seed.name : cleanCompanyName(r.boardName || r.candidate.name);
    let slug = slugify(name) || slugify(r.candidate.token);
    if (slugs.has(slug)) slug = `${slug}-${slugify(r.candidate.platform)}`;
    let n = 2;
    while (slugs.has(slug)) slug = `${slugify(name)}-${n++}`;
    slugs.add(slug);
    const company: RegistryCompany = {
      slug,
      name,
      size_band: 'unknown',
      funding_stage: 'unknown',
      is_tech_heavy: null,
      is_philly_curated: false,
      status: 'active',
      inclusion_reason: `Qualification scan ${scanDate}: ${board.open_pm_roles_at_scan} open in-scope PM role(s) ${unclear ? 'with no country given' : 'in the US/Canada'} on the live board`,
      boards: [board],
      reviewed_at: null,
    };
    applySeed(company, seed);
    out.push(company);
    byBoard.set(key, { company, index: 0 });
    added++;
  }
  return { registry: out, added, refreshed };
}

function applySeed(company: RegistryCompany, seed: Seed | undefined): void {
  if (!seed) return;
  company.website ??= `https://${seed.website}`;
  if (seed.industry) company.industry ??= seed.industry;
  if (seed.philly) company.is_philly_curated = true;
}

/**
 * Big employers often run several Workday sites that repeat the same jobs. Keep the
 * site with the most US/Canada PM roles per tenant.
 */
export function bestSitePerTenant(results: QualifyResult[]): QualifyResult[] {
  const best = new Map<string, QualifyResult>();
  const out: QualifyResult[] = [];
  for (const r of results) {
    if (r.candidate.platform !== 'workday' || !r.candidate.seed) {
      out.push(r);
      continue;
    }
    const tenant = r.candidate.token.split('|')[0] ?? '';
    const score = (x: QualifyResult) => (x.usCaPmRoles ?? -1) * 1e6 + (x.totalJobs ?? -1);
    const prev = best.get(tenant);
    if (!prev || score(r) > score(prev)) best.set(tenant, r);
  }
  return [...out, ...best.values()];
}

export function summarize(results: QualifyResult[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of results) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
  return counts;
}
