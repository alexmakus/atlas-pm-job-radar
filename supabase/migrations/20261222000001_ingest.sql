-- 0002: write path for the nightly crawl (CRAWLER.md §4-§8, ADR-0006).
-- Additive: two columns, one index and three functions that only the service role may call.
-- To undo: drop functions sync_registry, ingest_board, finalize_run, norm_title; drop
-- roles.missed_runs and crawl_runs.boards_truncated.

alter table public.roles add column missed_runs int not null default 0;
alter table public.crawl_runs add column boards_truncated int not null default 0;
create index roles_open_board_idx on public.roles (board_id) where status = 'open';

create or replace function public.norm_title(t text)
returns text language sql immutable set search_path = '' as $$
  select trim(regexp_replace(lower(t), '[^a-z0-9]+', ' ', 'g'));
$$;

-- Mirror data/companies.yaml. Boards that left the registry are disabled, never deleted.
-- Returns the boards to crawl.
create or replace function public.sync_registry(p_companies jsonb)
returns table (id bigint, company_id bigint, platform text, token text)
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

  drop table _reg;
  return query
    select b.id, b.company_id, b.platform, b.token from public.boards b
    where b.enabled order by b.last_success_at nulls first, b.id;
end;
$$;

-- Record one board fetch and apply it, atomically.
-- p_jobs: the in-scope roles found on the board. Ignored when the fetch failed.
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
begin
  select b.company_id into strict v_company from public.boards b where b.id = p_board_id for update;

  insert into public.board_runs
    (run_id, board_id, duration_ms, outcome, http_status, error_class, items_returned, meta_total)
  values (p_run_id, p_board_id, p_duration_ms, p_outcome, p_http_status, left(p_error, 200), p_items, p_total);

  -- A failed or skipped fetch says nothing about roles (ADR-0006).
  if p_outcome = 'failed' then
    update public.boards set consecutive_failures = consecutive_failures + 1 where id = p_board_id;
    return jsonb_build_object('opened', 0, 'updated', 0, 'closed', 0);
  elsif p_outcome = 'skipped' then
    return jsonb_build_object('opened', 0, 'updated', 0, 'closed', 0);
  end if;
  update public.boards set consecutive_failures = 0, last_success_at = now() where id = p_board_id;

  -- Absences count only when the whole board was read; two in a row close the role.
  if p_outcome = 'success_complete' then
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

  return jsonb_build_object('opened', v_opened, 'updated', v_updated, 'closed', v_closed);
end;
$$;

-- Close out a run: totals, ghost flags (CRAWLER §7) and retention (DATA_MODEL §5).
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
    finished_at = now(), status = p_status,
    boards_total = (select count(*) from public.board_runs b where b.run_id = p_run_id),
    boards_succeeded = (select count(*) from public.board_runs b
      where b.run_id = p_run_id and b.outcome like 'success%'),
    boards_truncated = (select count(*) from public.board_runs b
      where b.run_id = p_run_id and b.outcome = 'success_truncated'),
    boards_failed = (select count(*) from public.board_runs b
      where b.run_id = p_run_id and b.outcome = 'failed'),
    roles_opened = coalesce((p_counts->>'opened')::int, 0),
    roles_closed = coalesce((p_counts->>'closed')::int, 0),
    roles_updated = coalesce((p_counts->>'updated')::int, 0)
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

revoke execute on function
  public.sync_registry(jsonb),
  public.ingest_board(bigint, bigint, text, jsonb, int, int, int, int, text),
  public.finalize_run(bigint, text, jsonb)
from public, anon, authenticated;
grant execute on function
  public.sync_registry(jsonb),
  public.ingest_board(bigint, bigint, text, jsonb, int, int, int, int, text),
  public.finalize_run(bigint, text, jsonb)
to service_role;
