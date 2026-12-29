# Status and next steps

Last updated 2026-12-28. This is the handoff between work sessions: read it first, and update it in the same PR as the work.

## Where things stand
- **Crawler (M0, M2 core): live.** `crawl.yml` runs nightly at 06:23 UTC (GitHub often starts it hours late). The first full crawl, on 2026-12-28, read 735 of 759 boards in full and found 2,344 open roles.
- **Companies (M1):** 754 in `data/companies.yaml`.
- **Web app (M3): in progress.** The site still shows a placeholder page. Every merge to `main` redeploys it.

### M3 progress
- [x] **Search function** `search_roles` ([DATA_MODEL §4](engineering/DATA_MODEL.md)): filters, keywords, sorting, paging. In production, but not yet called by the site or tried on production data. 50 to 120 ms on 30,000 synthetic roles.
- [x] **Role rules checked against real postings:** 6,296 titles, on 2026-12-28. The fixes apply from the first crawl after that.
- [ ] **Sign-in:** invite-only magic link, sign-out, a clear message for people without an invite (AUTH-1, AUTH-2).
- [ ] **Search page:** list, filters, Philadelphia view, shareable URLs, phone layout (SRCH-1 to SRCH-3).
- [ ] **Role page:** details, quality badges, link to the employer's posting (SRCH-4). Needs a `role_detail` function.
- [ ] **Admin status page:** crawl health.

The beta target is 2027-01-04. A search-only beta is realistic; digests (M4) can follow.

## Next: sign-in
1. Add `@supabase/supabase-js` to `apps/web`, reading `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. The build must still pass when they are missing.
2. Build and test it against a local Supabase, not production ([LOCAL_SETUP](engineering/LOCAL_SETUP.md)).
3. Before it works on the live site, the owner has to do these (give exact steps when the code is ready):
   - Set the two variables above as Cloudflare **build** variables. Both are public values. Take the project ID from the Supabase dashboard address, not from the GitHub secret `SUPABASE_URL`, which holds a wrong one.
   - Set the Site URL and redirect URLs in Supabase Auth to the live site.
   - Invite himself, then make that member an admin ([OPERATIONS §3](engineering/OPERATIONS.md)).
4. Test with the owner: self sign-up is off, and Resend delivers the sign-in emails. Both are set up but untested.

## Check after the next nightly crawl
Expect about 2,500 open roles, about 1,150 with pay and about 34 at VP level. Roles that the new rules exclude close only after two complete crawls have missed them.

## For the search page
- About half the roles don't say whether they are remote, hybrid or onsite in a field we read (mostly Greenhouse and Oracle boards). Show "not stated", and don't let a workplace filter hide these without saying so.
- Few roles have pay on some job systems. `search_roles` has `include_unknown_pay` for that.
- `philly_remote` (remote roles at local employers) is a separate `region` value, so it can be shown as its own group.

## Known gaps
- **Capital One** (about 245 PM roles): only 25 get their full office list each night; the rest show the main office, so some Wilmington and Philadelphia roles are missing from the Philadelphia view. Fix: look up a different 25 each night and have `ingest_board` keep locations found on earlier nights (needs a migration).
- **Workday** refuses most requests from GitHub's servers. About 120 employers wait in `data/seeds/boards.csv`. Idea to test: run that scan from the owner's computer, within the crawling policy.
- **No readers yet** for Phenom and SAP SuccessFactors (about 29 employers, many in the Philadelphia area).
- **Labelled title set** and its CI gate ([TEST_PLAN §3](engineering/TEST_PLAN.md)) don't exist yet.
- **Headquarters** aren't filled in for any company, so `philly_remote` relies on the hand-curated flag.
- Dependabot PRs #14 and #28 are open; #28 fails CI.
- MCP access waits until after the beta ([ADR-0007](adr/0007-search-only-scope-and-mcp.md)).

## Working notes
- `main` only takes branches that are up to date. After one PR merges, update the next one and let CI rerun.
- Turn on auto-merge right after opening a PR (`gh pr merge --auto --squash`). GitHub refuses it once the checks have passed; then merge normally.
- Merging a `[migration]` PR changes the production database. Say so to the owner first.
- Pushing a branch starts these runs: `crawl/<name>` a crawl, `scan/seeds-<name>` or `scan/pending-<name>` a company scan.
- The production service role has no table grants. Crawler writes go through SQL functions only.
- Cloud sessions can't reach job sites or download GitHub artifacts. A session on the owner's computer can.
