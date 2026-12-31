# Status and next steps

Last updated 2026-12-31. This is the handoff between work sessions: read it first, and update it in the same PR as the work.

## Where things stand
- **Crawler (M0, M2 core): live.** `crawl.yml` runs nightly at 06:23 UTC (GitHub often starts it hours late). The first full crawl, on 2026-12-28, read 735 of 759 boards in full and found 2,344 open roles.
- **Companies (M1):** 754 in `data/companies.yaml`.
- **Web app (M3): in progress.** Sign-in is live. Signed-in members can search, filter and open roles, and an admin can see how the nightly crawl is doing. The beta check passes locally; what it couldn't cover is listed below. Every merge to `main` redeploys the site.

### M3 progress
- [x] **Search function** `search_roles` ([DATA_MODEL §4](engineering/DATA_MODEL.md)): filters, keywords, sorting, paging. In production and called by the site. 50 to 120 ms on 30,000 synthetic roles.
- [x] **Role rules checked against real postings:** 6,296 titles, on 2026-12-28. The fixes apply from the first crawl after that.
- [x] **Sign-in:** live since 2026-12-28. Invite-only magic link, sign-out, clear messages for people without an invite, with an unopened invite or with a dead link (AUTH-1, AUTH-2). Every case was tested by hand against a local Supabase. On the live site, the owner's invite email arrived and its link worked, and an address without an invite was refused.
- [x] **Frame** ([plan](engineering/WEB_PLAN.md) step 1): router, light and dark themes, header, account page with sign-out, restyled sign-in. A sign-in link asked for from an address with filters was followed against a local Supabase and kept the filters.
- [x] **Results list** (plan step 3): keyword search, sort, 50 at a time, "New since your last visit", and messages for loading, no matches, nothing new and failures. Tried on 2,500 made-up roles in a local database. **Still to do:** time the first searches on the live site and note them here.
- [x] **Filters** (plan step 4), with the Philadelphia view (SRCH-1 to SRCH-3): sidebar on a computer, their own screen on a phone, a removable chip for each, and the number of roles left out because they don't state a workplace. Tried on 1,200 made-up roles in a local database, at 360 px, phone and computer sizes, in both themes.
- [x] **Late-crawl message** (plan step 2): the list says when roles were last updated once that is more than 36 hours ago.
- [x] **Role panel** (plan step 5, SRCH-4, QUAL-1 to 5): beside the list on a computer, a full screen on a phone. Every field, days open against the flag threshold, the reason for a flag, an excerpt, "Copy link" and the link to the employer's posting. Closed and unknown roles say so. Tried on 70 made-up roles in a local database at 360, 900, 1200 and 1440 px.
- [x] **Crawl status page** (plan step 6, ADM-1): at `/admin`, linked from an admin's account page. Last run, boards that need attention, recent nights. The database refuses members and signed-out visitors. Tried with made-up data in a local database as an admin and as a member, at 360 and 1200 px.
- [x] **Beta check** (plan step 7): 62 browser tests on the built site with a local Supabase, at a computer's and a phone's size. They cover the P0 stories AUTH-1, AUTH-2, AUTH-4, SRCH-1 to SRCH-4 and SRCH-8, and check every screen with axe in both themes. Lighthouse on the list page, as a phone on slow 4G with nothing cached: performance 97, accessibility 100 (target: 85).
- [x] **Redesign** (plan step 7b, WEB-23): white or near-black ground, hairlines, Geist, a workplace band with counts, pay drawn on one scale with a slider, a days-open ring, and a switch between Colour and Mono. Both follow the device's light or dark setting. Looked at with made-up roles in all four combinations from 320 to 1920 px, on a production build with the real security headers, in Chrome only. Three panels now need 1160 px instead of 900.
- [x] **Option counts and pay comparison** (plan step 11 and part of 13, WEB-12 and 15): a number beside each level, role type and place, from one `search_facets` call that also feeds the workplace band. In a role, its pay against the median of the same level and currency. `search_facets` took 40 to 90 ms on 30,000 synthetic roles, where its counts agreed with `search_roles`. Not timed on live data. The images in WEB_APP.md are from before this.

