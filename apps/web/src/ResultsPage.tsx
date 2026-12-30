import {
  WORKPLACE_LABELS,
  WORKPLACE_TYPES,
  type RoleFilters,
  type WorkplaceType,
} from '@radar/shared';
import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  getRouteApi,
  Link,
  useLocation,
  useNavigate,
  useParams,
  useRouter,
} from '@tanstack/react-router';
import { memo, useEffect, useId, useRef, type CSSProperties, type ReactNode } from 'react';
import type { Role } from './api.js';
import { DaysOpen } from './DaysOpen.js';
import {
  Chips,
  FilterFields,
  FilterScreen,
  PAY_NOTE,
  SortSelect,
  UnknownPay,
  type Change,
} from './Filters.js';
import { countText, listedText, payText, placeText, sinceText } from './format.js';
import { isLate } from './late.js';
import {
  floorText,
  PayAxis,
  PayGrid,
  PayMark,
  payPosition,
  PaySlider,
  usePayFloor,
} from './pay.js';
import { readRoleId, RolePanel, useRole } from './RolePanel.js';
import {
  NO_FILTERS,
  readSearchParams,
  toFilters,
  withoutWorkplace,
  type SearchParams,
} from './searchParams.js';
import {
  Icon,
  Message,
  Notice,
  primaryButton,
  secondaryButton,
  textButton,
  useIsWide,
  usePageTitle,
} from './ui.js';
import { useLastVisit } from './visit.js';
import { workplaceClass, WorkplaceTile } from './workplace.js';

const route = getRouteApi('/_results');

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

type Counts = Record<WorkplaceType, number>;

/**
 * How many roles match in each workplace, given the other filters. Without a workplace filter
 * the list's own total saves the fourth question. Waits for the list, which matters more.
 */
function useWorkplaceCounts(filters: RoleFilters, total: number | null) {
  const { api } = route.useRouteContext();
  const others = withoutWorkplace(filters);
  return useQuery({
    queryKey: ['workplaces', others],
    queryFn: async ({ signal }): Promise<Counts> => {
      const count = (type: WorkplaceType) =>
        api.countRoles({ ...others, workplace: [type] }, signal);
      const rest = filters.workplace || total === null ? count('unknown') : null;
      const [remote, hybrid, onsite] = await Promise.all([
        count('remote'),
        count('hybrid'),
        count('onsite'),
      ]);
      const unknown =
        rest === null ? Math.max(0, (total ?? 0) - remote - hybrid - onsite) : await rest;
      return { remote, hybrid, onsite, unknown };
    },
    enabled: total !== null,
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

  const listed = query.data && !query.isPlaceholderData ? total : null;
  const counts = useWorkplaceCounts(filters, listed);
  const payNote = useId();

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

  const [floor, setFloor] = usePayFloor(params.pay, change);

  /** For buttons that go away once used: the focus moves to the number of roles. */
  const changeAndLeave: Change = (changes) => {
    change(changes);
    heading.current?.focus({ preventScroll: true });
  };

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

  const results = (
    <main className="flex min-w-0 flex-1 flex-col gap-4 px-4 py-6 sm:px-6">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 max-sm:justify-between">
        <h1
          ref={heading}
          tabIndex={-1}
          aria-live="polite"
          className="text-[28px] leading-10 font-semibold tracking-[-0.035em] sm:text-[32px]"
        >
          {query.data ? countText(total) : 'Roles'}
        </h1>
        {since !== null && (
          <div role="group" aria-label="Show" className="flex gap-1">
            <Choice on={!onlyNew} onClick={() => change({ new: undefined })}>
              All
            </Choice>
            <Choice on={onlyNew} onClick={() => change({ new: '1' })}>
              New <span className="max-sm:sr-only">since {sinceText(since)}</span>
            </Choice>
          </div>
        )}
        {wide && <SortSelect params={params} change={change} className="ml-auto text-[15px]" />}
      </div>
      <WorkplaceBand
        chosen={params.workplace}
        counts={counts.data}
        old={query.isPlaceholderData || counts.isPlaceholderData}
        change={change}
      />
      {filtered && (
        <div className="flex flex-wrap items-center gap-2">
          <Chips params={params} change={changeAndLeave} />
        </div>
      )}
      {query.data && <LateCrawl />}
      <Unstated
        chosen={params.workplace}
        count={counts.data?.unknown}
        failed={counts.isError}
        old={counts.isPlaceholderData}
        change={changeAndLeave}
      />

      <div
        className="group/list @container"
        data-floor={floor === undefined ? undefined : ''}
        style={{ '--floor': `${payPosition(floor ?? 0)}%` } as CSSProperties}
      >
        <div className="hidden @scale:block">
          <div className="mb-2 w-fit">
            <UnknownPay params={params} change={change} />
          </div>
          <div className={`${ROW} items-end border-b border-line px-2 py-2 text-sm text-muted`}>
            <span className="col-span-2">Role</span>
            <div>
              <span aria-hidden="true" className="font-semibold whitespace-nowrap text-ink">
                {floorText(floor)}
              </span>
              <PaySlider value={floor} onChange={setFloor} note={payNote} />
              <PayAxis few />
              <span id={payNote} className="sr-only">
                {PAY_NOTE}
              </span>
            </div>
            <span className="text-center leading-tight">Days open</span>
          </div>
        </div>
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
              className={`border-t border-line @scale:border-t-0 ${query.isPlaceholderData ? 'opacity-50' : ''}`}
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
              <div className="flex flex-wrap items-center gap-4 pt-6">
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
            <p className="max-w-prose pt-6 text-sm text-muted">
              Bars run from $75k to $325k. One with a square end goes on beyond that. Canadian pay
              is outlined and in Canadian dollars, so don't compare it with US pay. A ring is full
              when we flag the role as a possible ghost job: at 90 days, or 45 after a repost.
            </p>
          </>
        )}
      </div>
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
    <div className="flex min-h-[calc(100dvh-4.3125rem)] items-stretch max-wide:mx-auto max-wide:max-w-3xl">
      {wide && (
        <aside aria-label="Filters" className="w-56 flex-none border-r border-line full:w-62">
          <div className="sticky top-0 max-h-dvh overflow-y-auto p-6">
            <FilterFields params={params} change={change} />
          </div>
        </aside>
      )}
      {results}
      {wide && (openId !== undefined || roles.length > 0) && (
        <div className="w-80 flex-none border-l border-line full:w-[clamp(24rem,27vw,34rem)]">
          <div className="sticky top-0">
            {openId === undefined ? (
              <aside aria-label="Role details" className="px-6 py-16 text-center text-muted">
                <p>Choose a role to see its details here.</p>
              </aside>
            ) : (
              panel
            )}
          </div>
        </div>
      )}
      {!wide && openId !== undefined && panel}
      {screenOpen && (
        <FilterScreen
          params={params}
          change={change}
          floor={floor}
          setFloor={setFloor}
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
      return at !== null && isLate(at) ? at : null;
    },
  });
  if (!lateSince) return null;
  return (
    <Notice role="status">
      Roles were last updated {sinceText(lateSince)}. Our nightly check is late, so new roles may be
      missing and some of these may have closed.
    </Notice>
  );
}

