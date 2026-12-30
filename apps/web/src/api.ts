import type { RoleFilters } from '@radar/shared';
import type { PostgrestClient } from '@supabase/postgrest-js';

/** Every database call the app makes. Tests pass a fake. */
export interface Api {
  searchRoles(filters: RoleFilters, cursor: string | null, signal?: AbortSignal): Promise<RolePage>;
  /** How many roles each filter option gives, with the other filters as they are. */
  countOptions(filters: RoleFilters, signal?: AbortSignal): Promise<OptionCounts>;
  /** One role, or null when there is none to show at this number. */
  getRole(id: number, signal?: AbortSignal): Promise<RoleDetail | null>;
  /** Every company a member can filter by, by name. */
  listCompanies(signal?: AbortSignal): Promise<Company[]>;
  /** When the last successful crawl finished, in milliseconds. Null before the first one. */
  lastCrawl(signal?: AbortSignal): Promise<number | null>;
  isAdmin(signal?: AbortSignal): Promise<boolean>;
  /** Crawl health, or null when the database refuses because this isn't an admin. */
  crawlStatus(signal?: AbortSignal): Promise<CrawlStatus | null>;
}

export interface CrawlRun {
  id: number;
  started_at: string;
  /** Null while it runs, and for good if it was stopped. The counts are 0 until then. */
  finished_at: string | null;
  status: string;
  boards_total: number;
  boards_read: number;
  /** Part of boards_read. */
  boards_partly_read: number;
  boards_failed: number;
  boards_skipped: number;
  roles_opened: number;
  roles_closed: number;
}

export interface ProblemBoard {
  board_id: number;
  company: string;
  platform: string;
  token: string;
  failures_in_a_row: number;
  last_read_at: string | null;
  /** Can quote the job site. Never treat it as HTML. */
  error: string | null;
}

export interface CrawlStatus {
  /** As in lastCrawl. */
  last_crawl_at: number | null;
  /** Newest first. */
  runs: CrawlRun[];
  /** The last finished run. */
  platforms: Array<
    Pick<CrawlRun, 'boards_read' | 'boards_failed' | 'boards_skipped'> & { platform: string }
  >;
  attention: ProblemBoard[];
  /** Can be more than are listed. */
  attention_total: number;
}

/** Roles by option. Options without roles aren't in it. */
export type OptionCounts = Record<
  'level' | 'family' | 'workplace' | 'region',
  Partial<Record<string, number>>
>;

export interface Company {
  slug: string;
  name: string;
}

export interface RoleLocation {
  raw: string;
  is_remote: boolean;
}

export interface Role {
  id: number;
  title: string;
  company: string;
  workplace_type: string;
  pay_min: number | null;
  pay_max: number | null;
  pay_currency: string | null;
  listed_at: string;
  first_seen_at: string;
  /** Null when the employer doesn't publish a date. */
  employer_posted_at: string | null;
  posted_at_precision: string | null;
  days_open: number;
  is_repost: boolean;
  is_ghost_suspect: boolean;
  /** Null when the stored address isn't an ordinary web link. */
  url: string | null;
  locations: RoleLocation[];
}

/** Other open roles of the same level that post pay in the same currency. */
export interface PayComparison {
  others: number;
  /** The median of the middle of their ranges. */
  median: number;
}

export interface OpenRole extends Omit<Role, 'locations'> {
  status: 'open';
  company_slug: string;
  industry: string | null;
  family: string;
  level: string;
  remote_scope: string | null;
  employment_type: string | null;
  /** 'description' when we read the pay in the posting's text. */
  pay_source: string | null;
  last_seen_at: string;
  /** For a repost, the date of the original. */
  original_first_seen_at: string;
  /** Null when there is too little to compare with. */
  pay_comparison: PayComparison | null;
  /** Plain text from the posting. Never treat it as HTML. */
  description_excerpt: string;
  locations: (RoleLocation & { county_fips: string | null })[];
}

/** All that members can see of a role once it has closed. */
export interface ClosedRole {
  status: 'closed';
  id: number;
  title: string;
  company: string;
  company_slug: string;
  listed_at: string;
  closed_at: string;
}

export type RoleDetail = OpenRole | ClosedRole;

export interface RolePage {
  roles: Role[];
  /** Only the first page has it. */
  total: number | null;
  next_cursor: string | null;
}

export const PAGE_SIZE = 50;

