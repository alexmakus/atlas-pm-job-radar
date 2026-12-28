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
create function pg_temp.registry(tokens text[]) returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('slug', 'zz-test', 'name', 'ZZ', 'status', 'active',
    'inclusion_reason', 't', 'size_band', 'unknown', 'is_tech_heavy', null,
    'boards', (select jsonb_agg(jsonb_build_object('platform', 'lever', 'token', t, 'enabled', true))
               from unnest(tokens) t)))
$$;

do $$
declare
  v_board bigint; v_run bigint; v jsonb; r public.roles; old_id bigint; n int;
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
  insert into public.crawl_runs default values returning id into v_run;

  v := public.ingest_board(v_run, v_board, 'success_complete',
    jsonb_build_array(pg_temp.job('1'), pg_temp.job('2', 'Head of Product')));
  if (v->>'opened')::int <> 2 then raise exception 'FAIL: expected 2 opened: %', v; end if;

  -- Failed and truncated fetches never count as an absence, however many there are.
  for i in 1..5 loop
    insert into public.crawl_runs default values returning id into v_run;
    perform public.ingest_board(v_run, v_board, 'failed', '[]');
    perform public.ingest_board(v_run, v_board, 'success_truncated', '[]');
  end loop;
  if exists (select 1 from public.roles where board_id = v_board and (status = 'closed' or missed_runs > 0)) then
    raise exception 'FAIL: a failed or truncated fetch moved a role towards closing';
  end if;

  -- One complete miss keeps the role open; the second closes it.
  perform public.ingest_board(v_run, v_board, 'success_complete', jsonb_build_array(pg_temp.job('2')));
  select * into r from public.roles where board_id = v_board and external_id = '1';
  if r.status <> 'open' or r.missed_runs <> 1 then raise exception 'FAIL: closed after one miss'; end if;
  v := public.ingest_board(v_run, v_board, 'success_complete', jsonb_build_array(pg_temp.job('2')));
  if (v->>'closed')::int <> 1 then raise exception 'FAIL: not closed after two misses: %', v; end if;
  old_id := r.id;

  -- The same title and place under a new id is a repost and keeps the original date.
  update public.roles set original_first_seen_at = now() - interval '50 days' where id = old_id;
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
end $$;

-- The crawler's own role can do a whole run with no table grants, as in production.
do $$
begin
  if has_table_privilege('service_role', 'public.crawl_runs', 'INSERT') then
    raise notice 'service_role has table grants here; production does not';
  end if;
end $$;
revoke all on all tables in schema public from service_role;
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

\echo 'ingest.test.sql: all assertions passed'
rollback;
