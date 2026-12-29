// Exercise the real handler against synthetic data only. The service client
// and all mutations are in-memory. No real tokens, messages or file uploads.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import ts from 'typescript'
import {linkAssurance} from './support/assurance.mjs'

const id = n => '11111111-1111-4111-8111-'+String(n).padStart(12,'0')
const principal = id(1)
const home = id(2), away = id(3), archived = id(4)
const invoice = id(5), foreignInvoice = id(6)
let handler, actor, user, calls, authLevel, forceReplay = false
const otherPayment = {invoice_id:foreignInvoice,shipment_id:away,amount:5,transaction_type:'payment',
  created_by:principal,status:'succeeded',provider:'manual',idempotency_key:'outside-key'}
const seed = {
  shipments:[{id:home,branch:'erbil',archived_at:null},{id:away,branch:'dubai',archived_at:null},
    {id:archived,branch:'erbil',archived_at:'2020-01-01'}, {id:id(50),branch:null,archived_at:null}],
  shipment_packages:[{id:id(80),shipment_id:away,package_code:'outside'}],
  warehouse_receipts:[{id:id(23),shipment_id:away}],
  warehouse_movements:[{id:id(60),shipment_id:away,idempotency_key:'other-movement'}],
  shipment_invoices:[
    {id:foreignInvoice,shipment_id:away,invoice_number:'OTHER',bill_to_name:'outside'},
    {id:id(8),shipment_id:archived,invoice_number:'ARCHIVED'},
    {id:invoice,shipment_id:home,invoice_number:'OUR'},
    {id:id(7),shipment_id:home,invoice_number:'OUR2'},
  ],
  payment_transactions:[otherPayment],
  notification_outbox:[{id:id(10),channel:'whatsapp',created_at:'2000-01-01',status:'pending'},
    {id:id(11),channel:'in_app',created_at:new Date().toISOString(),status:'pending',payload:{private:'test'}}],
  logistics_exceptions:[{id:'34',shipment_id:away,status:'open'},{id:'35',shipment_id:home,status:'open'}],
  exchange_rates:[],
}
const client = () => ({
  auth:{getUser:async()=>({data:{user},error:null})},
  from(table){
    calls.push(['read',table])
    let rows = table==='staff' ? [actor] : seed[table] || []
    let columns='*'
    const result = () => rows.map(row=>columns==='*'?row:
      Object.fromEntries(columns.split(',').map(k=>[k,row[k]])))
    return {
      select(cols){columns=cols;return this},
      eq(k,v){rows=rows.filter(r=>r[k]===v);return this},
      is(k,v){return this.eq(k,v)},
      order(){return this},
      limit(n){rows=rows.slice(0,n);return this},
      range(start,end){rows=rows.slice(start,end+1);return this},
      in(k,values){rows=rows.filter(r=>values.includes(r[k]));return this},
      maybeSingle(){return {data:result()[0]||null,error:null}},
      then(ok){ok({data:result(),error:null})},
      update(){calls.push(['update',table]);return this},
      insert(){calls.push(['insert',table]);return this},
    }
  },
  storage:{from(t){calls.push(['storage',t]);throw Error('unexpected upload')}},
  async rpc(name,params){
    calls.push(['rpc',name,params])
    if(name==='record_payment_transaction')return {data:forceReplay?otherPayment:{
      id:id(33),invoice_id:params.p_invoice_id,shipment_id:home,created_by:params.p_actor_id,provider:params.p_provider,
      status:params.p_status,transaction_type:params.p_transaction_type,amount:params.p_amount},error:null}
    return {data:{id:params.p_shipment_id},error:null}
  }
})
globalThis.__controlClient=client
globalThis.Deno={env:{get:()=> 'fixture'},serve:f=>{handler=f}}
const source=fs.readFileSync(new URL('../supabase/functions/logistics-control-plane/index.ts',import.meta.url),'utf8')
const js=ts.transpileModule(source,{compilerOptions:{target:'ES2022',module:'ES2022'}}).outputText
const code=linkAssurance(js).replace(/import \{ createClient \} from 'npm:@supabase\/supabase-js@2';?/, 'const createClient = globalThis.__controlClient')
await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))

