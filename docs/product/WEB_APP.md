# Web app requirements

| | |
|---|---|
| Status | **Draft for owner review.** Items marked "new" extend the [PRD](PRD.md) and aren't approved yet |
| Last updated | 2026-12-29 |
| Covers | The signed-in portal: search, map, role, company, saved searches, crawl status |
| Next | Owner decides §8, then we write the implementation plan |

The PRD says what v1 must do. This document says how the portal should work, what each screen needs from the back end, and in what order to build it.

## 1. What it is for

One person looking for a product role, on their own, most days, for a few minutes at a time. Everything follows from three visits:

1. **The daily check.** "What's new since I last looked?" Answered without touching a filter.
2. **The narrow search.** "Senior roles I can commute to, paying at least $175k." Set up once, then reused.
3. **The look at one role.** "Is this real, does it pay, where is it?" Answered before leaving for the employer's site.

Targets (proposed): the daily check takes under a minute; any role is at most two clicks from its official posting; a filter change shows results in under 1 s (PRD §7).

## 2. What the research says

Most of this evidence comes from shopping and travel sites, or from surveys run by companies that sell job tools. Treat it as direction, not proof.

| Finding | Source | What we do |
|---|---|---|
| 28% of shopping sites don't summarise the filters in use. People then forget them and think there are no matches. A bare count such as "Filter (3)" tested poorly. | [Baymard, applied filters](https://baymard.com/blog/how-to-design-applied-filters) | Every filter in use is a removable chip above the results, on phones too |
| Horizontal filter bars become troublesome beyond about 6 to 8 filter types, and hide match counts. | [Baymard, filter bars](https://baymard.com/blog/horizontal-filtering-sorting-design) | Filters sit in a sidebar, with a count beside each option |
| People pick several values in one filter; sites that allow only one force repeated searches. | [Baymard, multiple values](https://baymard.com/blog/allow-applying-of-multiple-filter-values) | Values within a filter are alternatives; separate filters must all match |
| On hotel sites that open on a list, 65% of people never used the map. 75% of Expedia users who narrowed on the map lost that when they went back to the list. | [Baymard, split view](https://baymard.com/blog/accommodations-split-view) | The map sits beside the list, and a click on it is an ordinary filter |
| 86% of recent US job seekers have met a posting they suspected wasn't real. 38% name stale listings as the main sign, 34% name repeated reposting. | [ResumeBuilder survey](https://www.resumebuilder.com/ghost-jobs/), August 2026, 1,011 people | Days open and reposts are prominent on every role, with the reason for any flag |
| Click targets need 24 by 24 px, focus must not be hidden behind sticky bars, and dragging needs an alternative. | [WCAG 2.2](https://www.w3.org/WAI/standards-guidelines/wcag/new-in-22/) | Requirements in §6 |

**Tolara Scout.** We looked at its public job board on 2026-12-28 for ideas only; no code or data is used (it has no licence). Its map and role pages are behind a sign-up form, so we didn't see them.

| Its idea | Decision |
|---|---|
| Panel of roles added and closed in the last 7 days | Adopt, counted from your last visit |
| Pay compared with roles at the same level | Adopt, as one plain sentence |
| Copy a link to the current view | Adopt (already implied by SRCH-2) |
| Metro presets (Bay Area, New York) | Adopt; we only filter by state today |
| Count of roles that aren't on the map | Adopt |
| Match score, role preparation | Leave out: PRD non-goal |
| "Hot" badges, emoji, headline statistics | Leave out: noise for a daily tool |

## 3. What the data can support today

Checked against the registry, the schema and [STATUS](../STATUS.md). These facts limit the design more than anything else.

| Fact | Consequence |
|---|---|
| About half the roles don't say remote, hybrid or on site | "Not stated" is a filter option. When a workplace filter hides such roles, the list says how many and offers to include them |
| About half post pay (roughly 1,150 of 2,500 expected) | "Pay not posted" is shown plainly. A pay filter includes those roles unless switched off |
| 101 of 754 companies have an industry; none has a size or headquarters | **An industry filter would hide most roles.** Hold it back until the registry is filled in (§8, question 2) |
| Locations are cities, without coordinates or street addresses | A map can show metro areas, not offices |
| `search_roles` returns one page and a total, no counts per option | Filter counts and map bubbles need new SQL functions |
| Members can't read closed roles | "What changed" and "this role has closed" need a function that returns just title, company and dates |

## 4. Screens

The mockups use made-up employers and roles. The owner has the interactive version; these images are the reference in the repo.

### 4.1 Search
![Search on a computer: filters, results and the selected role side by side](mockups/search-desktop.png)

Filters, results and the selected role are visible together, so reading ten roles never means going back and forth ten times.

### 4.2 Map
![Map view: the same results beside a map of the US and southern Canada, with Greater Philadelphia by county](mockups/map-desktop.png)

The map replaces the role panel; the list and filters stay. Greater Philadelphia gets nine county buttons laid out roughly as on the ground, because county is the unit that matters for commuting and a national map can't show it.

### 4.3 Phone
![Phone screens: results, filters, role and map](mockups/phone.png)

One thing at a time: results, then a full-screen role with "View posting" always in reach. Filters open as a full screen whose button says how many roles you'll get.

### 4.4 Supporting pages
- **Company:** open roles, 12-week trend, typical time to close.
- **Saved searches:** up to 10, new matches in each, digest frequency.
- **Crawl status** (admin): last run, boards that need attention, recent nights.

## 5. Functional requirements

P0 = needed for the beta · P1 = next · P2 = later.

| ID | Requirement | Priority | PRD |
|---|---|---|---|
| WEB-1 | Results list, newest first. Each row: title, company, place and workplace, pay or "Pay not posted", when it was listed, any flag | P0 | SRCH-1 |
| WEB-2 | Filters: place, workplace, level, pay floor, posted within, hide possible ghost jobs. Role type and company sit under "More filters" (not drawn yet) | P0 | SRCH-2 |
| WEB-3 | Removable chips for every filter in use, and "Clear all" | P0 | new |
| WEB-4 | Keyword search over title, company and description. Results update as you type, after a short pause | P0 | SRCH-3 |
| WEB-5 | The address holds the search, sort, view and open role. Back and Forward work. "Copy link" copies it | P0 | SRCH-2 |
| WEB-6 | Role panel on a computer, full screen on a phone: all fields, excerpt, days open, and a link to the employer's posting in a new tab | P0 | SRCH-4 |
| WEB-7 | Freshness: a days-open bar with the flag threshold (90 days, or 45 after a repost) and a sentence saying why a role is flagged | P0 | QUAL-1 to 5 |
| WEB-8 | Say how many matching roles were left out because the workplace isn't stated, with one click to include them | P0 | new |
| WEB-9 | Loading, no matches, nothing new, failed, closed role and late crawl each have their own message and next step | P0 | new |
| WEB-10 | "New since your last visit" switch and "New" label. The last visit is kept in this browser only | P0 | new |
| WEB-11 | More results load on request, 50 at a time, without losing your place | P0 | SRCH-1 |
| WEB-12 | A count beside each filter option, given the other filters | P1 | new |
| WEB-13 | Map beside the list: one bubble per metro area, nine Philadelphia counties, and a count of roles that aren't on it. A click filters the list | P1 | new |
| WEB-14 | "What changed": roles added and closed since your last visit | P1 | new |
| WEB-15 | Pay compared with open roles at the same level and currency, only when at least 3 post pay | P1 | new |
| WEB-16 | Roles you've opened are dimmed, in this browser only, and can be forgotten | P1 | new, §8 question 1 |
| WEB-17 | Save, rename, delete and run saved searches; set the digest to weekly, daily or off | P0 in M4 | ALRT-1 to 3 |
| WEB-18 | Company page | P1 | SRCH-5 |
| WEB-19 | Crawl status page | P0 | ADM-1 |
| WEB-20 | Light and dark themes, following the device | P1 | new |
| WEB-21 | Keyboard: `/` to search, up and down through results, Enter to open the posting | P2 | new |
| WEB-22 | Industry, company size and headquarters filters | Held | SRCH-2 (part), needs data |

**Not included**, as decided in the PRD and [ADR-0007](../adr/0007-search-only-scope-and-mcp.md): saved or hidden roles, application tracking, notes, match scores, résumé features.

## 6. Quality requirements

- **Speed:** results within 1 s and first load within 2.5 s on 4G (PRD §7). The map loads only when opened.
- **Accessibility:** WCAG 2.2 AA. Every map bubble is a labelled button, and everything the map does can also be done in the filters. 44 px targets on phones. Never colour alone.
- **Privacy:** no analytics on what a member looks at. Last visit and viewed roles never leave the browser.
- **Safety:** posting text is shown as plain text. Outside links use `rel="noopener noreferrer"`. The content security policy stays as strict as it is, so fonts are served from our own site.
- **Cost:** nothing here adds a paid service.
- **Screens:** 360 px and up. One panel below 900 px, three above.

**Design direction:** calm and plain. Light ground, one green accent, amber only for warnings, one typeface (Hanken Grotesk, open licence). No decorative statistics or badges. Text says what it means: "Pay not posted", not "N/A".

## 7. What the back end needs

| Need | For | Change |
|---|---|---|
| `role_detail(role_id)` | WEB-6, 9 | New function (already planned). Also answers for a closed role: title, company, dates |
| Metro areas | WEB-2, 13 | City-to-metro list in `packages/shared`, a `metro` column on `role_locations`, a `metro` filter in `search_roles` |
| County filter | WEB-13 | `search_roles` accepts a county; the column exists |
| `search_facets(filters)` | WEB-8, 12, 13 | New function: counts per level, workplace, metro and county, each ignoring its own filter |
| `recent_changes(since)` | WEB-14 | New function returning closed roles' title, company and dates |
| Pay comparison | WEB-15 | Part of `role_detail` |

**Map approach (proposed):** draw state and province outlines ourselves from public-domain boundary data and place bubbles at metro centres. Street-map tiles would add a large library, tile hosting and a looser security policy, to show detail our city-level data doesn't have.

**Testing:** SQL tests for each function, component tests for the address and the filters, and a Playwright run with an accessibility check on sign-in, search, filter and role ([TEST_PLAN](../engineering/TEST_PLAN.md)).

## 8. Decisions for the owner

1. **Viewed roles.** WEB-16 remembers opened roles in the browser, never on our servers. ADR-0007 rules out storing "hidden items" and statuses. Proposed: allow it, because nothing reaches the server.
2. **Industry filter.** SRCH-2 lists it as P0. Proposed: hold it until most companies have an industry, and treat filling in the registry as its own task.
3. **Map timing.** It isn't in the PRD. Proposed: P1, straight after the beta list, because it needs metro areas and counts first.
4. **Default view.** Proposed: all roles, newest first, with "New since" one click away, rather than reopening the last search.

## 9. Proposed build order

Input for the implementation plan, not the plan itself. Each slice ships on its own.

1. **Frame:** router, theme, header, sign-in restyled to match.
2. **List:** results, keywords, filters, chips, address, paging, every state in WEB-9.
3. **Role:** `role_detail`, role panel, phone screen, freshness bar. **The beta can start here.**
4. **Crawl status.**
5. **Saved searches and digest** (M4).
6. **Counts and metro areas**, then **the map**.
7. **What changed**, pay comparison, company page.
