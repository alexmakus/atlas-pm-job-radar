import type { Session } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';
import type { AuthClient } from './auth.js';
import { SignIn } from './SignIn.js';

interface Props {
  /** Null when the site was built without its Supabase settings. */
  auth: AuthClient | null;
  linkError?: string | null;
}

export function App({ auth, linkError = null }: Props) {
  return (
    <main>
      <h1>Atlas PM Job Radar</h1>
      <p>Invite-only search for product-management roles across the US and Canada.</p>
      {auth ? <Gate auth={auth} linkError={linkError} /> : <p>Sign-in isn't available yet.</p>}
    </main>
  );
}

function Gate({ auth, linkError }: { auth: AuthClient; linkError: string | null }) {
  // undefined until Supabase has checked the address and this device for a session.
  const [session, setSession] = useState<Session | null | undefined>(undefined);

  useEffect(() => {
    const { data } = auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, [auth]);

  if (session === undefined) return <p role="status">Loading…</p>;
  if (session === null) return <SignIn auth={auth} linkError={linkError} />;
  return <Home auth={auth} email={session.user.email} />;
}

function Home({ auth, email }: { auth: AuthClient; email: string | undefined }) {
  const [failed, setFailed] = useState(false);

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
    <section>
      <p>
        Signed in as <strong>{email}</strong>.
      </p>
      <p>Role search is coming soon.</p>
      <button type="button" className="secondary" onClick={() => void signOut()}>
        Sign out
      </button>
      <div role="alert" className="error">
        {failed && "We couldn't sign you out. Check your connection and try again."}
      </div>
    </section>
  );
}
