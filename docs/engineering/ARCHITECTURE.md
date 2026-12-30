# Architecture / Technical Design — Atlas PM Job Radar v1

| | |
|---|---|
| Status | Draft for review |
| Last updated | 2026-12-30 (MCP server: [ADR-0009](../adr/0009-mcp-oauth-on-cloudflare.md)); 2026-12-15 (search-only scope: [ADR-0007](../adr/0007-search-only-scope-and-mcp.md)) |
| Related | [PRD](../product/PRD.md) · [Data model](DATA_MODEL.md) · [Crawler](CRAWLER.md) · [ADRs](../adr/) |

## 1. Overview

The system has four moving parts and no always-on server:

1. **Crawler and jobs (GitHub Actions):** scheduled TypeScript programs. They read employers' ATS endpoints, normalize the roles, and write them to Postgres. The same runner sends digest emails.
2. **Database, auth and API (Supabase):** Postgres holds roles, companies and member data. Supabase Auth handles invite-only sign-in. Row-level security (RLS) protects member data. The web app talks to the database through Supabase's auto-generated API and a few SQL functions (RPC).
3. **Web app (Cloudflare Workers static assets):** a static single-page app (Vite + React + TypeScript) served from Cloudflare's CDN by a Worker configured in `wrangler.jsonc`. It calls Supabase directly with the member's session token.
4. **MCP server (the same Cloudflare Worker):** stateless and read-only, over streamable HTTP. Members' AI apps sign in with OAuth through Supabase Auth and search the same catalog.

The portal is search only. It stores no applications, statuses, notes or saved roles.

```mermaid
flowchart LR
  subgraph GH[GitHub · public repo]
    REG[(data/companies.yaml\ncompany registry)]
    subgraph ACT[GitHub Actions · scheduled]
      CR[crawl workflow\nsharded matrix]
      DG[digest workflow\n07:00 ET]
      KA[keepalive + health]
    end
  end
  ATS[(Employer ATS endpoints\nGreenhouse · Lever · Ashby · Workday · Oracle · iCIMS · ...)]
  subgraph SB[Supabase · free]
    PG[(Postgres\nroles · companies · members)]
    AUTH[Auth\ninvite-only]
    EF[Edge Function\nadmin-invite · P1]
  end
  CF[Cloudflare Worker\nstatic assets · SPA]
  MCP[Same Worker\n/mcp · read-only]
  RS[Resend\nemail]
  U((Member browser))
  T((Member's AI app))

  REG --> CR
  CR -- HTTPS GET/POST --> ATS
  CR -- service key --> PG
  DG -- service key --> PG
  DG --> RS --> U
  AUTH -- magic link via Resend SMTP --> U
  U --> CF
  U -- anon key + session JWT --> PG
  U --> AUTH
  KA --> PG
  T -- member's OAuth token --> MCP
  T -- sign-in and approval --> AUTH
  MCP -- same token, listed functions only --> PG
```

## 2. Stack choices

