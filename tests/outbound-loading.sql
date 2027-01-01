-- Synthetic transactions in a private, disposable, local database.
\ir support/packing-fixture.sql
\ir ../supabase/migrations/20261221012818_dispatch_verification.sql
\ir ../supabase/migrations/20261221013356_activate_verified_departures.sql
\ir ../supabase/migrations/20261224193959_departure_with_reason.sql
\ir ../supabase/migrations/20261221020944_erbil_receipt_manifest.sql
\ir ../supabase/migrations/20270101215437_pieces_have_their_own_codes.sql
create function fixture.scan(n integer,x integer,w integer default 3,v integer default 1)
returns jsonb language sql as $$
 select public.gc_check_loading_v1(fixture.id(n),fixture.id(w),v,'JTE3000000'||lpad(x::text,4,'0'),null)
$$;
create function fixture.ship(n int,w int default 3) returns void language sql as $$
 update public.cargo_loads set status='shipped',updated_by=fixture.id(w) where id=fixture.id(n)
$$;
set local role anon;
select fixture.denied('select * from public.gc_loading_units','42501','no anonymous loading list');
select fixture.denied('select * from public.gc_loading_checks','42501','no access to staff activity');
set local role authenticated;
select fixture.denied('select fixture.scan(51,1)','42501','scan via backend only');
select fixture.denied('select public.gc_loading_board_v1(null,null,null,0)','42501','no direct history');
set local role service_role;
select fixture.denied('select fixture.scan(51,1,5)','gc_forbidden','other origin cannot load cartons');
select fixture.denied('select fixture.scan(51,1,6)','gc_forbidden','driver cannot impersonate warehouse');
select fixture.denied('select fixture.scan(54,23)','gc_loading_changed','cannot change a dispatched load');
select fixture.denied('select fixture.ship(51)','gc_loading_incomplete','legacy write must not skip loading');
select fixture.check_ok(fixture.scan(51,8) @> '{"result":"other"}','wrong load and no owner disclosure');
select fixture.check_ok(fixture.scan(51,200) @> '{"result":"unknown"}','unknown tracking');
select fixture.check_ok(fixture.scan(51,1) @> '{"result":"loaded","checked":1}','first physical scan');
select fixture.check_ok(fixture.scan(51,1) @> '{"result":"duplicate","checked":1}','duplicate does not change count');
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(51),fixture.id(3),'checked',0)#>>'{rows,0,operator}'='Fixture 3','operator and timestamp kept');
do $$
declare r jsonb; box public.cargo_packed_cartons; undo uuid;
begin
 r:=fixture.pack(61,1,7,480);
 select * into box from public.cargo_packed_cartons where id=(r#>>'{carton,id}')::uuid;
 perform fixture.check_ok(public.gc_loading_balance_v1(fixture.id(51)) @> '{"ready":false,"checked":0,"expected":1}','packing invalidates old loose scan');
 perform fixture.check_ok(fixture.scan(51,1)->>'outer'=box.code,'inner waybill tells staff to use outer barcode');
 r:=public.gc_check_loading_v1(fixture.id(51),fixture.id(3),1,box.code,null);
 perform fixture.check_ok(r @> '{"result":"loaded","checked":1,"members":7}','one outer scan for seven');
 undo:=(r->>'mark')::uuid;
 r:=public.gc_check_loading_v1(fixture.id(51),fixture.id(3),1,box.code,undo);
 perform fixture.check_ok(r @> '{"result":"unloaded","checked":0}','undo has audit trail');
 r:=public.gc_check_loading_v1(fixture.id(51),fixture.id(3),1,box.code,null);
 perform fixture.denied(format('select public.gc_check_loading_v1(fixture.id(51),fixture.id(3),1,%L,%L)',box.code,undo),
   'gc_loading_changed','stale undo cannot clear a newer scan');
 perform public.cargo_reopen_carton_v1(fixture.id(51),box.id,box.code,fixture.id(3));
 perform fixture.check_ok(public.gc_loading_balance_v1(fixture.id(51)) @> '{"ready":false,"checked":0,"expected":7}','reopen invalidates seal');
 perform fixture.check_ok(public.gc_check_loading_v1(fixture.id(51),fixture.id(3),1,box.code,null)->>'result'='unknown','retired label refused');
end $$;
select fixture.check_ok(fixture.scan(51,n)->>'result'='loaded','loose unit '||n) from generate_series(1,7)n;
select fixture.check_ok(public.gc_loading_balance_v1(fixture.id(51)) @> '{"ready":true,"checked":7,"expected":7}', 'all scanned');
select fixture.denied('select fixture.ship(51,5)','gc_forbidden','another branch cannot dispatch');
select fixture.ship(51);
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(51),fixture.id(3),'checked',0) @>
 '{"checked":7,"expected":7,"held":0,"problems":0,"dispatcher":"Fixture 3","ready":false}', 'history keeps the dispatch count and dispatcher');
