-- 0001: initial schema for Atlas PM Job Radar v1 (docs/engineering/DATA_MODEL.md).
-- Catalog tables (public job data, readable by signed-in members), crawl metadata,
-- member data (RLS: own rows only) and row-level security.
-- Not in v1: api_tokens / MCP (ADR-0007). No application-tracking tables by design.
--
-- Reversibility note: forward-only. To undo in a fresh environment, drop the tables
-- created here (all in schema public) and the functions is_admin, handle_new_user,
-- enforce_saved_search_limit, roles_search_tsv, touch_updated_at.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- 1. Catalog
-- ---------------------------------------------------------------------------

create table public.companies (
  id bigint generated always as identity primary key,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name text not null,
  website text,
  hq_city text,
  hq_region text,
  hq_country char(2) check (hq_country in ('US', 'CA')),
  hq_county text,
  industry text,
  size_band text check (size_band in ('1-49', '50-199', '200-999', '1k-10k', '10k+')),
  funding_stage text check (funding_stage in ('seed', 'a', 'b+', 'public', 'private_large')),
  is_tech_heavy boolean not null default false,
  is_philly_curated boolean not null default false,
  status text not null default 'active' check (status in ('active', 'paused', 'excluded')),
  inclusion_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger companies_touch before update on public.companies
  for each row execute function public.touch_updated_at();

create table public.boards (
  id bigint generated always as identity primary key,
  company_id bigint not null references public.companies (id) on delete cascade,
  platform text not null check (
    platform in (
      'greenhouse', 'lever', 'ashby', 'workday', 'oracle', 'smartrecruiters', 'icims',
      'successfactors', 'eightfold', 'phenom', 'radancy', 'bamboohr', 'jobvite', 'rippling'
    )
    or platform ~ '^custom:[a-z0-9-]+$'
  ),
  token text not null,
  enabled boolean not null default true,
  last_success_at timestamptz,
  consecutive_failures int not null default 0,
  created_at timestamptz not null default now(),
  unique (platform, token)
);

create index boards_company_id_idx on public.boards (company_id);

create table public.roles (
  id bigint generated always as identity primary key,
  board_id bigint not null references public.boards (id) on delete cascade,
  external_id text not null,
  title text not null,
  family text not null check (family in ('pm', 'po', 'tpm', 'leadership')),
  level text not null check (
    level in (
      'apm', 'pm', 'senior', 'lead_principal_staff', 'group_manager', 'director',
      'senior_director', 'vp', 'head_cpo'
    )
  ),
  classifier_version text not null,
  url text not null,
  apply_url text,
  workplace_type text not null default 'unknown'
    check (workplace_type in ('remote', 'hybrid', 'onsite', 'unknown')),
  remote_scope text check (remote_scope in ('us', 'ca', 'us_ca', 'global')),
  employment_type text,
  pay_min integer check (pay_min is null or pay_min >= 0),
  pay_max integer check (pay_max is null or pay_max >= 0),
  pay_currency char(3) check (pay_currency in ('USD', 'CAD')),
  pay_source text check (pay_source in ('ats_field', 'description')),
  description_excerpt text not null default '' check (octet_length(description_excerpt) <= 4096),
  description_hash text,
  -- Only ever set from a structured ATS field (TEST_PLAN invariant).
  employer_posted_at timestamptz,
  posted_at_precision text check (posted_at_precision in ('exact', 'day', 'relative', 'none')),
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  closed_at timestamptz,
  status text not null default 'open' check (status in ('open', 'closed')),
  repost_of_id bigint references public.roles (id) on delete set null,
  original_first_seen_at timestamptz not null default now(),
  is_ghost_suspect boolean not null default false,
  board_inactive boolean not null default false,
  -- Maintained by trigger: title (A), company name (A), excerpt (C).
  search_tsv tsvector,
  unique (board_id, external_id),
  check (pay_min is null or pay_max is null or pay_min <= pay_max),
  check ((status = 'closed') = (closed_at is not null))
);

create index roles_open_first_seen_idx on public.roles (status, first_seen_at desc);
create index roles_family_level_idx on public.roles (family, level);
create index roles_board_id_idx on public.roles (board_id);
create index roles_search_tsv_idx on public.roles using gin (search_tsv);

create or replace function public.roles_search_tsv()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  company_name text;
begin
  select c.name into company_name
  from public.boards b join public.companies c on c.id = b.company_id
  where b.id = new.board_id;

  new.search_tsv :=
    setweight(to_tsvector('english', coalesce(new.title, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(company_name, '')), 'A') ||
    setweight(to_tsvector('english', coalesce(new.description_excerpt, '')), 'C');
  return new;
end;
$$;

create trigger roles_search_tsv_trg
  before insert or update of title, description_excerpt, board_id on public.roles
  for each row execute function public.roles_search_tsv();

create table public.role_locations (
  id bigint generated always as identity primary key,
  role_id bigint not null references public.roles (id) on delete cascade,
  raw text not null,
  country char(2) check (country in ('US', 'CA')),
  region text,
  city text,
  county_fips text check (county_fips is null or county_fips ~ '^[0-9]{5}$'),
  ca_hub text check (ca_hub in ('toronto', 'vancouver', 'montreal', 'ottawa', 'waterloo', 'calgary')),
  in_philly_metro boolean not null default false,
  is_remote boolean not null default false
);

create index role_locations_role_id_idx on public.role_locations (role_id);
create index role_locations_philly_idx on public.role_locations (role_id) where in_philly_metro;

create table public.crawl_runs (
  id bigint generated always as identity primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  status text not null default 'running' check (status in ('running', 'succeeded', 'failed')),
  boards_total int not null default 0,
  boards_succeeded int not null default 0,
  boards_failed int not null default 0,
  roles_opened int not null default 0,
  roles_closed int not null default 0,
  roles_updated int not null default 0
);

create table public.board_runs (
  id bigint generated always as identity primary key,
  run_id bigint not null references public.crawl_runs (id) on delete cascade,
  board_id bigint not null references public.boards (id) on delete cascade,
  started_at timestamptz not null default now(),
  duration_ms int,
  -- ADR-0006: only success_complete may close roles.
  outcome text not null check (
    outcome in ('success_complete', 'success_truncated', 'failed', 'skipped')
  ),
  http_status int,
  error_class text,
  items_returned int,
  meta_total int
);

create index board_runs_run_id_idx on public.board_runs (run_id);
create index board_runs_board_id_idx on public.board_runs (board_id, started_at desc);

create table public.role_observations (
  role_id bigint not null references public.roles (id) on delete cascade,
  run_id bigint not null references public.crawl_runs (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (role_id, run_id)
);

create index role_observations_seen_at_idx on public.role_observations (seen_at);

-- ---------------------------------------------------------------------------
-- 2. Member data
-- ---------------------------------------------------------------------------

create table public.members (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  role text not null default 'member' check (role in ('member', 'admin')),
  digest_frequency text not null default 'weekly' check (digest_frequency in ('daily', 'weekly', 'off')),
  digest_last_sent_at timestamptz,
  unsubscribe_token uuid not null default gen_random_uuid() unique,
  created_at timestamptz not null default now()
);

-- Creates the members row when Supabase Auth creates a user (invite accepted).
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.members (user_id) values (new.id) on conflict (user_id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- True when the caller is a signed-in admin. Security definer so it can read
-- members without recursing through RLS.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.members m where m.user_id = auth.uid() and m.role = 'admin'
  );
$$;

create table public.saved_searches (
  id bigint generated always as identity primary key,
  user_id uuid not null default auth.uid() references public.members (user_id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  filters jsonb not null default '{}'::jsonb check (jsonb_typeof(filters) = 'object'),
  created_at timestamptz not null default now()
);

create index saved_searches_user_id_idx on public.saved_searches (user_id);

create or replace function public.enforce_saved_search_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select count(*) from public.saved_searches s where s.user_id = new.user_id) >= 10 then
    raise exception 'saved search limit reached (10 per member)' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger saved_searches_limit
  before insert on public.saved_searches
  for each row execute function public.enforce_saved_search_limit();

create table public.digest_sends (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.members (user_id) on delete cascade,
  sent_at timestamptz not null default now(),
  role_count int not null check (role_count > 0),
  provider_message_id text
);

create index digest_sends_user_id_idx on public.digest_sends (user_id, sent_at desc);

create table public.digest_items (
  send_id bigint not null references public.digest_sends (id) on delete cascade,
  role_id bigint not null references public.roles (id) on delete cascade,
  primary key (send_id, role_id)
);

-- ---------------------------------------------------------------------------
-- 3. Row-level security
-- ---------------------------------------------------------------------------
-- The service role (CI jobs) bypasses RLS. Anonymous users get no policies and
-- no grants, so they can read nothing.

alter table public.companies enable row level security;
alter table public.boards enable row level security;
alter table public.roles enable row level security;
alter table public.role_locations enable row level security;
alter table public.crawl_runs enable row level security;
alter table public.board_runs enable row level security;
alter table public.role_observations enable row level security;
alter table public.members enable row level security;
alter table public.saved_searches enable row level security;
alter table public.digest_sends enable row level security;
alter table public.digest_items enable row level security;

revoke all on all tables in schema public from anon;
revoke all on all tables in schema public from authenticated;
revoke execute on all functions in schema public from anon;

-- Catalog: members read active/open rows; admins read everything.
grant select on public.companies, public.boards, public.roles, public.role_locations to authenticated;

create policy companies_member_read on public.companies for select to authenticated
  using (status = 'active' or public.is_admin());

create policy boards_member_read on public.boards for select to authenticated
  using (
    public.is_admin()
    or (enabled and exists (
      select 1 from public.companies c where c.id = company_id and c.status = 'active'
    ))
  );

create policy roles_member_read on public.roles for select to authenticated
  using (status = 'open' or public.is_admin());

create policy role_locations_member_read on public.role_locations for select to authenticated
  using (
    public.is_admin()
    or exists (select 1 from public.roles r where r.id = role_id and r.status = 'open')
  );

-- Crawl metadata: admins only.
grant select on public.crawl_runs, public.board_runs, public.role_observations to authenticated;

create policy crawl_runs_admin_read on public.crawl_runs for select to authenticated
  using (public.is_admin());
create policy board_runs_admin_read on public.board_runs for select to authenticated
  using (public.is_admin());
create policy role_observations_admin_read on public.role_observations for select to authenticated
  using (public.is_admin());

-- members: read own row (admins read all); update only display_name and
-- digest_frequency on own row. Admins change roles through the dashboard / SQL.
grant select on public.members to authenticated;
grant update (display_name, digest_frequency) on public.members to authenticated;

create policy members_read on public.members for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy members_update_own on public.members for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- saved_searches: own rows only; admins have no access (privacy by default).
grant select, insert, update, delete on public.saved_searches to authenticated;

create policy saved_searches_own on public.saved_searches for all to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- digests: members read their own history; writes come from the service role.
grant select on public.digest_sends, public.digest_items to authenticated;

create policy digest_sends_own on public.digest_sends for select to authenticated
  using (user_id = auth.uid());
create policy digest_items_own on public.digest_items for select to authenticated
  using (exists (select 1 from public.digest_sends d where d.id = send_id and d.user_id = auth.uid()));

-- Security definer functions are not callable by default.
revoke execute on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;
revoke execute on function public.handle_new_user() from public;
