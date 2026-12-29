import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  type ParsedLocation,
  type RouterHistory,
  useSearch,
} from '@tanstack/react-router';
import { AccountPage } from './AccountPage.js';
import type { Api } from './api.js';
import type { AuthClient } from './auth.js';
import { ResultsPage } from './ResultsPage.js';
import { SearchBox } from './SearchBox.js';
import { readSearchParams } from './searchParams.js';
import { Logo, Page, primaryButton } from './ui.js';

export interface RouterContext {
  auth: AuthClient;
  api: Api;
  email: string | undefined;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Layout,
  notFoundComponent: NotFound,
});

/** Holds the results, so that opening a role leaves the list as it is. */
const resultsRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: '_results',
  validateSearch: readSearchParams,
  component: ResultsPage,
});

const searchRoute = createRoute({ getParentRoute: () => resultsRoute, path: '/' });
const roleRoute = createRoute({ getParentRoute: () => resultsRoute, path: '/roles/$id' });

const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/account',
  component: function Account() {
    const { auth, email } = rootRoute.useRouteContext();
    return <AccountPage auth={auth} email={email} />;
  },
});

const routeTree = rootRoute.addChildren([
  resultsRoute.addChildren([searchRoute, roleRoute]),
  accountRoute,
]);

/**
 * Addresses hold plain text (`?level=senior,director`). The router's own format would
 * turn it into JSON and escape the commas.
 */
export function parseSearch(search: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(search));
}

export function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(search)) {
    if (value !== undefined && value !== null && value !== '') params.set(key, String(value));
  }
  const text = params.toString().replaceAll('%2C', ',');
  return text && `?${text}`;
}

/**
 * Create this only after Supabase has read the address. The router rewrites the address
 * when it starts, which could lose the sign-in link's `#` part.
 */
export function createAppRouter(context: RouterContext, history?: RouterHistory) {
  let shown: ParsedLocation | undefined;
  const router = createRouter({
    routeTree,
    context,
    parseSearch,
    stringifySearch,
    defaultErrorComponent: PageError,
    scrollRestoration: ({ location }) => !shown || !keepsList(shown, location),
    ...(history && { history }),
  });
  router.subscribe('onRendered', ({ toLocation }) => {
    shown = toLocation;
  });
  return router;
}

/**
 * Whether going from one address to the other leaves the list on screen as it is: a role or
 * the phone's filter screen was opened or closed over the same results. The list must not
 * move then. The router can't restore its place, because it mixes up entries in the
 * browser's history that have the same address.
 */
export function keepsList(from: ParsedLocation, to: ParsedLocation): boolean {
  if (from.href === to.state.filtersFrom || to.href === from.state.filtersFrom) return true;
  const isResults = ({ pathname }: ParsedLocation) => /^\/(roles\/[^/]+)?$/.test(pathname);
  const results = ({ search }: ParsedLocation) => stringifySearch({ ...readSearchParams(search) });
  return (
    isResults(from) &&
    isResults(to) &&
    from.pathname !== to.pathname &&
    results(from) === results(to)
  );
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}

const navLink =
  'inline-flex min-h-11 items-center rounded-[10px] px-3 text-[15px] font-semibold text-muted hover:text-ink aria-[current=page]:bg-ground aria-[current=page]:text-ink';

function Layout() {
  const onResults = useSearch({ from: '/_results', shouldThrow: false }) !== undefined;
  return (
    <>
      <header className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-line bg-card px-4 py-3 sm:px-6">
        <Link to="/" className="inline-flex min-h-11 items-center gap-2.5 text-lg font-bold">
          <Logo />
          Job Radar
        </Link>
        {onResults && <SearchBox />}
        <nav aria-label="Main" className="ml-auto flex gap-2">
          <Link
            to="/"
            activeOptions={{ exact: true, includeSearch: false }}
            aria-current={onResults ? 'page' : undefined}
            className={navLink}
          >
            Search
          </Link>
          <Link to="/account" className={navLink}>
            Account
          </Link>
        </nav>
      </header>
      <Outlet />
    </>
  );
}

function NotFound() {
  return (
    <Page title="Page not found">
      <p>There's nothing at this address. The link may be incomplete or out of date.</p>
      <Link to="/" className={primaryButton}>
        Go to search
      </Link>
    </Page>
  );
}

function PageError() {
  return (
    <Page title="This page didn't load">
      <p>The site may have been updated while you had it open. Reloading usually fixes it.</p>
      <button type="button" className={primaryButton} onClick={() => window.location.reload()}>
        Reload
      </button>
    </Page>
  );
}