update public.cargo_load_items set boxes=boxes,gc_code=gc_code,item_type=item_type where id=fixture.id(61);
update public.cargo_parcels set tracking_number=tracking_number where load_id=fixture.id(51);
select fixture.check_ok((select count(*)=7 from public.gc_loading_checks where load_id=fixture.id(51) and voided_at is null),'unchanged counts and labels preserve checks');
select fixture.denied('update public.cargo_load_items set load_id=fixture.id(51) where id=fixture.id(62)','gc_loading_changed','cannot silently move items into a checked load');
select fixture.denied('update public.cargo_load_items set boxes=5 where id=fixture.id(61)','gc_loading_changed','cannot alter loaded quantity after dispatch');
update public.cargo_loads set status='receiving',updated_by=fixture.id(3) where id=fixture.id(51);
select fixture.denied('select fixture.scan(51,1)','gc_loading_changed','stale camera after reopening');
select fixture.check_ok(fixture.scan(51,1,3,2) @> '{"result":"loaded","checked":1}', 'reopened load must be rechecked');
select fixture.denied('select fixture.ship(51)','gc_loading_incomplete','previous checks no longer count');
select fixture.check_ok(fixture.scan(52,n,5)->>'result'='loaded','China unit '||n) from generate_series(8,14)n;
update public.cargo_load_items set boxes=8 where id=fixture.id(62);
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(52),fixture.id(5),'issues',0) @> '{"problems":1,"ready":false,"unlabelled":1}','unlabelled quantity blocks');
select fixture.denied('select fixture.ship(52,5)','gc_loading_incomplete','one missing label');
update public.cargo_load_items set boxes=6 where id=fixture.id(62);
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(52),fixture.id(5),'issues',0)#>>'{rows,0,issue}'='extra','more labels than declared');
update public.cargo_load_items set boxes=7 where id=fixture.id(62);
reset role;
insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
 values(fixture.id(501),fixture.id(110),'JTE30000000010','china','hold','test',fixture.id(5));
set local role service_role;
select fixture.check_ok(fixture.scan(52,10,5)->>'result'='held','held unit invalidates previous check');
select fixture.denied('select fixture.ship(52,5)','gc_loading_incomplete','held cannot ship');
reset role;
insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
 values(fixture.id(502),fixture.id(110),'JTE30000000010','china','resolved','fixed',fixture.id(5));
set local role service_role;
select fixture.check_ok(fixture.scan(52,10,5)->>'result'='loaded','resolved unit rescanned');
select fixture.ship(52,5);
select fixture.check_ok((select count(*)=7 from public.gc_loading_checks where load_id=fixture.id(52) and voided_at is null),'exact count after resolution');
select fixture.check_ok((select count(*)=0 from public.cargo_parcels where erbil_scanned_at is not null),'dispatch never pretends to receive');
reset role;
insert into public.cargo_loads(id,load_code,origin,status) values(fixture.id(77),'100','dubai','receiving');
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,item_type)
 values(fixture.id(78),fixture.id(77),100,0,fixture.id(71),'GC-340','stock');
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code)
 select fixture.id(500+n),'JTE3000000'||lpad((n+500)::text,4,'0'),fixture.id(77),fixture.id(78),fixture.id(71),'GC-340'
 from generate_series(1,100)n;
set local role service_role;
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(77),fixture.id(3),'missing',0)->>'more'='true','page of 50 outstanding units');
select fixture.denied($x$select public.gc_check_loading_batch_v1(fixture.id(77),fixture.id(3),1,array['JTE30000000501','JTE30000000501'])$x$,'gc_loading_invalid','batch cannot repeat the same label');
select fixture.denied($x$select public.gc_check_loading_batch_v1(fixture.id(77),fixture.id(5),1,array['JTE30000000501','JTE30000000502'])$x$,'gc_forbidden','wrong depot cannot batch');
do $$ declare results jsonb;
begin
 results:=public.gc_check_loading_batch_v1(fixture.id(77),fixture.id(3),1,array['JTE30000000501','JTE30000000002','JTE30000000502']);
 perform fixture.check_ok(results#>>'{0,scan,result}'='loaded' and results#>>'{1,scan,result}'='other' and
   results#>>'{2,scan,checked}'='2' and not ((results#>'{1,scan}') ? 'gc'),'one verdict per ordered scan with no foreign customer data');
end $$;
select fixture.check_ok(bool_and(fixture.scan(77,n)->>'result'='loaded'),'99 successful scans') from generate_series(503,599)n;
select fixture.denied('select fixture.ship(77)','gc_loading_incomplete','99 of 100 blocks dispatch');
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(77),fixture.id(3),'missing',0) @>
 '{"checked":99,"expected":100,"rows":[{"tracking":"JTE30000000600"}],"more":false,"ready":false}', '100th barcode named');
