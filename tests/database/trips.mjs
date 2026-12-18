export default async({exec,query,migr,fail,sid,staff,staff2,c1,assert,read})=>{
  const [driver,other,load,line,parcel,shipment,trip,unready]=Array.from({length:8},(_,i)=>sid(i+801));
  await exec('reset role');
  const delivery=read('supabase/migrations/20261212122709_cargo_scan_delivery_payments.sql');
  const begin=delivery.indexOf('create or replace function public.cargo_deliver_v1(');
  assert.ok(begin>0);await exec(delivery.slice(begin,delivery.indexOf('$$;',begin)+3));
  await exec(read('tests/database/trips.sql'));
  await exec(`insert into staff(id,full_name,is_active,role,branch) values
    ('${driver}','Example Driver',true,'driver','hawler'),('${other}','Example Other',true,'delivery','erbil');
   insert into cargo_loads(id,status,billing_unit,origin,mode,load_code,shipped_at,arrived_at)
      values ('${load}','arrived','kg','dubai','air','TEST-A',now()-interval '52 hours',now()-interval '4 hours');
   insert into cargo_load_items(id,load_id,item_type,billing_unit,boxes,customer_label,gc_code,directory_customer_id,erbil_arrived_at,delivery_photos)
     values ('${line}','${load}','General','kg',2,'Test','GC-340','${c1}',now(),'[]'),('${unready}','${load}','Goods','kg',2,'Test','GC-340','${c1}',null,'[]');
   insert into cargo_parcels(id,load_id,item_id,tracking_number,kind,received_on) values
    ('${parcel}','${load}','${line}','TEST-8001','carrier',current_date);
   insert into shipments(id,tracking_number,status,operational_status,customer_gc_code) values ('${shipment}','TEST-B','out_for_delivery','out_for_delivery','GC-240');`);
  await migr('dispatch_and_handover');
  const rows=[{kind:'shipment',id:shipment,reference:'TEST-B',code:'GC-240',destination:'B'},{kind:'cargo',id:line,code:'GC-340',reference:'TEST-A',destination:'A'}];
  const today="(now() at time zone 'Asia/Baghdad')::date";
  const q=x=>x===null?'null':"'"+x+"'";
  const plan=(a=staff,k=trip,stops=rows,d=driver,day=today)=>`select gc_plan_trip('${a}','${k}',${day},'${d}','Example',${q(JSON.stringify(stops))})`;
  const board=(tab='active',a=staff,k=trip)=>`select gc_trip_board('${a}','${tab}',${tab==='detail'?q(k):'null'},null,null,null,0) r`;
  const list=async(...a)=>(await query(board(...a)))[0].r;
  const act=(id,kind,stop=null,rev=null,input={},a=driver,k=trip)=>`select gc_trip_update('${a}','${sid(id)}','${k}','${kind}',${q(stop)},${rev},${q(JSON.stringify(input))})`;
  const photo=(n,id,purpose='delivery',actor=driver)=>`insert into gc_evidence_intents(id,actor,subject,purpose,path,bytes,sha256) values
    ('${sid(n)}','${actor}','${id}','${purpose}','${purpose==='delivery'?'cargo/':''}${purpose}/${sid(n)}/${'a'.repeat(64)}.jpg',1024,'${'a'.repeat(64)}')`;
  for(const role of ['anon','authenticated']){
    await exec('set role '+role);
    for(const sql of [board(),plan(),act(821,'out'),'select * from gc_live_stops','select * from gc_trip_events'])await fail(sql,/permission denied/);
  }
  await exec('set role service_role');
  await fail(board('active',staff2),/gc_forbidden/);await fail(board('plan',driver),/gc_forbidden/);
  await fail(plan(driver),/gc_forbidden/);await fail(plan(staff,trip,rows,staff2),/gc_invalid/);
  await fail(plan(staff,trip,[rows[0],{...rows[1],id:unready}]),/gc_conflict/);
  await fail(plan(staff,trip,[{...rows[1],code:'GC-3401'}]),/gc_conflict/);
  await fail(plan(staff,trip,[rows[1],rows[1]]),/duplicate key/);
  assert.equal((await list('plan')).rows.filter(x=>['TEST-A','TEST-B'].includes(x.reference)).length,2);
  await query(plan());await query(plan());
  await fail(plan(staff,trip,[rows[0]]),/gc_conflict/);await fail(plan(staff,sid(820)),/gc_conflict|duplicate key/);
  assert.equal((await list('active',other)).rows.length,0);await fail(board('detail',other),/gc_forbidden/);
  const detail=async(a=driver)=>list('detail',a);
  const r=await detail(),[b,a]=r.rows.map(x=>x.id);
  assert.equal(r.rows.length,2);assert.equal(r.rows[0].reference,'TEST-B');assert.equal(r.meta.costs,null);assert.deepEqual(r.drivers,[]);
  assert.equal((await list('plan')).rows.some(x=>['TEST-A','TEST-B'].includes(x.reference)),false);
  assert.equal((await list('times')).rows.find(x=>x.origin==='dubai'&&x.mode==='air').days,2);
  await fail(act(821,'out',a,0,{},other),/gc_forbidden/);
  await fail(act(821,'out',a,0,{},staff),/gc_forbidden/);await fail(act(821,'position'),/gc_conflict/);
  await query(act(821,'out',a,0));await query(act(821,'out',a,0));
  await fail(act(821,'out',b,0),/gc_conflict/);await fail(act(822,'delayed',a,0,{reason:'Traffic'}),/gc_conflict/);
  await fail(act(822,'delayed',a,1),/gc_invalid/);await query(act(822,'delayed',a,1,{reason:'Traffic'}));
  assert.equal((await list('delayed')).rows[0].delayed,1);
  const now=(await query(`select now() as d,${today}::text as day`))[0],coords={at:new Date(now.d).toISOString(),lat:-12.123456,lng:48,accuracy:9};
  await fail(act(823,'position',null,null,coords,staff),/gc_forbidden/);
  await fail(act(823,'position',null,null,{...coords,lat:-93}),/gc_invalid/);
  await fail(act(823,'position',null,null,{...coords,at:'2017-01-01T00:00:00Z'}),/gc_invalid/);
  await query(act(823,'position',null,null,coords));await query(act(823,'position',null,null,coords));
  assert.equal((await detail(staff)).meta.position.lat,-12.1235);
  await fail(act(824,'position',null,null,coords),/gc_conflict/);
  const data={day:now.day,amount:15,currency:'USD',evidence:'TRIP-01',description:'Fuel'};
  await fail(act(824,'cost',null,null,data),/gc_forbidden/);
  await query(act(824,'cost',null,null,data,staff));await query(act(824,'cost',null,null,data,staff));
  await fail(act(825,'cost',null,null,data,staff),/gc_conflict/);
  assert.equal((await detail(staff)).meta.costs[0].approved,null);
  await query(`select gc_decide_review('${sid(301)}','${sid(825)}','${sid(824)}',true,'Reviewed')`);
  assert.equal((await detail(staff)).meta.costs[0].approved,true);assert.equal((await detail()).meta.costs,null);
  const del={receiver:'Fixture',photo:sid(827),signature:sid(828)};
  await fail(act(827,'delivered',a,2,{receiver:'Example',signature:sid(828)}),/gc_invalid/);
  await fail(act(827,'delivered',a,2,del),/gc_invalid/);
  await exec(photo(827,a));await exec(photo(828,a,'signature'));
  await query(`select gc_stock_write('${staff}','${sid(849)}','hawler','${parcel}','hold',null,'Review',null,null,null)`);
  await fail(act(827,'delivered',a,2,del),/gc_blocked/);
  await query(`select gc_stock_write('${staff}','${sid(850)}','hawler','${parcel}','resolved',null,'Verified',null,'${sid(849)}',null)`);
  await query(act(827,'delivered',a,2,del));await query(act(827,'delivered',a,2,del));
  await fail(act(829,'delivered',a,2,{...del,photo:sid(829)}),/gc_conflict/);
  const file=who=>`select gc_trip_file('${who}','${trip}','${sid(827)}',true) r`;
  await fail(file(other),/gc_forbidden/);assert.equal((await query(file(staff)))[0].r.subject,a);
  await query(act(830,'out',b,0));await fail(act(831,'returned',b,1),/gc_invalid/);
  await query(act(831,'returned',b,1,{reason:'Unavailable'}));
  assert.equal((await list()).rows.length,0);await fail(act(832,'position',null,null,coords),/gc_conflict/);
  const trip2=sid(832);
  await query(plan(staff,trip2,[rows[0]]));const stop=(await list('detail',driver,trip2)).rows[0].id;
  await query(act(833,'out',stop,0,{},driver,trip2));
  await fail(act(834,'delivered',stop,1,{receiver:'Tester',signature:sid(828)},driver,trip2),/gc_invalid/);
  await exec(photo(835,stop,'signature'));await query(act(834,'delivered',stop,1,{receiver:'Tester',signature:sid(835)},driver,trip2));
  assert.equal((await list('detail',driver,trip2)).rows[0].status,'delivered');
  await exec('reset role');
  assert.equal((await query(`select delivery_photos,delivered_by from cargo_load_items where id='${line}'`))[0].delivery_photos.length,1);
  assert.equal((await query(`select delivered_by from cargo_parcels where id='${parcel}'`))[0].delivered_by,driver);
  assert.equal((await query(`select operational_status from shipments where id='${shipment}'`))[0].operational_status,'delivered');
  const evt=await query(`select * from shipment_tracking_events where shipment_id='${shipment}'`);
  assert.equal(evt.length,1);assert.deepEqual(evt[0].photos,[]);assert.equal(evt[0].lat,null);
  console.log('✓ Reordered stops, scoped routes, single fresh GPS reading, signed handover, inspection hold, return, reassignment, separate approval and safe legacy tracking');
}
