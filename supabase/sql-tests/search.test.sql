-- search_roles and search_facets as a signed-in member (PRD §6.2, WEB-12). Rolled back at the end.
\set ON_ERROR_STOP on
begin;
\o /dev/null

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.test'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@example.test');
update public.members set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000ad';

insert into public.companies (slug, name, industry, status, is_philly_curated) values
  ('zz-local', 'Zzlocal', 'Fintech', 'active', true),
  ('zz-far', 'Zzfar', 'Gaming', 'active', false),
  ('zz-paused', 'Zzpaused', 'Gaming', 'paused', false),
  ('zz-off', 'Zzoff', 'Gaming', 'active', false);
insert into public.boards (company_id, platform, token, enabled)
select id, 'lever', slug, slug <> 'zz-off' from public.companies where slug like 'zz-%';

-- One row per role: ext, company, title, family, level, workplace, scope, pay, days listed, excerpt.
create temp table fx (ext text, slug text, title text, family text, level text, wp text,
  scope text, pay_min int, pay_max int, cur text, days int, excerpt text) on commit drop;
insert into fx values
  ('malvern', 'zz-local', 'Senior Product Manager, Payments', 'pm', 'senior', 'hybrid', null, 150000, 180000, 'USD', 1, 'Cards.'),
  ('locrem', 'zz-local', 'Director of Product', 'pm', 'director', 'remote', 'us', 200000, 240000, 'USD', 2, 'Payments strategy, payments, payments.'),
  ('austin', 'zz-far', 'Product Manager', 'pm', 'pm', 'onsite', null, null, null, null, 3, 'Own the AI platform.'),
  ('toronto', 'zz-far', 'Group Product Manager', 'pm', 'group_manager', 'onsite', null, 160000, 190000, 'CAD', 40, 'Air travel.'),
  ('multi', 'zz-far', 'Product Owner', 'po', 'pm', 'unknown', null, null, 120000, 'USD', 100, ''),
  ('closed', 'zz-far', 'Product Manager, Closed', 'pm', 'pm', 'onsite', null, null, null, null, 1, ''),
  ('paused', 'zz-paused', 'Product Manager', 'pm', 'pm', 'onsite', null, null, null, null, 1, ''),
  ('off', 'zz-off', 'Product Manager', 'pm', 'pm', 'onsite', null, null, null, null, 1, '');
insert into public.roles (board_id, external_id, title, family, level, classifier_version, url,
  workplace_type, remote_scope, pay_min, pay_max, pay_currency, description_excerpt,
  employer_posted_at, posted_at_precision, original_first_seen_at, status, closed_at)
select b.id, f.ext, f.title, f.family, f.level, 't', 'https://x.test/' || f.ext, f.wp, f.scope,
  f.pay_min, f.pay_max, f.cur, f.excerpt, now() - make_interval(days => f.days), 'exact',
  now() - make_interval(days => f.days),
  case when f.ext = 'closed' then 'closed' else 'open' end,
  case when f.ext = 'closed' then now() end
from fx f join public.boards b on b.token = f.slug;
update public.roles set is_ghost_suspect = true where external_id = 'multi';
insert into public.role_locations (role_id, raw, country, region, ca_hub, in_philly_metro, is_remote)
select r.id, l.raw, l.country, l.region, l.hub, l.philly, l.remote
from (values
  ('malvern', 'Malvern, PA', 'US', 'PA', null, true, false),
  ('locrem', 'Remote - US', 'US', null, null, false, true),
  ('austin', 'Austin, TX', 'US', 'TX', null, false, false),
  ('toronto', 'Toronto, ON', 'CA', 'ON', 'toronto', false, false),
  ('multi', 'Pittsburgh, PA', 'US', 'PA', null, false, false),
  ('multi', 'Ottawa, ON', 'CA', 'ON', 'ottawa', false, false)
) as l(ext, raw, country, region, hub, philly, remote)
join public.roles r on r.external_id = l.ext;

