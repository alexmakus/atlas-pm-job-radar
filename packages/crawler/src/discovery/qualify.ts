import { classifyTitle } from '@radar/shared';
import { adapters } from '../adapters/index.js';
import { HttpError } from '../http.js';
import { slugify, type RegistryCompany } from '../registry.js';
import type { Platform } from '@radar/shared';
import type { Board, Completeness, FetchCtx } from '../types.js';

/** One candidate board from a candidate source (COMPANY_LIST §2). */
export interface Candidate {
  name: string;
  platform: string;
  token: string;
  source: string;
}

export type Outcome =
  'qualified' | 'no_pm_roles' | 'dormant' | 'not_found' | 'error' | 'unsupported';

export interface QualifyResult {
  candidate: Candidate;
  outcome: Outcome;
  completeness?: Completeness;
  totalJobs?: number;
  pmRoles?: number;
  sampleTitles?: string[];
  boardName?: string;
  error?: string;
}

/** Sources whose terms or robots.txt prohibit automated access (CRAWLER §3). Never scanned. */
const EXCLUDED_PLATFORMS = new Set(['apple', 'meta', 'linkedin', 'indeed', 'glassdoor']);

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
  const board: Board = {
    id: 0,
    companyId: 0,
    platform: candidate.platform as Platform,
    token: candidate.token,
  };
  try {
    const result = await adapter.fetchBoard(board, ctx);
    const completeness = adapter.completeness(result);
    const pmTitles = result.jobs.map((j) => j.title).filter((t) => classifyTitle(t).inScope);
    const base: QualifyResult = {
      candidate,
      outcome:
        pmTitles.length > 0 ? 'qualified' : result.jobs.length > 0 ? 'no_pm_roles' : 'dormant',
      completeness,
      totalJobs: result.jobs.length,
      pmRoles: pmTitles.length,
      sampleTitles: pmTitles.slice(0, 3),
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
): Promise<QualifyResult[]> {
  const results: QualifyResult[] = new Array(candidates.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < candidates.length) {
      const i = next++;
      const c = candidates[i];
      if (!c) continue;
      results[i] = await qualifyBoard(c, ctx);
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
    if (r.outcome !== 'qualified') continue;
    const key = `${r.candidate.platform}:${r.candidate.token}`;
    const existing = byBoard.get(key);
    if (existing) {
      const b = existing.company.boards[existing.index];
      if (b) {
        b.last_qualified_at = scanDate;
        b.open_pm_roles_at_scan = r.pmRoles ?? 0;
      }
      refreshed++;
      continue;
    }
    const name = (r.boardName || r.candidate.name).trim();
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
      inclusion_reason: `Qualification scan ${scanDate}: ${r.pmRoles} open in-scope PM role(s) on the live board`,
      boards: [
        {
          platform: r.candidate.platform,
          token: r.candidate.token,
          enabled: true,
          last_qualified_at: scanDate,
          open_pm_roles_at_scan: r.pmRoles ?? 0,
        },
      ],
      reviewed_at: null,
    };
    out.push(company);
    byBoard.set(key, { company, index: 0 });
    added++;
  }
  return { registry: out, added, refreshed };
}

export function summarize(results: QualifyResult[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const r of results) counts[r.outcome] = (counts[r.outcome] ?? 0) + 1;
  return counts;
}