/** The most rows Supabase returns for one request. */
const MAX_ROWS = 1000;

const INSUFFICIENT_PRIVILEGE = '42501';

export function createApi(supabase: Pick<PostgrestClient, 'rpc' | 'from'>): Api {
  return {
    async searchRoles(filters, cursor, signal) {
      let call = supabase.rpc('search_roles', {
        filters,
        after_cursor: cursor,
        page_size: PAGE_SIZE,
      });
      if (signal) call = call.abortSignal(signal);
      const { data, error } = await call;
      if (error) throw new Error(`search_roles failed: ${error.message}`);
      return parseRolePage(data);
    },
    async countOptions(filters, signal) {
      let call = supabase.rpc('search_facets', { filters });
      if (signal) call = call.abortSignal(signal);
      const { data, error } = await call;
      if (error) throw new Error(`search_facets failed: ${error.message}`);
      return parseOptionCounts(data);
    },
    async getRole(id, signal) {
      let call = supabase.rpc('role_detail', { role_id: id });
      if (signal) call = call.abortSignal(signal);
      const { data, error } = await call;
      if (error) throw new Error(`role_detail failed: ${error.message}`);
      return data === null ? null : parseRoleDetail(data);
    },
    async listCompanies(signal) {
      const companies: Company[] = [];
      for (;;) {
        let call = supabase
          .from('companies')
          .select('slug, name')
          .eq('status', 'active')
          .order('name')
          .order('slug')
          .range(companies.length, companies.length + MAX_ROWS - 1);
        if (signal) call = call.abortSignal(signal);
        const { data, error } = await call;
        if (error) throw new Error(`Reading companies failed: ${error.message}`);
        const rows = list(data).map(row);
        companies.push(...rows.map((r) => ({ slug: text(r, 'slug'), name: text(r, 'name') })));
        if (rows.length < MAX_ROWS) return companies;
      }
    },
    async lastCrawl(signal) {
      let call = supabase.rpc('catalog_status');
      if (signal) call = call.abortSignal(signal);
      const { data, error } = await call;
      if (error) throw new Error(`catalog_status failed: ${error.message}`);
      return orNull(time, row(data), 'last_crawl_at');
    },
    async isAdmin(signal) {
      let call = supabase.rpc('is_admin');
      if (signal) call = call.abortSignal(signal);
      const { data, error } = await call;
      if (error) throw new Error(`is_admin failed: ${error.message}`);
      return data === true;
    },
    async crawlStatus(signal) {
      let call = supabase.rpc('admin_crawl_status');
      if (signal) call = call.abortSignal(signal);
      const { data, error } = await call;
      if (error?.code === INSUFFICIENT_PRIVILEGE) return null;
      if (error) throw new Error(`admin_crawl_status failed: ${error.message}`);
      return parseCrawlStatus(data);
    },
  };
}

type Row = Record<string, unknown>;

function row(value: unknown): Row {
  if (typeof value !== 'object' || value === null) throw new Error('Expected an object');
  return value as Row;
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error('Expected a list');
  return value;
}

function text(from: Row, key: string): string {
  const value = from[key];
  if (typeof value !== 'string') throw new Error(`Expected text in ${key}`);
  return value;
}

function number(from: Row, key: string): number {
  const value = from[key];
  if (typeof value !== 'number') throw new Error(`Expected a number in ${key}`);
  return value;
}

/** In milliseconds. */
function time(from: Row, key: string): number {
  const at = Date.parse(text(from, key));
  if (Number.isNaN(at)) throw new Error(`Expected a time in ${key}`);
  return at;
}

const orNull = <T>(read: (from: Row, key: string) => T, from: Row, key: string): T | null =>
  from[key] === null || from[key] === undefined ? null : read(from, key);

/** Posting addresses come from other sites, so only http(s) may become a link. */
export function webLink(value: string): string | null {
  return URL.canParse(value) && /^https?:$/.test(new URL(value).protocol) ? value : null;
}

/** Fails on an answer the app can't show, instead of showing half of one. */
export function parseRolePage(data: unknown): RolePage {
  const page = row(data);
  return {
    total: orNull(number, page, 'total'),
    next_cursor: orNull(text, page, 'next_cursor'),
    roles: list(page.roles).map((value) => parseRole(row(value))),
  };
}

