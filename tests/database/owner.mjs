export default async ({read,exec,query,migr,fail,sid,staff,staff2,load,c1,c2,uid,uid2,assert})=>{
 await exec(read('tests/database/extended.sql'));
 await migr('warehouse_owner_oversight');
 const today="(now() at time zone 'Asia/Baghdad')::date";
 const owner=`select gc_owner_snapshot('${staff}') as o`;
 await exec(`insert into pricing_rates(origin_key,destination_key,transport_mode,is_active,transit_max_days)
 values ('dubai','erbil','land',true,5);
 update cargo_loads set status='shipped',shipped_at=now()-interval '6 days';
 update cargo_parcels set kind='carrier',received_on=${today};
 insert into cargo_prealerts(tracking_number,directory_customer_id,origin,status,created_at) values ('TESTOLD','${c1}','dubai','waiting',now()-interval '8 days');
 insert into finance_transactions(type,gc_code,amount_usd,created_at,reference) values
 ('income','GC-TEST-001',950,now() at time zone 'UTC','TEST-FIN-INC-001'),
 ('income',null,15,now() at time zone 'UTC',null),
 ('expense',null,6,now() at time zone 'UTC',null);
 set role authenticated;`);
 await fail(owner,/permission denied/);
 await exec('set role service_role');await fail(`select gc_owner_snapshot('${staff2}')`,/gc_forbidden/);
 const [snap]=await query(owner);
 assert.equal(snap.o.received,2);assert.equal(snap.o.alerts.waiting,1);assert.equal(snap.o.alerts.wrong_owner,1);assert.equal(snap.o.alerts.late_load,1);
 assert.equal(snap.o.staff.find(s=>s.name==='Test').reviews,2);
 assert.equal(snap.o.day.book.find(b=>b.currency==='USD').net,109);
 assert.equal(snap.o.day.book.find(b=>b.currency==='IQD').revenue,5000);
 assert.equal(snap.o.unassigned,1);
 const newEta=`select gc_set_transit('${staff}','${sid(50)}','${load}',null,${today}+4,'weather')`;
 await fail(newEta.replace(staff,staff2),/gc_forbidden/);
 await query(newEta);await query(newEta);
 assert.equal((await query('select * from gc_transit_updates')).length,1);
 assert.equal((await query(owner))[0].o.alerts.late_load,undefined);
 await exec(`update cargo_loads set status='arrived';update cargo_load_items set boxes=1;`);
 const [after]=await query(owner);
 assert.equal(after.o.alerts.extra,1);assert.equal(after.o.alerts.missing,1);
 await exec(`update cargo_parcels set erbil_scanned_at=now();`);
 assert.equal((await query(owner))[0].o.alerts.missing,undefined);
 await exec('reset role');
 console.log('✓ Owner-only KPIs, fixture exclusion, original currencies, destination counts, missing, excess, ETA and rescheduled alerts');
}
