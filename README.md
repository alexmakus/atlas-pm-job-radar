# Atlas PM Job Radar

An invite-only portal for **product-management roles** across the **United States and Canada's main tech hubs**, with a dedicated **Greater Philadelphia** view. Job data comes straight from employers' own applicant tracking systems: Greenhouse, Lever, Ashby, Workday, Oracle, iCIMS, SuccessFactors and more. Every role links to the official posting and carries honest freshness signals.

> Status: **private beta from 2027-01-04**, 1.0 planned for 2027-01-18. The nightly crawler and the web app are live for invited members. See the [current status](docs/STATUS.md) and the [roadmap](docs/product/ROADMAP.md).

## What it does (v1)
- Search and filter PM, Product Owner, Technical PM and product leadership roles, by level, location, workplace type, company, industry and pay.
- Get daily or weekly email digests for saved searches (planned for release 1.1).
- Search the same data from your own AI app, such as Claude or ChatGPT, through a read-only MCP server.
- See true first-seen and employer-posted dates, days open, repost flags and possible ghost jobs.

## Documentation
| Doc | Purpose |
|---|---|
| [PRD](docs/product/PRD.md) | Problem, users, scope, requirements, success metrics |
| [Roadmap](docs/product/ROADMAP.md) | Releases (beta, 1.0 to 1.4) with exit criteria, and the backlog |
| [Beta guide](docs/BETA.md) | For invited members: what works, what doesn't, how to send feedback |
| [Security policy](SECURITY.md) | How to report a security problem privately |
| [Architecture](docs/engineering/ARCHITECTURE.md) | System design, stack, free-tier budget |
| [Data model](docs/engineering/DATA_MODEL.md) | Tables, RLS, retention |
| [Crawler spec](docs/engineering/CRAWLER.md) | Adapters, classification, lifecycle |
| [Company list](docs/engineering/COMPANY_LIST.md) | Which companies we crawl and why |
| [ATS reference notes](docs/engineering/ats-reference.md) | Endpoint field notes per ATS |
| [Test plan](docs/engineering/TEST_PLAN.md) | Quality strategy and gates |
| [Operations](docs/engineering/OPERATIONS.md) | Runbook, schedules, procedures |
| [Security & privacy](docs/engineering/SECURITY_PRIVACY.md) | Controls and crawling policy |
| [ADRs](docs/adr/) | Architecture decision records |
| [Contributing](CONTRIBUTING.md) | Workflow, conventions, definition of done |

## Stack
TypeScript monorepo (pnpm) · Supabase (Postgres, Auth, RLS) · Cloudflare Workers static assets (static React app) · GitHub Actions (crawler and jobs) · Resend (email). Runs on free tiers.

## Responsible crawling
We read only public job endpoints, honour robots.txt and rate limits, identify our crawler, and link to each employer's official posting. Employers can ask to be excluded by opening an issue; requests are honoured within 7 days.

## Feedback and security
Members: see the [beta guide](docs/BETA.md). Security problems: report them privately, as [SECURITY.md](SECURITY.md) says, not in a public issue.

## Access
The portal is invite-only and search only: it doesn't track applications. This repository is public; member data never lives here.

## Licence
[MIT](LICENSE)
