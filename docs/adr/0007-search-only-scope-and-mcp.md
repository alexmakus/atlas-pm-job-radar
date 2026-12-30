# ADR-0007: Search-only scope; read-only MCP access with personal API tokens

- Status: Accepted for the search-only scope. How AI apps connect (points 2 to 4, and the timing) is superseded by [ADR-0009](0009-mcp-oauth-on-cloudflare.md)
- Date: 2026-12-15
- Deciders: repo owner (product), Claude (engineering)

## Context
The first PRD draft included a private application tracker for each member: saved roles, statuses, notes, applied dates, CSV export, and the option to hide roles or companies. That makes the portal a record of each member's job search, which adds sensitive data, RLS surface and UI for something members already do in their own tools.

Members, the owner included, want to feed portal results into their own pipelines (spreadsheets, scripts, AI assistants) instead.

## Decision
1. **The portal is search only.** It crawls, classifies and serves roles. Members can search, filter, save searches and get email digests. It stores nothing about applications: no tracker, statuses, notes, applied dates or hidden items.
2. **Programmatic access is a read-only MCP server**, run as a Supabase Edge Function over stateless streamable HTTP. Tools: `search_roles`, `get_role`, `get_company`, `list_saved_searches`, `new_roles_for_saved_search`. No write tools.
3. **Auth is a personal API token** that each member creates and revokes in settings: shown once, stored as a SHA-256 hash, prefixed `apr_`, 90-day default expiry (max 365), at most 5 active per member, rate-limited per token. The function verifies the token and calls `mcp_*` RPCs scoped to the token owner.
4. OAuth, so the server can be added as a Claude custom connector without pasting a token, is P1 and needs its own ADR.

Invite-only access, magic-link sign-in, saved searches and digests are unchanged ([ADR-0004](0004-invite-only-auth.md)).

**Timing (2026-12-15):** building the MCP server and API tokens is deferred until after the v1 beta, so v1 can focus on the crawler, back end and web app. The design above stands.

## Consequences
- Less personal data held, and a smaller privacy and RLS surface. PRD §6.4 (tracker) and SRCH-6 (hide) are removed.
- A new secret type (member tokens) to protect: hashing, expiry, revocation, rate limits, no logging, and a prefix that secret scanners can detect.
- MCP clients receive employer-written text. Excerpts are returned in a clearly marked field so agents can treat them as data.
- Edge Function invocations count against the Supabase free tier (500k/month), far above expected use.
- Some MCP clients only support OAuth for remote servers; until MCP-6 ships, those clients can't connect.

## Alternatives
- **Keep the tracker in the portal:** rejected. Members prefer their own tools, and it adds sensitive data.
- **Public REST API instead of MCP:** possible later. MCP is what members' AI tools consume directly, and the same RPCs could back a REST API.
- **Local stdio MCP package calling Supabase with the member's session:** no hosting, but awkward session handling, and remote and cloud clients can't use it.
- **Cloudflare Worker for MCP:** a second place holding database credentials, for no gain over an Edge Function.
