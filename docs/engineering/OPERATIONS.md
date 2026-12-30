# Operations runbook

## 1. Scheduled workflows

| Workflow | Schedule (UTC) | Purpose |
|---|---|---|
| `crawl.yml` | 05:00 daily | nightly crawl (planner → shards → finalizer) |
| `digest.yml` | 12:00 daily (≈ 07:00 ET, 08:00 during EDT; adjust at DST) | send daily/weekly digests |
| `smoke.yml` | 04:30 daily | one known board per platform; fails fast if an adapter broke |
| `keepalive.yml` | 09:17 daily | light read query on the database so Supabase Free doesn't pause the project (needed until the nightly crawl writes daily). The weekly metrics-snapshot commit that keeps scheduled workflows enabled is still to come. |
| `discovery.yml` | Sundays 07:00 | rotating qualification scan → opens a PR with proposed additions and removals |
| `backup.yml` | Sundays 08:00 | `pg_dump` of catalog tables + member tables → encrypted artifact (90-day retention) |

## 2. Free-tier hazards and countermeasures

| Hazard | Countermeasure | How you'd notice |
|---|---|---|
| Supabase pauses a project after a week of low activity | daily `keepalive.yml` query; later the nightly crawl writes every day as well | Supabase emails a pause warning; keepalive or crawl fails with a connection error. If paused, restore from the dashboard, then run `keepalive.yml` manually |
| GitHub disables scheduled workflows after 60 days without repo activity | weekly keepalive commit by the bot | `smoke.yml` missing for > 36 h → owner email from the GitHub notification on the keepalive failure; check the Actions tab monthly |
| Resend daily cap (100/day) | digest budget guard at 70/day | `digest_sends` shortfall in the job summary |
| No automatic backups on Supabase Free | weekly `backup.yml` | backup job failure issue |

## 3. Common procedures

### Invite a member (v1)
1. Supabase dashboard → Authentication → Users → **Invite user** → email.
2. The member receives an email (sent via Resend SMTP) and clicks the link.
3. A `members` row is created automatically.

The invite link expires after the time set for email links in Supabase Auth (1 hour by default). Until it has been opened, the member can't ask for a sign-in link. If it expired, send the invite again.

### Turn on sign-in for the live site (once)
Done on 2026-12-28. Kept for rebuilding the project or changing its address.
1. Supabase → Authentication → sign-in providers: turn **off** new user sign-ups, and keep the **Email** provider **on**. With Email off, nobody can sign in, invited or not.
2. Supabase → Authentication → URL Configuration: set the Site URL to the live site's address, and add `<live site address>/**` as a redirect URL.
3. Cloudflare → the `atlas-pm-job-radar` Worker → Settings → Build: add the build variables `VITE_SUPABASE_URL` (`https://<project ID>.supabase.co`, with the ID from the Supabase dashboard address) and `VITE_SUPABASE_ANON_KEY` (the publishable key, `sb_publishable_...`, from Settings → API Keys; never a secret key). Then run the latest build again.
4. Invite yourself, open the link, then make yourself admin (below).

### Remove a member
1. Supabase dashboard → delete the user.
2. Cascading deletes remove `members`, saved searches, connected AI apps and digest history. The apps are refused from their next request.
3. Confirm with `select count(*) from members where user_id = '<id>'` returning 0.

### AI apps (MCP)
How it works: [ADR-0009](../adr/0009-mcp-oauth-on-cloudflare.md). The server deploys with the site.

**Turn on (once),** after the migration `20261230000003_ai_app_access.sql` has been applied. That order matters: without it, a connected app can change the member's data.
1. Supabase → Authentication → URL Configuration: check that the Site URL is the live site's address.
2. Supabase → Authentication → OAuth Server: turn it on, set the authorization path to `/oauth/consent`, and allow dynamic client registration.
3. On the live site, the account page now shows "Connect your AI" with the address `<live site address>/mcp`. Add that to an AI app as a custom connector, sign in and approve.

