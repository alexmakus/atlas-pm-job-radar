-- 0005: one role for the role panel (SRCH-4, WEB-6, WEB-9) and the time of the last crawl.
-- Additive: two functions, no table changes.
-- To undo: drop functions role_detail(bigint), catalog_status().
--
-- Both run with raised rights, because members can't read closed roles or crawl runs. So
-- they check the caller themselves, and return only what is listed here.

-- An open role: every field search_roles returns, plus the excerpt and the details below.
-- A closed role: only title, company and dates, so that an old link can say what it was.
-- Null when there is no such role, or when search hides it: its board is disabled or its
-- company paused. A page can't tell these apart, on purpose.
create or replace function public.role_detail(role_id bigint)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  -- The members row, not just the token: a removed member's token works until it expires.
  if not exists (select 1 from public.members m where m.user_id = auth.uid()) then
    raise exception 'sign in to see roles' using errcode = 'insufficient_privilege';
  end if;

  return (
    select case when r.status = 'closed' then jsonb_build_object(
      'status', r.status, 'id', r.id, 'title', r.title,
      'company', jsonb_build_object('slug', c.slug, 'name', c.name),
      'listed_at', r.listed_at, 'closed_at', r.closed_at)
    else jsonb_build_object(
      'status', r.status, 'id', r.id, 'title', r.title,
      'company', jsonb_build_object('slug', c.slug, 'name', c.name, 'industry', c.industry),
      'family', r.family, 'level', r.level,
      'workplace_type', r.workplace_type, 'remote_scope', r.remote_scope,
      'employment_type', r.employment_type,
      'pay_min', r.pay_min, 'pay_max', r.pay_max, 'pay_currency', r.pay_currency,
      'pay_source', r.pay_source,
      'listed_at', r.listed_at, 'first_seen_at', r.first_seen_at,
      'last_seen_at', r.last_seen_at, 'original_first_seen_at', r.original_first_seen_at,
      'employer_posted_at', r.employer_posted_at, 'posted_at_precision', r.posted_at_precision,
      'days_open', greatest(0, floor(extract(epoch from now() - r.original_first_seen_at) / 86400))::int,
      'is_repost', r.repost_of_id is not null, 'is_ghost_suspect', r.is_ghost_suspect,
      'url', r.url, 'apply_url', r.apply_url,
      'description_excerpt', r.description_excerpt,
      'locations', coalesce((
        select jsonb_agg(jsonb_build_object(
          'raw', l.raw, 'country', l.country, 'region', l.region, 'city', l.city,
          'county_fips', l.county_fips, 'ca_hub', l.ca_hub,
          'in_philly_metro', l.in_philly_metro, 'is_remote', l.is_remote)
          order by l.id)
        from public.role_locations l where l.role_id = r.id), '[]'::jsonb))
    end
    from public.roles r
    join public.boards b on b.id = r.board_id
    join public.companies c on c.id = b.company_id
    where r.id = role_detail.role_id
      and not r.board_inactive and b.enabled and c.status = 'active');
end;
$$;

-- When the last good crawl finished, as {"last_crawl_at": "..." | null}. A crawl in which too
-- many boards failed doesn't count.
create or replace function public.catalog_status()
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.members m where m.user_id = auth.uid()) then
    raise exception 'sign in to see the catalog' using errcode = 'insufficient_privilege';
  end if;
  return jsonb_build_object('last_crawl_at',
    (select max(c.finished_at) from public.crawl_runs c where c.status = 'succeeded'));
end;
$$;

revoke execute on function public.role_detail(bigint), public.catalog_status() from public, anon;
grant execute on function public.role_detail(bigint), public.catalog_status() to authenticated;
