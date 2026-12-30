-- 0010: where an open role's posting can be read, for the MCP tool that reads it in full
-- (PRD MCP-7, ADR-0010).
-- Additive: one function, and one more line in the list of what a connected app may call.
-- To undo: run check_api_request() from 20261230000003 again, then
-- drop function public.posting_source(bigint);

-- {"title", "company", "platform", "token", "external_id", "url"}, or null when there is no such
-- open role. Follows role_detail's rules for who may ask and which roles exist.
create or replace function public.posting_source(role_id bigint)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.members m where m.user_id = auth.uid()) then
    raise exception 'sign in to see roles' using errcode = 'insufficient_privilege';
  end if;
  return (
    select jsonb_build_object('title', r.title, 'company', c.name, 'platform', b.platform,
      'token', b.token, 'external_id', r.external_id, 'url', r.url)
    from public.roles r
    join public.boards b on b.id = r.board_id
    join public.companies c on c.id = b.company_id
    where r.id = posting_source.role_id and r.status = 'open'
      and not r.board_inactive and b.enabled and c.status = 'active');
end;
$$;

revoke execute on function public.posting_source(bigint) from public, anon;
grant execute on function public.posting_source(bigint) to authenticated;

-- As in 20261230000003, plus posting_source.
create or replace function public.check_api_request()
returns void
language plpgsql stable set search_path = '' as $$
begin
  if nullif(current_setting('request.jwt.claims', true), '')::jsonb ? 'client_id'
     and coalesce(current_setting('request.path', true), '') not in (
       '/rpc/search_roles', '/rpc/search_facets', '/rpc/role_detail', '/rpc/find_companies',
       '/rpc/posting_source')
  then
    raise exception 'connected apps can only search' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
