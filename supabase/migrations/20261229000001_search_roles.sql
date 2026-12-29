-- 0004: member search (PRD §6.2 SRCH-1..3, DATA_MODEL §4).
-- Additive: one generated column and two functions; two read policies are rewritten
-- with the same meaning so that is_admin() runs once per query instead of once per row.
-- To undo: drop functions search_roles and search_tsquery, drop roles.listed_at.

-- When the role was listed: the employer's own date when there is one, never later than
-- the day we first saw it. "Newest first" and "posted within" use this. A repost keeps its
-- own date here; days open counts from original_first_seen_at.
alter table public.roles add column listed_at timestamptz not null
  generated always as (least(first_seen_at, employer_posted_at)) stored;

alter policy boards_member_read on public.boards
  using (
    (select public.is_admin())
    or (enabled and exists (
      select 1 from public.companies c where c.id = company_id and c.status = 'active'
    ))
  );
alter policy role_locations_member_read on public.role_locations
  using (
    (select public.is_admin())
    or exists (select 1 from public.roles r where r.id = role_id and r.status = 'open')
  );

-- Free text to a tsquery: every word must match. Words of three letters or more also match
-- as prefixes ("plat" finds "platform"); shorter ones match whole, so "AI" isn't "air".
-- Returns null when nothing searchable is left. p_weight 'A' limits it to title and company.
create or replace function public.search_tsquery(p_text text, p_weight text default '')
returns tsquery
language plpgsql immutable set search_path = '' set client_min_messages = 'error' as $$
declare
  v_word text;
  v_part tsquery;
  v_all tsquery;
begin
  for v_word in
    select w from regexp_split_to_table(left(lower(p_text), 200), '[^[:alnum:]]+')
      with ordinality as t(w, n)
    where w <> '' order by n limit 12
  loop
    v_part := to_tsquery('pg_catalog.english', v_word ||
      case when length(v_word) >= 3 then ':*' || p_weight
           when p_weight <> '' then ':' || p_weight else '' end);
    if numnode(v_part) > 0 then  -- stop words ("of", "the") come back empty
      v_all := case when v_all is null then v_part else v_all && v_part end;
    end if;
  end loop;
  return v_all;
end;
$$;

-- One page of open roles as {"roles": [...], "total": n, "next_cursor": "..." | null}.
-- total is counted on the first page only (null afterwards).
--
-- filters (all optional, combined with AND; values inside a list are alternatives):
--   q                  keywords in title, company or description
--   level, family, workplace, country, industry, company (slug)      lists
--   region             list of state/province codes ("PA", "ON"), Canadian hubs ("toronto"),
--                      "philly" (worksite in the nine counties) and "philly_remote" (remote
--                      roles at Philadelphia-area employers, not already in "philly")
--   pay_min            number: the top of the posted band reaches it (in the band's currency)
--   include_unknown_pay  with pay_min, also keep roles that post no pay
--   posted_within_days number of days since listed_at
--   first_seen_since   timestamp: new to us since then (digests, MCP)
--   hide_ghost         leave out possible ghost jobs
--   sort               "newest" (default), "relevance" (default with q), "pay"
-- Planned afresh on each call, because the filters decide the plan, and without JIT, which
-- would spend over a second compiling a query that runs in a tenth of that.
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
  if auth.uid() is null then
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

revoke execute on function public.search_tsquery(text, text), public.search_roles(jsonb, text, int)
  from public, anon;
grant execute on function public.search_tsquery(text, text), public.search_roles(jsonb, text, int)
  to authenticated;
