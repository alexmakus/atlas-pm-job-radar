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
import { DaysOpen, flagAfter } from './DaysOpen.js';
import {
  comparisonText,
  employmentText,
  excerptText,
  openText,
  payText,
  postedText,
  whenText,
  withDate,
} from './format.js';
import { onScale, PayAxis, PayGrid, PayMark, payPosition } from './pay.js';
import { Icon, Message, primaryButton, Screen, secondaryButton, textButton } from './ui.js';
import { workplaceClass } from './workplace.js';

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

  const actions = role?.status === 'open' && (
    <div className="mx-auto flex w-full max-w-2xl flex-wrap gap-2">
      {url && (
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className={`${primaryButton} flex-1 gap-2 whitespace-nowrap`}
        >
          <span>
            View posting <span className="sr-only">on employer's site (opens in a new tab)</span>
          </span>
          <Icon name="external" className="size-4" />
        </a>
      )}
      <CopyLink />
    </div>
  );

  const content = (
    <div ref={body} className="mx-auto max-w-2xl px-4 py-6 sm:px-6">
      {!settled ? (
        <LoadingRole />
      ) : role?.status === 'open' ? (
        <OpenRoleBody role={role} actions={wide && actions} />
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
      <section aria-label="Role details" className="relative max-h-dvh overflow-y-auto">
        <button
          type="button"
          aria-label="Close role"
          onClick={onClose}
          className="absolute top-3 right-3 inline-flex size-11 cursor-pointer items-center justify-center rounded-control text-muted hover:text-ink"
        >
          <Icon name="close" className="size-5" />
        </button>
        {content}
      </section>
    );
  }
  return (
    <Screen label="Role details" onClose={onClose}>
      <div className="flex flex-none items-center border-b border-line px-4 py-2">
        <button
          type="button"
          onClick={onClose}
          className="-ml-2 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-control pr-3 pl-1 text-[15px] font-semibold"
        >
          <Icon name="back" className="size-5" />
          Results
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{content}</div>
      {actions && <div className="flex-none border-t border-line px-4 py-3">{actions}</div>}
    </Screen>
  );
}

function CopyLink() {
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
      <button type="button" className={secondaryButton} onClick={() => void copy()}>
        {result === 'copied' ? 'Copied' : result === 'failed' ? "Couldn't copy" : 'Copy link'}
      </button>
      <span role="status" className={result === 'failed' ? 'w-full text-sm' : 'sr-only'}>
        {result === 'copied' && 'Link copied'}
        {result === 'failed' && 'Copy it from the address bar instead.'}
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
  const facts: Array<[name: string, value: ReactNode]> = [
    [
      places.length > 1 ? 'Locations' : 'Location',
      places.length > 1 ? (
        <ul>
          {places.map((place) => (
            <li key={place}>{place}</li>
          ))}
        </ul>
      ) : (
        (places[0] ?? 'Not stated by the employer')
      ),
    ],
    ['Workplace', workplaceText(role)],
  ];
  if (isLevel(role.level)) facts.push(['Level', LEVEL_LABELS[role.level]]);
  facts.push(['Posted', postedText(role)]);
  if (isFamily(role.family)) facts.push(['Role type', FAMILY_LABELS[role.family]]);
  if (role.employment_type) facts.push(['Employment', employmentText(role.employment_type)]);
  if (role.industry) facts.push(['Industry', role.industry]);
  facts.push(['First seen', whenText(role.first_seen_at)]);
  facts.push(['Last seen', whenText(role.last_seen_at)]);

  return (
    <div className={`flex flex-col gap-6 ${workplaceClass(role.workplace_type)}`}>
      <div className="flex flex-col-reverse gap-2">
        <h2
          tabIndex={-1}
          className="text-[28px] leading-[1.12] font-semibold tracking-[-0.025em] text-balance break-words"
        >
          {role.title}
        </h2>
        <p className="text-[15px] text-muted wide:pr-10">{role.company}</p>
      </div>
      {actions}
      {!role.url && (
        <p className="text-muted">
          We don't have a working link to this posting. Look for it on the employer's careers page.
        </p>
      )}
      <PayFigure role={role} />
      <Facts facts={facts} wideFirst={places.length > 1} />
      <Freshness role={role} />
      {excerpt && (
        <div className="flex flex-col gap-2">
          <h3 className="text-[15px] font-semibold">From the posting</h3>
          <p className="max-w-prose leading-[1.55] break-words">{excerpt}</p>
          <p className="text-sm text-muted">
            This is an excerpt. The full description is on the employer's site.
          </p>
        </div>
      )}
      <CompanyRoles role={role} />
    </div>
  );
}

