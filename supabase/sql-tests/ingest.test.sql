-- Nightly-crawl write path: lifecycle rules from ADR-0006. Rolled back at the end.
\set ON_ERROR_STOP on
begin;

create function pg_temp.job(id text, title text default 'Product Manager', loc text default 'Malvern, PA')
returns jsonb language sql as $$
  select jsonb_build_object('external_id', id, 'title', title, 'family', 'pm', 'level', 'pm',
    'classifier_version', 't', 'url', 'https://x.test/' || id, 'workplace_type', 'unknown',
    'locations', jsonb_build_array(jsonb_build_object('raw', loc, 'country', 'US',
      'in_philly_metro', loc like 'Malvern%')))
$$;
create function pg_temp.registry(tokens text[], status text default 'active')
returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('slug', 'zz-test', 'name', 'ZZ', 'status', status,
    'inclusion_reason', 't', 'size_band', 'unknown', 'is_tech_heavy', null,
    'boards', (select jsonb_agg(jsonb_build_object('platform', 'lever', 'token', t, 'enabled', true))
               from unnest(tokens) t)))
$$;
-- A board is read once in a run, so every read below gets a run of its own.
create function pg_temp.run() returns bigint language sql as $$
  insert into public.crawl_runs default values returning id
$$;
-- Asks the roles table alone: a join to boards would hide the roles by itself.
create function pg_temp.readable_roles(board bigint) returns int language sql as $$
  select count(*)::int from public.roles r where r.board_id = board
$$;

do $$
declare
  v_board bigint; v_run bigint; v jsonb; r public.roles; old_id bigint; n int; v_bad jsonb;
