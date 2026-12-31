# Web app implementation plan

| | |
|---|---|
| Status | Accepted scope ([WEB_APP](../product/WEB_APP.md)); update the checkboxes as steps land |
| Last updated | 2026-12-29 |
| Beta target | 2027-01-04, with steps 1 to 7 |

Each step is one pull request that can ship on its own. The site deploys on every merge, so an unfinished feature must not be reachable from a finished page.

## 1. Choices that apply throughout

| Topic | Choice |
|---|---|
| Libraries | As in [ARCHITECTURE §2](ARCHITECTURE.md): TanStack Router and Query, Tailwind. Supabase's `auth-js` and `postgrest-js`, not the whole `supabase-js`, which adds 28 KB to the first load for parts we don't use. Nothing else without a reason in the PR |
| Addresses | `/` for the list and `/roles/:id` for the same layout with a role open. Filters, sort and view are in the query string on both, for example `/roles/123?where=philly&level=senior,director&pay=175000` |
| Bad addresses | Unknown or invalid values are dropped, never passed on: `search_roles` rejects filters it doesn't know |
| Sign-in | The Supabase client must read the sign-in link's `#` part before the router starts, or the link stops working. So the router is created only once someone is signed in; the sign-in page sits outside it |
| Server data | One module, `apps/web/src/api.ts`, makes every database call and checks the shape of the answer |
| Filter names | Defined once in `packages/shared` and used by the address, the chips, saved searches and later the digest |
| Look | Colours are theme tokens in `apps/web/src/styles.css`, in two schemes (Colour and Mono), each light and dark. The device decides light or dark; `scheme.ts` puts the member's scheme on `<html data-scheme>` before the first render. Components only use token names and never ask which scheme is on. A test checks the contrast in all four. Font files served from our own site, so the content security policy doesn't change |
| Database changes | Forward-only, additive, with SQL tests, and merged **before** the page that uses them. Each one changes production on merge, so tell the owner first |

## 2. Beta (M3)

- [x] **1. Frame.** Router, theme, font, header, and the sign-in page in the new look. Move the signed-in part out of `App.tsx`.
  *Done when:* a sign-in link requested from an address with filters returns there, signed in; existing sign-in tests pass; both themes meet AA contrast.
- [x] **2. Database: role details `[migration]`.** `role_detail(role_id)` returns an open role in full, and only title, company and dates for a closed one. It runs with raised rights, because members can't read closed roles, so it checks for a signed-in member itself. `catalog_status()` returns when the last crawl finished, for the "crawl is late" message.
  *Done when:* SQL tests cover open, closed, unknown, disabled board, paused company and signed out; the results list says when the last crawl is late.
  The list calls the crawl late 36 hours after the last successful one finished. The nightly run can start up to 11 hours late, so a shorter limit would give false alarms. If the time can't be read, the list says nothing.
- [x] **3. Results list** (WEB-1, 4, 5, 9, 10, 11). Rows, keyword search, sort, "Load more", every message in WEB-9 that applies to the list, "New since your last visit". Computer and phone.
  *Done when:* Back, Forward and reload restore the same list; the first real run of `search_roles` on production data is timed and recorded in STATUS.
- [x] **4. Filters** (WEB-2, 3, 8). Sidebar, chips, phone filter screen. "More filters" holds role type and company.
  *Done when:* every filter survives a reload; choosing "Hybrid" says how many matching roles don't state a workplace.
- [x] **5. Role panel** (WEB-6, 7). Panel on a computer, full screen on a phone, freshness bar, link to the posting, closed-role message.
  *Done when:* a role link opens directly on both sizes; an undated role says so; posting text containing HTML shows as text.
  A role opened from the list keeps its search in the address, and the filters can change beside it. The company's name isn't a link until step 14; the panel links to the company's open roles instead.
- [x] **6. Crawl status `[migration]`** (WEB-19). `admin_crawl_status()` and the admin page.
  *Done when:* a member gets a refusal from the database, not just a hidden link.
  At `/admin`, linked from an admin's account page. To anyone else the address looks like an unknown one. It calls the crawl late after the same 36 hours as the list.
- [x] **7. Beta check.** Playwright against a local Supabase: sign in, search, filter, open a role, with an accessibility check on each screen. Lighthouse on the list page.
  *Done when:* M3 exit criteria in the [ROADMAP](../product/ROADMAP.md) are met, or the misses are listed in STATUS.
  The tests are in `apps/web/e2e` and run the built site in Chrome, at a computer's and a phone's size. axe can't judge everything: a try with a real phone and a screen reader is still to do.

