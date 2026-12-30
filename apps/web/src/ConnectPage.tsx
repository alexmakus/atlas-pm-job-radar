import { useMutation, useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useEffect } from 'react';
import { answerRequest, leaveFor, readRequest } from './apps.js';
import type { AuthClient } from './auth.js';
import { ErrorMessage, Page, primaryButton, secondaryButton } from './ui.js';

interface Props {
  auth: AuthClient;
  email: string | undefined;
  /** Supabase's number for the request, from the address it sent the member to. */
  id: string | undefined;
}

/** Where a member allows an AI app to search for them (MCP-6). */
export function ConnectPage({ auth, email, id }: Props) {
  const request = useQuery({
    queryKey: ['connection-request', id],
    queryFn: () => readRequest(auth, id ?? ''),
    enabled: Boolean(id),
    retry: false,
    // The request doesn't change while it is on screen.
    staleTime: Infinity,
  });
  const answer = useMutation({
    mutationFn: async (allow: boolean) => leaveFor(await answerRequest(auth, id ?? '', allow)),
  });

  const next = request.data && 'next' in request.data ? request.data.next : null;
  useEffect(() => {
    if (next) leaveFor(next);
  }, [next]);

  if (!id || request.isError) {
    return (
      <Page title="This request doesn't work any more">
        <p className="max-w-prose">
          It may have expired: a request lasts 10 minutes. Go back to your AI app and connect again.
        </p>
        <Link to="/" className={secondaryButton}>
          Go to search
        </Link>
      </Page>
    );
  }
  if (!request.data || 'next' in request.data) {
    return (
      <Page title="Connect an AI app">
        <p role="status" className="text-muted">
          Loading…
        </p>
      </Page>
    );
  }

  const { name, returnsTo } = request.data;
  // Stays busy once answered, while the browser leaves for the app.
  const busy = answer.isPending || answer.isSuccess;
  return (
    <Page title="Connect an AI app">
      <div className="flex max-w-prose flex-col gap-4">
        <p>
          <strong className="break-words">{name}</strong> wants to search Job Radar as{' '}
          <strong className="break-all">{email}</strong>.
        </p>
        <ul className="flex list-disc flex-col gap-1 pl-5">
          <li>It can search and read roles and companies.</li>
          <li>It gets your email address.</li>
          <li>It can't change anything here.</li>
        </ul>
        <p>
          Your answer goes to <strong className="break-all">{returnsTo}</strong>. Allow this only if
          you just started connecting from that app. Any app can call itself anything.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          disabled={busy}
          className={primaryButton}
          onClick={() => answer.mutate(true)}
        >
          Allow
        </button>
        <button
          type="button"
          disabled={busy}
          className={secondaryButton}
          onClick={() => answer.mutate(false)}
        >
          Don't allow
        </button>
      </div>
      <ErrorMessage>
        {answer.isError &&
          "That didn't work. Go back to your AI app and connect again if it keeps happening."}
      </ErrorMessage>
    </Page>
  );
}
