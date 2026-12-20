-- Shared synthetic relations for the work queue and the backup round-trip.
create table public.cargo_loads(id uuid primary key,load_code text,origin text,status text);
create table public.cargo_load_items(id uuid primary key,load_id uuid references public.cargo_loads,
  directory_customer_id uuid,gc_code text,customer_label text,boxes int,pieces int,item_type text,
  delivered_at timestamptz,delivery_receiver text,delivery_photos jsonb default '[]'::jsonb);
create table public.cargo_parcels(id uuid primary key,tracking_number text,kind text,item_id uuid,load_id uuid,
  directory_customer_id uuid,gc_code text,carton_no int,carton_total int);
create table public.gc_cost_gaps(id uuid,load_id uuid,load_code text,origin text,mode text,status text,
  gc_code text,customer_label text,item_type text,billing_unit text,quantity_missing bool,price_missing bool,carrier_missing bool);
create table public.ledger_cash_entries(id uuid primary key,entry_date date,amount numeric,currency text,
  source_ref text,direction text,branch text);
create table public.gc_stocktakes(id uuid primary key,bin text,depot text,kind text,created_at timestamptz default now());
create table public.gc_stocktake_results(id uuid primary key,stocktake_id uuid,expected int,matched int,extra int);
create table public.gc_live_stops(id uuid primary key,trip_id uuid,reference text,position int,updated_at timestamptz,revision int,state text);
