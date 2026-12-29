import {
  COUNTY_NAMES,
  FAMILY_LABELS,
  isFamily,
  isLevel,
  LEVEL_LABELS,
  WORKPLACE_LABELS,
  type WorkplaceType,
} from '@radar/shared';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { getRouteApi, Link } from '@tanstack/react-router';
import { useEffect, useEffectEvent, useId, useRef, useState, type ReactNode } from 'react';
import type { ClosedRole, OpenRole, RoleDetail } from './api.js';
import {
  employmentText,
  excerptText,
  openText,
  payText,
  postedText,
  whenText,
  withDate,
} from './format.js';
import { CloseIcon, Message, primaryButton, Screen, secondaryButton, textButton } from './ui.js';

const route = getRouteApi('/_results');

/** The number in a role's address, or null when it can't be one. */
export const readRoleId = (id: string): number | null =>
  /^[1-9]\d{0,14}$/.test(id) ? Number(id) : null;

export function useRole(id: number | null) {
  const { api } = route.useRouteContext();
  return useQuery({
    queryKey: ['role', id],
    queryFn: ({ signal }) => (id === null ? null : api.getRole(id, signal)),
    enabled: id !== null,
  });
}

interface PanelProps {
  id: number | null;
  query: UseQueryResult<RoleDetail | null>;
  /** Beside the list, instead of over it. */
  wide: boolean;
  /** Whether the member just opened it, rather than arriving at its address. */
  takeFocus: boolean;
  onClose: () => void;
}

/** One role: beside the list on a computer, a screen of its own on a phone. */
export function RolePanel({ id, query, wide, takeFocus, onClose }: PanelProps) {
  const body = useRef<HTMLDivElement>(null);
  const role = id === null ? null : query.data;
  const settled = id === null || !query.isPending;
  const url = role?.status === 'open' ? role.url : null;

  const focusTitle = useEffectEvent(() => {
    if (takeFocus) body.current?.querySelector('h2')?.focus({ preventScroll: true });
  });
  useEffect(() => {
    if (settled) focusTitle();
  }, [settled]);

  const posting = url && (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`${primaryButton} gap-2 ${wide ? '' : 'w-full'}`}
    >
      View posting on employer's site
      <svg aria-hidden="true" viewBox="0 0 24 24" className="size-4 flex-none">
        <path
          d="M7 17 17 7M9 7h8v8"
          className="fill-none stroke-current"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      </svg>
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );

  const content = (
    <div ref={body}>
      {!settled ? (
        <LoadingRole />
      ) : role?.status === 'open' ? (
        <OpenRoleBody
          role={role}
          actions={
            wide && (
              <div className="flex flex-wrap gap-2.5">
                {posting}
                <CopyLink className={secondaryButton} />
              </div>
            )
          }
        />
      ) : role ? (
        <ClosedRoleBody role={role} />
      ) : role === null ? (
        <Message
          title="We can't find this role"
          action={
            <button type="button" className={secondaryButton} onClick={onClose}>
              Back to the results
            </button>
          }
        >
          The link may be incomplete, or we may have stopped following this employer.
        </Message>
      ) : (
        <Message
          title="We couldn't load this role"
          action={
            <button type="button" className={primaryButton} onClick={() => void query.refetch()}>
              Try again
            </button>
          }
        >
          Check your connection and try again.
        </Message>
      )}
    </div>
  );

  if (wide) {
    return (
      <section
        aria-label="Role details"
        className="relative max-h-[calc(100dvh-3rem)] overflow-y-auto rounded-2xl border border-line bg-card"
      >
        <button
          type="button"
          aria-label="Close role"
          onClick={onClose}
          className="absolute top-2.5 right-2.5 inline-flex size-11 cursor-pointer items-center justify-center rounded-[10px] text-muted hover:text-ink"
        >
          <CloseIcon className="size-4.5" />
        </button>
        {content}
      </section>
    );
  }
  return (
    <Screen label="Role details" onClose={onClose}>
      <div className="flex flex-none items-center justify-between gap-2 border-b border-line px-4 py-2">
        <button
          type="button"
          onClick={onClose}
          className="-ml-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-[10px] pr-3 pl-1 font-semibold"
        >
          <svg aria-hidden="true" viewBox="0 0 24 24" className="size-5 flex-none">
            <path
              d="m15 5-7 7 7 7"
              className="fill-none stroke-current"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>
          Results
        </button>
        {role?.status === 'open' && <CopyLink className={textButton} />}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{content}</div>
      {posting && <div className="flex-none border-t border-line p-4">{posting}</div>}
    </Screen>
  );
}

function CopyLink({ className }: { className: string }) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 4000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setResult('copied');
    } catch {
      setResult('failed');
    }
  }

  return (
    <>
      <button type="button" className={className} onClick={() => void copy()}>
        {result === 'copied'
          ? 'Link copied'
          : result === 'failed'
            ? "Couldn't copy. Use the address bar"
            : 'Copy link'}
      </button>
      <span role="status" className="sr-only">
        {result === 'copied' && 'Link copied'}
        {result === 'failed' && "The link couldn't be copied"}
      </span>
    </>
  );
}

