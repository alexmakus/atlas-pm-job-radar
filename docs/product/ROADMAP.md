# Roadmap and milestones

| | |
|---|---|
| Target | Private beta **Mon 2027-01-04**; full invite list after beta exit criteria are met |
| Cadence | Thin vertical slices; one PR per issue; owner reviews each milestone demo |
| Tracking | GitHub Milestones `M0`–`M5`, one issue per deliverable, labels `area:*`, `P0/P1/P2` |
| Last updated | 2026-12-15 |

The plan assumes about 3 weeks including the Dec 24–25 and Jan 1 holidays. P1 items are cut first if a milestone slips. P0 items are never cut, only re-dated.

```mermaid
gantt
    dateFormat  YYYY-MM-DD
    title Atlas PM Job Radar v1
    section Foundations
    M0 Foundations            :m0, 2026-12-15, 3d
    section Data
    M1 Company list v1        :m1, 2026-12-16, 6d
    M2 Crawler v1             :m2, 2026-12-18, 9d
    section App
    M3 Web app v1             :m3, 2026-12-22, 10d
    M4 Alerts + MCP + quality :m4, 2026-12-28, 6d
    section Launch
    M5 Private beta           :m5, 2027-01-04, 7d
```

---

## M0 — Foundations (Dec 15–17)

**Goal:** everything needed to ship code safely exists.

Deliverables
- [ ] Product and engineering docs (this set) reviewed and merged.
- [ ] Monorepo scaffold: `apps/web`, `packages/crawler`, `packages/shared`, `supabase/` (migrations), `data/` (company registry). TypeScript, pnpm workspaces, ESLint and Prettier, Vitest.
- [ ] CI: lint, typecheck and tests on every PR; branch protection on `main`.
- [ ] Accounts created by the owner: Supabase (free project), Cloudflare Pages, Resend (domain or sender verified). Secrets stored as GitHub Actions and Cloudflare encrypted secrets.
- [ ] `CLAUDE.md` agent instructions and PR/issue templates.

Exit criteria: a "hello" web page deploys from `main`; CI green; database migration `0001` applied.

## M1 — Company list v1 (Dec 16–21)

**Goal:** a reviewed registry of qualifying companies with resolved ATS boards ([COMPANY_LIST.md](../engineering/COMPANY_LIST.md)).

Deliverables
- [ ] Candidate pool assembled from the seed sources (ATS ID lists, VC portfolio boards, hand-curated Philly list, public company lists).
- [ ] One-time **qualification scan**: for each candidate board, does it have in-scope PM roles now, or did it within the window where history is available?
- [ ] Enrichment: canonical name, website, HQ, industry, size band, tech/tech-heavy flag.
- [ ] Philly list: all 62 researched employers resolved to a working board or marked "manual".
- [ ] `data/companies.yaml` (or CSV) committed with a schema validator in CI.

Exit criteria: ≥ 1,500 qualifying companies; ≥ 60 Greater Philadelphia employers; every row has a board that returned a successful response in the last 72 h, or a documented exception.

## M2 — Crawler v1 (Dec 18–26)

**Goal:** a nightly crawl fills the database with normalized, de-duplicated, classified roles ([CRAWLER.md](../engineering/CRAWLER.md)).

Deliverables
- [ ] Adapters, P0: Greenhouse, Lever, Ashby, Workday CXS, Oracle Recruiting Cloud, SmartRecruiters, iCIMS (HTML), SuccessFactors RMK (HTML). P1: Eightfold, Phenom, Radancy, BambooHR, Jobvite, Rippling, Amazon, Microsoft.
- [ ] Normalization: title → family and level; location → country, region, county, Canadian hub, workplace type; pay band parsing.
- [ ] Lifecycle: first-seen, last-seen, close after 2 missed successful crawls, repost linking, ghost flag.
- [ ] Sharded nightly GitHub Actions workflow with per-platform pacing; run summary; failure → GitHub issue.
- [ ] Labelled title test set (500) and classifier tests in CI.

Exit criteria: 3 consecutive nightly runs with ≥ 97% board success; classifier meets precision/recall targets; no role closed due to a failed fetch (verified by test).

## M3 — Web app v1 (Dec 22–Jan 1)

**Goal:** members can sign in, search, filter and read role details.

Deliverables
- [ ] Invite-only auth (magic link); self sign-up disabled; Google sign-in (P1).
- [ ] Role list with filters (level, family, country, region/Philly view, workplace type, company, industry, pay floor, posted-within) and keyword search; URL-encoded state.
- [ ] Role detail with quality signals and official apply link.
- [ ] Responsive layout; WCAG 2.2 AA checks on core flows.
- [ ] Admin status page (crawl health).

Exit criteria: all P0 stories in PRD §6.1 and 6.2 pass acceptance tests; Lighthouse performance ≥ 85 on mobile for the list page.

## M4 — Alerts, MCP and quality signals (Dec 28–Jan 3)

**Goal:** saved searches drive email digests; the read-only MCP server is live; quality badges are visible everywhere.

Deliverables
- [ ] Saved searches (≤ 10 per member).
- [ ] Digest job (GitHub Actions, 07:00 ET), daily/weekly preference, one-click unsubscribe, daily email budget guard.
- [ ] Personal API tokens in settings (create, name, revoke; hashed; expiry).
- [ ] MCP server (Supabase Edge Function, streamable HTTP): `search_roles`, `get_role`, `get_company`, `list_saved_searches`, `new_roles_for_saved_search`; token auth; rate limits; contract tests.
- [ ] Repost and ghost badges, "date not published" badge, days-open.
- [ ] Company page with 12-week trend (P1).

Exit criteria: a week of digests delivered to the owner with no duplicates; email budget never exceeded in tests; an MCP client (e.g. Claude Code) can search roles and pull new roles for a saved search with a member token, and a revoked token is refused.

## M5 — Private beta (from Jan 4)

**Goal:** 3–5 invited PMs use it for real; fix what hurts.

Activities
- Invite beta members; short onboarding note; feedback form (or GitHub issue template for the owner).
- Daily triage of crawl errors and misclassifications.
- Measure the PRD §8 metrics weekly.

Beta exit criteria (gate for the full invite list)
- No P0 bugs open for 5 days.
- Classifier precision ≥ 95% on a fresh 200-title sample drawn from production.
- ≥ 3 beta members active in each of 2 consecutive weeks.

---

## After v1 (backlog, not committed)

| Theme | Ideas |
|---|---|
| Coverage | More Phenom/Radancy employers; Canada employers on enterprise ATSes; a per-company "request a company" form. |
| Signals | Pay transparency coverage by state; employer response-time crowdsourcing among members; reposting-pattern scoring per company. |
| Experience | Admin page for invites (if not shipped as P1); OAuth for MCP if not shipped as P1; more MCP tools (company trends, Philly-view summaries). |
| Platform | iOS app sharing the same back end; push notifications. |
| Scale | Paid tiers if membership grows beyond free limits (see ARCHITECTURE §6 upgrade path). |