select fixture.check_ok(fixture.scan(77,600)->>'result'='loaded','final carton');
select fixture.ship(77);
select fixture.check_ok((select actor=fixture.id(3) and units=100 and dispatched_at is not null from public.gc_loading_departures where load_id=fixture.id(77)), 'dispatch operator, time and exact count saved');
select fixture.check_ok((select status='shipped' and shipped_at is not null from public.cargo_loads where id=fixture.id(77)), '100/100 shipped');
update public.cargo_parcels set erbil_scanned_at=now() where load_id=fixture.id(77);
update public.cargo_load_items set erbil_arrived_at=now() where load_id=fixture.id(77);
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(77),fixture.id(3),'checked',0) @>
 '{"checked":100,"expected":100,"held":0,"problems":0,"ready":false,"rows":[{"blocked":false}]}','Erbil receipt never appears as a hold in departure history');
reset role;
insert into public.cargo_loads(id,load_code,origin,status) values(fixture.id(76),'098','dubai','arrived');
set local role service_role;
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(76),fixture.id(3),'checked',0) @>
 '{"checked":0,"expected":0,"held":0,"problems":0,"rows":[]}', 'legacy arrival has no departure scan to report');
reset role;

-- Every parcel is counted once, as a box or as a piece. One line may hold both.
insert into auth.users(id) values(fixture.id(30)),(fixture.id(31)),(fixture.id(32)) on conflict do nothing;
insert into public.staff(id,full_name,role,branch,is_active) values(fixture.id(30),'Manager 30','admin','all',true),
 (fixture.id(31),'Manager 31','super_admin',null,true),(fixture.id(32),'Accountant 32','accountant','all',true);
insert into public.cargo_loads(id,load_code,origin,status) values(fixture.id(90),'2027','dubai','receiving'),
 (fixture.id(91),'empty','dubai','receiving'),(fixture.id(92),'paper','china','receiving'),(fixture.id(93),'usa','usa','receiving');
insert into public.cargo_load_items(id,load_id,boxes,pieces,directory_customer_id,gc_code,item_type) values
 (fixture.id(94),fixture.id(90),1,4,fixture.id(71),'GC-340','mixed'),
 (fixture.id(95),fixture.id(92),0,6,fixture.id(72),'GC-370','no labels'),
 (fixture.id(96),fixture.id(93),1,0,fixture.id(72),'GC-370','other route');
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code)
 select fixture.id(700+n),'JTE3000000'||lpad((n+700)::text,4,'0'),fixture.id(90),fixture.id(94),fixture.id(71),'GC-340' from generate_series(1,5)n;
create function fixture.send(n int,w int,why text,v int default 1) returns public.cargo_loads language sql as $$
 select public.gc_dispatch_with_reason_v1(fixture.id(n),fixture.id(w),v,why)
$$;
set local role anon;
select fixture.denied($x$select fixture.send(90,30,'the truck already left')$x$,'42501','a reason goes through the server only');
set local role authenticated;
select fixture.denied($x$select fixture.send(90,30,'the truck already left')$x$,'42501','no direct departure for a signed-in account');
set local role service_role;
select fixture.check_ok(public.gc_loading_balance_v1(fixture.id(90)) @> '{"problems":0,"expected":5}','1 box and 4 pieces are exactly 5 labels, not extra ones');
-- The pieces of one step can share a code, so there are often fewer codes than boxes and pieces.
update public.cargo_load_items set pieces=40 where id=fixture.id(94);
select fixture.check_ok(public.gc_loading_balance_v1(fixture.id(90)) @> '{"problems":0,"expected":5}','5 codes for 1 box and 40 pieces are no problem');
update public.cargo_load_items set pieces=3 where id=fixture.id(94);
select fixture.check_ok(public.gc_loading_balance_v1(fixture.id(90)) @> '{"problems":1,"ready":false}','5 codes for 1 box and 3 pieces are one too many');
update public.cargo_load_items set pieces=4 where id=fixture.id(94);
select fixture.check_ok(fixture.scan(90,701)->>'result'='loaded' and fixture.scan(90,702)->>'result'='loaded','two units scanned');
select fixture.denied('select fixture.ship(90,30)','gc_loading_incomplete','a manager without a reason still needs every scan');
select fixture.denied($x$select fixture.send(90,3,'the truck already left')$x$,'gc_forbidden','a warehouse account cannot send with a reason');
select fixture.denied($x$select fixture.send(90,32,'the truck already left')$x$,'gc_forbidden','an accountant cannot send with a reason');
select fixture.denied($x$select fixture.send(90,30,'   no   ')$x$,'gc_loading_reason','a reason needs real words');
select fixture.denied($x$select fixture.send(90,30,null)$x$,'gc_loading_reason','a reason is required');
select fixture.denied(format('select fixture.send(90,30,%L)',repeat('a',501)),'gc_loading_reason','a reason has a limit');
select fixture.denied($x$select fixture.send(90,30,'the truck already left',2)$x$,'gc_loading_changed','a stale page cannot send');
select fixture.denied($x$select fixture.send(91,30,'the truck already left')$x$,'gc_loading_incomplete','an empty load cannot leave');
select fixture.denied($x$select fixture.send(93,30,'the truck already left')$x$,'gc_loading_invalid','a route without the scan rule has no exception');
select fixture.denied($x$insert into public.gc_loading_departures(load_id,pass,actor,dispatched_at,units) values(fixture.id(90),1,fixture.id(30),now(),0)$x$,'23514','a full departure still needs units');
select fixture.check_ok((select status='receiving' from public.cargo_loads where id=fixture.id(90)) and
 not exists(select 1 from public.gc_loading_departures where load_id=fixture.id(90)),'a refused request leaves no trace');
