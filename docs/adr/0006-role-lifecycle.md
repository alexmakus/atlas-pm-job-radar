# ADR-0006: Role lifecycle and freshness semantics

- Status: Accepted
- Date: 2026-12-15
- Deciders: repo owner (product), Claude (engineering)

## Context
Job boards misreport freshness: reposts reset dates, aggregator "posted X ago" values are unreliable, and failed or partial fetches can wrongly suggest a role closed.

## Decision
- Every role has `first_seen_at` (our crawler) and, only when an ATS exposes it in a structured field, `employer_posted_at`.
- Roles close only after 2 consecutive **complete** successful fetches of their board that don't contain them.
- Reposts are linked to the original. Days-open and the ghost flag count from the earliest date in the chain.
- Ghost suspect: open ≥ 90 days, or a repost open ≥ 45 days from the original.

## Consequences
- Some closures lag by a day. This is acceptable compared with false closures.
- Undated ATSes (iCIMS, Rippling, some RMK sites) show a "date not published by employer" badge.
