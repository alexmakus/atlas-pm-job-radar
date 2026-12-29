import { useState } from 'react';
import type { AuthClient } from './auth.js';
import { ErrorMessage, Page, PrivacyNote, secondaryButton } from './ui.js';
import { forgetVisit } from './visit.js';

export function AccountPage({ auth, email }: { auth: AuthClient; email: string | undefined }) {
  const [failed, setFailed] = useState(false);
  const [forgotten, setForgotten] = useState(false);

  async function signOut() {
    setFailed(false);
    try {
      // This device only; other devices stay signed in.
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) setFailed(true);
    } catch {
      setFailed(true);
    }
  }

  return (
    <Page title="Account">
      <p>
        Signed in as <strong className="break-all">{email}</strong>.
      </p>
      <button type="button" className={secondaryButton} onClick={() => void signOut()}>
        Sign out
      </button>
      <ErrorMessage>
        {failed && "We couldn't sign you out. Check your connection and try again."}
      </ErrorMessage>
      <section className="flex max-w-prose flex-col items-start gap-3">
        <h2 className="text-lg font-bold">This device</h2>
        <p>
          To mark new roles, this browser remembers when you were last here. We don't keep a record
          of it.
        </p>
        <button
          type="button"
          className={secondaryButton}
          onClick={() => {
            forgetVisit();
            setForgotten(true);
          }}
        >
          Forget my last visit
        </button>
        <p role="status" className="text-muted empty:hidden">
          {forgotten && 'Forgotten. Your next search counts as a first visit.'}
        </p>
      </section>
      <section className="flex max-w-prose flex-col gap-2">
        <h2 className="text-lg font-bold">Privacy</h2>
        <PrivacyNote />
      </section>
    </Page>
  );
}
