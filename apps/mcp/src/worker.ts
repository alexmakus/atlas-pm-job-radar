import { createHandler } from './handler.js';

interface Limit {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}
interface Env {
  ASSETS: { fetch: typeof fetch };
  ADDRESS_LIMIT: Limit;
  MCP_LIMIT: Limit;
  MEMBER_POSTING_LIMIT: Limit;
  POSTING_LIMIT: Limit;
  CRAWLER_CONTACT_URL: string;
}

const allowBy = (limit: Limit) => async (key: string) => (await limit.limit({ key })).success;

/**
 * Runs for the addresses in wrangler.jsonc's `run_worker_first`, and for files that don't
 * exist. Everything else is served as a file without it.
 */
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const handle = createHandler({
      url: import.meta.env.VITE_SUPABASE_URL,
      key: import.meta.env.VITE_SUPABASE_ANON_KEY,
      contactUrl: env.CRAWLER_CONTACT_URL,
      allowAddress: allowBy(env.ADDRESS_LIMIT),
      allowMember: allowBy(env.MCP_LIMIT),
      allowMemberPosting: allowBy(env.MEMBER_POSTING_LIMIT),
      allowJobSite: allowBy(env.POSTING_LIMIT),
    });
    return (await handle(request)) ?? env.ASSETS.fetch(request);
  },
};
