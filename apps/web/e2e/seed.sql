-- Made-up companies and roles for the browser tests. cleanUp() in stack.ts deletes them.
insert into public.companies (slug, name, industry, status) values
  ('zz-e2e-alder', 'Alder Example Bank', 'Banking', 'active'),
  ('zz-e2e-birch', 'Birch Example Software', null, 'active');
insert into public.boards (company_id, platform, token, last_success_at)
select id, 'lever', slug, now() - interval '3 hours'
from public.companies where slug like 'zz-e2e-%';

insert into public.roles (board_id, external_id, title, family, level, classifier_version, url,
  workplace_type, remote_scope, employment_type, pay_min, pay_max, pay_currency, pay_source,
  description_excerpt, employer_posted_at, posted_at_precision, first_seen_at,
  original_first_seen_at, is_ghost_suspect, status, closed_at)
select b.id, x.ext, x.title, x.family, x.level, 't', 'https://jobs.example.com/' || x.ext,
  x.workplace, x.scope, 'full_time', x.pay, x.pay + 30000,
  case when x.pay is not null then 'USD' end, case when x.pay is not null then 'ats_field' end,
  x.excerpt, x.posted, case when x.posted is null then 'none' else 'day' end,
  coalesce(x.posted, now()), coalesce(x.posted, now()), x.ghost,
  case when x.closed then 'closed' else 'open' end, case when x.closed then now() end
from (values
  ('payments', 'Senior Product Manager, Payments', 'pm', 'senior', 'hybrid', null, 150000,
    '<b>Own</b> card payments.', now() - interval '3 days', false, false),
  ('lending', 'Director of Product, Lending', 'leadership', 'director', 'remote', 'us', 210000,
    'Lead the lending team.', now() - interval '100 days', true, false),
  ('claims', 'Product Owner, Claims', 'po', 'pm', 'unknown', null, null,
    'Look after claims.', null, false, false),
  ('cards', 'Group Product Manager, Cards', 'pm', 'group_manager', 'hybrid', null, null,
    'Lead cards.', now() - interval '20 days', false, true)
) as x(ext, title, family, level, workplace, scope, pay, excerpt, posted, ghost, closed)
join public.boards b on b.token = 'zz-e2e-alder';

-- Enough for a second page.
insert into public.roles (board_id, external_id, title, family, level, classifier_version, url,
  workplace_type, pay_min, pay_max, pay_currency, pay_source, description_excerpt,
  employer_posted_at, posted_at_precision, first_seen_at, original_first_seen_at)
select b.id, 'filler-' || i, 'Product Manager, Team ' || i, 'pm', 'pm', 't',
  'https://jobs.example.com/filler-' || i, 'onsite', 120000, 140000, 'USD', 'ats_field',
  'Work with team ' || i || '.', now() - i * interval '6 hours', 'day',
  now() - i * interval '6 hours', now() - i * interval '6 hours'
from generate_series(5, 74) i
join public.boards b on b.token = 'zz-e2e-birch';

insert into public.role_locations (role_id, raw, country, region, city, county_fips, in_philly_metro)
select r.id, 'Philadelphia, PA', 'US', 'PA', 'Philadelphia', '42101', true
from public.roles r join public.boards b on b.id = r.board_id where b.token = 'zz-e2e-alder';
insert into public.role_locations (role_id, raw, country, region)
select r.id, 'New York, NY', 'US', 'NY'
from public.roles r join public.boards b on b.id = r.board_id where b.token = 'zz-e2e-birch';

with run as (
  insert into public.crawl_runs (started_at, finished_at, status, boards_total, boards_succeeded,
    boards_failed, roles_opened, roles_closed)
  values (now() - interval '3 hours', now() - interval '160 minutes', 'succeeded', 2, 1, 1, 73, 1)
  returning id
)
insert into public.board_runs (run_id, board_id, outcome, http_status, error_class)
select run.id, b.id, case when b.token = 'zz-e2e-alder' then 'success_complete' else 'failed' end,
  case when b.token = 'zz-e2e-alder' then 200 else 500 end,
  case when b.token = 'zz-e2e-alder' then null else 'http_error' end
from run, public.boards b where b.token like 'zz-e2e-%';
update public.boards set consecutive_failures = 1 where token = 'zz-e2e-birch';
