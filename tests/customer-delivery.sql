\ir support/erbil-fixture.sql
create function fixture.prefs(v jsonb default null,usr int default 771,cust int default 71)
  returns jsonb language sql as $$ select public.gc_delivery_preferences_v1(fixture.id(usr),fixture.id(cust),v) $$;
create function fixture.notice(usr int default 771,cust int default 71)
  returns jsonb language sql as $$ select public.gc_erbil_notice_v1(fixture.id(usr),fixture.id(cust)) $$;
set local role anon;
select fixture.denied('select fixture.prefs()','42501','no public address lookup');
set local role authenticated;
select fixture.denied('select * from public.gc_delivery_preferences','42501','customer cannot list addresses directly');
select fixture.denied('select fixture.notice()','42501','no direct invitation API');
set local role service_role;
select fixture.denied('select fixture.prefs(null,772)','gc_forbidden','directory and authenticated identity must both match');
select fixture.check_ok(fixture.prefs()='{"version":"new","addresses":{},"enabled":false}'::jsonb
  and (select count(*)=0 from public.gc_delivery_preferences),'defaults are opt-in and read never writes');
select fixture.denied($q$select fixture.prefs('{"op":"notice","version":"new","enabled":"true"}')$q$,'gc_invalid','literal consent only');
select fixture.denied($q$select fixture.prefs('{"op":"save","version":"new","slot":"hall","city":"Erbil","address":"Trial"}')$q$,
  'gc_invalid','known slots only');
select fixture.denied($q$select fixture.prefs('{"op":"save","version":"new","slot":"office","city":"Erbil","address":"Trial","user":"test"}')$q$,
  'gc_invalid','no extra fields or account selectors');
select fixture.denied($q$select fixture.prefs('{"op":"save","version":"new","slot":"home","city":"Erbil","address":"Trial\u202e12"}')$q$,
  'gc_invalid','no direction overrides');
select fixture.denied($q$select fixture.prefs('{"op":"save","version":"new","slot":"shop","city":"Erbil","address":"  x  "}')$q$,
  'gc_invalid','no short address');
do $$ declare v jsonb; resp jsonb; slot text;begin
  foreach slot in array array['home','shop','office'] loop
    v:=jsonb_build_object('op','save','slot',slot,'city','دهۆک','address','  Test street '||slot||'  ','version',fixture.prefs()->>'version');
    resp:=fixture.prefs(v);
    perform fixture.check_ok(resp#>>array['addresses',slot,'address']='Test street '||slot and
      resp#>>array['addresses',slot,'city']='دهۆک' and resp=fixture.prefs(v),slot||' saved, trimmed, safe to retry');
  end loop;
  perform fixture.check_ok(fixture.prefs(null,772,72)->'addresses'='{}'::jsonb,'different account stays empty');
  perform fixture.denied($q$select fixture.prefs('{"op":"remove","version":"new","slot":"shop"}')$q$,
    'gc_conflict','stale device cannot overwrite current book');
  resp:=fixture.prefs(jsonb_build_object('version',resp->>'version','op','remove','slot','shop'));
  perform fixture.check_ok(not (resp->'addresses' ? 'shop') and resp->'addresses' ?& array['home','office']
    and (select count(*)=0 from public.gc_erbil_requests),'removing a slot never modifies other addresses or instructs staff');
  resp:=fixture.prefs(jsonb_build_object('version',resp->>'version','op','save','slot','office','city','بغداد','address','Branch 5'));
  perform fixture.check_ok(resp#>>'{addresses,office,address}'='Branch 5','update a saved address');
end $$;
reset role;
update public.customer_directory set auth_user_id=fixture.id(773) where id=fixture.id(71);
set local role service_role;
select fixture.denied('select fixture.prefs()','gc_forbidden','old identity lost access immediately');
select fixture.check_ok(fixture.prefs(null,773)->'addresses'='{}'::jsonb,'new account never inherits private addresses');
reset role;
update public.customer_directory set auth_user_id=fixture.id(771) where id=fixture.id(71);
insert into public.cargo_loads(id,load_code,origin,status,arrived_at)
  select fixture.id(1000+n),'T-'||n,'dubai','arrived',now() from generate_series(1,2) n;
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,customer_label,item_type,erbil_arrived_at)
  select fixture.id(1100+n),fixture.id(1000+n),2+n,2+n,fixture.id(71),'GC-340','Sample','Pilot',
   case when n=1 then now()-interval '2 days' else now() end from generate_series(1,2) n;
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code,erbil_scanned_at)
  select fixture.id(1300+n),'PILOT-'||n,fixture.id(1000+grp),fixture.id(1100+grp),fixture.id(71),'GC-340',
    case when grp=1 then now()-interval '2 days' else now() end
  from (select n,case when n<=3 then 1 else 2 end as grp from generate_series(1,7) n) p;
