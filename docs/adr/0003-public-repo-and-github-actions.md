# ADR-0003: Public repository with GitHub Actions as compute

- Status: Accepted
- Date: 2026-12-15
- Deciders: repo owner (product), Claude (engineering)

## Context
The crawler needs a few hours of compute nightly. On the Free plan, private repos get 2,000 Actions minutes a month; public repos get unlimited minutes on standard runners (6 h per job, 20 concurrent jobs).

## Decision
The repository is **public** under the MIT licence. GitHub Actions runs the crawler, digests, smoke tests, discovery, keepalive and backups.

## Consequences
- Code, company registry and crawler targets are visible. Acceptable: the data is public facts, and the product value is in curation, freshness and member features.
- No member data, secrets or personal information ever goes in the repo or in Actions logs (public logs). Enforced by tests and review.
- Scheduled workflows in public repos are disabled after 60 days without repo activity, so a weekly keepalive commit is required.
- Fork PRs don't receive secrets; `pull_request_target` is not used.
