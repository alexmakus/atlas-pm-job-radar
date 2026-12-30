-- admin_crawl_status: refused to everyone but admins, and right for them (ADM-1, WEB-19).
-- Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'removed-admin@example.test'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@example.test');
update public.members set role = 'admin' where user_id in
  ('00000000-0000-0000-0000-0000000000ad', '00000000-0000-0000-0000-00000000000c');
-- As after removal: the token still names a user who is no longer a member.
delete from public.members where user_id = '00000000-0000-0000-0000-00000000000c';

create function pg_temp.refused(label text) returns void language plpgsql as $$
begin
  begin
    perform public.admin_crawl_status();
  exception when insufficient_privilege then return;
  end;
  raise exception 'FAIL: % could call admin_crawl_status', label;
end $$;
create function pg_temp.act_as(id text) returns void language sql as $$
  select set_config('request.jwt.claims',
    jsonb_build_object('sub', id, 'role', 'authenticated')::text, true)
$$;
do $$ begin
  execute format('grant usage on schema %I to anon, authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
  -- New functions are closed to everybody but their owner (20261230000005), these too.
  execute format('grant execute on all functions in schema %I to anon, authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
end $$;

set local role anon;
select pg_temp.refused('anon');
reset role;
set local role authenticated;
select pg_temp.refused('no user');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
select pg_temp.refused('removed admin');
select pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
select pg_temp.refused('member');
-- A member can't become an admin, nor claim to be one in the token.
do $$ begin
  begin
    update public.members set role = 'admin';
  exception when insufficient_privilege then return;
  end;
  raise exception 'FAIL: a member could change their own role';
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a",
  "role":"authenticated","app_metadata":{"role":"admin"},"user_metadata":{"role":"admin"}}', true);
select pg_temp.refused('member claiming to be an admin');
reset role;

-- Before the first crawl.
delete from public.crawl_runs;
delete from public.boards;
select pg_temp.act_as('00000000-0000-0000-0000-0000000000ad');
set local role authenticated;
do $$
declare got jsonb := public.admin_crawl_status();
begin
  if got <> '{"last_crawl_at": null, "runs": [], "platforms": [], "attention": [],
              "attention_total": 0}' then
    raise exception 'FAIL: before the first crawl: %', got;
  end if;
end $$;
reset role;

insert into public.companies (slug, name, status) values
  ('zz-on', 'Zzon', 'active'), ('zz-paused', 'Zzpaused', 'paused');
insert into public.boards
  (company_id, platform, token, enabled, consecutive_failures, last_success_at, created_at)
select c.id, x.platform, x.token, x.enabled, x.failures, x.read_at::timestamptz,
  x.created::timestamptz
from (values
  ('zz-on', 'lever', 'good', true, 0, '2026-11-20 07:00Z', '2026-10-01'),
  ('zz-on', 'lever', 'failing', true, 5, '2026-11-15 07:00Z', '2026-10-01'),
  ('zz-on', 'ashby', 'failed-once', true, 1, '2026-11-19 07:00Z', '2026-10-01'),
  ('zz-on', 'workday', 'unread', true, 0, '2026-11-17 07:00Z', '2026-10-01'),
  ('zz-on', 'workday', 'read-once', true, 0, '2026-11-18 07:00Z', '2026-10-01'),
  ('zz-on', 'workday', 'new', true, 0, null, '2026-11-20'),
  ('zz-on', 'lever', 'disabled', false, 9, null, '2026-10-01'),
  ('zz-paused', 'lever', 'paused', true, 9, null, '2026-10-01')
) as x(slug, platform, token, enabled, failures, read_at, created)
join public.companies c on c.slug = x.slug;

-- 17 nights: 1 to 20 November, without the 12th to 14th. The 20th is the last finished one;
-- the 21st is still running.
insert into public.crawl_runs (started_at, finished_at, status, boards_total, boards_succeeded,
  boards_truncated, boards_failed, roles_opened, roles_closed)
select d, d + interval '1 hour', case when extract(day from d) = 20 then 'failed' else 'succeeded' end,
  6, 3, 1, 2, 7, 4
from generate_series('2026-11-01 06:00Z'::timestamptz, '2026-11-20 06:00Z', interval '1 day') d
where extract(day from d) not between 12 and 14;
insert into public.crawl_runs (started_at) values ('2026-11-21 06:00Z');

