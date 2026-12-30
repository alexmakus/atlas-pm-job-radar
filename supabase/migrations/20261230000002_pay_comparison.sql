-- 0008: pay compared with similar roles, in the role panel (WEB-15).
-- Additive: role_detail gets one more field, pay_comparison. The rest is unchanged.
-- To undo: run role_detail from 20261229000002_role_detail.sql again.

-- An open role: every field search_roles returns, plus the excerpt and the details below.
-- pay_comparison is {"others": n, "median": amount}: the middle of the posted range at the n
-- other open roles of the same level that post pay in the same currency. Null when this role
-- posts no pay or fewer than 3 others do, because a "typical" pay from two says nothing.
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
      'pay_comparison', (
        select case when count(*) >= 3 then jsonb_build_object(
          'others', count(*),
          'median', round(percentile_cont(0.5) within group (order by
            (coalesce(o.pay_min, o.pay_max) + coalesce(o.pay_max, o.pay_min)) / 2.0)::numeric)) end
        from public.roles o
        join public.boards ob on ob.id = o.board_id
        join public.companies oc on oc.id = ob.company_id
        where coalesce(r.pay_min, r.pay_max) is not null
          and o.id <> r.id and o.level = r.level and o.pay_currency = r.pay_currency
          and coalesce(o.pay_min, o.pay_max) is not null
          and o.status = 'open' and not o.board_inactive and ob.enabled
          and oc.status = 'active'),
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