export function parseOptionCounts(data: unknown): OptionCounts {
  const facets = row(data);
  const counts = (key: string) => {
    const facet = row(facets[key]);
    return Object.fromEntries(Object.keys(facet).map((option) => [option, number(facet, option)]));
  };
  return {
    level: counts('level'),
    family: counts('family'),
    workplace: counts('workplace'),
    region: counts('region'),
  };
}

function parseComparison(from: Row, key: string): PayComparison {
  const comparison = row(from[key]);
  return { others: number(comparison, 'others'), median: number(comparison, 'median') };
}

function parseLocation(value: unknown): RoleLocation {
  const l = row(value);
  return { raw: text(l, 'raw'), is_remote: l.is_remote === true };
}

function parseRole(r: Row): Role {
  return {
    id: number(r, 'id'),
    title: text(r, 'title'),
    company: text(row(r.company), 'name'),
    workplace_type: text(r, 'workplace_type'),
    pay_min: orNull(number, r, 'pay_min'),
    pay_max: orNull(number, r, 'pay_max'),
    pay_currency: orNull(text, r, 'pay_currency'),
    listed_at: text(r, 'listed_at'),
    first_seen_at: text(r, 'first_seen_at'),
    employer_posted_at: orNull(text, r, 'employer_posted_at'),
    posted_at_precision: orNull(text, r, 'posted_at_precision'),
    days_open: number(r, 'days_open'),
    is_repost: r.is_repost === true,
    is_ghost_suspect: r.is_ghost_suspect === true,
    url: webLink(text(r, 'url')),
    locations: list(r.locations).map(parseLocation),
  };
}

export function parseRoleDetail(data: unknown): RoleDetail {
  const r = row(data);
  const company = row(r.company);
  const status = text(r, 'status');
  if (status === 'closed') {
    return {
      status,
      id: number(r, 'id'),
      title: text(r, 'title'),
      company: text(company, 'name'),
      company_slug: text(company, 'slug'),
      listed_at: text(r, 'listed_at'),
      closed_at: text(r, 'closed_at'),
    };
  }
  if (status !== 'open') throw new Error('Expected an open or closed role');
  return {
    ...parseRole(r),
    status,
    company_slug: text(company, 'slug'),
    industry: orNull(text, company, 'industry'),
    family: text(r, 'family'),
    level: text(r, 'level'),
    remote_scope: orNull(text, r, 'remote_scope'),
    employment_type: orNull(text, r, 'employment_type'),
    pay_source: orNull(text, r, 'pay_source'),
    last_seen_at: text(r, 'last_seen_at'),
    original_first_seen_at: text(r, 'original_first_seen_at'),
    pay_comparison: orNull(parseComparison, r, 'pay_comparison'),
    description_excerpt: text(r, 'description_excerpt'),
    locations: list(r.locations).map((value) => ({
      ...parseLocation(value),
      county_fips: orNull(text, row(value), 'county_fips'),
    })),
  };
}

export function parseCrawlStatus(data: unknown): CrawlStatus {
  const status = row(data);
  return {
    last_crawl_at: orNull(time, status, 'last_crawl_at'),
    runs: list(status.runs).map((value) => {
      const r = row(value);
      return {
        id: number(r, 'id'),
        started_at: text(r, 'started_at'),
        finished_at: orNull(text, r, 'finished_at'),
        status: text(r, 'status'),
        boards_total: number(r, 'boards_total'),
        boards_read: number(r, 'boards_read'),
        boards_partly_read: number(r, 'boards_partly_read'),
        boards_failed: number(r, 'boards_failed'),
        boards_skipped: number(r, 'boards_skipped'),
        roles_opened: number(r, 'roles_opened'),
        roles_closed: number(r, 'roles_closed'),
      };
    }),
    platforms: list(status.platforms).map((value) => {
      const p = row(value);
      return {
        platform: text(p, 'platform'),
        boards_read: number(p, 'boards_read'),
        boards_failed: number(p, 'boards_failed'),
        boards_skipped: number(p, 'boards_skipped'),
      };
    }),
    attention: list(status.attention).map((value) => {
      const b = row(value);
      return {
        board_id: number(b, 'board_id'),
        company: text(b, 'company'),
        platform: text(b, 'platform'),
        token: text(b, 'token'),
        failures_in_a_row: number(b, 'failures_in_a_row'),
        last_read_at: orNull(text, b, 'last_read_at'),
        error: orNull(text, b, 'error'),
      };
    }),
    attention_total: number(status, 'attention_total'),
  };
}
