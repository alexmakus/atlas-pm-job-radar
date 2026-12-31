# Security policy

Atlas PM Job Radar is a small invite-only portal run by one person, with the code in this public repository.

## Reporting a security problem

**Please don't open a public issue for it.** Use GitHub's private form instead:

1. Go to [Report a vulnerability](https://github.com/alexmakus/atlas-pm-job-radar/security/advisories/new) (the **Security** tab of this repository → **Report a vulnerability**). You need a GitHub account.
2. Say what you found, how to see it again, and what someone could do with it.

Only the owner can read the report. Don't include other people's personal data; say where it is instead.

Members without a GitHub account: tell the person who invited you, the same way you send feedback.

## What to expect

- An answer within 7 days. This is a spare-time project, so there is no on-call.
- A fix or a decision within 30 days for anything that exposes members' data or lets someone change data. We tell you when it is fixed.
- No bounty. With your agreement we thank you in the advisory.

## What counts

- Reading or changing anything without being an invited member, or another member's data as a member.
- Getting past the limits on connected AI apps (they may only search and read roles).
- Secrets or personal data in this repository, its history, its logs or its build artifacts.
- Ways to make the crawler misbehave towards an employer's site.

Please don't run automated scans or load tests against the live site or the database; they run on free tiers shared with members. Don't try to sign in as someone else.

## Not security problems

- A wrong, missing or misclassified role: use the [bug form](https://github.com/alexmakus/atlas-pm-job-radar/issues/new?template=bug.yml).
- An employer who wants their roles removed: the "Employer removal request" link on the [new issue page](https://github.com/alexmakus/atlas-pm-job-radar/issues/new/choose). Honoured within 7 days.

How the project protects data is described in [docs/engineering/SECURITY_PRIVACY.md](docs/engineering/SECURITY_PRIVACY.md).