- [x] **7b. Redesign** (WEB-2, 7, 23). The look in [WEB_APP §6](../product/WEB_APP.md#6-quality-requirements), with the workplace band, the pay scale and slider, the days-open ring and the Colour and Mono schemes. No database change.
  *Done when:* every screen passes axe in all four combinations, and nothing is cut off from 320 to 1920 px.

Order: 1 and 2 can go in either order. 3 needs 1; 4 needs 3; 5 needs 2 and 3; 6 needs 1.

### Rules settled here
- **Last visit:** a new visit starts after 4 hours without activity. "New" means `first_seen_at` later than the end of the previous visit. On a first visit there is no "New" label or switch.
- **Counts (WEB-2, 8, 12):** one `search_facets` call gives the numbers for the workplace band, levels, role types and places. It starts once the list has loaded, and every change of filter asks again. Changing only the sort doesn't. Companies have no counts. If the call fails, the filters work without numbers.
- **Pay comparison (WEB-15):** the middle of the role's range against the median of the others. Under $2,500 either way counts as "about the same". A role without pay isn't compared.
- **Places in the beta:** Greater Philadelphia, Philadelphia employers (remote), states, provinces and Canadian hubs, which is what the database can filter today. "New York" therefore means the state. Metro areas such as "Bay Area" arrive in step 10, so the beta differs from the mockups here.
- **Pay:** a pay filter includes roles without pay unless the member turns that off. Amounts are in the posting's own currency, and the filter says so. The floors run from $100k to $325k in steps of $25k, so that every stop of the slider is one of them. The search follows 300 ms after the slider rests: one drag or a few key presses are one search and one step in the browser's history.
- **Filters in the address:** `where`, `workplace`, `level`, `type`, `company`, `pay`, `nopay=hide`, `posted` (days) and `ghosts=hide`. Lists are separated by commas. "Clear all" keeps the keywords, the sort and the "New" switch.
- **Phone filter screen:** changes apply at once, so its button can show the number of roles. It is one step in the browser's history: Back closes it and undoes what was changed in it; the cross, the button and Escape keep the changes.

## 3. Saved searches and digest (release 1.1)

- [ ] **8. Saved searches** (WEB-17). Save, rename, delete, run, digest frequency. The table, its limit of 10 and its access rules already exist.
- [ ] **9. Digest email** (ALRT-2 to 4). Needs its own short design first. One open point: one-click unsubscribe must accept a request from the mail provider, which a static site can't do, so it needs a small Supabase Edge Function (free tier). [ARCHITECTURE](ARCHITECTURE.md) doesn't have it yet.

## 4. Map and extras

- [ ] **10. Metro areas `[migration]`.** Today the parser names a city only inside Greater Philadelphia; elsewhere we keep the state and the employer's raw text. Add `packages/shared/src/metros.ts` (about 25 metros, their place names and a centre point), have the crawler set a new `role_locations.metro`, and accept `metro` and `county` in `search_roles`.
  *Done when:* at least 90% of non-remote locations that name a place are assigned correctly in a hand-checked sample of 200 from a review file, which stays out of git. The column fills at the next nightly crawl, so check production the day after merging.
- [x] **11. Option counts `[migration]`** (WEB-12). `search_facets(filters)`: counts by level, role type, workplace and place, each ignoring its own filter. It must agree with `search_roles`, so the SQL tests compare the two. Step 10 adds metro and county to it.
  *Done when:* under 500 ms on 30,000 synthetic roles.
- [ ] **12. Map** (WEB-13). State and province outlines from public-domain data, converted once by a script into a small committed file. No map library. Loaded only when opened. Nine county buttons and the "not on the map" count.
  *Done when:* everything works by keyboard, and the map adds nothing to the first page load.
- [ ] **13. What changed and pay comparison `[migration]`** (WEB-14, 15, 16). `recent_changes(since)`, limited to 30 days, and the comparison added to `role_detail` (done). Dimming of viewed roles.
- [ ] **14. Company page** (WEB-18). Open roles can ship at any time. The 12-week trend can't be complete before late March 2027, because the first full crawl was on 2026-12-28. Until then, show the weeks we have.

**Held:** the industry filter (WEB-22), until most companies have an industry. Filling that in is a registry task of its own.

## 5. Risks

| Risk | What we do |
|---|---|
| `search_roles` has never run on production data | Time it in step 3, before building filters on it |
| The beta date is close and includes a holiday | Steps 1 to 5 are the least a member can use. Step 6 slips first: crawl results are also in the job log. The accessibility check in step 7 doesn't slip |
| A database change merges before its page, or the reverse | Additive changes only, always merged first |
| Pages open during a deploy ask for files that no longer exist | On a failed page load, offer a reload |
| Metro matching gets places wrong | Unmatched places keep their state and count as "not on the map". Never guess |