interface BandProps {
  chosen: SearchParams['workplace'];
  /** Missing until they are known, or when they couldn't be read. The buttons work without. */
  counts: Counts | undefined;
  old: boolean;
  change: Change;
}

/** The workplace filter: one button each, as wide as its share of the roles. */
function WorkplaceBand({ chosen, counts, old, change }: BandProps) {
  return (
    <div
      role="group"
      aria-label="Workplace"
      className={`flex gap-1 max-[21rem]:grid max-[21rem]:grid-cols-2 ${old ? 'opacity-50' : ''}`}
    >
      {WORKPLACE_TYPES.map((type) => {
        const on = chosen?.includes(type) ?? false;
        const plain = chosen && !on;
        return (
          <button
            key={type}
            type="button"
            aria-pressed={on}
            onClick={() =>
              change(({ workplace = [] }) => ({
                workplace: on ? workplace.filter((w) => w !== type) : [...workplace, type],
              }))
            }
            style={{ flexGrow: Math.max(counts?.[type] ?? 1, 1) }}
            className={`relative flex min-h-15 min-w-19 basis-0 cursor-pointer flex-col justify-between rounded-control border px-2 py-2 text-left sm:min-w-23 sm:px-3 ${workplaceClass(type)} ${plain ? 'border-soft bg-soft text-muted' : 'border-(--edge) bg-(--fill) text-(--on-fill)'}`}
          >
            <span className="min-h-5.5 text-xl leading-[1.1] font-semibold tabular-nums">
              {counts?.[type].toLocaleString('en-US')}
            </span>{' '}
            <span className="text-[13px] font-medium whitespace-nowrap sm:text-sm">
              {WORKPLACE_LABELS[type]}
            </span>
            {on && <Icon name="check" className="absolute top-2 right-2 size-4" />}
          </button>
        );
      })}
    </div>
  );
}

/** Says how many roles a workplace filter leaves out only because they don't state one. */
function Unstated(props: {
  chosen: SearchParams['workplace'];
  count: number | undefined;
  failed: boolean;
  old: boolean;
  change: Change;
}) {
  const { chosen, count, failed, old, change } = props;
  if (!chosen || chosen.includes('unknown') || (!failed && !count)) return null;
  const one = !failed && count === 1;
  return (
    <div
      role="status"
      className={`flex flex-wrap items-center gap-x-3 text-[15px] ${old ? 'opacity-50' : ''}`}
    >
      <p>
        {failed
          ? "Roles that don't state a workplace are left out."
          : `${countText(count ?? 0).replace(' ', ' more ')} ${one ? "matches but doesn't" : "match but don't"} state a workplace.`}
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
      className="min-h-10 cursor-pointer rounded-lg px-3 text-[15px] font-semibold text-muted hover:text-ink aria-pressed:bg-soft aria-pressed:text-ink"
    >
      {props.children}
    </button>
  );
}

