// From repository root run npm ci --prefix tests/database, then node tests/database/ops.mjs.
// In-memory PostgreSQL only. No environment credentials or live customer data are used.
import './cargo-photo-batches.mjs';
import './cargo-remove-tracking.mjs';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {PGlite} from '@electric-sql/pglite';
import {readFileSync,readdirSync} from 'node:fs';
import assert from 'node:assert/strict';
const dir='supabase/migrations/';
const db=new PGlite({extensions:{pgcrypto}});
const read=file=>readFileSync(file,'utf8');
const query=async sql=>(await db.query(sql)).rows;
const exec=sql=>db.exec(sql);
const migr=async file=>{const match=readdirSync(dir).filter(s=>s.endsWith('_'+file+'.sql'));assert.equal(match.length,1);await exec(read(dir+match[0]));};
const sid=i=>'00000000-0000-4000-8000-'+String(i).padStart(12,'0');
const [staff,staff2,load,c1,c2,session,alert,uid,uid2]=Array.from({length:9},(_,i)=>sid(i+1));
const fail=async (sql,re)=>assert.rejects(()=>query(sql),re);
try{
 await exec(read('tests/database/structure.sql'));
 await migr('cargo_parcel_receive_session');
 await migr('warehouse_scan_review');
 await exec(`insert into public.staff(id,full_name,is_active,role,branch) values ('${staff}','Test',true,'super_admin','all'),('${staff2}','Test 2',true,'warehouse_uae','dubai');
 insert into public.cargo_loads(id,status,billing_unit,origin,mode,load_code) values ('${load}','receiving','kg','dubai','land','EXAMPLE');
 insert into public.customer_directory(id,gc_code,name,auth_user_id,is_active) values ('${c1}','GC-340','A','${uid}',true),('${c2}','GC-240','B','${uid2}',true);
 insert into public.cargo_prealerts(id,tracking_number,directory_customer_id,status,origin) values ('${alert}','TEST123','${c2}','waiting','dubai');`);
 const scan=(num,pre='null',confirm=false,who=staff)=>`select id,boxes from public.cargo_receive_reviewed_v1('${load}','${c1}','GC-340','Fixture','GENERAL',1,0,null,null,current_date,'[]',3,'${who}','${num}','TEST','barcode','{"selected":"GC-340","codes":["GC-240"],"reason":"other","accepted":true}',${pre},${confirm},'${session}')`;
 await exec('set role authenticated');await fail(scan('TEST001'),/permission denied/);
 await exec('set role anon');await fail(scan('TEST001'),/permission denied/);
 await exec('set role service_role');
 await fail(scan('TEST123'),/cargo_prealert_changed/);
 await fail(scan('TEST123',"'"+alert+"'"),/cargo_prealert_changed/);
 await fail(scan('TEST123',"'"+alert+"'",true,sid(199)),/cargo_invalid_staff/);
 const first=await query(scan('TEST123',"'"+alert+"'",true));
 assert.equal(first[0].boxes,1);
 await fail(scan('TEST123',"'"+alert+"'",true),/cargo_parcel_duplicate/);
 const second=await query(scan('TEST345'));assert.equal(second[0].boxes,2);
 assert.equal((await query('select * from cargo_parcels')).length,2);
 const log=await query("select * from staff_activity_log where action='cargo.scan_review' order by id");
 assert.equal(log.length,2);assert.equal(log[0].staff_id,staff);assert.equal(JSON.parse(log[0].details).registered,'GC-240');
 assert.equal(JSON.parse(log[0].details).overrode_registration,true);
 assert.equal(JSON.parse(log[1].details).session,session);
 await exec("reset role;revoke insert on staff_activity_log from service_role; set role service_role");
 await fail(scan('TEST456'),/permission denied/);
 assert.equal((await query('select * from cargo_parcels')).length,2);
 await exec('reset role;grant insert on staff_activity_log to service_role');
 console.log('✓ Atomic receive, append-only decision, owner change, duplicate, invalid staff, failed audit rollback and restricted RPC grants');
 const ctx={read,exec,query,migr,fail,sid,staff,staff2,load,c1,c2,session,alert,uid,uid2,assert,db}
 for (const f of ['finance','owner','customer','documents','whatsapp','assurance','ops-health','finance-review','inventory','trips','activity','push','payments','gateways','management-report']) await (await import('./'+f+'.mjs')).default(ctx);
 if(process.argv.includes('--scale')) await (await import('./management-scale.mjs')).default(ctx);
}catch(e){console.error(e.code,e.message,e.detail,e.where,e.position,e.stack?.split('\n').slice(0,5));process.exitCode=1;}finally{await db.close()}