begin
  -- Registry sync adds boards, then disables one that left the list.
  perform public.sync_registry(pg_temp.registry(array['zz-a', 'zz-b']));
  select count(*) into n from public.sync_registry(pg_temp.registry(array['zz-a'])) s;
  if n <> 1 then raise exception 'FAIL: expected 1 board to crawl, got %', n; end if;
  if (select enabled from public.boards where token = 'zz-b') then
    raise exception 'FAIL: a board that left the registry must be disabled';
  end if;
  begin
    perform public.sync_registry('[]');
    raise exception 'FAIL: an empty registry must be refused';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  select id into v_board from public.boards where token = 'zz-a';

  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete',
    jsonb_build_array(pg_temp.job('1'), pg_temp.job('2', 'Head of Product')));
  if (v->>'opened')::int <> 2 then raise exception 'FAIL: expected 2 opened: %', v; end if;

  -- The boards to crawl come with their number of open roles, 0 when there are none.
  if (select string_agg(s.token || '=' || s.open_roles, ',' order by s.token)
      from public.sync_registry(pg_temp.registry(array['zz-a', 'zz-b'])) s) <> 'zz-a=2,zz-b=0' then
    raise exception 'FAIL: sync_registry must count the open roles of each board';
  end if;
  update public.roles set status = 'closed', closed_at = now()
  where board_id = v_board and external_id = '2';
  select s.open_roles into n from public.sync_registry(pg_temp.registry(array['zz-a'])) s;
  if n <> 1 then raise exception 'FAIL: open_roles counts closed roles: %', n; end if;
  update public.roles set status = 'open', closed_at = null
  where board_id = v_board and external_id = '2';

  -- Failed and truncated fetches never count as an absence, however many there are.
  for i in 1..5 loop
    perform public.ingest_board(pg_temp.run(), v_board, 'failed', '[]');
    perform public.ingest_board(pg_temp.run(), v_board, 'success_truncated', '[]');
  end loop;
  if exists (select 1 from public.roles where board_id = v_board and (status = 'closed' or missed_runs > 0)) then
    raise exception 'FAIL: a failed or truncated fetch moved a role towards closing';
  end if;

  -- A read without a list of jobs is refused, and leaves no trace.
  v_run := pg_temp.run();
  foreach v_bad in array array[null, 'null', '{}', '"1"']::jsonb[] loop
    begin
      perform public.ingest_board(v_run, v_board, 'success_complete', v_bad);
      raise exception 'FAIL: a read with jobs % was accepted', coalesce(v_bad::text, 'NULL');
    exception when invalid_parameter_value then null;
    end;
  end loop;
  if exists (select 1 from public.board_runs where run_id = v_run)
     or exists (select 1 from public.roles where board_id = v_board and missed_runs > 0) then
    raise exception 'FAIL: a refused read was stored';
  end if;

  -- One complete miss keeps the role open.
  v_run := pg_temp.run();
  perform public.ingest_board(v_run, v_board, 'success_complete', jsonb_build_array(pg_temp.job('2')));
  select * into r from public.roles where board_id = v_board and external_id = '1';
  if r.status <> 'open' or r.missed_runs <> 1 then raise exception 'FAIL: closed after one miss'; end if;

  -- The crawler repeats a call whose answer got lost. The same read must not count twice,
  -- whatever the second call says: one miss, nothing closed, one row for the board.
  for i in 1..3 loop
    v := public.ingest_board(v_run, v_board, 'success_complete', jsonb_build_array(pg_temp.job('2')));
    if v <> '{"opened": 0, "updated": 0, "closed": 0, "held": false}' then
      raise exception 'FAIL: a repeated call answered %', v;
    end if;
  end loop;
  v := public.ingest_board(v_run, v_board, 'success_complete', '[]');
  v := public.ingest_board(v_run, v_board, 'failed', '[]');
  select * into r from public.roles where board_id = v_board and external_id = '1';
  if r.status <> 'open' or r.missed_runs <> 1 then
    raise exception 'FAIL: a repeated call counted a second miss (% after %)', r.status, r.missed_runs;
  end if;
  if exists (select 1 from public.roles where board_id = v_board and status = 'closed')
     or (select missed_runs from public.roles where board_id = v_board and external_id = '2') <> 0
     or (select consecutive_failures from public.boards where id = v_board) <> 0 then
    raise exception 'FAIL: a repeated call changed roles or the board';
  end if;
  select count(*) into n from public.board_runs where run_id = v_run and board_id = v_board;
  if n <> 1 then raise exception 'FAIL: % rows for one board in one run', n; end if;
  begin
    insert into public.board_runs (run_id, board_id, outcome) values (v_run, v_board, 'skipped');
    raise exception 'FAIL: the table took a second row for one board in one run';
  exception when unique_violation then null;
  end;

  -- The second miss, in the next run, closes it.
  v_run := pg_temp.run();
  v := public.ingest_board(v_run, v_board, 'success_complete', jsonb_build_array(pg_temp.job('2')));
  if (v->>'closed')::int <> 1 then raise exception 'FAIL: not closed after two misses: %', v; end if;
  old_id := r.id;

  -- The same title and place under a new id is a repost and keeps the original date.
  update public.roles set original_first_seen_at = now() - interval '50 days' where id = old_id;
  v_run := pg_temp.run();
  perform public.ingest_board(v_run, v_board, 'success_complete',
    jsonb_build_array(pg_temp.job('2'), pg_temp.job('3'), pg_temp.job('4', 'Product Manager', 'Austin, TX')));
  select * into r from public.roles where board_id = v_board and external_id = '3';
  if r.repost_of_id is distinct from old_id or r.original_first_seen_at > now() - interval '49 days' then
    raise exception 'FAIL: repost not linked to the original';
  end if;
  if (select repost_of_id from public.roles where board_id = v_board and external_id = '4') is not null then
    raise exception 'FAIL: a different location is not a repost';
  end if;

  -- The same id coming back is a reopen.
  v_run := pg_temp.run();
  perform public.ingest_board(v_run, v_board, 'success_complete', jsonb_build_array(pg_temp.job('1')));
  select * into r from public.roles where id = old_id;
  if r.status <> 'open' or r.closed_at is not null then raise exception 'FAIL: role did not reopen'; end if;

  v := public.finalize_run(v_run, 'succeeded', '{"opened": 3}');
  if not (select is_ghost_suspect from public.roles where board_id = v_board and external_id = '3') then
    raise exception 'FAIL: a repost open 45+ days is a ghost suspect';
  end if;
  if (select is_ghost_suspect from public.roles where id = old_id) then
    raise exception 'FAIL: 50 days open without a repost is not a ghost suspect';
  end if;

  -- The crawler may close a run a second time, with another status. Nothing is applied twice:
  -- the first finishing time and the counts stay, and the roles are as they were.
  update public.crawl_runs set finished_at = now() - interval '1 hour' where id = v_run;
  select count(*) into n from public.roles;
  if public.finalize_run(v_run, 'failed', '{}') <> v then
    raise exception 'FAIL: closing a run twice gave another answer';
  end if;
  if not exists (select 1 from public.crawl_runs c where c.id = v_run and c.status = 'failed'
        and c.finished_at = now() - interval '1 hour' and c.roles_opened = 3
        and c.boards_total = 1 and c.boards_succeeded = 1 and c.boards_failed = 0) then
    raise exception 'FAIL: closing a run twice must change its status and nothing else';
  end if;
  perform public.finalize_run(v_run, 'succeeded', '{"opened": 4, "closed": 1}');
  if not exists (select 1 from public.crawl_runs c where c.id = v_run and c.status = 'succeeded'
        and c.finished_at = now() - interval '1 hour' and c.roles_opened = 4 and c.roles_closed = 1) then
    raise exception 'FAIL: a second closing with counts must store them';
  end if;
  if (select count(*) from public.roles) <> n
     or not (select is_ghost_suspect from public.roles where board_id = v_board and external_id = '3')
     or (select is_ghost_suspect from public.roles where id = old_id) then
    raise exception 'FAIL: closing a run twice changed roles';
  end if;