function OpenRoleBody({ role, actions }: { role: OpenRole; actions: ReactNode }) {
  const excerpt = excerptText(role.description_excerpt);
  const places = [
    ...new Set(
      role.locations.map(({ raw, county_fips }) => {
        const county = county_fips && COUNTY_NAMES[county_fips];
        return county ? `${raw} (${county} County)` : raw;
      }),
    ),
  ];
  return (
    <div className="flex flex-col gap-6 px-4 py-6 sm:px-6">
      <div className="flex flex-col gap-1">
        <h2
          tabIndex={-1}
          className="text-2xl leading-tight font-bold tracking-tight text-pretty break-words min-[900px]:pr-10"
        >
          {role.title}
        </h2>
        <p className="text-lg">{role.company}</p>
      </div>
      {actions}
      {!role.url && (
        <p className="text-muted">
          We don't have a working link to this posting. Look for it on the employer's careers page.
        </p>
      )}
      <Freshness role={role} />
      <dl className="border-t border-line">
        <Fact
          name="Pay"
          note={role.pay_source === 'description' && 'Taken from the text of the posting.'}
        >
          {payText(role)}
        </Fact>
        <Fact name={places.length > 1 ? 'Locations' : 'Location'}>
          {places.length > 1 ? (
            <ul>
              {places.map((place) => (
                <li key={place}>{place}</li>
              ))}
            </ul>
          ) : (
            (places[0] ?? 'Not stated by the employer')
          )}
        </Fact>
        <Fact name="Workplace">{workplaceText(role)}</Fact>
        {isLevel(role.level) && <Fact name="Level">{LEVEL_LABELS[role.level]}</Fact>}
        {isFamily(role.family) && <Fact name="Role type">{FAMILY_LABELS[role.family]}</Fact>}
        {role.employment_type && (
          <Fact name="Employment">{employmentText(role.employment_type)}</Fact>
        )}
        {role.industry && <Fact name="Industry">{role.industry}</Fact>}
        <Fact name="Posted">{postedText(role)}</Fact>
        <Fact name="First seen">{whenText(role.first_seen_at)}</Fact>
        <Fact name="Last seen">{whenText(role.last_seen_at)}</Fact>
      </dl>
      {excerpt && (
        <div className="flex flex-col gap-2">
          <h3 className="font-bold">From the posting</h3>
          <p className="max-w-prose leading-relaxed break-words">{excerpt}</p>
          <p className="text-sm text-muted">
            This is an excerpt. The full description is on the employer's site.
          </p>
        </div>
      )}
      <CompanyRoles role={role} />
    </div>
  );
}

const REMOTE_SCOPES: Record<string, string> = { us: 'US', ca: 'Canada', us_ca: 'US and Canada' };

function workplaceText({ workplace_type, remote_scope }: OpenRole): string {
  if (workplace_type === 'unknown') return 'Not stated by the employer';
  const label = WORKPLACE_LABELS[workplace_type as WorkplaceType] ?? workplace_type;
  const scope = remote_scope && REMOTE_SCOPES[remote_scope];
  return scope ? `${label} (${scope})` : label;
}

function Fact(props: { name: string; note?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex gap-4 border-b border-line py-2.5 text-[15px]">
      <dt className="w-24 flex-none text-muted">{props.name}</dt>
      <dd className="min-w-0 flex-1 font-medium break-words">
        {props.children}
        {props.note && <p className="font-normal text-muted">{props.note}</p>}
      </dd>
    </div>
  );
}

/** Days shown by the whole width of the bar. */
const BAR_DAYS = 120;

/** How long the role has been open, against when we flag it (CRAWLER §7). */
function Freshness({ role }: { role: OpenRole }) {
  const flagAt = role.is_repost ? 45 : 90;
  const flagged = role.is_ghost_suspect;
  const width = (days: number) => `${Math.min(100, (Math.max(days, 2) / BAR_DAYS) * 100)}%`;
  return (
    <div className="rounded-xl bg-ground px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <p className="font-bold">{openText(role.days_open)}</p>
        <p className="text-sm text-muted">Flagged at {flagAt} days</p>
      </div>
      {/* The words around it say the same. */}
      <div aria-hidden="true" className="relative my-2 h-2 rounded-full bg-line">
        <div
          className={`h-full rounded-full ${flagged ? 'bg-warn' : 'bg-accent'}`}
          style={{ width: width(role.days_open) }}
        />
        <div className="absolute -inset-y-1 w-0.5 bg-ink" style={{ left: width(flagAt) }} />
      </div>
      {flagged ? (
        <p className="text-[15px] text-warn">
          Possible ghost job:{' '}
          {role.is_repost
            ? `reposted, and open ${role.days_open} days since the original.`
            : `open ${role.days_open} days. It may no longer be hiring.`}
        </p>
      ) : (
        role.is_repost && (
          <p className="text-[15px] text-muted">
            Reposted. Days count from the original, {withDate(role.original_first_seen_at)}.
          </p>
        )
      )}
    </div>
  );
}

function ClosedRoleBody({ role }: { role: ClosedRole }) {
  return (
    <div className="flex flex-col items-start gap-3 px-4 py-10 sm:px-6">
      <h2 tabIndex={-1} className="text-xl font-bold min-[900px]:pr-10">
        This role has closed
      </h2>
      <p>
        <strong>{role.title}</strong> at {role.company} was listed {withDate(role.listed_at)} and
        closed {withDate(role.closed_at)}.
      </p>
      <CompanyRoles role={role} />
    </div>
  );
}

function CompanyRoles({ role }: { role: RoleDetail }) {
  return (
    <Link to="/" search={{ company: [role.company_slug] }} className={`${textButton} self-start`}>
      See all open roles at {role.company}
    </Link>
  );
}

function LoadingRole() {
  const label = useId();
  return (
    <div role="status" aria-labelledby={label} className="px-4 py-6 sm:px-6">
      <span id={label} className="sr-only">
        Loading the role
      </span>
      <div className="flex animate-pulse flex-col gap-4 motion-reduce:animate-none">
        <div className="h-7 w-3/4 rounded bg-line" />
        <div className="h-4 w-2/5 rounded bg-line" />
        <div className="h-20 rounded-xl bg-line" />
        <div className="h-4 w-4/5 rounded bg-line" />
        <div className="h-4 w-3/5 rounded bg-line" />
      </div>
    </div>
  );
}
