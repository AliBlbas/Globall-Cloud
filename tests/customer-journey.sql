-- Only a local disposable database as enforced in staff-fixture.sql.
\ir support/journey-fixture.sql
\ir ../supabase/migrations/20261221012818_dispatch_verification.sql
\ir ../supabase/migrations/20261221013356_activate_verified_departures.sql
\ir ../supabase/migrations/20261224193959_departure_with_reason.sql
\ir ../supabase/migrations/20261221012826_customer_parcel_journey.sql
create function fixture.issue(ok boolean default true,person int default 771,account int default 71,line int default 61)
returns jsonb language sql as $$
 select public.gc_receipt_request_v1(fixture.id(person),fixture.id(account),fixture.id(line),ok)
$$;
create function fixture.trip(pin text,n int default 6)
returns jsonb language sql as $$
 select public.gc_receipt_deliver_v1(fixture.id(n),pin,null,null,null,null,fixture.id(810),fixture.id(812),fixture.id(811),1,'{"photo":"example"}')
$$;
create function fixture.dropoff(pin text,worker int default 8,photo jsonb default '[{"path":"test.jpg"}]')
returns jsonb language sql as $$
 select public.gc_receipt_deliver_v1(fixture.id(worker),pin,fixture.id(61),null,'Example',photo,null,null,null,null,null)
$$;
create function fixture.journey(person int default 771,account int default 71,line int default 61,off int default 0)
returns jsonb language sql as $$
 select public.gc_customer_journey_v1(fixture.id(person),fixture.id(account),fixture.id(line),off)
$$;
set local role anon;
select fixture.denied('select * from public.gc_receipt_codes','42501','secret digests inaccessible');
select fixture.denied('select fixture.journey()','42501','no public links');
set local role authenticated;
select fixture.denied('select fixture.issue()','42501','no direct issue from browser');
select fixture.denied('select fixture.dropoff(''12345678'')','42501','no direct verification from browser');
set local role service_role;
select fixture.check_ok(fixture.journey(771,72,65) is null,'forged directory ID rejected');
select fixture.check_ok(fixture.journey(771,71,65) is null,'other customer item rejected');
select fixture.check_ok(fixture.journey(772,71) is null,'forged auth user rejected');
select fixture.check_ok(fixture.issue() is null,'cannot issue before receipt');
select fixture.check_ok(fixture.journey() @> '{"can_issue":false,"protected":false,"estimated":true}'
 and (fixture.journey()->>'eta_day')::date=current_date+2,'ETA shown as estimate');
