import { defaultSort, isSort, type RoleFilters, type Sort } from '@radar/shared';

/** What the address of the results page can hold. */
export interface SearchParams {
  q?: string | undefined;
  sort?: Sort | undefined;
  /** Only roles that are new since the member's last visit. */
  new?: '1' | undefined;
}

/**
 * Keeps only what `search_roles` accepts. A dropped value has to be present as undefined,
 * because the router lays this over the raw address, which would otherwise show through.
 */
export function readSearchParams(raw: Record<string, unknown>): SearchParams {
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 200) : '';
  const sort = isSort(raw.sort) ? raw.sort : undefined;
  // Best match needs words to match.
  const keepSort = sort !== defaultSort(q) && (q || sort !== 'relevance');
  return {
    q: q || undefined,
    sort: keepSort ? sort : undefined,
    new: raw.new === '1' ? '1' : undefined,
  };
}

export function toFilters(params: SearchParams, since: number | null): RoleFilters {
  return {
    ...(params.q && { q: params.q }),
    ...(params.sort && { sort: params.sort }),
    ...(params.new && since !== null && { first_seen_since: new Date(since).toISOString() }),
  };
}
