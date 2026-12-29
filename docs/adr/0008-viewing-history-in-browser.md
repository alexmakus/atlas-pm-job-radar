# ADR-0008: Last visit and viewed roles stay in the browser

- Status: Accepted
- Date: 2026-12-29
- Deciders: repo owner (product), Claude (engineering)

## Context
The web app should show what is new since a member's last visit and dim roles they have already opened (WEB-10 and WEB-16 in [WEB_APP](../product/WEB_APP.md)). [ADR-0007](0007-search-only-scope-and-mcp.md) keeps the portal search only: it stores no saved roles, statuses, notes or hidden items.

## Decision
The time of the last visit and the ids of opened roles are kept in the browser's local storage. They are never sent to our servers, logged or included in links. Members can clear them on the settings page. Dimmed roles stay in the results: nothing is hidden. ADR-0007 otherwise stands.

## Consequences
- No new member data on our side, so no change to access rules or retention.
- A phone and a computer each have their own "last visit". Clearing the browser's data resets both.
- Someone else using the same browser profile can see which roles were opened.

## Alternatives
- **Store it with the member's account:** works across devices, but it records what each member looks at, which ADR-0007 rules out.
- **Leave it out:** simplest, but the daily check would mean rereading the same list.
