import type { Role } from './api.js';
import { openText } from './format.js';

type Age = Pick<Role, 'days_open' | 'is_repost'>;

/** Days after which an open role is flagged as a possible ghost job (CRAWLER §7). */
export const flagAfter = ({ is_repost }: Pick<Role, 'is_repost'>) => (is_repost ? 45 : 90);

const LENGTH = 2 * Math.PI * 17;

interface Props {
  role: Age;
  className: string;
  /** The words are already beside it. */
  named?: boolean;
}

/** Days open, in a ring that is full on the day the role is flagged. */
export function DaysOpen({ role, className, named = false }: Props) {
  const { days_open: days } = role;
  const part = Math.min(1, Math.max(days, 1) / flagAfter(role));
  return (
    <span
      title={openText(days)}
      className={`relative flex flex-none items-center justify-center font-semibold tabular-nums ${className}`}
    >
      <svg aria-hidden="true" viewBox="0 0 40 40" className="absolute inset-0 size-full -rotate-90">
        <circle cx="20" cy="20" r="17" className="fill-none stroke-line" strokeWidth="3" />
        <circle
          cx="20"
          cy="20"
          r="17"
          className="fill-none stroke-ink"
          strokeWidth="3"
          strokeDasharray={`${part * LENGTH} ${LENGTH}`}
        />
      </svg>
      <span aria-hidden="true" className={days > 999 ? 'text-[11px]' : undefined}>
        {days}
      </span>
      {!named && <span className="sr-only">{openText(days)}</span>}
    </span>
  );
}
