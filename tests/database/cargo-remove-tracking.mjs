// Isolated PostgreSQL with the real receive, pre-alert, packing, stock and loading triggers.
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
const exec = sql => db.exec(sql);
const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const migrate = async name => {
  const dir = 'supabase/migrations/';
  const files = readdirSync(dir).filter(x => x.endsWith('_'+name+'.sql'));
  assert.equal(files.length, 1);
  await exec(readFileSync(dir+files[0], 'utf8'));
};
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const [staff,other,admin,load,customer,session,alert] = [1,2,3,4,5,6,7].map(id);
const code = n => 'TEST-'+String(n).padStart(8,'0');
const line = async item => one('select *,updated_at::text as stamp from cargo_load_items where id=$1',[item]);
const parcel = async n => one('select * from cargo_parcels where tracking_number=$1',[code(n)]);
const remove = async (p, stamp, adjust='none', who=staff) => (await one(
  'select cargo_remove_tracking_v1($1,$2,$3,$4,$5,$6,$7) as result',
  [who,p.load_id,p.item_id,p.id,p.tracking_number,stamp,adjust])).result;
const replace = async (p, stamp, next=code(80), who=staff) => (await one(
  'select cargo_replace_tracking_v1($1,$2,$3,$4,$5,$6,$7) as result',
  [who,p.load_id,p.item_id,p.id,p.tracking_number,stamp,next])).result;