reset role;
insert into public.gc_stock_events(id,parcel_id,tracking,depot,kind,reason,actor)
 values(fixture.id(503),fixture.id(705),'JTE30000000705','dubai','hold','test',fixture.id(3));
set local role service_role;
select fixture.check_ok((select r.status='shipped' and r.shipped_at is not null and r.updated_by=fixture.id(30) from fixture.send(90,30,E'  The truck\n already   left ') r),'a manager sends with a reason');
select fixture.check_ok((select d.actor=fixture.id(30) and d.units=2 and d.expected=5 and d.held=1 and d.problems=0 and d.reason='The truck already left'
  and d.dispatched_at=l.shipped_at from public.gc_loading_departures d join public.cargo_loads l on l.id=d.load_id where d.load_id=fixture.id(90)),'who, when, why and the real counts are kept');
select fixture.check_ok(public.gc_loading_board_v1(fixture.id(90),fixture.id(3),'checked',0) @>
 '{"checked":2,"expected":5,"held":1,"problems":0,"ready":false,"dispatcher":"Manager 30","reason":"The truck already left"}','the record shows what was not scanned');
select fixture.check_ok(jsonb_array_length(public.gc_loading_board_v1(fixture.id(90),fixture.id(3),'checked',0)->'rows')=2,'the scanned units stay listed');
select fixture.denied($x$select fixture.send(90,31,'second click')$x$,'gc_loading_changed','a second manager cannot send it again');
select fixture.denied($x$update public.gc_loading_departures set reason='changed later' where load_id=fixture.id(90)$x$,'42501','the reason cannot be edited');
select fixture.denied($x$delete from public.gc_loading_departures where load_id=fixture.id(90)$x$,'42501','the reason cannot be removed');
update public.cargo_load_items set pieces=5 where id=fixture.id(94);
select fixture.check_ok((select pieces=5 from public.cargo_load_items where id=fixture.id(94)),'counts that were never verified can still be corrected');
update public.cargo_loads set status='receiving',updated_by=fixture.id(30) where id=fixture.id(90);
select fixture.denied('select fixture.ship(90,30)','gc_loading_incomplete','an old reason does not cover a reopened load');
select fixture.check_ok((select shipped_at is null and loading_pass=2 from public.cargo_loads where id=fixture.id(90)),'a reopened load starts again');
select fixture.send(90,31,'sent again by hand count',2);
select fixture.check_ok((select count(*)=2 from public.gc_loading_departures where load_id=fixture.id(90)),'both departures stay in the record');
select fixture.send(92,30,'papers only, no labels');
select fixture.check_ok((select units=0 and expected=0 and problems=1 from public.gc_loading_departures where load_id=fixture.id(92)),'goods without labels can leave with a reason');
-- A complete load is an ordinary departure, even when the page sent a reason.
select fixture.check_ok(fixture.scan(53,n)->>'result'='loaded','last load unit '||n) from generate_series(15,22)n;
select fixture.check_ok((public.gc_loading_balance_v1(fixture.id(53))->>'ready')::boolean,'nothing left to scan');
select fixture.send(53,30,'not needed any more');
select fixture.check_ok((select units=8 and reason is null and expected is null from public.gc_loading_departures where load_id=fixture.id(53)),'a complete load keeps no reason');
select fixture.denied('update public.cargo_load_items set boxes=9 where id=fixture.id(65)','gc_loading_changed','a verified departure stays locked');
reset role;
rollback;
