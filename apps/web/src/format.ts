import type { PayComparison, Role } from './api.js';

const DAY = 24 * 60 * 60 * 1000;

const localDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;

const thousands = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

type Pay = Pick<Role, 'pay_min' | 'pay_max' | 'pay_currency'>;

export function payText({ pay_min, pay_max, pay_currency }: Pay): string {
  const sign = pay_currency === 'CAD' ? 'CA$' : '$';
  const k = (n: number) => `${thousands.format(n / 1000)}k`;
  if (pay_min !== null && pay_max !== null) {
    return pay_min === pay_max ? sign + k(pay_min) : `${sign}${k(pay_min)}–${k(pay_max)}`;
  }
  if (pay_max !== null) return `Up to ${sign}${k(pay_max)}`;
  if (pay_min !== null) return `From ${sign}${k(pay_min)}`;
  return 'Pay not posted';
}

/** How the middle of the posted range compares with similar roles, or null without a comparison. */
export function comparisonText(
  pay: Pay & { pay_comparison: PayComparison | null },
  level: string,
): { verdict: string; basis: string; compared: string } | null {
  const low = pay.pay_min ?? pay.pay_max;
  const high = pay.pay_max ?? pay.pay_min;
  if (!pay.pay_comparison || low === null || high === null) return null;
  const { others, median } = pay.pay_comparison;
  const cad = pay.pay_currency === 'CAD';
  const k = (n: number) => `${cad ? 'CA$' : '$'}${Math.round(n / 1000).toLocaleString('en-US')}k`;
  const gap = (low + high) / 2 - median;
  return {
    // Ranges are wide, so a few thousand either way means nothing.
    verdict:
      Math.abs(gap) < 2500
        ? 'About the same as similar roles'
        : `${k(Math.abs(gap))} ${gap > 0 ? 'above' : 'below'} similar roles`,
    basis: `${others.toLocaleString('en-US')} other ${level} roles post pay${cad ? ' in Canadian dollars' : ''}. Their median is ${k(median)}`,
    compared: `We compare it with ${low === high ? 'the posted amount' : 'the middle of this range'}.`,
  };
}

export const payFloorText = (floor: number) => `$${thousands.format(floor / 1000)}k or more`;

const WORKPLACE: Record<string, string> = { remote: 'remote', hybrid: 'hybrid', onsite: 'on site' };

export function placeText({ locations, workplace_type }: Role): string {
  const places = [...new Set(locations.map((l) => l.raw))];
  const [first = 'Location not stated', ...rest] = places;
  const place = rest.length ? `${first} and ${rest.length} more` : first;
  // About half the roles don't state one, so the list only says it with its icon.
  if (!WORKPLACE[workplace_type]) return place;
  // "Remote - US (remote)" says it twice.
  if (workplace_type === 'remote' && locations[0]?.is_remote) return place;
  return `${place} (${WORKPLACE[workplace_type]})`;
}

// A date without a time is stored as midnight UTC, which is the day before in America.
const dayOf = (time: Date, dateOnly: boolean) =>
  dateOnly ? Math.floor(time.getTime() / DAY) : localDay(time);

function daysAgo(iso: string, dateOnly: boolean, now: Date): string {
  const days = Math.max(0, localDay(now) - dayOf(new Date(iso), dateOnly));
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
}

/** "Nov 25", with the year when it isn't this one. */
export function withDate(iso: string, dateOnly = false, now = new Date()): string {
  const time = new Date(iso);
  const day = new Date(dayOf(time, dateOnly) * DAY);
  return day.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
    ...(day.getUTCFullYear() !== now.getFullYear() && { year: 'numeric' }),
  });
}

/** "Today", "Yesterday" or "34 days ago (Nov 25)". */
export function whenText(iso: string, dateOnly = false, now = new Date()): string {
  const ago = daysAgo(iso, dateOnly, now);
  return ago.endsWith('ago') ? `${ago} (${withDate(iso, dateOnly, now)})` : ago;
}

/** "Today at 3:34 PM" or "Nov 25 at 3:34 PM". */
export function momentText(iso: string, now = new Date()): string {
  const ago = daysAgo(iso, false, now);
  const day = ago.endsWith('ago') ? withDate(iso, false, now) : ago;
  const time = new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${day} at ${time}`;
}

/** "48 minutes" or "2 h 5 min". */
export function durationText(ms: number): string {
  const minutes = Math.max(1, Math.round(ms / 60_000));
  if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest ? ` ${rest} min` : ''}`;
}

/** Only an exact date has a time; the others name a day. */
const isDateOnly = (role: Pick<Role, 'posted_at_precision'>) =>
  role.posted_at_precision !== 'exact';

/** "Today", or "Seen today" when the employer gives no date and we only know when we saw it. */
export function listedText(role: Role, now = new Date()): string {
  const dateOnly = isDateOnly(role) && role.employer_posted_at === role.listed_at;
  const when = daysAgo(role.listed_at, dateOnly, now);
  return role.employer_posted_at === null ? `Seen ${when.toLowerCase()}` : when;
}

type Posted = Pick<Role, 'employer_posted_at' | 'posted_at_precision'>;

/** When the employer says it posted the role. */
export function postedText(role: Posted, now = new Date()): string {
  if (role.employer_posted_at === null) return 'Date not published by employer';
  // From words like "Posted 30+ days ago".
  if (role.posted_at_precision === 'relative') {
    const ago = daysAgo(role.employer_posted_at, true, now);
    return ago.endsWith('ago') ? `About ${ago}` : ago;
  }
  return whenText(role.employer_posted_at, isDateOnly(role), now);
}

export const openText = (days: number) =>
  days === 0 ? 'First day open' : `Open ${days} ${days === 1 ? 'day' : 'days'}`;

/** Job systems write "FullTime", "full-time" or "Full time". */
export function employmentText(type: string): string {
  const words = type
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[\s_-]+/g, ' ')
    .trim()
    .toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Excerpts are cut at a fixed length, often in the middle of a sentence. */
export const excerptText = (text: string) =>
  text === '' || /[.!?]["”’)]?$/.test(text) ? text : `${text}…`;

/** The end of "New since ...": a time today, a weekday this week, otherwise a date. */
export function sinceText(since: number, now = new Date()): string {
  const then = new Date(since);
  const days = localDay(now) - localDay(then);
  if (days <= 0) return then.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  if (days === 1) return 'yesterday';
  if (days < 7) return then.toLocaleDateString('en-US', { weekday: 'long' });
  return then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function countText(n: number): string {
  return `${n.toLocaleString('en-US')} ${n === 1 ? 'role' : 'roles'}`;
}