/**
 * Icon, role and days open, with the pay under the role. In a list with the room for it, the
 * pay has a column of its own, on one scale under the slider. The heading shares these columns.
 */
const ROW =
  'grid grid-cols-[2.25rem_minmax(0,1fr)_2.5rem] gap-x-3 @scale:grid-cols-[2.25rem_minmax(0,1fr)_clamp(10.75rem,29cqw,15.625rem)_2.5rem]';

const flag =
  'rounded-md border border-dashed border-field px-1.5 text-[13px] font-medium whitespace-nowrap text-ink';

interface RowProps {
  role: Role;
  from: 'list' | 'role';
  isNew: boolean;
}

const RoleRow = memo(function RoleRow({ role, from, isNew }: RowProps) {
  const pay = payText(role);
  const hasPay = role.pay_min !== null || role.pay_max !== null;
  // Starts above the bar, but never so far right that it doesn't fit.
  const payStart = `max(0%, min(${payPosition(role.pay_min ?? role.pay_max ?? 100_000)}%, 100% - ${pay.length}ch))`;
  return (
    <li
      className={`${ROW} ${workplaceClass(role.workplace_type)} relative items-start border-b border-line bg-(--row) py-4 [--row:var(--color-ground)] hover:[--row:var(--color-soft)] has-[[aria-current]]:[--row:var(--color-soft)] @scale:items-center @scale:px-2 @scale:py-0`}
    >
      <WorkplaceTile type={role.workplace_type} />
      <div className="flex min-w-0 flex-col gap-1 @scale:py-3">
        <h2 className="leading-[1.3] font-semibold tracking-[-0.01em] text-pretty break-words">
          {/* The link covers the whole row. */}
          <Link
            data-title
            to="/roles/$id"
            params={{ id: String(role.id) }}
            search={(old) => readSearchParams(old)}
            state={{ roleFrom: from }}
            resetScroll={false}
            activeOptions={{ exact: true, includeSearch: false }}
            className="after:absolute after:inset-0 after:z-1"
          >
            {role.title}
          </Link>
        </h2>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {isNew && (
            <span className="rounded-md bg-brand px-1.5 py-px text-[13px] font-semibold text-on-brand">
              New
            </span>
          )}
          {role.is_repost && <span className={flag}>Reposted</span>}
          {role.is_ghost_suspect && <span className={flag}>Possible ghost</span>}
          <p className="min-w-0 text-sm break-words text-muted">{role.company}</p>
          <p className="min-w-0 basis-full text-sm break-words text-muted">
            <span>{placeText(role)}</span>
            {role.workplace_type === 'unknown' && (
              <span className="sr-only"> (workplace not stated)</span>
            )}
            <span className="whitespace-nowrap">
              <span aria-hidden="true"> · </span>
              <span>{listedText(role)}</span>
            </span>
          </p>
        </div>
      </div>
      <div className="relative col-start-2 row-start-2 mt-2 flex flex-col justify-center gap-1.5 self-stretch @scale:col-start-3 @scale:row-start-1 @scale:mt-0 @scale:min-h-18">
        <PayGrid className="hidden @scale:block" />
        <span
          aria-hidden="true"
          className="absolute inset-y-0 left-(--floor) -ml-px hidden w-0.5 bg-ink @scale:group-data-floor/list:block"
        />
        <p
          className={`relative w-fit bg-(--row) whitespace-nowrap tabular-nums @scale:left-(--start) @scale:text-[15px] ${hasPay ? 'font-semibold' : 'text-muted'}`}
          style={{ '--start': payStart } as CSSProperties}
        >
          {pay}
        </p>
        {hasPay && (
          <span
            aria-hidden="true"
            className="relative block h-2 rounded-full bg-soft @scale:bg-transparent"
          >
            <PayMark pay={role} />
            <span className="absolute -inset-y-1 left-(--floor) -ml-px hidden w-0.5 bg-ink group-data-floor/list:block @scale:hidden" />
          </span>
        )}
      </div>
      <DaysOpen
        role={role}
        className="col-start-3 row-start-1 size-10 text-[13px] @scale:col-start-4"
      />
    </li>
  );
});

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
        <div key={i} className="flex gap-3 border-b border-line py-4 @scale:px-2">
          <div className="size-9 rounded-control bg-line" />
          <div className="flex flex-1 flex-col gap-2 py-1">
            <div className={`h-3.5 rounded bg-line ${width}`} />
            <div className="h-3 w-2/5 rounded bg-line" />
          </div>
          <div className="size-10 rounded-full border-3 border-line" />
        </div>
      ))}
    </div>
  );
}
