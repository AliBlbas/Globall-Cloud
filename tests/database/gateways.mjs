// Drive the three payment functions against the same isolated PostgreSQL
// fixtures as the settlement tests. Only Auth, HTTP and the clocked provider
// replies are simulated. No Supabase URL or merchant account is used.
import ts from 'typescript';
export default async({exec,db,read,assert,uid,uid2,c1,sid,staff2})=>{
  const inv=sid(1200),ship=sid(1201);
  await exec(`reset role;insert into shipments(id,directory_customer_id,customer_user_id,paid_amount) values ('${ship}','${c1}','${uid}',0);
    insert into shipment_invoices(id,invoice_number,shipment_id,customer_user_id,total,paid_total,currency,status) values
      ('${inv}','B01','${ship}','${uid}',20000,0,'IQD','issued');
    set role service_role;set request.jwt.claims='{"role":"service_role"}';`);
  const first=async (q,args=[])=> (await db.query(q,args)).rows[0];
  const sqlValue=async q=>(await first(q)).v;
  const sqlName=v=>{assert.match(v,/^[a-z_]+$/);return v;};
  const sqlCalls=[],merchant=[],unexpected=[];
  let person={id:uid},allow=true;
  const api={
    auth:{getUser:async token=>({data:{user:token==='invalid'?null:person}})},
    from:table=>{
      assert.ok(['customer_directory','staff','payment_sessions','shipment_invoices'].includes(table));
      const where=[],args=[],order=[];
      let columns;
      const run=async limit=>{
        const clause=order.length?' order by '+order.join(','):'';
        return (await db.query(`select ${columns} from ${table} where ${where.join(' and ')}${clause} limit ${Number(limit)}`,args)).rows;
      };
      const scope={
        select:s=>{columns=s.split(',').map(sqlName).join(',');return scope},
        eq:(k,v)=>{where.push(`${sqlName(k)}=$${args.push(v)}`);return scope},
        not:(k,op,v)=>{assert.equal(op,'is');assert.equal(v,null);where.push(sqlName(k)+' is not null');return scope},
        order:(k,{nullsFirst})=>{order.push(sqlName(k)+(nullsFirst?' nulls first':''));return scope},
        maybeSingle:async()=>({data:(await run(1))[0]||null}),limit:async n=>({data:await run(n)}),
      };
      return scope;
    },
    rpc:async(name,params)=>{
      if(name==='consume_public_message_rate_limit')return {data:allow};
      if(name==='verify_payment_reconcile_secret')return {data:params.p_secret==='worker'};
      assert.ok(['gc_checkout_begin','gc_checkout_attach','gc_gateway_result'].includes(name));
      sqlCalls.push(name);
      const keys=Object.keys(params).map((k,i)=>sqlName(k)+'=> $'+(i+1));
      try{return {data:(await first(`select to_jsonb(${name}(${keys.join(',')})) v`,Object.values(params))).v}}
      catch(error){return {error}}
    },
  };
  const keys=await crypto.subtle.generateKey({name:'RSASSA-PKCS1-v1_5',modulusLength:2048,publicExponent:new Uint8Array([1,0,1]),hash:'SHA-256'},true,['sign','verify']);
  const publicKey=Buffer.from(await crypto.subtle.exportKey('spki',keys.publicKey)).toString('base64');
  const env={SUPABASE_URL:'https://project.invalid',SUPABASE_SERVICE_ROLE_KEY:'fixture',
    QICARD_API_BASE_URL:'https://qi.invalid',QICARD_USERNAME:'fixture',QICARD_PASSWORD:'fixture',QICARD_TERMINAL_ID:'demo',
    QICARD_WEBHOOK_PUBLIC_KEY:publicKey,FIB_API_BASE_URL:'https://fib.invalid',FIB_CLIENT_ID:'demo',FIB_CLIENT_SECRET:'fixture'};
  let bank={},issue={},qiSeq=0,fibSeq=0,loginCount=0;
  const simulate=async(value,init)=>{
    const url=new URL(value);
    if(!['qi.invalid','fib.invalid'].includes(url.hostname)||url.protocol!=='https:'||init.redirect!=='error'){
      unexpected.push(url.hostname);throw Error('External access disabled');
    }
    merchant.push([url.pathname,init.method]);
    const json=d=>Response.json({...d,private:'DO_NOT_FORWARD'});
    if(url.pathname.endsWith('/token')){
      loginCount++;return json({access_token:'demo',expires_in:1});
    }
    if(url.pathname.endsWith('/cancel'))return new Response(null,{status:204});
    if(url.pathname.endsWith('/status')){
      if(bank.down)return Response.json({message:'DO_NOT_FORWARD'},{status:502});
      return json(bank);
    }
    const input=JSON.parse(init.body);
    if(url.hostname==='qi.invalid'){
      if(input.notificationUrl!=='https://project.invalid/functions/v1/payment-webhook/qicard'||input.finishPaymentUrl!=='https://globallcloud.com/#finance')unexpected.push('bad link');
      return json({requestId:input.requestId,paymentId:'q-'+(++qiSeq),formUrl:'https://qi.invalid/open',...issue});
    }
    // FIB takes the amount as a number: MonetaryValue {amount:number,currency:'IQD'} in @first-iraqi-bank/sdk 1.5.0.
    if(input.statusCallbackUrl!=='https://project.invalid/functions/v1/payment-webhook/fib'||input.monetaryValue.currency!=='IQD'||
      input.monetaryValue.amount!==1000)unexpected.push('bad FIB call');
    return json({paymentId:'f-'+(++fibSeq),qrCode:'data:image/png;base64,AQID',validUntil:new Date(Date.now()+60000).toISOString(),...issue});
  };
  const code=name=>ts.transpileModule(read('supabase/functions/'+name+'.ts').replace(/^import[^\n]*\n/gm,''),{
    compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText.replace(/\bexport /g,'');
  const handler=name=>{
    let callback;
    const shim={env:{get:key=>env[key]},serve:fn=>{callback=fn}};
    new Function('Deno','createClient','fetch',code('_shared/payment-providers')+'\n'+code('payment-'+name+'/index'))(shim,()=>api,simulate);
    return callback;
  };
  const checkout=handler('checkout'),webhook=handler('webhook'),reconcile=handler('reconcile');
  const request=async(fn,path,body,status=200,headers={})=>{
    const response=await fn(new Request('https://project.invalid/'+path,{headers:{authorization:'Bearer fixture',...headers},
      method:body===null?'GET':'POST',body:body===null?undefined:JSON.stringify(body)}));
    const content=await response.text();
    assert.equal(response.status,status,`${path}: ${content}${response.status}`);
    assert.equal(content.includes('DO_NOT_FORWARD'),false);
    assert.equal(content.includes(uid),false);
    return JSON.parse(content);
  };
  const get=(status,headers)=>request(checkout,'?invoice_id='+inv,null,status,headers);
  const newPay=(provider,key,status=200)=>request(checkout,'',{action:'create',data:{provider,amount:1000,invoice_id:inv,idempotency_key:key}},status,{'x-idempotency-key':key});
  const ask=(session_id,action='status',status)=>request(checkout,'',{action,data:{session_id}},status);
  const paid=()=>sqlValue(`select paid_total::int v from shipment_invoices where id='${inv}'`);
  const count=()=>sqlValue(`select count(*)::int v from payment_transactions where invoice_id='${inv}'`);
  const callback=(id,status=200,other={})=>request(webhook,'fib',{id,status:'PAID',...other},status);
  const worker=(status,secret='worker')=>request(reconcile,'',{},status,{'x-payment-worker-secret':secret});
  assert.deepEqual((await get()).providers,{qicard:false,fib:false});
  await newPay('fib','test-fib',503);
  await get(401,{authorization:'Bearer invalid'});
  await get(403,{origin:'https://example.invalid'});
  person={id:uid,is_anonymous:true};await get(401);
  person={id:staff2};await get(403);
  person={id:uid2};await get(404);
  person={id:uid,factors:[{status:'verified'}]};await get(403);
  await get(200,{authorization:'Bearer e30.'+Buffer.from(JSON.stringify({sub:uid,aal:'aal2'})).toString('base64url')+'.fixture'});
  person={id:uid};env.QICARD_CHECKOUT_ENABLED='true';env.FIB_CHECKOUT_ENABLED='true';
  assert.deepEqual((await get()).providers,{qicard:true,fib:true});
  await worker(401,'wrong');
  allow=false;await callback('f-1',429);allow=true;
  await callback('unknown');assert.equal(merchant.length,0);
  const qi=await newPay('qicard','trial-gateway-1'),id=qi.session.id;
  assert.equal(qi.session.checkout_url,'https://qi.invalid/open');
  assert.equal(qi.session.provider_payment_id,undefined);
  assert.equal((await newPay('qicard','trial-gateway-2')).session.id,id);
  assert.equal(qiSeq,1);
  person={id:uid2};await ask(id,'cancel',404);person={id:uid};
  const body={paymentId:'q-1',amount:1000,currency:'IQD',creationDate:'2026-12-18',status:'SUCCESS'};
  const signature=Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5',keys.privateKey,new TextEncoder().encode('q-1|1000.000|IQD|2026-12-18|SUCCESS'))).toString('base64');
  const receive=(status,content=body)=>request(webhook,'qicard',content,status,{'x-signature':signature});
  await receive(401,{...body,amount:1001});
  assert.equal(merchant.length,1);
  for(const bad of [{down:true},{status:''},{amount:1001},{amount:null},{currency:'USD'},{paymentId:'not-this'},{requestId:sid(9999)}]){
    bank={...body,...bad};await receive(503);assert.equal(await paid(),0);
  }
  bank={...body,status:'CREATED'};await receive();assert.equal(await paid(),0);
  bank={...body};await receive();await receive();assert.equal(await paid(),1000);assert.equal(await count(),1);
  assert.equal((await ask(id,'cancel')).session.status,'succeeded');
  bank={...body,status:'REFUNDED'};await receive();await receive();assert.equal(await paid(),1000);
  assert.equal(await sqlValue(`select count(*)::int v from payment_webhook_events where payment_session_id='${id}' and processing_error='review_refund'`),1);
  issue={formUrl:'javascript:void(0)'};await newPay('qicard','bad-test-url',502);issue={};
  const fib=await newPay('fib','trial-fib-1');
  assert.equal(fib.session.qr_code,'data:image/png;base64,AQID');
  assert.equal((await newPay('fib','trial-fib-2')).session.id,fib.session.id);
  assert.equal(fibSeq,1);
  bank={status:'PAID'};await callback('f-1',503);assert.equal(await paid(),1000);
  bank={status:'UNPAID'};await callback('f-1');assert.equal(await paid(),1000);
  bank={status:'PAID',monetaryValue:{amount:'1000.00',currency:'IQD'}};
  await callback('f-1');await callback('f-1');assert.equal(await paid(),2000);assert.ok(loginCount>=4);
  // A refund FIB reports as asked for goes to staff review, like a finished refund. What was paid stays paid.
  bank={status:'REFUND_REQUESTED',amount:{amount:1000,currency:'IQD'}};
  await callback('f-1');await callback('f-1');assert.equal(await paid(),2000);
  assert.equal(await sqlValue(`select count(*)::int v from payment_webhook_events where payment_session_id='${fib.session.id}' and processing_error='review_refund'`),1);
  // FIB reports a cancelled payment as DECLINED with the reason PAYMENT_CANCELLATION, never as CANCELLED.
  const cancel=await newPay('fib','trial-fib-3');
  bank={status:'DECLINED',decliningReason:'PAYMENT_CANCELLATION',declinedAt:new Date().toISOString(),amount:{amount:1000,currency:'IQD'}};
  assert.equal((await ask(cancel.session.id,'cancel')).session.status,'cancelled');
  const race=await newPay('fib','trial-fib-4');bank={status:'PAID',amount:{amount:1000,currency:'IQD'}};
  assert.equal((await ask(race.session.id,'cancel')).session.status,'succeeded');
  await newPay('fib','trial-fib-5');bank={down:true};
  assert.equal((await worker(503)).summary.errors,1);
  bank={status:'DECLINED'};assert.equal((await worker()).summary.failed,1);
  // A FIB payment left unpaid until it ends is DECLINED with the reason PAYMENT_EXPIRATION: it expired, it did not fail.
  await newPay('fib','trial-fib-expired');
  bank={status:'DECLINED',decliningReason:'PAYMENT_EXPIRATION',declinedAt:new Date().toISOString(),amount:{amount:1000,currency:'IQD'}};
  assert.equal((await worker()).summary.expired,1);
  await newPay('fib','trial-fib-6');bank={status:'PAID',amount:'1000',currency:'IQD'};
  assert.equal((await worker()).summary.succeeded,1);
  assert.equal(await paid(),4000);assert.equal(await count(),4);
  // A payment still open here that FIB already reports as paid and asked back: staff review, and no QR to pay it again.
  const askedBack=await newPay('fib','trial-fib-asked');bank={status:'REFUND_REQUESTED',amount:{amount:1000,currency:'IQD'}};
  assert.equal((await worker()).summary.review,1);
  const view=(await ask(askedBack.session.id)).session;
  assert.equal(view.status,'pending');assert.equal(view.qr_code,null);
  assert.equal(await sqlValue(`select count(*)::int v from payment_webhook_events where payment_session_id='${askedBack.session.id}' and processing_error='review_refund'`),1);
  assert.equal(await paid(),4000);assert.equal(await count(),4);
  assert.deepEqual(unexpected,[]);assert.ok(sqlCalls.includes('gc_gateway_result'));
  await exec('reset role');
  console.log('✓ In-memory checkout + signed QiCard callbacks + FIB QR and OAuth + reconciliation against real SQL, verified retries and cancellation race');
};
