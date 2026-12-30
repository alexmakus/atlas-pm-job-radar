-- RLS and constraint tests (TEST_PLAN §2). Plain SQL: any failed assertion raises
-- an exception and psql (ON_ERROR_STOP) exits non-zero. Everything runs in one
-- transaction and is rolled back. Users are synthetic (no real emails).
\set ON_ERROR_STOP on
begin;

-- Fixtures (as the table owner, bypassing RLS).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'member-b@example.test'),
  ('00000000-0000-0000-0000-00000000000c', 'removed@example.test'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@example.test');

do $$
begin
  if (select count(*) from public.members) <> 4 then
    raise exception 'FAIL: members rows are created by the auth.users trigger';
  end if;
end $$;

update public.members set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000ad';
-- Removed from the members, with a token that still works until it expires.
delete from public.members where user_id = '00000000-0000-0000-0000-00000000000c';

insert into public.companies (slug, name, status) values
  ('acme-software', 'Acme Software', 'active'),
  ('paused-co', 'Paused Co', 'paused'),
  ('excluded-co', 'Excluded Co', 'excluded');

-- One board each, plus one that Acme no longer uses. Only Acme's own board is in use.
insert into public.boards (company_id, platform, token, enabled)
select id, 'greenhouse', slug, status = 'active' from public.companies;
insert into public.boards (company_id, platform, token, enabled)
select id, 'lever', 'acme-old', false from public.companies where slug = 'acme-software';

-- board_inactive is what sync_registry sets on the roles of a board that isn't in use.
insert into public.roles (board_id, external_id, title, family, level, classifier_version, url, status, closed_at, description_excerpt, board_inactive)
select b.id, x.ext, x.title, 'pm', 'director', 'test', 'https://example.test/' || x.ext, x.status,
       case when x.status = 'closed' then now() end, 'Own the roadmap for our platform.', not b.enabled
from public.boards b
join (values
  ('acme-software', 'open-1', 'Director of Product', 'open'),
  ('acme-software', 'closed-1', 'Senior PM', 'closed'),
  ('acme-old', 'old-board-1', 'Product Manager', 'open'),
  ('paused-co', 'paused-1', 'Product Manager', 'open'),
  ('excluded-co', 'excluded-1', 'Product Manager', 'open')
) as x(token, ext, title, status) on x.token = b.token;

insert into public.role_locations (role_id, raw, country, region)
select id, 'Malvern, PA', 'US', 'PA' from public.roles;

insert into public.saved_searches (user_id, name, filters) values
  ('00000000-0000-0000-0000-00000000000a', 'A search', '{"level":["director"]}'),
  ('00000000-0000-0000-0000-00000000000b', 'B search', '{}');

insert into public.crawl_runs default values;

-- search_tsv is maintained by trigger and includes the company name.
do $$
begin
  if not exists (
    select 1 from public.roles where search_tsv @@ to_tsquery('english', 'acme & roadmap')
  ) then
    raise exception 'FAIL: search_tsv should cover company name and excerpt';
  end if;
end $$;

-- A closed role must carry closed_at (and vice versa).
do $$
begin
  begin
    update public.roles set status = 'closed' where external_id = 'open-1';
    raise exception 'FAIL: closing a role without closed_at should be rejected';
  exception when check_violation then null;
  end;
end $$;

-- ---------------------------------------------------------------------------
-- Anonymous: no access to anything.
-- ---------------------------------------------------------------------------
set local role anon;
do $$
begin
  begin
    perform 1 from public.roles limit 1;
    raise exception 'FAIL: anon must not read roles';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.saved_searches limit 1;
    raise exception 'FAIL: anon must not read saved_searches';
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Member A.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from public.companies;
  if n <> 1 then raise exception 'FAIL: member sees % companies, expected 1 active', n; end if;

  select count(*) into n from public.boards;
  if n <> 1 then raise exception 'FAIL: member sees % boards, expected 1', n; end if;

  select count(*) into n from public.roles;
  if n <> 1 then raise exception 'FAIL: member sees % roles, expected 1 open', n; end if;

  -- Takedowns and kill switches hold on the tables too, not only in search: an open role is
  -- unreadable when its board is disabled or its company paused or excluded.
  select count(*) into n from public.roles
  where external_id in ('old-board-1', 'paused-1', 'excluded-1', 'closed-1');
  if n <> 0 then raise exception 'FAIL: member reads % hidden or closed roles', n; end if;
  if (select string_agg(external_id, ',') from public.roles) <> 'open-1' then
    raise exception 'FAIL: member reads the wrong role';
  end if;

  select count(*) into n from public.role_locations;
  if n <> 1 then raise exception 'FAIL: member sees % role locations, expected 1', n; end if;

  if not public.is_member() or public.is_admin() then
    raise exception 'FAIL: a member is a member and not an admin';
  end if;

  select count(*) into n from public.crawl_runs;
  if n <> 0 then raise exception 'FAIL: member must not see crawl_runs'; end if;

  select count(*) into n from public.members;
  if n <> 1 then raise exception 'FAIL: member sees % members rows, expected only own', n; end if;

  select count(*) into n from public.saved_searches;
  if n <> 1 then raise exception 'FAIL: member sees % saved searches, expected only own', n; end if;

  -- Cannot write into another member's saved searches.
  begin
    insert into public.saved_searches (user_id, name) values ('00000000-0000-0000-0000-00000000000b', 'sneaky');
    raise exception 'FAIL: member inserted a saved search for someone else';
  exception when insufficient_privilege then null;
  end;

  update public.saved_searches set name = 'hijack' where user_id = '00000000-0000-0000-0000-00000000000b';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'FAIL: member updated another member''s saved search'; end if;

  -- Cannot promote themselves.
  begin
    update public.members set role = 'admin' where user_id = auth.uid();
    raise exception 'FAIL: member changed own role';
  exception when insufficient_privilege then null;
  end;

  -- Can change own digest preference.
  update public.members set digest_frequency = 'daily' where user_id = auth.uid();
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: member could not update own digest_frequency'; end if;

  -- Cannot write to the catalog.
  begin
    insert into public.companies (slug, name) values ('x', 'X');
    raise exception 'FAIL: member wrote to companies';
  exception when insufficient_privilege then null;
  end;

  -- Saved-search limit: 10 per member.
  for i in 2..10 loop
    insert into public.saved_searches (name) values ('s' || i);
  end loop;
  begin
    insert into public.saved_searches (name) values ('eleventh');
    raise exception 'FAIL: 11th saved search accepted';
  exception when check_violation then null;
  end;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Signed in, but not a member: a removed member's token, or a user who never had a row.
-- The catalog is closed on the tables and in the functions.
-- ---------------------------------------------------------------------------
do $$
declare
  v_sub text; v_table text; v_call text; n int;
begin
  foreach v_sub in array array['00000000-0000-0000-0000-00000000000c',
                               '00000000-0000-0000-0000-0000000000ff'] loop
    perform set_config('request.jwt.claims',
      format('{"sub":"%s","role":"authenticated"}', v_sub), true);
    set local role authenticated;

    if public.is_member() or public.is_admin() then
      raise exception 'FAIL: % counts as a member', v_sub;
    end if;
    foreach v_table in array array['companies', 'boards', 'roles', 'role_locations', 'crawl_runs',
        'board_runs', 'role_observations', 'members', 'saved_searches', 'digest_sends'] loop
      execute format('select count(*) from public.%I', v_table) into n;
      if n <> 0 then raise exception 'FAIL: % reads % rows of %', v_sub, n, v_table; end if;
    end loop;
    foreach v_call in array array['search_roles()', 'search_roles(''{"q": "product"}'')',
        'search_facets()', 'find_companies(''acme'')', 'role_detail(1)', 'catalog_status()',
        'posting_source(1)', 'admin_crawl_status()'] loop
      begin
        execute 'select public.' || v_call;
        raise exception 'FAIL: % could call %', v_sub, v_call;
      exception when insufficient_privilege then null;
      end;
    end loop;
    reset role;
  end loop;
end $$;

-- Signed out: can't even ask.
set local role anon;
do $$
begin
  perform public.is_member();
  raise exception 'FAIL: anon may call is_member';
exception when insufficient_privilege then null;
end $$;
reset role;

-- ---------------------------------------------------------------------------
-- Admin: sees the whole catalog and crawl metadata, but not others' saved searches.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from public.companies;
  if n <> 3 then raise exception 'FAIL: admin sees % companies, expected 3', n; end if;
  select count(*) into n from public.boards;
  if n <> 4 then raise exception 'FAIL: admin sees % boards, expected 4', n; end if;
  select count(*) into n from public.roles;
  if n <> 5 then raise exception 'FAIL: admin sees % roles, expected 5', n; end if;
  select count(*) into n from public.role_locations;
  if n <> 5 then raise exception 'FAIL: admin sees % role locations, expected 5', n; end if;
  select count(*) into n from public.crawl_runs;
  if n <> 1 then raise exception 'FAIL: admin should see crawl_runs'; end if;
  select count(*) into n from public.saved_searches;
  if n <> 0 then raise exception 'FAIL: admin must not see members'' saved searches'; end if;
end $$;
reset role;

\echo 'rls.test.sql: all assertions passed'
rollback;
