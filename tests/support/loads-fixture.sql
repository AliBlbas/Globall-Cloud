-- The real load tables, built from their own migrations inside the suite's transaction, so every constraint and
-- trigger is the one in use. Needs PostgreSQL 17 (as in production) and psql started in the tests directory.
-- The begin/commit lines of the older files are left out: the whole suite is rolled back at the end.
\ir staff-fixture.sql
alter table public.customer_directory add column id uuid primary key default gen_random_uuid(), add column gc_code text,
  add column name text, add column is_active boolean default true;
create table public.ledger_cash_entries(id uuid primary key,entry_date date,amount numeric,currency text,direction text,branch text,
  reason text,receipt_no text,voided_at timestamptz,created_at timestamptz);
create table public.staff_activity_log(staff_id uuid,staff_name text,action text,target_id text,details text);
create table public.customer_notifications(customer_user_id uuid,kind text,event_key text,title text,body text,action_url text,
  unique(customer_user_id,event_key));
create table public.delivery_assignments(id uuid primary key,shipment_id text,assigned_staff_id uuid,status text,proof_id uuid,
  route_started_at timestamptz,updated_at timestamptz);
create table public.delivery_proofs(id uuid,shipment_id text,receiver_name text,created_by uuid,delivered_at timestamptz);
create table public.shipments(id uuid primary key,tracking_number text,tracking_id text,customer_gc_code text,directory_customer_id uuid,
  origin_key text,carton_count integer,cargo_type text,tracking_updated_at timestamptz,created_at timestamp,
  operational_status text,status text,archived_at timestamptz);
create table public.gc_finance_decisions(request_id uuid,approved boolean);
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261211053633_cargo_loads_v1.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261211192403_cargo_routes_and_parcels.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261211210607_cargo_carton_stickers.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261212122709_cargo_scan_delivery_payments.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261212164622_enable_dubai_sea_cargo_route.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261213160225_cargo_parcel_prealerts.sql`
:m
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261214193720_cargo_parcel_receive_session.sql`
:m
-- Stand-ins for the owner's reports and money tables: only what the later files name.
create table public.gc_finance_requests(id uuid primary key,amount numeric,currency text,description text,business_day date,
  load_id uuid references public.cargo_loads);
create table public.gc_load_expenses(id uuid primary key default gen_random_uuid(),load_id uuid not null references public.cargo_loads);
create table public.gc_transit_board(kind text,id uuid,code text,origin text,days_left int,eta_day date,estimated boolean);
create view public.gc_warehouse_flags with(security_invoker=true) as
  select null::text as kind,null::uuid as load_id,null::text as code,null::text as origin,null::uuid as item_id,
    null::text as gc_code,null::text as tracking,null::int as expected,null::int as actual,null::int as days where false;
\ir ../../supabase/migrations/20261218163532_inventory_and_stocktakes.sql
\ir ../../supabase/migrations/20261220201822_scan_load_progress.sql
\ir ../../supabase/migrations/20261220233430_erbil_receipt_control.sql
revoke usage on schema private from service_role;
\ir ../../supabase/migrations/20261221001421_customer_carton_packing.sql
\ir ../../supabase/migrations/20261218164743_dispatch_and_handover.sql
\ir ../../supabase/migrations/20261221012818_dispatch_verification.sql
\ir ../../supabase/migrations/20261221013356_activate_verified_departures.sql
\ir ../../supabase/migrations/20261221012826_customer_parcel_journey.sql
\ir ../../supabase/migrations/20261221020944_erbil_receipt_manifest.sql
\ir ../../supabase/migrations/20261221024120_erbil_customer_instructions.sql
\ir ../../supabase/migrations/20261221094109_erbil_followup.sql
\ir ../../supabase/migrations/20261221094132_iraq_delivery.sql
\ir ../../supabase/migrations/20261224193959_departure_with_reason.sql
-- The owner's report is only changed here; tests/database/management-report.mjs runs it.
\set m `sed -n '/^create function public.gc_management_report/,/^end [$][$];/p' ../supabase/migrations/20261218172049_owner_period_report.sql`
:m
grant select on public.customer_directory,public.staff,public.gc_warehouse_flags,public.gc_transit_board to service_role;
