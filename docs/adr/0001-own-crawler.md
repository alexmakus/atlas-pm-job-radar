# ADR-0001: Own crawler, no third-party job datasets

- Status: Accepted
- Date: 2026-12-15
- Deciders: repo owner (product), Claude (engineering)

## Context
Several open-source and commercial job boards publish PM job data that could seed this product. Some of those repositories carry no licence. The portal is shown to members other than the owner, and depending on another project's data would tie our coverage and uptime to theirs.

## Decision
All job data comes from our own crawler, which reads employers' own ATS endpoints and career sites. Third-party datasets may be **read once for research** (e.g. to learn which ATS a company uses), but never ingested or used as a live source. Aggregators (LinkedIn, Indeed, Glassdoor, etc.) are never crawled.

## Consequences
- More build work in M1/M2 (company list and adapters).
- Full control of freshness semantics, classification and coverage, especially for enterprise ATSes that other boards skip.
- Clean provenance: every role links to the employer's official posting.
