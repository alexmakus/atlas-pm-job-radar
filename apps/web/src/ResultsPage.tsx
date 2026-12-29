import type { RoleFilters } from '@radar/shared';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  getRouteApi,
  Link,
  useLocation,
  useNavigate,
  useParams,
  useRouter,
} from '@tanstack/react-router';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Role } from './api.js';
import { Chips, FilterFields, FilterScreen, SortSelect, type Change } from './Filters.js';
import { countText, initials, listedText, payText, placeText, sinceText } from './format.js';
import { readRoleId, RolePanel, useRole } from './RolePanel.js';
import { NO_FILTERS, readSearchParams, toFilters, unstatedFilters } from './searchParams.js';
import {
  Message,
  primaryButton,
  secondaryButton,
  textButton,
  useIsWide,
  usePageTitle,
} from './ui.js';
import { useLastVisit } from './visit.js';

const route = getRouteApi('/_results');

/** The nightly crawl can start up to 11 hours late, so a longer gap means one was missed. */
const LATE_AFTER = 36 * 60 * 60 * 1000;

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** Set while the phone's filter screen is open: the address it was opened from. */
    filtersFrom?: string;
    /** Set when a role was opened by a click: whether another role was open then. */
    roleFrom?: 'list' | 'role';
  }
}

function useRoles(filters: RoleFilters) {
  const { api } = route.useRouteContext();
  return useInfiniteQuery({
    queryKey: ['roles', filters],
    queryFn: ({ pageParam, signal }) => api.searchRoles(filters, pageParam, signal),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.next_cursor,
    // Keeps the old list on screen, dimmed, while the next one loads.
    placeholderData: keepPreviousData,
  });
}

