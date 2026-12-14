#!/usr/bin/env bash
# Start or stop a throwaway local Supabase (Docker) on this machine.
# Restore drills load backups into it, never into production.
#
#   scripts/backup/local-supabase.sh start DIR   start it; write DIR/drill.env
#   scripts/backup/local-supabase.sh stop DIR    stop it and delete its data
#
# drill.env holds DRILL_API_URL, DRILL_DB_URL, DRILL_SERVICE_KEY and
# DRILL_ANON_KEY: the fixed, public keys every local Supabase uses.
set -euo pipefail

cmd="${1:?usage: local-supabase.sh start|stop DIR}"
dir="${2:?usage: local-supabase.sh start|stop DIR}"
cli="${SUPABASE_CLI:-supabase@3.6.0}"

mkdir -p "$dir"
cd "$dir"
sb() { npx --yes "$cli" "$@"; }

case "$cmd" in
  start)
    [ -d supabase ] || sb init > /dev/null
    # Only the database, Auth, Storage, REST and the API gateway are needed.
    sb start -x studio,imgproxy,edge-runtime,logflare,vector,mailpit,postgres-meta,supavisor,realtime
    sb status -o env --override-name api.url=DRILL_API_URL,db.url=DRILL_DB_URL,auth.service_role_key=DRILL_SERVICE_KEY,auth.anon_key=DRILL_ANON_KEY \
      | grep -E '^DRILL_(API_URL|DB_URL|SERVICE_KEY|ANON_KEY)=' | sed -E 's/="(.*)"$/=\1/' > drill.env
    for name in DRILL_API_URL DRILL_DB_URL DRILL_SERVICE_KEY DRILL_ANON_KEY; do
      grep -q "^$name=." drill.env || { echo "::error::supabase status did not report $name"; exit 1; }
    done
    echo "Local Supabase is up"
    ;;
  stop)
    sb stop --no-backup || true
    ;;
  *)
    echo "usage: local-supabase.sh start|stop DIR" >&2
    exit 2
    ;;
esac
