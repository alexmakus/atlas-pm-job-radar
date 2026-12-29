import type { Role } from './api.js';

const DAY = 24 * 60 * 60 * 1000;

const localDay = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;

const thousands = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 });

export function payText({ pay_min, pay_max, pay_currency }: Role): string {
  const sign = pay_currency === 'CAD' ? 'CA$' : '$';
  const k = (n: number) => `${thousands.format(n / 1000)}k`;
  if (pay_min !== null && pay_max !== null) {
    return pay_min === pay_max ? sign + k(pay_min) : `${sign}${k(pay_min)} to ${k(pay_max)}`;
  }
  if (pay_max !== null) return `Up to ${sign}${k(pay_max)}`;
  if (pay_min !== null) return `From ${sign}${k(pay_min)}`;
  return 'Pay not posted';
}

export const payFloorText = (floor: number) => `$${thousands.format(floor / 1000)}k or more`;

const WORKPLACE: Record<string, string> = { remote: 'remote', hybrid: 'hybrid', onsite: 'on site' };

export function placeText({ locations, workplace_type }: Role): string {
  const places = [...new Set(locations.map((l) => l.raw))];
  const [first = 'Location not stated', ...rest] = places;
  const place = rest.length ? `${first} and ${rest.length} more` : first;
  // "Remote - US (remote)" says it twice.
  if (workplace_type === 'remote' && locations[0]?.is_remote) return place;
  return `${place} (${WORKPLACE[workplace_type] ?? 'workplace not stated'})`;
}

/** "Today", or "Seen today" when the employer gives no date and we only know when we saw it. */
export function listedText(role: Role, now = new Date()): string {
  const listed = new Date(role.listed_at);
  // A date without a time is stored as midnight UTC, which is the day before in America.
  const dayOnly = role.posted_at_precision === 'day' && role.employer_posted_at === role.listed_at;
  const day = dayOnly ? Math.floor(listed.getTime() / DAY) : localDay(listed);
  const days = Math.max(0, localDay(now) - day);
  const when = days === 0 ? 'Today' : days === 1 ? 'Yesterday' : `${days} days ago`;
  return role.employer_posted_at === null ? `Seen ${when.toLowerCase()}` : when;
}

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

export function initials(company: string): string {
  const words = company.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  return words
    .slice(0, 2)
    .map((w) => [...w][0])
    .join('')
    .toUpperCase();
}
