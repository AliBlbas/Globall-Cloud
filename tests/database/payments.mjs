export default async ({read,exec,query,migr,fail,sid,staff,staff2,c1,c2,uid,uid2,assert})=>{
  await exec(read('tests/database/payments.sql'));
  await migr('verified_gateway_settlement');
  await migr('fib_refund_requested_review');
  const inv=sid(1101),second=sid(1102),shipment=sid(1103),other=sid(1104),key='trial-payment-1';
  await exec(`insert into shipments(id,directory_customer_id,customer_user_id,paid_amount) values
    ('${shipment}','${c1}','${uid}',0),('${other}','${c2}','${uid2}',0);
    insert into shipment_invoices(id,invoice_number,shipment_id,customer_user_id,total,paid_total,currency,status) values
    ('${inv}','A01','${shipment}','${uid}',11000,0,'IQD','issued'),
    ('${second}','A02','${other}','${uid2}',2000,0,'IQD','issued');
    insert into shopping_orders(shipment_id,status) values('${shipment}','pending_payment');
    set request.jwt.claims='{"role":"service_role"}';`);
  const first=async sql=>(await query(sql))[0];
  const call=async sql=>(await first(sql)).v;
  const begin=(who=uid,bill=inv,provider='qicard',amount=10000,k=key)=>
    `select gc_checkout_begin('${who}','${bill}','${provider}',${amount},'${k}') v`;
  const attach=(s,who=uid,id='qi-token',request=s,failed=false,provider='qicard',until='null')=>
    `select (gc_checkout_attach('${who}','${s}','${provider}','${id}','${request}','CREATED',${provider==='qicard'?"'https://example.invalid/pay',null,null":"null,'QR','FIB'"},${until},${failed})).status v`;
  const result=(s,{provider='qicard',id='qi-token',src='webhook',code='SUCCESS',amount=10000,ccy="'IQD'",event='a'.repeat(64),signed=true}={})=>
    `select (gc_gateway_result('${s}','${provider}','${id}','${src}','${code}',${amount},${ccy},'${event}',${signed})).status v`;
  for(const role of ['anon','authenticated']){
    await exec('set role '+role);
    for(const sql of [begin(),attach(inv),result(inv)])await fail(sql,/permission denied/);
  }
  await exec("set role service_role;set request.jwt.claims='{\"role\":\"authenticated\"}'");
  await fail(begin(),/gc_forbidden/);
  await exec("set request.jwt.claims='{\"role\":\"service_role\"}'");
  await fail("update payment_sessions set status='succeeded'",/permission denied/);
  await fail("insert into payment_webhook_events(provider,event_key) values('fib','fake')",/permission denied/);
  await fail(begin(uid2),/gc_forbidden/);
  await fail(begin(staff2),/gc_forbidden/);
  for(const n of [11000.01,2.015,-1,0])await fail(begin(uid,inv,'qicard',n),/gc_invalid/);
  const created=await call(begin()),s=created.session.id;
  assert.equal(created.fresh,true);
  assert.equal((await call(begin())).fresh,false);
  assert.equal((await call(begin(uid,inv,'qicard',10000,'second-tab'))).session.id,s);
  await fail(begin(uid2,second,'qicard',1000),/gc_conflict/);
  await fail(begin(staff),/gc_conflict/);
  await fail(begin(uid,inv,'fib'),/gc_pending_checkout/);
  await fail(attach(s,uid2),/gc_forbidden/);
  await fail(attach(s,uid,'qi-token','foreign-id'),/gc_invalid/);
  assert.equal(await call(attach(s)),'pending');
  await fail(attach(s),/gc_conflict/);
  await fail(result(s,{signed:false}),/gc_invalid/);
  await fail(result(s,{id:'different'}),/gc_conflict/);
  await fail(result(s,{event:'invalid'}),/gc_invalid/);
  for(const a of [{amount:9999},{ccy:"'USD'"},{ccy:'null'},{amount:null}])
    await fail(result(s,a),/gc_mismatch/);
  assert.equal(await call(result(s,{code:'CREATED',amount:null,ccy:'null'})),'pending');
  assert.equal(await call(`select count(*)::int v from payment_transactions where invoice_id='${inv}'`),0);
  // A cash settlement racing the callback must roll back the callback record too.
  await exec(`reset role;update shipment_invoices set paid_total=5000 where id='${inv}';set role service_role`);
  await fail(result(s),/gc_conflict/);
  await exec(`reset role;update shipment_invoices set paid_total=0 where id='${inv}';set role service_role`);
  assert.equal(await call(result(s)),'succeeded');
  assert.equal(await call(result(s)),'succeeded');
  assert.equal(await call(result(s,{src:'reconcile'})),'succeeded');
  assert.equal(await call(result(s,{src:'cancel',code:'CANCELLED'})),'succeeded');
  assert.equal(await call(result(s,{code:'PARTIALLY_REFUNDED',amount:2000})),'succeeded');
  assert.equal(await call(result(s,{code:'PARTIALLY_REFUNDED',src:'status'})),'succeeded');
  assert.equal(await call("select count(*)::int v from payment_webhook_events where processing_error='review_refund'"),1);
  assert.equal(await call(`select count(*)::int v from payment_transactions where invoice_id='${inv}'`),1);
  assert.equal(await call(`select count(*)::int v from shipment_financial_ledger where shipment_id='${shipment}'`),1);
  assert.equal(await call(`select paid_total::int v from shipment_invoices where id='${inv}'`),10000);
  assert.equal(await call(`select paid_amount::int v from shipments where id='${shipment}'`),10000);
  assert.equal(await call(`select status v from shopping_orders where shipment_id='${shipment}'`),'pending_payment');
  // FIB QR only, declined, local expiration, cancellation and later success.
  const fib=async k=>(await call(begin(uid,inv,'fib',1000,k))).session.id;
  const broken=await fib('fib-retry');
  assert.equal(await call(attach(broken,uid,'none',broken,true,'fib')),'failed');
  assert.equal(await fib('fib-retry'),broken);
  for(const [code,state] of [['DECLINED','failed'],['CANCELED','cancelled'],['UNPAID','expired'],['PAID','succeeded']]){
    const id='fib-'+code,f=await fib('fib-trial-'+code);
    assert.equal(await call(attach(f,uid,id,f,false,'fib',code==='UNPAID'?"now()-interval '2 minutes'":'null')),'pending');
    assert.equal(await fib('another-key-'+code),f);
    const r=result(f,{id,provider:'fib',code,src:state==='cancelled'?'cancel':'reconcile',amount:1000,signed:false});
    assert.equal(await call(r),state);
    assert.equal(await call(r),state);
  }
  // FIB reports a refund asked for on a paid payment as REFUND_REQUESTED (@first-iraqi-bank/sdk 1.5.0).
  // Like a finished refund it goes to staff review once, and the payment stays paid.
  const paidFib=await call("select id v from payment_sessions where provider_payment_id='fib-PAID'");
  const asked=result(paidFib,{id:'fib-PAID',provider:'fib',code:'REFUND_REQUESTED',src:'reconcile',amount:1000,signed:false});
  assert.equal(await call(asked),'succeeded');
  assert.equal(await call(asked),'succeeded');
  assert.equal(await call(`select count(*)::int v from payment_webhook_events where payment_session_id='${paidFib}' and processing_error='review_refund'`),1);
  assert.equal(await call(`select status v from shipment_invoices where id='${inv}'`),'paid');
  assert.equal(await call(`select count(*)::int v from payment_transactions where invoice_id='${inv}'`),2);
  assert.equal(await call(`select status v from shopping_orders where shipment_id='${shipment}'`),'paid');
  await fail(begin(uid,inv,'fib',1,'after-paid'),/gc_invalid/);
  await exec('reset role');
  console.log('✓ Gateway transactions on isolated invoices, access, duplicate tabs, QR reuse, verified callbacks, refund review, concurrent cash, ledger, expiry and retries');
};
