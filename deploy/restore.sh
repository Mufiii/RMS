#!/usr/bin/env bash
# Restores a dump into a NEW database. It never overwrites an existing one.
#   deploy/restore.sh /var/backups/rms/daily/rms-….dump rms_restored
# Reads DATABASE_URL for the server and user; that user needs CREATEDB.
set -euo pipefail
: "${DATABASE_URL:?not set}"
dump="${1:?usage: restore.sh <dump file> <new database name>}"
name="${2:?usage: restore.sh <dump file> <new database name>}"
[[ "$name" =~ ^[a-z_][a-z0-9_]*$ ]] || { echo "Use a lowercase database name." >&2; exit 1; }
url="${DATABASE_URL%%\?*}"
server="${url%/*}"

createdb --maintenance-db="$server/postgres" "$name" # fails if it already exists
pg_restore --no-owner --exit-on-error --dbname="$server/$name" "$dump"
psql --dbname="$server/$name" --no-psqlrc --tuples-only --command="
  SELECT 'customers ' || count(*) FROM customers UNION ALL
  SELECT 'orders ' || count(*) FROM rental_orders UNION ALL
  SELECT 'payments ' || count(*) FROM payments"
echo "Restored into \"$name\". To use it, point DATABASE_URL at it and restart the service."