select fixture.check_ok(jsonb_array_length(fixture.journey()->'rows')=7,'original waybills remain visible');
do $$ declare b public.cargo_packed_cartons; js jsonb;
begin
 perform fixture.pack(61,1,7,301);
 select * into b from public.cargo_packed_cartons where item_id=fixture.id(61);
 perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,b.code,null);
 update public.cargo_loads set status='shipped',updated_by=fixture.id(3) where id=b.load_id;
 js:=fixture.journey();
 perform fixture.check_ok(jsonb_array_length(js->'rows')=7 and js#>>'{rows,0,carton}'=b.code and js#>>'{rows,0,tracking}'='JTE30000000001'
  and js#>>'{rows,0,loaded_at}' is not null and js->>'shipped_at' is not null and js::text not like '%actor%', 'sealed carton, scan, loading and departure without operator data');
 perform public.cargo_erbil_scan_v2(b.code,fixture.id(8),b.load_id,null,null);
 update public.cargo_load_items set erbil_arrived_at=now() where id=b.item_id;
 perform fixture.check_ok(fixture.journey() @> '{"can_issue":true,"eta_day":null}' and fixture.journey()#>>'{rows,0,received_at}' is not null,'whole receipt enables customer verification');
end $$;
select fixture.check_ok(fixture.issue(true,772) is null and fixture.issue(true,772,72) is null,'other accounts cannot protect a line');
do $$ declare pin text; wrong text;
begin
 pin:=fixture.issue()->>'pin';
 perform fixture.check_ok(pin ~ '^[0-9]{8}$' and fixture.journey() @> '{"protected":true}' and not (fixture.journey() ? 'pin'),'one-time display only');
 perform fixture.denied('update public.cargo_load_items set delivered_at=now() where id=fixture.id(61)','gc_receipt_required','legacy delivery cannot skip verification');
 perform fixture.denied('select * from public.cargo_deliver_v1(array[fixture.id(61)],fixture.id(8),null,null,''[]'')','gc_receipt_required','old batch cannot skip');
 perform fixture.check_ok((select bool_and(delivered_at is null) from public.cargo_parcels),'failed delivery leaves parcels alone');
 perform fixture.denied(format('select fixture.dropoff(%L,3)',pin),'gc_forbidden','wrong branch');
 perform fixture.denied(format('select fixture.dropoff(%L,8,''[]'')',pin),'gc_invalid','code cannot replace photo');
 perform fixture.denied(format('select fixture.trip(%L,8)',pin),'gc_forbidden','wrong driver cannot claim stop');
 wrong:=case when pin='00000000' then '11111111' else '00000000' end;
 perform fixture.check_ok((select bool_and(fixture.dropoff(wrong) @> '{"mismatch":true}') from generate_series(1,5)), 'five incorrect attempts fail');
 perform fixture.check_ok(fixture.dropoff(pin) @> '{"mismatch":true}','locked after five wrong attempts');
 perform fixture.check_ok(fixture.issue(false) @> '{"cancelled":true}' and fixture.issue(true,772) is null,'only the customer can opt out');
 perform fixture.check_ok(fixture.journey() @> '{"protected":false}','customer cancellation removes protection');
end $$;
select fixture.issue() is not null;
reset role;
update public.gc_receipt_codes set expires_at=now()-interval '2 minutes' where cancelled_at is null;
set local role service_role;
select fixture.check_ok(fixture.dropoff('12345678') @> '{"mismatch":true}','expired code does not verify');
select fixture.denied('update public.cargo_load_items set delivered_at=now() where id=fixture.id(61)','gc_receipt_required','expiry does not disable opt-in');
savepoint before_trip;
do $$ declare pin text:=fixture.issue()->>'pin';
begin
 perform fixture.check_ok(fixture.trip(pin)->>'saved'=fixture.id(812)::text,'driver stop used existing evidence and consumed code');
 perform fixture.check_ok(fixture.journey()->>'verified_at' is not null and fixture.journey()->>'delivered_at' is not null,'verified trip shown to owner of goods');
end $$;
rollback to before_trip;
savepoint before_limit;
select count(fixture.issue()) from generate_series(1,8);
select fixture.check_ok(fixture.issue() @> '{"limited":true}', 'rapid code rotation limited');
rollback to before_limit;
do $$ declare pin text:=fixture.issue()->>'pin'; final text; result jsonb;
begin
 final:=fixture.issue()->>'pin';
 if final=pin then final:=fixture.issue()->>'pin'; end if;
 perform fixture.check_ok(fixture.dropoff(pin) @> '{"mismatch":true}', 'previous code invalidated');
 result:=fixture.dropoff(final);
 perform fixture.check_ok(result#>>'{items,0,id}'=fixture.id(61)::text and not (result ? 'pin'),'proof and delivery recorded together');
 perform fixture.denied(format('select fixture.dropoff(%L)',final),'gc_conflict','no reusing the code');
 perform fixture.check_ok((select count(*)=7 from public.cargo_parcels where delivered_at is not null),'all seven waybills delivered');
 perform fixture.check_ok((select bool_and(digest is null) from public.gc_receipt_codes),'no usable hash retained after use or cancellation');
 perform fixture.check_ok(fixture.issue() is null,'no code after delivery');
end $$;
reset role;
rollback;
