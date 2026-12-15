# ADR-0005: Static SPA rather than a server-rendered framework

- Status: Accepted
- Date: 2026-12-15
- Deciders: repo owner (product), Claude (engineering)

## Context
There's no SEO need (everything is behind sign-in) and no budget for a server runtime. All data access can go through Supabase with RLS.

## Decision
Build the web app as a static single-page app (Vite + React + TypeScript, TanStack Router/Query, Tailwind), deployed to Cloudflare Pages. Data access goes through Supabase client calls and SQL RPC functions.

## Consequences
- Simple hosting and zero runtime cost; preview deploys per PR.
- Business rules that must be enforced live in SQL (RLS, RPC), not in the client.
- If server-side logic is needed later, it goes in Supabase Edge Functions or Cloudflare Pages Functions.
