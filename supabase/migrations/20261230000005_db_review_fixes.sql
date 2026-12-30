-- 0011: fixes from the database review (ADR-0006, DATA_MODEL §3-§4, SECURITY_PRIVACY §2).
--   1. ingest_board changes nothing when it is called twice for one board in one run.
--   2. Members can't read the roles of a disabled board or an excluded company from the
--      tables, and a takedown closes the roles so that retention deletes them.
--   3. The catalog is for members: a token without a members row reads and finds nothing.
--   4. New tables and functions are closed to signed-out visitors until a migration opens them.
--   5. A board that suddenly lists few or none of its roles is not believed for three nights
--      (ADR-0006, amendment of 2026-12-30).
--   6. sync_registry also says how many open roles each board has, and finalize_run can be
--      called again for the same run.
-- Table changes: one column, boards.drop_streak, and one unique constraint on board_runs (with
-- the index it replaces). sync_registry is dropped and created again, because its rows changed.
--
-- To undo:
--   1, 5. alter table public.board_runs drop constraint board_runs_run_board_key;
--      create index board_runs_run_id_idx on public.board_runs (run_id);
--      then run ingest_board from 20261222000001 again, and
--      alter table public.boards drop column drop_streak;
--      Rows deleted here as duplicates and roles closed by a takedown don't come back by
--      themselves; the next crawl reopens roles.
--   2, 6. drop function public.sync_registry(jsonb); then run sync_registry, its revoke and
--      grant, and finalize_run from 20261222000001 again, and the four "alter policy"
--      statements of 20261215000001 and 20261229000001.
--   3. run search_roles (20261229000001), search_facets (20261230000001) and find_companies
--      (20261230000003) again, then drop function public.is_member();
--   4. alter default privileges grant execute on functions to public; and, in schema public,
--      grant all on tables, sequences and functions to anon. Grant execute on norm_title and
--      the three trigger functions to public again, and usage on the sequences to anon.

-- ---------------------------------------------------------------------------
-- 4. Privileges (first, so that what this migration creates is closed too)
-- ---------------------------------------------------------------------------

-- Supabase hands every new table, sequence and function in public to anon, and Postgres lets
-- everybody run a new function. Both stop here for whatever this role creates from now on
-- (migrations run as postgres), so forgetting a "revoke" no longer opens anything. Signed-in
-- members and the service role keep Supabase's defaults: row-level security guards the tables,
-- and sql-tests/privileges.test.sql watches the rest. Postgres can only take the right to run
-- functions away from everybody for all schemas at once, hence no "in schema" on the last line.
alter default privileges in schema public revoke all on tables from anon;
alter default privileges in schema public revoke all on sequences from anon;
alter default privileges in schema public revoke execute on functions from anon;
alter default privileges revoke execute on functions from public;

-- What earlier migrations left open. None of it gave anything away: the trigger functions
-- can't be called directly, and the sequences belong to tables anon can't write to.
revoke execute on function public.norm_title(text) from public, anon, authenticated;
revoke execute on function public.touch_updated_at(), public.roles_search_tsv(),
  public.enforce_saved_search_limit() from public, anon;
revoke all on all sequences in schema public from anon;

-- ---------------------------------------------------------------------------
-- 3. Members only
-- ---------------------------------------------------------------------------

-- True when the caller has a members row. A removed member's token works until it expires, and
-- a token alone must not open the catalog. Security definer so it can read members without
-- recursing through RLS. A connected AI app's token is its member's, so it passes.
create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.members m where m.user_id = auth.uid());
$$;

revoke execute on function public.is_member() from public, anon;
grant execute on function public.is_member() to authenticated;

-- Catalog: admins read everything. Members read active companies, their enabled boards, and
-- open roles that aren't hidden (2: board_inactive is set for a disabled board, a paused or
-- excluded company, and a board that left the registry). Everybody else reads nothing.
-- Each helper sits in a "select" so that it runs once per query, not once per row.
alter policy companies_member_read on public.companies
  using (
    (select public.is_admin())
    or ((select public.is_member()) and status = 'active')
  );
alter policy boards_member_read on public.boards
  using (
    (select public.is_admin())
    or ((select public.is_member()) and enabled and exists (
      select 1 from public.companies c where c.id = company_id and c.status = 'active'
    ))
  );
alter policy roles_member_read on public.roles
  using (
    (select public.is_admin())
    or ((select public.is_member()) and status = 'open' and not board_inactive)
  );
