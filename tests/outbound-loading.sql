-- Synthetic transactions in a private, disposable, local database.
\ir support/packing-fixture.sql
\ir ../supabase/migrations/20261221012818_dispatch_verification.sql
\ir ../supabase/migrations/20261221013356_activate_verified_departures.sql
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
rollback;
