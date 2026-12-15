import { LEVELS } from '@radar/shared';

export function App() {
  return (
    <main
      style={{
        fontFamily: 'system-ui, sans-serif',
        maxWidth: 640,
        margin: '4rem auto',
        padding: '0 1rem',
      }}
    >
      <h1>Atlas PM Job Radar</h1>
      <p>Invite-only search for product-management roles across the US and Canada.</p>
      <p>Pre-alpha. Tracking {LEVELS.length} role levels, from associate PM to CPO.</p>
    </main>
  );
}