alter policy role_locations_member_read on public.role_locations
  using (
    (select public.is_admin())
    or ((select public.is_member()) and exists (
      select 1 from public.roles r
      where r.id = role_id and r.status = 'open' and not r.board_inactive
    ))
  );

-- The three functions below are as they were, except that the caller must be a member, not
-- just signed in. They run with the caller's rights, so the policies above apply as well.

-- As in 20261229000001.
create or replace function public.search_roles(
  filters jsonb default '{}'::jsonb, after_cursor text default null, page_size int default 50)
returns jsonb
language plpgsql stable security invoker
set search_path = '' set plan_cache_mode = 'force_custom_plan' set jit = 'off' as $$
declare
  v_lists constant text[] := array['level', 'family', 'workplace', 'country', 'region',
    'industry', 'company'];
  v_key text;
  v_level text[]; v_family text[]; v_workplace text[]; v_country text[];
  v_region text[]; v_industry text[]; v_company text[];
  v_text text;
  v_q tsquery;
  v_title_q tsquery;
  v_pay numeric;
  v_unknown_pay boolean;
  v_listed_since timestamptz;
  v_seen_since timestamptz;
  v_hide_ghost boolean;
  v_sort text;
  v_size int := least(greatest(coalesce(page_size, 50), 1), 100);
  v_cur jsonb;
  v_cur_key numeric; v_cur_listed timestamptz; v_cur_id bigint;
  v_result jsonb;
