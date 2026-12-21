#!/usr/bin/env bash
# Local Unix socket and an empty gc_work_test database only. The fixture checks both
# before DDL. Keep the original receiving RPC inside the single rollback transaction.
set -euo pipefail
cd "$(dirname "$0")/.."
source_sql=supabase/migrations/20261214193720_cargo_parcel_receive_session.sql
test "$(grep -Eic '^(begin;|commit;)$' "$source_sql")" = 2
{
  echo '\ir tests/support/erbil-fixture.sql'
  cat tests/support/pilot-setup.sql
  sed '/^begin;$/d; /^commit;$/d' "$source_sql"
  echo '\ir supabase/migrations/20261218135203_warehouse_scan_review.sql'
  echo '\ir tests/support/iraq-fixture.sql'
  echo '\ir tests/support/pilot-day.sql'
  echo '\ir tests/support/pilot-report.sql'
  echo 'rollback;'
} | psql -Xq -v ON_ERROR_STOP=1 -d gc_work_test
