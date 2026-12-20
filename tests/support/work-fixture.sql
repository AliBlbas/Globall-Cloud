-- Synthetic excerpt of the deployed schema. No operational records or passwords.
\ir staff-fixture.sql
\ir ../../supabase/migrations/20261219085958_my_staff_sessions.sql
alter table public.customer_directory add column id uuid primary key,add column gc_code text,add column code text;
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
insert into public.cargo_loads values (fixture.id(100),'DU-T1','dubai','receiving'),(fixture.id(101),'CN-T1','china','receiving'),
 (fixture.id(102),'DU-T2','dubai','arrived');
insert into public.customer_directory(id,gc_code) values (fixture.id(80),'GC-244');
insert into public.cargo_load_items(id,load_id,directory_customer_id,gc_code,customer_label,boxes,pieces,item_type)
values (fixture.id(200),fixture.id(100),null,null,'First <b>private</b>',4,0,'general'),
  (fixture.id(201),fixture.id(100),null,null,'Second recipient',6,0,'general'),
  (fixture.id(202),fixture.id(100),fixture.id(80),'gc-٢٤٤','Linked',2,0,'general'),
  (fixture.id(203),fixture.id(101),fixture.id(80),'GC-244','CN matched line',1,0,'general'),
  (fixture.id(204),fixture.id(102),null,'GC-91','Historical',1,0,'general'),
  (fixture.id(205),fixture.id(102),null,'GC-92','Proof object',1,0,'general'),
  (fixture.id(206),fixture.id(102),null,'GC-93','Proof string',1,0,'general');
update public.cargo_load_items set delivered_at=now() where load_id=fixture.id(102);
update public.cargo_load_items set delivery_receiver='Fixture',delivery_photos='[{"path":"local.jpg"}]' where id=fixture.id(205);
update public.cargo_load_items set delivery_receiver='Fixture',delivery_photos='["local.jpg"]' where id=fixture.id(206);
insert into public.cargo_parcels(id,item_id,load_id,tracking_number,kind)
 select fixture.id(300+n),fixture.id(case when n<=4 then 200 else 201 end),fixture.id(100),'STK-TEST-'||n,'sticker'
 from generate_series(1,10) n;
insert into public.cargo_parcels(id,item_id,load_id,directory_customer_id,tracking_number,kind,gc_code) values
 (fixture.id(350),fixture.id(202),fixture.id(100),fixture.id(80),'JTE-USR-TEST','carrier','GC - 244'),
 (fixture.id(351),fixture.id(202),fixture.id(100),fixture.id(80),'TEST-STICKER','sticker','GC244'),
 (fixture.id(352),fixture.id(203),fixture.id(101),fixture.id(80),'TEST-CN','carrier','GC-2441');
insert into public.gc_cost_gaps(id,load_id,load_code,origin,status,item_type,billing_unit,quantity_missing,price_missing,carrier_missing)
 values (fixture.id(202),fixture.id(100),'DU-T1','dubai','receiving','general','kg',true,true,false);
insert into public.ledger_cash_entries values(fixture.id(401),current_date,50,'USD','TEST-R1','in',null);
insert into public.gc_stocktakes(id,bin,depot,kind) values
 (fixture.id(501),'A1','hawler','sticker'),(fixture.id(502),'A2','hawler','carrier'),(fixture.id(503),'A3','china','carrier');
insert into public.gc_stocktake_results values (fixture.id(601),fixture.id(501),4,3,1),(fixture.id(602),fixture.id(502),2,2,0);
insert into public.gc_live_stops values (fixture.id(801),fixture.id(800),'T1',1,now(),1,'delayed');
\ir ../../supabase/migrations/20261220215353_operational_review_queue.sql

create function fixture.work(action text,k text,n int,params jsonb default '{}') returns jsonb language sql volatile as $$
  select public.gc_work_queue(jsonb_build_object('action',action,'kind',k,'subject',fixture.id(n))||params)
$$;
create function fixture.snapshot(k text,n int) returns jsonb language sql volatile as $$
  select x - array['owner_name','responsible','deadline','scope','facts','load_id','state','late','label']
  from (select fixture.work('detail',k,n)->'row' as x)t
$$;
create function fixture.move(action text,k text,n int,req int,params jsonb default '{}') returns jsonb language sql volatile as $$
  select public.gc_work_queue(fixture.snapshot(k,n)||jsonb_build_object('action',action,'request_id',fixture.id(req),
    'confirmed',true,'note','Reference checked in test')||params)
$$;
create function fixture.assign(k text,n int,req int,worker int) returns jsonb language sql volatile as $$
  select fixture.move('assign',k,n,req,jsonb_build_object('responsible',fixture.id(worker),
   'deadline',to_char((now() at time zone 'UTC')+interval '2 days','YYYY-MM-DD"T"HH24:MI:SS"Z"')))
$$;
