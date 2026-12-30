# Operations runbook

Each item below is marked **Live** (it exists and runs today) or **Planned** (written down, not built). Don't rely on a Planned one.

## 1. Workflows

| Workflow | Status | When (UTC) | Purpose |
|---|---|---|---|
| `crawl.yml` | Live | 06:23 daily, or by hand | nightly crawl, as one job. Opens or updates the issue "Nightly crawl failed" when it fails |
| `keepalive.yml` | Live | 09:17 daily, or by hand | light read query on the database so Supabase Free doesn't pause the project |
| `backup.yml` | Live since 2026-12-30 ([§6](#6-backups)) | Sundays 08:41, or by hand | `pg_dump` of the `public` schema, the list of applied migrations and the `auth` data → encrypted artifact (90-day retention) |
| `db-migrate.yml` | Live | on merge to `main` that changes `supabase/migrations/`, or by hand | lists pending migrations, takes an encrypted backup, applies them. Opens or updates "Database migration failed" when it fails |
| `discovery.yml` | Live | by hand only | qualification scan → pushes a `bot/registry-<run id>` branch with proposed additions |
| `audit.yml` | Live | Mondays 07:52, and on PRs that change dependencies | `pnpm audit` for high-severity advisories. Not required to merge. A failed weekly run opens an issue |
| `ci.yml` | Live | every PR and push to `main` | the three required checks, plus a warning when one PR changes both a migration and the site |
| `crawl.yml` as planner → shards → finalizer | Planned | | only if one job nears its time limit ([CRAWLER §4.1](CRAWLER.md#41-sharding-and-scheduling)) |
| `crawl.yml` inputs `platform=` and `board=` | Planned | | re-run one platform or board. Today a run by hand reads everything |
| `discovery.yml` on a weekly schedule, proposing removals | Planned | | today it runs by hand and only adds or refreshes |
| `digest.yml` | Planned | | daily and weekly digests by email |
| `smoke.yml` | Planned | | one known board per platform, to fail fast when an adapter breaks |
| Weekly commit by a bot (`data/stats/weekly.json`) | Planned | | metrics snapshot; would also keep scheduled workflows from being disabled |

## 2. Free-tier hazards and countermeasures

| Hazard | Countermeasure | Status | How you'd notice |
|---|---|---|---|
| Supabase pauses a project after a week of low activity | daily `keepalive.yml` query; the nightly crawl writes every day as well | Live | Supabase emails a pause warning; keepalive or crawl fails with a connection error. If paused, restore from the dashboard, then run `keepalive.yml` by hand |
| GitHub disables scheduled workflows after 60 days without repo activity | none automatic. Any merge to `main` resets the 60 days, and the repo has had merges every week so far | Planned (weekly bot commit) | GitHub emails the owner before disabling. No crawl run for a day is the sign; check the Actions tab and re-enable there |
| Resend daily cap (100/day) | only sign-in and invite emails are sent today, far below the cap. A budget guard of 70/day comes with the digest job | Planned | Resend dashboard |
| No automatic backups on Supabase Free | weekly `backup.yml`, and a backup before every migration | Live since 2026-12-30 ([§6](#6-backups)) | the issue "Database backup failed" |
| A failed workflow goes unseen | `crawl.yml`, `db-migrate.yml`, `backup.yml` and the weekly `audit.yml` open an issue, or comment on the open one with the same title | Live (first real failure will be the first test) | the issue, and GitHub's own email about the failed run. `keepalive.yml` and `discovery.yml` only send GitHub's email |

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
1. Actions → **Discovery (qualification scan)** → **Run workflow**, or `gh workflow run discovery.yml`. Pushing a `scan/` branch no longer starts a scan. The default mode, `full`, scans every Greenhouse, Lever, Ashby and Workday candidate (about 1,500 boards, roughly 25–45 minutes). Workday boards are searched for "product", and up to 10 PM postings per board with vague locations ("3 Locations") are looked up individually.
2. If the registry changed, the run pushes a `bot/registry-<run id>` branch (see the run summary).
3. Open a PR from that branch to `main` (Claude does this). CI validates the registry; the PR auto-merges when green.

To add employers, append rows to `data/seeds/employers.csv` (name and website are enough), merge, then run the workflow with mode `seeds` (`gh workflow run discovery.yml -f mode=seeds`). To retry boards that were throttled, run it with mode `pending`. `platforms`, `offset` and `limit` can be set as well; an empty `platforms` means every platform for `full` and Workday only for the other two.

The scan job has a read-only token and no database key. A second, short job pushes the branch. The run log has one `resolved` line per employer (which board was found and how, or which unsupported job system it uses) and one `seed board` line per board scanned.

### Nightly crawl
- `crawl.yml` runs daily at 06:23 UTC. By hand: Actions → **Nightly crawl** → **Run workflow**, or `gh workflow run crawl.yml`. Pushing a `crawl/` branch no longer starts a run.
- It stops after 90 minutes; a normal night takes about 23.
- When it fails, a second job opens the issue "Nightly crawl failed" (label `crawl-health`, created if missing), or comments on it if it is already open. The comment has the link to the run and the counts the crawler reported, nothing else.
- The run summary shows boards read and failed per platform, and roles opened, updated and closed. The job fails when under 80% of boards could be read or a database write failed; roles are safe either way (ADR-0006).

### Database migrations
- New files in `supabase/migrations/` apply to production automatically when merged to `main` (`db-migrate.yml`, `supabase db push`). Re-run from Actions → **Apply database migrations** → **Run workflow**.
- The run first lists what is pending (`supabase db push --dry-run`, which changes nothing and stops the run if the database can't be reached), then takes an encrypted backup ([§6](#6-backups)), then applies. A backup that fails stops the run before anything is applied. (If the `BACKUP_PASSPHRASE` secret were ever removed, the backup would be skipped with a warning and the migrations would still apply.)
- Needs the secret `SUPABASE_DB_URL`: Supabase dashboard → **Connect** → **Session pooler** connection string, with the database password filled in.
- Migrations are forward-only. To undo one, merge a new migration that reverses it.
- **Order of going live.** The site deploys from Cloudflare and the migration applies from GitHub on the same merge. Nothing orders the two, and either can fail alone. So a migration must work with the site that is already live, and site code that needs a new database function ships in a later PR than the migration. The full rule is in [CONTRIBUTING](../../CONTRIBUTING.md#database-migrations). CI prints a warning on a PR that changes both `supabase/migrations/` and `apps/`.
- A PR with a migration doesn't get auto-merge. The owner says OK first.

### Make someone admin
In the Supabase SQL editor, with the ID shown under Authentication → Users: `update members set role = 'admin' where user_id = '<id>';`

### Disable a company or board
Set `enabled: false` (board) or `status: paused` (company) in `data/companies.yaml` and merge. Takes effect on the next crawl.

### Handle a takedown or "please stop" request
1. Set the company to `status: excluded` with a reason.
2. Merge within 7 days.
3. Reply to the requester.

### Re-run a failed crawl
Actions → **Nightly crawl** → **Run workflow**. It reads every board again; the run is idempotent. Inputs to re-run one platform or board are Planned.

### Rotate secrets
- Supabase service key: regenerate in the dashboard → update the GitHub secret in the `production` environment ([§7](#7-production-secrets)) → run **Nightly crawl** by hand to check.
- Database password: reset in the dashboard → update `SUPABASE_DB_URL` → run **Keepalive** by hand.
- Resend key: same pattern. No workflow uses it yet; Supabase Auth holds its own copy for sending email.
- `BACKUP_PASSPHRASE`: older backups stay readable only with the old passphrase, so keep it until they have expired (90 days).

## 4. Monitoring

- **Failure issues** (Live): "Nightly crawl failed" (label `crawl-health`), "Database migration failed", "Database backup failed", "Dependency audit failed". One open issue per title; later failures are added as comments. Close it when fixed. Written by `scripts/report-failure.sh`.
- **Crawl health issue with the finer checks** (Planned): success rate under 97%, active roles down by more than 20%, one platform under 80%, a board failing five nights in a row ([CRAWLER §9](CRAWLER.md#9-health-checks-finalizer)). Today the job fails only when under 80% of boards could be read or a database write failed.
- **Admin status page** (Live; `/admin`, linked from an admin's account page): last run, board success by platform, roles opened/closed, failing boards, last 14 nights.
- **Weekly metrics snapshot** (Planned): `data/stats/weekly.json` (counts only) would feed the PRD success metrics.

## 5. Incident checklist

1. Is the database reachable (not paused)? Restore it from the Supabase dashboard if paused.
2. Did the scheduled workflow run? Check the Actions tab. Re-enable workflows if GitHub disabled them.
3. Is one platform failing? Look at board success by platform on the admin status page, or in the run summary. Then set `enabled: false` on the affected boards, or fix the adapter.
4. Is there a data-integrity problem (mass closures)? Lifecycle closure requires `success_complete`, so mass closure means a bug. There is no script that reopens the roles of one run yet (`scripts/reopen-run.ts` is Planned). Stop the nightly crawl first (Actions → **Nightly crawl** → **Disable workflow**), then either fix the rows with SQL or restore the affected tables from the newest backup ([§6](#6-backups)).
5. Did a migration go wrong? The backup taken just before it is an artifact of that **Apply database migrations** run ([§6](#6-backups)).
6. Write a short note in the failure issue: cause, fix, follow-up.

## 6. Backups

Supabase Free keeps no backups. Ours are the only copy outside the project.

**What is saved.** `scripts/backup-db.sh` makes one encrypted file holding:
- `public.dump`: schema and data of `public`, plus the list of applied migrations (`supabase_migrations`).
- `auth.dump`: the data of every table in `auth`. Members' sign-ins are in `auth.users` and `auth.identities`; the rest is sessions and connected AI apps.
- `role-settings.txt`: settings stored on database roles. A schema dump doesn't carry them, and the limit on AI apps is one (`pgrst.db_pre_request` on `authenticator`).
- `triggers-outside-public.sql`: our triggers on tables of other schemas. Today that is the one on `auth.users` that makes a member's row. A dump of `public` leaves it out.
- `SHA256SUMS`: checksums of the four.

Not saved, because it isn't in the database: Supabase dashboard settings (Auth providers, URLs, SMTP, OAuth server), the project's API keys, GitHub secrets and Cloudflare build variables. [§3](#3-common-procedures) says how to set them again.

**When.** Every Sunday (`backup.yml`), by hand (Actions → **Backup (database)** → **Run workflow**), and before every migration (`db-migrate.yml`). Each is an artifact of its run, kept 90 days: `database-backup-<run id>` or `pre-migration-backup-<run id>`.

**Why it is encrypted.** The repo is public, and anyone signed in to GitHub can download its artifacts. The file contains members' email addresses. It is encrypted with AES-256 before upload, with a key derived from `BACKUP_PASSPHRASE`, and its safety is exactly the strength of that passphrase. `backup.yml` refuses to run without it. The logs show sizes and numbers of tables only.

### Set up backups (owner, once)
1. Make a long random passphrase on your own computer: `openssl rand -base64 32`.
2. Save it in your password manager. Without it no backup can be read, and GitHub never shows a secret again.
3. GitHub → repo **Settings** → **Environments** → `production` → **Add environment secret**: name `BACKUP_PASSPHRASE`, value the passphrase. (Done on 2026-12-30; repeat only to change it.)
4. Actions → **Backup (database)** → **Run workflow**. Check that it is green and that the run has an artifact.
5. Do the restore rehearsal below once, into a throwaway project.

### Restore from a backup

> **Not yet rehearsed on a hosted project.** On 2026-12-30 these steps were run once on a throwaway local Supabase (Postgres 17) with made-up rows: dump, encrypt, decrypt with macOS's own `openssl`, restore into an empty stack, and both "same project" ways. The counts of rows, policies, functions and grants matched, and a new sign-up got its member row. Not tried: a hosted Supabase project (its pooler connection and its permissions may differ), real data volumes, and the workflows themselves. Rehearse once into a throwaway hosted project before you need it, and correct these steps where they are wrong.

You need: the passphrase, `openssl` (already on macOS), and `pg_restore` and `psql` version 17 or newer (`brew install libpq`).

1. **Download.** Actions → the run → **Artifacts**, or `gh run download <run id> -D backup`. Unzip if the browser didn't.
2. **Decrypt and check.** `openssl` asks for the passphrase.
   ```sh
   openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -in backup-<time>.tar.enc -out backup.tar
   tar -xf backup.tar
   shasum -a 256 -c SHA256SUMS
   ```
   Keep these files off shared disks and out of the repo, and delete them when done: they hold members' email addresses.

**Into a new Supabase project** (the project is lost, or you want a copy to look at):

3. Create the project with the same Postgres version (17). Take its **Session pooler** connection string as `NEW_DB_URL`. Don't run the migrations on it: the backup brings the schema.
4. Restore the sign-ins first. Triggers are switched off for the session so that nothing reacts to the inserted rows.
   ```sh
   { echo "set session_replication_role = replica;"
     pg_restore --data-only --schema=auth --table=users --table=identities -f - auth.dump
   } | psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 --single-transaction
   ```
   Sessions and connected AI apps are left out on purpose: members sign in again and reconnect their apps. `pg_restore --list auth.dump` shows what else is there.
5. Restore our own schema and data. Expect four harmless errors: "schema public already exists", and three times "permission denied to change default privileges". Any other error is a real one.
   ```sh
   pg_restore --no-owner --dbname="$NEW_DB_URL" public.dump
   ```
6. Put back what lives outside `public`: the trigger on `auth.users`, then the role settings that are ours. Today that is one line of `role-settings.txt`, the one with `pgrst.db_pre_request`; the others are Supabase's own.
   ```sh
   psql "$NEW_DB_URL" -v ON_ERROR_STOP=1 -f triggers-outside-public.sql
   psql "$NEW_DB_URL" -c "alter role authenticator set pgrst.db_pre_request = 'public.check_api_request'" -c "notify pgrst, 'reload config'"
   ```
7. Check: `supabase db push --db-url "$NEW_DB_URL" --include-all --dry-run` should list nothing to push, and `select count(*) from roles; select count(*) from members;` should give the numbers you expect.
8. If this project replaces production: set up sign-in and AI apps again ([§3](#3-common-procedures)), then change `SUPABASE_DB_URL`, `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in GitHub and `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in Cloudflare, and run the latest Cloudflare build again.

**Into the same project** (a migration or a bug damaged data, the project itself is fine):

3. Disable the nightly crawl (Actions → **Nightly crawl** → **Disable workflow**) so it doesn't write while you work.
4. For one table, empty it and load its rows back. `cascade` also empties every table that refers to it, and `truncate` names them ("truncate cascades to table ..."). Add a `--table=` for each of those, or their rows are gone:
   ```sh
   psql "$SUPABASE_DB_URL" -c "truncate public.<table> cascade"
   { echo "set session_replication_role = replica;"
     pg_restore --data-only --schema=public --table=<table> --table=<each table truncate named> -f - public.dump
   } | psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 --single-transaction
   ```
5. For the whole of `public`, drop and re-create everything in it from the backup:
   ```sh
   pg_restore --clean --if-exists --no-owner --dbname="$SUPABASE_DB_URL" public.dump
   ```
   Expect seven harmless errors: the four above, and three about `handle_new_user`, which can't be dropped while the trigger on `auth.users` uses it and so stays as it is now. Then:
   - Migrations merged after the backup are undone. Run **Apply database migrations** by hand to apply them again.
   - Members invited after the backup still have their sign-in but no row in `members`. Delete and invite them again.
6. Enable the nightly crawl again and run it by hand.

## 7. Production secrets

**Where things stand (done on 2026-12-30).** The database keys and the backup passphrase are secrets of the `production` environment, which only runs of `main` can use. The repository-level copies are deleted, so a workflow added or edited on a pushed branch can't read them. Only `CRAWLER_CONTACT_URL`, an address and not a key, is still a repository secret. `RESEND_API_KEY` is no longer stored on GitHub at all: no workflow uses it, and Supabase keeps its own copy for sign-in email. The database password and service key that branches could read before that day should still be rotated ("Rotate secrets" in [§3](#3-common-procedures)) if that hasn't been done.

The steps below are kept for setting this up again, for example in a new repository.

Jobs that name the environment: `crawl.yml` (crawl), `db-migrate.yml` (migrate), `keepalive.yml` (ping-db), `backup.yml` (backup). `discovery.yml` doesn't: it only uses `CRAWLER_CONTACT_URL`, which is an address, not a key.

### Move the secrets into the `production` environment (owner, once)
1. GitHub → repo **Settings** → **Environments**. Open `production` (GitHub creates it by itself, without rules, the first time one of the jobs above runs), or **New environment** with exactly that name.
2. **Deployment branches and tags** → **Selected branches and tags** → **Add deployment branch or tag rule** → `main`. Now only runs of `main` can use the environment. Leave **Required reviewers** and **Wait timer** off: with them the nightly crawl would wait for a click every night.
3. In the same screen, **Environment secrets** → add, with the same names: `SUPABASE_DB_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_URL`, `BACKUP_PASSPHRASE`. GitHub can't show the old values, so take them from the Supabase and Resend dashboards and your password manager. This is a good moment to make a new service key and database password ("Rotate secrets" in [§3](#3-common-procedures)), because the old ones were readable from branches.
4. Run **Keepalive (database)**, **Backup (database)** and **Nightly crawl** by hand from `main`. All three should be green. An environment secret wins over a repository secret with the same name, so these runs already use the new values.
5. **Settings** → **Secrets and variables** → **Actions** → **Repository secrets**: delete the copies of those four, and `RESEND_API_KEY` if it is there. Keep `CRAWLER_CONTACT_URL` here; `discovery.yml` reads it without the environment.
6. Run **Keepalive (database)** once more. Green means it reads the environment's secret.

What this doesn't stop: someone with admin rights on the repo can change the environment's rules. Agents work with the owner's account today, so the last step is the next section.

Naming an environment also makes GitHub list each of these runs as a "deployment" on the repo's front page. That is only a label.

## 8. Make owner review binding

**Where things stand.** `main` needs a PR, three green checks ("Lint, typecheck, test, build", "Database migrations and RLS tests", "Browser and accessibility tests") and an up-to-date branch. No approval is needed, and PRs merge themselves when the checks pass. `.github/CODEOWNERS` names the owner for workflows, migrations, `wrangler.jsonc`, `scripts/` and `data/companies.yaml`, but GitHub only asks for that review; it doesn't wait for it. Agents open PRs as the owner, and nobody can approve their own PR, so turning the rule on today would block every such PR for good.

Until the steps below are done, the working rule is: no auto-merge on PRs that change `supabase/migrations/`; the owner says OK first ([CONTRIBUTING](../../CONTRIBUTING.md#database-migrations)).

### Steps (owner)
1. Give agents their own GitHub identity: a second user account added to the repo as a collaborator, or a GitHub App installed on the repo. On a personal repo a collaborator can push branches and open PRs but can't change settings, secrets or branch rules. For an App or a fine-grained token, grant Contents, Pull requests, Issues and Actions (read and write) and **not** Administration.
2. Have agents use that identity's token for `git` and `gh`, and stop using the owner's.
3. **Settings** → **Branches** → the rule for `main` → **Require a pull request before merging** → turn on **Require review from Code Owners**. On this screen the option sits under **Require approvals**, which makes every PR wait for one approval. If only the paths in CODEOWNERS should wait, use a ruleset instead (**Settings** → **Rules** → **Rulesets**), which allows 0 required approvals together with code owner review. Check which you got with a test PR that touches only a doc: it should still merge by itself.
4. Check the other way: a test PR from the agent identity that changes a file under `.github/` must wait for the owner's approval.
5. Then update the threat model ([SECURITY_PRIVACY §5](SECURITY_PRIVACY.md#5-threat-model-short)), this section and `CONTRIBUTING.md` to say the review is enforced.