set local role service_role;
select fixture.save(1101,1201,fixture.form(1101,'hold'));
reset role;
update public.gc_erbil_requests set created_at=now()-interval '1 day';
set local role service_role;
select fixture.check_ok(fixture.notice() is null,'no invitation without consent');
select fixture.check_ok(fixture.prefs('{"op":"pick","slot":"office"}')='{"place":{"city":"بغداد","address":"Branch 5"}}'::jsonb,
  'shortcut loads only the requested address');
select fixture.denied($q$select fixture.prefs('{"op":"pick","slot":"shop"}')$q$,'gc_conflict','deleted shortcut cannot be applied');
select fixture.check_ok(public.gc_erbil_choice_v2(fixture.id(771),fixture.id(71),null,fixture.id(1102),null,null)
    @> '{"saved_slots":["home","office"]}' and
    public.gc_erbil_choice_v2(fixture.id(771),fixture.id(71),null,fixture.id(1102),null,null)::text not like '%Branch 5%'
    and not(public.gc_erbil_choice_v2(null,null,fixture.id(8),fixture.id(1102),null,null) ? 'saved_slots'),
    'order receives names only, staff receives neither slots nor addresses');
select fixture.prefs(jsonb_build_object('version',fixture.prefs()->>'version','op','notice','enabled',true));
select fixture.check_ok(fixture.notice() @> '{"unit":"parcels","held":3,"new":4,"code":"T-2"}'
  and fixture.notice()->>'item'=fixture.id(1102)::text and fixture.notice()=fixture.notice()
  and (select count(*)=1 from public.gc_erbil_requests),'one current 3+4 invitation, no automatic combination');
select fixture.check_ok(not (fixture.notice() ?| array['address','phone','addresses','recipient','gc','customer_id'])
  and fixture.notice(772) is null and fixture.notice(772,72) is null,'no cross-account notice or contact disclosure');
select fixture.denied($q$select fixture.prefs(jsonb_build_object('op','dismiss','token',repeat('1',64)))$q$,
  'gc_conflict','cannot dismiss the wrong receipt');
do $$ declare v jsonb:=jsonb_build_object('op','dismiss','token',fixture.notice()->>'token');begin
  perform fixture.prefs(v);
  perform fixture.check_ok(fixture.prefs(v)='{"dismissed":true}'::jsonb and fixture.notice() is null,'dismissal persists and can be retried');
end $$;
select fixture.prefs(jsonb_build_object('version',fixture.prefs()->>'version','op','notice','enabled',false));
select fixture.check_ok(fixture.notice() is null,'opt out');
select fixture.prefs(jsonb_build_object('version',fixture.prefs()->>'version','op','notice','enabled',true));
select fixture.check_ok(fixture.notice()->>'held'='3','opt back in');
select fixture.save(1102,1202,fixture.form(1102,'pickup')||'{"combine":true}'::jsonb);
select fixture.check_ok(fixture.notice() is null and (select count(distinct request_id)=1 from public.gc_erbil_current_v1),
 'explicit confirmation clears the invitation and joins both loads');
rollback;
