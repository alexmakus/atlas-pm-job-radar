# Crawler specification

| | |
|---|---|
| Package | `packages/crawler` |
| Runs | nightly GitHub Actions workflow `crawl.yml` (05:00 UTC) + manual dispatch |
| Last updated | 2026-12-30 |

## 1. Principles

1. **Primary sources only.** Read each employer's own ATS endpoint or career site. Never read aggregators or other job boards' datasets ([ADR-0001](../adr/0001-own-crawler.md)).
2. **Absence is not evidence.** A failed or truncated fetch never closes a role.
3. **Polite by default.** Public endpoints only. Honour robots.txt for HTML pages. Pace requests per host. Identify ourselves. No login, no CAPTCHA or bot-protection bypass, no headless-browser evasion.
4. **Deterministic and replayable.** Raw responses for failing cases can be captured as fixtures. Parsing is a pure function of the response.

## 2. Adapter interface

```ts
interface Adapter {
  platform: Platform;
  // Whole-board fetch: any failed page throws, so a partial list never looks complete.
  fetchBoard(board: Board, ctx: FetchCtx): Promise<ListResult & { boardName?: string }>;
  getJob?(board: Board, externalId: string, ctx: FetchCtx): Promise<RawJob | null>; // one full posting; also used by the MCP server
  // Returns true if the board looked complete (e.g. Greenhouse meta.total matched, Ashby closing marker present)
  completeness(result: ListResult): 'complete' | 'truncated' | 'unknown';
}
interface RawJob {
  externalId: string; title: string; url: string; applyUrl?: string;
  locations: string[]; workplaceHint?: string; employmentType?: string;
  postedAt?: { value: string; precision: 'exact' | 'day' | 'relative' };
  pay?: { min?: number; max?: number; currency?: string; period?: string; source: 'ats_field' | 'description' };
  descriptionHtml?: string; raw?: unknown;
}
```

`FetchCtx` provides a rate-limited, retrying `fetch` (per-host token bucket), a cache-buster helper, robots.txt checks, and a structured logger.

## 3. Platform adapters (v1)

