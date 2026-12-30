-- 0007: how many roles each filter option gives (WEB-12, WEB_PLAN step 11).
-- Additive: one function, no table changes. To undo: drop function search_facets(jsonb).

-- The number of open roles for each option of four filters, as
--   {"level": {"senior": 12, ...}, "family": {...}, "workplace": {...}, "region": {...}}
-- Each count uses every other filter and ignores its own, so it says how many roles that
-- option gives by itself. Options without roles are left out. "region" has the same values as
-- the filter: states, provinces, Canadian hubs, "philly" and "philly_remote". A role with
-- several places counts once in each, so those don't add up to the total.
--
-- Takes the filters of search_roles, and has to agree with it: the SQL tests compare the two
-- option by option. "sort" is accepted and changes nothing.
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
  if auth.uid() is null then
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

revoke execute on function public.search_facets(jsonb) from public, anon;
grant execute on function public.search_facets(jsonb) to authenticated;