begin
  if not public.is_member() then
    raise exception 'sign in to search' using errcode = 'insufficient_privilege';
  end if;

  filters := coalesce(filters, '{}'::jsonb);
  if jsonb_typeof(filters) <> 'object' then
    raise exception 'filters must be an object' using errcode = 'invalid_parameter_value';
  end if;
  -- A misspelt filter must fail, not silently widen the search.
  for v_key in select jsonb_object_keys(filters) loop
    if v_key = any (v_lists) then
      if jsonb_typeof(filters -> v_key) <> 'array' then
        raise exception 'filter % must be a list', v_key using errcode = 'invalid_parameter_value';
      end if;
    elsif v_key not in ('q', 'pay_min', 'include_unknown_pay', 'posted_within_days',
                        'first_seen_since', 'hide_ghost', 'sort') then
      raise exception 'unknown filter %', v_key using errcode = 'invalid_parameter_value';
    end if;
  end loop;

  -- An empty list means "any".
  select max(vals) filter (where k = 'level'), max(vals) filter (where k = 'family'),
         max(vals) filter (where k = 'workplace'), max(vals) filter (where k = 'country'),
         max(vals) filter (where k = 'region'), max(vals) filter (where k = 'industry'),
         max(vals) filter (where k = 'company')
    into v_level, v_family, v_workplace, v_country, v_region, v_industry, v_company
  from (
    select k, (select array_agg(e) from jsonb_array_elements_text(filters -> k) e) as vals
    from unnest(v_lists) k where filters ? k
  ) s;

  v_text := filters ->> 'q';
  v_q := public.search_tsquery(v_text);
  v_title_q := public.search_tsquery(v_text, 'A');
  v_pay := (filters ->> 'pay_min')::numeric;
  v_unknown_pay := coalesce((filters ->> 'include_unknown_pay')::boolean, false);
  v_listed_since := now() - make_interval(days => (filters ->> 'posted_within_days')::int);
  v_seen_since := (filters ->> 'first_seen_since')::timestamptz;
  v_hide_ghost := coalesce((filters ->> 'hide_ghost')::boolean, false);
  v_sort := coalesce(filters ->> 'sort', case when v_q is null then 'newest' else 'relevance' end);
  if v_sort not in ('newest', 'relevance', 'pay') then
    raise exception 'unknown sort %', v_sort using errcode = 'invalid_parameter_value';
  end if;

  if after_cursor is not null then
    begin
      v_cur := convert_from(decode(after_cursor, 'base64'), 'UTF8')::jsonb;
      v_cur_key := (v_cur ->> 'k')::numeric;
      v_cur_listed := (v_cur ->> 'l')::timestamptz;
      v_cur_id := (v_cur ->> 'i')::bigint;
    exception when others then v_cur := null;
    end;
    if v_cur is null or v_cur_key is null or v_cur_listed is null or v_cur_id is null
       or v_cur ->> 's' is distinct from v_sort then
      raise exception 'cursor does not belong to this search'
        using errcode = 'invalid_parameter_value';
    end if;
  end if;

  -- One pass over the locations; looking them up role by role is about 50 times slower.
  with placed as materialized (
    select l.role_id, l.in_philly_metro as philly,
      (v_country is null or l.country = any (v_country))
      and (v_region is null or coalesce(l.region = any (v_region), false)
           or coalesce(l.ca_hub = any (v_region), false)
           or ('philly' = any (v_region) and l.in_philly_metro)) as hit
    from public.role_locations l
    where v_country is not null or v_region is not null
  ),
  matched as materialized (
    select r.id, r.listed_at,
      case v_sort
        when 'relevance' then
          -- ts_rank stays below 1, so a title or company match always comes first.
          case when v_q is null then 0
               else (r.search_tsv @@ v_title_q)::int + ts_rank(r.search_tsv, v_q)::numeric end
        when 'pay' then coalesce(r.pay_max, r.pay_min, -1)
        else 0
      end::numeric as sort_key
    from public.roles r
    join public.boards b on b.id = r.board_id
    join public.companies c on c.id = b.company_id
    where r.status = 'open' and not r.board_inactive and b.enabled and c.status = 'active'
      and (v_q is null or r.search_tsv @@ v_q)
      -- Only stop words or punctuation: nothing can match.
      and (v_q is not null or coalesce(trim(v_text), '') = '')
      and (v_level is null or r.level = any (v_level))
      and (v_family is null or r.family = any (v_family))
      and (v_workplace is null or r.workplace_type = any (v_workplace))
      and (v_industry is null or c.industry = any (v_industry))
      and (v_company is null or c.slug = any (v_company))
      and (v_pay is null or coalesce(r.pay_max, r.pay_min) >= v_pay
           or (v_unknown_pay and r.pay_max is null and r.pay_min is null))
      and (v_listed_since is null or r.listed_at >= v_listed_since)
      and (v_seen_since is null or r.first_seen_at >= v_seen_since)
      and (not v_hide_ghost or not r.is_ghost_suspect)
      -- Country and region must hold for the same location.
      and ((v_country is null and v_region is null)
        or r.id in (select p.role_id from placed p where p.hit)
        or ('philly_remote' = any (v_region) and c.is_philly_curated
            and r.workplace_type = 'remote' and r.remote_scope is distinct from 'ca'
            and (v_country is null or 'US' = any (v_country))
            and r.id not in (select p.role_id from placed p where p.philly)))
  ),
  page as (
    select m.* from matched m
    where v_cur is null or (m.sort_key, m.listed_at, m.id) < (v_cur_key, v_cur_listed, v_cur_id)
    order by m.sort_key desc, m.listed_at desc, m.id desc
    limit v_size + 1
  ),
  shown as (
    select p.*, row_number() over (order by p.sort_key desc, p.listed_at desc, p.id desc) as n
    from page p
  )
  select jsonb_build_object(
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', r.id, 'title', r.title,
        'company', jsonb_build_object('slug', c.slug, 'name', c.name, 'industry', c.industry),
        'family', r.family, 'level', r.level,
        'workplace_type', r.workplace_type, 'remote_scope', r.remote_scope,
        'employment_type', r.employment_type,
        'pay_min', r.pay_min, 'pay_max', r.pay_max, 'pay_currency', r.pay_currency,
        'listed_at', r.listed_at, 'first_seen_at', r.first_seen_at,
        'employer_posted_at', r.employer_posted_at, 'posted_at_precision', r.posted_at_precision,
        'days_open', greatest(0, floor(extract(epoch from now() - r.original_first_seen_at) / 86400))::int,
        'is_repost', r.repost_of_id is not null, 'is_ghost_suspect', r.is_ghost_suspect,
        'url', r.url,
        'locations', coalesce((
          select jsonb_agg(jsonb_build_object(
            'raw', l.raw, 'country', l.country, 'region', l.region, 'city', l.city,
            'ca_hub', l.ca_hub, 'in_philly_metro', l.in_philly_metro, 'is_remote', l.is_remote)
            order by l.id)
          from public.role_locations l where l.role_id = r.id), '[]'::jsonb)
      ) order by s.n)
      from shown s
      join public.roles r on r.id = s.id
      join public.boards b on b.id = r.board_id
      join public.companies c on c.id = b.company_id
      where s.n <= v_size), '[]'::jsonb),
    'total', case when v_cur is null then (select count(*) from matched) end,
    'next_cursor', (
      select translate(encode(convert_to(jsonb_build_object(
        's', v_sort, 'k', s.sort_key, 'l', s.listed_at, 'i', s.id)::text, 'UTF8'), 'base64'), E'\n', '')
      from shown s
      where s.n = v_size and exists (select 1 from shown x where x.n > v_size))
  ) into v_result;
  return v_result;
