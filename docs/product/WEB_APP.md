# Web app requirements

| | |
|---|---|
| Status | Accepted by the owner on 2026-12-29. Items marked "new" extend the [PRD](PRD.md) |
| Last updated | 2026-12-30 (WEB-24) |
| Covers | The signed-in portal: search, map, role, company, saved searches, crawl status |
| Next | Build it: [implementation plan](../engineering/WEB_PLAN.md) |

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
| 101 of 754 companies have an industry; none has a size or headquarters | **An industry filter would hide most roles.** Held back until the registry is filled in (§8) |
| Outside Greater Philadelphia we store the state and the employer's raw text, not a city. There are no coordinates or street addresses | A map can show metro areas, not offices, and only once we match places to metros. The beta filters by state |
| `search_roles` returns one page and a total, no counts per option | Filter counts come from `search_facets`; map bubbles need metros added to it |
| Members can't read closed roles | "What changed" and "this role has closed" need a function that returns just title, company and dates |

## 4. Screens

The images show made-up employers and roles. Search and phone are the site as built on 2026-12-29, after the redesign. The map isn't built; its image is an older mockup, right about the layout but not the look.

### 4.1 Search
![Search on a computer: filters, a workplace band and pay scale over the results, and the selected role side by side](mockups/search-desktop.png)

Filters, results and the selected role are visible together, so reading ten roles never means going back and forth ten times.

- **Workplace band:** one button per workplace with its number of roles, as wide as its share. It is the workplace filter. Once some are chosen, the others go neutral.
- **Pay:** each row draws the posted range on one scale from $75k to $325k. The slider above it sets the lowest pay and draws a line through the rows. A bar with a square end goes on beyond the scale. A single posted amount is a dot. Canadian pay is outlined and written with "CA$".
- **Days open:** a ring that is full on the day a role is flagged.

### 4.2 Map
![Map view: the same results beside a map of the US and southern Canada, with Greater Philadelphia by county](mockups/map-desktop.png)

The map replaces the role panel; the list and filters stay. Greater Philadelphia gets nine county buttons laid out roughly as on the ground, because county is the unit that matters for commuting and a national map can't show it.

### 4.3 Phone
![Phone screens: results, filters and a role in Colour, and results in Mono, dark](mockups/phone.png)

One thing at a time: results, then a full-screen role with "View posting" always in reach. Below 1160 px every screen works like this. Filters open as a full screen whose button says how many roles you'll get.

### 4.4 Supporting pages
- **Company:** open roles, 12-week trend, typical time to close.
- **Saved searches:** up to 10, new matches in each, digest frequency.
- **Crawl status** (admin): last run, with results by job system, boards that need attention, recent nights. Linked from an admin's account page; members don't see the link or the page.

## 5. Functional requirements

P0 = needed for the beta · P1 = next · P2 = later.

| ID | Requirement | Priority | PRD |
|---|---|---|---|
| WEB-1 | Results list, newest first. Each row: title, company, place and workplace, pay or "Pay not posted", when it was listed, any flag | P0 | SRCH-1 |
| WEB-2 | Filters: place, workplace, level, pay floor, posted within, hide possible ghost jobs. Workplace is a band above the list, with a count for each. The pay floor is a slider on the list's pay scale. Role type and company sit under "More filters" | P0 | SRCH-2 |
| WEB-3 | Removable chips for every filter in use, and "Clear all" | P0 | new |
| WEB-4 | Keyword search over title, company and description. Results update as you type, after a short pause | P0 | SRCH-3 |
| WEB-5 | The address holds the search, sort, view and open role. Back and Forward work. "Copy link" copies it | P0 | SRCH-2 |
| WEB-6 | Role panel on a computer, full screen on a phone: all fields, excerpt, days open, and a link to the employer's posting in a new tab | P0 | SRCH-4 |
| WEB-7 | Freshness: a days-open ring that fills up to the flag threshold (90 days, or 45 after a repost) and a sentence saying why a role is flagged | P0 | QUAL-1 to 5 |
| WEB-8 | Say how many matching roles were left out because the workplace isn't stated, with one click to include them | P0 | new |
| WEB-9 | Loading, no matches, nothing new, failed, closed role and late crawl each have their own message and next step | P0 | new |
| WEB-10 | "New since your last visit" switch and "New" label. The last visit is kept in this browser only | P0 | new |
| WEB-11 | More results load on request, 50 at a time, without losing your place | P0 | SRCH-1 |
| WEB-12 | A count beside each workplace, level, role type and place, given the other filters. Zero is shown, not hidden | P1 | new |
| WEB-13 | Map beside the list: one bubble per metro area, nine Philadelphia counties, and a count of roles that aren't on it. A click filters the list | P1 | new |
| WEB-14 | "What changed": roles added and closed since your last visit | P1 | new |
| WEB-15 | Pay compared with other open roles at the same level and currency, only when at least 3 of them post pay: a sentence, and a dashed line on the pay scale at their median | P1 | new |
| WEB-16 | Roles you've opened are dimmed, in this browser only, and can be forgotten ([ADR-0008](../adr/0008-viewing-history-in-browser.md)) | P1 | new |
| WEB-17 | Save, rename, delete and run saved searches; set the digest to weekly, daily or off | P0 in 1.1 | ALRT-1 to 3 |
| WEB-18 | Company page | P1 | SRCH-5 |
| WEB-19 | Crawl status page | P0 | ADM-1 |
| WEB-20 | Light and dark themes, following the device | P1 | new |
| WEB-23 | A switch between two colour schemes, Colour (the default) and Mono, each in light and dark. In the header on a computer and on the account page everywhere. Remembered in this browser only | P1 | new |
| WEB-24 | Connect an AI app: the server's address and the connected apps on the account page, and a page to approve an app. Hidden while Supabase's OAuth server is off | P2 | MCP-1, 6 |
| WEB-21 | Keyboard: `/` to search, up and down through results, Enter to open the posting | P2 | new |
| WEB-22 | Industry, company size and headquarters filters | Held | SRCH-2 (part), needs data |

