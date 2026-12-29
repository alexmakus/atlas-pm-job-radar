export const SORTS = ['newest', 'relevance', 'pay'] as const;
export type Sort = (typeof SORTS)[number];

export const isSort = (v: unknown): v is Sort => (SORTS as readonly unknown[]).includes(v);

/** The filters `search_roles` accepts, as far as the app uses them. It rejects any other name. */
export interface RoleFilters {
  q?: string;
  sort?: Sort;
  /** ISO time: only roles we first saw since then. */
  first_seen_since?: string;
}

/** What `search_roles` sorts by when no sort is given. */
export const defaultSort = (q: string | undefined): Sort => (q ? 'relevance' : 'newest');
