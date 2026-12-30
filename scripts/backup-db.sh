#!/usr/bin/env bash
# Dumps the database and encrypts the dump, for backup.yml and db-migrate.yml.
#   scripts/backup-db.sh <output-file>
# Needs SUPABASE_DB_URL and BACKUP_PASSPHRASE in the environment. PG_BIN may name
# the directory of a pg_dump at least as new as the server.
#
# The output is a tar archive encrypted with AES-256 (openssl, PBKDF2). Inside:
#   public.dump        schema and data of `public`, plus the list of applied migrations
#                      (`supabase_migrations`), in pg_dump's custom format
#   auth.dump          data of every table in `auth` (members' sign-ins, connected AI apps)
#   role-settings.txt  settings stored on database roles, which no schema dump carries
#   triggers-outside-public.sql
#                      our triggers on tables of other schemas (the one on auth.users
#                      that makes a member's row); a dump of `public` leaves them out
#   SHA256SUMS         checksums of the files above
# Restore: docs/engineering/OPERATIONS.md, "Restore from a backup".
#
# The repository is public and so are its artifacts: this script prints sizes and
# counts only, and deletes the unencrypted files before it ends.
set -euo pipefail

out="${1:?usage: scripts/backup-db.sh <output-file>}"
if [[ -z "${SUPABASE_DB_URL:-}" ]]; then
  echo "::error::SUPABASE_DB_URL is not set. See docs/engineering/OPERATIONS.md."
  exit 1
fi
if [[ -z "${BACKUP_PASSPHRASE:-}" ]]; then
  echo "::error::BACKUP_PASSPHRASE is not set, so the dump can't be encrypted. Nothing was dumped. See docs/engineering/OPERATIONS.md."
  exit 1
fi

bin="${PG_BIN:+$PG_BIN/}"
psql_cmd=("${bin}psql" "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -q -X -At)

server_major="$("${psql_cmd[@]}" -c "select current_setting('server_version_num')::int / 10000")"
client_major="$("${bin}pg_dump" --version | sed -E 's/.* ([0-9]+)(\.[0-9]+)*.*/\1/')"
if ((client_major < server_major)); then
  echo "::error::pg_dump is version $client_major but the database is version $server_major. Install a newer client."
  exit 1
fi
echo "Database is Postgres $server_major; pg_dump is $client_major."

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
umask 077

"${bin}pg_dump" "$SUPABASE_DB_URL" --format=custom --no-owner \
  --schema=public --schema=supabase_migrations --file="$work/public.dump"
"${bin}pg_dump" "$SUPABASE_DB_URL" --format=custom --data-only \
  --schema=auth --file="$work/auth.dump"
"${psql_cmd[@]}" >"$work/role-settings.txt" -c "
  select coalesce(r.rolname, '(all roles)') || ': ' || s.setting
  from pg_db_role_setting rs
  left join pg_roles r on r.oid = rs.setrole
  cross join lateral unnest(rs.setconfig) as s(setting)
  order by 1"

"${psql_cmd[@]}" >"$work/triggers-outside-public.sql" -c "
  select pg_get_triggerdef(t.oid) || ';'
  from pg_trigger t
  join pg_class c on c.oid = t.tgrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_proc p on p.oid = t.tgfoid
  join pg_namespace pn on pn.oid = p.pronamespace
  where not t.tgisinternal and n.nspname <> 'public' and pn.nspname = 'public'
  order by 1"

tables() { "${bin}pg_restore" --list "$1" | grep -c ' TABLE DATA ' || true; }
size() { wc -c <"$1" | tr -d ' '; }
public_tables="$(tables "$work/public.dump")"
auth_tables="$(tables "$work/auth.dump")"
if ((public_tables == 0 || auth_tables == 0)); then
  echo "::error::The dump has $public_tables public tables and $auth_tables auth tables; expected some of each."
  exit 1
fi

files=(public.dump auth.dump role-settings.txt triggers-outside-public.sql)
(cd "$work" && shasum -a 256 "${files[@]}" >SHA256SUMS)
tar -C "$work" -cf "$work/backup.tar" "${files[@]}" SHA256SUMS

# The passphrase is read from the environment, never from the command line.
encrypt=(openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -md sha256 -pass env:BACKUP_PASSPHRASE)
"${encrypt[@]}" -salt -in "$work/backup.tar" -out "$out"

# Prove the file can be decrypted before anyone depends on it.
want="$(shasum -a 256 <"$work/backup.tar")"
got="$("${encrypt[@]}" -d -in "$out" | shasum -a 256)"
if [[ "$want" != "$got" ]]; then
  rm -f "$out"
  echo "::error::The encrypted backup did not decrypt to the same bytes. Nothing was kept."
  exit 1
fi

{
  echo "public.dump: $public_tables tables, $(size "$work/public.dump") bytes"
  echo "auth.dump: $auth_tables tables, $(size "$work/auth.dump") bytes"
  echo "role settings: $(wc -l <"$work/role-settings.txt" | tr -d ' ') lines"
  echo "triggers outside public: $(wc -l <"$work/triggers-outside-public.sql" | tr -d ' ')"
  echo "encrypted backup: $(size "$out") bytes"
} | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
