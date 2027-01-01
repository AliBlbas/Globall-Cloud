-- This only runs in a local, disposable, socket-only database. All rows roll back.
\ir support/packing-fixture.sql
\ir ../supabase/migrations/20261221012818_dispatch_verification.sql
-- The examples with inconsistent declarations represent imports predating
-- compulsory origin verification. No dispatch safeguard is disabled.
update public.cargo_loads set status='arrived' where id=fixture.id(54);
insert into public.cargo_load_items(id,load_id,boxes,pieces,gc_code,directory_customer_id,item_type,customer_label)
 values(fixture.id(67),fixture.id(54),1,23,'GC-340',fixture.id(71),'Shoes','Member A'),
 (fixture.id(68),fixture.id(54),0,0,null,null,'Unknown','Named only'),
 (fixture.id(69),fixture.id(54),0,1,'GC-340',fixture.id(71),'Clothes','Member A');
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code)
 select fixture.id(n+200),'JTE300054'||lpad(n::text,5,'0'),i.load_id,i.id,i.directory_customer_id,i.gc_code
 from generate_series(1,25) n join public.cargo_load_items i on i.id=fixture.id(67);
insert into public.cargo_parcels(id,tracking_number,load_id,item_id,directory_customer_id,gc_code,kind)
 values(fixture.id(231),'GC-340-000000000111-C001',fixture.id(54),fixture.id(69),fixture.id(71),'GC-340','sticker');
\ir ../supabase/migrations/20261221013356_activate_verified_departures.sql
\ir ../supabase/migrations/20261224193959_departure_with_reason.sql
\ir ../supabase/migrations/20261221020944_erbil_receipt_manifest.sql
\ir ../supabase/migrations/20270101220001_pieces_have_their_own_codes.sql
create function fixture.board(n int default 54,section text default 'missing',item int default null,
  term text default '',off_n int default 0,staff_no int default 8)
returns jsonb language sql as $$
 select public.gc_receipt_manifest_v1(fixture.id(staff_no),fixture.id(n),fixture.id(item),section,term,off_n)
$$;
create function fixture.target(item int) returns text language sql as $$
 select version from public.gc_receipt_targets_v1 where id=fixture.id(item)
$$;
create function fixture.receive(item int,code text,stamp text default null,n int default 54,staff_no int default 8)
returns jsonb language sql as $$
 select public.gc_scan_receipt_line_v1(fixture.id(staff_no),fixture.id(n),fixture.id(item),coalesce(stamp,fixture.target(item)),code)
$$;
set local role anon;
select fixture.denied('select fixture.board()','42501','no anonymous manifest');
select fixture.denied('select * from public.gc_receipt_targets_v1','42501','no anonymous targets');
set local role authenticated;
select fixture.denied('select fixture.board()','42501','normal client cannot choose actor');
select fixture.denied('select fixture.receive(67,''JTE30005400001'')','42501','client cannot scan by RPC');
set local role service_role;
select fixture.denied('select fixture.board(staff_no=>3)','gc_forbidden','Dubai cannot read Erbil scans');
select fixture.denied('select fixture.receive(67,''JTE30005400001'',staff_no=>5)','gc_forbidden','China cannot receive in Erbil');
select fixture.denied('select fixture.board(staff_no=>4)','gc_forbidden','accountant cannot see receipt history');
select fixture.denied('select fixture.board(51)','gc_receipt_changed','no list before departure');
select fixture.denied('select fixture.board(54,''missing'',61)','gc_receipt_changed','cannot select foreign row');
select fixture.denied('select fixture.board(off_n=>-1)','gc_manifest_invalid','negative offset');
select fixture.denied('select fixture.board(section=>''find'')','gc_manifest_invalid','empty search');
select fixture.denied('select fixture.board(section=>''bad'')','gc_manifest_invalid','unknown tab');
select fixture.check_ok(fixture.board() @> '{"expected":28,"registered":27,"scanned":0,"total":27,"issues":3,"unlabelled":1,"unknown":1,"units":{"carriers":26,"stickers":1}}','manifest includes unknown, unlabelled and excess');
select fixture.check_ok(jsonb_array_length(fixture.board()->'rows')=25 and jsonb_array_length(fixture.board(off_n=>25)->'rows')=2,'25 plus 2 labels');
select fixture.check_ok(fixture.board(section=>'issues') @> '{"total":3,"rows":[{"issue":"extra","expected":25,"registered":25,"boxes":1},{"issue":"unlabelled","unlabelled":1},{"issue":"unknown"}]}','issue types remain distinct');
select fixture.check_ok(fixture.board(54,'find',null,'gc340') @> '{"total":26}' and fixture.board(54,'find',null,'GC-34') @> '{"total":0}','exact customer search');
select fixture.check_ok(fixture.board(54,'find',null,'00025') @> '{"total":1,"rows":[{"tracking":"JTE30005400025"}]}','search beyond first page');
select fixture.check_ok(fixture.board(54,'find',null,'%') @> '{"total":0}','wildcard is literal');
select fixture.check_ok((select count(*)=2 and max(expected) filter(where kind='missing')=25 and max(expected) filter(where kind='extra')=24
    from public.gc_warehouse_flags where item_id=fixture.id(67)),'origin quantity kept, all labels required');