**Turn off:** switch the OAuth server off in the same place. The account page stops mentioning AI apps.

**See what is connected:** Supabase → Authentication → OAuth Apps. Apps register themselves, so expect entries nobody approved; they can't do anything. Deleting one disconnects everyone who uses it.

**If the whole site and the crawl suddenly get errors from the database,** the check that limits apps may be the cause. Turn the OAuth server off first, then run in the SQL editor: `alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';`

### Run a discovery (qualification) scan
1. Actions → **Discovery (qualification scan)** → **Run workflow**, or push a `scan/<anything>` branch cut from `main` (runs with the defaults). Defaults scan every Greenhouse, Lever, Ashby and Workday candidate (about 1,500 boards, roughly 25–45 minutes). Workday boards are searched for "product", and up to 10 PM postings per board with vague locations ("3 Locations") are looked up individually.
2. If the registry changed, the run pushes a `bot/registry-<run id>` branch (see the run summary).
3. Open a PR from that branch to `main` (Claude does this). CI validates the registry; the PR auto-merges when green.

To add employers, append rows to `data/seeds/employers.csv` (name and website are enough), merge, then push a `scan/seeds-<anything>` branch. To retry boards that were throttled, push a `scan/pending-<anything>` branch. The run log has one `resolved` line per employer (which board was found and how, or which unsupported job system it uses) and one `seed board` line per board scanned.

### Nightly crawl
- `crawl.yml` runs daily at 06:23 UTC. By hand: Actions → **Nightly crawl** → **Run workflow**, or push a `crawl/<anything>` branch cut from `main`.
- The run summary shows boards read and failed per platform, and roles opened, updated and closed. The job fails when under 80% of boards could be read or a database write failed; roles are safe either way (ADR-0006).

### Database migrations
- New files in `supabase/migrations/` apply to production automatically when merged to `main` (`db-migrate.yml`, `supabase db push`). Re-run from Actions → **Apply database migrations** → **Run workflow**.
- Needs the repository secret `SUPABASE_DB_URL`: Supabase dashboard → **Connect** → **Session pooler** connection string, with the database password filled in.
- Migrations are forward-only. To undo one, merge a new migration that reverses it.

### Make someone admin
In the Supabase SQL editor, with the ID shown under Authentication → Users: `update members set role = 'admin' where user_id = '<id>';`

### Disable a company or board
Set `enabled: false` (board) or `status: paused` (company) in `data/companies.yaml` and merge. Takes effect on the next crawl.

### Handle a takedown or "please stop" request
1. Set the company to `status: excluded` with a reason.
2. Merge within 7 days.
3. Reply to the requester.

### Re-run a failed crawl
Actions → `crawl.yml` → **Run workflow** (optionally `platform=` or `board=` inputs). The run is idempotent.

### Rotate secrets
- Supabase service key: regenerate in the dashboard → update the GitHub secret → re-run smoke.
- Resend key: same pattern.

## 4. Monitoring

- **Crawl health issue** (label `crawl-health`): the finalizer opens or updates it per [CRAWLER §9](CRAWLER.md#9-health-checks-finalizer).
- **Admin status page** (`/admin`, linked from an admin's account page): last run, board success by platform, roles opened/closed, failing boards, last 14 nights.
- **Weekly metrics snapshot:** `data/stats/weekly.json` (counts only) feeds the PRD success metrics.

## 5. Incident checklist

1. Is the database reachable (not paused)? Restore it from the Supabase dashboard if paused.
2. Did the scheduled workflow run? Check the Actions tab. Re-enable workflows if GitHub disabled them.
3. Is one platform failing? Look at the platform success rate in the health issue, then disable or fix that adapter.
4. Is there a data-integrity problem (mass closures)? Lifecycle closure requires `success_complete`, so mass closure means a bug. Reopen roles closed in the last run with `scripts/reopen-run.ts <run_id>`.
5. Write a short note in the health issue: cause, fix, follow-up.
