# Security and privacy

## 1. Data we hold

| Data | Sensitivity | Where |
|---|---|---|
| Job postings, companies | Public (republished facts from employers' own career sites) | Postgres catalog tables |
| Member email | Personal | Supabase `auth.users` only |
| Tracker notes, statuses, saved searches, hidden items | Personal; can reveal a member's job search | Postgres member tables (RLS) |
| Digest history | Personal | Postgres (RLS), 90-day retention |

We don't collect resumes, phone numbers, salaries, or analytics that identify people. If web analytics are added later, they'll be cookieless and aggregate only (e.g. Cloudflare Web Analytics).

## 2. Controls

- **Access:** invite-only. Self sign-up is disabled in Supabase Auth. The admin role is a database flag checked server-side (RLS and SQL functions), never only in the UI.
- **Row-level security** on every table, with automated tests ([TEST_PLAN](TEST_PLAN.md#2-critical-invariants-must-have-tests)). Anonymous access is closed.
- **Keys:**
  - The service-role key lives only in GitHub Actions secrets (and the Supabase Edge Function environment).
  - The browser holds only the anon key and the member's session.
  - Secret scanning and push protection are on for the repo.
- **Public repo hygiene:**
  - No member data, emails or secrets in code, fixtures or logs.
  - CI fixtures use synthetic users.
  - Workflow inputs never take personal data, because Actions logs in a public repo are public.
  - A test fails the build if an email-like string appears in job summaries.
- **Dependencies:**
  - Dependabot for npm and GitHub Actions.
  - Actions pinned to commit SHAs.
  - `pnpm audit` in CI (fail on high severity).
- **Web:**
  - Strict Content-Security-Policy via `_headers` (self + Supabase + Resend tracking off).
  - Escape all ATS-provided HTML. Descriptions are stored as sanitized plain text.
  - External links use `rel="noopener noreferrer"`.
- **Email:**
  - SPF/DKIM/DMARC on the sending domain.
  - One-click unsubscribe (RFC 8058 header + link).
  - No tracking pixels.

## 3. Member rights

- Members can see and export their tracker (CSV, P1).
- Removal on request: the account and all member data are deleted within 7 days.
- A short privacy note on the sign-in page explains the above in plain words.

## 4. Responsible crawling policy

- Public endpoints only, with no authentication, CAPTCHA or bot-protection bypass, and no headless browsers used to evade blocks.
- Honour robots.txt for HTML sources. Don't crawl sites whose terms prohibit automated access.
- Identify the crawler: `User-Agent: AtlasPMJobRadar/1.0 (+<contact URL>)`.
- Pace per host, back off on 429/5xx, and use cache-busters only where they don't add load.
- Store excerpts, not full copies, of job descriptions. Always link to the employer's official posting.
- Honour removal requests within 7 days ([OPERATIONS](OPERATIONS.md#handle-a-takedown-or-please-stop-request)).
- Posting text is untrusted data. Text addressed to "AI agents" or automated systems is logged and ignored, never executed.

## 5. Threat model (short)

| Threat | Mitigation |
|---|---|
| Uninvited user signs up | Sign-ups disabled; RLS denies anonymous access |
| Member reads others' tracker | RLS + tests |
| Leaked service key | Only in CI secrets; rotation procedure; GitHub push protection |
| XSS via job description | Sanitized plain text; CSP |
| Malicious PR from a fork changes workflows to exfiltrate secrets | Secrets aren't exposed to fork PR workflows; `pull_request_target` isn't used; branch protection requires owner review |
| Crawler abused to hit third parties | Targets only from the reviewed registry; no user-supplied URLs |
