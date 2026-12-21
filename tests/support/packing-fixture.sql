\ir staff-fixture.sql
alter table public.customer_directory add column id uuid, add column gc_code text, add column is_active boolean default true;
insert into public.customer_directory(id,gc_code) values(fixture.id(71),'GC-340'),(fixture.id(72),'GC-370');
create table public.cargo_loads (
  id uuid primary key,load_code text,origin text,mode text default 'land',status text,shipped_at timestamptz,
  arrived_at timestamptz,updated_by uuid
);
create table public.cargo_load_items (
  id uuid primary key,load_id uuid references public.cargo_loads,boxes int,pieces int,directory_customer_id uuid,
  gc_code text,item_type text,customer_label text,erbil_arrived_at timestamptz,delivered_at timestamptz,delivered_by uuid,weight_kg numeric,amount_usd numeric
);
create table public.cargo_parcels (
  id uuid primary key,tracking_number text unique,carrier text,load_id uuid,item_id uuid references public.cargo_load_items on delete cascade,
  directory_customer_id uuid,gc_code text,received_on date default current_date,read_method text,created_at timestamptz default now(),
  kind text default 'carrier',carton_no int,carton_total int,erbil_scanned_at timestamptz,erbil_scanned_by uuid,delivered_at timestamptz,delivered_by uuid
);
create index on public.cargo_parcels(item_id,kind,created_at);
create table public.cargo_prealerts(tracking_number text,directory_customer_id uuid,origin text,expected_boxes int,status text,created_at timestamptz);
create table public.gc_transit_board(kind text,id uuid,code text,origin text,days_left int);
create view public.cargo_load_totals with(security_invoker=true) as
  select load_id,count(*)::integer as lines,sum(boxes)::integer as boxes from public.cargo_load_items group by load_id;
create view public.gc_warehouse_flags with(security_invoker=true) as
  select null::text as kind,null::uuid as load_id,null::text as code,null::text as origin,null::uuid as item_id,
    null::text as gc_code,null::text as tracking,null::int as expected,null::int as actual,null::int as days where false;
grant select on all tables in schema public to service_role;
grant update on public.customer_directory,public.cargo_loads,public.cargo_load_items to service_role;
grant all on public.cargo_parcels to service_role;
\ir ../../supabase/migrations/20261218163532_inventory_and_stocktakes.sql
\ir ../../supabase/migrations/20261220201822_scan_load_progress.sql
\ir ../../supabase/migrations/20261220233430_erbil_receipt_control.sql
insert into public.cargo_loads(id,load_code,origin,status) values
  (fixture.id(51),'D1','dubai','receiving'),(fixture.id(52),'C2','china','receiving'),
  (fixture.id(53),'D3','dubai','receiving'),(fixture.id(54),'D4','dubai','shipped');
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,item_type,weight_kg,amount_usd) values
  (fixture.id(61),fixture.id(51),0,7,fixture.id(71),'GC-340','Type A',2.5,37.5),
  (fixture.id(62),fixture.id(52),7,0,fixture.id(71),'GC-340','Type B',null,null),
  (fixture.id(63),fixture.id(53),0,3,fixture.id(71),'GC-340','Type C',null,null),
  (fixture.id(64),fixture.id(53),0,4,fixture.id(71),'GC-340','Type D',null,null),
  (fixture.id(65),fixture.id(53),1,0,fixture.id(72),'GC-370','Type A',null,null),
  (fixture.id(66),fixture.id(54),2,0,fixture.id(72),'GC-370','Type A',null,null);
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code)
  select fixture.id(n+100),'JTE3000000'||lpad(n::text,4,'0'),i.load_id,i.id,i.directory_customer_id,i.gc_code
  from generate_series(1,23) n join public.cargo_load_items i on i.id=fixture.id(case when n<=7 then 61 when n<=14 then 62
    when n<=17 then 63 when n<=21 then 64 when n=22 then 65 else 66 end);
revoke usage on schema private from service_role;
\ir ../../supabase/migrations/20261221001421_customer_carton_packing.sql
create function fixture.pack(line_no int,first_num int,last_num int,request_no int,operator_id int default 3)
returns jsonb language sql as $$
  select public.cargo_seal_carton_v1(i.load_id,i.id,i.directory_customer_id,i.gc_code,
    array(select tracking_number from public.cargo_parcels where id between fixture.id(100+first_num) and fixture.id(100+last_num) order by id desc),
    fixture.id(request_no),fixture.id(operator_id)) from public.cargo_load_items i where id=fixture.id(line_no)
$$;