insert into public.board_runs (run_id, board_id, started_at, outcome, http_status, error_class)
select r.id, b.id, r.started_at, x.outcome, x.http, x.error
from (values
  (18, 'good', 'success_complete', null, null), (19, 'good', 'success_complete', null, null),
  (20, 'good', 'success_truncated', null, null),
  (18, 'failing', 'failed', 500, 'older'), (19, 'failing', 'failed', 500, 'old'),
  (20, 'failing', 'failed', 404, '<b>HTTP 404</b>'),
  (19, 'failed-once', 'success_complete', null, null), (20, 'failed-once', 'failed', null, 'timeout'),
  (17, 'unread', 'success_complete', null, null), (18, 'unread', 'skipped', 429, 'throttled'),
  (19, 'unread', 'skipped', 429, 'throttled'), (20, 'unread', 'skipped', 429, 'throttled'),
  (18, 'read-once', 'success_complete', null, null), (19, 'read-once', 'skipped', 429, 'throttled'),
  (20, 'read-once', 'skipped', 429, 'throttled'),
  (20, 'new', 'skipped', 429, 'throttled')
) as x(day, token, outcome, http, error)
join public.crawl_runs r on r.started_at = make_timestamptz(2026, 11, x.day, 6, 0, 0, 'UTC')
join public.boards b on b.token = x.token;

set local role authenticated;
do $$
declare
  got jsonb := public.admin_crawl_status();
  runs jsonb := got -> 'runs';
  tokens text[];
begin
  if got -> 'last_crawl_at' is distinct from public.catalog_status() -> 'last_crawl_at'
     or (got ->> 'last_crawl_at')::timestamptz <> '2026-11-19 07:00Z' then
    raise exception 'FAIL: last good crawl: %', got -> 'last_crawl_at';
  end if;

  -- 14 of the 18, newest first; the oldest is the 5th.
  if jsonb_array_length(runs) <> 14 or runs -> 0 ->> 'status' <> 'running'
     or runs -> 0 ->> 'finished_at' is not null
     or (runs -> 13 ->> 'started_at')::timestamptz <> '2026-11-05 06:00Z' then
    raise exception 'FAIL: runs: %', runs;
  end if;
  if not runs -> 1 @> '{"status": "failed", "boards_total": 6, "boards_read": 3,
      "boards_partly_read": 1, "boards_failed": 2, "boards_skipped": 1, "roles_opened": 7,
      "roles_closed": 4}' then
    raise exception 'FAIL: run: %', runs -> 1;
  end if;

  if got -> 'platforms' <> '[
      {"platform": "ashby", "boards_read": 0, "boards_failed": 1, "boards_skipped": 0},
      {"platform": "lever", "boards_read": 1, "boards_failed": 1, "boards_skipped": 0},
      {"platform": "workday", "boards_read": 0, "boards_failed": 0, "boards_skipped": 3}]' then
    raise exception 'FAIL: platforms: %', got -> 'platforms';
  end if;

  select array_agg(a ->> 'token' order by n) into tokens
  from jsonb_array_elements(got -> 'attention') with ordinality as t(a, n);
  if tokens <> array['failing', 'failed-once', 'unread'] or (got ->> 'attention_total')::int <> 3 then
    raise exception 'FAIL: boards that need attention: %', got -> 'attention';
  end if;
  if not got -> 'attention' -> 0 @> '{"company": "Zzon", "platform": "lever",
      "failures_in_a_row": 5, "outcome": "failed", "http_status": 404,
      "error": "<b>HTTP 404</b>"}' then
    raise exception 'FAIL: the latest failure: %', got -> 'attention' -> 0;
  end if;
end $$;
reset role;

-- The list stops at 100; the total doesn't.
insert into public.boards (company_id, platform, token, consecutive_failures)
select c.id, 'icims', 'many-' || n, 2 from public.companies c, generate_series(1, 120) n
where c.slug = 'zz-on';
set local role authenticated;
do $$
declare got jsonb := public.admin_crawl_status();
begin
  if jsonb_array_length(got -> 'attention') <> 100 or (got ->> 'attention_total')::int <> 123
     or got -> 'attention' -> 0 ->> 'token' <> 'failing' then
    raise exception 'FAIL: long list: % of %', jsonb_array_length(got -> 'attention'),
      got -> 'attention_total';
  end if;
end $$;
reset role;

\echo 'admin_crawl_status.test.sql: all assertions passed'
rollback;
