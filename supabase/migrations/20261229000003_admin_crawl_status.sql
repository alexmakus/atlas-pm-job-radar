-- 0006: crawl health for the admin page (ADM-1, WEB-19).
-- Additive: one function, no table changes.
-- To undo: drop function admin_crawl_status().

-- Admins only. A member or a removed admin is refused here, whatever the page shows.
-- Returns catalog_status(), plus:
--   runs: the 14 latest crawls, newest first. Counts are 0 until a crawl finishes.
--   platforms: boards read, failed and skipped per job system in the last finished crawl.
--   attention: at most 100 boards in use that failed the last time they were tried, or that
--     none of the last three finished crawls could read. Most failures in a row first.
--   attention_total: how many such boards there are.
create or replace function public.admin_crawl_status()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_last bigint;
  v_recent bigint[];
  v_recent_since timestamptz;
begin
  -- Reads the members row, not just the token.
  if not public.is_admin() then
    raise exception 'admins only' using errcode = 'insufficient_privilege';
  end if;

  select (array_agg(x.id order by x.started_at desc, x.id desc))[1],
         array_agg(x.id), min(x.started_at)
    into v_last, v_recent, v_recent_since
  from (select c.id, c.started_at from public.crawl_runs c where c.finished_at is not null
        order by c.started_at desc, c.id desc limit 3) x;

  return public.catalog_status() || jsonb_build_object(
    'runs', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', c.id, 'started_at', c.started_at, 'finished_at', c.finished_at, 'status', c.status,
        'boards_total', c.boards_total, 'boards_read', c.boards_succeeded,
        'boards_partly_read', c.boards_truncated, 'boards_failed', c.boards_failed,
        'boards_skipped', c.boards_total - c.boards_succeeded - c.boards_failed,
        'roles_opened', c.roles_opened, 'roles_closed', c.roles_closed)
        order by c.started_at desc, c.id desc)
      from (select * from public.crawl_runs
            order by started_at desc, id desc limit 14) c), '[]'::jsonb),
    'platforms', coalesce((
      select jsonb_agg(jsonb_build_object('platform', p.platform, 'boards_read', p.boards_read,
        'boards_failed', p.boards_failed, 'boards_skipped', p.boards_skipped) order by p.platform)
      from (
        select b.platform,
               count(*) filter (where br.outcome like 'success%') as boards_read,
               count(*) filter (where br.outcome = 'failed') as boards_failed,
               count(*) filter (where br.outcome = 'skipped') as boards_skipped
        from public.board_runs br join public.boards b on b.id = br.board_id
        where br.run_id = v_last group by b.platform) p), '[]'::jsonb))
  || (
    with flagged as (
      select b.id, b.platform, b.token, b.consecutive_failures, b.last_success_at,
             c.name as company
      from public.boards b join public.companies c on c.id = b.company_id
      where b.enabled and c.status = 'active' and (
        b.consecutive_failures > 0
        -- Skipped boards don't count as failures, but three nights unread is worth a look.
        or (cardinality(v_recent) = 3 and b.created_at <= v_recent_since and not exists (
          select 1 from public.board_runs br
          where br.board_id = b.id and br.run_id = any (v_recent)
            and br.outcome like 'success%')))
    ), listed as (
      select f.*, l.outcome, l.http_status, l.error_class
      from (select * from flagged order by consecutive_failures desc,
              last_success_at nulls first, id limit 100) f
      left join lateral (
        select br.outcome, br.http_status, br.error_class from public.board_runs br
        where br.board_id = f.id and br.outcome in ('failed', 'skipped')
        order by br.started_at desc, br.id desc limit 1) l on true
    )
    select jsonb_build_object(
      'attention_total', (select count(*) from flagged),
      'attention', coalesce(jsonb_agg(jsonb_build_object(
        'board_id', l.id, 'company', l.company, 'platform', l.platform, 'token', l.token,
        'failures_in_a_row', l.consecutive_failures, 'last_read_at', l.last_success_at,
        'outcome', l.outcome, 'http_status', l.http_status, 'error', l.error_class)
        order by l.consecutive_failures desc, l.last_success_at nulls first, l.id), '[]'::jsonb))
    from listed l);
end;
$$;

revoke execute on function public.admin_crawl_status() from public, anon;
grant execute on function public.admin_crawl_status() to authenticated;