end;
$$;

-- As in 20261230000001.
create or replace function public.search_facets(filters jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security invoker
set search_path = '' set plan_cache_mode = 'force_custom_plan' set jit = 'off' as $$
declare
  v_lists constant text[] := array['level', 'family', 'workplace', 'country', 'region',
    'industry', 'company'];
  v_key text;
  v_level text[]; v_family text[]; v_workplace text[]; v_country text[];
  v_region text[]; v_industry text[]; v_company text[];
  v_text text;
  v_q tsquery;
  v_pay numeric;
  v_unknown_pay boolean;
  v_listed_since timestamptz;
  v_seen_since timestamptz;
  v_hide_ghost boolean;
  v_result jsonb;
begin
  if not public.is_member() then
    raise exception 'sign in to search' using errcode = 'insufficient_privilege';
  end if;

  filters := coalesce(filters, '{}'::jsonb);
  if jsonb_typeof(filters) <> 'object' then
    raise exception 'filters must be an object' using errcode = 'invalid_parameter_value';
  end if;
  for v_key in select jsonb_object_keys(filters) loop
    if v_key = any (v_lists) then
      if jsonb_typeof(filters -> v_key) <> 'array' then
        raise exception 'filter % must be a list', v_key using errcode = 'invalid_parameter_value';
      end if;
    elsif v_key not in ('q', 'pay_min', 'include_unknown_pay', 'posted_within_days',
                        'first_seen_since', 'hide_ghost', 'sort') then
      raise exception 'unknown filter %', v_key using errcode = 'invalid_parameter_value';
    end if;
  end loop;

  -- An empty list means "any".
  select max(vals) filter (where k = 'level'), max(vals) filter (where k = 'family'),
         max(vals) filter (where k = 'workplace'), max(vals) filter (where k = 'country'),
         max(vals) filter (where k = 'region'), max(vals) filter (where k = 'industry'),
         max(vals) filter (where k = 'company')
    into v_level, v_family, v_workplace, v_country, v_region, v_industry, v_company
  from (
    select k, (select array_agg(e) from jsonb_array_elements_text(filters -> k) e) as vals
    from unnest(v_lists) k where filters ? k
  ) s;

  v_text := filters ->> 'q';
  v_q := public.search_tsquery(v_text);
  v_pay := (filters ->> 'pay_min')::numeric;
  v_unknown_pay := coalesce((filters ->> 'include_unknown_pay')::boolean, false);
  v_listed_since := now() - make_interval(days => (filters ->> 'posted_within_days')::int);
  v_seen_since := (filters ->> 'first_seen_since')::timestamptz;
  v_hide_ghost := coalesce((filters ->> 'hide_ghost')::boolean, false);

  with placed as materialized (
    select l.role_id, l.region, l.ca_hub, l.in_philly_metro as philly,
      (v_country is null or l.country = any (v_country)) as in_country
    from public.role_locations l
  ),
  -- Everything that passes the filters without counts, and which of the other four it passes.
  candidate as materialized (
    select r.id, r.level, r.family, r.workplace_type as workplace,
      (v_level is null or r.level = any (v_level)) as level_ok,
      (v_family is null or r.family = any (v_family)) as family_ok,
      (v_workplace is null or r.workplace_type = any (v_workplace)) as workplace_ok,
      -- As in search_roles: remote, at a Philadelphia employer, and without a worksite there.
      (c.is_philly_curated and r.workplace_type = 'remote'
        and r.remote_scope is distinct from 'ca'
        and (v_country is null or 'US' = any (v_country))
        and r.id not in (select p.role_id from placed p where p.philly)) as philly_remote
    from public.roles r
    join public.boards b on b.id = r.board_id
    join public.companies c on c.id = b.company_id
    where r.status = 'open' and not r.board_inactive and b.enabled and c.status = 'active'
      and (v_q is null or r.search_tsv @@ v_q)
      -- Only stop words or punctuation: nothing can match.
      and (v_q is not null or coalesce(trim(v_text), '') = '')
      and (v_industry is null or c.industry = any (v_industry))
      and (v_company is null or c.slug = any (v_company))
      and (v_pay is null or coalesce(r.pay_max, r.pay_min) >= v_pay
           or (v_unknown_pay and r.pay_max is null and r.pay_min is null))
      and (v_listed_since is null or r.listed_at >= v_listed_since)
      and (v_seen_since is null or r.first_seen_at >= v_seen_since)
      and (not v_hide_ghost or not r.is_ghost_suspect)
  ),
  here as materialized (
    select c.* from candidate c
    where (v_country is null and v_region is null)
      or (v_region is null and c.id in (select p.role_id from placed p where p.in_country))
      or c.id in (
        select p.role_id from placed p
        where p.in_country and (p.region = any (v_region) or p.ca_hub = any (v_region)
          or ('philly' = any (v_region) and p.philly)))
      or ('philly_remote' = any (v_region) and c.philly_remote)
  ),
  option_count as (
    select 'level' as facet, h.level as value, count(*) as n
    from here h where h.family_ok and h.workplace_ok group by h.level
    union all
    select 'family', h.family, count(*)
    from here h where h.level_ok and h.workplace_ok group by h.family
    union all
    select 'workplace', h.workplace, count(*)
    from here h where h.level_ok and h.family_ok group by h.workplace
    union all
    select 'region', s.value, count(distinct s.id)
    from (
      select c.id, v.value
      from candidate c
      join placed p on p.role_id = c.id and p.in_country
      cross join lateral (values (p.region), (p.ca_hub),
        (case when p.philly then 'philly' end)) as v(value)
      where c.level_ok and c.family_ok and c.workplace_ok and v.value is not null
      union all
      select c.id, 'philly_remote' from candidate c
      where c.level_ok and c.family_ok and c.workplace_ok and c.philly_remote
    ) s
    group by s.value
  )
  select jsonb_object_agg(f.facet, coalesce(o.counts, '{}'::jsonb)) into v_result
  from unnest(array['level', 'family', 'workplace', 'region']) as f(facet)
  left join (
    select facet, jsonb_object_agg(value, n) as counts from option_count group by facet
  ) o using (facet);
  return v_result;
end;
$$;

-- As in 20261230000003.
create or replace function public.find_companies(name text)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_name text := lower(trim(find_companies.name));
begin
  if not public.is_member() then
    raise exception 'sign in to see companies' using errcode = 'insufficient_privilege';
  end if;
  if coalesce(v_name, '') = '' then
    raise exception 'name must not be empty' using errcode = 'invalid_parameter_value';
  end if;

  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'slug', f.slug, 'name', f.name, 'website', f.website, 'industry', f.industry,
      'open_roles', (
        select count(*) from public.roles r join public.boards b on b.id = r.board_id
        where b.company_id = f.id and b.enabled and r.status = 'open' and not r.board_inactive))
      order by f.place, f.name, f.slug)
    from (
      -- strpos, because % and _ mean something else to "like".
      select c.*, strpos(lower(c.name), v_name) > 1 as place
      from public.companies c
      where c.status = 'active' and (strpos(lower(c.name), v_name) > 0 or c.slug = v_name)
      order by place, c.name, c.slug
      limit 20) f), '[]'::jsonb);
