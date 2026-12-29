// Run from the repository root with node tests/database/cargo-photo-batches.mjs
// after npm ci --prefix tests/database. Isolated PostgreSQL, no real images.
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const db = new PGlite();
const exec = sql => db.exec(sql);
const run = async (sql, params = []) => (await db.query(sql, params)).rows[0]?.result;
const fixture = path => exec(readFileSync(path, 'utf8'));
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12,'0');
const [actor, other, load, customer, batch] = [1,2,3,4,5].map(id);
const binding = {
  origin:'dubai', received_on:'2026-12-29', customer_id:customer, gc_code:'GC-340',
  label:'Fixture', item_type:'GENERAL', tracking:null, boxes:1, pieces:0,
  weight:null, cbm:null, carrier:null, read_method:'manual', stickers:false,
  review:null, prealert_gc:null, prealert_ok:false
};
const args = {
  p_customer_id:customer, p_gc_code:'GC-340', p_label:'Fixture', p_item_type:'GENERAL',
  p_boxes:1, p_pieces:0, p_dubai_weight_kg:null, p_cbm:null, p_received_on:binding.received_on,
  p_rate_usd_per_kg:3, p_tracking:null, p_carrier:null, p_read_method:'manual'
};
const pictures = (start,n) => Array.from({length:n},(_,i)=>({
  path:'cargo/'+load+'/dubai/2026-12-29/'+id(start+i)+'-image.jpg', at:'2026-12-29T08:05:00.000Z'
}));
const base = ({key=batch,who=actor,where=load,meta=binding,total=1000}={}) => [key,who,where,JSON.stringify(meta),total];
const stage = (offset,photos=[],opts) => run('select public.cargo_photo_stage_v1($1,$2,$3,$4,$5,$6,$7) as result',
  [...base(opts), offset, JSON.stringify(photos)]);
const receive = (opts,data=args) => run('select public.cargo_photo_receive_v1($1,$2,$3,$4,$5,$6) as result',
  [...base(opts), JSON.stringify(data)]);