end $$;

-- Mass drops (ADR-0006, amendment). A complete read that lacks more than half of a board's
-- open roles, on a board with at least 3, isn't believed for three reads in a row.
create function pg_temp.board(p_token text, role_count int) returns bigint language plpgsql as $$
declare v_board bigint; v jsonb;
begin
  insert into public.boards (company_id, platform, token)
  select id, 'lever', p_token from public.companies where slug = 'zz-test' returning id into v_board;
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete',
    (select jsonb_agg(pg_temp.job(p_token || i, 'Product Manager ' || i)) from generate_series(1, role_count) i));
  if (v->>'opened')::int <> role_count or (v->>'held')::boolean then
    raise exception 'FAIL: board % did not start with % roles: %', p_token, role_count, v;
  end if;
  return v_board;
end $$;
-- "open/roles that missed a read/closed/streak" for a board.
create function pg_temp.state(board bigint) returns text language sql as $$
  select count(*) filter (where r.status = 'open') || '/' || count(*) filter (where r.missed_runs > 0)
    || '/' || count(*) filter (where r.status = 'closed')
    || '/' || (select b.drop_streak from public.boards b where b.id = board)
  from public.roles r where r.board_id = board
$$;

do $$
declare
  v_board bigint; v_run bigint; v jsonb;
