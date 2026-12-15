#!/usr/bin/env bash
# Runs the SQL tests in supabase/sql-tests against a database.
#   Local plain Postgres:  scripts/db-test.sh --local postgresql://postgres@localhost:5432/radar_test
#     (applies a minimal Supabase stub + all migrations to an EMPTY database first)
#   Supabase (CI):         scripts/db-test.sh postgresql://postgres:postgres@127.0.0.1:54322/postgres
#     (migrations are already applied by `supabase start`)
set -euo pipefail
cd "$(dirname "$0")/.."

local_mode=false
if [[ "${1:-}" == "--local" ]]; then local_mode=true; shift; fi
db_url="${1:?usage: scripts/db-test.sh [--local] <database-url>}"
psql_cmd=(psql "$db_url" -v ON_ERROR_STOP=1 -q -X)

if $local_mode; then
  "${psql_cmd[@]}" -f supabase/sql-tests/_local_supabase_stub.sql
  for f in supabase/migrations/*.sql; do
    echo "applying $f"
    "${psql_cmd[@]}" -f "$f"
  done
fi

for t in supabase/sql-tests/*.test.sql; do
  echo "running $t"
  "${psql_cmd[@]}" -f "$t"
done