| Concern | Choice | Why | Alternatives considered |
|---|---|---|---|
| Language | TypeScript everywhere (Node 22 LTS) | One language for crawler, shared types and UI; good HTML/JSON tooling | Python crawler + TS web (two toolchains) |
| Repo layout | pnpm workspaces monorepo | Shared `packages/shared` types and classifiers used by crawler and web | Separate repos |
| Scheduler/compute | GitHub Actions on a public repo | Free for standard runners on public repos; 6 h per job, 20 concurrent jobs on Free ([ADR-0003](../adr/0003-public-repo-and-github-actions.md)) | Cloudflare Cron Workers (CPU limits), a VPS (not $0) |
| Database + auth | Supabase Free (Postgres + Auth + RLS) | Real Postgres with full-text search; built-in invite flow; RLS for member privacy | Neon + separate auth; Firebase (no SQL) |
| Web hosting | Cloudflare Workers static assets, deployed by Workers Builds from `main` | Static asset requests are free and unlimited; only the MCP server runs code; Cloudflare's recommended path for new static sites (replaces Pages) | Cloudflare Pages, Vercel Hobby, GitHub Pages |
| Web framework | Vite + React + TanStack Router/Query; Tailwind | Static output, no server runtime needed; fast to build | Next.js (needs server runtime for most features), SvelteKit |
| MCP server | In the site's Cloudflare Worker, official MCP TypeScript SDK, streamable HTTP, stateless; OAuth by Supabase Auth ([ADR-0009](../adr/0009-mcp-oauth-on-cloudflare.md)) | Deploys with the site; holds no secret key; every AI app we checked can sign in | Supabase Edge Function (its own deployment), local stdio server (no remote clients) |
| Email | Resend Free, used both as the Supabase Auth SMTP and for digests | 3,000/month, 100/day; simple API | Brevo, Postmark (no free tier) |
| HTML parsing | `undici` fetch + `cheerio` | Light, no headless browser | Playwright (heavy; only if ever needed) |
| Testing | Vitest, Playwright (web e2e), pgTAP or SQL tests for RLS | | |

## 3. Components

### 3.1 Company registry (`data/companies.yaml`)
The source of truth for *what* we crawl: one entry per board (`platform`, `token`), plus company metadata and inclusion evidence. It is changed by pull request and validated in CI against a JSON Schema. A sync step upserts it into the `companies` / `boards` tables at the start of each crawl. See [COMPANY_LIST.md](COMPANY_LIST.md).

### 3.2 Crawler (`packages/crawler`)
- **Adapters**, one per ATS, implementing `listJobs(board): AsyncIterable<RawJob>` and optional `getJob(board, id)`.
- **Pipeline:** fetch → parse → normalize (title, level, family, location, workplace type, pay) → classify in/out of scope → dedupe and link reposts → upsert → lifecycle (close or reopen) → metrics.
- **Scheduling:** a nightly workflow. A planner job splits boards into shards by platform and size; a matrix runs the shards in parallel with per-host concurrency and pacing; a finalizer job runs lifecycle updates and the health check.
- Full spec: [CRAWLER.md](CRAWLER.md).

### 3.3 Database (`supabase/migrations`)
Schema, indexes, RLS policies and RPC functions are managed as SQL migrations and applied by CI on merge to `main`. See [DATA_MODEL.md](DATA_MODEL.md).

### 3.4 Web app (`apps/web`)
Routes:
- `/` (role list + filters)
- `/roles/:id`
- `/companies/:slug` (P1)
- `/searches`
- `/account` (connected AI apps; digest preference later)
- `/oauth/consent` (approve an AI app; Supabase sends members here)
- `/admin` (admin role only: crawl status; invites are P1)

There is no login route. Every address shows the sign-in form until the member is signed in, and the email link returns to the address it was requested from, so shared links survive signing in.

Reads go through `search_roles(filters jsonb, cursor)`. It is a SQL function that applies filters, full-text search and keyset pagination, and enforces that the caller is a signed-in member. Writes (saved searches, preferences) go to tables protected by RLS.

### 3.5 Digest job (`packages/jobs/digest`)
Runs daily at 07:00 ET. For each member due a digest, it evaluates their saved searches against roles first seen since their last digest, renders one email (React Email or MJML template), and sends it via Resend. It then records `digest_sends`. A **budget guard** caps sends per day (§6). Members over budget roll to the next day with a combined digest.