- [x] **First load:** as a phone on slow 4G with nothing cached, the list's largest item appears after 2.6 s, down from 2.9; the script is 156 KB compressed, down from 184. The PRD's target is 2.5 s. The local database doesn't compress its answers; with compression added it was 2.3 s, and Cloudflare compresses other answers of the live project, so the live site should meet the target. Not measured there. What changed: only the parts of Supabase the site uses (`supabase.ts`), and an early connection to the database and an early font (`vite.config.ts`). Loading the account and crawl status pages on demand was tried and saved 1 KB, so it was left out.

### AI apps (MCP)
Built on 2026-12-30, ahead of the original plan, at the owner's request ([ADR-0009](adr/0009-mcp-oauth-on-cloudflare.md)). A member adds one address to Claude, ChatGPT or another AI app, signs in and approves. The app can search, count and read roles, read an employer's full posting and look up companies, and nothing else.
- **On** since 2026-12-30: the owner turned on Supabase's OAuth server ([OPERATIONS](engineering/OPERATIONS.md#ai-apps-mcp)).
- **Tested** against a local Supabase, with the built server in Cloudflare's own runtime and the official MCP client: connecting, refusing, every tool, disconnecting, and using the app's token directly on the database.
- **Claude works on the live site** (2026-12-30): connected as a custom connector, signed in and approved. `search_roles` with paging, `count_roles`, `get_role` and `find_companies` all answered with live data.
- **Full postings** (`get_posting`, [ADR-0010](adr/0010-read-full-postings-on-request.md)): one real posting each was read from Greenhouse, Lever, Ashby, Oracle, Rippling and BambooHR, and Ashby also through Cloudflare's runtime on a computer. Three Workday employers were asked: Omnissa answers with a bot challenge, which we respect; Expedia and Capital One answered the same requests made by hand. **Still to do:** try it on the live site, where requests come from Cloudflare's addresses.
- **Not tested:** ChatGPT and other AI apps.
- **Hardened after the review of 2026-12-30:** a limit per caller's address before any token is checked, a limit per member on full postings, no following a job site to another address, a 2 MB cap on what is read, and robots.txt kept for an hour. Not tried on the live site.

### Sign-in and headers, after the review of 2026-12-30
- The sign-in page answers the same way for a member, an unopened invite and a stranger. Someone calling Supabase directly with the public key can still tell them apart; closing that needs a server in between.
- The site's headers are written at build time, name our Supabase project only, and add HSTS. Every browser test now runs under them. Check the live site's headers after the first deploy: a wrong project address there would stop every search.

**Not covered by the beta check**, so still to do on the live site, by the owner:
- Time the first searches (SRCH-2 asks for under 1 second). The local database is much smaller and has no network in between.
- Ask for a sign-in link as an existing member, and stay signed in over the coming weeks (AUTH-2 promises 30 days).
- Use the site on a real iPhone: the tests only use Chrome. Drag the pay slider there. Try VoiceOver on the list, the filters and a role.