-- A box and its loose pieces each have their own code. Every total up to both together is right.
reset role;
update public.cargo_load_items set pieces=24 where id=fixture.id(67);
select fixture.check_ok(fixture.board(section=>'issues') @> '{"total":2,"issues":2}'
  and not exists(select from public.gc_warehouse_flags where item_id=fixture.id(67) and kind='extra')
  and (select issue is null from public.gc_loading_lines where item_id=fixture.id(67)),'1 box and 24 pieces are 25 codes');
update public.cargo_load_items set pieces=60 where id=fixture.id(67);
select fixture.check_ok(fixture.board(section=>'issues') @> '{"total":2,"issues":2}'
  and not exists(select from public.gc_warehouse_flags where item_id=fixture.id(67) and kind='extra')
  and (select issue is null from public.gc_loading_lines where item_id=fixture.id(67)),'one code may stand for several pieces');
update public.cargo_load_items set pieces=23 where id=fixture.id(67);
select fixture.check_ok((select issue='extra' from public.gc_loading_lines where item_id=fixture.id(67)),'one code above both together is extra everywhere');
set local role service_role;
select fixture.denied('select fixture.receive(67,''JTE30000000023'')','gc_wrong_receipt_line','different customer same load');
select fixture.denied('select fixture.receive(67,''GC-340-000000000111-C001'')','gc_wrong_receipt_line','different goods of same customer');
select fixture.denied('select fixture.receive(67,''JTE30000000001'')','gc_wrong_receipt_line','other load cannot be confirmed');
select fixture.denied('select fixture.receive(67,''JTE30005400001'',repeat(''a'',64))','gc_receipt_changed','stale identity');
select fixture.check_ok((select count(*)=0 from public.cargo_parcels where erbil_scanned_at is not null),'list and rejects change nothing');
select fixture.check_ok(fixture.receive(67,'JTE30005400001') @> '{"first_scan":true,"cartons":{"expected":25,"missing":24}}','focused receipt');
select fixture.check_ok(fixture.receive(67,'JTE30005400001') @> '{"first_scan":false,"cartons":{"missing":24}}','retry does not increment');
select fixture.check_ok((select count(*)=1 from public.gc_warehouse_flags where item_id=fixture.id(67) and kind='missing' and actual=1 and expected=25),
 'one scan cannot clear the 24 outstanding labels');
