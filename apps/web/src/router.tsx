import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  type ParsedLocation,
  type RouterHistory,
  useLocation,
  useNavigate,
  useSearch,
} from '@tanstack/react-router';
import { AccountPage } from './AccountPage.js';
import { AdminPage } from './AdminPage.js';
import type { Api } from './api.js';
import type { AuthClient } from './auth.js';
import { ConnectPage } from './ConnectPage.js';
import { ResultsPage } from './ResultsPage.js';
import { SchemeSwitch } from './SchemeSwitch.js';
import { SearchBox } from './SearchBox.js';
import { readSearchParams } from './searchParams.js';
import { Icon, Logo, NotFound, Page, primaryButton, secondaryButton, useIsWide } from './ui.js';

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
    const { auth, api, email } = rootRoute.useRouteContext();
    return <AccountPage auth={auth} api={api} email={email} />;
  },
});

/** Supabase sends members here (its authorization path) when an AI app asks to connect. */
const connectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/oauth/consent',
  validateSearch: ({ authorization_id: id }): { authorization_id?: string } =>
    typeof id === 'string' && id ? { authorization_id: id } : {},
  component: function Connect() {
    const { auth, email } = rootRoute.useRouteContext();
    const { authorization_id: id } = connectRoute.useSearch();
    return <ConnectPage auth={auth} email={email} id={id} />;
  },
});

const adminRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/admin',
  component: AdminPage,
});

const routeTree = rootRoute.addChildren([
  resultsRoute.addChildren([searchRoute, roleRoute]),
  accountRoute,
  connectRoute,
  adminRoute,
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
  'inline-flex min-h-11 items-center rounded-control px-3 text-[15px] font-medium text-muted hover:text-ink aria-[current=page]:text-ink';

function Layout() {
  const onResults = useSearch({ from: '/_results', shouldThrow: false }) !== undefined;
  const wide = useIsWide();
  // On a phone the search box takes the words' place.
  const words = onResults ? 'max-sm:sr-only' : undefined;
  return (
    <>
      <header className="flex items-center gap-2 border-b border-line px-4 py-3 sm:gap-4 sm:px-6">
        <Link
          to="/"
          className="inline-flex min-h-11 flex-none items-center gap-3 rounded-control text-lg font-semibold tracking-tight wide:w-50 full:w-56"
        >
          <Logo />
          <span className={words}>Job Radar</span>
        </Link>
        {onResults && <SearchBox />}
        {onResults && !wide && <FiltersButton />}
        <nav aria-label="Main" className="ml-auto flex flex-none items-center wide:gap-2">
          <SchemeSwitch className="mr-2 hidden wide:block" />
          {(wide || !onResults) && (
            <Link
              to="/"
              activeOptions={{ exact: true, includeSearch: false }}
              aria-current={onResults ? 'page' : undefined}
              className={navLink}
            >
              Search
            </Link>
          )}
          <Link to="/account" className={`${navLink} ${onResults ? 'max-sm:px-2.5' : ''}`}>
            {onResults && <Icon name="account" className="size-5.5 sm:hidden" />}
            <span className={words}>Account</span>
          </Link>
        </nav>
      </header>
      <Outlet />
    </>
  );
}

/** Opens the filter screen, which ResultsPage shows for as long as the state is there. */
function FiltersButton() {
  const navigate = useNavigate();
  const { href } = useLocation();
  return (
    <button
      type="button"
      className={`${secondaryButton} flex-none gap-2 max-sm:w-11 max-sm:px-0`}
      onClick={() =>
        void navigate({
          to: '.',
          search: (old) => old,
          state: { filtersFrom: href },
          resetScroll: false,
        })
      }
    >
      <Icon name="filters" className="size-4.5" />
      <span className="max-sm:sr-only">Filters</span>
    </button>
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
