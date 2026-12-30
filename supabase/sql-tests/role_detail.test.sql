-- role_detail and catalog_status as a signed-in member (SRCH-4, WEB-9). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'removed@example.test'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@example.test');
update public.members set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000ad';
-- As after removal: the token still names a user who is no longer a member.
delete from public.members where user_id = '00000000-0000-0000-0000-00000000000c';

insert into public.companies (slug, name, industry, status) values
  ('zz-on', 'Zzon', 'Fintech', 'active'),
  ('zz-paused', 'Zzpaused', null, 'paused'),
  ('zz-off', 'Zzoff', null, 'active');
insert into public.boards (company_id, platform, token, enabled)
select id, 'lever', slug, slug <> 'zz-off' from public.companies where slug like 'zz-%';

insert into public.roles (board_id, external_id, title, family, level, classifier_version, url,
  apply_url, workplace_type, pay_min, pay_max, pay_currency, pay_source, description_excerpt,
  employer_posted_at, posted_at_precision, original_first_seen_at, status, closed_at, board_inactive)
select b.id, x.ext, 'Senior PM ' || x.ext, 'pm', 'senior', 't', 'https://x.test/' || x.ext,
  'https://x.test/apply', 'hybrid', 150000, 180000, 'USD', 'ats_field', '<b>Own</b> payments.',
  now() - interval '50 days', 'day', now() - interval '50 days',
  case when x.closed then 'closed' else 'open' end, case when x.closed then now() end, x.inactive
from (values
  ('open', 'zz-on', false, false),
  ('closed', 'zz-on', true, false),
  ('inactive', 'zz-on', false, true),
  ('paused', 'zz-paused', false, false),
  ('paused-closed', 'zz-paused', true, false),
  ('off', 'zz-off', false, false)
) as x(ext, token, closed, inactive)
join public.boards b on b.token = x.token;
update public.roles set repost_of_id = (select id from public.roles where external_id = 'closed'),
  is_ghost_suspect = true where external_id = 'open' and url = 'https://x.test/open';
insert into public.role_locations (role_id, raw, country, region, city, county_fips, in_philly_metro)
select id, 'Wilmington, DE', 'US', 'DE', 'Wilmington', '10003', true
from public.roles where url like 'https://x.test/%';

-- Ids by name, because members can't look up hidden ones.
create temp table ids on commit drop as
  select external_id as ext, id from public.roles where url like 'https://x.test/%';
create function pg_temp.detail(ext text) returns jsonb language sql as $$
  select public.role_detail((select i.id from ids i where i.ext = $1))
$$;
create function pg_temp.refused(label text, call text) returns void language plpgsql as $$
begin
  begin
    execute 'select ' || call;
  exception when insufficient_privilege then return;
  end;
  raise exception 'FAIL: % could call %', label, call;