export function ResultsPage() {
  const params = route.useSearch();
  const navigate = useNavigate();
  const router = useRouter();
  const location = useLocation();
  const wide = useIsWide();
  const since = useLastVisit();
  const filters = toFilters(params, since);
  const query = useRoles(filters);
  const { id: openId } = useParams({ strict: false });
  const roleId = openId === undefined ? null : readRoleId(openId);
  const role = useRole(roleId);
  usePageTitle(
    openId === undefined
      ? params.q
        ? `“${params.q}”`
        : 'Search'
      : role.data
        ? `${role.data.title} at ${role.data.company}`
        : 'Role',
  );

  const heading = useRef<HTMLHeadingElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null);
  const roles = query.data?.pages.flatMap((page) => page.roles) ?? [];
  const total = query.data?.pages[0]?.total ?? roles.length;
  const onlyNew = params.new === '1' && since !== null;
  const filtered = Object.keys(NO_FILTERS).some((key) => params[key as keyof typeof NO_FILTERS]);

  // After "Show more", go on from the first new row.
  useEffect(() => {
    if (focusAt.current === null || roles.length <= focusAt.current) return;
    const next = list.current?.children[focusAt.current];
    next?.querySelector<HTMLElement>('[data-title]')?.focus({ preventScroll: true });
    focusAt.current = null;
  }, [roles.length]);

  // The filter screen has its own entry in the browser's history, so Back closes it. What
  // changes in it stays in that one entry.
  const { filtersFrom, roleFrom } = location.state;
  const screenOpen = !wide && filtersFrom !== undefined;

  const change: Change = (changes) => {
    void navigate({
      to: '.',
      search: (old) =>
        readSearchParams({ ...old, ...(typeof changes === 'function' ? changes(old) : changes) }),
      ...(screenOpen && { replace: true, state: { filtersFrom }, resetScroll: false }),
    });
  };

  /** For buttons that go away once used: the focus moves to the number of roles. */
  const changeAndLeave: Change = (changes) => {
    change(changes);
    heading.current?.focus({ preventScroll: true });
  };

  function openScreen() {
    void navigate({
      to: '.',
      search: (old) => old,
      state: { filtersFrom: location.href },
      resetScroll: false,
    });
  }

  function closeScreen() {
    if (location.href === filtersFrom) router.history.back();
    else void navigate({ to: '.', search: (old) => old, replace: true });
  }

  function closeRole() {
    if (!wide && roleFrom === 'list') {
      router.history.back();
      return;
    }
    const row = list.current?.querySelector<HTMLElement>('a[aria-current]');
    void navigate({ to: '/', search: (old) => old, replace: !wide, resetScroll: false });
    if (wide) (row ?? heading.current)?.focus({ preventScroll: true });
  }

  function showMore() {
    focusAt.current = roles.length;
    void query.fetchNextPage();
  }

  const chips = <Chips params={params} change={changeAndLeave} />;

  const results = (
    <main className="@container min-w-0 flex-1 border-line bg-card sm:my-6 sm:rounded-2xl sm:border">
      {!wide && (
        <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3 sm:px-5">
          <button type="button" className={`${secondaryButton} gap-2`} onClick={openScreen}>
            <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4.5 flex-none">
              <path
                d="M4 7h16M7 12h10M10 17h4"
                className="fill-none stroke-current"
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
            Filters
          </button>
          {chips}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 sm:px-5">
        <h1 ref={heading} tabIndex={-1} aria-live="polite" className="text-xl font-bold">
          {query.data ? countText(total) : 'Roles'}
        </h1>
        {since !== null && (
          <div role="group" aria-label="Show" className="flex gap-0.5 rounded-[10px] bg-line p-0.5">
            <Choice on={!onlyNew} onClick={() => change({ new: undefined })}>
              All
            </Choice>
            <Choice on={onlyNew} onClick={() => change({ new: '1' })}>
              New <span className="max-sm:sr-only">since {sinceText(since)}</span>
            </Choice>
          </div>
        )}
        {wide && <SortSelect params={params} change={change} className="ml-auto text-[15px]" />}
        {wide && filtered && (
          <div className="flex w-full flex-wrap items-center gap-2">{chips}</div>
        )}
      </div>
      {query.data && <LateCrawl />}
      <Unstated filters={filters} change={changeAndLeave} />

      {query.isPending ? (
        <Loading />
      ) : !query.data ? (
        <Message
          title="We couldn't load roles"
          action={
            <button type="button" className={primaryButton} onClick={() => void query.refetch()}>
              Try again
            </button>
          }
        >
          Check your connection and try again. Your search is still set.
        </Message>
      ) : roles.length === 0 ? (
        <NoRoles
          q={params.q}
          filtered={filtered}
          since={onlyNew ? since : null}
          change={changeAndLeave}
        />
      ) : (
        <>
          <ul
            ref={list}
            aria-busy={query.isPlaceholderData}
            className={query.isPlaceholderData ? 'opacity-50' : undefined}
          >
            {roles.map((role) => (
              <RoleRow
                key={role.id}
                role={role}
                from={openId === undefined ? 'list' : 'role'}
                isNew={since !== null && Date.parse(role.first_seen_at) > since}
              />
            ))}
          </ul>
          {query.hasNextPage && !query.isPlaceholderData && (
            <div className="flex flex-wrap items-center gap-4 px-4 py-5 sm:px-5">
              <button
                type="button"
                className={secondaryButton}
                aria-disabled={query.isFetchingNextPage}
                onClick={() => !query.isFetchingNextPage && showMore()}
              >
                {query.isFetchingNextPage ? 'Loading…' : 'Show more roles'}
              </button>
              <p role="status" className="text-sm text-muted">
                {query.isFetchNextPageError
                  ? "We couldn't load more. Check your connection and try again."
                  : `Showing ${roles.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')}`}
              </p>
            </div>
          )}
        </>
      )}
    </main>
  );

  const panel = (
    <RolePanel
      key={openId}
      id={roleId}
      query={role}
      wide={wide}
      takeFocus={roleFrom !== undefined}
      onClose={closeRole}
    />
  );

  return (
    <div className="mx-auto flex max-w-3xl items-start min-[900px]:max-w-[90rem] min-[900px]:gap-4 min-[900px]:pr-4 xl:gap-6 xl:pr-6">
      {wide && (
        <aside
          aria-label="Filters"
          className="sticky top-0 max-h-dvh -mr-4 w-64 flex-none overflow-y-auto px-5 py-6 xl:-mr-6 xl:w-72 xl:px-6"
        >
          <FilterFields params={params} change={change} />
        </aside>
      )}
      {results}
      {wide && (openId !== undefined || roles.length > 0) && (
        <div className="sticky top-6 my-6 min-w-0 flex-[1.3]">
          {openId === undefined ? (
            <p className="rounded-2xl border border-line px-6 py-16 text-center text-muted">
              Choose a role to see its details here.
            </p>
          ) : (
            panel
          )}
        </div>
      )}
      {!wide && openId !== undefined && panel}
      {screenOpen && (
        <FilterScreen
          params={params}
          change={change}
          onClose={closeScreen}
          showText={
            query.data && !query.isPlaceholderData ? `Show ${countText(total)}` : 'Show roles'
          }
        />
      )}
    </div>
  );
}

/** Says when the roles are out of date. If we can't find out, the list is still useful without it. */
function LateCrawl() {
  const { api } = route.useRouteContext();
  const { data: lateSince } = useQuery({
    queryKey: ['late-crawl'],
    // Compared here, so that a tab left open overnight notices when it is next looked at.
    queryFn: async ({ signal }) => {
      const at = await api.lastCrawl(signal);
      return at !== null && Date.now() - at > LATE_AFTER ? at : null;
    },
  });
  if (!lateSince) return null;
  return (
    <p
      role="status"
      className="border-b border-line bg-warn-soft px-4 py-2.5 text-[15px] text-warn sm:px-5"
    >
      Roles were last updated {sinceText(lateSince)}. Our nightly check is late, so new roles may be
      missing and some of these may have closed.
    </p>
  );
}

/** Says how many roles a workplace filter leaves out only because they don't state one. */
function Unstated({ filters, change }: { filters: RoleFilters; change: Change }) {
  const { api } = route.useRouteContext();
  const unstated = unstatedFilters(filters);
  const count = useQuery({
    queryKey: ['count', unstated],
    queryFn: ({ signal }) => api.countRoles(unstated ?? {}, signal),
    enabled: unstated !== null,
    placeholderData: keepPreviousData,
  });
  if (!unstated || (!count.isError && !count.data)) return null;
  const one = count.data === 1;
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-3 border-b border-line px-4 py-1.5 text-[15px] sm:px-5 ${count.isPlaceholderData ? 'opacity-50' : ''}`}
    >
      <p>
        {count.isError
          ? "Roles that don't state a workplace are left out."
          : `${countText(count.data ?? 0).replace(' ', ' more ')} ${one ? "matches but doesn't" : "match but don't"} state a workplace.`}
      </p>
      <button
        type="button"
        className={textButton}
        onClick={() => change((old) => ({ workplace: [...(old.workplace ?? []), 'unknown'] }))}
      >
        {one ? 'Include it' : 'Include them'}
      </button>
    </div>
  );
}

function Choice(props: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={props.on}
      onClick={props.onClick}
      className="min-h-10 cursor-pointer rounded-lg px-3.5 text-[15px] font-semibold text-ink aria-pressed:bg-card"
    >
      {props.children}
    </button>
  );
}

const tag = 'rounded-md px-2 py-0.5 text-[13px] font-semibold whitespace-nowrap';

function RoleRow({ role, from, isNew }: { role: Role; from: 'list' | 'role'; isNew: boolean }) {
  const hasPay = role.pay_min !== null || role.pay_max !== null;
  return (
    <li className="relative flex gap-3.5 border-b border-line px-4 py-4 last:border-b-0 hover:bg-soft has-[[aria-current]]:bg-soft sm:px-5">
      <span
        aria-hidden="true"
        className="flex size-10 flex-none items-center justify-center rounded-[10px] @max-[21rem]:hidden border border-line bg-ground text-sm font-bold text-muted"
      >
        {initials(role.company)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="leading-snug font-semibold text-pretty">
          {/* The link covers the whole row. */}
          <Link
            data-title
            to="/roles/$id"
            params={{ id: String(role.id) }}
            search={(old) => readSearchParams(old)}
            state={{ roleFrom: from }}
            resetScroll={false}
            activeOptions={{ exact: true, includeSearch: false }}
            className="after:absolute after:inset-0"
          >
            {role.title}
          </Link>
        </h2>
        <p className="text-[15px]">{role.company}</p>
        <p className="text-sm break-words text-muted">{placeText(role)}</p>
        <p className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
          <span className={`text-[15px] font-semibold ${hasPay ? '' : 'text-muted'}`}>
            {payText(role)}
          </span>
          {role.is_repost && <span className={`${tag} bg-warn-soft text-warn`}>Reposted</span>}
          {role.is_ghost_suspect && (
            <span className={`${tag} bg-warn-soft text-warn`}>Open {role.days_open} days</span>
          )}
        </p>
      </div>
      <div className="flex flex-none flex-col items-end gap-1.5 text-sm text-muted">
        {listedText(role)}
        {isNew && <span className={`${tag} bg-accent text-on-accent`}>New</span>}
      </div>
    </li>
  );
}

function NoRoles(props: {
  q: string | undefined;
  filtered: boolean;
  since: number | null;
  change: Change;
}) {
  const { q, filtered, change } = props;
  const search = [q && `“${q}”`, filtered && 'your filters'].filter(Boolean).join(' and ');
  if (props.since !== null) {
    return (
      <Message
        title={`Nothing new since ${sinceText(props.since)}`}
        action={
          <button
            type="button"
            className={secondaryButton}
            onClick={() => change({ new: undefined })}
          >
            {search ? 'Show all matching roles' : 'Show all roles'}
          </button>
        }
      >
        {search
          ? `No role matching ${search} has appeared since then.`
          : 'We check employers once a night.'}
      </Message>
    );
  }
  if (search) {
    return (
      <Message
        title={`No open roles match ${search}`}
        action={
          <div className="flex flex-wrap gap-3">
            {filtered && (
              <button type="button" className={primaryButton} onClick={() => change(NO_FILTERS)}>
                Clear filters
              </button>
            )}
            {q && (
              <button
                type="button"
                className={filtered ? secondaryButton : primaryButton}
                onClick={() => change({ q: undefined })}
              >
                Clear search
              </button>
            )}
          </div>
        }
      >
        {filtered
          ? 'Try removing a filter above, or start again.'
          : 'Every word has to appear in the title, company or description. Try fewer words.'}
      </Message>
    );
  }
  return <Message title="No open roles yet">Roles appear here after the nightly check.</Message>;
}

function Loading() {
  return (
    <div
      role="status"
      aria-label="Loading roles"
      className="animate-pulse motion-reduce:animate-none"
    >
      {['w-4/5', 'w-3/5', 'w-3/4', 'w-1/2', 'w-2/3', 'w-3/5'].map((width, i) => (
        <div key={i} className="flex gap-3.5 border-b border-line px-4 py-4 sm:px-5">
          <div className="size-10 rounded-[10px] bg-line" />
          <div className="flex flex-1 flex-col gap-2.5 py-1">
            <div className={`h-3.5 rounded bg-line ${width}`} />
            <div className="h-3 w-2/5 rounded bg-line" />
            <div className="h-3 w-1/4 rounded bg-line" />
          </div>
        </div>
      ))}
    </div>
  );
}
