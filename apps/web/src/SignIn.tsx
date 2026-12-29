import { useEffect, useRef, useState, type FormEvent } from 'react';
import { returnAddress, signInErrorMessage, type AuthClient } from './auth.js';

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
      if (result.error) setError(signInErrorMessage(result.error.code));
      else setSentTo(address);
    } catch {
      setError(signInErrorMessage(undefined));
    } finally {
      setSending(false);
    }
  }

  if (sentTo) {
    return (
      <section>
        <h2 ref={sentHeading} tabIndex={-1}>
          Check your email
        </h2>
        <p>
          We sent a sign-in link to <strong>{sentTo}</strong>. It works once and expires within an
          hour.
        </p>
        <button type="button" className="secondary" onClick={() => setSentTo(null)}>
          Use a different email
        </button>
      </section>
    );
  }

  return (
    <section>
      <h2>Sign in</h2>
      <p>Enter the email address your invite was sent to. We'll email you a sign-in link.</p>
      <form onSubmit={(event) => void submit(event)}>
        <label htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-describedby={error ? 'sign-in-error' : undefined}
        />
        <button type="submit" disabled={sending}>
          {sending ? 'Sending…' : 'Email me a link'}
        </button>
      </form>
      <div role="alert" id="sign-in-error" className="error">
        {error}
      </div>
      <h3>Privacy</h3>
      <p className="note">
        We keep your email address and, if you save any, your searches. We don't collect resumes or
        applications, and we don't track you. To have your account and data deleted, ask the person
        who invited you; it's done within 7 days.
      </p>
    </section>
  );
}
