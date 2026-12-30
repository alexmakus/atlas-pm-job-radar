-- What a connected AI app may do (PRD §6.4, ADR-0009). Same conventions as rls.test.sql:
-- a failed assertion raises, and everything is rolled back. The API itself is covered by
-- apps/web/e2e/mcp.e2e.ts.
\set ON_ERROR_STOP on
begin;

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.test');

insert into public.companies (slug, name, status, website) values
  ('zz-alder-bank', 'ZZ Alder Bank', 'active', 'https://alder.example.test'),
  ('zz-new-alder', 'New ZZ Alder', 'active', null),
  ('zz-odd', 'ZZ 100%_Odd', 'active', null),
  ('zz-alder-paused', 'ZZ Alder Paused', 'paused', null);
insert into public.boards (company_id, platform, token, enabled)
select id, 'greenhouse', slug || x.suffix, x.enabled from public.companies
cross join (values ('', true), ('-off', false)) as x(suffix, enabled) where slug like 'zz-%';
insert into public.roles (board_id, external_id, title, family, level, classifier_version, url, status, closed_at, board_inactive)
select b.id, x.ext, 'Product Manager', 'pm', 'pm', 'test', 'https://example.test/' || x.ext,
       x.status, case when x.status = 'closed' then now() end, x.inactive
from public.boards b
cross join (values ('a', 'open', false), ('b', 'open', false), ('c', 'closed', false), ('d', 'open', true))
  as x(ext, status, inactive)
where b.token in ('zz-alder-bank', 'zz-alder-bank-off');

-- The API is told to run the check.
do $$
begin
  if not exists (select 1 from pg_db_role_setting s join pg_roles r on r.oid = s.setrole
      where r.rolname = 'authenticator'
        and 'pgrst.db_pre_request=public.check_api_request' = any (s.setconfig)) then
    raise exception 'FAIL: the API does not run check_api_request';
  end if;
end $$;

-- Everyone else passes, whatever they ask for. The check must not break the site or the crawler.
do $$
declare
  v_role text; v_claims text;
begin
  foreach v_role in array array['anon', 'authenticated', 'service_role'] loop
    foreach v_claims in array array['', '{}', '{"sub":"00000000-0000-0000-0000-00000000000a"}'] loop
      perform set_config('request.jwt.claims', v_claims, true);
      perform set_config('request.path', '/saved_searches', true);
      execute format('set local role %I', v_role);
      perform public.check_api_request();
      reset role;
    end loop;
  end loop;
end $$;

select set_config('request.jwt.claims',
  '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","client_id":"app"}', true);
set local role authenticated;
do $$
declare
  v_path text;
begin
  foreach v_path in array array['/rpc/search_roles', '/rpc/search_facets', '/rpc/role_detail',
                                '/rpc/find_companies', '/rpc/posting_source'] loop
    perform set_config('request.path', v_path, true);
    perform public.check_api_request();
  end loop;

  foreach v_path in array array['', '/', '/members', '/saved_searches', '/companies', '/rpc/graphql',
      '/rpc/admin_crawl_status', '/rpc/is_admin', '//rpc/search_roles', '/rpc/search_roles/'] loop
    perform set_config('request.path', v_path, true);
    begin
      perform public.check_api_request();
      raise exception 'FAIL: an app may ask for "%"', v_path;
    exception when insufficient_privilege then null;
    end;
  end loop;
end $$;

-- The app's token is its member's, so the members-only check lets it search.
do $$
begin
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated","client_id":"app"}', true);
  if (public.search_roles('{"company":["zz-alder-bank"]}') ->> 'total')::int <> 2
     or public.search_facets('{"company":["zz-alder-bank"]}') #>> '{level,pm}' <> '2'
     or jsonb_array_length(public.find_companies('zz alder')) <> 2 then
    raise exception 'FAIL: a member''s app can''t search';
  end if;
  -- The same app after its member was removed.
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated","client_id":"app"}', true);
  begin
    perform public.search_roles('{}');
    raise exception 'FAIL: an app without a member could search';
  exception when insufficient_privilege then null;
  end;
end $$;

-- An empty client_id is still an app's.
do $$
begin
  perform set_config('request.jwt.claims', '{"client_id":null}', true);
  perform set_config('request.path', '/members', true);
  perform public.check_api_request();
  raise exception 'FAIL: a token with an empty client_id passed';
exception when insufficient_privilege then null;
end $$;

-- find_companies, as a member.
do $$
declare
  v jsonb;
begin
  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

  v := public.find_companies(' zz ALDER ');
  if v #>> '{0,slug}' <> 'zz-alder-bank' or v #>> '{1,slug}' <> 'zz-new-alder'
     or jsonb_array_length(v) <> 2 then
    raise exception 'FAIL: expected two companies, the one that starts with the text first: %', v;
  end if;
  if v #>> '{0,open_roles}' <> '2' or v #>> '{1,open_roles}' <> '0' then
    raise exception 'FAIL: open_roles counts closed or hidden roles: %', v;
  end if;
  if (v #>> '{0,open_roles}')::int <>
     (public.search_roles('{"company":["zz-alder-bank"]}') ->> 'total')::int then
    raise exception 'FAIL: open_roles disagrees with search_roles';
  end if;
  if public.find_companies('zz-alder-bank') #>> '{0,name}' <> 'ZZ Alder Bank' then
    raise exception 'FAIL: a slug finds its company';
  end if;
  if jsonb_array_length(public.find_companies('0%_o')) <> 1
     or public.find_companies('z%k') <> '[]' then
    raise exception 'FAIL: %% and _ must be ordinary characters';
  end if;

  begin
    perform public.find_companies('  ');
    raise exception 'FAIL: an empty name lists companies';
  exception when invalid_parameter_value then null;
  end;
  perform set_config('request.jwt.claims', '', true);
  begin
    perform public.find_companies('zz');
    raise exception 'FAIL: find_companies answered without a user';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- posting_source: open, visible roles only, and members only.
do $$
declare
  r record;
  v jsonb;
begin
  for r in
    select o.id, o.external_id, b.token,
      o.external_id in ('a', 'b') and b.token = 'zz-alder-bank' as readable
    from public.roles o join public.boards b on b.id = o.board_id where b.token like 'zz-alder-bank%'
  loop
    perform set_config('request.jwt.claims',
      '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
    set local role authenticated;
    v := public.posting_source(r.id);
    reset role;
    if r.readable is distinct from (v is not null) then
      raise exception 'FAIL: posting_source(% %) = %', r.token, r.external_id, v;
    end if;
    if r.readable and v <> jsonb_build_object('title', 'Product Manager', 'company', 'ZZ Alder Bank',
        'platform', 'greenhouse', 'token', r.token, 'external_id', r.external_id,
        'url', 'https://example.test/' || r.external_id) then
      raise exception 'FAIL: posting_source answers %', v;
    end if;
  end loop;

  perform set_config('request.jwt.claims',
    '{"sub":"00000000-0000-0000-0000-00000000000b","role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform public.posting_source(1);
    raise exception 'FAIL: posting_source answered somebody who is not a member';
  exception when insufficient_privilege then null;
  end;
  reset role;
end $$;

set local role anon;
do $$
begin
  perform public.posting_source(1);
  raise exception 'FAIL: anon may call posting_source';
exception when insufficient_privilege then null;
end $$;
do $$
begin
  perform public.find_companies('zz');
  raise exception 'FAIL: anon may call find_companies';
exception when insufficient_privilege then null;
end $$;
reset role;

\echo 'ai_app_access.test.sql: all assertions passed'
rollback;
