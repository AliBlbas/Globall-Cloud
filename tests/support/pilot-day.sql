-- Ten linked customers, three loose parcels from China and one carton
-- of seven parcels from Dubai per account. No network or real contact information.
create function fixture.intake(n int, seq int) returns uuid language sql as $$
  select id from public.cargo_receive_reviewed_v1(
    fixture.id(case when seq<=3 then 201 else 202 end),fixture.id(300+n),'GC-'||(9000+n),'Pilot '||n,
    'Pilot goods',1,1,null,null,current_date,'[]'::jsonb,null,fixture.id(case when seq<=3 then 5 else 3 end),
    case when seq<=3 then 'JTE'||(300510000000+n*10+seq)::text else (49000000000000+n*10+seq)::text end,
    case when seq<=3 then 'J&T' else 'iMile' end,'camera',
    jsonb_build_object('reason','match','selected','GC-'||(9000+n)),null,false,
    fixture.id((case when seq<=3 then 500 else 600 end)+n))
$$;
set local role service_role;
do $$ declare n int; k int; begin
  for n in 1..10 loop
    for k in 1..10 loop perform fixture.intake(n,k); end loop;
  end loop;
end $$;
select fixture.denied('select fixture.intake(3,7)','cargo_parcel_duplicate','duplicate origin scan or lost response does not count twice');
select fixture.check_ok((select count(*)=100 and count(distinct tracking_number)=100
  and count(distinct directory_customer_id)=10 and count(distinct receive_session)=20
  from public.cargo_parcels where load_id in (fixture.id(201),fixture.id(202))) and
  (select count(*)=20 and sum(boxes)=100 and sum(pieces)=100 from public.cargo_load_items where load_id in (fixture.id(201),fixture.id(202))),
  '100 unique origin parcels, 10 linked customers, 20 sessions and no duplicate quantity');