**Not included**, as decided in the PRD and [ADR-0007](../adr/0007-search-only-scope-and-mcp.md): saved or hidden roles, application tracking, notes, match scores, résumé features.

## 6. Quality requirements

- **Speed:** results within 1 s and first load within 2.5 s on 4G (PRD §7). The map loads only when opened.
- **Accessibility:** WCAG 2.2 AA. Every map bubble is a labelled button, and everything the map does can also be done in the filters. 44 px targets on phones. Never colour alone.
- **Privacy:** no analytics on what a member looks at. Viewed roles never leave the browser. The last visit is kept there too, and sent only as a filter when a member asks for new roles. The colour scheme is kept there and never sent.
- **Safety:** posting text is shown as plain text. Outside links use `rel="noopener noreferrer"`. The content security policy stays as strict as it is, so fonts are served from our own site.
- **Cost:** nothing here adds a paid service.
- **Screens:** 360 px and up. One panel below 1160 px, three above: narrower than that, three panels squeeze the titles.

**Design direction:** calm, plain and exact. A white or near-black ground, hairlines instead of cards, shared edges, one spacing scale (4, 8, 12, 16, 24, 32) and 10 px corners on controls. One typeface, Geist (open licence), with large, tight headings and pay figures. Text says what it means: "Pay not posted", not "N/A". No decorative statistics.

Colour carries meaning or isn't there:

| | Colour | Mono |
|---|---|---|
| Workplace | Blue remote, orange hybrid, green on site, grey (hatched in bars) when not stated | Black or white, two greys, and an outline (hatched in bars) |
| Logo and "New" | Raspberry, used for nothing else | Black, or white in dark |
| Warnings | Amber, with an icon and an outline | Black or white outline, with the same icon |

Nothing is told by colour alone: workplaces also have an icon and a name, and chosen buttons a tick.

## 7. What the back end needs

| Need | For | Change |
|---|---|---|
| `role_detail(role_id)` | WEB-6, 9 | New function (already planned). Also answers for a closed role: title, company, dates |
| Metro areas | WEB-2, 13 | Place-to-metro list in `packages/shared`, a `metro` column on `role_locations`, a `metro` filter in `search_roles` |
| County filter | WEB-13 | `search_roles` accepts a county; the column exists |
| `search_facets(filters)` | WEB-8, 12, 13 | Done for level, role type, workplace and place, each ignoring its own filter. The map adds metro and county |
| `recent_changes(since)` | WEB-14 | New function returning closed roles' title, company and dates |
| Pay comparison | WEB-15 | Part of `role_detail` |
| `admin_crawl_status()` | WEB-19 | New function, refused to anyone but an admin |

**Map approach (proposed):** draw state and province outlines ourselves from public-domain boundary data and place bubbles at metro centres. Street-map tiles would add a large library, tile hosting and a looser security policy, to show detail our city-level data doesn't have.

**Testing:** SQL tests for each function, component tests for the address and the filters, and a Playwright run with an accessibility check on sign-in, search, filter and role ([TEST_PLAN](../engineering/TEST_PLAN.md)).

## 8. Decisions

Made by the owner on 2026-12-29.

1. **Viewed roles** are dimmed, and remembered in the browser only ([ADR-0008](../adr/0008-viewing-history-in-browser.md)).
2. **Industry filter** is held until most companies have an industry. This changes SRCH-2.
3. **The map** is P1, planned for 1.3 if time allows (changed 2026-12-31).
4. **Default view** is all roles, newest first, with "New since your last visit" one click away.

## 9. Build order

See the [implementation plan](../engineering/WEB_PLAN.md).
