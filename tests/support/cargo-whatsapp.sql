-- Borrow the twenty-photo receipt, then restore the calling fixture.
savepoint wa_groups;
reset role;
alter table public.customer_directory add column if not exists phone text, add column if not exists whatsapp_phone text;
grant update on public.staff, public.customer_directory to service_role; -- row locks
update public.customer_directory set whatsapp_phone='+10000000001' where id=fixture.id(71);
\set m `sed -E '/^(begin|commit);$/d' ../supabase/migrations/20261231173700_cargo_whatsapp_groups.sql`
:m
create function fixture.wa_line() returns jsonb language sql as $$
  select jsonb_build_object('item',id,'load',load_id,'customer',directory_customer_id,'code',gc_code,'updated',updated_at)
    from public.cargo_load_items limit 1;
$$;
create function fixture.wa_book(actor int) returns integer language sql as $$
  select public.cargo_wa_bind_v1(fixture.id(actor),jsonb_build_array(
    jsonb_build_object('customer',fixture.id(71),'code','GC-340','title','GC-340 A','sender','123456','destination','group-A'),
    jsonb_build_object('customer',fixture.id(72),'code','GC-342','title','GC-342 B')),null);
$$;
create function fixture.wa_claim(n int) returns jsonb language sql as $$
  select jsonb_build_object('binding',id,'path',fixture.photo(501+n)->>'path',
    'tracking','JTE3000'||lpad((1+n)::text,8,'0'),'roster',repeat('a',64),'phone','+10000000001')
    from gc_receiving.wa_bindings where code='GC-340' and retired_at is null;
$$;
create function fixture.wa_read(n int,claim jsonb default null) returns jsonb language sql as $$
  select public.cargo_wa_photos_v1(fixture.id(3),fixture.wa_line(),n,claim);
$$;
set local role anon;
select fixture.denied('select public.cargo_wa_directory_v1(null)','42501','anonymous may not read group directory');
select fixture.denied('select public.cargo_wa_photos_v1(null,null,null,null)','42501','no anonymous sends');
set local role authenticated;
select fixture.denied('select public.cargo_wa_approve_v1(null,null,null,null,null)','42501','no direct member approval');
select fixture.denied('select public.cargo_wa_bind_v1(null,null,null)','42501','no direct binding from browser');
select fixture.denied('select public.cargo_wa_finish_v1(null,null,null,null)','42501','no browser acknowledgements');
select fixture.denied('select * from gc_receiving.wa_bindings','42501','group targets are private');
set local role service_role;
select fixture.denied('select fixture.wa_book(3)','gc_forbidden','warehouse cannot bind destinations');
select fixture.check_ok(fixture.wa_book(1)=2,'admin binds one official and one phone group');
select fixture.denied('select fixture.wa_book(2)','23505','import cannot overwrite bindings');
select fixture.check_ok(jsonb_array_length(public.cargo_wa_directory_v1(fixture.id(2))->'bindings')=2,'both links kept');
select fixture.denied($q$select public.cargo_wa_photos_v1(fixture.id(5),fixture.wa_line(),null,null)$q$,
  'cargo_invalid_staff','different warehouse blocked');
select fixture.denied($q$select public.cargo_wa_photos_v1(fixture.id(3),fixture.wa_line()||jsonb_build_object('customer',fixture.id(72)),null,null)$q$,
  'wa_changed','customer substitution denied');
select fixture.check_ok(jsonb_array_length(fixture.wa_read(null)->'photos')=20 and
  (fixture.wa_read(19)#>>'{photos,0,tracking}')='JTE300000000020','all saved photos load in order');
select fixture.denied($q$select fixture.wa_read(0,fixture.wa_claim(1))$q$,'wa_changed','wrong photo blocked');
savepoint no_number;
select fixture.denied($q$select public.cargo_wa_approve_v1(fixture.id(1),fixture.id(71),'GC-340',
  (fixture.wa_claim(0)->>'binding')::uuid,repeat('a',64))$q$,'wa_changed','known number cannot be overridden');
update public.customer_directory set whatsapp_phone=null,phone=null where id=fixture.id(71);
select fixture.denied($q$select fixture.wa_read(0,fixture.wa_claim(0)-'phone')$q$,'wa_changed','no phone blocks unapproved group');
select fixture.denied($q$select public.cargo_wa_approve_v1(fixture.id(3),fixture.id(71),'GC-340',
  (fixture.wa_claim(0)->>'binding')::uuid,repeat('a',64))$q$,'gc_forbidden','warehouse cannot approve group');
select fixture.check_ok(public.cargo_wa_approve_v1(fixture.id(1),fixture.id(71),'GC-340',
  (fixture.wa_claim(0)->>'binding')::uuid,repeat('a',64)),'admin can approve a verified group without a number');
select fixture.check_ok(not exists(select 1 from gc_receiving.wa_transfers),'approval does not send');
select fixture.check_ok(fixture.wa_read(0,fixture.wa_claim(0)-'phone')->>'ticket' is not null,'approved roster permits a send');
rollback to no_number;
select fixture.check_ok(fixture.wa_read(0,fixture.wa_claim(0))->>'ticket' is not null,'atomic claim before send');
select fixture.denied($q$select fixture.wa_read(0,fixture.wa_claim(0))$q$,'wa_changed','second tap cannot claim file');
select fixture.denied($q$select public.cargo_wa_bind_v1(fixture.id(1),'[]',(fixture.wa_claim(0)->>'binding')::uuid)$q$,
  'wa_changed','no rebind mid-send');
select public.cargo_wa_finish_v1(fixture.id(3),id,'accepted','test-id') from gc_receiving.wa_transfers;
select fixture.check_ok(fixture.wa_read(0)#>>'{photos,0,status}'='accepted','accepted persists after reload');
select fixture.denied($q$select fixture.wa_read(1,fixture.wa_claim(1)||jsonb_build_object('roster',repeat('b',64)))$q$,
  'wa_changed','membership change stops the next send');
select public.cargo_wa_finish_v1(fixture.id(3),(fixture.wa_read(1,fixture.wa_claim(1))->>'ticket')::uuid,'unknown',null);
select fixture.denied($q$select fixture.wa_read(1,fixture.wa_claim(1))$q$,'wa_changed','unknown delivery never resent');
select public.cargo_wa_finish_v1(fixture.id(3),(fixture.wa_read(2,fixture.wa_claim(2))->>'ticket')::uuid,'rejected',null);
select fixture.check_ok(fixture.wa_read(2)#>>'{photos,0,status}'='new','confirmed rejection can be reviewed again');
select fixture.check_ok(public.cargo_wa_bind_v1(fixture.id(1),'[]',(fixture.wa_claim(0)->>'binding')::uuid)=1,
  'admin can explicitly retire a group');
select fixture.check_ok(fixture.wa_read(null)->>'destination' is null,'retired binding cannot authorize a send');
rollback to wa_groups;
