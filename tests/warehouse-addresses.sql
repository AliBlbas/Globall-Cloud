-- Customers send their purchases to whatever these rows say. Who may read them, who may change them,
-- and what stands in them after the correction.
\ir support/staff-fixture.sql

-- The two tables, their rows and their rules as they stood before the correction.
create function private.is_real_authenticated_session() returns boolean language sql stable security definer as
  $$ select auth.uid() is not null and coalesce((auth.jwt()->>'is_anonymous')::boolean,false) is false $$;
create function private.is_staff() returns boolean language sql stable security definer as
  $$ select exists(select 1 from public.staff s where s.id=auth.uid() and s.is_active) $$;
create function private.is_admin() returns boolean language sql stable security definer as
  $$ select exists(select 1 from public.staff s where s.id=auth.uid() and s.is_active and s.role in ('admin','super_admin')) $$;
create function private.is_warehouse_operator() returns boolean language sql stable security definer as
  $$ select exists(select 1 from public.staff s where s.id=auth.uid() and s.is_active and s.role in
    ('admin','super_admin','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery')) $$;
create function public.is_staff() returns boolean language sql stable as $$ select private.is_staff() $$;
create function public.is_admin() returns boolean language sql stable as $$ select private.is_admin() $$;
create function public.is_warehouse_operator() returns boolean language sql stable as $$ select private.is_warehouse_operator() $$;

create table public.gc_warehouse_addresses(id text primary key, country text not null, city text not null, label text not null,
  address text not null, contact text, pickup_hours text, sort_order integer not null default 0,
  is_active boolean not null default true, updated_at timestamptz not null default now());
create table public.warehouse_locations(id uuid primary key default gen_random_uuid(), code text unique not null, name text,
  address_line text, contact_phone text, postal_code text, building_number text, pickup_open time, pickup_close time,
  is_active boolean not null default true, updated_at timestamptz not null default now());
insert into public.gc_warehouse_addresses(id,country,city,label,address,contact,pickup_hours,sort_order,is_active,updated_at) values
  ('china','China','Yiwu','China warehouse','confirm the exact street with staff before publishing',null,null,10,false,'2026-11-25'),
  ('china-air','China','Foshan','China Foshan Air warehouse','广东省佛山市南海区里水镇草场海南州工业区32号 B区 212号-2459','Warehouse phone: 18128741185',null,11,true,'2026-11-25'),
  ('china-sea','China','Foshan','China Foshan General / Sea warehouse','佛山市南海区里水镇共同孔东村东街一巷 2号，启梦芯华创意园 A6仓','Warehouse: 15818124096',null,12,true,'2026-11-25'),
  ('dubai','UAE','Dubai','Dubai Main Gateway warehouse','Dubai, Deira, Al Khabaisi, Street 6A. Postal code: 50819.','+971 50 720 6201',null,20,true,'2026-11-25'),
  ('usa','United States','USA','USA warehouse','USA warehouse address will be published after owner confirmation.','Contact Globall Cloud before ordering',null,30,true,'2026-10-01'),
  ('erbil','Iraq','Erbil','Erbil pickup office','New Erbil, behind Gasha Institute — free office pickup only','Erbil office pickup only','09:00–17:00',40,true,'2026-11-25');
insert into public.warehouse_locations(code,name,address_line,contact_phone,postal_code,building_number,pickup_open,pickup_close) values
  ('AE-DXB','GLOBAL CLOUD company','Dubai, Deira, Al Khabaisi, Street 6A.','+971 507206201','50819','Dubai-Deira-AlKhabaisi-6A street-Global cloud company',null,null),
  ('CN-FS-AIR','Global Cloud China Warehouse — Air','广东省佛山市南海区里水镇草场海南州工业区32号 B区 212号-2459','18128741185',null,'B区 212号-2459',null,null),
  ('IQ-EBL','Global Cloud Erbil Office / Pickup','Erbil, Kurdistan Region, Iraq.',null,null,'','09:00','17:00');

alter table public.gc_warehouse_addresses enable row level security;
grant select,insert,update,delete on public.gc_warehouse_addresses to authenticated;
create policy gc_block_anonymous on public.gc_warehouse_addresses as restrictive for all to authenticated
  using ((select private.is_real_authenticated_session())) with check ((select private.is_real_authenticated_session()));
create policy gc_warehouse_addresses_read on public.gc_warehouse_addresses for select to authenticated using (is_active or is_staff());
create policy gc_warehouse_addresses_operator_insert on public.gc_warehouse_addresses for insert to authenticated with check (is_warehouse_operator());
create policy gc_warehouse_addresses_operator_update on public.gc_warehouse_addresses for update to authenticated
  using (is_warehouse_operator()) with check (is_warehouse_operator());
