# ADR-0004: Invite-only access with Supabase Auth

- Status: Accepted
- Date: 2026-12-15
- Deciders: repo owner (product), Claude (engineering)

## Context
The owner wants to control who has access. There will be no public sign-up, and fewer than 25 members.

## Decision
Disable self sign-up in Supabase Auth. The admin invites members by email (dashboard in v1; an admin Edge Function in P1). Members sign in with a magic link; Google sign-in (P1) is allowed only for invited emails. RLS denies anonymous access to every table.

## Consequences
- No sign-up abuse surface.
- Inviting is manual, which is fine at this scale.
- Supabase Auth emails go through Resend SMTP and count against the email budget.
