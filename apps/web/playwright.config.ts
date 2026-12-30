import { defineConfig, devices } from '@playwright/test';
import { stack } from './e2e/stack.js';

// Supabase only sends sign-in links to this address (supabase/config.toml).
const baseURL = 'http://127.0.0.1:5173';
const env = { VITE_SUPABASE_URL: stack.API_URL, VITE_SUPABASE_ANON_KEY: stack.ANON_KEY };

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
  // Their own folders, so a normal build isn't replaced by one that points at this computer.
  webServer: [
    {
      command:
        'pnpm exec vite build --outDir e2e/dist/site && pnpm exec vite preview --outDir e2e/dist/site --host 127.0.0.1 --port 5173 --strictPort',
      url: baseURL,
      env,
    },
    {
      // Cloudflare's own runtime, with the settings the live site uses.
      command:
        'pnpm exec vite build --outDir e2e/dist/worker-site && pnpm --filter @radar/mcp exec vite build --outDir ../web/e2e/dist/mcp && pnpm exec wrangler dev apps/web/e2e/dist/mcp/worker.js --cwd ../.. --assets apps/web/e2e/dist/worker-site --ip 127.0.0.1 --port 8787',
      url: 'http://127.0.0.1:8787/.well-known/oauth-protected-resource/mcp',
      env: { ...env, WRANGLER_SEND_METRICS: 'false', CI: '1' },
    },
  ],
});