do $$ declare i record; res jsonb; replay jsonb;
begin
  for i in select p.load_id,p.item_id,p.directory_customer_id,p.gc_code,
      array_agg(p.tracking_number order by p.tracking_number) as codes
      from public.cargo_parcels p where p.load_id=fixture.id(202) group by 1,2,3,4 order by 3 loop
    res:=public.cargo_seal_carton_v1(i.load_id,i.item_id,i.directory_customer_id,i.gc_code,i.codes,i.item_id,fixture.id(3));
    replay:=public.cargo_seal_carton_v1(i.load_id,i.item_id,i.directory_customer_id,i.gc_code,i.codes,i.item_id,fixture.id(3));
    if (res#>>'{carton,code}') is distinct from (replay#>>'{carton,code}') then raise exception 'packing replay changed label'; end if;
  end loop;
end $$;
select fixture.check_ok((select count(*)=10 and sum(cardinality(tracking_numbers))=70 and count(distinct code)=10
  from public.cargo_packed_cartons where load_id=fixture.id(202)), '10 separate cartons of 7, one seal per session even after replay');
select fixture.denied($q$update public.cargo_loads set status='shipped',updated_by=fixture.id(3)
  where id=fixture.id(202)$q$,'gc_loading_incomplete','early departure rejected');
reset role;
create function fixture.move_load(l int, worker int, quantity int) returns void language plpgsql as $$
declare tag text; n int:=0; tags text[]; res jsonb;
begin
  if l=201 then select array_agg(tracking_number order by tracking_number) into tags from public.cargo_parcels where load_id=fixture.id(l);
  else select array_agg(code order by code) into tags from public.cargo_packed_cartons where load_id=fixture.id(l); end if;
  foreach tag in array tags loop
    n:=n+1;
    res:=public.gc_check_loading_v1(fixture.id(l),fixture.id(worker),1,tag,null);
    if res->>'result' is distinct from 'loaded' or (res->>'checked')::int<>n then raise exception 'loading totals %',res;end if;
    if n=1 and (public.gc_check_loading_v1(fixture.id(l),fixture.id(worker),1,tag,null)->>'result') is distinct from 'duplicate'
      then raise exception 'loading retry was not safe';end if;
  end loop;
  perform fixture.check_ok(n=quantity and public.gc_loading_balance_v1(fixture.id(l)) @> '{"ready":true}',
    'load '||l||' checked '||quantity||' physical units including retry protection');
  update public.cargo_loads set status='shipped',shipped_at=now(),updated_by=fixture.id(worker) where id=fixture.id(l);
  n:=0;
  foreach tag in array tags loop
    res:=public.cargo_erbil_scan_v2(tag,fixture.id(8),fixture.id(l),null,null);
    n:=n+1;
    if not (res @> '{"first_scan":true}') or (res#>>'{load_cartons,in_erbil}')::int<>n then raise exception 'Erbil count drift';end if;
    if n=1 and not (public.cargo_erbil_scan_v2(tag,fixture.id(8),fixture.id(l),null,null) @> '{"first_scan":false}')
      then raise exception 'repeated arrival changed count';end if;
  end loop;
  perform fixture.check_ok((select cartons_expected=quantity and cartons_in_erbil=quantity from public.gc_erbil_load_totals
    where load_id=fixture.id(l)), 'Erbil matched '||quantity||' units on load '||l);
  update public.cargo_load_items set erbil_arrived_at=now(),weight_kg=2.4,updated_by=fixture.id(8) where load_id=fixture.id(l);
end $$;
set local role service_role;
select fixture.move_load(201,5,30);
reset role;
create function fixture.order_for(n int, l int, ticket int, method text) returns uuid[] language plpgsql as $$
declare cust uuid:=fixture.id(300+n); usr uuid:=fixture.id(400+n); row_id uuid; detail jsonb; val jsonb; ack jsonb;
begin
  select id into strict row_id from public.cargo_load_items where load_id=fixture.id(l) and directory_customer_id=cust;
  detail:=public.gc_erbil_choice_v1(usr,cust,null,row_id,null,null);
  val:=jsonb_build_object('mode',method,'version',detail->>'version','confirmed',true,
    'combine',l=202,'customer_pays',method='forward');
  if method='forward' then
    val:=val||jsonb_build_object('city',case when n<6 then 'Duhok' else 'Sulaymaniyah' end,
      'recipient','Pilot '||n,'phone','+9647500000000','address','Test only '||n);
  end if;
  ack:=public.gc_erbil_choice_v1(usr,cust,null,row_id,fixture.id(ticket),val);
  if not public.gc_erbil_choice_v1(usr,cust,null,row_id,fixture.id(ticket),val) @> '{"replayed":true}'
    then raise exception 'lost order acknowledgment risk';end if;
  return array(select x::uuid from jsonb_array_elements_text(ack->'items') x order by 1);
end $$;
set local role service_role;
do $$ declare n int; begin
 for n in 1..10 loop perform fixture.order_for(n,201,700+n,'hold');end loop;
end $$;
select fixture.check_ok(fixture.queue('hold')->>'total'='10','all 10 first loads held by customer request');
select fixture.denied($q$update public.cargo_load_items set delivered_at=now() where load_id=fixture.id(201)$q$,
 'gc_on_hold','held customer parcels cannot be handed out');
reset role;
-- Within a single transaction now() is constant. Advance the second receipt relative to the first hold.
update public.gc_erbil_requests set created_at=now()-interval '1 day';
set local role service_role;
select public.gc_delivery_preferences_v1(fixture.id(401),fixture.id(301),'{"op":"notice","version":"new","enabled":true}');
select fixture.move_load(202,3,10);
select fixture.check_ok(public.gc_erbil_notice_v1(fixture.id(401),fixture.id(301)) @> '{"unit":"parcels","held":3,"new":7}'
  and public.gc_erbil_notice_v1(fixture.id(402),fixture.id(302)) is null,
  'optional notice counts the 7 carriers in a single carton once, the other accounts remain quiet');
select fixture.check_ok(fixture.queue('next')->>'total'='10' and fixture.queue('waiting')->>'total'='10',
  'all ten customers have a new load while their previous one remains on hold');
select fixture.denied($q$select public.gc_erbil_choice_v1(fixture.id(401),fixture.id(301),null,
  (select id from public.cargo_load_items where directory_customer_id=fixture.id(302) limit 1),null,null)$q$,
  'gc_forbidden','another customer cannot read either consignment');
do $$ declare n int; ids uuid[]; ref jsonb; courier text; delivered jsonb; code text;
begin
 for n in 1..10 loop
   ids:=fixture.order_for(n,202,800+n,case when n%2=0 then 'pickup' else 'forward' end);
   if cardinality(ids)<>2 or (select count(*) from public.cargo_parcels
       where item_id=any(ids) and directory_customer_id=fixture.id(300+n) and erbil_scanned_at is not null)<>10
      then raise exception 'account or line count drift for %',n;end if;
   courier:=case when n%2=1 then 'Test courier' end;
   select jsonb_object_agg(k::text,fixture.id(800+n)) into ref from unnest(ids) k;
   if n%2=0 then
     delivered:=public.gc_erbil_handover_v1(ids,fixture.id(8),null,'Pilot '||n,'[{"path":"pilot.jpg"}]',null,ref);
   else
     perform fixture.ship_photo(900+n,800+n);
     perform fixture.ship_event(900+n,800+n,null,'send');
     if exists(select 1 from public.cargo_parcels where item_id=any(ids) and delivered_at is not null)
       then raise exception 'carrier handoff is not delivery';end if;
     if n=1 then
       code:=public.gc_receipt_request_v1(fixture.id(401),fixture.id(301),ids[1],true)->>'pin';
       perform fixture.ship_photo(1101,801);
       perform fixture.check_ok(fixture.ship_event(1101,801,901,'delivered',null,8,true,code,ids[1]) @> '{"remaining":1}',
         'protected line confirmed once while second load remains with the carrier');
     end if;
     perform fixture.ship_photo(1000+n,800+n);
     delivered:=fixture.ship_event(1000+n,800+n,900+n,'delivered');
     if (delivered->>'remaining')::int is distinct from 0 then raise exception 'undelivered group member'; end if;
   end if;
   if (select count(*) from public.cargo_parcels where item_id=any(ids) and delivered_at is not null)<>10
      then raise exception 'not all parcels delivered'; end if;
   if n=1 then
     perform fixture.denied(format('select public.gc_erbil_handover_v1(%L::uuid[],fixture.id(8),%L,%L,%L,null,%L)',
       ids,courier,'Pilot 1','[{"path":"pilot.jpg"}]',ref),'gc_choice_changed','repeated handover cannot redeliver');
   end if;
 end loop;
end $$;
select fixture.check_ok((select count(*)=100 and count(distinct tracking_number)=100 and count(delivered_at)=100
    from public.cargo_parcels where load_id in (fixture.id(201),fixture.id(202))) and
  (select count(*)=10 from (select directory_customer_id from public.cargo_parcels
    where load_id in (fixture.id(201),fixture.id(202)) group by 1 having count(*)=10 and count(distinct load_id)=2) a)
  and (select count(*)=5 from public.gc_iraq_shipments)
  and (select count(*)=10 and count(result_id)=10 from public.gc_iraq_members)
  and (select count(*)=20 and count(*) filter(where mode='pickup')=5 and count(*) filter(where mode='forward')=5
    from public.gc_erbil_requests) and fixture.queue()->>'total'='0',
  '10 handovers across two origins, 5 pickup and 5 delivery, 100 of 100 unique parcels accounted for');
