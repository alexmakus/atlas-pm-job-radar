-- The crawler writes only through functions; the service role has no table grants.
-- Creating the run record was the one direct insert, and production refused it (42501).
-- Additive. To undo: drop function public.start_run().

create or replace function public.start_run()
returns bigint
language sql security definer set search_path = '' as $$
  insert into public.crawl_runs default values returning id;
$$;

revoke execute on function public.start_run() from public, anon, authenticated;
grant execute on function public.start_run() to service_role;
