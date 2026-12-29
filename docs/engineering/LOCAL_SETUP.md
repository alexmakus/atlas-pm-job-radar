# Local setup

For working on the portal from your own computer. The commands assume macOS with [Homebrew](https://brew.sh).

## 1. Tools
```sh
brew install node@22 gh supabase/tap/supabase
echo 'export PATH="$(brew --prefix node@22)/bin:$PATH"' >> ~/.zshrc && source ~/.zshrc
corepack enable
gh auth login
```
For the database and sign-in you also need a running container engine, such as Docker Desktop or OrbStack.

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
Open the address it prints. No settings are needed until sign-in exists.

## 4. Database and sign-in
Use a local Supabase, so nothing touches production:
```sh
supabase start      # database, sign-in and a test mailbox; prints their addresses
pnpm db:test postgresql://postgres:postgres@127.0.0.1:54322/postgres
```
The web app reads its settings from `apps/web/.env.local` (ignored by git). Use the local URL and anon key that `supabase start` prints:
```
VITE_SUPABASE_URL=http://127.0.0.1:54321
VITE_SUPABASE_ANON_KEY=<local anon key>
```
Sign-in emails land in the test mailbox, not in a real inbox. Open the app at `http://127.0.0.1:5173` (start it with `pnpm --filter @radar/web dev --host 127.0.0.1`), because that is the address local sign-in links return to. Sign-up is off locally too, so create a test user in the local Studio first.

## 5. Reading job boards
```sh
CRAWLER_CONTACT_URL=https://github.com/alexmakus/atlas-pm-job-radar pnpm crawl --dry-run --limit 5
```
This needs no database and changes nothing. The crawling policy applies here too.

## What not to keep on your computer
Production keys (`SUPABASE_DB_URL`, the service key, the Resend key) live only in GitHub and the service dashboards. Nothing here needs them.
