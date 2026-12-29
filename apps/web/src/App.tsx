import type { Session } from '@supabase/supabase-js';
import { RouterProvider } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { returnAddress, type AuthClient } from './auth.js';
import { createAppRouter } from './router.js';
import { SignedOut, SignIn } from './SignIn.js';

interface Props {
  /** Null when the site was built without its Supabase settings. */
  auth: AuthClient | null;
  linkError?: string | null;
}

export function App({ auth, linkError = null }: Props) {
  if (auth) return <Gate auth={auth} linkError={linkError} />;
  return (
    <SignedOut title="Atlas PM Job Radar">
      <p>Sign-in isn't available yet.</p>
    </SignedOut>
  );
}

function Gate({ auth, linkError }: { auth: AuthClient; linkError: string | null }) {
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
  return <SignedIn auth={auth} email={session.user.email} />;
}

function SignedIn({ auth, email }: { auth: AuthClient; email: string | undefined }) {
  const [router] = useState(() => createAppRouter({ auth, email }));
  return <RouterProvider router={router} context={{ auth, email }} />;
}