end;
$$;

-- ---------------------------------------------------------------------------
-- 2. Takedowns
-- ---------------------------------------------------------------------------

-- As in 20261222000001, plus the closing of an excluded company's roles, and open_roles on
-- each board to crawl: how many roles are open on it now. The crawler compares a read with it.
-- A function's rows can't be changed in place, so it is dropped first; the rights are given
-- again below, and the API is told to look again.
drop function public.sync_registry(jsonb);
create function public.sync_registry(p_companies jsonb)
returns table (id bigint, company_id bigint, platform text, token text, open_roles int)
language plpgsql security definer set search_path = '' as $$
begin
  if jsonb_typeof(p_companies) <> 'array' or jsonb_array_length(p_companies) = 0 then
    raise exception 'refusing to sync an empty registry';
  end if;

  insert into public.companies as c
    (slug, name, website, hq_city, hq_region, hq_country, industry, size_band, funding_stage,
     is_tech_heavy, is_philly_curated, status, inclusion_reason)
  select x->>'slug', x->>'name', x->>'website', x->'hq'->>'city', x->'hq'->>'region',
         x->'hq'->>'country', x->>'industry',
         nullif(x->>'size_band', 'unknown'), nullif(x->>'funding_stage', 'unknown'),
         coalesce((x->>'is_tech_heavy')::boolean, false),
         coalesce((x->>'is_philly_curated')::boolean, false),
         x->>'status', x->>'inclusion_reason'
  from jsonb_array_elements(p_companies) x
  on conflict (slug) do update set
    name = excluded.name, website = excluded.website, hq_city = excluded.hq_city,
    hq_region = excluded.hq_region, hq_country = excluded.hq_country,
    industry = excluded.industry, size_band = excluded.size_band,
    funding_stage = excluded.funding_stage, is_tech_heavy = excluded.is_tech_heavy,
    is_philly_curated = excluded.is_philly_curated, status = excluded.status,
    inclusion_reason = excluded.inclusion_reason;

  create temp table _reg on commit drop as
  select c.id as company_id, b->>'platform' as platform, b->>'token' as token,
         (b->>'enabled')::boolean and x->>'status' = 'active' as enabled
  from jsonb_array_elements(p_companies) x
  join public.companies c on c.slug = x->>'slug'
  cross join lateral jsonb_array_elements(x->'boards') b;

  insert into public.boards as b (company_id, platform, token, enabled)
  select r.company_id, r.platform, r.token, r.enabled from _reg r
  on conflict on constraint boards_platform_token_key do update set
    company_id = excluded.company_id, enabled = excluded.enabled;

  update public.boards b set enabled = false
  where b.enabled and not exists (
    select 1 from _reg r where r.platform = b.platform and r.token = b.token);
  update public.roles r set board_inactive = not b.enabled
  from public.boards b where b.id = r.board_id and r.board_inactive = b.enabled;

  -- A takedown: the roles of an excluded company are closed, so that retention deletes them
  -- after 180 days like any other closed role. A paused company, a disabled board and a board
  -- that left the registry may come back, so their roles stay as they are, hidden by
  -- board_inactive.
  update public.roles r set status = 'closed', closed_at = now()
  from public.boards b join public.companies c on c.id = b.company_id
  where b.id = r.board_id and c.status = 'excluded' and r.status = 'open';

  drop table _reg;
  return query
    select b.id, b.company_id, b.platform, b.token,
           (select count(*) from public.roles r
            where r.board_id = b.id and r.status = 'open')::int
    from public.boards b
    where b.enabled order by b.last_success_at nulls first, b.id;