const expired = () => run('select public.cargo_photo_expired_v1() as result');
const purge = key => run('select public.cargo_photo_purged_v1($1) as result',[key]);
try {
  await fixture('tests/database/structure.sql');
  await fixture('supabase/migrations/20261214193720_cargo_parcel_receive_session.sql');
  await fixture('supabase/migrations/20261218135203_warehouse_scan_review.sql');
  await exec(`
    alter table public.cargo_load_items
      add constraint cargo_load_items_dubai_photos_check check (jsonb_typeof(dubai_photos)='array' and jsonb_array_length(dubai_photos)<=60),
      add constraint erbil_check check (jsonb_array_length(erbil_photos)<=60),
      add constraint delivery_check check (jsonb_array_length(delivery_photos)<=60);
    insert into public.staff(id,full_name,is_active,role,branch) values
      ('${actor}','A',true,'warehouse_uae','dubai'),('${other}','B',true,'super_admin','all');
    insert into public.cargo_loads(id,status,billing_unit,origin,mode,load_code)
      values ('${load}','receiving','kg','dubai','land','DUBAI');
    insert into public.customer_directory(id,gc_code,name,is_active) values ('${customer}','GC-340','Fixture',true);`);
  await fixture('supabase/migrations/20261229180703_cargo_photo_batches.sql');
  for (const role of ['anon','authenticated']) {
    await exec('set role '+role);
    for (const attempt of [()=>stage(0),()=>receive(),expired,()=>purge(batch),
      ()=>run('select * from gc_receiving.photo_batches')]) {
      await assert.rejects(attempt,/permission denied/);
    }
    await exec('reset role');
  }
  await exec('set role service_role');
  for (const total of [0,1001,null]) await assert.rejects(()=>stage(0,[],{total}),/cargo_photo_invalid/);
  assert.deepEqual(await stage(0),{next_offset:0});
  await assert.rejects(()=>stage(0,[],{who:other}),/cargo_photo_mismatch/);
  await assert.rejects(()=>stage(0,[],{meta:{...binding,gc_code:'GC-341'}}),/cargo_photo_mismatch/);
  await assert.rejects(()=>stage(0,[],{meta:{...binding,origin:'china'}}),/cargo_invalid_staff/);
  await assert.rejects(()=>stage(0,[],{total:999}),/cargo_photo_mismatch/);
  await assert.rejects(()=>stage(0,pictures(0,9)),/cargo_photo_invalid/);
  await assert.rejects(()=>stage(1,pictures(1,1)),/cargo_photo_offset/);
  await assert.rejects(()=>stage(0,[{...pictures(0,1)[0],path:'cargo/another-load/1.jpg'}]),/cargo_photo_invalid/);
  await assert.rejects(()=>stage(0,[...pictures(0,1),...pictures(0,1)]),/cargo_photo_invalid/);
  assert.deepEqual(await stage(0,pictures(0,8)),{next_offset:8});
  assert.deepEqual(await stage(0,pictures(1000,8)),{next_offset:8,duplicate:true});
  assert.deepEqual(await stage(0),{next_offset:8});
  await assert.rejects(()=>stage(4),/cargo_photo_offset/);
  await assert.rejects(()=>stage(0,pictures(0,7)),/cargo_photo_offset/);
  await assert.rejects(()=>stage(4,pictures(4,8)),/cargo_photo_offset/);
  await assert.rejects(()=>stage(8,pictures(0,1)),/cargo_photo_invalid/);
  await assert.rejects(()=>receive(),/cargo_photo_incomplete/);
  assert.equal(await run('select count(*)::int as result from cargo_load_items'),0);
  for(let i=8;i<1000;i+=8) assert.equal((await stage(i,pictures(i,8))).next_offset,i+8);
  await assert.rejects(()=>stage(1000,pictures(1000,1)),/cargo_photo_invalid/);
  await assert.rejects(()=>receive({}, {...args,p_photos:[]}),/cargo_photo_mismatch/);
  await assert.rejects(()=>receive({}, {...args,p_boxes:2}),/cargo_photo_mismatch/);
  await exec("update cargo_loads set status='shipped'");
  await assert.rejects(()=>receive(),/cargo_load_not_receiving/);
  await exec("update cargo_loads set status='receiving'; update staff set is_active=false");
  await assert.rejects(()=>receive(),/cargo_invalid_staff/);
  await exec('update staff set is_active=true');
  const first=await receive();
  assert.equal(first.replayed,false);
  assert.deepEqual(first.item.dubai_photos,pictures(0,1000));
  assert.deepEqual(await stage(0),{next_offset:1000,item_id:first.item.id,duplicate:true});
  await assert.rejects(()=>stage(999),/cargo_photo_offset/);
  assert.equal((await receive()).replayed,true);
  assert.equal(await run('select sum(boxes)::int as result from cargo_load_items'),1);

  // The tracked path invokes the existing review and appends to the same line.
  const review={selected:'GC-340',reason:'manual',accepted:true};
  const tracked={key:id(6),total:1,meta:{...binding,tracking:'SYNTH01',review}};
  const scanArgs={...args,p_tracking:'SYNTH01',p_review:review,p_confirmed:false,p_prealert_id:null};
  await stage(0,pictures(1000,1),tracked);
  const second=await receive(tracked,scanArgs);
  assert.equal(second.item.id,first.item.id);
  assert.equal(second.item.dubai_photos.length,1001);
  assert.equal(second.item.boxes,2);
  assert.equal((await receive(tracked,scanArgs)).replayed,true);
  assert.equal(await run('select photo_path as result from cargo_parcels'),pictures(1000,1)[0].path);
  assert.equal(await run('select count(*)::int as result from staff_activity_log'),1);
  const abandoned={...tracked,key:id(7)};
  await stage(0,pictures(1001,1),abandoned);
  await assert.rejects(()=>receive(abandoned,scanArgs),/cargo_parcel_duplicate/);
  assert.equal(await run('select sum(boxes)::int as result from cargo_load_items'),2);
  for(const field of ['erbil_photos','delivery_photos']) {
    await assert.rejects(()=>run('update cargo_load_items set '+field+'=dubai_photos'),/check constraint/);
  }
  await assert.rejects(()=>run("update cargo_load_items set dubai_photos='{}'"),/check constraint/);

  // An expired, unclaimed batch cannot commit. The cleaner cannot claim a
  // committed batch, and a lost deletion response can be retried safely.
  assert.equal(await expired(),null);
  await exec("update gc_receiving.photo_batches set expires_at=now()-interval '1 day'");
  await assert.rejects(()=>receive(abandoned,scanArgs),/cargo_photo_expired/);
  await assert.rejects(()=>stage(0,[],abandoned),/cargo_photo_expired/);
  const claimed=await expired();
  assert.deepEqual(claimed,{batch:abandoned.key,paths:[pictures(1001,1)[0].path]});
  assert.equal(await expired(),null);
  await exec("update gc_receiving.photo_batches set claimed_at=now()-interval '11 minutes' where item_id is null");
  assert.deepEqual(await expired(),claimed);
  await purge(claimed.batch);
  assert.equal(await expired(),null);
  await assert.rejects(()=>stage(0,[],abandoned),/cargo_photo_expired/);
  assert.equal((await receive()).replayed,true);
  console.log('PASS cargo photos: 1,000 in order, 1,001 merged, receipt replay, scan, grants, permissions and cleanup');
} finally {await db.close()}
