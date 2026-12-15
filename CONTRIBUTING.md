# Contributing and engineering workflow

## Roles
- **Owner (product):** sets priorities, accepts milestones, and reviews merged work after the fact (any merge can be reverted).
- **Claude (engineering):** writes specs and code, opens PRs, keeps docs current.

## Planning
- Work is tracked as GitHub Issues grouped into **Milestones M0–M5** ([roadmap](docs/product/ROADMAP.md)).
- Each issue references PRD story IDs (e.g. `SRCH-2`) and has acceptance criteria.
- Labels:
  - `area:crawler`, `area:web`, `area:db`, `area:jobs`, `area:data`, `area:docs`
  - `P0`, `P1`, `P2`
  - `type:feature`, `type:bug`, `type:chore`
  - `crawl-health`
- Significant technical decisions get an ADR in `docs/adr/`.

## Branches and commits
- `main` is protected: PR required, the `Lint, typecheck, test, build` check must pass, branch up to date, no direct pushes or force pushes.
- **Auto-merge:** every PR has auto-merge (squash) turned on when it's opened, and merges as soon as CI is green. No approval is required.
- Because nothing waits for a human, the PR author is responsible for the checks below *before* opening the PR. Call out database migrations, workflow or security changes, and spec/ADR changes in the PR title (`[migration]`, `[workflow]`, `[spec]`) so they're easy to spot in notifications.
- Branch names: `feat/<short>`, `fix/<short>`, `chore/<short>`, `docs/<short>`.
- [Conventional Commits](https://www.conventionalcommits.org/): `feat(crawler): add workday adapter`.
- Squash-merge, with the PR title as the commit message.

## Pull requests
- Keep PRs small: one issue, one concern.
- Fill in the template: what and why, linked issue and story IDs, test evidence, screenshots for UI, migration notes.
- Any change to a spec'd behaviour updates the relevant doc in the same PR.

## Definition of done
- [ ] Acceptance criteria met and demonstrated.
- [ ] Unit/contract tests added; CI green (lint, typecheck, tests).
- [ ] RLS tests updated if any table or policy changed.
- [ ] No secrets, member data or emails in code, fixtures or logs.
- [ ] Docs updated (PRD, spec, ADR, runbook as relevant).
- [ ] Migrations, workflow and spec changes flagged in the PR title.

## Code conventions
- TypeScript strict mode. No `any` without a comment explaining why.
- Pure functions for parsing, normalization and classification; I/O at the edges.
- SQL migrations are forward-only, and each one carries a reversible-change note.
- Data files (`data/*.yaml`) are validated against JSON Schemas in CI.

## Suggesting a company
Open an issue with the "Suggest a company" template: the company name, careers URL, and why it qualifies (see [COMPANY_LIST](docs/engineering/COMPANY_LIST.md)).
