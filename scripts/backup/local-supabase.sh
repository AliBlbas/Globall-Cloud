#!/usr/bin/env bash
# Start or stop a throwaway local Supabase (Docker) on this machine.
# Restore drills load backups into it, never into production.
#
#   scripts/backup/local-supabase.sh start DIR   start it; write DIR/drill.env
#   scripts/backup/local-supabase.sh start-ci DIR   choose ports on a fresh runner
#   scripts/backup/local-supabase.sh stop DIR    stop it and delete its data
#
# drill.env holds DRILL_API_URL, DRILL_DB_URL, DRILL_SERVICE_KEY and
# DRILL_ANON_KEY: the fixed, public keys every local Supabase uses.
set -euo pipefail
umask 077

cmd="${1:?usage: local-supabase.sh start|start-ci|stop DIR}"
dir="${2:?usage: local-supabase.sh start|start-ci|stop DIR}"
cli="${SUPABASE_CLI:-supabase@3.6.0}"

mkdir -p "$dir"
cd "$dir"
sb() { npx --yes "$cli" "$@"; }

start_stack() {
  # Only the database, Auth, Storage, REST and the API gateway are needed.
  sb start -x studio,imgproxy,edge-runtime,logflare,vector,mailpit,postgres-meta,supavisor,realtime
}

start_on_runner() {
  # The default 54321/54322 sit in Ubuntu's ephemeral port range. Reserve
  # neither a machine-wide range nor another process's socket. Docker is
  # the authority on whether the bind succeeded.
  local api
  for api in 15421 16421 17421; do
    export SUPABASE_API_PORT="$api" SUPABASE_DB_PORT="$((api + 1))"
    if start_stack > "$tmp" 2>&1; then return 0; fi
    if ! grep -Eiq ":($api|$SUPABASE_DB_PORT)[^0-9].*(address already in use|port is already allocated)" "$tmp"; then
      echo "::error::Local Supabase failed to start. No port retry for an unrelated error." >&2
      return 1
    fi
    echo "::warning::Local ports $api/$SUPABASE_DB_PORT are busy." >&2
    # Only the newly initialized, empty runner project can reach this path.
    # Never touch the service that occupied the port.
    sb stop --no-backup > /dev/null
  done
  echo "::error::No free port pair for the local restore drill." >&2
  return 1
}

case "$cmd" in
  start|start-ci)
    tmp=$(mktemp ./drill.XXXXXXXX)
    trap 'rm -f "$tmp"' EXIT
    if [ "$cmd" = start-ci ]; then
      if [ -e supabase ] || [ -e drill.env ]; then
        echo "::error::The runner needs a fresh throwaway directory." >&2
        exit 1
      fi
      sb init > /dev/null
      start_on_runner
    else
      [ -d supabase ] || sb init > /dev/null
      start_stack
    fi
    sb status -o env --override-name api.url=DRILL_API_URL,db.url=DRILL_DB_URL,auth.service_role_key=DRILL_SERVICE_KEY,auth.anon_key=DRILL_ANON_KEY \
      | grep -E '^DRILL_(API_URL|DB_URL|SERVICE_KEY|ANON_KEY)=' | sed -E 's/="(.*)"$/=\1/' > "$tmp"
    # The workflows source this file. Only four literal, single-value
    # assignments are allowed. Reject a wrong target before fetching a dump.
    for name in DRILL_API_URL DRILL_DB_URL DRILL_SERVICE_KEY DRILL_ANON_KEY; do
      grep -Eq "^$name=[A-Za-z0-9_./:@=-]+$" "$tmp" || { echo "::error::Invalid or missing $name"; exit 1; }
    done
    [ "$(wc -l < "$tmp")" -eq 4 ] || { echo "::error::Unexpected Supabase status fields"; exit 1; }
    if [ "$cmd" = start-ci ]; then
      grep -Fxq "DRILL_DB_URL=postgresql://postgres:postgres@127.0.0.1:$SUPABASE_DB_PORT/postgres" "$tmp" &&
        grep -Fxq "DRILL_API_URL=http://127.0.0.1:$SUPABASE_API_PORT" "$tmp" ||
        { echo "::error::Supabase did not confirm the expected loopback database and API ports."; exit 1; }
    fi
    mv "$tmp" drill.env
    echo "Local Supabase is up"
    ;;
  stop)
    sb stop --no-backup || true
    ;;
  *)
    echo "usage: local-supabase.sh start|start-ci|stop DIR" >&2
    exit 2
    ;;
esac