### 3.6 MCP server (`apps/mcp`)
Runs at `/mcp` on the site's own address. `wrangler.jsonc` sends only that and its discovery address to the Worker's code; everything else is served as files.
- **Transport:** streamable HTTP, stateless. Serves the 2026-07-28 protocol and the 2025 one that many apps still speak.
- **Auth:** an app without a token gets a 401 that leads it to `/.well-known/oauth-protected-resource/mcp`, and from there to Supabase Auth. Each request's token is checked with Supabase Auth, must belong to a connected app, and counts towards 60 requests a minute per member.
- **Tools (read-only):** `search_roles`, `count_roles`, `get_role`, `get_posting`, `find_companies`. Inputs are checked against schemas; an unknown filter is an error. At most 50 roles a page.
- **Data access:** calls `search_roles`, `search_facets`, `role_detail`, `find_companies` and `posting_source` with the member's token. The database refuses that token anything else ([DATA_MODEL §4](DATA_MODEL.md)).
- **Full postings:** we store only the opening of each posting. `get_posting` reads the rest from the employer's job site when asked, with the crawler's `getJob`, and keeps nothing ([ADR-0010](../adr/0010-read-full-postings-on-request.md)). At most 30 a minute per job system. The server's instructions tell the app to use it before judging fit or writing an application.
- **Untrusted text:** the excerpt and the full posting are returned as `employer_text`, and the server's instructions tell the app to treat employers' words as information. Links that aren't http(s) are dropped.
- **Settings:** the Supabase address and publishable key are built in, from the same build variables as the site's.

### 3.7 Admin
- **v1:** invites are made in the Supabase dashboard ("Invite user"), with self sign-up disabled. Admins are marked in `members.role = 'admin'`.
- **P1:** an `admin-invite` Supabase Edge Function checks that the caller is an admin, then calls the Auth admin API with the service key. The service key never reaches the browser.

## 4. Key flows

### 4.1 Nightly crawl
```mermaid
sequenceDiagram
  participant S as Scheduler (cron 05:00 UTC)
  participant P as Planner job
  participant W as Worker jobs (matrix)
  participant A as ATS endpoints
  participant D as Postgres
  S->>P: start
  P->>D: sync registry → boards
  P->>P: build shards (by platform/host, size)
  P-->>W: shard list
  loop each board in shard (paced per host)
    W->>A: list jobs (cache-busted)
    A-->>W: jobs | error
    W->>D: upsert role_observations + roles (success) / board_run error (failure)
  end
  W-->>P: done
  P->>D: lifecycle: close roles missing 2 successful runs; repost links; ghost flags
  P->>D: crawl_runs summary
  P->>P: health check → open GitHub issue on failure/drop
```

### 4.2 Sign-in (invite-only)
1. The admin invites an email in the Supabase dashboard.
2. Supabase Auth sends the invite through Resend SMTP.
3. The member clicks the link, a session is created, and a trigger creates the `members` row.
4. Later sign-ins use a magic link. With sign-ups disabled, unknown emails get no link. Neither do invited emails whose invite link was never opened. The sign-in page answers all three the same way ("If this address has an invite, a sign-in link is on its way", with what to do if nothing arrives), so a visitor can't use it to find out who is a member.

Links use Supabase's implicit flow, not PKCE. Dashboard invites can't use PKCE, and a PKCE link only works in the browser that requested it.

### 4.3 Digest
At 07:00 ET, the job selects members who are due. For each member, it gathers new matching roles (union of their saved searches, minus roles already sent). If there are any, it sends one email and logs `digest_sends` and `digest_items`.

### 4.4 Connecting an AI app
1. The member copies the server's address from the account page into their AI app.
2. The app asks the server, is told to sign in, registers itself with Supabase Auth, and opens Supabase's authorization address in the browser.
3. Supabase sends the member to `/oauth/consent`. They sign in if needed, see who asks and where the answer goes, and allow it or don't.
4. The app gets a token, valid for an hour and renewed by the app, and calls tools with it.
5. The member can disconnect the app on the account page. The server refuses it from the next request.

## 5. Environments and configuration

| Env | Web | DB | Crawler |
|---|---|---|---|
| Local | `vite dev` | Supabase CLI (local Docker) | runs against local DB with fixture HTTP responses |
| Production | Cloudflare Workers static assets (`main`, Workers Builds) | Supabase free project | GitHub Actions on `main` |
| Preview | Workers Builds preview versions for non-production branches (optional) | production DB **read-only** anon key (no writes from previews) | — |

