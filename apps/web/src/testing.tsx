import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import { render } from '@testing-library/react';
import { vi } from 'vitest';
import type { Api, OpenRole, OptionCounts, Role, RolePage } from './api.js';
import type { AuthClient } from './auth.js';
import { createAppRouter } from './router.js';

export function role(id: number, changes: Partial<Role> = {}): Role {
  const now = new Date().toISOString();
  return {
    id,
    title: `Product Manager ${id}`,
    company: 'Northlake Bank',
    workplace_type: 'hybrid',
    pay_min: 165000,
    pay_max: 205000,
    pay_currency: 'USD',
    listed_at: now,
    first_seen_at: now,
    employer_posted_at: now,
    posted_at_precision: 'exact',
    days_open: 0,
    is_repost: false,
    is_ghost_suspect: false,
    url: `https://jobs.example/${id}`,
    locations: [{ raw: 'Wilmington, DE', is_remote: false }],
    ...changes,
  };
}

export function openRole(id: number, changes: Partial<OpenRole> = {}): OpenRole {
  const listed = role(id);
  return {
    ...listed,
    status: 'open',
    company_slug: 'northlake-bank',
    industry: null,
    family: 'pm',
    level: 'senior',
    remote_scope: null,
    employment_type: 'FullTime',
    pay_source: 'ats_field',
    pay_comparison: null,
    last_seen_at: listed.first_seen_at,
    original_first_seen_at: listed.first_seen_at,
    description_excerpt: 'Own the card payments platform.',
    locations: [{ raw: 'Wilmington, DE', is_remote: false, county_fips: '10003' }],
    ...changes,
  };
}

export const page = (roles: Role[], changes: Partial<RolePage> = {}): RolePage => ({
  roles,
  total: roles.length,
  next_cursor: null,
  ...changes,
});

/** jsdom has no layout and no dialogs. */
export function fakeBrowser(wide = true) {
  window.scrollTo = vi.fn();
  window.matchMedia = vi.fn(
    () => ({ matches: wide, addEventListener() {}, removeEventListener() {} }) as never,
  );
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
}

export const NO_COUNTS: OptionCounts = { level: {}, family: {}, workplace: {}, region: {} };

export const fakeApi = (changes: Partial<Api> = {}): Api => ({
  searchRoles: async () => page([]),
  countOptions: async () => NO_COUNTS,
  listCompanies: async () => [],
  getRole: async (id) => openRole(id),
  lastCrawl: async () => Date.now(),
  isAdmin: async () => false,
  crawlStatus: async () => null,
  ...changes,
});

/** Supabase's answers about AI apps: switched off, unless a test says otherwise. */
export const fakeOAuth = (changes: Partial<AuthClient['oauth']> = {}) =>
  ({
    listGrants: async () => ({ data: null, error: { code: 'feature_disabled' } }),
    ...changes,
  }) as AuthClient['oauth'];

interface Options {
  oauth?: AuthClient['oauth'];
  phone?: boolean;
  api?: Partial<Api>;
}

/** Opens the signed-in app at an address, as on a computer unless told otherwise. */
export function open(
  address: string,
  searchRoles: Api['searchRoles'] = async () => page([]),
  { phone = false, api, oauth = fakeOAuth() }: Options = {},
) {
  fakeBrowser(!phone);
  const history = createMemoryHistory({ initialEntries: [address] });
  const context = {
    auth: { oauth } as AuthClient,
    api: fakeApi({ searchRoles, ...api }),
    email: 'member@example.com',
  };
  const queries = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 10 * 60 * 1000 } },
  });
  render(
    <QueryClientProvider client={queries}>
      <RouterProvider router={createAppRouter(context, history)} />
    </QueryClientProvider>,
  );
  return history;
}
