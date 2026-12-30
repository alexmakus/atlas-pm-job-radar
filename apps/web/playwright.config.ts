import { defineConfig, devices } from '@playwright/test';
import { stack } from './e2e/stack.js';

// Supabase only sends sign-in links to this address (supabase/config.toml).
const baseURL = 'http://127.0.0.1:5173';

/** The built site against a local Supabase. See docs/engineering/LOCAL_SETUP.md. */
export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.e2e.ts',
  globalSetup: './e2e/setup.ts',
  fullyParallel: true,
  workers: 4,
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  // The installed Chrome, so there is no browser to download.
  use: { baseURL, channel: 'chrome' },
  projects: [
    {
      name: 'computer',
      testIgnore: 'lighthouse.e2e.ts',
      use: { viewport: { width: 1280, height: 800 } },
    },
    { name: 'phone', testIgnore: 'lighthouse.e2e.ts', use: devices['Pixel 7'] },
    { name: 'lighthouse', testMatch: 'lighthouse.e2e.ts', timeout: 180_000 },
  ],
  webServer: {
    // Its own folder, so a normal build isn't replaced by one that points at this computer.
    command:
      'pnpm exec vite build --outDir e2e/dist && pnpm exec vite preview --outDir e2e/dist --host 127.0.0.1 --port 5173 --strictPort',
    url: baseURL,
    env: { VITE_SUPABASE_URL: stack.API_URL, VITE_SUPABASE_ANON_KEY: stack.ANON_KEY },
  },
});
