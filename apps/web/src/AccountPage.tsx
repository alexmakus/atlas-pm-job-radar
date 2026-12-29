import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import type { Api } from './api.js';
import type { AuthClient } from './auth.js';
import { ErrorMessage, Page, PrivacyNote, secondaryButton, textButton } from './ui.js';
import { forgetVisit } from './visit.js';

interface Props {
  auth: AuthClient;
  api: Api;
  email: string | undefined;
}

export function AccountPage({ auth, api, email }: Props) {
  // Only decides whether to show the link. The database guards what is behind it.
  const admin = useQuery({
    queryKey: ['is-admin'],
    queryFn: ({ signal }) => api.isAdmin(signal),
  });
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
      {admin.data && (
        <section className="flex max-w-prose flex-col items-start">
          <h2 className="text-lg font-bold">Admin</h2>
          <Link to="/admin" className={textButton}>
            Crawl status
          </Link>
        </section>
      )}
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
