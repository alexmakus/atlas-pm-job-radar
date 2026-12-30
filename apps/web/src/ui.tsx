import { Link } from '@tanstack/react-router';
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from 'react';

const BUTTON =
  'inline-flex min-h-11 cursor-pointer items-center justify-center rounded-control px-4 text-[15px] font-semibold disabled:cursor-default disabled:opacity-70';

/** Class names, so links can look like buttons too. */
export const primaryButton = `${BUTTON} bg-ink text-on-ink`;
export const secondaryButton = `${BUTTON} border border-field bg-ground text-ink`;
export const textButton =
  'inline-flex min-h-11 cursor-pointer items-center font-semibold text-ink underline underline-offset-3';

export function Logo() {
  return (
    <svg aria-hidden="true" viewBox="0 0 32 32" className="size-8 flex-none">
      <rect width="32" height="32" rx="9" className="fill-brand" />
      <path
        d="M7 21a9 9 0 0 1 18 0M12 21a4 4 0 0 1 8 0"
        className="fill-none stroke-on-brand"
        strokeWidth="2.6"
        strokeLinecap="round"
      />
      <circle cx="23.5" cy="10" r="2.6" className="fill-on-brand" />
    </svg>
  );
}

/** Line icons, 24 by 24, in the colour of the text around them. */
const ICONS = {
  account: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4.5 20.5a7.5 7.5 0 0 1 15 0',
  back: 'm15 5-7 7 7 7',
  check: 'm5 12.5 4.5 4.5L19 7.5',
  close: 'M6 6 18 18M18 6 6 18',
  external: 'M7 17 17 7M9 7h8v8',
  filters: 'M4 7h16M7 12h10M10 17h4',
  more: 'm9 5 7 7-7 7',
  search: 'M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0M16.5 16.5 21 21',
  warning: 'M12 4 2.5 20h19zM12 10v4.5M12 17.2v.1',
};

export function Icon({ name, className }: { name: keyof typeof ICONS; className: string }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className={`flex-none ${className}`}>
      <path
        d={ICONS[name]}
        className="fill-none stroke-current"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** `className` is for the place it takes. The browser's own arrow would touch the edge. */
export function Select({ className = '', children, ...rest }: ComponentProps<'select'>) {
  return (
    <span className={`relative ${className}`}>
      <select
        className="min-h-11 w-full cursor-pointer appearance-none rounded-control border border-field bg-ground pr-9 pl-3 wide:min-h-10"
        {...rest}
      >
        {children}
      </select>
      <Icon
        name="more"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 rotate-90"
      />
    </span>
  );
}

/** Something to know before relying on what is below it. */
export function Notice({ children, ...rest }: ComponentProps<'div'>) {
  return (
    <div
      className="flex items-start gap-2 rounded-control border border-warn bg-warn-soft px-3 py-2.5 text-[15px] text-warn"
      {...rest}
    >
      <Icon name="warning" className="mt-0.5 size-4.5" />
      <div className="min-w-0">{children}</div>
    </div>
  );
}

/** From this width there is room for the filters and a role beside the list (WEB_APP §6). */
const WIDE = '(min-width: 72.5rem)';

function onWidthChange(changed: () => void) {
  const query = window.matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
}

export const useIsWide = () =>
  useSyncExternalStore(onWidthChange, () => window.matchMedia(WIDE).matches);

/** Always in the page, even when empty, so screen readers announce what appears in it. */
export function ErrorMessage({ children, id }: { children: ReactNode; id?: string }) {
  return (
    <div role="alert" id={id} className="empty:hidden">
      {children && <Notice>{children}</Notice>}
    </div>
  );
}

/** `copied` is only heard, by screen readers. `failed` says what to do instead. */
export function CopyButton(props: {
  text: () => string;
  label: string;
  copied: string;
  failed: string;
}) {
  const [result, setResult] = useState<'copied' | 'failed' | null>(null);

  useEffect(() => {
    if (!result) return;
    const timer = setTimeout(() => setResult(null), 4000);
    return () => clearTimeout(timer);
  }, [result]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(props.text());
      setResult('copied');
    } catch {
      setResult('failed');
    }
  }

  return (
    <>
      <button type="button" className={secondaryButton} onClick={() => void copy()}>
        {result === 'copied' ? 'Copied' : result === 'failed' ? "Couldn't copy" : props.label}
      </button>
      <span role="status" className={result === 'failed' ? 'w-full text-sm' : 'sr-only'}>
        {result === 'copied' && props.copied}
        {result === 'failed' && props.failed}
      </span>
    </>
  );
}

export function PrivacyNote() {
  return (
    <p className="max-w-prose text-sm text-muted">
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
    <main className="mx-auto flex max-w-3xl flex-col items-start gap-8 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-[32px] leading-10 font-semibold tracking-[-0.035em]">{title}</h1>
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
      className="fixed inset-0 m-0 flex h-dvh max-h-none w-full max-w-none flex-col bg-ground p-0 text-ink"
    >
      {props.children}
    </dialog>
  );
}

/** In place of content: what happened, and what to do next. */
export function Message(props: { title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-start gap-3 py-12">
      <h2 tabIndex={-1} className="text-xl font-semibold tracking-tight">
        {props.title}
      </h2>
      <p className="text-muted">{props.children}</p>
      {props.action}
    </div>
  );
}