begin
  -- Four roles, then none: held three times, counted on the fourth, closed on the fifth.
  v_board := pg_temp.board('zz-drop', 4);
  for i in 1..3 loop
    v_run := pg_temp.run();
    v := public.ingest_board(v_run, v_board, 'success_complete', '[]');
    if not (v->>'held')::boolean or v->>'closed' <> '0' or pg_temp.state(v_board) <> '4/0/0/' || i then
      raise exception 'FAIL: empty read % was not held: % %', i, v, pg_temp.state(v_board);
    end if;
    -- A repeated call is still the same read.
    v := public.ingest_board(v_run, v_board, 'success_complete', '[]');
    if (v->>'held')::boolean or pg_temp.state(v_board) <> '4/0/0/' || i then
      raise exception 'FAIL: a repeated call moved the streak: %', pg_temp.state(v_board);
    end if;
    -- Reads that say nothing about the roles don't move it either.
    perform public.ingest_board(pg_temp.run(), v_board, 'failed', '[]');
    perform public.ingest_board(pg_temp.run(), v_board, 'skipped', '[]');
    perform public.ingest_board(pg_temp.run(), v_board, 'success_truncated', '[]');
    if pg_temp.state(v_board) <> '4/0/0/' || i then
      raise exception 'FAIL: a failed, skipped or truncated read moved the streak: %', pg_temp.state(v_board);
    end if;
  end loop;
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete', '[]');
  if (v->>'held')::boolean or v->>'closed' <> '0' or pg_temp.state(v_board) <> '4/4/0/4' then
    raise exception 'FAIL: the fourth empty read must count misses: % %', v, pg_temp.state(v_board);
  end if;
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete', '[]');
  if (v->>'held')::boolean or v->>'closed' <> '4' or pg_temp.state(v_board) <> '0/4/4/5' then
    raise exception 'FAIL: the fifth empty read must close the roles: % %', v, pg_temp.state(v_board);
  end if;

  -- One ordinary complete read in between starts the count again.
  v_board := pg_temp.board('zz-reset', 4);
  for i in 1..2 loop
    perform public.ingest_board(pg_temp.run(), v_board, 'success_complete', '[]');
  end loop;
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete',
    (select jsonb_agg(pg_temp.job('zz-reset' || i, 'Product Manager ' || i)) from generate_series(1, 4) i));
  if (v->>'held')::boolean or v->>'updated' <> '4' or pg_temp.state(v_board) <> '4/0/0/0' then
    raise exception 'FAIL: a full read must end the streak: % %', v, pg_temp.state(v_board);
  end if;
  for i in 1..3 loop
    v := public.ingest_board(pg_temp.run(), v_board, 'success_complete', '[]');
    if not (v->>'held')::boolean or pg_temp.state(v_board) <> '4/0/0/' || i then
      raise exception 'FAIL: after a full read, empty read % was not held: %', i, pg_temp.state(v_board);
    end if;
  end loop;

  -- A held read still stores what it did find, as a truncated read does.
  v := public.ingest_board(pg_temp.run(), pg_temp.board('zz-partial', 4), 'success_complete',
    jsonb_build_array(pg_temp.job('zz-partial1', 'Product Manager 1'), pg_temp.job('zz-new')));
  if v <> '{"opened": 1, "updated": 1, "closed": 0, "held": true}' then
    raise exception 'FAIL: a held read must store the roles it found: %', v;
  end if;

  -- Two roles are too few to tell: never held, closed after two misses as before.
  v_board := pg_temp.board('zz-small', 2);
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete', '[]');
  if (v->>'held')::boolean or pg_temp.state(v_board) <> '2/2/0/0' then
    raise exception 'FAIL: a board with 2 roles was held: % %', v, pg_temp.state(v_board);
  end if;
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete', '[]');
  if (v->>'held')::boolean or pg_temp.state(v_board) <> '0/2/2/0' then
    raise exception 'FAIL: a board with 2 roles did not close them: % %', v, pg_temp.state(v_board);
  end if;

  -- One of four gone is an ordinary night; so is exactly half.
  v_board := pg_temp.board('zz-one', 4);
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete',
    (select jsonb_agg(pg_temp.job('zz-one' || i, 'Product Manager ' || i)) from generate_series(1, 3) i));
  if (v->>'held')::boolean or pg_temp.state(v_board) <> '4/1/0/0' then
    raise exception 'FAIL: losing 1 role of 4 was held: % %', v, pg_temp.state(v_board);
  end if;
  v_board := pg_temp.board('zz-half', 4);
  v := public.ingest_board(pg_temp.run(), v_board, 'success_complete',
    (select jsonb_agg(pg_temp.job('zz-half' || i, 'Product Manager ' || i)) from generate_series(1, 2) i));
  if (v->>'held')::boolean or pg_temp.state(v_board) <> '4/2/0/0' then
    raise exception 'FAIL: losing 2 roles of 4 was held: % %', v, pg_temp.state(v_board);
  end if;
end $$;

-- The crawler's own role can do a whole run with no table grants, as in production.
do $$
begin
  if has_table_privilege('service_role', 'public.crawl_runs', 'INSERT') then
    raise notice 'service_role has table grants here; production does not';
  end if;
end $$;
revoke all on all tables in schema public from service_role;
-- New functions are closed to everybody but their owner (20261230000005), these helpers too.
do $$ begin
  execute format('grant execute on all functions in schema %I to service_role, authenticated',
    (select nspname from pg_namespace where oid = pg_my_temp_schema()));
end $$;
set local role service_role;
do $$
declare v_run bigint; v_board bigint;
begin
  select id into v_board from public.sync_registry(pg_temp.registry(array['zz-a'])) limit 1;
  v_run := public.start_run();
  perform public.ingest_board(v_run, v_board, 'success_complete', jsonb_build_array(pg_temp.job('1')));
  perform public.finalize_run(v_run, 'succeeded', '{}');
