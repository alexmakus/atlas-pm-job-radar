# Roadmap and milestones

| | |
|---|---|
| Releases | **Beta (0.9)** Mon 2027-01-04 · **1.0** Mon 2027-01-18 · **1.1** Mon 2027-02-15 · planned: **1.2** Mon 2027-03-15 · **1.3** Mon 2027-04-12 · **1.4** Mon 2027-05-10 |
| Cadence | Thin vertical slices; one PR per issue; owner reviews each release |
| Tracking | [GitHub milestones](https://github.com/alexmakus/atlas-pm-job-radar/milestones) `Beta (0.9)`, `1.0` to `1.4` and `Backlog`; one issue per piece of work; labels `area:*`, `P0`/`P1`/`P2`, `type:*`, `owner` |
| Last updated | 2026-12-31 (the owner reviewed the plan for 1.0 to 1.4) |

P1 items are cut first if a release slips. P0 items are never cut, only re-dated, and the re-dating is written here.

## Releases

Beta, 1.0 and 1.1 were defined by the owner on 2026-12-30. On 2026-12-31 the owner took the employer counts and the active-member count out of the 1.0 conditions, split the invitations over 1.0 and 1.1, and put more employers (1.2) before location filters (1.3). The build milestones M0 to M5 further down are the original plan, kept as the record of what was built and what wasn't.

```mermaid
gantt
    dateFormat  YYYY-MM-DD
    title Atlas PM Job Radar releases
    Beta (0.9), search only      :b, 2027-01-04, 14d
    1.0, up to 10 members        :milestone, 2027-01-18, 0d
    1.1, saved searches, digests :v11, 2027-01-18, 28d
    1.2, more large employers    :v12, 2027-02-15, 28d
    1.3, location and workplace  :v13, 2027-03-15, 28d
    1.4, company pages, AI apps  :v14, 2027-04-12, 28d
```

### Beta (0.9): Mon 2027-01-04

**What it is:** 3 to 5 invited PMs use search, filters, the Philadelphia view, role details with quality signals, "New since your last visit" and AI-app access. No saved searches, no email digests.

Exit criteria (the beta opens when these hold)
- The live-site checks are done ([#60](https://github.com/alexmakus/atlas-pm-job-radar/issues/60)).
- Agents work under their own GitHub identity and Code Owner review is enforced ([#61](https://github.com/alexmakus/atlas-pm-job-radar/issues/61); the owner starts this on 2026-12-31).
- The service key and database password are rotated ([#62](https://github.com/alexmakus/atlas-pm-job-radar/issues/62)).
- Members have the [beta guide](../BETA.md) and a way to send feedback and report security problems ([SECURITY.md](../../SECURITY.md)).
- 3 to 5 members are invited ([#63](https://github.com/alexmakus/atlas-pm-job-radar/issues/63)).

### 1.0: Mon 2027-01-18

**What it is:** accurate listings, and the first wave of invitations: up to 10 members. The rest of the invite list (under 25 people) joins at 1.1, when email gives them a reason to come back. 1.0 is every P0 story of the PRD **except ALRT-1 to ALRT-4**: AUTH-1, AUTH-2, AUTH-4, SRCH-1 to SRCH-4, SRCH-8, QUAL-1 to QUAL-5, ADM-1 and ADM-3, plus the AI-app access that is already live (MCP-2, 3, 5, 6, 7).

Exit criteria
| # | Criterion | On 2026-12-31 | Issue |
|---|---|---|---|
| 1 | No P0 bug open for 5 days | beta not open | [#68](https://github.com/alexmakus/atlas-pm-job-radar/issues/68) |
| 2 | Labelled set of 500 titles in CI: precision ≥ 95%, recall ≥ 90%, level accuracy ≥ 90% | doesn't exist | [#64](https://github.com/alexmakus/atlas-pm-job-radar/issues/64) |
| 3 | Precision ≥ 95% on a fresh sample of 200 titles from production | not measured | [#68](https://github.com/alexmakus/atlas-pm-job-radar/issues/68) |
| 4 | Bank titles get the right level; at least 50 of the 500 titles come from banks and insurers | 14 of 39 VP-level roles are from two banks | [#88](https://github.com/alexmakus/atlas-pm-job-radar/issues/88) |
| 5 | "Canada, remote" is live in the place filter, and ≥ 95% of its roles in a hand check are open to people in Canada | at least 51 roles, no filter | [#87](https://github.com/alexmakus/atlas-pm-job-radar/issues/87) |
| 6 | 3 nightly crawls in a row read ≥ 97% of boards | last four completed runs: 97.5% to 99.9%, two of them started by hand, so not yet three nights | [#68](https://github.com/alexmakus/atlas-pm-job-radar/issues/68) |
| 7 | Search answers in under 1 second and the first load in under 2.5 seconds on the live site | measured locally only | [#60](https://github.com/alexmakus/atlas-pm-job-radar/issues/60) |
| 8 | No role wrongly shown as closed, as reported by a member | none reported | [#68](https://github.com/alexmakus/atlas-pm-job-radar/issues/68) |

**Goals, not conditions.** We keep adding employers, and 1.0 ships with what we have (owner, 2026-12-31).
- The 114 employers waiting on Workday, 29 of them in Philadelphia: rerun the existing scan from GitHub in small batches. If Workday still refuses, stop and ask the owner ([#65](https://github.com/alexmakus/atlas-pm-job-radar/issues/65), [#82](https://github.com/alexmakus/atlas-pm-job-radar/issues/82)). On 2026-12-30: 754 companies, 28 Philadelphia employers.
- 25 employers with a PM role seen in Metro Vancouver, 16 on 2026-12-30 ([#67](https://github.com/alexmakus/atlas-pm-job-radar/issues/67)).
- Links to the feedback form and the beta guide inside the site ([#89](https://github.com/alexmakus/atlas-pm-job-radar/issues/89)).

Activity isn't recorded, and the number of active beta members is not a condition.

### 1.1: Mon 2027-02-15

**What it is:** saved searches and email digests. ALRT-1 to ALRT-4 were P0 for the original M4 (Dec 28 to Jan 3) and were not built; on 2026-12-30 the owner moved them to after 1.0. They stay P0 for 1.1.

- One row per job when the same title is posted once per location, before the digest ([#90](https://github.com/alexmakus/atlas-pm-job-radar/issues/90)).
- Saved searches, up to 10 per member (ALRT-1, [#71](https://github.com/alexmakus/atlas-pm-job-radar/issues/71)).
- Digest job, daily or weekly, one-click unsubscribe, daily email budget (ALRT-2 to 4, [#72](https://github.com/alexmakus/atlas-pm-job-radar/issues/72)).
- The rest of the invite list joins once the digest works.
- Saved searches from AI apps (MCP-4, P2, [#73](https://github.com/alexmakus/atlas-pm-job-radar/issues/73)).

Exit criteria: a week of digests delivered to the owner with no duplicates; the email budget is never exceeded in tests; unsubscribe works from the email in one click.

### 1.2 to 1.4 (planned)

The order is decided; the dates are targets and can move with beta feedback.

| Release | Target | What | Exit criteria |
|---|---|---|---|
| 1.2 The employers others miss | Mon 2027-03-15 | The rest of the waiting Workday employers, a SuccessFactors reader and Phenom only if still needed ([#66](https://github.com/alexmakus/atlas-pm-job-radar/issues/66)), a weekly search for new employers ([#92](https://github.com/alexmakus/atlas-pm-job-radar/issues/92)) | 3 nightly crawls in a row at ≥ 97% with the new employers. Goals, not conditions: 50 Vancouver employers, 60 in Philadelphia, 1,000 companies ([#91](https://github.com/alexmakus/atlas-pm-job-radar/issues/91)) |
| 1.3 Near me, on my terms | Mon 2027-04-12 | Metro areas, Philadelphia counties, the map if time allows ([#93](https://github.com/alexmakus/atlas-pm-job-radar/issues/93)); workplace and pay read from the posting text ([#94](https://github.com/alexmakus/atlas-pm-job-radar/issues/94)) | 90% of places right in a sample of 200; 95% right on workplace read from text; at most 30% of roles without a workplace (52% on 2026-12-30) |
| 1.4 Is it worth applying? | Mon 2027-05-10 | Company pages, repost history, what changed ([#95](https://github.com/alexmakus/atlas-pm-job-radar/issues/95)); AI-app guides and a trial filter for AI product roles ([#96](https://github.com/alexmakus/atlas-pm-job-radar/issues/96)) | Company figures match a hand count for 20 employers; Claude and ChatGPT both complete the guided prompts |

### Where every P0 story stands

| Stories | Release | State |
|---|---|---|
| AUTH-1, AUTH-2, AUTH-4 | Beta | built; live checks in [#60](https://github.com/alexmakus/atlas-pm-job-radar/issues/60) |
| SRCH-1 to SRCH-4, SRCH-8 | Beta | built; the "Canada, remote" place comes in 1.0 ([#87](https://github.com/alexmakus/atlas-pm-job-radar/issues/87)) |
| QUAL-1 to QUAL-5 | Beta | built |
| ADM-1 | Beta | built |
| ADM-3 | Beta | partly: a failed crawl opens an issue, and the crawl fails when over 20% of roles close in one night. The finer checks are Planned ([OPERATIONS §4](../engineering/OPERATIONS.md#4-monitoring)) |
| ALRT-1 to ALRT-4 | 1.1 | not built; re-dated from M4 |

## Backlog

Not committed to a date. The list lives in the [`Backlog` milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/1) and is looked at again each time a release closes.

**Minor findings of the review of 2026-12-30**
| Finding | Issue |
|---|---|
| 22. Pacing and robots.txt checks fail open | [#74](https://github.com/alexmakus/atlas-pm-job-radar/issues/74) |
| 23. Classifier and pay-parser edge cases | [#75](https://github.com/alexmakus/atlas-pm-job-radar/issues/75) |
| 24. Spec drift | [#76](https://github.com/alexmakus/atlas-pm-job-radar/issues/76) |
| 25. Dependabot PR #14 needs a person | [#77](https://github.com/alexmakus/atlas-pm-job-radar/issues/77) |
| 26. Stale remote branches and two old worktrees | [#78](https://github.com/alexmakus/atlas-pm-job-radar/issues/78) |
| 27. No shared `.claude/settings.json` | [#79](https://github.com/alexmakus/atlas-pm-job-radar/issues/79) |

**Decisions waiting for the owner** (label `type:decision`)
| Decision | Issue |
|---|---|
| The candidate list derived from Tolara Atlas, and ADR-0001 | [#81](https://github.com/alexmakus/atlas-pm-job-radar/issues/81) |
| Workday from several addresses or another computer (only if small batches from GitHub fail), and iCIMS `in_iframe=1` | [#82](https://github.com/alexmakus/atlas-pm-job-radar/issues/82) |
| Cloudflare preview comments show the account's subdomain | [#83](https://github.com/alexmakus/atlas-pm-job-radar/issues/83) |
| A takedown: delete roles at once, or close them (today: closed, deleted after 180 days) | [#84](https://github.com/alexmakus/atlas-pm-job-radar/issues/84) |
| Encrypted backups as artifacts of a public repo | [#85](https://github.com/alexmakus/atlas-pm-job-radar/issues/85) |

**Also there:** restore rehearsal on a hosted project ([#69](https://github.com/alexmakus/atlas-pm-job-radar/issues/69), in 1.0 as P1), Capital One's office lists ([#70](https://github.com/alexmakus/atlas-pm-job-radar/issues/70), in 1.0 as P1), and Google sign-in and the admin page for invites ([#80](https://github.com/alexmakus/atlas-pm-job-radar/issues/80)).

---

# Build milestones M0 to M5 (original plan, with what happened)

These were planned for 2026-12-15 to 2027-01-04. They are not GitHub milestones; open work from them is in the releases above.

| Milestone | State on 2026-12-30 |
|---|---|
| M0 Foundations | Done. |
| M1 Company list | **Exit criteria not met:** 754 of 1,500 companies, 28 of 60 Philadelphia employers. Enrichment is thin (industry for 101 companies, no headquarters). Goals after 1.0, no longer a condition. |
| M2 Crawler | Core live. **Exit criteria not met:** no labelled title set, and three nights at ≥ 97% not yet shown. No readers for SuccessFactors and Phenom (now in 1.2). The rest is carried into 1.0. |
| M3 Web app | Built except the live-site checks. Google sign-in (P1) not built. |
| M4 Alerts and quality | Quality badges and days open: done. Saved searches and digests: **not built, moved to 1.1.** Company page (P1): moved to 1.4. |
| M5 Private beta | Becomes Beta (0.9) and the 1.0 gate above. |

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

**Goal:** members can sign in, search, filter and read role details. Steps: [web app plan](../engineering/WEB_PLAN.md).

Deliverables
- [ ] Invite-only auth (magic link); self sign-up disabled; Google sign-in (P1).
- [x] Role list with filters (level, family, country, region/Philly view, workplace type, company, pay floor, posted-within) and keyword search; URL-encoded state.
- [x] Role detail with quality signals and official apply link.
- [x] Responsive layout; WCAG 2.2 AA checks on core flows.
- [x] Admin status page (crawl health).

Exit criteria: all P0 stories in PRD §6.1 and 6.2 pass acceptance tests; Lighthouse performance ≥ 85 on mobile for the list page.

## M4 — Alerts and quality signals (Dec 28–Jan 3)

**Goal:** saved searches drive email digests; quality badges are visible everywhere.

Deliverables
- [ ] Saved searches (≤ 10 per member).
- [ ] Digest job (GitHub Actions, 07:00 ET), daily/weekly preference, one-click unsubscribe, daily email budget guard.
- [ ] Repost and ghost badges, "date not published" badge, days-open.
- [ ] Company page with 12-week trend (P1).

Exit criteria: a week of digests delivered to the owner with no duplicates; email budget never exceeded in tests.

## M5 — Private beta (from Jan 4)

**Goal:** 3–5 invited PMs use it for real; fix what hurts. Its exit criteria are now the 1.0 gate above.

Activities
- Invite beta members; short onboarding note; feedback form (or GitHub issue template for the owner).
- Daily triage of crawl errors and misclassifications.
- Measure the PRD §8 metrics weekly.

Beta exit criteria (gate for the full invite list)
- No P0 bugs open for 5 days.
- Classifier precision ≥ 95% on a fresh 200-title sample drawn from production.
- ≥ 3 beta members active in each of 2 consecutive weeks. (Dropped by the owner on 2026-12-31.)

---

## After 1.4 (ideas, not committed)

| Theme | Ideas |
|---|---|
| Coverage | More Radancy employers; Canada employers on enterprise ATSes; a per-company "request a company" form. |
| Signals | Pay transparency coverage by state; employer response-time crowdsourcing among members; reposting-pattern scoring per company. |
| MCP | The read-only server with OAuth sign-in was brought forward (PRD §6.4, ADR-0009). Later: company trends, Philly-view summaries. |
| Experience | Google sign-in and an admin page for invites ([#80](https://github.com/alexmakus/atlas-pm-job-radar/issues/80)). |
| Platform | iOS app sharing the same back end; push notifications. |
| Scale | Paid tiers if membership grows beyond free limits (see ARCHITECTURE §6 upgrade path). |
