export default async({exec,query,migr,fail,sid,c1,c2,uid,uid2,assert})=>{
  // Only the Vault API is simulated. Address encryption uses PostgreSQL pgcrypto.
  await exec(`reset role;create schema extensions;create extension pgcrypto schema extensions;
    create schema vault; create table vault.secrets(id uuid primary key default gen_random_uuid(),decrypted_secret text);
    create view vault.decrypted_secrets as select * from vault.secrets;
    create function vault.create_secret(text,text,text) returns uuid language sql as
      $$insert into vault.secrets(decrypted_secret) values($1) returning id$$;`);
  await migr('consent_based_device_alerts');
  const pub='B'+'b'.repeat(86),material=JSON.stringify({private:'test'.repeat(40),wrap:'z'.repeat(43)});
  const endpoint='https://web.push.apple.com/'+'sample'.repeat(18);
  const q=x=>x===null?'null':"'"+String(x).replaceAll("'","''")+"'";
  const prefs=(act='get',n=940,u=uid,c=c1,url=endpoint,publicKey=pub)=>
    `select gc_push_preferences('${u}','${c}','${act}','${sid(n)}',${q(url)},'ckb',${q(publicKey)}) v`;
  const provision=`select gc_push_provision('${pub}',${q(material)}) v`,reserve='select gc_push_reserve() v';
  const call=async sql=>(await query(sql))[0].v;
  const open=r=>`select gc_push_open('${r.id}','${r.lease}') v`;
  const finish=(r,outcome)=>`select gc_push_finish('${r.id}','${r.lease}','${outcome}') v`;
  const permit=(enabled=true)=>exec(`reset role;update customer_notification_preferences set in_app_enabled=${enabled}
    where customer_user_id in ('${uid}','${uid2}');set role service_role`);
  const notice=(u=uid,k='shipment_update')=>exec(`reset role;insert into customer_notifications(customer_user_id,kind,title,body) values('${u}','${k}','Fixture','Private');set role service_role`);
  const next=async()=> (await call(reserve)).rows;
  for(const role of ['anon','authenticated']){
    await exec('set role '+role);
    for(const sql of [prefs(),reserve,provision,'select * from gc_push_ready','select * from gc_push_devices','select * from vault.decrypted_secrets'])
      await fail(sql,/permission denied/);
  }
  await exec('set role service_role');
  assert.ok((await call(reserve)).provision);
  assert.equal((await call(prefs())).ready,false);assert.equal(await call(provision),true);assert.equal(await call(provision),false);
  await permit(false);await fail(prefs('enable'),/gc_invalid/);
  await permit();await fail(prefs('enable',940,uid,c2),/gc_forbidden/);
  await fail(prefs('enable',940,uid,c1,'https://example.org/'+'a'.repeat(50)),/gc_invalid/);
  await fail(prefs('enable',940,uid,c1,endpoint,'wrong'),/gc_invalid/);
  const old=await call(prefs('enable'));assert.equal(old.devices.length,1);assert.ok(old.devices[0].local);
  assert.ok(!JSON.stringify(old).includes(endpoint)&&!JSON.stringify(old).includes('private'));
  assert.equal((await call(prefs('enable'))).devices.length,1);
  await fail(prefs('enable',941,uid2,c2),/gc_conflict/);
  await fail(prefs('disable',940,uid2,c2),/gc_forbidden/);
  await notice(uid2);await notice(uid,'quote_rejected');
  assert.equal((await next()).length,0,'no prior or unrelated messages');
  await notice();await notice();const [work]=await next();assert.ok(work);
  assert.equal((await next()).length,0);assert.equal((await call(open(work))).endpoint,endpoint);
  const quiet=enabled=>exec(`reset role;update customer_notification_preferences set quiet_hours_start=${enabled?"'00:00'":"null"},quiet_hours_end=${enabled?"'00:00'":"null"}
    where customer_user_id='${uid}';set role service_role`);
  await quiet(true);assert.equal(await call(open(work)),null);await quiet(false);
  assert.equal(await call(finish(work,'accepted')),true);assert.equal(await call(finish(work,'accepted')),false);
  const due=()=>exec(`reset role;update gc_push_devices set next_attempt=now()-interval '2 seconds';set role service_role`);
  await due();assert.equal((await next()).length,0);
  await notice();await quiet(true);assert.equal((await next()).length,0);await quiet(false);
  const [retry]=await next();assert.equal(await call(finish(retry,'retry')),true);
  assert.equal((await next()).length,0);await due();const [again]=await next();
  assert.notEqual(again.lease,retry.lease);assert.equal(await call(finish(retry,'expired')),false);
  assert.equal((await call(prefs('disable'))).devices.length,0);assert.equal(await call(open(again)),null);
  await call(prefs('enable',942));await permit(false);await permit();assert.equal((await call(prefs())).devices.length,0);
  await call(prefs('enable',943));await notice();const [gone]=await next();await call(finish(gone,'expired'));
  assert.equal((await call(prefs())).devices.length,0);
  await call(prefs('enable',944));await exec(`reset role;update customer_directory set is_active=false where id='${c1}';
    update customer_directory set is_active=true where id='${c1}';set role service_role;`);
  assert.equal((await call(prefs())).devices.length,0);
  await exec('reset role');
  assert.equal((await query('select * from gc_push_devices where address is not null')).length,0);
  console.log('✓ Opt-in per device, encrypted address, account isolation, unread baseline, leases, quiet hours, retries, expiry and immediate revocation');
}
