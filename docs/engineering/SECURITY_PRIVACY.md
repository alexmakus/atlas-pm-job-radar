# Security and privacy

## 1. Data we hold

| Data | Sensitivity | Where |
|---|---|---|
| Job postings, companies | Public (republished facts from employers' own career sites) | Postgres catalog tables |
| Member email | Personal | Supabase `auth.users` only |
| Saved searches | Personal; can hint at a member's job search | Postgres member tables (RLS) |
| Connected AI apps (name, date, tokens) | Secret | Supabase `auth` tables, managed by Supabase Auth |
| Digest history | Personal | Postgres (RLS), 90-day retention |

The time of a member's last visit and the roles they've opened are kept in their own browser. We don't store either. The time is sent only as a filter when they ask for new roles ([ADR-0008](../adr/0008-viewing-history-in-browser.md)). The colour scheme they chose (Colour or Mono) is kept in their browser too, and never sent.

We don't collect resumes, applications, application statuses or notes, phone numbers, salaries, or analytics that identify people. The portal is search only ([ADR-0007](../adr/0007-search-only-scope-and-mcp.md)). If web analytics are added later, they'll be cookieless and aggregate only (e.g. Cloudflare Web Analytics).

## 2. Controls

- **Access:** invite-only. Self sign-up is disabled in Supabase Auth. The admin role is a database flag checked server-side (RLS and SQL functions), never only in the UI. The sign-in page gives the same answer for a member, an invited address and an address without an invite, so it doesn't show who is a member.
- **Row-level security** on every table, with automated tests ([TEST_PLAN](TEST_PLAN.md#2-critical-invariants-must-have-tests)). Anonymous access is closed.
  - The catalog is for members: the policies and the search functions ask for a row in `members`, so a valid token alone, such as a removed member's until it expires, reads nothing.
  - Roles of a disabled board, or of a paused or excluded company, can't be read from the tables either, from the next crawl on.
  - New tables and functions start closed to signed-out visitors, and a test that reads the database catalog fails if one is left open or a table has no row-level security ([DATA_MODEL §3](DATA_MODEL.md#3-row-level-security)).
- **Keys:**
  - The service-role key lives only in GitHub Actions secrets (and the Supabase Edge Function environment).
  - The browser holds only the publishable key (Supabase's replacement for the anon key) and the member's session.
  - The MCP server holds no secret key. It asks the database with the member's own token ([ADR-0009](../adr/0009-mcp-oauth-on-cloudflare.md)).
  - A connected AI app's token lasts an hour and is renewed until the member disconnects the app. `check_api_request()` in the database limits it to searching; Supabase Auth refuses to let it change the account. The MCP server checks it with Supabase on each request, allows 60 a minute per member, and never logs it or what was searched. Before a token is checked at all, requests are counted by the caller's address: 120 a minute, so that sending made-up tokens can't make us ask Supabase without end.
  - Secret scanning and push protection are on for the repo.
- **Public repo hygiene:**
  - No member data, emails or secrets in code, fixtures or logs.
  - CI fixtures use synthetic users.
  - Workflow inputs never take personal data, because Actions logs in a public repo are public.
  - A test fails the build if an email-like string appears in job summaries.
- **Dependencies:**
  - Dependabot for npm and GitHub Actions.
  - Actions pinned to commit SHAs.
  - `pnpm audit` once a week and on PRs that change dependencies (`audit.yml`, high severity; not a required check, so a new advisory can't block an urgent fix).
- **Web:**
  - Strict Content-Security-Policy via `_headers`, which the build writes (`apps/web/build/headers.ts`): the site itself and our own Supabase project, no other. `Strict-Transport-Security` for a year. The browser tests run under the same headers, and one fails if the policy stops anything the site needs.
  - The MCP server's answers carry `X-Content-Type-Options: nosniff`.
  - Escape all ATS-provided HTML. Descriptions are stored as sanitized plain text.
  - External links use `rel="noopener noreferrer"`.
- **Email:**
  - SPF/DKIM/DMARC on the sending domain.
  - One-click unsubscribe (RFC 8058 header + link).
  - No tracking pixels.

## 3. Member rights

- Members can see and disconnect their AI apps at any time, on the account page.
- Removal on request: the account and all member data are deleted within 7 days.
- A short privacy note on the sign-in page explains the above in plain words.

## 4. Responsible crawling policy

- Public endpoints only, with no authentication, CAPTCHA or bot-protection bypass, and no headless browsers used to evade blocks.
- Honour robots.txt for HTML sources. Don't crawl sites whose terms prohibit automated access.
- Identify the crawler: `User-Agent: AtlasPMJobRadar/1.0 (+<contact URL>)`.
- Pace per host, back off on 429/5xx, and use cache-busters only where they don't add load.
- Store excerpts, not full copies, of job descriptions. Always link to the employer's official posting.
- When a member's AI app asks for a full posting, read that one from the job site, pass it on and keep nothing: no copy, no cache, no log of which one. The rules above apply to these requests too, with at most 30 a minute per job system for all members together, and 10 a minute per member and job system so that one member's app can't use up the rest. An answer that sends us on to another address isn't followed, and one over 2 MB isn't read. robots.txt is remembered for up to an hour ([ADR-0010](../adr/0010-read-full-postings-on-request.md)).
- Honour removal requests within 7 days ([OPERATIONS](OPERATIONS.md#handle-a-takedown-or-please-stop-request)).
- Posting text is untrusted data. Text addressed to "AI agents" or automated systems is logged and ignored, never executed.

## 5. Threat model (short)

| Threat | Mitigation |
|---|---|
| Uninvited user signs up | Sign-ups disabled; RLS denies anonymous access |
| Someone tries addresses on the sign-in page to learn who is a member | The page answers the same either way. Supabase Auth's own answer to a direct request still differs; its limit on sign-in emails slows this down |
| Member reads others' saved searches | RLS + tests; AI apps can't reach the table at all |
| Leaked token of an AI app | Can only search the catalog, plus read the member's email address; ends within an hour, or on the MCP server as soon as the member disconnects the app |
| Someone registers an app under a trusted name and asks a member to approve it | The approval page shows where the answer goes and says that a name proves nothing; an approved app can still only search |
| Prompt injection via posting text reaching an AI app | The server's instructions call employers' text information, not instructions; the text is in a field named `employer_text`; crawler logs agent-addressed text; no write tools exist to abuse |
| Leaked service key | Only in CI secrets; rotation procedure; GitHub push protection |
| Unmerged code on a pushed branch runs with the production keys | The keys are secrets of the `production` environment, which only runs of `main` can use; the repository-level copies were deleted on 2026-12-30. No workflow starts on a branch push. Still open: an account with admin rights can change the environment's rules, and agents use the owner's account ([OPERATIONS §7 and §8](OPERATIONS.md#7-production-secrets)) |
| A stranger downloads a database backup (artifacts of a public repo are downloadable) | Encrypted with AES-256 before upload; the job refuses to run without `BACKUP_PASSPHRASE`; logs show sizes and counts only; 90-day retention. As strong as the passphrase ([OPERATIONS §6](OPERATIONS.md#6-backups)) |
| XSS via job description | Sanitized plain text; CSP |
| Malicious PR from a fork changes workflows to exfiltrate secrets | Secrets aren't exposed to fork PR workflows; `pull_request_target` isn't used; a fork PR can't merge itself (only people with write access can merge or turn on auto-merge) |
| A harmful change to workflows, migrations or deploy config merges without the owner seeing it | **Partly open.** `main` needs a PR, three passing checks (lint/test/build, database tests, browser tests) and an up-to-date branch. No approval is required and PRs auto-merge. `.github/CODEOWNERS` names the owner for these paths but isn't enforced, because agents open PRs with the owner's account. Until agents have their own identity ([OPERATIONS §8](OPERATIONS.md#8-make-owner-review-binding)): migration PRs wait for the owner's OK by rule, titles carry `[migration]` / `[workflow]`, and any merge can be reverted |
| Crawler or `get_posting` abused to hit third parties | Targets only from the reviewed registry; an AI app sends a role's number, never an address; `get_posting` follows no redirects and reads at most 2 MB; rate limits per address, member and job system |

## Reporting a problem
Security problems are reported privately through GitHub's private vulnerability reporting, on since 2026-12-30: [SECURITY.md](../../SECURITY.md).