const role=(name,branch='erbil')=>{
  actor={id:principal,is_active:true,active:true,branch,role:name}
  user={id:principal}
  authLevel='aal1'
  forceReplay=false
}
let checks=0
const invoke=async (expected, action, data={}, race=false)=>{
  checks++
  calls=[]
  const token='fixture.'+Buffer.from(JSON.stringify({sub:principal,aal:authLevel})).toString('base64url')+'.test'
  const headers={authorization:'Bearer '+token}
  let method='POST', body, url='https://example.org/test'
  if(action.startsWith('?')){method='GET';url+=action}
  else if(action==='multipart'){
    body=new FormData()
    body.append('shipment_id',data.shipment_id||home)
    body.append('file',new Blob(['demo'],{type:'image/png'}),'sample.png')
    body.append('title','photo')
    body.append('document_type','photo')
    body.append('is_public',String(!!data.public))
  } else {
    headers['content-type']='application/json'
    body=JSON.stringify({action,role:'super_admin',branch:'all',data:{role:'super_admin',branch:'all',...data}})
  }
  const response=await handler(new Request(url,{method,headers,body}))
  assert.equal(response.status,expected,actor.role+' '+action+' '+actor.branch)
  if(expected!==200&&!race)assert.deepEqual(calls.filter(a=>a[0]!=='read'),[],action+' side effect')
  const payload=await response.json()
  if(expected!==200)assert.ok(!JSON.stringify(payload).includes(foreignInvoice))
  return payload
}
const actions=[...new Set([...source.matchAll(/(?<!\.)\baction === '(\w+)'/g)].map(m=>m[1]))]
assert.equal(actions.length,16)
const common={shipment_id:home,invoice_id:invoice,amount:5,idempotency_key:'finance-1',invoice_number:'OUR',package_code:'Box',to_hub:'erbil'}
for(const name of ['driver','customer','unknown','warehouse_usa','__proto__']){
  role(name,'all')
  for(const action of [...actions,'multipart','?kind=shipments'])await invoke(403,action,common)
}
role('staff','all')
for(const action of actions)await invoke(403,action,common)
role('warehouse_uae','all')
for(const action of ['upsert_invoice','record_payment','cancel_outbox','process_outbox','attach_package',
    'approve_quote','upsert_consolidation','resolve_exception','?kind=invoices','?kind=payments','?kind=invoice_options',
    '?kind=outbox','?kind=quotes','?kind=consolidations','?kind=documents','multipart']){
  await invoke(403,action,{...common,shipment_id:away})
}
await invoke(403,'upsert_package',common)
await invoke(403,'transition_shipment',{shipment_id:away,to_step:0,to_status:'archived'})
await invoke(200,'upsert_package',{...common,shipment_id:away})
assert.equal(calls.find(x=>x[0]==='rpc')[2].p_actor_id,principal)
role('warehouse_uae','erbil')
await invoke(403,'upsert_package',common)
role('super_admin','all')
actor.is_active=false
await invoke(403,'upsert_invoice',common)
actor.is_active=true;actor.active=false
await invoke(403,'record_payment',common)
for(const b of [null,'','unknown']){role('super_admin',b);await invoke(403,'?kind=shipments')}
role('super_admin')
user.is_anonymous=true
await invoke(401,'?kind=shipments')
assert.equal(calls.length,0)
user={id:principal,factors:[{status:'verified'}]}
await invoke(401,'record_payment',common)
assert.equal(calls.length,0)
authLevel='aal2'
for(const action of ['constructor','delete','__proto__','get_report','process_outbox','cancel_outbox','?kind=outbox',
  '?kind=quotes','?kind=consolidations','attach_package','upsert_consolidation','approve_quote'])await invoke(403,action,common)
