import type { Session } from '@supabase/supabase-js';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import type { Api } from './api.js';
import { returnAddress, type AuthClient } from './auth.js';
import { createAppRouter } from './router.js';
import { SignedOut, SignIn } from './SignIn.js';

export interface Backend {
  auth: AuthClient;
  api: Api;
}

interface Props {
  /** Null when the site was built without its Supabase settings. */
  backend: Backend | null;
  linkError?: string | null;
}

export function App({ backend, linkError = null }: Props) {
  if (backend) return <Gate backend={backend} linkError={linkError} />;
  return (
    <SignedOut title="Atlas PM Job Radar">
      <p>Sign-in isn't available yet.</p>
    </SignedOut>
  );
}

function Gate({ backend, linkError }: { backend: Backend; linkError: string | null }) {
  const { auth } = backend;
  // undefined until Supabase has checked the address and this device for a session.
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    const { data } = auth.onAuthStateChange((_event, next) => {
      // Supabase has read the sign-in link by now, but it leaves a bare "#" behind.
      if (next && window.location.href.includes('#')) {
        window.history.replaceState(null, '', returnAddress(window.location.href));
      }
      setSession(next);
    });
    return () => data.subscription.unsubscribe();
  }, [auth]);

  if (session === undefined) {
    return (
      <p role="status" className="p-6 text-muted">
        Loading…
      </p>
    );
  }
  if (session === null) return <SignIn auth={auth} linkError={linkError} />;
  return <SignedIn backend={backend} email={session.user.email} />;
}

function SignedIn({ backend, email }: { backend: Backend; email: string | undefined }) {
  const context = { ...backend, email };
  const [router] = useState(() => createAppRouter(context));
  // Made at sign-in, so signing out drops everything that was loaded.
  const [queries] = useState(createQueryClient);
  return (
    <QueryClientProvider client={queries}>
      <RouterProvider router={router} context={context} />
    </QueryClientProvider>
  );
}

function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        // Roles change once a night.
        staleTime: 10 * 60 * 1000,
        gcTime: 30 * 60 * 1000,
        retry: 1,
        // Without a connection, fail and say so instead of waiting for one.
        networkMode: 'always',
      },
    },
  });
}