end;
$$;

revoke execute on function public.sync_registry(jsonb) from public, anon, authenticated;
grant execute on function public.sync_registry(jsonb) to service_role;
notify pgrst, 'reload schema';

-- Close out a run. As in 20261222000001, except that it can be called again for the same run,
-- for instance with a corrected status: the time it first finished stays, and so do the role
-- counts when the second call doesn't bring any. Ghost flags, board totals and retention are
-- worked out afresh each time, so repeating them changes nothing.
create or replace function public.finalize_run(p_run_id bigint, p_status text, p_counts jsonb)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_open int; v_philly int;
begin
  update public.roles r set is_ghost_suspect = not r.is_ghost_suspect
  where r.is_ghost_suspect is distinct from (
    r.status = 'open' and (
      r.original_first_seen_at <= now() - interval '90 days'
      or (r.repost_of_id is not null and r.original_first_seen_at <= now() - interval '45 days')));

  update public.crawl_runs c set
    finished_at = coalesce(c.finished_at, now()), status = p_status,
    boards_total = (select count(*) from public.board_runs b where b.run_id = p_run_id),
    boards_succeeded = (select count(*) from public.board_runs b
      where b.run_id = p_run_id and b.outcome like 'success%'),
    boards_truncated = (select count(*) from public.board_runs b
      where b.run_id = p_run_id and b.outcome = 'success_truncated'),
    boards_failed = (select count(*) from public.board_runs b
      where b.run_id = p_run_id and b.outcome = 'failed'),
    roles_opened = coalesce((p_counts->>'opened')::int, c.roles_opened),
    roles_closed = coalesce((p_counts->>'closed')::int, c.roles_closed),
    roles_updated = coalesce((p_counts->>'updated')::int, c.roles_updated)
  where c.id = p_run_id;

  delete from public.role_observations where seen_at < now() - interval '30 days';
  delete from public.board_runs where started_at < now() - interval '90 days';
  delete from public.roles where status = 'closed' and closed_at < now() - interval '180 days';

  select count(*) into v_open from public.roles where status = 'open';
  select count(distinct r.id) into v_philly from public.roles r
  join public.role_locations l on l.role_id = r.id and l.in_philly_metro where r.status = 'open';
  return jsonb_build_object('open_roles', v_open, 'philly_roles', v_philly);
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. One board read counts once
-- ---------------------------------------------------------------------------