select fixture.check_ok(fixture.board(54,'received',67) @> '{"total":1,"scanned":1,"rows":[{"operator":"Fixture 8","tracking":"JTE30005400001"}]}','when and who received it');
select fixture.check_ok(fixture.board(54,'missing',67) @> '{"total":24,"scanned":1,"expected":25,"focus":{"gc_code":"GC-340"}}','separate selected line tally');
reset role;
do $$
declare saved text:=fixture.target(67);
begin
  update public.cargo_load_items set customer_label='Updated' where id=fixture.id(67);
  perform fixture.denied(format('select fixture.receive(67,''JTE30005400002'',%L)',saved),'gc_receipt_changed','offline replay cannot switch identities');
  update public.staff set active=false where id=fixture.id(8);
  perform fixture.denied('select fixture.board()','gc_forbidden','inactive account');
  update public.staff set active=true,branch='dubai' where id=fixture.id(8);
  perform fixture.denied('select fixture.board()','gc_forbidden','inconsistent assignment fails closed');
  update public.staff set branch='hawler' where id=fixture.id(8);
end $$;
set local role service_role;
do $$
declare saved text:=fixture.target(67);
begin
  for n in 2..25 loop
    perform fixture.receive(67,'JTE300054'||lpad(n::text,5,'0'),saved);
  end loop;
  perform fixture.check_ok(fixture.board(54,'missing',67) @> '{"total":0,"scanned":25,"registered":25,"issues":1}'
    and not exists(select from public.gc_warehouse_flags where item_id=fixture.id(67) and kind='missing')
    and exists(select from public.gc_warehouse_flags where item_id=fixture.id(67) and kind='extra'),
    'all scans retire shortage without hiding the original box discrepancy');
end $$;
do $$
declare b public.cargo_packed_cartons; r jsonb;
begin
  perform fixture.pack(63,15,21,305);
  select * into b from public.cargo_packed_cartons where request_id=fixture.id(305);
  perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,b.code,null);
  perform public.gc_check_loading_v1(b.load_id,fixture.id(3),1,'JTE30000000022',null);
  update public.cargo_loads set status='shipped',shipped_at=now(),updated_by=fixture.id(3) where id=b.load_id;
  perform fixture.check_ok(fixture.board(53) @> '{"total":2,"expected":2,"issues":0,"units":{"cartons":1,"inside":7,"carriers":1}}','seven inside one plus one separate waybill');
  r:=fixture.board(53,'find',null,'jte30000000021');
  perform fixture.check_ok(r @> '{"total":1,"rows":[{"kind":"packed","members":7}]}' and r#>>'{rows,0,tracking}'=b.code
    and r#>>'{rows,0,loaded_at}' is not null and strpos(r::text,'JTE30000000021')=0,'inner search points to the loaded outer label');
  perform fixture.check_ok(fixture.board(53,'missing',64) @> '{"total":1,"expected":1,"registered":1,"units":{"inside":7}}',
    'non-anchor line shows the single shared carton');
  perform fixture.check_ok(fixture.receive(64,'JTE30000000021',null,53) @> '{"outer_required":true}' and
    (select count(*)=0 from public.cargo_parcels where load_id=b.load_id and erbil_scanned_at is not null),
    'inner label does not scan in seven items');
  perform fixture.denied(format('select fixture.receive(65,%L,null,53)',b.code),'gc_wrong_receipt_line','other customer cannot receive a shared box');
  r:=fixture.receive(64,b.code,null,53);
  perform fixture.check_ok(r @> '{"first_scan":true,"kind":"packed","cartons":{"complete":true},"load_cartons":{"expected":2,"in_erbil":1,"lines_complete":2}}'
    and r#>>'{item,id}'=fixture.id(64)::text and (select count(*)=7 from public.cargo_parcels where load_id=b.load_id and erbil_scanned_at is not null),
    'non-anchor receipt brings seven parcels in once and reports the chosen line');
  perform fixture.check_ok(fixture.receive(63,b.code,null,53) @> '{"first_scan":false}' and
    fixture.board(53,'received') @> '{"total":1,"scanned":1,"rows":[{"kind":"packed","members":7,"operator":"Fixture 8"}]}',
    'replay from other line cannot count shared carton twice');
  perform fixture.check_ok(fixture.board(53,'missing') @> '{"total":1,"rows":[{"gc_code":"GC-370","tracking":"JTE30000000022"}]}',
    'last remaining label on load');
end $$;
reset role;
rollback;