for(const action of ['transition_shipment','upsert_package','upsert_customs','upsert_invoice','record_warehouse_movement',
  'upsert_route_leg','register_document','upload_document','multipart']){
  for(const shipment_id of [away,archived,id(50),id(99)])await invoke(403,action,{...common,shipment_id})
}
await invoke(403,'multipart',{public:true})
await invoke(403,'register_document',{shipment_id:home,file_url:'https://example.org/private-file'})
await invoke(403,'record_warehouse_movement',{shipment_id:home,package_id:id(80),to_hub:'erbil'})
await invoke(403,'record_warehouse_movement',{shipment_id:home,receipt_id:id(23),to_hub:'erbil'})
await invoke(403,'record_warehouse_movement',{shipment_id:home,idempotency_key:'other-movement',to_hub:'erbil'})
await invoke(403,'upsert_package',{...common,package_code:'outside'})
await invoke(403,'resolve_exception',{exception_id:'34',shipment_id:home})
await invoke(200,'resolve_exception',{exception_id:'35'})
await invoke(403,'?kind=events&shipment_id='+away)
await invoke(403,'?kind=payments&shipment_id='+away)
await invoke(403,'?kind=packages')
assert.deepEqual((await invoke(200,'?kind=shipments')).items.map(i=>i.id),[home])
assert.deepEqual((await invoke(200,'?kind=invoice_options')).items.map(i=>i.id),[home])
assert.deepEqual((await invoke(200,'?kind=alerts')).items.map(i=>i.shipment_id),[home])
role('accountant')
await invoke(403,'upsert_invoice',{...common,invoice_number:'other'})
const iqd={id:id(80),base_currency:'USD',quote_currency:'IQD',is_active:true,rate:1687.5,usd_to_iqd:1687.5}
seed.exchange_rates=[{...iqd,id:id(81),quote_currency:'AED',rate:3.67},{...iqd,is_active:false,rate:1505},iqd]
const options=await invoke(200,'?kind=invoice_options')
assert.equal(options.exchange_rate_usd_iqd,1687.5)
assert.equal(options.market_rate_id,iqd.id)
const suggested={...common,currency:'USD',iqd_exchange_rate:1687.5,market_rate_id:iqd.id}
await invoke(200,'upsert_invoice',suggested)
assert.equal(calls.find(x=>x[0]==='rpc')[2].p_iqd_exchange_rate,1687.5)
for (const bad of [168750,16875,3.67,1687.55555]) await invoke(400,'upsert_invoice',{...common,iqd_exchange_rate:bad})
await invoke(409,'upsert_invoice',{...suggested,market_rate_id:id(81)})
await invoke(409,'upsert_invoice',{...suggested,iqd_exchange_rate:1680})
for (const unusable of [[],[iqd,iqd],[{...iqd,usd_to_iqd:1505}]]) {
  seed.exchange_rates=unusable
  assert.equal((await invoke(200,'?kind=invoice_options')).exchange_rate_usd_iqd,null)
  await invoke(409,'upsert_invoice',suggested)
}
seed.exchange_rates=[]
await invoke(200,'upsert_invoice',{...common,iqd_exchange_rate:1687.1234})
assert.equal(calls.find(x=>x[0]==='rpc')[2].p_iqd_exchange_rate,1687.1234)
await invoke(200,'upsert_invoice',common)
assert.equal(calls.find(x=>x[0]==='rpc')[1],'upsert_shipment_invoice_template')
assert.deepEqual((await invoke(200,'?kind=invoices&limit=1')).items.map(i=>i.id),[invoice])
assert.deepEqual((await invoke(200,'?kind=invoices&limit=1&offset=1')).items.map(i=>i.id),[id(7)])
assert.deepEqual((await invoke(200,'?kind=payments')).items,[])
await invoke(403,'record_payment',{...common,invoice_id:foreignInvoice})
await invoke(403,'record_payment',{...common,shipment_id:away})
await invoke(403,'record_payment',{...common,idempotency_key:'outside-key'})
for(const bad of [{amount:-1},{amount:0},{amount:'2'},{transaction_type:'adjustment'},{provider:'gateway'},
  {idempotency_key:''},{idempotency_key:'x'.repeat(181)},{status:'reversed'}])await invoke(400,'record_payment',{...common,...bad})
for(const transaction_type of ['payment','refund']){
  const result=await invoke(200,'record_payment',{...common,transaction_type})
  assert.equal(result.item.invoice_id,invoice)
  assert.equal(result.item.created_by,principal)
  assert.equal(calls.filter(c=>c[0]==='rpc').length,1)
}
forceReplay=true
await invoke(403,'record_payment',common,true)
role('admin','all')
const q=await invoke(200,'?kind=outbox')
assert.deepEqual(q.items.map(r=>r.id),[id(11)])
assert.ok(!('payload' in q.items[0]))
await invoke(403,'cancel_outbox',{id:id(11),reason:'testing early cancellation'})
console.log('✓ '+checks+' isolated logistics checks covering '+actions.length+' actions, multipart, account roles, branch filtering, retries and payment binding')
