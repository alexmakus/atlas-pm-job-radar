import { PAY_FLOORS } from '@radar/shared';
import { useEffect, useEffectEvent, useState } from 'react';
import type { Role } from './api.js';
import type { Change } from './Filters.js';
import { payFloorText } from './format.js';

type Pay = Pick<Role, 'pay_min' | 'pay_max' | 'pay_currency'>;

const STEP = 25_000;
/** The pay scale, the same everywhere. One step below the lowest floor means "any pay". */
const LOW = Math.min(...PAY_FLOORS) - STEP;
const HIGH = Math.max(...PAY_FLOORS);

/** Where an amount is on the scale, in percent. Amounts beyond it are at its end. */
export const payPosition = (amount: number) =>
  ((Math.min(HIGH, Math.max(LOW, amount)) - LOW) / (HIGH - LOW)) * 100;

/** The least a bar can measure, so that pay beyond the scale still leaves a mark at its end. */
const LEAST = 4;

export interface Bar {
  left: number;
  width: number;
  /** The pay goes on beyond the scale on this side. */
  beyond: 'left' | 'right' | null;
}

/** The bar for a posted range, or null when a single amount (or none) is posted. */
export function payBar({ pay_min: min, pay_max: max }: Pay): Bar | null {
  if (min === null || max === null || min === max) return null;
  const width = Math.max(LEAST, payPosition(max) - payPosition(min));
  return {
    left: Math.min(payPosition(min), 100 - width),
    width,
    beyond: max > HIGH ? 'right' : min < LOW ? 'left' : null,
  };
}

/** Whether an amount has its own place on the scale. */
export const onScale = (amount: number) => amount >= LOW && amount <= HIGH;

const MARKS = [100, 150, 200, 250, 300];

export function PayGrid({ className = '' }: { className?: string }) {
  return (
    <span aria-hidden="true" className={`absolute inset-0 ${className}`}>
      {MARKS.map((k) => (
        <span
          key={k}
          className="absolute inset-y-0 w-px bg-line"
          style={{ left: `${payPosition(k * 1000)}%` }}
        />
      ))}
    </span>
  );
}

/** `few` leaves out every other amount where there is little room. */
export function PayAxis({ few = false }: { few?: boolean }) {
  return (
    <span aria-hidden="true" className="relative block h-4 text-[13px] leading-4 text-muted">
      {MARKS.filter((_, i) => !few || i % 2 === 0).map((k) => (
        <span
          key={k}
          className="absolute -translate-x-1/2"
          style={{ left: `${payPosition(k * 1000)}%` }}
        >
          {k}k
        </span>
      ))}
    </span>
  );
}

/**
 * Posted pay on the scale. The amounts are always beside it as text. Canadian dollars are
 * outlined, because the same place on the scale isn't the same pay. Needs `workplaceClass`.
 */
export function PayMark({ pay }: { pay: Pay }) {
  const shape =
    pay.pay_currency === 'CAD'
      ? 'border-2 border-(--bar-edge) bg-ground'
      : '[background:var(--bar)]';
  const bar = payBar(pay);
  if (bar) {
    const ends = { left: 'rounded-r-full', right: 'rounded-l-full' };
    return (
      <span
        className={`absolute inset-y-0 ${bar.beyond ? ends[bar.beyond] : 'rounded-full'} ${shape}`}
        style={{ left: `${bar.left}%`, width: `${bar.width}%` }}
      />
    );
  }
  const amount = pay.pay_max ?? pay.pay_min;
  if (amount === null) return null;
  return (
    <span
      className={`absolute top-1/2 size-2.5 -translate-1/2 rounded-full ${shape}`}
      style={{ left: `${payPosition(amount)}%` }}
    />
  );
}

const PAUSE = 300;

/**
 * The slider's place while it moves. The search follows once it rests, so that one drag is
 * one search and one step in the browser's history.
 */
export function usePayFloor(pay: number | undefined, change: Change) {
  const [value, setValue] = useState(pay);
  // The floor last taken from, or put in, the address.
  const [settled, setSettled] = useState(pay);
  const [seen, setSeen] = useState(pay);

  if (pay !== seen) {
    setSeen(pay);
    if (pay !== settled) {
      setValue(pay);
      setSettled(pay);
    }
  }

  const settle = useEffectEvent(() => {
    setSettled(value);
    change({ pay: value });
  });
  useEffect(() => {
    if (value === settled) return;
    const timer = setTimeout(settle, PAUSE);
    return () => clearTimeout(timer);
  }, [value, settled]);

  return [value, setValue] as const;
}

interface SliderProps {
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  /** The id of a text that explains it. */
  note?: string;
}

export const floorText = (value: number | undefined) =>
  value === undefined ? 'Any pay' : payFloorText(value);

/** Exactly as wide as the pay scale under it. */
export function PaySlider({ value, onChange, note }: SliderProps) {
  return (
    <input
      type="range"
      className="pay-slider"
      aria-label="Lowest pay"
      aria-valuetext={floorText(value)}
      aria-describedby={note}
      min={LOW}
      max={HIGH}
      step={STEP}
      value={value ?? LOW}
      onChange={(event) => {
        const amount = Number(event.target.value);
        onChange(amount > LOW ? amount : undefined);
      }}
    />
  );
}
