# Data model

Postgres on Supabase. Migrations live in `supabase/migrations/<timestamp>_name.sql` (Supabase CLI naming; the first is `20261215000001_initial_schema.sql`) and are applied to production by `db-migrate.yml` on merge to `main`. All timestamps are `timestamptz` in UTC. Names are snake_case.

```mermaid
erDiagram
  companies ||--o{ boards : has
  boards ||--o{ roles : lists
  boards ||--o{ board_runs : crawled_in
  crawl_runs ||--o{ board_runs : contains
  roles ||--o{ role_locations : at
  roles ||--o{ role_observations : seen_in
  roles }o--o| roles : repost_of
  members ||--o{ saved_searches : saves
  members ||--o{ api_tokens : owns
  members ||--o{ digest_sends : receives
  digest_sends ||--o{ digest_items : contains
```

## 1. Catalog (public job data, readable by members)

### `companies`
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| slug | text unique | url-safe, stable |
| name | text | canonical display name |
| website | text | |
| hq_city, hq_region, hq_country | text | region = state/province code |
| hq_county | text null | for Philly view of "local employers" |
| industry | text | from the controlled list in COMPANY_LIST §4 |
| size_band | text | `1-49`, `50-199`, `200-999`, `1k-10k`, `10k+` |
| funding_stage | text null | `seed`, `a`, `b+`, `public`, `private_large` |
| is_tech_heavy | boolean | inclusion evidence |
| is_philly_curated | boolean | always included |
| status | text | `active`, `paused`, `excluded` |
| inclusion_reason | text | short evidence note |
| created_at, updated_at | timestamptz | |

### `boards`
One company can have several boards (e.g. Fanatics has 3).
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| company_id | FK companies | |
| platform | text | `greenhouse`, `lever`, `ashby`, `workday`, `oracle`, `smartrecruiters`, `icims`, `successfactors`, `eightfold`, `phenom`, `radancy`, `bamboohr`, `jobvite`, `rippling`, `custom:*` |
| token | text | platform-specific id (e.g. `tenant\|wd5\|site`) |
| unique(platform, token) | | |
| enabled | boolean | kill switch |
| last_success_at | timestamptz | |
| consecutive_failures | int | |