-- A board is read once in a run. Where a repeated call left two rows, the first one stays: it
-- is the one that was applied. (A role that such a call closed a day early can't be told apart
-- from one that really went away; if it is still posted, the next crawl reopens it.)
delete from public.board_runs d
using public.board_runs k
where k.run_id = d.run_id and k.board_id = d.board_id
  and (k.started_at, k.id) < (d.started_at, d.id);

alter table public.board_runs
  add constraint board_runs_run_board_key unique (run_id, board_id);
-- The constraint's index starts with run_id too.
drop index public.board_runs_run_id_idx;

-- How many complete reads in a row came back without most of the board's open roles.
alter table public.boards add column drop_streak int not null default 0;

-- Record one board fetch and apply it, atomically. As in 20261222000001, except that:
--   - it refuses a missing job list;
--   - a second call for the same run and board returns zeros and changes nothing;
--   - a mass drop is held. A job site sometimes answers with an empty or cut-down list for
--     several nights. So when a complete read lacks more than half of a board's open roles, and
--     the board has at least 3, the absences don't count for the first three such reads in a
--     row: nothing moves towards closing, as with a truncated read. From the fourth on they
--     count, so the roles close on the fifth at the earliest, and a company that really took
--     its roles down isn't held for ever. Any other complete read ends the streak.
-- p_jobs: the in-scope roles found on the board, always a list. Ignored when the fetch failed.
-- Returns {"opened", "updated", "closed", "held"}; held is true when absences were not counted.
create or replace function public.ingest_board(
  p_run_id bigint, p_board_id bigint, p_outcome text, p_jobs jsonb,
  p_items int default null, p_total int default null, p_duration_ms int default null,
  p_http_status int default null, p_error text default null)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_company bigint;
  v_job jsonb;
  v_role public.roles;
  v_id bigint;
  v_prev public.roles;
  v_opened int := 0;
  v_updated int := 0;
  v_closed int := 0;
  v_open int;
  v_absent int;
  v_streak int;
  v_held boolean := false;
