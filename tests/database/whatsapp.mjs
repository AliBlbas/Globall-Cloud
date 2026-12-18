// Isolated consent and delivery checks. No network or provider credentials.
export default async ({exec,query,migr,fail,sid,load,c1,c2,uid,uid2,assert})=>{
 const ship=sid(150),phone='9647500000123',verified='9647511110456';
 const quote=s=>s==null?'null':"'"+String(s).replaceAll("'","''")+"'";
 const settings=({actor=uid,account=c1,action='get',prior=null,lang='ckb',digits='0123',auth=null}={})=>
   `select gc_wa_settings(${[actor,account,action,prior,lang,digits,auth].map(quote).join(',')}) as r`;
 const enable={action:'enable'};
 const get=async(req={})=>(await query(settings(req)))[0].r;
 const refresh=async()=>{
   await exec("update gc_wa_consents set last_check=null where revoked_at is null");
   return (await query('select gc_wa_refresh() as n'))[0].n;
 };
 await exec(`alter table notification_outbox add unique(event_key,channel);
   alter table customer_notification_preferences add primary key(customer_user_id);
   update customer_directory set whatsapp_phone='+964 750 000 0123' where id='${c1}';
   update customer_directory set phone='07511110456' where id='${c2}';
   insert into customer_notification_preferences(customer_user_id,whatsapp_enabled) values ('${uid}',false),('${uid2}',true);
   insert into shipments(id,directory_customer_id,status,tracking_id,origin_key) values ('${ship}','${c1}','created','XX-0123','china');
   insert into cargo_load_items(load_id,directory_customer_id,id) values ('${load}','${c1}','${sid(155)}');`);
 await migr('whatsapp_stage_consent');
 for(const role of ['authenticated','anon']){
   await exec('set role '+role);
   for(const task of [settings(),settings(enable),'select * from gc_wa_consents','select * from gc_wa_progress','select * from gc_wa_contacts',
     'select * from gc_wa_targets','select gc_wa_refresh()',`select gc_wa_prepare('${ship}',null,true)`,
     `select gc_wa_finish('${ship}','accepted','fixture')`])await fail(task,/permission denied/);
 }
 await exec('set role service_role');
 assert.equal((await get()).tail,'23');
 assert.equal((await get({actor:uid2,account:c2})).eligible,false);
 assert.equal((await get({actor:uid2,account:c2,auth:verified})).eligible,true);
 await fail(settings({actor:uid2}),/gc_forbidden/);
 await fail(settings(enable),/gc_invalid/);
 await exec(`update customer_notification_preferences set whatsapp_enabled=true where customer_user_id='${uid}'`);
 await fail(settings({...enable,digits:'0000'}),/gc_invalid/);
 await fail(settings({...enable,lang:'zz'}),/gc_invalid/);
 const {consent}=await get(enable);
 assert.ok(consent);
 await fail(settings(enable),/gc_conflict/);
 assert.equal(await refresh(),0,'no historical messages');
 await exec(`update shipments set status='received_origin' where id='${ship}'`);
 assert.equal(await refresh(),0,'no China warehouse receipt');
 await exec(`update shipments set status='in_transit' where id='${ship}';
   update cargo_load_items set erbil_arrived_at=now() where id='${sid(155)}'`);
 assert.equal(await refresh(),1,'do not announce arrival of the entire load from one line');
 assert.equal(await refresh(),0);
 const queued=async stage=>(await query(`select * from notification_outbox where payload->>'stage'='${stage}'`))[0];
 const first=await queued('transit');
 assert.equal(first.recipient,null);assert.ok(!JSON.stringify(first.payload).includes(phone));
 const claim=async id=>exec(`update notification_outbox set status='processing', attempts=attempts+1 where id='${id}'`);
 const prepare=async(id,enabled=true,auth=null)=>(await query(`select gc_wa_prepare('${id}',${quote(auth)},${enabled}) as r`))[0].r;
 const finish=async(id,res,message=null)=>(await query(`select gc_wa_finish('${id}','${res}',${quote(message)}) as r`))[0].r;
 await claim(first.id);
 assert.equal((await prepare(first.id,false)).result,'deferred');
 assert.equal((await queued('transit')).attempts,0);
 const wake=async(hm,start='22:00',end='07:00')=>(await query(`select to_char(gc_wa_wake('2026-12-18 ${hm}+03','${start}','${end}') at time zone 'Asia/Baghdad','DD HH24:MI') as t`))[0].t;
 assert.equal(await wake('21:59'),'18 21:59');
 assert.equal(await wake('22:00'),'19 07:00');
 assert.equal(await wake('01:16'),'18 07:00');
 assert.equal(await wake('07:00'),'18 07:00');
 assert.equal(await wake('12:00','12:00','14:00'),'18 14:00');
 await exec(`update customer_notification_preferences set quiet_hours_start='00:00',quiet_hours_end='00:00' where customer_user_id='${uid}'`);
 await claim(first.id);assert.equal((await prepare(first.id)).result,'deferred');
 await exec("update customer_notification_preferences set quiet_hours_start=null,quiet_hours_end=null");
 await claim(first.id);
 const payload=await prepare(first.id);
 assert.equal(payload.result,'stage');assert.equal(payload.reference,'XX-0123');assert.equal(payload.phone,phone);
 assert.equal(await finish(first.id,'retry'),'pending');
 await claim(first.id);assert.equal((await prepare(first.id)).result,'stage');
 assert.equal(await finish(first.id,'accepted','mid-1'),'sent');
 assert.equal((await get()).history[0].state,'accepted');
 await exec(`insert into notification_delivery_events(provider,provider_message_id,status) values
  ('whatsapp','mid-other','read'),('whatsapp','mid-1','sent'),('resend','mid-1','read')`);
 assert.equal((await get()).history[0].state,'sent');
 await exec(`insert into notification_delivery_events(provider,provider_message_id,status) values ('whatsapp','mid-1','read'),('whatsapp','mid-1','delivered')`);
 assert.equal((await get()).history[0].state,'read');
 assert.ok(!JSON.stringify(await get()).includes('mid-1'));
 assert.deepEqual((await get({account:c2,actor:uid2,auth:verified})).history,[]);
 await exec(`update cargo_load_items set erbil_arrived_at=now() where load_id='${load}'`);
 assert.equal(await refresh(),1);
 const erbil=(await queued('erbil')).id;
 await exec(`update cargo_load_items set delivered_at=now() where load_id='${load}'`);
 assert.equal(await refresh(),1);
 await claim(erbil);assert.equal((await prepare(erbil)).result,'cancelled');
 const delivered=(await queued('delivered')).id;
 await claim(delivered);assert.equal((await prepare(delivered)).result,'stage');
 assert.equal((await prepare(delivered)).result,'failed','ambiguous acceptance cannot replay');
 await exec(`update shipments set status='customs' where id='${ship}'`);
 assert.equal(await refresh(),1);
 const customs=(await queued('customs')).id;
 await fail(settings({action:'disable',prior:sid(165)}),/gc_conflict/);
 assert.equal((await get({action:'disable',prior:consent})).consent,null);
 await claim(customs);assert.equal((await prepare(customs)).result,'cancelled');
 await get(enable);
 await exec(`update customer_notification_preferences set whatsapp_enabled=false where customer_user_id='${uid}';
   update customer_notification_preferences set whatsapp_enabled=true where customer_user_id='${uid}'`);
 assert.equal((await get()).consent,null);
 await get(enable);
 await exec(`update customer_directory set whatsapp_phone='+9647500007777' where id='${c1}';
   update customer_directory set whatsapp_phone='${phone}' where id='${c1}'`);
 assert.equal((await get()).consent,null);
 await exec(`insert into notification_outbox(id,customer_user_id,channel,event_key,status,recipient,attempts)
   values ('${sid(166)}','${uid}','whatsapp','shipment-event:old','processing','${phone}',1),
     ('${sid(167)}','${uid}','whatsapp','warehouse_received:example','processing','${phone}',1)`);
 assert.equal((await prepare(sid(166))).result,'cancelled');
 assert.equal((await prepare(sid(167))).result,'legacy');
 await exec(`update customer_directory set whatsapp_phone='${phone}' where id='${c2}'`);
 assert.equal((await get()).eligible,false);
 await exec('reset role');
 console.log('✓ Opt-in only, baseline, recipient isolation, duplicates, quiet hours, partial cargo, old status suppression, retry fences and exact delivery history');
}
