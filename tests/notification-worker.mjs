// Exercise the deployed entrypoints with in-memory Auth, RPC and provider
// responses. The module under test has no access to the network or secrets.
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {createHmac} from 'node:crypto';
import assert from 'node:assert/strict';
const load=path=>ts.transpileModule(readFileSync('supabase/functions/'+path+'.ts','utf8').replace(/^import[^\n]+\n/gm,''),{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText;
const noSend=()=>{throw Error('Network attempted')};
const fake={SUPABASE_URL:'https://example.org',SUPABASE_SERVICE_ROLE_KEY:'fixture',
  WHATSAPP_WEBHOOK_APP_SECRET:'example',WHATSAPP_WEBHOOK_VERIFY_TOKEN:'verify'};
const mockConsole={info(){},warn(){},error(){}};
const endpoint=(name,db)=>{
  let callback;
  const Deno={env:{get:key=>fake[key]},serve:fn=>{callback=fn}};
  const imports=name==='notification-dispatch'?(load(name+'/stages')+'\n'+load(name+'/push')).replace(/\bexport /g,''):'';
  new Function('Deno','createClient','fetch','console',imports+'\n'+load(name+'/index'))(Deno,()=>db,noSend,mockConsole);
  return callback;
};
const receipts=[];
const webhook=endpoint('notification-webhook',{rpc:(name,args)=>{receipts.push({name,args});return {data:true}}});
const target='https://example.org/?provider=whatsapp';
const challenge=await webhook(new Request(target+'&hub.mode=subscribe&hub.verify_token=verify&hub.challenge=echo'));
assert.equal(await challenge.text(),'echo');
assert.equal((await webhook(new Request(target+'&hub.mode=subscribe&hub.verify_token=invalid'))).status,403);
const body=JSON.stringify({entry:[{changes:[{value:{statuses:[{id:'wa-mid',timestamp:'1797573600',status:'delivered',
  recipient_id:'PRIVATE',pricing:{detail:'PRIVATE'}},{id:'wa-mid',timestamp:'1797573601',status:'unrecognized'}]}}]}]});
const sig='sha256='+createHmac('sha256','example').update(body).digest('hex');
const post=(content,signature)=>new Request(target,{method:'POST',headers:{'x-hub-signature-256':signature},body:content});
assert.equal((await webhook(post(body+' ',sig))).status,401);
assert.equal(receipts.length,0);
assert.equal((await webhook(post(body,sig))).status,200);
assert.equal(receipts.length,1);
const [record]=receipts;
assert.equal(record.name,'record_notification_delivery_event');
assert.equal(record.args.p_provider_message_id,'wa-mid');
assert.equal(record.args.p_recipient,null);
assert.equal(record.args.p_status,'delivered');
assert.equal(JSON.stringify(record).includes('PRIVATE'),false);
const calls=[];
const db={
  rpc:(name,args)=>{
    calls.push(name);
    if(name==='verify_notification_worker_secret')return {data:args.p_secret==='worker'};
    if(name==='claim_notification_outbox_external')return {data:[
      {id:'id1',event_key:'warehouse_received:example',channel:'whatsapp'},
      {id:'id2',event_key:'gc-stage:example',channel:'whatsapp',customer_user_id:'uid'},
    ]};
    if(name==='gc_push_reserve')return {data:{rows:[]}};
    if(name==='gc_wa_prepare')return {data:{result:'deferred'}};
    throw Error('Unexpected RPC');
  },
  auth:{admin:{getUserById:async()=>({data:{user:{id:'uid'}}})}},
  from:table=>{
    const q={select:()=>q,eq:()=>q,maybeSingle:()=>({data:{location:'China'}}),
      update:patch=>{calls.push(patch.status);return q},
      upsert:patch=>{calls.push({table,...patch});return {}}};
    return q;
  }
};
const dispatch=endpoint('notification-dispatch',db);
const run=secret=>dispatch(new Request('https://example.org/worker',{method:'POST',
  headers:{'x-notification-worker-secret':secret},body:'{}'}));
assert.equal((await dispatch(new Request('https://example.org/worker'))).status,405);
assert.equal((await run('')).status,401);
assert.equal((await run('denied')).status,401);
assert.deepEqual(calls,['verify_notification_worker_secret']);
const {claimed,results}=await (await run('worker')).json();
assert.equal(calls.filter(x=>x==='gc_push_reserve').length,1);
assert.equal(claimed,2);
assert.deepEqual(results.map(i=>i.status),['cancelled','deferred']);
assert.equal(calls.find(r=>r?.table==='gc_wa_health').enabled,false);
assert.equal(calls.includes('gc_wa_refresh'),false);
console.log('✓ Signed delivery status tied to exact message, private fields stripped, worker secret required, Dubai-only receipts and inactive provider hold');
