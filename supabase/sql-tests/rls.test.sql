-- RLS and constraint tests (TEST_PLAN §2). Plain SQL: any failed assertion raises
-- an exception and psql (ON_ERROR_STOP) exits non-zero. Everything runs in one
-- transaction and is rolled back. Users are synthetic (no real emails).
\set ON_ERROR_STOP on
begin;

-- Fixtures (as the table owner, bypassing RLS).
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.test'),
  ('00000000-0000-0000-0000-00000000000b', 'member-b@example.test'),
  ('00000000-0000-0000-0000-0000000000ad', 'admin@example.test');

do $$
begin
  if (select count(*) from public.members) <> 3 then
    raise exception 'FAIL: members rows are created by the auth.users trigger';
  end if;
end $$;

update public.members set role = 'admin' where user_id = '00000000-0000-0000-0000-0000000000ad';

insert into public.companies (slug, name, status) values
  ('acme-software', 'Acme Software', 'active'),
  ('paused-co', 'Paused Co', 'paused');

insert into public.boards (company_id, platform, token)
select id, 'greenhouse', slug from public.companies;

insert into public.roles (board_id, external_id, title, family, level, classifier_version, url, status, closed_at, description_excerpt)
select b.id, x.ext, x.title, 'pm', 'director', 'test', 'https://example.test/' || x.ext, x.status,
       case when x.status = 'closed' then now() end, 'Own the roadmap for our platform.'
from public.boards b
join public.companies c on c.id = b.company_id and c.slug = 'acme-software'
cross join (values ('open-1', 'Director of Product', 'open'), ('closed-1', 'Senior PM', 'closed')) as x(ext, title, status);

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
-- Admin: sees the whole catalog and crawl metadata, but not others' saved searches.
-- ---------------------------------------------------------------------------
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000ad","role":"authenticated"}', true);
set local role authenticated;
do $$
declare n int;
begin
  select count(*) into n from public.companies;
  if n <> 2 then raise exception 'FAIL: admin sees % companies, expected 2', n; end if;
  select count(*) into n from public.roles;
  if n <> 2 then raise exception 'FAIL: admin sees % roles, expected 2', n; end if;
  select count(*) into n from public.crawl_runs;
  if n <> 1 then raise exception 'FAIL: admin should see crawl_runs'; end if;
  select count(*) into n from public.saved_searches;
  if n <> 0 then raise exception 'FAIL: admin must not see members'' saved searches'; end if;
end $$;
reset role;

\echo 'rls.test.sql: all assertions passed'
rollback;
