# Security and privacy

## 1. Data we hold

| Data | Sensitivity | Where |
|---|---|---|
| Job postings, companies | Public (republished facts from employers' own career sites) | Postgres catalog tables |
| Member email | Personal | Supabase `auth.users` only |
| Saved searches | Personal; can hint at a member's job search | Postgres member tables (RLS) |
| API tokens | Secret | Postgres, SHA-256 hash only; plaintext shown once |
| Digest history | Personal | Postgres (RLS), 90-day retention |

The time of a member's last visit and the roles they've opened are kept in their own browser. We don't store either. The time is sent only as a filter when they ask for new roles ([ADR-0008](../adr/0008-viewing-history-in-browser.md)). The colour scheme they chose (Colour or Mono) is kept in their browser too, and never sent.

We don't collect resumes, applications, application statuses or notes, phone numbers, salaries, or analytics that identify people. The portal is search only ([ADR-0007](../adr/0007-search-only-scope-and-mcp.md)). If web analytics are added later, they'll be cookieless and aggregate only (e.g. Cloudflare Web Analytics).

## 2. Controls

- **Access:** invite-only. Self sign-up is disabled in Supabase Auth. The admin role is a database flag checked server-side (RLS and SQL functions), never only in the UI.
- **Row-level security** on every table, with automated tests ([TEST_PLAN](TEST_PLAN.md#2-critical-invariants-must-have-tests)). Anonymous access is closed.
- **Keys:**
  - The service-role key lives only in GitHub Actions secrets (and the Supabase Edge Function environment).
  - The browser holds only the publishable key (Supabase's replacement for the anon key) and the member's session.
  - The MCP Edge Function uses the service key server-side only, and only through the `mcp_*` RPCs scoped to the verified token owner.
  - Member API tokens: high-entropy, prefixed (`apr_`) so secret scanners can spot leaks, hashed at rest, expiring, revocable, rate-limited, read-only. Never logged.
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

- Members can see and revoke their API tokens at any time.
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
| Member reads others' saved searches | RLS + tests; MCP RPCs check ownership |
| Leaked member API token | Read-only access to the catalog and that member's saved searches; revocable; expires; rate-limited; prefix detectable by secret scanning |
| Prompt injection via posting text reaching an MCP client | Excerpts returned in a clearly marked employer-text field; crawler logs agent-addressed text; no write tools exist to abuse |
| Leaked service key | Only in CI secrets; rotation procedure; GitHub push protection |
| XSS via job description | Sanitized plain text; CSP |
| Malicious PR from a fork changes workflows to exfiltrate secrets | Secrets aren't exposed to fork PR workflows; `pull_request_target` isn't used; branch protection requires owner review |
| Crawler abused to hit third parties | Targets only from the reviewed registry; no user-supplied URLs |
