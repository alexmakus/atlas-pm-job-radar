# Local setup

For working on the portal from your own computer. The commands assume macOS on Apple silicon. Last followed on a new Mac on 2026-12-28.

## 1. Tools
If `brew --version` fails, install [Homebrew](https://brew.sh) first. Its installer asks for your Mac password. Then:
```sh
echo 'eval "$(/opt/homebrew/bin/brew shellenv zsh)"' >> ~/.zprofile && source ~/.zprofile
brew install node@22 libpq gh homebrew/core/supabase
echo 'export PATH="$(brew --prefix node@22)/bin:$(brew --prefix libpq)/bin:$PATH"' >> ~/.zprofile && source ~/.zprofile
corepack enable
gh auth login
```
- `libpq` provides `psql`, which the database tests use.
- Use `homebrew/core/supabase`, not `supabase/tap/supabase`. The tap refuses to install when Apple's Command Line Tools are missing or out of date.

For the database and sign-in you also need a running container engine. Colima is free and has no app to set up:
```sh
brew install colima docker
colima start --cpu 4 --memory 8
```
Run `colima start` again after a restart. Docker Desktop or OrbStack should work too.

## 2. Code
```sh
gh repo clone alexmakus/atlas-pm-job-radar
cd atlas-pm-job-radar
pnpm install
pnpm lint && pnpm format:check && pnpm typecheck && pnpm test && pnpm build
```
If that last line passes, the setup works.

## 3. Web app
```sh
pnpm --filter @radar/web dev
```
Open the address it prints. Without the settings in section 4 it says that sign-in isn't available yet.

## 4. Database and sign-in
Use a local Supabase, so nothing touches production:
```sh
# database, sign-in and a test mailbox; prints their addresses. -x leaves out services we don't use
supabase start -x realtime,storage-api,imgproxy,edge-runtime,logflare,vector,supavisor
pnpm db:test postgresql://postgres:postgres@127.0.0.1:54322/postgres
```
The database tests expect an empty database. Once you have test members in it, run `supabase db reset` first, which deletes them.

The web app reads its settings from `apps/web/.env.local` (ignored by git). Use the local URL and the `ANON_KEY` from `supabase status -o json`:
```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<local anon key>
```
Start the app with `pnpm --filter @radar/web dev --host 127.0.0.1` and open `http://127.0.0.1:5173`, the address local invites return to.

Sign-up is off locally too, so invite a test member first:
1. In the local Studio (`http://127.0.0.1:54323`), go to Authentication → Users and invite `member@example.com`.
2. Open the test mailbox (`http://127.0.0.1:54324`) and follow the invite link. Until a member has done this once, asking for a sign-in link sends nothing (the page says the same as when it does).
3. After that, ask for sign-in links in the app. They land in the same mailbox.

`supabase stop` keeps the test members but empties the mailbox. After changing `supabase/config.toml`, stop and start again.

## 5. Browser tests
With the local Supabase running, nothing on ports 5173 and 8787, and Google Chrome installed:
```sh
pnpm --filter @radar/web e2e
pnpm --filter @radar/web lighthouse
```
The first signs in, searches, filters and opens roles, and checks every screen's accessibility. The second measures the list page on a slow phone; close other heavy programs first. Both add made-up companies, roles and members, and delete them at the end. They refuse to run if the local database already holds roles or crawl runs. If you run them many times within 5 minutes, sign-in starts to be refused; wait a little.

## 6. Reading job boards
```sh
CRAWLER_CONTACT_URL=https://github.com/alexmakus/atlas-pm-job-radar pnpm crawl --dry-run --limit 5
```
This needs no database and changes nothing. The crawling policy applies here too.

## What not to keep on your computer
Production keys (`SUPABASE_DB_URL`, the service key, the Resend key) live only in GitHub and the service dashboards. Nothing here needs them.