## Plan and tracking
Decided by the owner on 2026-12-30 and 31; the full text is in the [Roadmap](product/ROADMAP.md#releases).

| Release | Target | What | Open work |
|---|---|---|---|
| Beta (0.9) | 2027-01-04 | Search only, 3 to 5 invited PMs | [milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/2) |
| 1.0 | 2027-01-18 | Up to 10 members. Needs the beta exit checks, the labelled title set, correct bank levels and the "Canada, remote" filter | [milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/3) |
| 1.1 | 2027-02-15 | Saved searches and email digests (ALRT-1 to 4); the rest of the invite list | [milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/4) |
| 1.2 | 2027-03-15 | More large employers | [milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/5) |
| 1.3 | 2027-04-12 | Metro areas, workplace and pay from the text | [milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/6) |
| 1.4 | 2027-05-10 | Company pages, AI-app guides | [milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/7) |
| Backlog | none | Minor review findings, decisions waiting for the owner, ideas | [milestone](https://github.com/alexmakus/atlas-pm-job-radar/milestone/1) |

- **GitHub issues are the tracker.** This file is the hand-over note. When you finish or find work, close or open the issue, and keep here only what the next session must know.
- **Next, in order:** the owner's approval gate on 2026-12-31 ([#61](https://github.com/alexmakus/atlas-pm-job-radar/issues/61)), the live-site checks (#60), rotating the keys (#62), inviting the beta members (#63). In parallel, agents start the 1.0 work that takes longest: the title set (#64) with the bank levels (#88), the "Canada, remote" filter (#87, needs a migration) and the waiting Workday employers in small batches from GitHub (#65).
- **Employer counts don't hold up 1.0** (owner, 2026-12-31): keep adding, ship with what we have. On 2026-12-30: 754 companies, 28 Philadelphia employers, 16 Vancouver employers (goal 25). Report the three numbers here after each scan.
- **For beta members:** the [beta guide](BETA.md), the issue forms and [SECURITY.md](../SECURITY.md). GitHub's private vulnerability reporting is on since 2026-12-30.
- Still open from the review, as issues: findings 22 to 27 (#74 to #79) and five decisions for the owner (#81 to #85).

## Check after the next nightly crawl
Expect about 2,500 open roles and about 34 at VP level. Many more should have pay than the 1,150 expected before: since 2026-12-30 the crawler reads Ashby's salary field. On 61 of the 336 Ashby boards, roles with pay went from 26 to 91 of 130. Note the new total here. Roles that the new rules exclude close only after two complete crawls have missed them.

### Crawl safety, from the review of 2026-12-30
- A listed role whose location lookup answers with nothing is no longer dropped as if it were gone, Workday ids can't come from "2 Locations", and a repeated row no longer stands in for a missed job.
- The run now fails, and says why, when under 80% of all boards were read (skipped ones count), a board couldn't be stored, or more than 20% of the open roles closed in one night. It writes its counts for the workflow to put in an issue.
- **Waits for the database change:** naming boards that suddenly show none or under half of their open roles needs `open_roles` from `sync_registry`, and holding their absences happens in `ingest_board`. Until that migration merges, an empty answer from Lever or Workday two nights running still closes a board's roles.
- The iCIMS "no results" wording was written from memory, not checked on a live board; no iCIMS board is in the registry yet.

## For the search page
- About half the roles don't say whether they are remote, hybrid or onsite in a field we read (mostly Greenhouse and Oracle boards). The list says how many of these a workplace filter leaves out. The numbers beside the filters take one `search_facets` call after each new search.
- Few roles have pay on some job systems. A pay filter keeps those unless the member turns that off.

## For the owner, from the review of 2026-12-30
These need the owner's GitHub account; the steps are in [OPERATIONS §6 to §8](engineering/OPERATIONS.md).
- **Backups are live** (2026-12-30): the passphrase is set and two backups by hand succeeded. Still to do: rehearse a restore on a hosted throwaway project; so far it was rehearsed on a local database only.
- **Production keys are no longer readable from branches** (2026-12-30): they live in the `production` environment, limited to `main`, and the repository-level copies are deleted. Still to do: rotate the service key, and the database password if it wasn't reset that day, because the old values were readable from branches before.
- **Nothing makes a person look at a PR before it merges.** `CODEOWNERS` is in place but GitHub can't enforce it while agents and the owner share one account. The owner starts on this on 2026-12-31 (#61).
- Not run on GitHub yet: the backup, the failure issues (crawl, migration, backup, weekly audit), the two-job company scan and the migration dry run.

## Known gaps
- **Capital One** (about 245 PM roles): only 25 get their full office list each night; the rest show the main office, so some Wilmington and Philadelphia roles are missing from the Philadelphia view. Fix: look up a different 25 each night and have `ingest_board` keep locations found on earlier nights (needs a migration).
- **Workday** refuses many requests from GitHub's servers. The first two full crawls skipped 18 and 19 of its 36 boards. Since 2026-12-29 the crawl tries throttled boards once more at the end; after the next crawl, check "Not reached" for Workday on the crawl status page. 114 employers (121 boards) wait in `data/seeds/boards.csv`. Next: rerun that scan from GitHub in small batches (#65). Only if that fails, ask the owner about running it from another computer (#82).
- **No readers yet** for Phenom and SAP SuccessFactors (about 29 employers, many in the Philadelphia area).
- **Old Supabase keys stop working in early 2027.** The site already uses the new publishable key. Check that the GitHub secret `SUPABASE_SERVICE_ROLE_KEY` holds a new secret key (`sb_secret_...`), not an old one (`eyJ...`), or the nightly crawl will fail. The crawler accepts both.
- **Labelled title set** and its CI gate ([TEST_PLAN §3](engineering/TEST_PLAN.md)) don't exist yet. Required for 1.0 (#64).
- **Cities** are only recognised in Greater Philadelphia. Elsewhere `role_locations` has the state and the raw text. Plan step 10 adds metro areas.
- **Industry** is filled in for 101 of 754 companies, so an industry filter would hide most roles.
- **Headquarters** aren't filled in for any company, so `philly_remote` relies on the hand-curated flag.
- Dependabot PR #14 (Supabase CLI action, a major version) is open and needs a look by a person. TypeScript 7 is no longer proposed.
- **Keyword search sees the start of a posting only:** the crawler keeps the first 700 characters, which often stop before the requirements.
- **"New" can include old postings:** a role counts as first seen on the day we first manage to read it. On 2026-12-29 that was 219 Capital One roles at once, after the location fix of the evening before. Adding a company does the same. `posted_within_days` leaves them out.
- **AI apps:** no tools for saved searches yet (MCP-4); they need plan step 8 first. For up to an hour after disconnecting, an app could still search the catalog on the database directly ([ADR-0009](adr/0009-mcp-oauth-on-cloudflare.md)).

## Working notes
- A PR merges only when all three jobs in `ci.yml` pass: lint and unit tests, database tests, browser tests. The rule on `main` goes by the jobs' names, so change it there too when renaming one.
- `main` only takes branches that are up to date. After one PR merges, update the next one and let CI rerun.
- The Supabase CLI version is fixed in `ci.yml` (twice) and `db-migrate.yml`. Dependabot doesn't update it, so raise both by hand, together.
- Turn on auto-merge right after opening a PR (`gh pr merge --auto --squash`). GitHub refuses it once the checks have passed; then merge normally.
- Merging a `[migration]` PR changes the production database. Don't turn on auto-merge for it: say so to the owner and merge after his OK.
- Crawls and scans start by hand from `main` only: `gh workflow run crawl.yml`, and `gh workflow run discovery.yml -f mode=full|seeds|pending`. Pushing a `crawl/` or `scan/` branch no longer starts anything.
- The production service role has no table grants. Crawler writes go through SQL functions only.
- Cloud sessions can't reach job sites or download GitHub artifacts. A session on the owner's computer can.
- **Database rules since the review of 2026-12-30** (migration `20261230000005`): a board read counts once per run, however often the crawler sends it. A complete read that lacks more than half of a board's open roles (boards with 3 or more) is not believed for three nights in a row, so such roles close on the fifth night at the earliest. A token without a `members` row reads nothing. A takedown (`status: excluded`) closes the company's roles at the next crawl; they are deleted 180 days later, not at once.
- New tables and functions are closed to signed-out visitors by default, and `sql-tests/privileges.test.sql` fails when one is open. A helper function in a SQL test that runs as another role needs its own `grant execute`.