begin
  -- A missing list would read as "no role is on the board any more".
  if p_jobs is null or jsonb_typeof(p_jobs) <> 'array' then
    raise exception 'p_jobs must be a JSON array' using errcode = 'invalid_parameter_value';
  end if;

  -- The lock also makes two calls for one board wait for each other.
  select b.company_id into strict v_company from public.boards b where b.id = p_board_id for update;

  -- The crawler sends a call again when the answer got lost. If the first one was stored, the
  -- second must change nothing, or one read without a role would count as two (ADR-0006).
  if exists (select 1 from public.board_runs br
             where br.run_id = p_run_id and br.board_id = p_board_id) then
    return jsonb_build_object('opened', 0, 'updated', 0, 'closed', 0, 'held', false);
  end if;

  insert into public.board_runs
    (run_id, board_id, duration_ms, outcome, http_status, error_class, items_returned, meta_total)
  values (p_run_id, p_board_id, p_duration_ms, p_outcome, p_http_status, left(p_error, 200), p_items, p_total);

  -- A failed or skipped fetch says nothing about roles (ADR-0006).
  if p_outcome = 'failed' then
    update public.boards set consecutive_failures = consecutive_failures + 1 where id = p_board_id;
    return jsonb_build_object('opened', 0, 'updated', 0, 'closed', 0, 'held', false);
  elsif p_outcome = 'skipped' then
    return jsonb_build_object('opened', 0, 'updated', 0, 'closed', 0, 'held', false);
  end if;
  update public.boards set consecutive_failures = 0, last_success_at = now() where id = p_board_id;

  -- Absences count only when the whole board was read; two in a row close the role.
  if p_outcome = 'success_complete' then
    select count(*), count(*) filter (where not exists (
             select 1 from jsonb_array_elements(p_jobs) j where j->>'external_id' = r.external_id))
      into v_open, v_absent
    from public.roles r where r.board_id = p_board_id and r.status = 'open';
    if v_open >= 3 and v_absent * 2 > v_open then
      update public.boards set drop_streak = drop_streak + 1 where id = p_board_id
      returning drop_streak into v_streak;
      v_held := v_streak <= 3;
    else
      update public.boards set drop_streak = 0 where id = p_board_id and drop_streak <> 0;
    end if;
  end if;
  if p_outcome = 'success_complete' and not v_held then
    update public.roles r set missed_runs = r.missed_runs + 1
    where r.board_id = p_board_id and r.status = 'open'
      and not exists (
        select 1 from jsonb_array_elements(p_jobs) j where j->>'external_id' = r.external_id);
    update public.roles r set status = 'closed', closed_at = r.last_seen_at
    where r.board_id = p_board_id and r.status = 'open' and r.missed_runs >= 2;
    get diagnostics v_closed = row_count;
  end if;

  for v_job in select * from jsonb_array_elements(p_jobs) loop
    select * into v_role from public.roles r
    where r.board_id = p_board_id and r.external_id = v_job->>'external_id';

    if found then
      update public.roles r set
        title = v_job->>'title', family = v_job->>'family', level = v_job->>'level',
        classifier_version = v_job->>'classifier_version', url = v_job->>'url',
        apply_url = v_job->>'apply_url', workplace_type = v_job->>'workplace_type',
        remote_scope = v_job->>'remote_scope', employment_type = v_job->>'employment_type',
        pay_min = (v_job->>'pay_min')::int, pay_max = (v_job->>'pay_max')::int,
        pay_currency = v_job->>'pay_currency', pay_source = v_job->>'pay_source',
        description_excerpt = coalesce(v_job->>'description_excerpt', ''),
        description_hash = v_job->>'description_hash',
        -- Relative dates drift from run to run, so the first one we saw stands.
        employer_posted_at = case when r.posted_at_precision = 'relative'
          then r.employer_posted_at else (v_job->>'posted_at')::timestamptz end,
        posted_at_precision = case when r.posted_at_precision = 'relative'
          then 'relative' else coalesce(v_job->>'posted_at_precision', 'none') end,
        last_seen_at = now(), missed_runs = 0, status = 'open', closed_at = null
      where r.id = v_role.id;
      v_id := v_role.id;
      if v_role.status = 'closed' then v_opened := v_opened + 1;
      else v_updated := v_updated + 1; end if;
    else
      insert into public.roles
        (board_id, external_id, title, family, level, classifier_version, url, apply_url,
         workplace_type, remote_scope, employment_type, pay_min, pay_max, pay_currency, pay_source,
         description_excerpt, description_hash, employer_posted_at, posted_at_precision,
         original_first_seen_at)
      values
        (p_board_id, v_job->>'external_id', v_job->>'title', v_job->>'family', v_job->>'level',
         v_job->>'classifier_version', v_job->>'url', v_job->>'apply_url',
         v_job->>'workplace_type', v_job->>'remote_scope', v_job->>'employment_type',
         (v_job->>'pay_min')::int, (v_job->>'pay_max')::int, v_job->>'pay_currency',
         v_job->>'pay_source', coalesce(v_job->>'description_excerpt', ''),
         v_job->>'description_hash', (v_job->>'posted_at')::timestamptz,
         coalesce(v_job->>'posted_at_precision', 'none'),
         least(now(), coalesce((v_job->>'posted_at')::timestamptz, now())))
      returning id into v_id;
      v_opened := v_opened + 1;

      -- Repost: same company, title and a shared location as a role that recently went away.
      -- Roles still on the board are separate openings, not reposts.
      select r.* into v_prev from public.roles r
      join public.boards b on b.id = r.board_id
      where b.company_id = v_company and r.id <> v_id
        and public.norm_title(r.title) = public.norm_title(v_job->>'title')
        and ((r.status = 'closed' and r.closed_at > now() - interval '60 days')
             or (r.status = 'open' and r.board_id = p_board_id and r.missed_runs > 0))
        and exists (
          select 1 from public.role_locations l
          join jsonb_array_elements(v_job->'locations') n on n->>'raw' = l.raw
          where l.role_id = r.id)
      order by r.original_first_seen_at limit 1;
      if found then
        update public.roles set
          repost_of_id = coalesce(v_prev.repost_of_id, v_prev.id),
          original_first_seen_at = least(original_first_seen_at, v_prev.original_first_seen_at)
        where id = v_id;
      end if;
    end if;

    delete from public.role_locations where role_id = v_id;
    insert into public.role_locations
      (role_id, raw, country, region, city, county_fips, ca_hub, in_philly_metro, is_remote)
    select v_id, l->>'raw', l->>'country', l->>'region', l->>'city', l->>'county_fips',
           l->>'ca_hub', coalesce((l->>'in_philly_metro')::boolean, false),
           coalesce((l->>'is_remote')::boolean, false)
    from jsonb_array_elements(v_job->'locations') l;

    insert into public.role_observations (role_id, run_id) values (v_id, p_run_id)
    on conflict do nothing;
  end loop;

  return jsonb_build_object('opened', v_opened, 'updated', v_updated, 'closed', v_closed,
    'held', v_held);
end;
$$;
