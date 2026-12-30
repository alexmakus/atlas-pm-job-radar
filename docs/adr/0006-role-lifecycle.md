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

## Amendment, 2026-12-30: one read counts once, and mass drops are held

The decision above stands. Two rules were added to keep it true in practice.

- **One read counts once.** The crawler sends a write again when the answer got lost. Such a repeat used to count as a second miss, so a role could close after one real miss. `ingest_board` now stores one read per board per run (`unique(run_id, board_id)` on `board_runs`) and a repeated call changes nothing.
- **Mass drops are held.** A job site sometimes answers 200 with an empty or cut-down list for more than one night, which closed every role on the board after two nights. A complete read is a mass drop when the board has at least 3 open roles and more than half of them are missing from it. For the first three mass drops in a row, absences aren't counted and nothing closes, as with a truncated read; the roles that were found are still stored. From the fourth on they count, so the roles close on the fifth at the earliest. Any complete read that isn't a mass drop ends the streak; failed, skipped and truncated reads leave it alone.
  - The streak is kept in the database (`boards.drop_streak`), so the hold releases by itself. A guard in the crawler alone would have no memory, and would hold a small company that really filled 2 of its 3 roles for ever.
  - Boards with fewer than 3 open roles are never held: with so few, a real change and a bad read look the same.

Consequence: when a company really takes most of its roles down at once, they stay listed for up to four more days than before. This is acceptable for the same reason as the original lag: a false closure is worse.
