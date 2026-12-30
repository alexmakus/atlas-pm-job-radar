-- What a signed-out visitor could reach, read from the catalog (SECURITY_PRIVACY §2). The
-- other tests check the tables and functions they know about; this one fails for anything in
-- schema public that a migration forgot to close, whenever it was added. Nothing is changed
-- except inside the transaction, which is rolled back.
\set ON_ERROR_STOP on
begin;

do $$
declare
  -- The functions anon may run. Keep it this short: the API runs check_api_request() before
  -- every request, as whoever asks. Anything else needs a reason written here.
  v_anon_may_run constant text[] := array['check_api_request()'];
  v_found text;
begin
  -- Row-level security on every table.
  select string_agg(c.relname, ', ' order by c.relname) into v_found
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
    and not c.relrowsecurity;
  if v_found is not null then
    raise exception 'FAIL: tables without row-level security: %', v_found;
  end if;
  if (select count(*) from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind = 'r') < 11 then
    raise exception 'FAIL: the tables of schema public were not found';
  end if;

  -- Nothing for anon on any table, view or sequence, whole or by column.
  select string_agg(c.relname, ', ' order by c.relname) into v_found
  from pg_class c
  where c.relnamespace = 'public'::regnamespace
    and case
      when c.relkind in ('r', 'p', 'v', 'm', 'f') then
        has_table_privilege('anon', c.oid,
          'select, insert, update, delete, truncate, references, trigger')
        or has_any_column_privilege('anon', c.oid, 'select, insert, update, references')
      when c.relkind = 'S' then has_sequence_privilege('anon', c.oid, 'usage, select, update')
      else false
    end;
  if v_found is not null then
    raise exception 'FAIL: anon has rights on: %', v_found;
  end if;

  -- No function for anon but the listed ones. This counts what everybody may run, too.
  select string_agg(f.name, ', ' order by f.name) into v_found
  from (select p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' as name, p.oid
        from pg_proc p where p.pronamespace = 'public'::regnamespace) f
  where has_function_privilege('anon', f.oid, 'execute')
    and f.name <> all (v_anon_may_run);
  if v_found is not null then
    raise exception 'FAIL: anon may run: %. Revoke it from public and anon in a migration', v_found;
  end if;
  -- A listed function that is gone or closed means the list is out of date.
  select string_agg(a.name, ', ') into v_found
  from unnest(v_anon_may_run) as a(name)
  where not exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' = a.name
      and has_function_privilege('anon', p.oid, 'execute'));
  if v_found is not null then
    raise exception 'FAIL: anon should be able to run % and can''t', v_found;
  end if;
end $$;

-- New tables, sequences and functions start closed to anon (20261230000005). The defaults
-- belong to the role that runs the migrations, so this only means something as that role.
do $$
begin
  if (select pg_get_userbyid(c.relowner) from pg_class c where c.oid = 'public.roles'::regclass)
     <> current_user then
    raise notice 'skipped the default-privileges check: not connected as the owner of the tables';
    return;
  end if;

  create table public.zz_privileges_probe (id bigint generated always as identity primary key);
  create function public.zz_privileges_probe() returns int language sql as 'select 1';

  if has_table_privilege('anon', 'public.zz_privileges_probe',
       'select, insert, update, delete, truncate, references, trigger')
     or has_sequence_privilege('anon', 'public.zz_privileges_probe_id_seq', 'usage, select, update')
     or has_function_privilege('anon', 'public.zz_privileges_probe()', 'execute') then
    raise exception 'FAIL: a new table, sequence or function is open to anon by default';
  end if;
end $$;

\echo 'privileges.test.sql: all assertions passed'
rollback;
