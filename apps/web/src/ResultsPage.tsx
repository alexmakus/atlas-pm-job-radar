import { defaultSort, type RoleFilters, type Sort } from '@radar/shared';
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { getRouteApi } from '@tanstack/react-router';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Role } from './api.js';
import { countText, initials, listedText, payText, placeText, sinceText } from './format.js';
import { readSearchParams, toFilters, type SearchParams } from './searchParams.js';
import { primaryButton, secondaryButton, usePageTitle } from './ui.js';
import { useLastVisit } from './visit.js';

const route = getRouteApi('/');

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
  const navigate = route.useNavigate();
  const since = useLastVisit();
  const query = useRoles(toFilters(params, since));
  usePageTitle(params.q ? `“${params.q}”` : 'Search');

  const list = useRef<HTMLUListElement>(null);
  const focusAt = useRef<number | null>(null);
  const roles = query.data?.pages.flatMap((page) => page.roles) ?? [];
  const total = query.data?.pages[0]?.total ?? roles.length;
  const onlyNew = params.new === '1' && since !== null;

  // After "Show more", go on from the first new row.
  useEffect(() => {
    if (focusAt.current === null || roles.length <= focusAt.current) return;
    const next = list.current?.children[focusAt.current];
    next?.querySelector<HTMLElement>('[data-title]')?.focus({ preventScroll: true });
    focusAt.current = null;
  }, [roles.length]);

  /** Undefined takes a setting out of the address. */
  function change(changes: SearchParams) {
    void navigate({ search: (old) => readSearchParams({ ...old, ...changes }) });
  }

  function showMore() {
    focusAt.current = roles.length;
    void query.fetchNextPage();
  }

  return (
    <main className="mx-auto max-w-3xl border-line bg-card sm:my-6 sm:rounded-2xl sm:border">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-4 py-3 sm:px-5">
        <h1 aria-live="polite" className="text-xl font-bold">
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
        <select
          aria-label="Sort"
          value={params.sort ?? defaultSort(params.q)}
          onChange={(event) => {
            const sort = event.target.value as Sort;
            change({ sort: sort === defaultSort(params.q) ? undefined : sort });
          }}
          className="ml-auto min-h-11 rounded-[10px] border border-field bg-card px-2.5 text-[15px]"
        >
          {params.q && <option value="relevance">Best match</option>}
          <option value="newest">Newest first</option>
          <option value="pay">Highest pay</option>
        </select>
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
        <NoRoles q={params.q} since={onlyNew ? since : null} change={change} />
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

function RoleRow({ role, isNew }: { role: Role; isNew: boolean }) {
  const hasPay = role.pay_min !== null || role.pay_max !== null;
  return (
    <li className="relative flex gap-3.5 border-b border-line px-4 py-4 last:border-b-0 hover:bg-soft sm:px-5">
      <span
        aria-hidden="true"
        className="flex size-10 flex-none items-center justify-center rounded-[10px] border border-line bg-ground text-sm font-bold text-muted"
      >
        {initials(role.company)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <h2 className="leading-snug font-semibold text-pretty">
          {role.url ? (
            // The link covers the whole row.
            <a
              data-title
              href={role.url}
              target="_blank"
              rel="noopener noreferrer"
              className="after:absolute after:inset-0"
            >
              {role.title}
              <span className="sr-only"> (opens the employer's posting in a new tab)</span>
            </a>
          ) : (
            <span data-title tabIndex={-1}>
              {role.title}
            </span>
          )}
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

function Message(props: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 px-6 py-12">
      <h2 className="text-xl font-bold">{props.title}</h2>
      <p className="text-muted">{props.children}</p>
      {props.action}
    </div>
  );
}

function NoRoles(props: {
  q: string | undefined;
  since: number | null;
  change: (changes: { q?: undefined; new?: undefined }) => void;
}) {
  if (props.since !== null) {
    return (
      <Message
        title={`Nothing new since ${sinceText(props.since)}`}
        action={
          <button
            type="button"
            className={secondaryButton}
            onClick={() => props.change({ new: undefined })}
          >
            {props.q ? 'Show all matching roles' : 'Show all roles'}
          </button>
        }
      >
        {props.q
          ? `No role matching “${props.q}” has appeared since then.`
          : 'We check employers once a night.'}
      </Message>
    );
  }
  if (props.q) {
    return (
      <Message
        title={`No open roles match “${props.q}”`}
        action={
          <button
            type="button"
            className={primaryButton}
            onClick={() => props.change({ q: undefined })}
          >
            Clear search
          </button>
        }
      >
        Every word has to appear in the title, company or description. Try fewer words.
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