end $$;
do $$ begin
  execute format('grant usage on schema %I to anon, authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
  -- New functions are closed to everybody but their owner (20261230000005), these too.
  execute format('grant execute on all functions in schema %I to anon, authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
  grant select on ids to anon, authenticated;
end $$;

-- Signed out, without a user, and with the token of a removed member.
set local role anon;
select pg_temp.refused('anon', 'public.role_detail(1)');
select pg_temp.refused('anon', 'public.catalog_status()');
reset role;
set local role authenticated;
select pg_temp.refused('no user', 'public.role_detail(1)');
select pg_temp.refused('no user', 'public.catalog_status()');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000c","role":"authenticated"}', true);
select pg_temp.refused('removed member', 'public.role_detail(1)');
select pg_temp.refused('removed member', 'public.catalog_status()');

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
do $$
declare
  d jsonb := pg_temp.detail('open');
  listed jsonb := public.search_roles('{"company": ["zz-on"]}') -> 'roles';
  keys text[];
  ext text;
begin
  if d ->> 'status' <> 'open' or d ->> 'description_excerpt' <> '<b>Own</b> payments.'
     or d ->> 'apply_url' <> 'https://x.test/apply' or d ->> 'pay_source' <> 'ats_field'
     or (d ->> 'days_open')::int <> 50 or not (d ->> 'is_repost')::boolean
     or d -> 'locations' -> 0 ->> 'county_fips' <> '10003' then
    raise exception 'FAIL: open role: %', d;
  end if;
  -- The list and the panel must agree: everything in the row is in the detail, unchanged.
  if jsonb_array_length(listed) <> 1 or not d @> (listed -> 0) then
    raise exception 'FAIL: the list says %, the detail says %', listed -> 0, d;
  end if;

  d := pg_temp.detail('closed');
  select array_agg(k order by k) into keys from jsonb_object_keys(d) k;
  if keys <> array['closed_at', 'company', 'id', 'listed_at', 'status', 'title']
     or d ->> 'status' <> 'closed' or d ->> 'closed_at' is null
     or d -> 'company' <> '{"slug": "zz-on", "name": "Zzon"}' then
    raise exception 'FAIL: a closed role must show only title, company and dates: %', d;
  end if;

  foreach ext in array array['inactive', 'paused', 'paused-closed', 'off'] loop
    if pg_temp.detail(ext) is not null then
      raise exception 'FAIL: % role is visible: %', ext, pg_temp.detail(ext);
    end if;
  end loop;
  if public.role_detail(-1) is not null or public.role_detail(null) is not null then
    raise exception 'FAIL: unknown role should be null';
  end if;
end $$;
reset role;

-- Pay comparison (WEB-15): other open, visible roles, same level and currency, 3 or more.
do $$
declare
  board bigint := (select id from public.boards where token = 'zz-on');
  got jsonb;
begin
  -- An empty catalog for this level, whatever else the database holds.
  update public.roles set level = 'vp' where url like 'https://x.test/%';
  if exists (select 1 from public.roles where level = 'vp' and url not like 'https://x.test/%') then
    raise exception 'this test needs a database without other VP roles';
  end if;
  insert into public.roles (board_id, external_id, title, family, level, classifier_version, url,
    pay_min, pay_max, pay_currency) values
    (board, 'p1', 'VP', 'pm', 'vp', 't', 'https://y.test/1', 100000, 140000, 'USD'),  -- 120k
    (board, 'p2', 'VP', 'pm', 'vp', 't', 'https://y.test/2', null, 200000, 'USD'),    -- 200k
    (board, 'p3', 'VP', 'pm', 'vp', 't', 'https://y.test/3', null, null, null),
    (board, 'p4', 'VP', 'pm', 'vp', 't', 'https://y.test/4', 900000, 900000, 'CAD'),
    (board, 'p5', 'PM', 'pm', 'pm', 't', 'https://y.test/5', 900000, 900000, 'USD');
  set local role authenticated;
  got := pg_temp.detail('open');
  reset role;
  if got -> 'pay_comparison' <> 'null'::jsonb then
    raise exception 'FAIL: compared with only two roles: %', got -> 'pay_comparison';
  end if;

  insert into public.roles (board_id, external_id, title, family, level, classifier_version, url,
    pay_min, pay_max, pay_currency) values
    (board, 'p6', 'VP', 'pm', 'vp', 't', 'https://y.test/6', 150000, null, 'USD');    -- 150k
  set local role authenticated;
  got := pg_temp.detail('open');
  reset role;
  if got -> 'pay_comparison' is distinct from '{"others": 3, "median": 150000}'::jsonb then
    raise exception 'FAIL: pay comparison: %', got -> 'pay_comparison';
  end if;

  update public.roles set pay_min = null, pay_max = null where url = 'https://x.test/open';
  set local role authenticated;
  got := pg_temp.detail('open');
  reset role;
  if got -> 'pay_comparison' <> 'null'::jsonb then
    raise exception 'FAIL: a role without pay was compared: %', got -> 'pay_comparison';
  end if;
end $$;

-- An admin gets the same answers as a member.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
set local role authenticated;
do $$ begin
  if pg_temp.detail('open') is null or pg_temp.detail('paused') is not null then
    raise exception 'FAIL: admin should see what members see';
  end if;
end $$;
reset role;

-- catalog_status: the last good crawl; not a running or failed one, and nothing else about it.
delete from public.crawl_runs;
create function pg_temp.crawl_is(label text, want timestamptz) returns void language plpgsql as $$
declare got jsonb;
begin
  set local role authenticated;
  got := public.catalog_status();
  reset role;
  if got is distinct from jsonb_build_object('last_crawl_at', want) then
    raise exception 'FAIL: %: expected %, got %', label, want, got;
  end if;
end $$;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select pg_temp.crawl_is('no crawl yet', null);
insert into public.crawl_runs (started_at, finished_at, status) values
  ('2026-12-01 06:00Z', '2026-12-01 07:00Z', 'succeeded'),
  ('2026-12-02 06:00Z', '2026-12-02 07:00Z', 'succeeded'),
  ('2026-12-03 06:00Z', '2026-12-03 07:00Z', 'failed'),
  ('2026-12-04 06:00Z', null, 'running');
select pg_temp.crawl_is('last good crawl', '2026-12-02 07:00Z');

\echo 'role_detail.test.sql: all assertions passed'
rollback;