Only one hosted Supabase project is used, because the free plan allows two active projects. A second can be added for staging if needed.

Secrets (never committed):
- GitHub Actions: the crawl takes the project address from `SUPABASE_DB_URL` and falls back to `SUPABASE_URL` (the project's API URL, `https://<project-ref>.supabase.co`, from Settings → API; not the `db.<ref>` database host, which is IPv6-only — the crawler recovers the ref from that and other common mistakes), `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, `CRAWLER_CONTACT_URL`, `SUPABASE_DB_URL` (Session pooler connection string; used by `db-migrate.yml` and `keepalive.yml`).
- Cloudflare Workers Builds (build variables): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (holds the publishable key, which replaces Supabase's older anon key; public by design, RLS protects data).
- The MCP server has no secrets. It uses the two build variables above.

## 6. Free-tier budget

Limits as published on 2026-12-15. Re-check quarterly.

| Service | Free-tier limit | Our expected usage (25 members) | Headroom / guard |
|---|---|---|---|
| Supabase DB | 500 MB per project; 50,000 MAU; 5 GB egress; no automatic backups; **project pauses after 1 week of inactivity**; 2 active projects | ~150 MB (≈ 30k roles with trimmed descriptions, observations pruned) | Store description excerpts (≤ 4 KB) not full HTML; prune observations > 30 days; weekly export to repo artifacts; nightly crawl writes keep it active |
| Resend | 100 emails/day, 3,000/month | ≤ 25 digests/day + sign-in links | Digest budget guard: 70/day; the rest reserved for auth emails |
| GitHub Actions | Free on public repos; 6 h per job; 20 concurrent jobs; **scheduled workflows auto-disable after 60 days without repo activity** | ~8 shard jobs × ≤ 45 min nightly | Weekly bot commit (registry/metrics snapshot) keeps the repo active; alert if a scheduled run is missed |
| Cloudflare Workers (static assets) | Static asset requests free and unlimited; Worker script requests 100,000/day (only the MCP server, and addresses that aren't pages or files); Workers Builds has a monthly build-minute allowance on Free | ~60 builds/month; a few thousand MCP requests a month | MCP requests limited to 60/min per member; if the daily allowance ran out, `/mcp` would stop and the site wouldn't. Build only on `main` and PRs touching `apps/web` or `apps/mcp` |

**Upgrade path, if needed:**
- Supabase Pro ($25/mo) removes pausing, adds backups and 8 GB.
- Resend Pro ($20/mo) removes the daily cap.

Neither is needed at ≤ 25 members.

## 7. Cross-cutting concerns

- **Observability:** each crawl writes `crawl_runs` and `board_runs` rows (status, HTTP code, duration, counts). The admin page and a markdown run summary in the Actions log read from them. Logs never include member data.
- **Idempotency:** upserts keyed by `(board_id, external_id)`. Re-running a shard is safe.
- **Failure isolation:** one board's failure never fails its shard. A shard's failure never fails the run. Lifecycle closes roles only for boards with a successful fetch.
- **Responsible crawling:** a clear User-Agent with a contact URL, robots.txt checks for HTML sources, per-host pacing, exponential backoff on 429/5xx, and a kill switch per company or platform in the registry.
- **Time:** all timestamps are UTC `timestamptz`. The UI renders them in the member's local zone.

## 8. Decisions and trade-offs

Recorded as ADRs in [`docs/adr`](../adr/):
- 0001 Own crawler, no third-party job datasets
- 0002 Supabase + Cloudflare (Workers static assets; originally Pages) + Resend on free tiers
- 0003 Public repo, GitHub Actions as compute
- 0004 Invite-only access with Supabase Auth
- 0005 Static SPA instead of a server-rendered framework
- 0006 Role lifecycle and freshness semantics
- 0007 Search-only scope; read-only MCP access with personal API tokens (MCP part superseded by 0009)
- 0008 Last visit and viewed roles stay in the browser
- 0009 AI apps connect with OAuth, to an MCP server on Cloudflare