end $$;
reset role;

-- Members can't reach the write path.
set local role authenticated;
do $$
begin
  perform public.start_run();
  raise exception 'FAIL: a member could write crawl data';
exception when insufficient_privilege then null;
end $$;
reset role;

-- Pausing and takedowns (OPERATIONS "Handle a takedown"). A member reads the roles from the
-- table until the registry says otherwise.
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'member-a@example.test');
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);

do $$
declare
  v_board bigint; v_roles bigint[]; n int; v_open int; v_locations int;
begin
  select id into v_board from public.boards where token = 'zz-a';
  select count(*) into v_open from public.roles where board_id = v_board and status = 'open';
  select array_agg(id) into v_roles from public.roles where board_id = v_board;
  if v_open = 0 then raise exception 'FAIL: the takedown test needs open roles'; end if;
  set local role authenticated;
  n := pg_temp.readable_roles(v_board);
  select count(*) into v_locations from public.role_locations l where l.role_id = any (v_roles);
  reset role;
  if n <> v_open or v_locations < v_open then
    raise exception 'FAIL: a member reads % of % open roles, and % places', n, v_open, v_locations;
  end if;

  -- A paused company: hidden at once, and nothing is closed, because it may come back.
  select count(*) into n from public.sync_registry(pg_temp.registry(array['zz-a'], 'paused'));
  if n <> 0 then raise exception 'FAIL: a paused company''s board is still crawled'; end if;
  if (select count(*) from public.roles where board_id = v_board and status = 'open' and board_inactive)
     <> v_open then
    raise exception 'FAIL: pausing a company must hide its roles and keep them open';
  end if;
  set local role authenticated;
  n := pg_temp.readable_roles(v_board);
  select count(*) into v_locations from public.role_locations l where l.role_id = any (v_roles);
  reset role;
  if n <> 0 or v_locations <> 0 then
    raise exception 'FAIL: a member reads % roles and % places of a paused company', n, v_locations;
  end if;

  -- Back again: the same roles, as they were.
  perform public.sync_registry(pg_temp.registry(array['zz-a']));
  set local role authenticated;
  n := pg_temp.readable_roles(v_board);
  reset role;
  if n <> v_open then raise exception 'FAIL: % of % roles came back after the pause', n, v_open; end if;

  -- A board that left the registry: hidden, kept open.
  perform public.sync_registry(pg_temp.registry(array['zz-b']));
  if (select count(*) from public.roles where board_id = v_board and status = 'open' and board_inactive)
     <> v_open then
    raise exception 'FAIL: a board that left the registry must hide its roles and keep them open';
  end if;
  set local role authenticated;
  n := pg_temp.readable_roles(v_board);
  reset role;
  if n <> 0 then raise exception 'FAIL: a member reads % roles of a disabled board', n; end if;

  -- A takedown: every role is closed now, so that retention deletes it.
  select count(*) into n from public.sync_registry(pg_temp.registry(array['zz-a', 'zz-b'], 'excluded'));
  if n <> 0 then raise exception 'FAIL: an excluded company''s board is still crawled'; end if;
  if exists (select 1 from public.roles r join public.boards b on b.id = r.board_id
             where b.token like 'zz-%' and (r.status <> 'closed' or r.closed_at is null
               or r.closed_at < now() - interval '1 minute' or not r.board_inactive)) then
    raise exception 'FAIL: an excluded company''s roles must be closed';
  end if;
  set local role authenticated;
  n := pg_temp.readable_roles(v_board);
  reset role;
  if n <> 0 then raise exception 'FAIL: a member reads % roles of an excluded company', n; end if;

  -- Retention then treats them like any other closed role.
  update public.roles set closed_at = now() - interval '181 days' where board_id = v_board;
  perform public.finalize_run(pg_temp.run(), 'succeeded', '{}');
  if exists (select 1 from public.roles where board_id = v_board) then
    raise exception 'FAIL: retention kept the roles of an excluded company';
  end if;
end $$;

\echo 'ingest.test.sql: all assertions passed'
rollback;
