export default async ({exec,query,migr,fail,sid,staff,staff2,load,c1,c2,uid,uid2,assert} )=>{
 await exec(`create table shipment_cargo_items (shipment_id uuid,customer_directory_id uuid);
 grant select,insert on shipment_cargo_items to service_role;
 update cargo_loads set status='shipped';
 update cargo_load_items set erbil_arrived_at=null;
 update shipments set customer_user_id='${uid2}',tracking_id='SHARED',eta=now()-interval '2 days' where id='${sid(31)}';
 update shipments set directory_customer_id='${c2}',customer_user_id='${uid}',tracking_id='NEVER DISCLOSE' where id='${sid(30)}';
 insert into shipment_customer_links(shipment_id,customer_directory_id) values('${sid(31)}','${c1}');
 insert into shipment_cargo_items values('${sid(31)}','${c1}');`);
 await migr('customer_tracking_and_cases');
 const listing=`select * from gc_customer_targets where customer_id='${c1}' and customer_user_id='${uid}'`;
 const q=v=>v==null?'null':"'"+String(v).replaceAll("'","''")+"'";
 const save=({actor=uid,customer=c1,key=100,id=null,rev=0,source='shipment',item=sid(31),ref=null,kind='short',
   status='opened',msg='One carton missing'}={})=>`select gc_case_write(${[actor,customer,sid(key),id,rev,source,item,ref,kind,status,msg].map(q).join(',')}) as id`;
 for(const role of ['anon','authenticated']){
   await exec('set role '+role);
   for(const statement of [listing,'select * from gc_cases','select * from gc_case_changes',save()])await fail(statement,/permission denied/);
 }
 await exec('set role service_role');
 const tracked=await query(listing);
 assert.equal(tracked.filter(x=>x.source==='shipment').length,1);
 assert.equal(tracked.find(x=>x.source==='shipment').days_left,-2);
 const cargo=tracked.find(x=>x.source==='cargo');
 assert.equal(cargo.days_left,4);
 assert.equal(cargo.reason,'weather');
 await fail(save({item:sid(30)}),/gc_forbidden/);
 await fail(save({source:'cargo',item:cargo.item_id,actor:uid2,customer:c2}),/gc_forbidden/);
 await fail(save({actor:uid2}),/gc_forbidden/);
 await fail(save({msg:'bad'}),/gc_invalid/);
 await fail(save({source:'unlisted',item:null,ref:'<script>'}),/gc_invalid/);
 const open=await query(save());
 const id=sid(100);
 assert.equal(open[0].id,id);
 assert.equal((await query(save()))[0].id,id);
 await fail(save({key:101}),/duplicate key/);
 await fail(save({msg:'changed data'}),/gc_conflict/);
 await query(save({source:'unlisted',item:null,key:111,ref:'abc 1234'}));
 await query(save({source:'cargo',item:cargo.item_id,key:112}));
 await query(save({source:'prealert',item:tracked.find(x=>x.source==='prealert').item_id,key:113}));
 const review={id,key:101,actor:staff,customer:null,rev:1,status:'needs_info',msg:'Please confirm the quantity'};
 await fail(save({...review,actor:staff2}),/gc_forbidden/);
 await fail(save({...review,actor:uid,customer:c1}),/gc_invalid/);
 await fail(save({...review,actor:uid2,customer:c2,status:'reply'}),/gc_forbidden/);
 await query(save(review));await query(save(review));
 await fail(save({...review,key:102}),/gc_conflict/);
 await query(save({id,rev:2,key:102,status:'reply',msg:"It's a box."}));
 await query(save({...review,key:103,rev:3,status:'resolved',msg:'Delivered'}));
 await query(save({id,key:104,status:'closed',rev:4,msg:'Confirmed'}));
 await fail(save({id,rev:5,key:105,status:'reply'}),/gc_conflict/);
 const changes=await query(`select * from gc_case_changes where case_id='${id}' order by revision`);
 assert.deepEqual(changes.map(x=>x.status),['opened','needs_info','reviewing','resolved','closed']);
 assert.equal((await query("select * from staff_activity_log where action='service.case_update' and details like '%Delivered%'")).length,0);
 await fail(`update gc_case_changes set message='removed'`,/permission denied/);
 await fail(`delete from gc_cases`,/permission denied/);
 await exec('reset role');
 console.log('✓ Shared and exclusive shipments, ETA updates, cross-account denial, unlisted packages, duplicate and stale reports, immutable history and resolution');
}
