# ADR-0002: Supabase, Cloudflare Pages and Resend on free tiers

- Status: Accepted
- Date: 2026-12-15
- Deciders: repo owner (product), Claude (engineering)

## Context
Budget is $0/month for ≤ 25 members. We need Postgres with full-text search, invite-only auth, member privacy, static hosting and transactional email.

## Decision
- **Supabase Free** for Postgres, Auth and RLS (500 MB DB, 50k MAU; pauses after a week of inactivity; no automatic backups).
- **Cloudflare Pages** for the static web app (unlimited static requests, 500 builds/month).
  - *Amended 2026-12-15:* hosted on **Cloudflare Workers static assets** instead (assets-only Worker, `wrangler.jsonc`, deployed by Workers Builds). Same cost ($0, unlimited static requests); it's Cloudflare's current path for new projects. ADR-0005's static-SPA decision is unchanged.
- **Resend Free** for email (100/day, 3,000/month), used as Supabase Auth's SMTP and for digests.

## Consequences
- Keepalive and weekly backups are our responsibility (see OPERATIONS).
- Email volume is capped, so the digest job has a budget guard.
- Clear upgrade path: Supabase Pro and Resend Pro remove the limits at about $45/month combined if membership grows.

## Alternatives
Neon + Auth.js (more pieces to run), Firebase (no SQL / full-text search), Vercel Hobby (viable for a non-commercial project; kept as the fallback host), a self-hosted VPS (not $0).
