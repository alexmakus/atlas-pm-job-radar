import type { RoleFilters } from '@radar/shared';
import type { SupabaseClient } from '@supabase/supabase-js';

/** Every database call the app makes. Tests pass a fake. */
export interface Api {
  searchRoles(filters: RoleFilters, cursor: string | null, signal?: AbortSignal): Promise<RolePage>;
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

export interface RolePage {
  roles: Role[];
  /** Only the first page has it. */
  total: number | null;
  next_cursor: string | null;
}

export const PAGE_SIZE = 50;

export function createApi(supabase: Pick<SupabaseClient, 'rpc'>): Api {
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
    roles: list(page.roles).map((value) => {
      const r = row(value);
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
        locations: list(r.locations).map((place) => {
          const l = row(place);
          return { raw: text(l, 'raw'), is_remote: l.is_remote === true };
        }),
      };
    }),
  };
}
