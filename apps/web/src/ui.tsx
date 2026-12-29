import { useEffect, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';

const BUTTON =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] px-4 text-[15px] font-semibold disabled:cursor-default disabled:opacity-70';

/** Class names, so links can look like buttons too. */
export const primaryButton = `${BUTTON} bg-accent text-on-accent`;
export const secondaryButton = `${BUTTON} border border-field bg-card text-ink`;

export function Logo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 28 28" className="size-7 flex-none">
      <circle cx="14" cy="14" r="13" className="fill-accent" />
      <path
        d="M14 14L21.5 6.5M14 7.5a6.5 6.5 0 1 0 6.5 6.5"
        className="fill-none stroke-on-accent"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function CloseIcon({ className }: { className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`flex-none ${className}`}>
      <path
        d="M5 5 19 19M19 5 5 19"
        className="fill-none stroke-current"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** From this width there is room for the filters beside the list (WEB_APP §6). */
const WIDE = '(min-width: 900px)';

function onWidthChange(changed: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

export const useIsWide = () =>
  useSyncExternalStore(onWidthChange, () => window.matchMedia(WIDE).matches);

/** Always in the page, even when empty, so screen readers announce what appears in it. */
export function ErrorMessage({ children, ...rest }: ComponentProps<'div'>) {
  return (
    <div
      role="alert"
      className="rounded-[10px] bg-warn-soft px-4 py-3 text-warn empty:hidden"
      {...rest}
    >
      {children}
    </div>
  );
}

export function PrivacyNote() {
  return (
    <p className="text-sm text-muted">
      We keep your email address and, if you save any, your searches. We don't collect resumes or
      applications, and we don't track you. To have your account and data deleted, ask the person
      who invited you; it's done within 7 days.
    </p>
  );
}

export function usePageTitle(title: string) {
  useEffect(() => {
    document.title = `${title} | Atlas PM Job Radar`;
  }, [title]);
}

/** A page of plain content under the header. */
export function Page({ title, children }: { title: string; children: ReactNode }) {
  usePageTitle(title);

  return (
    <main className="mx-auto flex max-w-3xl flex-col items-start gap-6 px-4 py-8 sm:px-6 sm:py-10">
      <h1 className="text-3xl font-bold tracking-tight">{title}</h1>
      {children}
    </main>
  );
}
