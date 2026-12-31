# Company list — methodology and maintenance

The company registry decides **what** the crawler reads. This doc covers how candidates are found, how they qualify, how the list is stored, and how it's kept current.

## 1. Inclusion rules (from PRD §5.3)

A company is **included** when all three hold:

| Rule | Test | Evidence stored |
|---|---|---|
| Tech or tech-heavy | Industry in the controlled list (§4) **and**, for non-software industries, a digital product org: ≥ 1 in-scope PM/PO/TPM role in the last 12 months that mentions a digital/platform/app/data/technology cue | `is_tech_heavy`, `inclusion_reason` |
| Proven PM hiring | ≥ 1 in-scope role (per the classifier) seen on the board now, or within the last 12 months where history exists | `pm_roles_seen_12m`, date of last in-scope role |
| Size or funding floor | ≥ 50 employees, **or** Series A+ funding, **or** publicly listed | `size_band`, `funding_stage`, source |

**Always included:** employers on the hand-curated Greater Philadelphia list (`is_philly_curated = true`), regardless of the other rules, as long as they have a readable board.

**Always excluded:** staffing agencies and recruiters posting for unnamed clients, job aggregators, companies whose only careers site forbids automated access, and companies that ask to be removed.

## 2. Candidate sources

| Source | What it gives | Notes |
|---|---|---|
| Public ATS identifier lists (Greenhouse, Lever, Ashby, Workday, iCIMS, SmartRecruiters, BambooHR, Paylocity board tokens) | ~60k candidate boards | Mostly non-tech or dormant, so the qualification scan does the filtering |
| VC portfolio job boards (a16z, Accel, Insight Partners, General Catalyst, Khosla, 8VC, Thrive, Sequoia, Bessemer, …) | Venture-backed companies with their ATS links | Satisfies the funding floor directly |
| Public-company lists (S&P 500, Russell 1000, TSX 60/Composite) | Large enterprises | Satisfies the floor; check for a digital product org |
| Public board list of the open-source Tolara Atlas project (`data/companies.csv`, pinned commit) | ~1,600 boards known to list PM roles (Greenhouse, Ashby, Lever, Workday, …) | No licence, so it is **read at scan time by `discovery.yml` and never committed**. Used only as a list of boards to check; every board is re-verified on the live ATS and only qualifying boards enter the registry. Apple/Meta-style prohibited sources are dropped. |
| Curated employer list (`data/seeds/employers.csv`, our own research, committed) | ~660 established software, IT, device, consumer, health, finance and media employers, 140 of them in Greater Philadelphia | Name, website, industry and optional aliases only. Job boards are **not** listed: `resolve.ts` finds them at scan time from the employer's careers page (robots.txt honoured), or by looking the employer's own name up in public ATS identifier lists. A guessed board counts only if the board names the employer. |
| Hand-curated regional research | Greater Philadelphia, Wilmington, South Jersey employers | Seeded with 62 employers researched 2026-12-09 |
| Owner and member suggestions | Ad-hoc additions | PR or issue template "Suggest a company" |

## 3. Build pipeline (Milestone M1)

```
collect candidates → normalize & dedupe by (platform, token) and by domain
→ qualification scan (one fetch per board, paced) → classify titles → apply rules
→ enrich (name, website, HQ, industry, size, funding) → human review of edge cases
→ write data/companies.yaml → CI validation → sync to DB
```

1. **Collect** into `data/candidates/*.csv`, with source and date for each row. This folder is local-only and gitignored: some candidate lists are derived from the unlicensed Tolara Atlas repo, so only companies that pass our own qualification scan and enrichment are committed (in `data/companies.yaml`).
2. **Normalize:**
   - Canonical name resolution: the ATS-reported company name where available (Greenhouse board name, Workday site title), otherwise the website title.
   - Fix raw tokens leaking into names (e.g. `doordashusa` → DoorDash).
   - Merge by website domain, so one company can have several boards.
