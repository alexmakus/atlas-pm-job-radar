# ADR-0009: AI apps connect with OAuth, to an MCP server on Cloudflare

- Status: Accepted
- Date: 2026-12-30
- Deciders: repo owner (product), Claude (engineering)
- Supersedes: points 2 (hosting and tools), 3 and 4 of [ADR-0007](0007-search-only-scope-and-mcp.md), and its timing

## Context
Members should be able to use the portal from the AI app of their choice. ADR-0007 planned personal API tokens first and OAuth later. On 2026-12-30 the apps' own documentation said:

- ChatGPT can't send a token that a member pastes. It needs OAuth.
- Claude, Claude Code, VS Code and Gemini CLI accept OAuth or a pasted token. (Cursor's and Codex's pages couldn't be read.)

So tokens alone would leave out a large app, and OAuth alone covers every app we could check. Supabase Auth now has an OAuth 2.1 server, in beta, on the Free plan at no extra charge.

A test against a local Supabase showed what its tokens can do. A connected app gets a token with the member's full rights, marked with a `client_id`. Supabase Auth refuses to let it change the account (email, password, sign-in factors). The database didn't: the token could save a search and read the member's own `members` row, unsubscribe token included.

## Decision
1. **OAuth only.** Supabase Auth is the authorization server, with dynamic client registration on, because AI apps register themselves. Members approve each app on our page `/oauth/consent` and disconnect it on the account page. No personal API tokens, so no `api_tokens` table.
2. **The database keeps apps read-only.** Before every API request it runs `check_api_request()`, which lets a token with a `client_id` call only the functions on a short list. Anything added later is closed to apps until it is listed. This holds even when an app skips the MCP server and calls the database itself.
3. **The MCP server runs in the Cloudflare Worker that serves the site** (`apps/mcp`, at `/mcp`). It calls the database as the member, with the member's token, so it holds no secret key and needs no `mcp_*` functions.
4. **Every request checks the token with Supabase Auth**, not only its signature, so disconnecting an app or removing a member works from the next request.
5. **Tools:** `search_roles`, `count_roles`, `get_role`, `find_companies`. The two for saved searches follow once members can save searches.
6. **60 requests a minute per member**, counted by Cloudflare. No daily limit.

## Consequences
- One address to add and a sign-in, with nothing to copy or leak.
- Scripts that can't do OAuth can't connect. Tokens can still be added if someone needs them.
- We depend on a Supabase feature in beta. It has a switch in the dashboard; while it's off, the account page doesn't mention AI apps and nobody can connect.
- Anyone can register an app under any name, because registration is open. Only members can approve one. The approval page says where the answer goes, which an app can't fake, and that the name proves nothing.
- Supabase's tokens don't name the server they are for. Ours is the only one this project serves, so the server accepts any app token of this project, and refuses members' own sessions.
- For up to an hour after disconnecting, an app that kept its token could still call the listed search functions on the database directly. It would see the job catalog, nothing about the member.
- An app also learns the member's email address. The approval page says so.
- `check_api_request()` runs before every API request, the site's and the crawler's too. If it broke, everything would. SQL and browser tests cover it, and one statement turns it off ([OPERATIONS](../engineering/OPERATIONS.md#ai-apps-mcp)).
- Requests to `/mcp` count against Cloudflare's free 100,000 a day. If they ran out, `/mcp` would stop and the site wouldn't.

## Alternatives
- **Personal tokens first (ADR-0007):** leaves out ChatGPT, and needs a token table, hashing, expiry and a service key on the server.
- **Both:** two ways into the same data to build and keep secure.
- **Supabase Edge Function:** needs its own deployment and secrets. The Worker already deploys with the site, and ADR-0007's objection to it, a second place with database credentials, is gone.
- **Row-level security rules that look at `client_id`:** one more rule on each table and function, and open by default for whatever we add next.