const changed = /cargo_tracking_changed/;
const locked = /cargo_tracking_locked/;
try {
  await exec(readFileSync('tests/database/structure.sql','utf8'));
  await exec(`
    create schema private;
    create function private.cargo_touch_updated_at() returns trigger language plpgsql set search_path='' as
      $$ begin new.updated_at:=now(); return new; end $$;
    create trigger touch_line before update on cargo_load_items for each row execute function private.cargo_touch_updated_at();
    alter table cargo_loads add column registered_in_erbil boolean default false;
    alter table cargo_load_items add column registered_in_erbil boolean default false, alter column updated_at set default now();
    alter table cargo_parcels alter column kind set default 'carrier';
    alter table cargo_prealerts add foreign key (parcel_id) references cargo_parcels(id) on delete set null;
    create view cargo_load_totals as select load_id,count(*)::integer as lines,sum(boxes)::integer as boxes from cargo_load_items group by load_id;
    create table gc_transit_board(kind text,id uuid,code text,origin text,days_left int);
    grant delete on cargo_parcels to service_role;
    grant select on cargo_load_totals,gc_transit_board to service_role;
    insert into staff(id,full_name,is_active,role,branch) values
      ('${staff}','Depot',true,'warehouse_uae','dubai'),('${other}','Other',true,'warehouse_china','china'),
      ('${admin}','Manager',true,'admin','all');
    insert into cargo_loads(id,status,billing_unit,origin,mode,load_code) values ('${load}','receiving','kg','dubai','land','EXAMPLE');
    insert into customer_directory(id,gc_code,name,is_active) values ('${customer}','GC-101','Fixture',true);
    insert into cargo_prealerts(id,tracking_number,directory_customer_id,status,origin)
      values ('${alert}','${code(15)}','${customer}','waiting','dubai');`);
  for (const name of ['cargo_parcel_prealerts','cargo_parcel_receive_session','inventory_and_stocktakes',
    'customer_carton_packing','dispatch_verification','cargo_remove_tracking','cargo_replace_tracking']) await migrate(name);
  await exec('set role service_role');
  const receive = n => one(`select id from cargo_receive_line_v2($1,$2,'GC-101','Fixture','GENERAL',
    1,0,null,null,current_date,'[]',3,$3,$4,null,'manual',$5)`,[load,customer,staff,code(n),session]);
  for(let n=1;n<=32;n++) await receive(n);
  const target = await parcel(15);
  const item = target.item_id;
  await exec(`update cargo_load_items set dubai_photos='[{"path":"fixture.jpg"}]',dubai_weight_kg=8.5,
    amount_usd=25,notes='keep' where id='${item}'`);
  const before = await line(item);
  assert.equal(before.boxes,32);
  assert.equal((await one('select status from cargo_prealerts')).status,'received');
  for(const role of ['anon','authenticated']) {
    await exec('set role '+role);
    await assert.rejects(remove(target,before.stamp),/permission denied/);
    await assert.rejects(replace(target,before.stamp),/permission denied/);
  }
  await exec('set role service_role');
  await assert.rejects(remove(target,before.stamp,'none',other),/gc_forbidden/);
  await assert.rejects(remove(target,before.stamp,'none',id(900)),/gc_forbidden/);
  await assert.rejects(remove(target,null),changed);
  await assert.rejects(remove(target,'2000-01-01'),changed);
  await assert.rejects(remove({...target,tracking_number:code(14)},before.stamp),changed);
  await assert.rejects(remove({...target,item_id:id(55)},before.stamp),changed);
  for (const adjust of ['pieces','delete_item',null]) await assert.rejects(remove(target,before.stamp,adjust),changed);
  const result=await remove(target,before.stamp,'boxes');
  assert.deepEqual(result,{removed_id:target.id,tracking_number:code(15),load_id:load,item_id:item,boxes:31,pieces:0});
  assert.equal(await parcel(15),undefined);
  assert.deepEqual((await db.query('select tracking_number from cargo_parcels order by tracking_number')).rows.map(r=>r.tracking_number),
    Array.from({length:32},(_,n)=>code(n+1)).filter(x=>x!==code(15)));
  const after=await line(item);
  assert.deepEqual(after,{...before,boxes:31,updated_at:after.updated_at,stamp:after.stamp});
  assert.deepEqual(await one('select status,parcel_id,item_id,load_id,received_at from cargo_prealerts'),
    {status:'waiting',parcel_id:null,item_id:null,load_id:null,received_at:null});
  const entry=await one("select * from staff_activity_log where action='cargo.tracking_removed'");
  assert.equal(entry.staff_id,staff);
  assert.equal(JSON.parse(entry.details).parcel_id,target.id);
  await assert.rejects(remove(target,before.stamp,'boxes'),changed);
  await receive(15);
  const fresh=await parcel(15);
  assert.notEqual(fresh.id,target.id);
  await assert.rejects(remove(target,(await line(item)).stamp,'boxes'),changed);
  assert.equal((await parcel(15)).id,fresh.id);
  const correct = async (n,adjust='none',who=staff) => remove(await parcel(n),(await line(item)).stamp,adjust,who);
  // A partial write would lose the number, the pre-alert or a unit without an audit entry.
  await exec('reset role; revoke insert on staff_activity_log from service_role; set role service_role');
  await assert.rejects(correct(15,'boxes'),/permission denied/);
  await assert.rejects(replace(fresh,(await line(item)).stamp),/permission denied/);
  assert.equal(await parcel(80),undefined);
  assert.equal((await line(item)).boxes,32);
  assert.equal((await parcel(15)).id,fresh.id);
  assert.equal((await one('select status from cargo_prealerts')).status,'received');
  await exec('reset role; grant insert on staff_activity_log to service_role; set role service_role');
  // A real correction keeps every original column except the number and
  // advances the line revision. A stale retry cannot affect the new number.
  const original=await line(item);
  const stamp15=original.stamp;
  await assert.rejects(replace(fresh,stamp15,code(80),other),/gc_forbidden/);
  await assert.rejects(replace(fresh,'2000-01-01'),changed);
  await assert.rejects(replace({...fresh,id:target.id},stamp15),changed);
  for(const invalid of [null,'','X','009 01',code(15),'GC-112','GCN-DEADCAFE-C001','GC112','M123456789012','C1234567890123','GCBIN:1:DUBAI:B:END','Z'.repeat(61)])
    await assert.rejects(replace(fresh,stamp15,invalid),/cargo_tracking_invalid/);
  await assert.rejects(replace(fresh,stamp15,code(16)),/cargo_tracking_taken/);
  const newOwner=id(15);
  await exec(`insert into customer_directory(id,gc_code,name,is_active) values ('${newOwner}','GC-102','Other',true);
    insert into cargo_prealerts(id,tracking_number,directory_customer_id,status,origin)
      values ('${id(16)}','${code(80)}','${customer}','waiting','dubai'),
             ('${id(17)}','${code(81)}','${newOwner}','waiting','dubai'),
             ('${id(18)}','${code(82)}','${customer}','waiting','china')`);
  for(const taken of [code(81),code(82)])await assert.rejects(replace(fresh,stamp15,taken),/cargo_tracking_taken/);
  const receipt=await replace(fresh,stamp15);
  assert.deepEqual(receipt,{replaced_id:fresh.id,previous:code(15),tracking_number:code(80),load_id:load,item_id:item,boxes:32,pieces:0});
  assert.deepEqual(await parcel(80),{...fresh,tracking_number:code(80)});
  assert.equal(await parcel(15),undefined);
  const revised=await line(item);
  assert.notEqual(revised.stamp,stamp15);
  assert.deepEqual(revised,{...original,stamp:revised.stamp,updated_at:revised.updated_at});
  assert.equal((await one('select count(*)::int as n from cargo_parcels')).n,32);
  const alertState=n=>one('select status,parcel_id,item_id,load_id from cargo_prealerts where tracking_number=$1',[code(n)]);
  const waiting={status:'waiting',parcel_id:null,item_id:null,load_id:null};
  const linked={status:'received',parcel_id:fresh.id,item_id:item,load_id:load};
  assert.deepEqual(await alertState(15),waiting);
  assert.deepEqual(await alertState(80),linked);
  assert.deepEqual(await alertState(81),waiting);
  await assert.rejects(replace(fresh,stamp15),changed);
  await assert.rejects(replace(fresh,revised.stamp),changed);
  const correction=await one("select staff_id,details from staff_activity_log where action='cargo.tracking_replaced'");
  assert.equal(correction.staff_id,staff);
  assert.deepEqual(JSON.parse(correction.details),{load_id:load,parcel_id:fresh.id,previous:code(15),tracking:code(80),session,boxes:32,pieces:0});
  await replace(await parcel(80),revised.stamp,code(15),admin);
  assert.deepEqual(await alertState(15),linked);
  assert.deepEqual(await alertState(80),waiting);
  assert.deepEqual(await parcel(15),fresh);
  const swap=async(n,next=code(90))=>replace(await parcel(n),(await line(item)).stamp,next);
  await exec("update cargo_load_items set pieces=32,boxes=0");
  assert.equal((await correct(15,'pieces',admin)).pieces,31);
  await exec("update cargo_load_items set pieces=2,boxes=29");
  await assert.rejects(correct(1,'boxes'),changed);
  await assert.rejects(correct(1,'pieces'),changed);
  assert.equal((await correct(1)).boxes,29);
  assert.equal((await line(item)).pieces,2);
  await exec("update cargo_load_items set pieces=0,boxes=30");
  await exec("update cargo_loads set status='shipped'");
  await assert.rejects(correct(2),locked);
  await assert.rejects(swap(2),locked);
  await exec("update cargo_loads set status='receiving',shipped_at=now()");
  await assert.rejects(correct(2),locked);
  await assert.rejects(swap(2),locked);
  await exec("update cargo_loads set shipped_at=null");
  for(const field of ['erbil_arrived_at','delivered_at']) {
    await exec(`update cargo_load_items set ${field}=now()`);
    await assert.rejects(correct(2),locked);
    await exec(`update cargo_load_items set ${field}=null`);
  }
  for(const field of ['erbil_scanned_at','delivered_at']) {
    await exec(`update cargo_parcels set ${field}=now() where tracking_number='${code(2)}'`);
    await assert.rejects(correct(2),locked);
    await assert.rejects(swap(2),locked);
    await exec(`update cargo_parcels set ${field}=null where tracking_number='${code(2)}'`);
  }
  const loaded=await one("select gc_check_loading_v1($1,$2,1,$3,null) as r",[load,staff,code(2)]);
  assert.equal(loaded.r.result,'loaded');
  await assert.rejects(correct(2),locked);
  await one("select gc_stock_write($1,$2,'dubai',$3,'move','A-5',null,null,null,null)",[staff,id(10),(await parcel(3)).id]);
  await assert.rejects(correct(3),locked);
  await one("select cargo_seal_carton_v1($1,$2,$3,'GC-101',$4,$5,$6)",
    [load,item,customer,[code(4),code(5)],id(11),staff]);
  await assert.rejects(correct(4),locked);
  await assert.rejects(correct(6,'boxes'),changed);
  await exec(`update cargo_parcels set kind='sticker' where tracking_number='${code(6)}';
    insert into gc_stocktakes(id,depot,kind,actor) values ('${id(12)}','dubai','carrier','${staff}');
    insert into gc_expected_units(stocktake_id,tracking,parcel_id)
      select '${id(12)}',tracking_number,id from cargo_parcels where tracking_number='${code(7)}'`);
  await assert.rejects(correct(6),locked);
  await assert.rejects(correct(7),locked);
  for(const n of [2,3,4,6,7])await assert.rejects(swap(n),locked);
  await exec(`insert into gc_counted_units(id,stocktake_id,tracking,actor) values ('${id(22)}','${id(12)}','${code(89)}','${staff}')`);
  await assert.rejects(swap(8,code(89)),locked);
  const clean=await parcel(8);
  await swap(8);
  assert.deepEqual(await parcel(90),{...clean,tracking_number:code(90)});
  await swap(90,code(8));
  await correct(8);
  assert.equal((await line(item)).boxes,30);
  assert.equal((await one('select voided_at from gc_loading_checks')).voided_at,null);
  assert.ok((await parcel(4)).packed_carton_id);
  assert.equal((await parcel(6)).kind,'sticker');
  const single=await one(`select id from cargo_receive_line_v2($1,$2,'GC-101','Fixture','SINGLE',1,0,null,
    null,current_date,'[]',null,$3,$4,null,'manual',null)`,[load,customer,staff,code(100)]);
  const last=await parcel(100), stamp=(await line(single.id)).stamp;
  await assert.rejects(remove(last,stamp,'boxes'),changed);
  await remove(last,stamp);
  assert.equal((await line(single.id)).boxes,1);
  assert.equal(await parcel(100),undefined);
  console.log('Saved tracking correction passed in isolated PostgreSQL.');
} finally {
  await db.close();
}
