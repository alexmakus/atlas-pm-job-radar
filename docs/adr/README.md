# Architecture Decision Records

We record significant decisions as short ADRs (context → decision → consequences). New ADRs copy [`template.md`](template.md) and take the next number. To change a decision, write a new ADR that supersedes the old one, and mark the old one `Superseded by ADR-XXXX`.

| # | Decision | Status |
|---|---|---|
| [0001](0001-own-crawler.md) | Own crawler, no third-party job datasets | Accepted |
| [0002](0002-free-tier-stack.md) | Supabase, Cloudflare Pages and Resend on free tiers | Accepted |
| [0003](0003-public-repo-and-github-actions.md) | Public repo with GitHub Actions as compute | Accepted |
| [0004](0004-invite-only-auth.md) | Invite-only access with Supabase Auth | Accepted |
| [0005](0005-static-spa.md) | Static SPA rather than a server-rendered framework | Accepted |
| [0006](0006-role-lifecycle.md) | Role lifecycle and freshness semantics | Accepted |
| [0007](0007-search-only-scope-and-mcp.md) | Search-only scope; read-only MCP access with personal API tokens | Accepted |
| [0008](0008-viewing-history-in-browser.md) | Last visit and viewed roles stay in the browser | Accepted |
