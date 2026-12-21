\ir packing-fixture.sql
alter table public.customer_directory add column name text;
alter table public.cargo_loads add column opened_at timestamptz default now(),add column closed_at timestamptz,
  add column carrier_rates jsonb,add column final_cost_usd numeric;
alter table public.cargo_load_items add column customer_key text generated always as (directory_customer_id::text) stored,
  add column payment_status text default 'unpaid',add column billing_unit text default 'kg',add column cbm numeric,
  add column created_at timestamptz default now(),add column rate_usd_per_kg numeric;
create table public.cargo_rate_card(item_type text,origin text,mode text,carrier_usd_per_kg numeric);
create table public.staff_activity_log(staff_id uuid,staff_name text,action text,target_id text,details text,created_at timestamptz default now());
create table public.ledger_cash_entries(id uuid primary key,branch text,currency text,amount numeric,entry_date date,direction text,recorded_by uuid);
create table public.company_cost_entries(id uuid primary key,branch text,currency text,amount numeric,occurred_at timestamptz default now());
create table public.cargo_payments(customer_key text,amount_usd numeric,voided_at timestamptz);
create table public.shipments(id uuid,customer_gc_code text,customer_name text,customer_user_id uuid,directory_customer_id uuid,currency text,
  total_amount numeric,paid_amount numeric,archived_at timestamptz,status text);
create table public.shipment_invoices(id uuid,customer_user_id uuid,shipment_id text,bill_to_name text,currency text,total numeric,paid_total numeric,
  due_at timestamptz,invoice_date date,issued_at timestamptz,status text);
create table public.gc_finance_requests(id uuid,kind text,branch text,amount numeric,units_per_usd numeric,business_day date,load_id uuid);
create table public.gc_finance_decisions(id uuid,request_id uuid);
create table public.gc_cash_periods(id uuid,reopens uuid,through_day date);
create function public.gc_cash_lock_day() returns date
language sql stable security invoker set search_path='' as $$
  select max(c.through_day) from public.gc_cash_periods c where c.reopens is null
    and not exists(select 1 from public.gc_cash_periods r where r.reopens=c.id);
$$;
grant select on all tables in schema public to service_role;
grant insert on public.staff_activity_log to service_role;
\ir ../../supabase/migrations/20261218135700_business_control.sql
\ir ../../supabase/migrations/20261221012830_financial_follow_up.sql
create function fixture.today() returns date language sql stable as $$ select (now() at time zone 'Asia/Baghdad')::date $$;
create function fixture.day_review(u int default 1,k int default null,v text default null) returns jsonb language sql as $$
 select public.gc_day_review_v1(fixture.id(u),fixture.today(),case when k is not null then fixture.id(k) end,v)
$$;
create function fixture.margin() returns jsonb language sql as $$
 select public.gc_branch_month_v1(fixture.id(4),fixture.today())
$$;
create function fixture.recount(amount numeric,req int) returns uuid language sql as $$
  select public.gc_close_cash(fixture.id(4),fixture.id(req),fixture.today(),'hawler','IQD',amount,
    ledger_version,revision,'Counted in test') from public.gc_cash_snapshot(fixture.today()) where branch='hawler' and currency='IQD'
$$;
