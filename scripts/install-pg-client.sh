#!/usr/bin/env bash
# Installs the Postgres client programs (pg_dump, psql) of one major version on a
# GitHub Ubuntu runner, from the PostgreSQL project's own package repository, and
# prints the directory they are in.
#   scripts/install-pg-client.sh 17
# The version must match `major_version` in supabase/config.toml: pg_dump refuses
# to dump a server newer than itself.
set -euo pipefail

major="${1:?usage: scripts/install-pg-client.sh <major-version>}"
bin="/usr/lib/postgresql/$major/bin"
if [[ ! -x "$bin/pg_dump" ]]; then
  sudo apt-get update -qq >/dev/null
  sudo apt-get install -y -qq postgresql-common >/dev/null
  sudo /usr/share/postgresql-common/pgdg/apt.postgresql.org.sh -y >/dev/null
  sudo apt-get install -y -qq "postgresql-client-$major" >/dev/null
fi
"$bin/pg_dump" --version >&2
echo "$bin"