Endpoint details and pitfalls are in [ATS reference notes](ats-reference.md). Priority follows the [Roadmap](../product/ROADMAP.md#m2--crawler-v1-dec-1826).

| Platform | P | List method | Date | Completeness check | Pacing |
|---|---|---|---|---|---|
| Greenhouse | P0 | `GET boards-api.greenhouse.io/v1/boards/{t}/jobs?content=true&nc=…` | `first_published` (exact) | `meta.total == jobs.length` | ≤ 1 req/s overall; backoff on 429 |
| Lever | P0 | `GET api.lever.co/v0/postings/{t}?mode=json&skip&limit=100` | `createdAt` (exact) | pages until short page | 2 req/s |
| Ashby | P0 | `GET api.ashbyhq.com/posting-api/job-board/{t}?includeCompensation=true` | `publishedAt` (exact) | JSON parses fully | 2 req/s |
| Workday CXS | P0 | `POST {tenant}.{wdN}.myworkdayjobs.com/wday/cxs/{tenant}/{site}/jobs` with `searchText` per query term, `limit 20`, paginate | `postedOn` (relative → day) | distinct jobs == `total` | 1 req/s per tenant |
| Oracle Recruiting Cloud | P0 | `GET {host}/hcmRestApi/resources/latest/recruitingCEJobRequisitions?...findReqs;siteNumber={site},keyword={kw},limit=200,offset` | `PostedDate` (day) | `TotalJobsCount` | 1 req/s per host |
| SmartRecruiters | P0 | `GET api.smartrecruiters.com/v1/companies/{t}/postings` | `releasedDate` (exact) | `totalFound` | 1 req/s; check robots policy first |
| iCIMS | P0 | `GET careers-{t}.icims.com/jobs/search?ss=1&in_iframe=1&searchKeyword=…` (HTML) | none | a page adds nothing new; an empty first page must say nothing matched | 0.5 req/s |
| SAP SuccessFactors RMK | P0 | server-rendered category/search pages + `/job/…` pages (HTML) | sometimes "Date:" | pagination exhausted | 0.5 req/s; robots.txt |
| Eightfold | P1 | `GET {host}/api/apply/v2/jobs?domain=…&query=product` | `t_update` | count | 1 req/s |
| Phenom | P1 | prefer the Workday/Oracle back end; else `{host}/api/jobs?keywords=` | `createDate` | — | 0.5 req/s |
| Radancy | P1 | prefer the Workday back end; else sitemap + `/job/…` pages | job page "Posted" | sitemap count | 0.5 req/s |
| BambooHR, Jobvite, Rippling | P1 | JSON or HTML lists | mostly none | — | 1 req/s |
| Amazon, Microsoft | P1 | `amazon.jobs/en/search.json`, `apply.careers.microsoft.com/api/pcsx/search` | yes | count | per their docs |

**Explicitly excluded sources:** any site whose terms or robots.txt prohibit automated access (e.g. Apple, Meta careers), LinkedIn, Indeed, Glassdoor and other aggregators.

**v1 as built:** Workday, Oracle, SmartRecruiters and iCIMS are searched once for `product`, which is wider than the phrases below and needs one pass.

**Search terms for keyword-filtered ATSes** (Workday, Oracle, iCIMS, RMK): `product manager`, `product owner`, `product management`, `head of product`, `vp product`, `chief product`. Results are merged by external id.

## 4. Pipeline

```
registry sync → plan shards → for each board: fetch → parse → normalize → classify → upsert
→ finalize: lifecycle → reposts → ghost flags → stats → health check
```

### 4.1 Sharding and scheduling
> **v1 as built (2026-12-22):** one job (`crawl.yml`, 06:23 UTC), no shards. Platforms run side by side with per-host pacing, and all Workday tenants share one queue (one request every 3 seconds), because Workday limits by caller. Shards run on separate machines and would each get their own limit, so they stay an option if a run nears the 170-minute budget. A host that refuses five requests in a row (429) is left alone for 5 minutes. Throttled boards get one more try after all the others, one at a time, once the pause is over (added 2026-12-29). Boards still throttled, or not reached in time, are `skipped` and go first the next night. Workday often refuses shared cloud addresses, so some of its employers may still miss a night.

- The planner groups boards by **host** (so pacing is per host) and balances shards by estimated request count. Target: ≤ 8 shards, each ≤ 45 minutes.
- Greenhouse, Lever and Ashby each get their own shard(s). Workday tenants are spread across shards; each tenant still gets one request at a time.
- The run budget is 3 hours of wall time. Boards not reached are recorded as `skipped` (not failures) and are prioritized at the front of the next run.

### 4.2 Fetch semantics
- Every list request carries a cache-busting query parameter (e.g. `nc=<run-id>-<board-id>`) where the platform tolerates it.
- Retries: up to 3 with exponential backoff and jitter on network errors, 429, and 5xx. `Retry-After` is honoured.
- Outcome per board: `success_complete`, `success_truncated`, `failed`, `skipped`, `disabled`.
- Only `success_complete` results may drive role **closure**. Truncated results may add or update roles but never close them.

### 4.3 What counts as a complete read
A read is `success_complete` only when all of these hold; otherwise it is `success_truncated` (`completeness.ts`, `crawl.ts`):
- **Evidence from the board.** The number of *distinct* jobs (by external id) reaches the total the ATS reported, or the adapter saw the end of the list. Rows are not enough: Workday, Oracle and SmartRecruiters page by offset, and a list that shifts between pages repeats one job in place of another.
- **An empty page proves nothing by itself.** iCIMS: a first page with no rows we can read is complete only if it says that nothing matched ("no jobs were found…"). An error page, a bot wall or a new layout is `unknown`.
- **Every listed in-scope role could be placed.** When a vague location ("3 Locations") can't be looked up, because the lookup failed, answered with no posting or with no locations, or the nightly cap of 25 was reached, the role's main location is used. If that isn't in the US or Canada either, the role is unreadable tonight and the board is not complete.

**Suspicious drops.** A complete read that finds none of a board's open roles, or fewer than half of them (boards with 3 or more open roles), more likely met an empty or cut-down page than a company that closed everything at once. Two things happen:
- The database holds the absences. `ingest_board` counts no missed runs for the first three such nights in a row and counts them normally from the fourth, so these roles close on the fifth night at the earliest instead of the second ([ADR-0006](../adr/0006-role-lifecycle.md)). One ordinary complete read in between starts the count again. The hold releases by itself, so a company that really did close most of its roles is caught up within a week.
- The crawl names the board in the run summary, from the open-role count that `sync_registry` returns with each board (`Board.openRoles`), so someone can look while the hold lasts.

Workday external ids come from the posting's bullet fields when one looks like a requisition id (letters, an optional dash, digits, and no spaces), otherwise from the end of the posting's path. Tenant and site in a Workday token may only hold letters, digits, `_` and `-`.

## 5. Role classification

The classifier lives in `packages/shared/classify` and is used by both crawler and web (for display). It is versioned (`classifier_version`), and roles are re-classified when the version changes.

### 5.1 In-scope decision
1. Normalize the title: lowercase, expand abbreviations (`sr`→`senior`, `pm`→`product manager`, `tpm`→ ambiguous, `gpm`, `vp`, `svp`, `cpo`), and strip req numbers, locations and parentheticals.
2. **Include** if the title matches a family pattern:
   - **pm:** `product manager`, `product management` (director/vp/head of …), `product lead`, `group product manager`, `principal product`, `staff product`.
   - **po:** `product owner`.
   - **tpm:** `technical product manager`, or `tpm` when the title also contains `product` and not `program`.
   - **leadership:** `head of product`, `vp(,)? product`, `chief product officer`, `cpo`, `general manager` **with** a product qualifier.
3. **Exclude** if any exclusion matches: `product marketing`, `program manager`, `project manager`, `product operations`, `product designer`, `product analyst`, `product specialist`, `product support`, `product engineer`, `sales`, `underwriting`, `actuar`, `merchandis`, `category manager`. Also exclude when the company industry is financial services or insurance and the title has a product-line qualifier with no digital/platform/technology cue (e.g. `mortgage product manager`, `deposit product manager`). The exclusion list is tunable data, not code.
4. Titles that are still ambiguous are kept with `confidence = 'low'` and logged for review. The labelled test set drives tuning.

### 5.2 Level mapping (first match wins, from most senior)
`head_cpo` (chief product, cpo, head of product) → `vp` (vp, svp, evp, vice president) → `senior_director` → `director` → `group_manager` (group pm, gpm, manager of product management) → `lead_principal_staff` (principal, staff, lead) → `senior` (senior, sr, ii/iii when paired with senior) → `pm` → `apm` (associate, junior, apm, rotational). Banks use officer grades for individual contributors, so when the title says product manager or product owner, "Vice President" means `senior` and "Senior Associate" or "Principal Associate" means `pm`. "VP, Product Management" is still `vp`.

## 6. Location and workplace normalization

- **Parsing:** split multi-location strings. Recognise `Remote - US`, `United States (Remote)`, `Remote, Canada`, province and state names and codes, and Workday/Oracle structured location fields where they exist.
- **Geocoding:** offline gazetteer only (no paid API):
  - US: Census places → county FIPS. *v1 as built:* only the nine Philly-view counties are resolved, from a hand-kept list of their towns and postal names (`packages/shared/src/places.ts`).
  - Workday lists often say only "3 Locations". Up to 25 of these per board and night are looked up; the rest use the main location in the posting's address, so their other offices are missing.
  - States and provinces come from the code, the full name, or a short list of cities with one obvious reading ("Seattle"). A bare "Portland" or "Kansas City" keeps its country but gets no state.
  - Canada: CMA definitions for the six hubs.
  - City names are ambiguous (e.g. *Newark*, *Wilmington*, *Media*), so a city match requires the state.
- **Philly view:** `in_philly_metro = county_fips ∈ {42101, 42017, 42029, 42045, 42091, 34005, 34007, 34015, 10003}`.
- **Canada scope:** a role is in scope if any location is in a hub CMA, or `remote_scope ∈ {ca, us_ca}`. Other Canadian locations are out of scope unless the role also has an in-scope location.
- **Workplace type:** the ATS structured field wins (Ashby `isRemote`, Lever `workplaceType`, etc.). Otherwise keywords (`remote`, `hybrid`, `on-site/onsite/in office`) in the title or location. Otherwise `unknown`.
- **Pay:** yearly base salary in USD or CAD, from the ATS field when it has one, otherwise from the text. Hourly, daily, weekly and monthly amounts are never converted or shown as yearly.
  - Ashby: the `Salary` parts of `compensation.compensationTiers`. Several tiers (pay zones, levels) become one range from the lowest minimum to the highest maximum, within one currency: the one of the job's country if there is one. Left out: equity, bonus, commission, one-off payments, and `Salary` parts labelled as more than base (OTE, on-target earnings, total package). Employers that hide pay on their job page send no tiers.
- **Countries outside US/CA:** a role is dropped if none of its locations are in the US or in-scope Canada.

## 7. Deduplication and reposts

- **Identity:** `(board_id, external_id)`. Re-seeing the same id updates the role and its `last_seen_at`.
- **Cross-board duplicates** (same company on two boards): same company + normalized title + overlapping location, both open → show once and keep the earliest `first_seen_at`. Implemented as a `canonical_role_id` view, not by deleting rows.
- **Repost:** a new role whose company, normalized title and location set match a role that **closed within the last 60 days**, or that is open but missing from the current read of the same board. A role still listed next to the new one is a separate opening, not a repost. Link `repost_of_id` to the earliest role in the chain, and set `original_first_seen_at = min(chain.first_seen_at, chain.employer_posted_at)`.
- **Ghost suspect:** `status = open` and (`now - original_first_seen_at ≥ 90 days`, or `repost_of_id is not null and now - original_first_seen_at ≥ 45 days`).

## 8. Lifecycle

Implemented in SQL (`ingest_board`), one transaction per board; tested in `supabase/sql-tests/ingest.test.sql`.

| Event | Rule |
|---|---|
| New | not seen before → `status=open`, `first_seen_at=now` |
| Seen | update `last_seen_at`, mutable fields; re-classify if `description_hash` or title changed |
| Missing | board `success_complete` and role absent → increment `missed_runs` |
| Close | `missed_runs ≥ 2` → `status=closed`, `closed_at = last_seen_at` |
| Reopen | a closed role seen again with the same id → `status=open`, `closed_at=null` (not a repost) |
| Board disabled/removed | roles stay as they are; flagged `board_inactive` and hidden from member search at once |

## 9. Health checks

**As built** (`health.ts`, `cli/crawl.ts`). The crawl ends unhealthy (exit code 1, run stored as `failed`) when any of these is true:
- Fewer than 80% of the boards were read. Every board counts, including skipped ones (throttled, or not reached in time); complete and truncated reads both count as read. A normal night, with a couple of dozen Workday boards throttled, stays far above this.
- A board's result could not be stored in the database.
- More than 20% of the roles that were open before the run were closed by it. The number open before comes from the boards' open-role counts when the database sends them, otherwise from the total after the run, less the roles opened, plus the roles closed.

The job summary shows: boards read out of all boards and the rate, truncated, failed and skipped boards, suspicious drops (§4.3) with the boards' names, roles closed, boards not stored, and for each platform its boards, success rate, truncated, failed, skipped and roles. Counts and board names only. **No member data is ever logged.**

When `$GITHUB_OUTPUT` is set the crawl also writes these step outputs, for the workflow to act on: `healthy` (`true`/`false`), `success_rate` (percent, one decimal), `failed`, `skipped`, `truncated`, `closed`, `suspicious_drops`, `write_errors` (all counts) and `reasons` (why it is unhealthy; empty when healthy).

Database calls are retried on network errors, timeouts, 429 and 5xx, so `ingest_board` can arrive twice for one board. The database is responsible for applying it once per `(run_id, board_id)`.

**Not built yet** (planned): the per-platform threshold (any platform under 80%), the 97% warning level, and listing boards that failed 5 nights in a row. Opening or updating a GitHub issue (label `crawl-health`) from the outputs above is the workflow's job (`crawl.yml`).

## 10. Configuration

- `data/companies.yaml`: registry (see COMPANY_LIST).
- `data/classifier/*.yaml`: include/exclude patterns and level map.
- `data/geo/*`: gazetteer extracts (Census, StatCan), with source and version noted.
- Env: `CRAWLER_USER_AGENT = "AtlasPMJobRadar/1.0 (+<contact URL>)"`, `CRAWL_MAX_MINUTES`, `SHARD_COUNT`.

## 11. Testing

- Fixture-based adapter tests: recorded responses per platform, including truncated, empty, 404, 429 and malformed responses.
- Lifecycle property tests: a failed or truncated fetch never closes a role. Unit tests cover empty and collapsed reads, repeated rows, detail lookups that return nothing, and run health.
- Classifier: labelled set of ≥ 500 titles with expected family and level; CI fails below 95% precision or 90% recall.
- Location: table tests for tricky cases (Newark DE vs NJ, Wilmington DE vs NC, "Remote - US/Canada", Philadelphia vs New Philadelphia OH).
