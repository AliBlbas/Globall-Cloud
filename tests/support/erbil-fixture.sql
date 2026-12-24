-- The fixture checks the database name and local socket and starts a transaction.
\ir handover-fixture.sql
create table public.staff_activity_log(staff_id uuid,staff_name text,action text,target_id text,details text);
create table public.customer_notifications(customer_user_id uuid,kind text,event_key text,title text,body text,action_url text,
  unique(customer_user_id,event_key));
create table public.delivery_assignments(id uuid primary key,shipment_id text,assigned_staff_id uuid,status text,proof_id uuid,
  route_started_at timestamptz,updated_at timestamptz);
create table public.delivery_proofs(id uuid,shipment_id text,receiver_name text,created_by uuid,delivered_at timestamptz);
create table public.shipments(id uuid primary key,tracking_number text,tracking_id text,customer_gc_code text,directory_customer_id uuid,
  origin_key text,carton_count integer,cargo_type text,tracking_updated_at timestamptz,created_at timestamp,
  operational_status text,status text,archived_at timestamptz);
create table public.gc_finance_requests(id uuid primary key,amount numeric,currency text,description text,business_day date);
create table public.gc_finance_decisions(request_id uuid,approved boolean);
\ir ../../supabase/migrations/20261218164743_dispatch_and_handover.sql
\ir ../../supabase/migrations/20261221012818_dispatch_verification.sql
\ir ../../supabase/migrations/20261221013356_activate_verified_departures.sql
\ir ../../supabase/migrations/20261224193959_departure_with_reason.sql
\ir ../../supabase/migrations/20261221012826_customer_parcel_journey.sql
\ir ../../supabase/migrations/20261221020944_erbil_receipt_manifest.sql
\ir ../../supabase/migrations/20261221024120_erbil_customer_instructions.sql
\ir ../../supabase/migrations/20261221094109_erbil_followup.sql
\ir ../../supabase/migrations/20261221094132_iraq_delivery.sql
alter table public.customer_directory add primary key(id);
\ir ../../supabase/migrations/20261221094152_customer_delivery_preferences.sql

create function fixture.see(line int,actor int default null) returns jsonb language sql as $$
  select public.gc_erbil_choice_v1(case when actor is null then fixture.id(771) end,
    case when actor is null then fixture.id(71) end,fixture.id(actor),fixture.id(line),null,null)
$$;
create function fixture.form(line int,mode text) returns jsonb language sql as $$
  select jsonb_build_object('version',fixture.see(line,8)->>'version','mode',mode,'confirmed',true,
    'combine',false,'customer_pays',mode='forward','source','phone') ||
    case when mode='forward' then jsonb_build_object('city','Duhok','recipient','Example recipient',
      'address','Example Street 21','phone','+9647500000001') else '{}' end
$$;
create function fixture.save(line int,k int,data jsonb,actor int default null) returns jsonb language sql as $$
  select public.gc_erbil_choice_v1(case when actor is null then fixture.id(771) end,
    case when actor is null then fixture.id(71) end,fixture.id(actor),fixture.id(line),fixture.id(k),data)
$$;
create function fixture.queue(tab text default 'all',city text default '',q text default '',operator_id int default 8) returns jsonb language sql as $$
  select public.gc_erbil_board_v1(fixture.id(operator_id),tab,city,q,0)
$$;
create function fixture.plan(line int,k int,ref text,request int default null,city text default null) returns uuid language sql as $$
  select public.gc_plan_trip(fixture.id(1),fixture.id(k),(now() at time zone 'Asia/Baghdad')::date,fixture.id(6),'Test route',
    jsonb_build_array(jsonb_build_object('id',fixture.id(line),'kind','cargo','code','GC-340','reference',ref,
      'destination',city,'instruction',fixture.id(request))))
$$;
create function fixture.trips(driver int default 1,trip int default null) returns jsonb language sql as $$
  select public.gc_trip_board(fixture.id(driver),case when trip is null then 'plan' else 'detail' end,
    fixture.id(trip),null,null,null,0)
$$;
create function fixture.proof(line int,ticket int,courier text default null,actor int default 8,pin text default null)
  returns jsonb language sql as $$
  select public.gc_erbil_handover_v1(array[fixture.id(line)],fixture.id(actor),courier,'Example',
    '[{"path":"example.jpg"}]',pin,jsonb_build_object(fixture.id(line)::text,fixture.id(ticket)))
$$;
