# Contributing and engineering workflow

## Roles
- **Owner (product):** sets priorities, accepts milestones, and reviews merged work after the fact (any merge can be reverted).
- **Claude (engineering):** writes specs and code, opens PRs, keeps docs current.

## Planning
- Work is tracked as GitHub Issues grouped into the milestones **Beta (0.9)**, **1.0** to **1.4** and **Backlog** ([roadmap](docs/product/ROADMAP.md#releases)). `docs/STATUS.md` is the hand-over note between sessions, not the tracker: it links to the issues.
- New work gets an issue in a milestone before or with its PR, and the PR says `Closes #<issue>`. A release is done when the owner closes its gate issue.
- Each issue references PRD story IDs (e.g. `SRCH-2`) and has acceptance criteria.
- Labels:
  - `area:crawler`, `area:web`, `area:db`, `area:jobs`, `area:data`, `area:docs`, `area:ops`, `area:mcp`
  - `P0`, `P1`, `P2`
  - `type:feature`, `type:bug`, `type:chore`, `type:decision` (waits for the owner to decide)
  - `owner` (needs the owner's own hands or account), `feedback` (from a beta member), `removal-request` (from an employer)
  - `crawl-health` (made by `crawl.yml` the first time a crawl fails)
- Significant technical decisions get an ADR in `docs/adr/`.

## Branches and commits
- `main` is protected: PR required, branch up to date, no direct pushes or force pushes, and three checks must pass: `Lint, typecheck, test, build`, `Database migrations and RLS tests`, `Browser and accessibility tests`. The rule matches the jobs' names in `ci.yml`, so don't rename them. Other jobs (the dependency audit, the migration warning) don't block a merge.
- **Auto-merge:** a PR has auto-merge (squash) turned on when it's opened, and merges as soon as CI is green. No approval is required. **Exception:** a PR that changes `supabase/migrations/**` doesn't get auto-merge. Open it, tell the owner, and merge after the owner's OK ([Database migrations](#database-migrations)).
- `.github/CODEOWNERS` names the owner for workflows, migrations, `wrangler.jsonc`, `scripts/` and `data/companies.yaml`. GitHub asks for the review but doesn't wait for it yet ([OPERATIONS §8](docs/engineering/OPERATIONS.md#8-make-owner-review-binding)).
- Because nothing waits for a human, the PR author is responsible for the checks below *before* opening the PR. Call out database migrations, workflow or security changes, and spec/ADR changes in the PR title (`[migration]`, `[workflow]`, `[spec]`) so they're easy to spot in notifications.
- Branch names: `feat/<short>`, `fix/<short>`, `chore/<short>`, `docs/<short>`.
- [Conventional Commits](https://www.conventionalcommits.org/): `feat(crawler): add workday adapter`.
- Squash-merge, with the PR title as the commit message.

## Pull requests
- Keep PRs small: one issue, one concern.
- Fill in the template: what and why, linked issue and story IDs, test evidence, screenshots for UI, migration notes.
- Any change to a spec'd behaviour updates the relevant doc in the same PR.

## Database migrations
Merging a migration changes the production database (`db-migrate.yml`). The site deploys from Cloudflare on the same merge. Nothing orders the two, and either can fail while the other succeeds.
- **A migration must work with the site that is live now.** Add; don't rename or drop what the live site still uses. To remove or rename something, first ship the site change that stops using it, then the migration in a later PR.
- **Site or MCP code that needs a new table, column or function ships in a later PR than the migration.** One PR for both is fine only when the author has checked both pairs (new site with old database, old site with new database) and says so in the PR. CI prints a warning on such a PR; it doesn't fail.
- **No auto-merge.** Title the PR `[migration]`, tell the owner, and merge after the owner's OK.
- The run takes an encrypted backup before it applies anything ([OPERATIONS §6](docs/engineering/OPERATIONS.md#6-backups)). Migrations are forward-only: to undo one, merge a new migration that reverses it.

## Definition of done
- [ ] Acceptance criteria met and demonstrated.
- [ ] Unit/contract tests added; CI green (lint, typecheck, tests).
- [ ] RLS tests updated if any table or policy changed.
- [ ] No secrets, member data or emails in code, fixtures or logs.
- [ ] Docs updated (PRD, spec, ADR, runbook as relevant).
- [ ] Migrations, workflow and spec changes flagged in the PR title.
- [ ] A migration works with the live site, and the owner has said OK before it merges.

## Code conventions
- TypeScript strict mode. No `any` without a comment explaining why.
- Pure functions for parsing, normalization and classification; I/O at the edges.
- SQL migrations are forward-only, and each one carries a reversible-change note.
- Data files (`data/*.yaml`) are validated against JSON Schemas in CI.

## Suggesting a company
Open an issue with the "Suggest a company" template: the company name, careers URL, and why it qualifies (see [COMPANY_LIST](docs/engineering/COMPANY_LIST.md)).
