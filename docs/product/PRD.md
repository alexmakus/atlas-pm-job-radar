# Product Requirements Document — Atlas PM Job Radar v1

| | |
|---|---|
| Status | Draft for review |
| Owner | Product: repo owner · Build: Claude (AI pair) |
| Last updated | 2026-12-31 (1.0 conditions changed, remote in Canada added to SRCH-2, 1.2 to 1.4 planned); 2026-12-30 (releases defined: beta 0.9, 1.0 without saved searches and digests, 1.1 with them: [Roadmap](ROADMAP.md#releases)); 2026-12-30 (MCP access brought forward, with OAuth: [ADR-0009](../adr/0009-mcp-oauth-on-cloudflare.md); MCP-7 added); 2026-12-29 (industry filter held, SRCH-7 and SRCH-8 added); 2026-12-15 (scope narrowed to search only: [ADR-0007](../adr/0007-search-only-scope-and-mcp.md)) |
| Related | [Roadmap](ROADMAP.md) · [Web app requirements](WEB_APP.md) · [Architecture](../engineering/ARCHITECTURE.md) · [Crawler spec](../engineering/CRAWLER.md) · [Company list](../engineering/COMPANY_LIST.md) · [ADRs](../adr/) |

## 1. Summary

Atlas PM Job Radar is an **invite-only web app**. It shows open product-management roles across the **United States and Canada's main tech hubs**, with a dedicated **Greater Philadelphia** view. Data comes from our own crawler, which reads employers' applicant tracking systems (ATS) directly. Members can search and filter roles, save searches that trigger email digests (from release 1.1), and search the same data from their own AI app through a read-only **MCP server**. The portal is a search product only: it holds no record of anyone's applications. Each role carries quality signals: a true first-posted date, days open, and repost and ghost-job flags.

## 2. Problem

Senior and mid-level PMs looking for work hit the same problems:

1. **Coverage is skewed.** Aggregators and indie boards cover startups well, because Greenhouse, Lever and Ashby are easy to read. They poorly cover enterprise employers on Workday, Oracle, iCIMS, SuccessFactors or Radancy: banks, insurers, pharma, health systems, large software companies. Those employers make up most PM hiring in regional markets like Philadelphia/Wilmington.
2. **Freshness is unreliable.** "Posted 2 days ago" on aggregators is often wrong. Reposts reset the clock, and ghost jobs stay up for months.
3. **No regional lens.** Location filters are usually a city name or a radius. A commuter-belt view for a metro area doesn't exist.
4. **Search results are stuck in a browser tab.** Candidates increasingly run their search through their own tools (spreadsheets, scripts, AI assistants), and job boards don't offer a clean, trustworthy way to query them programmatically.

## 3. Goals and non-goals

### Goals (v1)
- G1. Broad, de-duplicated coverage of PM roles at qualifying US and Canada companies, including enterprise ATSes.
- G2. Trustworthy freshness: every role shows a first-seen date. Where the ATS exposes it, it also shows the employer's own publish date.
- G3. A Greater Philadelphia view that is accurate by county.
- G4. A daily or weekly email digest of new roles matching each member's saved searches. **Release 1.1**, not 1.0.
- G5. Read-only access over MCP, so members can search from the AI app of their choice.
- G6. Runs at **$0/month** on free tiers for up to 25 members.

### Non-goals (v1)
- Public sign-up, SEO pages, or anonymous browsing.
- Applying to jobs from within the app, resume parsing, or match scores.
- **Application tracking of any kind:** saved-role lists, statuses, notes, applied dates, or hiding roles. Members keep that in their own tools; the MCP server is how they connect those tools to the portal.
- Non-PM job families (product marketing, program management, design, engineering).
- Countries beyond the US and Canada, and Canadian cities outside the listed hubs (except remote-Canada roles).
- Native mobile apps (the web app must work well on phones).
- Payments, teams, or recruiter features.
- Reading data from third-party job aggregators or from other job boards' datasets.

## 4. Users

| Persona | Description | Primary needs |
|---|---|---|
| **Owner / admin** | Runs the portal; invites members; is also a member. | Invite and remove members, watch crawl health, curate the company list. |
| **Senior PM seeker** | Director / Principal / VP-level PM; remote or a specific metro. | Filter by level and location, see fresh roles daily, avoid ghost jobs. |
| **Mid-level PM seeker** | PM / Senior PM; often open to hybrid. | Breadth, pay bands, company context. |
| **Philly-area seeker** | Any level; wants roles commutable within Greater Philadelphia. | Regional view across PA, NJ and DE suburbs, including enterprise employers. |
| **Tool-driven seeker** | Runs their search from their own pipeline or AI assistant. | Query roles (and later saved searches) over MCP; get only what's new since the last check. |

Expected membership: **under 25** in the first six months, all personally invited.

## 5. Scope definitions

### 5.1 Role scope
Included job families, all levels from Associate PM to CPO:
- **Product Manager** (APM, PM, Senior, Group, Principal, Staff, Lead, Director, Senior Director, VP/SVP, Head of Product, CPO).
- **Product Owner** (all levels).
- **Technical Product Manager** (explicitly *not* Technical Program Manager).
- **Product leadership:** Head of Product, VP/SVP Product, CPO, and GM roles with explicit product ownership.

Excluded: product marketing, program/project management, product operations, product design, product analytics, sales "product specialist", and roles where "product" means a financial or insurance product line with no software ownership. That last case is a classification rule in the [crawler spec](../engineering/CRAWLER.md#5-role-classification).

Each role is tagged with a normalized **level**: `apm`, `pm`, `senior`, `lead_principal_staff`, `group_manager`, `director`, `senior_director`, `vp`, `head_cpo`. It also gets a **family**: `pm`, `po`, `tpm`, `leadership`.

### 5.2 Geography
- **United States:** all states and DC, including US-remote roles.
- **Canada:** Toronto (GTA), Vancouver (Metro), Montreal, Ottawa (incl. Gatineau), Kitchener-Waterloo, and Calgary metro areas, plus roles open to **remote work across Canada**.
- **Greater Philadelphia view:** roles whose worksite is in one of these counties:
  - PA: Philadelphia, Bucks, Chester, Delaware, Montgomery
  - NJ: Burlington, Camden, Gloucester
  - DE: New Castle

  Remote-US roles at employers headquartered in these counties are shown as a secondary group ("Local employers, remote roles").

### 5.3 Company scope
A company is crawled when it meets **all** of these. Hand-curated Philadelphia employers are always included.
1. **Tech or tech-heavy:** software/internet companies, or a non-tech employer with a real digital product organization (financial services, insurance, pharma/health, retail, media, logistics).
2. **Proven PM hiring:** at least one in-scope role posted in the last 12 months.
3. **Size or funding floor:** ≥ 50 employees, *or* Series A or later, *or* public.

How the list is built and maintained is in [COMPANY_LIST.md](../engineering/COMPANY_LIST.md).

## 6. User stories and requirements

Priority: **P0** = required for 1.0, or for 1.1 where the story says so · **P1** = if time allows · **P2** = later. "v1" in this document means the product through release 1.1; the releases are defined in the [Roadmap](ROADMAP.md#releases).

### 6.1 Access and accounts
| ID | Story | Priority | Acceptance criteria |
|---|---|---|---|
| AUTH-1 | As the admin, I invite a person by email so only people I choose can sign in. | P0 | Self sign-up is disabled. An invited email receives an invitation. Uninvited emails cannot create an account. |
| AUTH-2 | As a member, I sign in with a one-time email link. | P0 | Link expires within 1 hour. A session persists for 30 days on the device. The sign-in page gives the same answer whether or not the address has an invite, with what to do if no link arrives. |
| AUTH-3 | As a member, I can sign in with Google if my Google email was invited. | P1 | The Google email must match an invited address, or sign-in is refused. |
| AUTH-4 | As the admin, I remove a member and their access ends. | P0 | Removed users can't sign in. Their connected AI apps stop working immediately; their saved searches and digest history are deleted within 7 days. |
| AUTH-5 | As the admin, I invite and remove members from an admin page instead of the database console. | P1 | Admin-only route; every action is logged. |

### 6.2 Search and browse
| ID | Story | Priority | Acceptance criteria |
|---|---|---|---|
| SRCH-1 | As a member, I see a list of open in-scope roles, newest first. | P0 | Shows title, company, location(s), remote/hybrid/onsite, level, first-seen date, employer-posted date if known, pay band if posted. |
| SRCH-2 | I filter by level, family, country, region (US state / Canadian hub / Philly view / remote in Canada), workplace type, company, pay floor, and posted-within. Industry is held until most companies have one. | P0 | Filters combine with AND. Results update in < 1 s at p95 for the full dataset. The URL encodes the filters so a search can be bookmarked or shared. |
| SRCH-3 | I search by keyword across title, company, and description. | P0 | Postgres full-text search with prefix matching; ranks title matches above description matches. |
| SRCH-4 | I open a role to see details and go to the official posting. | P0 | Detail view shows the normalized fields, a description excerpt, and quality signals. "Apply" links to the employer's ATS URL, never to an aggregator. |
| SRCH-5 | I see a company page with its open roles and hiring trend. | P1 | Open-role count by week for the last 12 weeks; median days-to-close. |
| SRCH-7 | I see the current results on a map by metro area, with Greater Philadelphia by county. | P1 | A click filters the list. The number of roles that aren't on the map is shown. |
| SRCH-8 | I see what is new since my last visit. | P0 | One click shows only new roles. The last visit is kept in the browser only ([ADR-0008](../adr/0008-viewing-history-in-browser.md)). |

### 6.3 Saved searches and alerts
Moved from 1.0 to **release 1.1** by the owner on 2026-12-30. Until then members use "New since your last visit" (SRCH-8) or their AI app.
| ID | Story | Priority | Acceptance criteria |
|---|---|---|---|
| ALRT-1 | I save the current filters as a named search. | P0 in 1.1 | Up to 10 saved searches per member. |
| ALRT-2 | I receive a digest email of roles first seen since my last digest that match any of my saved searches. | P0 in 1.1 | Daily or weekly, per member (default weekly, Monday). Sent ~07:00 ET. Contains no role twice. Empty digests are not sent. |
| ALRT-3 | I pause or unsubscribe from digests in one click. | P0 in 1.1 | One-click unsubscribe link in every email; also a settings toggle. |
| ALRT-4 | Total email volume stays within the provider's free daily cap. | P0 in 1.1 | Digest sender enforces a daily budget that leaves headroom for sign-in emails ([ARCHITECTURE §6](../engineering/ARCHITECTURE.md#6-free-tier-budget)). |

### 6.4 Programmatic access (MCP)
Deferred past v1 on 2026-12-15, then brought forward by the owner on 2026-12-30, with OAuth sign-in in place of personal tokens so that more AI apps can connect ([ADR-0009](../adr/0009-mcp-oauth-on-cloudflare.md)).
| ID | Story | Priority | Acceptance criteria |
|---|---|---|---|
| MCP-1 | As a member, I see which AI apps are connected and disconnect them, on the account page. | P2 | Each app with its name and date. Disconnecting takes effect on the app's next request. (Was: personal API tokens.) |
| MCP-2 | My AI app searches roles with the same filters and keyword search as the web app. | P2 | Tool `search_roles` accepts the PRD §6.2 filters plus `first_seen_since`; returns the SRCH-1 fields, quality signals and the official URL, paginated. `count_roles` counts them by level, type, workplace and place. |
| MCP-3 | My AI app fetches a role's details and finds companies. | P2 | Tools `get_role` and `find_companies` (website, open roles; trend when SRCH-5 ships). |
| MCP-4 | My AI app lists my saved searches and pulls roles first seen since a given time for one of them. | P2, after ALRT-1 | Tools `list_saved_searches` and `new_roles_for_saved_search(id, since)`. Only the member's own saved searches are visible. |
| MCP-5 | A connected app can't change anything. | P2 | No write tools, and the database itself refuses the app's token everything but searching. Requests without a valid token of a connected app are refused. 60 requests a minute per member. |
| MCP-6 | I connect an AI app such as Claude or ChatGPT by adding one address and signing in. | P2 | OAuth sign-in that maps to the member's account. The approval page says who asks, what they get and where the answer goes. Nothing to copy but the address. |
| MCP-7 | My AI app reads a role's full posting, so it can judge how well I fit and help me apply. | P2 | Tool `get_posting` reads it from the employer's job site when asked and returns the whole text. We keep no copy. When the site can't be read, the app gets the link and is told what to do instead ([ADR-0010](../adr/0010-read-full-postings-on-request.md)). |

### 6.5 Quality signals
| ID | Story | Priority | Acceptance criteria |
|---|---|---|---|
| QUAL-1 | Each role shows **first seen** (our crawler) and **employer posted** (ATS field, when available) dates. | P0 | Employer date shown only when sourced from an ATS field, never from text or aggregators. |
| QUAL-2 | Each role shows **days open**. | P0 | Counted from the earliest known date for this role or any repost of it. |
| QUAL-3 | Roles are flagged **Reposted** when the same role reappears under a new job ID. | P0 | Matching rule in [CRAWLER §7](../engineering/CRAWLER.md#7-deduplication-and-reposts). |
| QUAL-4 | Roles are flagged **Possible ghost job** when open ≥ 90 days, or reposted and open ≥ 45 days counting from the original. | P0 | Flag is explanatory ("Open 112 days"), not punitive. It can be filtered out. |
| QUAL-5 | Undated sources (no employer date) are labelled as such. | P0 | Badge: "Date not published by employer". |
| QUAL-6 | Company hiring trend (open roles over time). | P1 | See SRCH-5. |

### 6.6 Admin and operations
| ID | Story | Priority | Acceptance criteria |
|---|---|---|---|
| ADM-1 | I see crawl health: last run, boards succeeded/failed, roles opened/closed. | P0 | Status page visible to the admin only, plus a run summary in the CI job log (no personal data). |
| ADM-2 | I add, edit or disable a company without code changes. | P1 | Company registry is a reviewed data file in the repo (see COMPANY_LIST). Editing via PR is acceptable for v1. |
| ADM-3 | I'm alerted when the crawl fails or coverage drops sharply. | P0 | Failure of the scheduled workflow, or > 20% drop in active roles day-over-day, opens a GitHub issue. |

## 7. Non-functional requirements

| Area | Requirement |
|---|---|
| Cost | $0/month at ≤ 25 members (see the free-tier budget). |
| Freshness | Each qualifying board crawled at least once every 24 h. New roles visible ≤ 24 h after they first appear on the ATS. |
| Correctness | A failed board fetch never closes roles. Roles close only after 2 consecutive successful crawls without them. |
| Classifier quality | ≥ 95% precision and ≥ 90% recall on a labelled sample of 500 titles ([TEST_PLAN](../engineering/TEST_PLAN.md)). |
| Performance | List/search p95 < 1 s; first page load < 2.5 s on 4G mobile. |
| Availability | Best effort. Free-tier pauses are prevented by scheduled activity (see [OPERATIONS](../engineering/OPERATIONS.md)). |
| Security & privacy | Row-level security on all member data. No member data in the public repo or CI logs. See [SECURITY_PRIVACY](../engineering/SECURITY_PRIVACY.md). |
| Accessibility | WCAG 2.2 AA for core flows (keyboard navigation, contrast, labels). |
| Responsible crawling | Public endpoints only, honour robots.txt and documented rate limits, identify the crawler with a contact URL, no login or bot-protection bypass, never crawl sources whose terms prohibit it. |

## 8. Success metrics (first 90 days)

| Metric | Target |
|---|---|
| Qualifying companies crawled | ≥ 1,500 (incl. ≥ 60 Greater Philadelphia employers). No count is a condition for a release ([Roadmap](ROADMAP.md#releases)) |
| Active in-scope roles | ≥ 4,000 US+CA at any time |
| Enterprise-ATS share of roles | ≥ 30% of roles from Workday/Oracle/iCIMS/SuccessFactors/Radancy/Phenom |
| Crawl success rate | ≥ 97% of boards per nightly run |
| Classifier precision / recall | ≥ 95% / ≥ 90% |
| Weekly active members | ≥ 60% of invited members. Not recorded today, and not a condition for a release |
| Digest engagement | ≥ 40% of digests get at least one click (counted from release 1.1) |

## 9. Release plan

The releases, with exit criteria in the [Roadmap](ROADMAP.md#releases):

| Release | Target | What |
|---|---|---|
| Beta (0.9) | 2027-01-04 | Search only, for a **private beta** of 3 to 5 members. They send feedback to the person who invited them, or with the forms on GitHub ([beta guide](../BETA.md)). |
| 1.0 | 2027-01-18 | Accurate listings, for up to 10 members, once the exit criteria are met. Every P0 story except ALRT-1 to ALRT-4. |
| 1.1 | 2027-02-15 | Saved searches and email digests (ALRT-1 to ALRT-4). The rest of the invite list joins. |
| 1.2 | 2027-03-15 | More large employers, in Philadelphia, Vancouver and elsewhere. |
| 1.3 | 2027-04-12 | Metro areas and counties; workplace and pay read from the posting text. |
| 1.4 | 2027-05-10 | Company pages and hiring trends; guides for AI apps. |

## 10. Risks and mitigations

| Risk | Impact | Mitigation |
|---|---|---|
| ATS endpoint changes or blocks | Coverage gaps | Adapter-per-ATS design, health alerts, per-board failure isolation. |
| Free-tier limits (DB size, email/day, workflow pauses) | Outages | Budget in ARCHITECTURE §6; descriptions trimmed; keepalive jobs; upgrade path documented. |
| Misclassified roles (finance "product manager", TPM vs TPgM) | Noise erodes trust | Labelled test set, rules plus exclusion lists, admin feedback loop. |
| Public repo exposes crawler targets | Low; data is public anyway | No secrets or member data in repo; polite crawling. |
| Legal/ToS issues with specific employers | Takedown | Respect robots/ToS; per-company disable switch; no scraping of prohibited sites. |
| Time: 2–3 week target over holidays | Slip | Thin vertical slices; P1 items cut first. |

## 11. Open questions

1. Exact Canadian hub boundaries: city lists vs. census metropolitan areas. Proposed: CMA definitions.
2. Should remote-US roles at Philly-headquartered companies appear in the Philly view by default, or only behind a toggle? Proposed: separate group, shown by default.
3. Digest send time and timezone per member. Proposed: v1 fixed at 07:00 ET.
4. Do we keep closed roles visible to members (e.g. for trends) and for how long? Proposed: 180 days, then summary only.
5. ~~OAuth for MCP-6~~ Decided on 2026-12-30: Supabase Auth's OAuth server ([ADR-0009](../adr/0009-mcp-oauth-on-cloudflare.md)).