3. **Qualification scan** (`pnpm discovery:qualify`, run by `.github/workflows/discovery.yml`): a crawl of every candidate board with the production adapters, recording total jobs and in-scope roles. Outcomes: `qualified` (≥ 1 open in-scope PM role with a US or Canada location → added to the registry with `last_qualified_at` and `open_pm_roles_at_scan` on the board), `pm_roles_location_unclear` (PM roles, but locations like a bare "Remote" name no country; not added, candidates for review), `pm_roles_outside_us_ca`, `no_pm_roles`, `dormant` (0 jobs), `not_found` (404/410), `excluded` (job aggregators and agencies, listed in `EXCLUDED_BOARDS`), `error`, `unsupported` (no adapter yet). Company names are cleaned of careers-site suffixes ("Kaseya Careers" → Kaseya). Boards are sampled (about 200 most relevant jobs where the ATS pages its results), so `open_pm_roles_at_scan` is a floor for the largest employers. Philadelphia employers from the curated list are added whenever their board is readable, even with no PM role open. Employers from our own list are also added when their PM roles only say "Remote". Workday throttles by caller, so its boards are read in several short runs: `data/seeds/boards.csv` holds boards our finder took from employers' careers pages, and the scan's `pending` mode (`gh workflow run discovery.yml -f mode=pending`) reads the ones not yet in the registry. The scan only ever adds or refreshes; it never removes or pauses. Paced and resumable, and it runs in GitHub Actions over several nights if needed. Dead boards (404, no jobs for 12 months) are marked `excluded: dormant`.
4. **Enrichment:**
   - Industry and size come from public sources: the company site, Wikidata, SEC/SEDAR filings for public companies, and the funding round on the VC board.
   - Unknown size → `size_band: unknown`. The company qualifies only via funding or public status, or after manual review.
5. **Review queue:** ambiguous items go to a generated `data/review/*.md` checklist for the owner. Examples: a large bank whose "product manager" roles may be financial products, or a company with unknown size.
6. **Output:** `data/companies.yaml`, validated by `data/schema/companies.schema.json`.

## 4. Controlled lists

**Industries:**
- Software/SaaS; Internet/Consumer; Fintech; Financial Services; Insurance
- Health Tech; Healthcare Provider; Pharma/Biotech/MedTech
- Retail/E-commerce; Media/Entertainment; Telecom; Logistics/Mobility
- Education; Government/Civic Tech; Energy/Climate; Industrial/IoT; Real Estate/PropTech
- Gaming; Cybersecurity; AI/ML; Developer Tools; Hardware/Devices; Professional Services/IT Services

**Size bands:** `1-49`, `50-199`, `200-999`, `1k-10k`, `10k+`, `unknown`.

## 5. Registry format

```yaml
- slug: vanguard
  name: Vanguard
  website: https://www.vanguard.com
  hq: { city: Malvern, region: PA, country: US, county_fips: "42029" }
  industry: Financial Services
  size_band: 10k+
  funding_stage: private_large
  is_tech_heavy: true
  is_philly_curated: true
  status: active
  inclusion_reason: "Philly curated; digital PM org (e.g. 'Senior Product Owner, Digital')"
  boards:
    - platform: workday
      token: "vanguard|wd5|vanguard_external"
      enabled: true
  notes: "vanguardjobs.com job pages carry absolute posted dates"
  reviewed_at: 2026-12-20
```

## 6. Maintenance

| Cadence | Activity |
|---|---|
| Nightly | The crawler updates `last_success_at` and failure counts. Boards failing 5 nights in a row are listed in the health issue. |
| Weekly (automated PR) | **Discovery run:** re-scan a rotating slice of the candidate pool for companies that started hiring PMs. **Pruning proposals:** companies with no in-scope role in 12 months → `paused`. |
| Monthly | Owner reviews the discovery PR and the review queue. |
| On demand | Member suggestions via issue template; removal requests honoured within 7 days. |

## 7. Quality targets

- These counts are goals; none of them holds up a release ([Roadmap](../product/ROADMAP.md#10-mon-2027-01-18), owner's decision of 2026-12-31).
- For 1.0: 25 employers with a PM role seen in Metro Vancouver, and as many of the waiting Workday employers as we can read. On 2026-12-30: 754 companies, 28 Greater Philadelphia employers, 16 in Vancouver.
- For 1.2: 1,000 companies, 60 Greater Philadelphia employers, 50 in Vancouver.
- Within 90 days of 1.0: ≥ 1,500 qualifying companies.
- ≥ 25% of companies on enterprise ATSes (Workday, Oracle, iCIMS, SuccessFactors, Phenom, Radancy).
- ≤ 2% of registry rows with an unresolved name (`needs_review`).
- Every active row has had a successful fetch in the last 72 h.
