select fixture.check_ok(current_database() ~ '^gc_work_test[0-9]*$' and inet_server_addr() is null,'local pilot fixture');
-- Only the columns needed by the origin receiving RPC are missing in the lightweight fixture.
alter table public.cargo_loads add billing_unit text default 'kg';
alter table public.cargo_load_items alter id set default gen_random_uuid(),
  add created_by uuid, add dubai_weight_kg numeric, add cbm numeric, add billing_unit text,
  add rate_usd_per_kg numeric, add dubai_received_dates date[], add dubai_photos jsonb,
  add unique(load_id,customer_key,item_type);
alter table public.cargo_parcels alter id set default gen_random_uuid(), add photo_path text,add created_by uuid;
alter table public.cargo_prealerts add id uuid;
grant insert on public.cargo_load_items,public.staff_activity_log to service_role;
grant update on public.cargo_prealerts to service_role;
insert into public.cargo_loads(id,load_code,origin,status)
  values(fixture.id(201),'PILOT-C','china','receiving'),(fixture.id(202),'PILOT-D','dubai','receiving');
insert into public.customer_directory(id,gc_code,auth_user_id,label)
  select fixture.id(300+n),'GC-'||(9000+n),fixture.id(400+n),'Pilot '||n from generate_series(1,10) n;
