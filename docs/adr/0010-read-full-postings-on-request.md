# ADR-0010: AI apps read a full posting live, and we keep nothing

- Status: Accepted
- Date: 2026-12-30
- Deciders: repo owner (product), Claude (engineering)

## Context
Members use their AI app to judge how well a role fits and to write a resume or cover letter for it. That takes the requirements. We store the first 700 characters of a posting, which often stop before them, and our crawling policy says to store excerpts, not full copies.

The app can open the employer's page itself, but not always. On 2026-12-30 a plain page reader got the full text from Greenhouse and Lever, and nothing useful from Ashby or Workday, about half our boards. Those pages need a real browser.

The job systems do publish the text of one posting: Greenhouse, Lever, Workday, Oracle, Rippling and BambooHR in the public interfaces their own career pages use, and Ashby as data for search engines in the page itself. Ashby's robots.txt allows that page.

## Decision
1. **A tool `get_posting(id)`** reads one posting from the employer's job site at the moment the app asks, and passes on its text.
2. **Nothing is kept:** no copy in the database, no cache, and no log of which posting was read.
3. **Only roles in our catalog.** The app sends a role's number, never an address. The database function `posting_source` says which reviewed board the role is on, and the address is built from that.
4. **The crawling policy applies** (SECURITY_PRIVACY §4): the same User-Agent with a contact address, robots.txt for Ashby's pages (remembered for up to an hour, not asked for with every posting), and at most 30 postings a minute per job system for all members together, of which one member gets at most 10. A refusal isn't retried. A bot challenge is a refusal. So is an answer that sends us to another address, or one over 2 MB.
5. **When it fails**, the app gets the posting's address and is told to open it in a browser or ask the member to paste the text.
6. The code is `getJob` in the crawler's adapters, so one place knows each job system.

## Consequences
- Fit and tailoring work without a browser for most roles. Not for all: on the day of writing one Workday employer of three answered with a bot challenge.
- Requests to job sites now also come from Cloudflare, by day, when a member's app asks. The job site sees our User-Agent, not the member.
- Cloudflare counts the limit in each of its locations separately, so the real ceiling can be higher. With 25 members that doesn't matter.
- An AI app gets more text written by employers. It is still in `employer_text`, and there is still no tool that changes anything.
- iCIMS and SmartRecruiters aren't supported. No company in the registry uses them today.

## Alternatives
- **Store the full text in the nightly crawl:** a full copy of other people's text for every role, against our policy, and near the free database limit, to serve the few roles somebody looks at closely.
- **A longer excerpt (the column allows 4 KB):** closer to a full copy, and still cut before the end of most postings.
- **Leave it to the AI app's browser:** works in some apps, not in scheduled runs or apps without one.
