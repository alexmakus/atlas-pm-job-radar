import { useSyncExternalStore } from 'react';

// Kept in this browser only, like the last visit (ADR-0008). Light or dark follows the device.
const KEY = 'radar.scheme';

export const SCHEMES = { colour: 'Colour', mono: 'Mono' } as const;
export type Scheme = keyof typeof SCHEMES;

const DEFAULT: Scheme = 'colour';
const listeners = new Set<() => void>();

const current = (): Scheme =>
  document.documentElement.dataset.scheme === 'mono' ? 'mono' : DEFAULT;

function show(scheme: Scheme): void {
  document.documentElement.dataset.scheme = scheme;
  for (const changed of listeners) changed();
}

/** Puts the remembered scheme on the page. Called before the first render, so nothing flashes. */
export function startScheme(): void {
  let stored: string | null = null;
  try {
    stored = window.localStorage.getItem(KEY);
  } catch {
    // Storage is blocked.
  }
  show(stored === 'mono' ? 'mono' : DEFAULT);
}

export function chooseScheme(scheme: Scheme): void {
  try {
    window.localStorage.setItem(KEY, scheme);
  } catch {
    // Without storage the choice lasts until the page is reloaded.
  }
  show(scheme);
}

function subscribe(changed: () => void) {
  // Another tab changed it, or cleared the storage.
  const onStorage = ({ key }: StorageEvent) => {
    if (key === KEY || key === null) startScheme();
  };
  listeners.add(changed);
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(changed);
    window.removeEventListener('storage', onStorage);
  };
}

export const useScheme = () => useSyncExternalStore(subscribe, current);
