-- 0009: what an AI app may do when a member connects one (PRD §6.4, ADR-0009).
-- Additive: two functions and one API setting, no table changes.
-- To undo: alter role authenticator reset pgrst.db_pre_request; notify pgrst, 'reload config';
-- then drop functions check_api_request() and find_companies(text).
--
-- Supabase gives a connected app a token with the member's full rights, and marks it with a
-- client_id. Left alone, it could change saved searches and read the member's own row. So the
-- API runs check_api_request() before every request, and lets such a token call only the
-- functions listed there. Anything added to the database later is closed to apps until it is
-- listed. The members' own sessions and the crawler have no client_id and aren't affected.
create or replace function public.check_api_request()
returns void
language plpgsql stable set search_path = '' as $$
begin
  if nullif(current_setting('request.jwt.claims', true), '')::jsonb ? 'client_id'
     and coalesce(current_setting('request.path', true), '') not in (
       '/rpc/search_roles', '/rpc/search_facets', '/rpc/role_detail', '/rpc/find_companies')
  then
    raise exception 'connected apps can only search' using errcode = 'insufficient_privilege';
  end if;
end;
$$;

-- Every API request runs it, whoever asks.
revoke execute on function public.check_api_request() from public;
grant execute on function public.check_api_request() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.check_api_request';
notify pgrst, 'reload config';

-- Companies whose name contains the text, as a list of at most 20: names that start with it
-- first. open_roles counts what search_roles would find for the company's slug.
create or replace function public.find_companies(name text)
returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
declare
  v_name text := lower(trim(find_companies.name));
begin
  if auth.uid() is null then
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

revoke execute on function public.find_companies(text) from public, anon;
grant execute on function public.find_companies(text) to authenticated;
