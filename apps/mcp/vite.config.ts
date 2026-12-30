import { defineConfig } from 'vitest/config';

/** One file for Cloudflare, with the Supabase settings built in as they are in the site. */
export default defineConfig({
  build: { ssr: 'src/worker.ts', outDir: 'dist', target: 'es2023' },
  ssr: { target: 'webworker', noExternal: true, resolve: { conditions: ['workerd', 'import'] } },
  test: { name: 'mcp', environment: 'node' },
});
