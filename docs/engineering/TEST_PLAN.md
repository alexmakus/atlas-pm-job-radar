# Test plan and quality strategy

## 1. Test pyramid

| Layer | Tooling | Scope | Runs |
|---|---|---|---|
| Unit | Vitest | classifier, level mapper, location parser, pay parser, lifecycle rules, digest selection | every PR |
| Adapter contract | Vitest + recorded HTTP fixtures (`fixtures/<platform>/*.json|html`) | each ATS adapter: normal, empty, truncated, 404, 429, malformed | every PR |
| Database | Supabase CLI local + plain SQL tests (`supabase/sql-tests`, run by `scripts/db-test.sh`) | migrations apply cleanly; RLS policies; `search_roles` filters and pagination | every PR touching `supabase/` |
| End-to-end | Playwright in Chrome against a local Supabase with made-up data (`apps/web/e2e`) | invite, sign-in by email, sign-out, removed member, search, filters, role. Saved searches when they ship | every PR (`ci.yml`, required to merge) |
| MCP server | Vitest + the MCP SDK's client (`apps/mcp`), and Playwright with the built Worker in Cloudflare's runtime (`apps/web/e2e/mcp.e2e.ts`) | finding the sign-in, registering, approving, refusing, every tool, full postings from a stand-in job site and its failures, bad input, paging, ended and foreign tokens, rate limit, disconnecting; the app's token used directly on the database | every PR |
| Live smoke | scheduled workflow | one known board per platform fetched and parsed | nightly, before the crawl |
| Accessibility | axe-core in Playwright, light and dark; no sideways scrolling at 320 px | every screen | every PR, with the end-to-end tests |
| Performance | Lighthouse (mobile, first visit, middle of 5 runs), `EXPLAIN ANALYZE` checks on `search_roles` | list page, search | by hand before a release: scores from shared CI machines vary too much |

## 2. Critical invariants (must have tests)

1. A board fetch that is `failed`, `skipped` or `success_truncated` **never** closes a role.
2. A role closes only after 2 consecutive `success_complete` runs that don't contain it.
3. A member can never read or write another member's `saved_searches` or `digest_*` rows. Anonymous users can read nothing.
4. The MCP server refuses missing, ended and expired tokens and members' own sessions, exposes no write tools, and never logs a token. The database refuses an AI app's token everything but the listed search functions.
5. The digest never includes the same role twice for a member, and never exceeds the daily email budget.
6. `employer_posted_at` is only ever set from a structured ATS field.
7. No CI log line contains an email address (a grep check on the job summary and logs during tests).

## 3. Classifier evaluation

- **Labelled set:** `packages/shared/classify/__fixtures__/titles.csv` holds ≥ 500 real titles, with `in_scope`, `family` and `level` labels. It is stratified across platforms, industries (deliberately including banks, insurers and pharma), and levels.
- **Gate:** CI fails if precision < 95% or recall < 90% on in-scope detection, or if level accuracy < 90%.
- **Production sampling:** weekly, draw 100 random newly classified titles into a review checklist. Errors become new labelled rows. `pnpm crawl --dry-run --review-out data/review/jobs.jsonl` saves what the rules see for every title that mentions product work, in scope or not. Run it on a computer that can reach the job sites. Compare the rules before and after a change on the same file.

## 4. Acceptance testing per milestone

Each milestone's exit criteria ([ROADMAP](../product/ROADMAP.md)) are checked in a demo:
- The PR description links to the PRD story IDs covered.
- Screenshots or recordings for UI.
- The owner signs off by closing the release's gate issue (for 1.0: [#68](https://github.com/alexmakus/atlas-pm-job-radar/issues/68)). Individual PRs auto-merge when CI is green.

## 5. Beta quality bar

- Zero P0 bugs open for 5 days.
- Classifier precision ≥ 95% on a fresh 200-title production sample.
- Crawl success ≥ 97% on 5 consecutive nights.

## 6. Bug triage

| Severity | Definition | Response |
|---|---|---|
| P0 | Data leak, member can't sign in, crawl not running, wrong roles closed | fix same day |
| P1 | Wrong classification pattern, broken filter, digest issue | fix within 3 days |
| P2 | Cosmetic, minor UX | backlog |
