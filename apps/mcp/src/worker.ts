import { createHandler } from './handler.js';

interface Env {
  ASSETS: { fetch: typeof fetch };
  MCP_LIMIT: { limit(options: { key: string }): Promise<{ success: boolean }> };
}

const handle = createHandler({
  url: import.meta.env.VITE_SUPABASE_URL,
  key: import.meta.env.VITE_SUPABASE_ANON_KEY,
});

/**
 * Runs for the addresses in wrangler.jsonc's `run_worker_first`, and for files that don't
 * exist. Everything else is served as a file without it.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const allow = async (member: string) => (await env.MCP_LIMIT.limit({ key: member })).success;
    return (await handle(request, allow)) ?? env.ASSETS.fetch(request);
  },
};