function PayFigure({ role }: { role: OpenRole }) {
  const posted = role.pay_min !== null || role.pay_max !== null;
  const comparison = comparisonText(role, isLevel(role.level) ? LEVEL_LABELS[role.level] : '');
  const median = role.pay_comparison?.median ?? null;
  const showMedian = median !== null && onScale(median);
  const notes = [
    role.pay_currency === 'CAD' && 'In Canadian dollars.',
    role.pay_source === 'description' && 'Taken from the text of the posting.',
  ].filter(Boolean);
  return (
    <section aria-label="Pay" className="flex flex-col gap-3">
      <p
        className={`leading-none font-semibold tracking-[-0.035em] tabular-nums ${posted ? 'text-[34px] full:text-[40px]' : 'text-[28px]'}`}
      >
        {payText(role)}
      </p>
      {posted ? (
        <div aria-hidden="true">
          <div className="relative h-8">
            <PayGrid />
            <div className="absolute inset-x-0 top-2.5 h-3">
              <PayMark pay={role} />
            </div>
            {showMedian && (
              <span
                className="absolute inset-y-0 -ml-px border-l-2 border-dashed border-ink"
                style={{ left: `${payPosition(median)}%` }}
              />
            )}
          </div>
          <PayAxis />
        </div>
      ) : (
        <p className="text-[15px] text-muted">The employer didn't post a pay range.</p>
      )}
      {comparison && (
        <div className="text-[15px] leading-[1.45]">
          <p className="font-semibold">{comparison.verdict}</p>
          <p className="text-muted">
            {comparison.basis}
            {showMedian && ' (dashed line)'}. {comparison.compared}
          </p>
        </div>
      )}
      {posted && notes.length > 0 && <p className="text-[15px] text-muted">{notes.join(' ')}</p>}
    </section>
  );
}

const REMOTE_SCOPES: Record<string, string> = { us: 'US', ca: 'Canada', us_ca: 'US and Canada' };

function workplaceText({ workplace_type, remote_scope }: OpenRole): string {
  if (workplace_type === 'unknown') return 'Not stated by the employer';
  const label = WORKPLACE_LABELS[workplace_type as WorkplaceType] ?? workplace_type;
  const scope = remote_scope && REMOTE_SCOPES[remote_scope];
  return scope ? `${label} (${scope})` : label;
}

/** Two columns between hairlines. A fact that has no neighbour takes the whole row. */
function Facts(props: { facts: Array<[name: string, value: ReactNode]>; wideFirst: boolean }) {
  const { facts, wideFirst } = props;
  const wideLast = (facts.length - (wideFirst ? 1 : 0)) % 2 === 1;
  return (
    <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-line bg-line">
      {facts.map(([name, value], i) => {
        const whole = (i === 0 && wideFirst) || (i === facts.length - 1 && wideLast);
        return (
          <div key={name} className={`min-w-0 bg-ground px-4 py-3 ${whole ? 'col-span-2' : ''}`}>
            <dt className="text-sm text-muted">{name}</dt>
            <dd className="mt-0.5 text-[15px] font-medium break-words">{value}</dd>
          </div>
        );
      })}
    </dl>
  );
}

/** How long the role has been open, against when we flag it (CRAWLER §7). */
function Freshness({ role }: { role: OpenRole }) {
  return (
    <section aria-label="Days open" className="flex items-center gap-4">
      <DaysOpen role={role} named className="size-14 text-[15px]" />
      <div className="min-w-0 text-[15px] leading-[1.45]">
        <p className="font-semibold">{openText(role.days_open)}</p>
        <p className="text-muted">Flagged at {flagAfter(role)} days</p>
        {role.is_ghost_suspect ? (
          <p className="font-medium text-warn">
            Possible ghost job:{' '}
            {role.is_repost
              ? `reposted, and open ${role.days_open} days since the original.`
              : `open ${role.days_open} days. It may no longer be hiring.`}
          </p>
        ) : (
          role.is_repost && (
            <p className="text-muted">
              Reposted. Days count from the original, {withDate(role.original_first_seen_at)}.
            </p>
          )
        )}
      </div>
    </section>
  );
}

function ClosedRoleBody({ role }: { role: ClosedRole }) {
  return (
    <div className="flex flex-col items-start gap-3 py-6">
      <h2 tabIndex={-1} className="text-xl font-semibold tracking-tight wide:pr-10">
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
    <div role="status" aria-labelledby={label}>
      <span id={label} className="sr-only">
        Loading the role
      </span>
      <div className="flex animate-pulse flex-col gap-4 motion-reduce:animate-none">
        <div className="h-7 w-3/4 rounded bg-line" />
        <div className="h-4 w-2/5 rounded bg-line" />
        <div className="h-24 rounded-xl bg-line" />
        <div className="h-4 w-4/5 rounded bg-line" />
        <div className="h-4 w-3/5 rounded bg-line" />
      </div>
    </div>
  );
}
