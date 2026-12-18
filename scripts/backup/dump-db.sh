#!/usr/bin/env bash
# Dump the Supabase database into OUTDIR as one backup set:
#   roles.sql, schema.sql, data.sql   (supabase db dump, the official way)
#   extras.sql                        (auth/storage policies and triggers the dump leaves out)
#   outbound.sql                      (webhooks, cron jobs, Vault secret names; reference only)
#
# Usage: SUPABASE_DB_URL=postgresql://... scripts/backup/dump-db.sh OUTDIR
# The connection string is read from the environment and never printed.
# Needs Docker (the Supabase CLI runs pg_dump in the Postgres image), psql and Node.
set -euo pipefail

out="${1:?usage: dump-db.sh OUTDIR}"
: "${SUPABASE_DB_URL:?SUPABASE_DB_URL is required}"
cli="${SUPABASE_CLI:-supabase@3.6.0}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

umask 077
mkdir -p "$out"
out="$(cd "$out" && pwd)"

# Run the CLI from an empty folder so no project config is picked up.
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
cd "$work"

sb() { npx --yes "$cli" "$@"; }

echo "Dumping roles"
sb db dump --remote="$SUPABASE_DB_URL" --role-only -f "$out/roles.sql"
echo "Dumping schema"
sb db dump --remote="$SUPABASE_DB_URL" -f "$out/schema.sql"
# pg_tle packages are stored outside the schemas exported by the CLI.
# Keep the exact source private and let the existing schema encryption cover it.
psql "$SUPABASE_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$here/dbdev.sql" -o "$work/dbdev.json"
node "$here/dbdev.mjs" "$out/schema.sql" "$work/dbdev.json"
echo "Dumping data"
# Two tables of Storage's vector feature, which this app does not use, are left out.
sb db dump --remote="$SUPABASE_DB_URL" --data-only --use-copy -x storage.buckets_vectors -x storage.vector_indexes -f "$out/data.sql"
echo "Writing auth/storage policies and triggers"
psql "$SUPABASE_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$here/managed-extras.sql" -o "$out/extras.sql"
echo "Writing the outbound-connections reference"
psql "$SUPABASE_DB_URL" -X -q -At -v ON_ERROR_STOP=1 -f "$here/outbound.sql" -o "$out/outbound.sql"

for f in roles schema data extras outbound; do
  if [ ! -s "$out/$f.sql" ]; then
    echo "::error::$f.sql is empty: the dump did not complete"
    exit 1
  fi
done
grep -q '^CREATE TABLE' "$out/schema.sql" || { echo "::error::schema.sql has no tables"; exit 1; }
grep -q '^COPY ' "$out/data.sql" || { echo "::error::data.sql has no data blocks"; exit 1; }
echo "Database dump complete ($(du -sh "$out" | cut -f1))"