-- The external ids of a result page, in order. Limited to this test's companies.
create function pg_temp.hits(f jsonb, extra text default null) returns text language sql as $$
  select coalesce(string_agg(replace(r ->> 'url', 'https://x.test/', ''), ',' order by n), '')
  from jsonb_array_elements(public.search_roles(
    '{"company": ["zz-local", "zz-far", "zz-paused", "zz-off"]}'::jsonb || f) -> 'roles')
    with ordinality as t(r, n)
$$;
create function pg_temp.expect(label text, f jsonb, want text) returns void language plpgsql as $$
declare got text := pg_temp.hits(f);
begin
  if got is distinct from want then
    raise exception 'FAIL: %: expected [%], got [%]', label, want, got;
  end if;
end $$;
create function pg_temp.refused(label text, f jsonb, state text) returns void language plpgsql as $$
begin
  begin
    perform public.search_roles(f);
  exception when others then
    if sqlstate = state then return; end if;
    raise exception 'FAIL: %: expected error %, got % (%)', label, state, sqlstate, sqlerrm;
  end;
  raise exception 'FAIL: %: was accepted', label;
end $$;
create function pg_temp.facets_refused(label text, f jsonb, state text) returns void language plpgsql as $$
begin
  begin
    perform public.search_facets(f);
  exception when others then
    if sqlstate = state then return; end if;
    raise exception 'FAIL: facets, %: expected error %, got % (%)', label, state, sqlstate, sqlerrm;
  end;
  raise exception 'FAIL: facets, %: was accepted', label;
end $$;
-- Every option's count must be the total search_roles gives for that option and the other filters.
create function pg_temp.agrees(f jsonb) returns void language plpgsql as $$
declare
  counts jsonb; facet text; opts text[]; opt text; got int; want int;
begin
  f := '{"company": ["zz-local", "zz-far", "zz-paused", "zz-off"]}'::jsonb || f;
  counts := public.search_facets(f);
  for facet, opts in values
    ('level', array['apm', 'pm', 'senior', 'lead_principal_staff', 'group_manager', 'director',
      'senior_director', 'vp', 'head_cpo']),
    ('family', array['pm', 'po', 'tpm', 'leadership']),
    ('workplace', array['remote', 'hybrid', 'onsite', 'unknown']),
    ('region', array['PA', 'TX', 'ON', 'NY', 'toronto', 'ottawa', 'calgary', 'philly',
      'philly_remote'])
  loop
    if exists (select 1 from jsonb_object_keys(counts -> facet) k where k <> all (opts)) then
      raise exception 'FAIL: % has an unexpected option: %', facet, counts -> facet;
    end if;
    foreach opt in array opts loop
      got := coalesce((counts -> facet ->> opt)::int, 0);
      want := (public.search_roles(f || jsonb_build_object(facet, jsonb_build_array(opt)), null, 1)
        ->> 'total')::int;
      if got <> want then
        raise exception 'FAIL: % % with %: counted %, search finds %', facet, opt, f, got, want;
      end if;
    end loop;
  end loop;
