import { Link } from '@tanstack/react-router';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react';

const BUTTON =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-[10px] px-4 text-[15px] font-semibold disabled:cursor-default disabled:opacity-70';

/** Class names, so links can look like buttons too. */
export const primaryButton = `${BUTTON} bg-accent text-on-accent`;
export const secondaryButton = `${BUTTON} border border-field bg-card text-ink`;
export const textButton =
  'inline-flex min-h-11 cursor-pointer items-center font-semibold text-accent underline underline-offset-3';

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

export function NotFound() {
  return (
    <Page title="Page not found">
      <p>There's nothing at this address. The link may be incomplete or out of date.</p>
      <Link to="/" className={primaryButton}>
        Go to search
      </Link>
    </Page>
  );
}

/** Covers the page on a phone, and closes with Escape or Android's Back. */
export function Screen(props: {
  label?: string;
  labelledBy?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closed = useEffectEvent(props.onClose);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    element.showModal();
    // The event comes late: by then the screen may be open again, as in React's strict mode.
    const close = () => {
      if (!element.open) closed();
    };
    element.addEventListener('close', close);
    return () => {
      element.removeEventListener('close', close);
      element.close(); // Puts the focus back on the button that opened it.
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-label={props.label}
      aria-labelledby={props.labelledBy}
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-full max-w-none flex-col bg-card p-0 text-ink"
    >
      {props.children}
    </dialog>
  );
}

/** In place of content: what happened, and what to do next. */
export function Message(props: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 px-6 py-12">
      <h2 tabIndex={-1} className="text-xl font-bold">
        {props.title}
      </h2>
      <p className="text-muted">{props.children}</p>
      {props.action}
    </div>
  );
}
