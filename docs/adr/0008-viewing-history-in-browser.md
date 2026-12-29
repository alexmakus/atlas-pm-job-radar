# ADR-0008: Last visit and viewed roles stay in the browser

- Status: Accepted
- Date: 2026-12-29
- Deciders: repo owner (product), Claude (engineering)

## Context
The web app should show what is new since a member's last visit and dim roles they have already opened (WEB-10 and WEB-16 in [WEB_APP](../product/WEB_APP.md)). [ADR-0007](0007-search-only-scope-and-mcp.md) keeps the portal search only: it stores no saved roles, statuses, notes or hidden items.

## Decision
The time of the last visit and the ids of opened roles are kept in the browser's local storage. Neither is stored on our servers or included in links, and the ids of opened roles are never sent. The time of the last visit is sent only as a search filter (`first_seen_since`), when a member asks for new roles; without it the database couldn't pick them out. *(Clarified 2026-12-29, when the results list was built.)* Members can clear them on the settings page. Dimmed roles stay in the results: nothing is hidden. ADR-0007 otherwise stands.

## Consequences
- No new member data on our side, so no change to access rules or retention.
- A phone and a computer each have their own "last visit". Clearing the browser's data resets both.
- Someone else using the same browser profile can see which roles were opened.

## Alternatives
- **Store it with the member's account:** works across devices, but it records what each member looks at, which ADR-0007 rules out.
- **Leave it out:** simplest, but the daily check would mean rereading the same list.