end $$;
do $$ begin
  execute format('grant usage on schema %I to anon, authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
  -- New functions are closed to everybody but their owner (20261230000005), these too.
  execute format('grant execute on all functions in schema %I to anon, authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
end $$;

-- Signed out: refused, both as anon and with a member role but no user.
set local role anon;
select pg_temp.refused('anon', '{}', '42501');
select pg_temp.facets_refused('anon', '{}', '42501');
reset role;
set local role authenticated;
select pg_temp.refused('no user', '{}', '42501');
select pg_temp.facets_refused('no user', '{}', '42501');
reset role;

select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
set local role authenticated;

select pg_temp.expect('open roles, newest first', '{}', 'malvern,locrem,austin,toronto,multi');
select pg_temp.expect('empty lists and blank text mean any', '{"level": [], "q": "  "}', 'malvern,locrem,austin,toronto,multi');

-- Each filter.
select pg_temp.expect('level', '{"level": ["director", "senior"]}', 'malvern,locrem');
select pg_temp.expect('family', '{"family": ["po"]}', 'multi');
select pg_temp.expect('workplace', '{"workplace": ["remote", "hybrid"]}', 'malvern,locrem');
select pg_temp.expect('industry', '{"industry": ["Fintech"]}', 'malvern,locrem');
select pg_temp.expect('company', '{"company": ["zz-local"]}', 'malvern,locrem');
select pg_temp.expect('country', '{"country": ["CA"]}', 'toronto,multi');
select pg_temp.expect('state', '{"region": ["PA"]}', 'malvern,multi');
select pg_temp.expect('state or hub', '{"region": ["TX", "ottawa"]}', 'austin,multi');
select pg_temp.expect('country and region on one location', '{"country": ["CA"], "region": ["PA"]}', '');
select pg_temp.expect('philly', '{"region": ["philly"]}', 'malvern');
select pg_temp.expect('philly remote group', '{"region": ["philly_remote"]}', 'locrem');
select pg_temp.expect('both philly groups', '{"region": ["philly", "philly_remote"]}', 'malvern,locrem');
select pg_temp.expect('pay floor uses the top of the band', '{"pay_min": 175000}', 'malvern,locrem,toronto');
select pg_temp.expect('pay floor plus unknown', '{"pay_min": 200000, "include_unknown_pay": true}', 'locrem,austin');
select pg_temp.expect('posted within', '{"posted_within_days": 7}', 'malvern,locrem,austin');
select pg_temp.expect('first seen since', '{"first_seen_since": "2999-01-01"}', '');
select pg_temp.expect('hide ghosts', '{"hide_ghost": true}', 'malvern,locrem,austin,toronto');
select pg_temp.expect('filters combine with AND', '{"level": ["pm"], "country": ["US"], "workplace": ["onsite"]}', 'austin');

-- Keywords.
select pg_temp.expect('title match beats a repeated description match', '{"q": "payments"}', 'malvern,locrem');
select pg_temp.expect('keyword with another sort', '{"q": "payments", "sort": "pay"}', 'locrem,malvern');
select pg_temp.expect('prefix', '{"q": "plat"}', 'austin');
select pg_temp.expect('short words match whole', '{"q": "AI"}', 'austin');
select pg_temp.expect('company name', '{"q": "zzlocal director"}', 'locrem');
select pg_temp.expect('all words needed', '{"q": "payments austin"}', '');
select pg_temp.expect('stop words are ignored', '{"q": "director of the product"}', 'locrem');
select pg_temp.expect('nothing searchable finds nothing', '{"q": "of the"}', '');
select pg_temp.expect('operators are plain text', '{"q": "payments'' & | ! :* (<->"}', 'malvern,locrem');
select pg_temp.expect('pay sort, unknown last', '{"sort": "pay"}', 'locrem,toronto,malvern,multi,austin');

-- Bad input fails loudly.
select pg_temp.refused('misspelt filter', '{"levels": ["pm"]}', '22023');
select pg_temp.refused('list filter as text', '{"level": "pm"}', '22023');
select pg_temp.refused('filters not an object', '[]', '22023');
select pg_temp.refused('unknown sort', '{"sort": "random"}', '22023');

select pg_temp.facets_refused('misspelt filter', '{"levels": ["pm"]}', '22023');
select pg_temp.facets_refused('list filter as text', '{"level": "pm"}', '22023');
select pg_temp.facets_refused('filters not an object', '[]', '22023');

-- Counts beside the filter options (WEB-12). First by hand, then against search_roles.
do $$
declare got jsonb;
begin
  got := public.search_facets('{"company": ["zz-local", "zz-far"], "level": ["pm"], "sort": "pay"}');
  if got <> '{"level": {"senior": 1, "director": 1, "pm": 2, "group_manager": 1},
      "family": {"pm": 1, "po": 1}, "workplace": {"onsite": 1, "unknown": 1},
      "region": {"TX": 1, "PA": 1, "ON": 1, "ottawa": 1}}'::jsonb then
    raise exception 'FAIL: counts with a level chosen: %', got;
  end if;
  got := public.search_facets('{"q": "of the"}');
  if got <> '{"level": {}, "family": {}, "workplace": {}, "region": {}}'::jsonb then
    raise exception 'FAIL: counts for a search without matches: %', got;
  end if;
end $$;
select pg_temp.agrees(f::jsonb) from (values
  ('{}'), ('{"level": [], "q": "  "}'), ('{"level": ["pm", "senior"]}'), ('{"family": ["po"]}'),
  ('{"workplace": ["remote"]}'), ('{"workplace": ["unknown", "hybrid"], "level": ["pm"]}'),
  ('{"region": ["PA"]}'), ('{"region": ["philly"]}'), ('{"region": ["philly_remote"]}'),
  ('{"region": ["philly", "ottawa"], "level": ["senior"]}'), ('{"region": ["philly_remote", "TX"]}'),
  ('{"country": ["US"]}'), ('{"country": ["CA"]}'), ('{"country": ["CA"], "region": ["PA", "ON"]}'),
  ('{"country": ["CA"], "region": ["philly_remote"]}'),
  ('{"industry": ["Fintech"]}'), ('{"company": ["zz-far"]}'),
  ('{"q": "payments"}'), ('{"q": "of the"}'), ('{"q": "product", "region": ["ON"], "sort": "pay"}'),
  ('{"pay_min": 175000}'), ('{"pay_min": 200000, "include_unknown_pay": true}'),
  ('{"posted_within_days": 7}'), ('{"first_seen_since": "2999-01-01"}'), ('{"hide_ghost": true}')
) t(f);

-- Paging returns every role once, in order, for each sort; total comes with page one.
do $$
declare
  f jsonb; page jsonb; cur text; seen text; n int; want text;
begin
  foreach f in array array['{}', '{"sort": "pay"}', '{"q": "product"}']::jsonb[] loop
    f := '{"company": ["zz-local", "zz-far"]}'::jsonb || f;
    want := pg_temp.hits(f);
    cur := null; seen := ''; n := 0;
    loop
      page := public.search_roles(f, cur, 2);
      if n = 0 and (page ->> 'total')::int <> 5 then
        raise exception 'FAIL: total is % for %', page ->> 'total', f;
      elsif n > 0 and page -> 'total' <> 'null'::jsonb then
        raise exception 'FAIL: total should be counted once';
      end if;
      select seen || coalesce(string_agg(',' || replace(r ->> 'url', 'https://x.test/', ''), '' order by o), '')
        into seen from jsonb_array_elements(page -> 'roles') with ordinality as t(r, o);
      cur := page ->> 'next_cursor';
      n := n + 1;
      exit when cur is null or n > 5;
    end loop;
    if n <> 3 or ltrim(seen, ',') <> want then
      raise exception 'FAIL: paging % gave % pages [%], expected [%]', f, n, seen, want;
    end if;
  end loop;

  -- A cursor from another sort, or a made-up one, is refused.
  cur := public.search_roles('{"sort": "pay"}', null, 1) ->> 'next_cursor';
  begin
    perform public.search_roles('{"sort": "newest"}', cur, 1);
    raise exception 'FAIL: cursor from another sort accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.search_roles('{}', 'bm90IGpzb24=', 1);
    raise exception 'FAIL: made-up cursor accepted';
  exception when invalid_parameter_value then null;
  end;
end $$;

-- The fields the list needs (SRCH-1, QUAL-1..5).
do $$
declare r jsonb;
begin
  r := public.search_roles('{"company": ["zz-local"], "level": ["senior"]}') -> 'roles' -> 0;
  if r -> 'company' ->> 'name' <> 'Zzlocal' or (r ->> 'days_open')::int <> 1
     or (r ->> 'pay_max')::int <> 180000 or (r ->> 'is_repost')::boolean
     or r -> 'locations' -> 0 ->> 'raw' <> 'Malvern, PA'
     or not (r ?& array['id', 'title', 'level', 'family', 'workplace_type', 'listed_at',
       'first_seen_at', 'employer_posted_at', 'posted_at_precision', 'is_ghost_suspect', 'url']) then
    raise exception 'FAIL: result fields: %', r;
  end if;
end $$;
reset role;

-- An admin searches the same catalog as members, though they can read closed roles.
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
set local role authenticated;
select pg_temp.expect('admin sees what members see', '{}', 'malvern,locrem,austin,toronto,multi');
select pg_temp.agrees('{}');
reset role;

\echo 'search.test.sql: all assertions passed'
rollback;
