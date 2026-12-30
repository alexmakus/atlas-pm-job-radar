import { useId } from 'react';
import { chooseScheme, SCHEMES, useScheme, type Scheme } from './scheme.js';

/** Mono or Colour. Whether it is light or dark follows the device. */
export function SchemeSwitch({ className = '' }: { className?: string }) {
  const scheme = useScheme();
  const name = useId();
  return (
    <fieldset className={`min-w-0 ${className}`}>
      <legend className="sr-only">Colour scheme</legend>
      <div className="flex gap-0.5 rounded-control bg-soft p-0.5">
        {(Object.keys(SCHEMES) as Scheme[]).map((value) => (
          <label
            key={value}
            className="relative inline-flex min-h-10 cursor-pointer items-center rounded-lg px-3 text-sm font-medium text-muted hover:text-ink has-checked:bg-ink has-checked:text-on-ink has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-focus"
          >
            <input
              type="radio"
              name={name}
              value={value}
              checked={scheme === value}
              onChange={() => chooseScheme(value)}
              className="absolute inset-0 cursor-pointer appearance-none outline-none"
            />
            {SCHEMES[value]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