### `roles`
| Column | Type | Notes |
|---|---|---|
| id | bigint PK | |
| board_id | FK boards | |
| external_id | text | ATS job id; `unique(board_id, external_id)` |
| title | text | as published |
| family | text | `pm`, `po`, `tpm`, `leadership` |
| level | text | see PRD §5.1 |
| classifier_version | text | for re-classification |
| url | text | official posting URL |
| apply_url | text null | if different |
| workplace_type | text | `remote`, `hybrid`, `onsite`, `unknown` |
| remote_scope | text null | `us`, `ca`, `us_ca`, `global` |
| employment_type | text null | |
| pay_min, pay_max | integer null | annualized, in `pay_currency` |
| pay_currency | char(3) null | USD/CAD |
| pay_source | text null | `ats_field`, `description` |
| description_excerpt | text | sanitized plain text, ≤ 4 KB |
| description_hash | text | change detection |
| employer_posted_at | timestamptz null | only from a structured ATS field |
| posted_at_precision | text null | `exact`, `day`, `relative` (Workday "Posted 3 Days Ago"), `none` |
| first_seen_at | timestamptz | our crawler |
| last_seen_at | timestamptz | last successful crawl containing it |
| closed_at | timestamptz null | set by lifecycle |
| status | text | `open`, `closed` |
| repost_of_id | FK roles null | earliest linked role |
| original_first_seen_at | timestamptz | min across repost chain |
| listed_at | timestamptz | generated: the earlier of `first_seen_at` and `employer_posted_at`; drives "newest first" and "posted within" |
| is_ghost_suspect | boolean | computed nightly |
| board_inactive | boolean | set when the role's board is disabled or removed (CRAWLER §8) |
| search_tsv | tsvector | maintained by trigger (a generated column can't read the company name): title (A), company (A), excerpt (C) |

Indexes:
- `status, first_seen_at desc`
- GIN on `search_tsv`
- `(family, level)`
- `company_id` via board

### `role_locations`
A role can list several locations.
| Column | Type | Notes |
|---|---|---|
| role_id | FK | |
| raw | text | as published |
| country | char(2) | `US`, `CA` |
| region | text | state/province code |
| city | text null | |
| county_fips | text null | US only |
| ca_hub | text null | `toronto`, `vancouver`, `montreal`, `ottawa`, `waterloo`, `calgary` |
| in_philly_metro | boolean | county in the Philly list |
| is_remote | boolean | |

### `role_observations`
| role_id | run_id | seen_at |
|---|---|---|

Pruned after 30 days. Used for lifecycle and debugging.

### `crawl_runs`, `board_runs`
Run metadata: started/finished, board counts, per-board `outcome` (`success_complete`, `success_truncated`, `failed`, `skipped`; only `success_complete` may close roles), roles opened/closed/updated, per-board HTTP status, error class, duration, items returned, `meta_total` when the ATS reports one.

## 2. Member data (private, protected by RLS)

### `members`
| Column | Type | Notes |
|---|---|---|
| user_id | uuid PK = auth.users.id | |
| display_name | text null | |
| role | text | `member`, `admin` |
| digest_frequency | text | `daily`, `weekly`, `off` (default `weekly`) |
| digest_last_sent_at | timestamptz null | |
| unsubscribe_token | uuid | for one-click unsubscribe |
| created_at | timestamptz | |

Created by a trigger on `auth.users` insert. Email lives only in `auth.users`.

### `saved_searches`
`id, user_id, name, filters jsonb, created_at`, at most 10 per user (enforced by a trigger).

### `api_tokens`
**After v1; not in the v1 migrations.** For MCP access (PRD §6.4). `id, user_id, name, token_prefix text (first 8 chars, for display), token_hash text unique (SHA-256), created_at, expires_at, last_used_at null, revoked_at null`. At most 5 active per user (trigger). The plaintext token is returned once by `create_api_token` and never stored.

There is deliberately **no** table for saved roles, application statuses, notes or hidden items: the portal holds no record of anyone's applications ([ADR-0007](../adr/0007-search-only-scope-and-mcp.md)).

### `digest_sends` / `digest_items`
`digest_sends(id, user_id, sent_at, role_count, provider_message_id)`; `digest_items(send_id, role_id)`.

## 3. Row-level security

| Table | Member (authenticated) | Admin | Service role (CI jobs) |
|---|---|---|---|
| companies, boards, roles, role_locations | SELECT where `status in ('active','open')` | SELECT all | ALL |
| role_observations, crawl_runs, board_runs | none | SELECT | ALL |
| members | SELECT/UPDATE own row (not `role`) | SELECT all, UPDATE `role` | ALL |
| saved_searches | ALL where `user_id = auth.uid()` | none (privacy by default) | ALL |
| api_tokens | SELECT own rows (never `token_hash`); create and revoke only through RPCs | none | ALL (the MCP function verifies tokens) |
| digest_sends, digest_items | SELECT own | SELECT aggregate counts only via view | ALL |

Anonymous (signed-out) users: no access to any table. The public API is closed.

RLS policies have automated tests (see [TEST_PLAN](TEST_PLAN.md)): a member can never read another member's rows, and an anonymous user can read nothing.

## 4. RPC functions

- `search_roles(filters jsonb, after_cursor text, page_size int default 50)` returns `{roles, total, next_cursor}`. Security invoker; refuses callers without a user. `total` comes with the first page only. Page size is capped at 100.
  - **Lists** (values are alternatives): `level`, `family`, `workplace`, `country`, `region`, `industry`, `company` (slug). `region` takes state and province codes, Canadian hubs, `philly` (worksite in the nine counties) and `philly_remote` (remote roles at Philadelphia-area employers). Country and region must hold for the same location.
  - **Other filters:** `q`, `pay_min`, `include_unknown_pay`, `posted_within_days`, `first_seen_since`, `hide_ghost`. All filters combine with AND. An unknown filter is an error, so a typo can't widen a search.
  - **Keywords:** every word must match. Words of three or more letters also match as prefixes; shorter ones match whole ("AI" doesn't find "air"). Title and company matches rank above description matches.
  - **Sort:** `newest` (by `listed_at`; the default), `relevance` (the default with `q`), `pay` (top of the band, no currency conversion).
  - `philly_remote` uses `companies.is_philly_curated` until headquarters are filled in; no company has one yet.
  - Roles on a disabled board, or at a paused company, disappear from search at once.
- `search_facets(filters jsonb)` returns how many open roles each option of `level`, `family`, `workplace` and `region` gives, as `{level: {senior: 12, …}, …}`. Same filters, errors and rights as `search_roles`, and it has to agree with it.
  - Each count uses every other filter and ignores its own. Options without roles are left out.
  - `region` uses the filter's own values, so a role in Philadelphia counts in both `PA` and `philly`, and a role with several places in each. Those counts don't add up to the total.
- `role_detail(role_id bigint)` returns one role. Security definer, because members can't read closed roles, so it checks for a `members` row itself.
  - **Open:** every field `search_roles` returns, with the same values, plus the excerpt, `apply_url`, `pay_source`, `last_seen_at`, `original_first_seen_at` and each location's `county_fips`.
  - **`pay_comparison`** on an open role: `{others, median}`, the median of the middle of the posted range at the other open roles of the same level that post pay in the same currency. A role that posts one amount counts with that amount. Null when this role posts no pay or fewer than 3 others do. Employers with many roles weigh more.
  - **Closed:** only `status`, `id`, `title`, `company`, `listed_at` and `closed_at`.
  - **Null** when there is no such role, its board is disabled or its company is paused, for admins too.
- `catalog_status()` returns `{last_crawl_at}`: when the last crawl with status `succeeded` finished, or null. Security definer with the same check; nothing else about crawls is visible to members.
- `company_trend(company_id bigint)` (P1)
- `admin_crawl_status()` returns crawl health for the admin page. Security definer; it refuses anyone whose `members` row doesn't say `admin`, so hiding the page isn't what protects it.
  - `last_crawl_at`: as in `catalog_status()`.
  - `runs`: the 14 latest crawls, newest first, each with its times, status, boards (total, read, partly read, failed, skipped) and roles opened and closed. The counts are 0 until a crawl finishes.
  - `platforms`: boards read, failed and skipped per job system in the last finished crawl.
  - `attention`: boards in use that failed the last time they were tried, or that none of the last three finished crawls could read (skipped boards don't count as failures). Each has its company, failures in a row, when it was last read, and the latest error. At most 100, worst first; `attention_total` is the full number.
  - `error` can quote the job site, so it is untrusted: show it as plain text.
- `create_api_token(name text, days int default 90)` returns the plaintext token once; `revoke_api_token(id bigint)`. Security definer, caller's own tokens only.
- *(After v1)* `mcp_search_roles(user_id uuid, filters jsonb, after_cursor text, page_size int)` and `mcp_saved_search_new_roles(user_id uuid, search_id bigint, since timestamptz)`: same logic as the member functions, callable **only** by the service role from the MCP Edge Function after it has verified the token. The second checks that the saved search belongs to `user_id`.

Crawler write path, callable **only** by the service role, which has no direct table grants: `start_run()` opens a run; `sync_registry(companies)` mirrors `data/companies.yaml` and returns the boards to crawl; `ingest_board(run, board, outcome, jobs, …)` applies one board read (upsert, misses, closures, reposts); `finalize_run(run, status, counts)` sets ghost flags, totals and applies retention. `roles.missed_runs` counts consecutive complete reads without the role.

## 5. Retention

| Data | Retention |
|---|---|
| Open roles | while open |
| Closed roles | 180 days, then deleted (trend aggregates kept in `company_weekly_stats`) |
| role_observations | 30 days |
| board_runs | 90 days |
| Member data (saved searches, digest history) | until the member is removed; deleted within 7 days of removal |
| API tokens | until revoked or expired, then deleted after 30 days; all revoked immediately when a member is removed |
| digest_items | 90 days |