create policy gc_warehouse_addresses_operator_delete on public.gc_warehouse_addresses for delete to authenticated using (is_warehouse_operator());

\ir ../supabase/migrations/20261225120400_customer_warehouse_addresses.sql
create table fixture.before_map as select * from public.gc_warehouse_addresses;
\ir ../supabase/migrations/20261225132003_dubai_warehouse_map.sql
create table fixture.after_map as select * from public.gc_warehouse_addresses;
\ir ../supabase/migrations/20261226160435_protect_unconfirmed_china_sea.sql

select fixture.check_ok((select not a.is_active and a.address=b.address and a.contact=b.contact
  from public.gc_warehouse_addresses a join fixture.after_map b on b.id='china-sea' where a.id='china-sea-unconfirmed'),
  'the old sea address and contacts are preserved for staff');
select fixture.check_ok(not exists(select * from fixture.after_map where id<>'china-sea'
  except select * from public.gc_warehouse_addresses), 'all other destinations are unchanged');

create function fixture.line(place text,k text) returns jsonb language sql stable as
  $$ select l from public.gc_warehouse_addresses a,jsonb_array_elements(a.fields) l where a.id=place and l->>'key'=k $$;
create function fixture.move(place text) returns int language plpgsql as $$ declare n int; begin
  update public.gc_warehouse_addresses set address='somewhere else' where id=place; get diagnostics n=row_count; return n; end $$;
grant execute on all functions in schema fixture, public, private to anon, authenticated;

-- What a customer reads -------------------------------------------------------------------------------------------
set local role anon;
select fixture.denied('select * from public.gc_warehouse_addresses','42501','a visitor without an account reads no address');
set local role authenticated;
select set_config('request.jwt.claims',jsonb_build_object('sub',fixture.id(900),'role','authenticated','is_anonymous',true)::text,true);
select fixture.check_ok((select count(*)=0 from public.gc_warehouse_addresses),'a guest session reads no address');
select fixture.login(901,'aal1');
select fixture.check_ok((select array_agg(id order by sort_order)=array['dubai','china-air','china-sea','usa','erbil'] from public.gc_warehouse_addresses),
  'a customer reads the places in use only, Dubai first');
select fixture.check_ok((select array_agg(l->>'label')=array['Location','First Name','Family Name','Phone Number','Emirates','City','District',
    'Street Name/Street Number/Nearby Landmark','Building Number/Apartment Number','Detailed address(optional)','Postcode']
  from public.gc_warehouse_addresses a,jsonb_array_elements(a.fields) l where a.id='dubai'),'Dubai has the lines of the form, in the order of the form');
select fixture.check_ok(fixture.line('dubai','first')->>'value'='{code}' and fixture.line('dubai','family')->>'value'='{name}',
  'the customer''s own code and name have their place');
select fixture.check_ok(fixture.line('dubai','phone') @> '{"prefix":"+971","value":"507206201"}','the phone has no first zero and the country code stands apart');
select fixture.check_ok(fixture.line('dubai','street')->>'value'='Street 5th Al mulla warehouses-Al Qusais Ind.1'
  and fixture.line('dubai','building')->>'value'='Warehouse B-24'
  and fixture.line('dubai','detail')->>'value'='Global cloud company-GCX point shipping'
  and fixture.line('dubai','postcode')->>'value'='0000'
  and fixture.line('dubai','district') @> '{"value":"Al Qusais Industrial Area 1","alt":"القصيص منطقة صناعية 1","pick":true}','the values are those of the owner''s guide');
select fixture.check_ok((select a::text !~* 'deira|khabaisi|50819' from public.gc_warehouse_addresses a where id='dubai'),'nothing of the old Dubai address is left');
select fixture.check_ok((select closed_days=array[0]::smallint[] and pickup_hours='10:30–19:30' and cardinality(phones)=2
  and map_url='https://maps.app.goo.gl/vbaY2AGZgQGQ3XNR9' from public.gc_warehouse_addresses where id='dubai'),'Dubai has map, phones and opening hours');
select fixture.check_ok((select count(*)=2 from public.gc_warehouse_addresses where id in ('china-sea','usa') and fields='[]' and supplier_note is null and phones='{}'),
  'places the owner has not confirmed have no lines');
select fixture.check_ok((select address='' and contact is null and map_url is null and pickup_hours is null and closed_days='{}'
  from public.gc_warehouse_addresses where id='china-sea'), 'the sea tile has no street or contact even in a direct customer read');
select fixture.check_ok(not exists(select 1 from public.gc_warehouse_addresses where id='china-sea-unconfirmed'),
  'the old sea details are invisible to the customer');
