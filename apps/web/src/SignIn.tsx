import { useEffect, useRef, useState, type FormEvent, type ReactNode, type Ref } from 'react';
import { answersAsSent, returnAddress, signInErrorMessage, type AuthClient } from './auth.js';
import { ErrorMessage, Logo, primaryButton, PrivacyNote, secondaryButton } from './ui.js';

interface Props {
  auth: AuthClient;
  linkError: string | null;
}

export function SignIn({ auth, linkError }: Props) {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(linkError);
  const sentHeading = useRef<HTMLHeadingElement>(null);

  // The form disappears once the link is sent, so move focus to what replaced it.
  useEffect(() => {
    if (sentTo) sentHeading.current?.focus();
  }, [sentTo]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    const address = email.trim();
    setSending(true);
    setError(null);
    try {
      const result = await auth.signInWithOtp({
        email: address,
        options: {
          shouldCreateUser: false,
          emailRedirectTo: returnAddress(window.location.href),
        },
      });
      // The same answer whether or not the address has an invite (see `answersAsSent`).
      if (!result.error || answersAsSent(result.error.code)) setSentTo(address);
      else setError(signInErrorMessage(result.error.code));
    } catch {
      setError(signInErrorMessage(undefined));
    } finally {
      setSending(false);
    }
  }

  if (sentTo) {
    return (
      <SignedOut title="Check your email" headingRef={sentHeading}>
        <p>
          If <strong className="break-all">{sentTo}</strong> has an invite, a sign-in link is on its
          way. It works once and expires within an hour.
        </p>
        <p>If nothing arrives:</p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>Check that you used the address your invite was sent to.</li>
          <li>
            If you haven't opened your invite email yet, use the link in it first. It signs you in
            the first time.
          </li>
          <li>Ask the person who runs the radar.</li>
        </ul>
        <button type="button" className={secondaryButton} onClick={() => setSentTo(null)}>
          Use a different email
        </button>
      </SignedOut>
    );
  }

  return (
    <SignedOut
      title="Sign in"
      footer={
        <section className="flex flex-col gap-1 border-t border-line pt-6">
          <h2 className="text-sm font-semibold">Privacy</h2>
          <PrivacyNote />
        </section>
      }
    >
      <p>
        Atlas PM Job Radar is an invite-only search for product-management roles across the US and
        Canada. Enter the email address your invite was sent to, and we'll email you a sign-in link.
      </p>
      <form className="flex flex-col gap-2" onSubmit={(event) => void submit(event)}>
        <label htmlFor="email" className="font-semibold">
          Email
        </label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-describedby={error ? 'sign-in-error' : undefined}
          className="min-h-11 rounded-control border border-field bg-ground px-3 text-base"
        />
        <button type="submit" disabled={sending} className={`${primaryButton} mt-2`}>
          {sending ? 'Sending…' : 'Email me a link'}
        </button>
      </form>
      <ErrorMessage id="sign-in-error">{error}</ErrorMessage>
    </SignedOut>
  );
}

interface SignedOutProps {
  title: string;
  headingRef?: Ref<HTMLHeadingElement>;
  footer?: ReactNode;
  children: ReactNode;
}

/** The frame for everything shown before someone has signed in. */
export function SignedOut({ title, headingRef, footer, children }: SignedOutProps) {
  useEffect(() => {
    document.title = 'Atlas PM Job Radar';
  }, []);

  return (
    <main className="mx-auto flex max-w-md flex-col gap-12 px-4 py-10 sm:py-20">
      <p className="flex items-center gap-3 text-lg font-semibold tracking-tight">
        <Logo />
        Job Radar
      </p>
      <div className="flex flex-col gap-4">
        <h1
          ref={headingRef}
          tabIndex={-1}
          className="text-[32px] leading-10 font-semibold tracking-[-0.035em]"
        >
          {title}
        </h1>
        {children}
      </div>
      {footer}
    </main>
  );
}
