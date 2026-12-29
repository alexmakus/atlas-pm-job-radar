import { useEffect, useState } from 'react';

// ADR-0008: kept in the browser only. The time goes to the server as a search filter when the
// member asks for new roles, and isn't stored there.
const KEY = 'radar.visit';
const NEW_VISIT_AFTER = 4 * 60 * 60 * 1000;

interface Visit {
  /** Last activity, in ms. */
  active: number;
  /** When the visit before this one ended. Null on a first visit. */
  since: number | null;
}

function read(): Visit | null {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(KEY) ?? 'null');
    if (typeof value !== 'object' || value === null) return null;
    const { active, since } = value as Partial<Visit>;
    if (!Number.isFinite(active)) return null;
    return { active: active as number, since: Number.isFinite(since) ? (since as number) : null };
  } catch {
    return null; // Storage is blocked, or holds something else.
  }
}

/** Notes that the member is here, and returns when their previous visit ended. */
export function recordActivity(now = Date.now()): number | null {
  const visit = read();
  const since =
    visit && now - visit.active > NEW_VISIT_AFTER ? visit.active : (visit?.since ?? null);
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ active: now, since }));
  } catch {
    // Without storage every visit is a first visit.
  }
  return since;
}

export function forgetVisit(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored.
  }
}

/** When the previous visit ended, in ms, or null on a first visit. */
export function useLastVisit(): number | null {
  const [since, setSince] = useState(() => recordActivity());

  useEffect(() => {
    const note = () => {
      if (document.visibilityState === 'visible') setSince(recordActivity());
    };
    document.addEventListener('visibilitychange', note);
    window.addEventListener('pointerdown', note);
    window.addEventListener('keydown', note);
    return () => {
      document.removeEventListener('visibilitychange', note);
      window.removeEventListener('pointerdown', note);
      window.removeEventListener('keydown', note);
    };
  }, []);

  return since;
}