select fixture.check_ok(fixture.line('china-air','address')->>'value'='广东省佛山市南海区里水镇草场海南州工业区32号 B区 212号-2459 ({code})'
  and fixture.line('china-air','receiver')->>'value'='{code}' and fixture.line('china-air','phone')->>'value'='18128741185'
  and (select supplier_note like '发货时务必请备注以下信息：%是否带内置电池或者液体或者膏体？%' from public.gc_warehouse_addresses where id='china-air'),
  'China by air has the address, the customer''s code and the request to the seller');
select fixture.check_ok(fixture.line('erbil','address')->'value' ?& array['ckb','ar','en']
  and (select pickup_hours='09:00–17:00' and closed_days='{5}' and cardinality(phones)=3 from public.gc_warehouse_addresses where id='erbil'),
  'Erbil has its address in three languages, three phones and the hours of the front page');

-- Who may change them ---------------------------------------------------------------------------------------------
select fixture.check_ok(fixture.move('dubai')=0,'a customer changes no address');
select fixture.denied($q$insert into public.gc_warehouse_addresses(id,country,city,label,address) values('x','x','x','x','x')$q$,'42501','a customer adds no address');
do $$ declare n int; begin
  foreach n in array array[3,5,7,8] loop
    perform fixture.login(n);
    perform fixture.check_ok(fixture.move('dubai')=0,'staff member '||n||' without the administrator role changes no address');
    perform fixture.denied($q$insert into public.gc_warehouse_addresses(id,country,city,label,address) values('x','x','x','x','x')$q$,'42501','staff member '||n||' adds no address');
    delete from public.gc_warehouse_addresses;
    perform fixture.check_ok((select count(*)=7 from public.gc_warehouse_addresses),'staff member '||n||' removes no address and still sees all seven');
  end loop;
  foreach n in array array[1,2] loop
    perform fixture.login(n);
    perform fixture.check_ok(fixture.move('usa')=1,'administrator '||n||' changes an address');
  end loop;
end $$;

-- What a row may hold ---------------------------------------------------------------------------------------------
select fixture.denied($q$update public.gc_warehouse_addresses set is_active=true where id='china-sea-unconfirmed'$q$,'23514','the archived sea address cannot be published');
select fixture.denied($q$update public.gc_warehouse_addresses set contact='old contact' where id='china-sea'$q$,'23514','an incomplete sea listing must stay contact-only');
select fixture.denied($q$update public.gc_warehouse_addresses set fields='{"key":"first"}' where id='usa'$q$,'23514','the lines are a list');
select fixture.denied($q$update public.gc_warehouse_addresses set fields='[{"key":"first","label":"First Name"}]' where id='usa'$q$,'23514','a line without a value is refused');
select fixture.denied($q$update public.gc_warehouse_addresses set fields='["Dubai"]' where id='usa'$q$,'23514','a line is more than a text');
select fixture.denied($q$update public.gc_warehouse_addresses set map_url='http://maps.example.com/x' where id='usa'$q$,'23514','a map link is https');
select fixture.denied($q$update public.gc_warehouse_addresses set map_url='javascript:alert(1)' where id='usa'$q$,'23514','a map link is a link');
select fixture.denied($q$update public.gc_warehouse_addresses set closed_days=array[7]::smallint[] where id='usa'$q$,'23514','a week has the days 0 to 6');
select fixture.denied($q$update public.gc_warehouse_addresses set closed_days=null where id='usa'$q$,'23502','closed days are never unknown');

reset role;
select fixture.check_ok((select array_agg(b.id)='{dubai}' from fixture.before_map b where not exists
    (select 1 from fixture.after_map a where a.id=b.id and to_jsonb(a)-'updated_at'=to_jsonb(b)-'updated_at'))
  and (select to_jsonb(a)-'map_url'-'updated_at'=to_jsonb(b)-'map_url'-'updated_at' from fixture.after_map a join fixture.before_map b using(id) where id='dubai'),
  'the new map link changed nothing but the map of Dubai');
select fixture.check_ok((select address_line='Al Qusais Industrial Area 1, Street 5th, Al Mulla Warehouses, Dubai' and building_number='Warehouse B-24'
  and postal_code='0000' and contact_phone='+971 507206201' from public.warehouse_locations where code='AE-DXB'),'the staff table has the new Dubai address too');
select fixture.check_ok((select pickup_open='09:00' and pickup_close='17:00' and address_line='120m Road, Hawleri Nwe, next to Gasha Institute, Erbil, Iraq'
  and contact_phone='+964 751 727 1686' from public.warehouse_locations where code='IQ-EBL'),'the staff table has the Erbil address and keeps its hours');
rollback;
