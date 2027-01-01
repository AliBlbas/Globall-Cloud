// Only in-memory fixtures. No real user login, message or provider request.
import assert from 'node:assert/strict'
import { edgeFunction, fixtures } from './harness/edge-function.mjs'

const network=[]
globalThis.fetch=async()=>{network.push('unexpected');throw Error('External requests disabled in tests')}
const roles=['super_admin','admin','finance','warehouse_uae','warehouse_china','driver']
const staff=roles.map(role=>({role,id:role,is_active:true,branch:role==='warehouse_uae'?'dubai':role==='warehouse_china'?'china':'all'}))
staff.push({role:'admin',id:'off',is_active:false,branch:'all'})
Object.assign(fixtures,{
  staff,staff_profiles:[{staff_id:'admin',locale:'ckb'}],
  finance_transactions:[{id:'tx',amount_usd:2,type:'income',created_at:'2026-01-02'}],
  shipments:[{id:'du',branch:'dubai',status:'received_origin',current_step_index:0},
    {id:'cn',branch:'china',status:'customs',current_step_index:3}],
  logistics_exceptions:[{id:'a',shipment_id:'du',status:'open'},{id:'b',shipment_id:'cn',status:'open'},
    {id:'global',shipment_id:null,status:'open'}],
  shipment_documents:[{id:'doc',customer_user_id:'client',document_status:'active',is_public:false,file_url:'https://example.invalid/test'},
    {id:'old',customer_user_id:'client',document_status:'archived'}],
  notification_outbox:[{id:'n',status:'queued'}],
  __writes:[]
})
const hub=await edgeFunction('staff-ops-hub')
assert.equal((await hub.get('?kind=profile','admin')).body.profile.settings.locale,'ckb')
const limited=await hub.get('?kind=finance','finance')
assert.equal(limited.status,200)
assert.equal(limited.body.limited,true)
assert.equal(limited.body.transactions[0].id,'tx')
for(const k of ['customers','company_costs','summary','exchange_rate_usd_iqd'])assert.equal(limited.body[k],undefined)
assert.equal((await hub.get('?kind=finance','warehouse_uae')).status,403)
assert.equal((await hub.get('?kind=profile','off')).status,403)
// The live price list kept its first columns, and four of them need a value.
fixtures.__columns={pricing_rates:Object.fromEntries([
  ...['origin','transport_type','item_category','price_usd'].map(name=>[name,true]),
  ...['id','destination','estimated_days','updated_at','rate_key','origin_key','destination_key','transport_mode','product_type',
    'unit','amount','currency','transit_min_days','transit_max_days','effective_from','effective_to','is_active','notes',
    'created_by','updated_by','created_at'].map(name=>[name,false]),
])}
fixtures.pricing_rates=[
  {product_type:'Battery',rate_key:'china_erbil_air_battery'},
  {product_type:'AirPods & Perfume',rate_key:'china_erbil_air_an_older_name'},
  {product_type:'Screen',rate_key:'china_erbil_air_screen',is_active:false},
  {product_type:'Toys',rate_key:'china_erbil_air_toys',effective_to:'2026-10-01'},
  {product_type:'Books',rate_key:'china_erbil_sea_books',transport_mode:'sea'},
  // Older rows keep the names they were first written with.
  {product_type:'Laptops',rate_key:'an_older_name',origin_key:'China',destination_key:'Erbil',transport_mode:'Air'},
  {product_type:'Clothes',rate_key:'another_older_name',origin_key:'UAE',destination_key:'ERBIL',transport_mode:'land'},
].map(row=>({origin_key:'china',destination_key:'erbil',transport_mode:'air',is_active:true,...row}))
const price=(data,role='admin')=>hub({action:'pricing_create',data:{origin_key:'china',destination_key:'erbil',
  transport_mode:'air',product_type:'Shoes',unit:'kg',amount:'3.20',transit_min_days:3,transit_max_days:5,notes:'',price_usd:'3.20',...data}},role)
const savedPrices=()=>fixtures.__writes.filter(w=>w.table==='pricing_rates').map(w=>w.v)
{
  const {status,body}=await price({})
  assert.equal(status,200,JSON.stringify(body))
  assert.equal(body.rate.id,'new-pricing_rates')
  const [row]=savedPrices()
  // Both generations of columns say the same.
  assert.deepEqual([row.origin,row.destination,row.transport_type,row.item_category,row.price_usd,row.estimated_days],
    ['china','erbil','air','Shoes',3.2,'3-5 days'])
  assert.deepEqual([row.origin_key,row.destination_key,row.transport_mode,row.product_type,row.amount,row.currency,row.unit],
    ['china','erbil','air','Shoes',3.2,'USD','kg'])
  assert.deepEqual([row.rate_key,row.is_active,row.created_by,row.effective_from],
    ['china_erbil_air_shoes',true,'admin',new Date().toISOString().slice(0,10)])
  assert.ok(fixtures.__writes.some(w=>w.table==='staff_activity_log'&&w.v.action==='pricing.create'))
}
// People write a place in their own words. The price must reach the same route.
for(const [typed,key] of [['Dubai ','dubai'],['UAE','dubai'],['دوبەی','dubai'],['چین','china'],['CHINA','china'],['ئەمریکا','usa'],['Turkey','turkey']]){
  fixtures.__writes.length=0
  assert.equal((await price({origin_key:typed,destination_key:'هەولێر'})).status,200,typed)
  assert.deepEqual([savedPrices()[0].origin_key,savedPrices()[0].destination_key],[key,'erbil'],typed)
}
// Goods named in Kurdish or Arabic need their own key as well.
{
  fixtures.__writes.length=0
  for(const product_type of ['پێڵاو','جلوبەرگ','پێڵاو'])assert.equal((await price({product_type})).status,200)
  const keys=savedPrices().map(row=>row.rate_key)
  assert.ok(keys.every(key=>/^china_erbil_air_[a-z0-9_]+$/.test(key)),keys.join())
  assert.ok(keys[0]!==keys[1]&&keys[0]===keys[2],keys.join())
}
// One price at a time for the same goods on the same route.
{
  fixtures.__writes.length=0
  for(const product_type of ['Battery',' battery','airpods &  PERFUME']){
    const again=await price({product_type})
    assert.equal(again.status,409,product_type)
    assert.match(again.body.error,/already has a price/)
  }
  assert.equal((await price({product_type:'laptops'})).status,409)
  assert.equal((await price({product_type:'clothes',origin_key:'Dubai',transport_mode:'land'})).status,409)
  assert.equal(savedPrices().length,0)
  for(const product_type of ['Screen','Toys','Books'])assert.equal((await price({product_type})).status,200,product_type+' has no price in force')
}
for(const [wrong,data] of Object.entries({
  'no place':{origin_key:' '},'no goods':{product_type:''},'no amount':{amount:''},'text':{amount:'abc'},'negative':{amount:-1},
  'too much':{amount:1e10},'transport':{transport_mode:'rocket'},'unit':{unit:'box'},'currency':{currency:'EUR'},
  'part of a day':{transit_min_days:1.5},'negative days':{transit_min_days:-1},'days the wrong way round':{transit_min_days:9},
})){
  fixtures.__writes.length=0
  const refused=await price(data)
  assert.deepEqual([refused.status,savedPrices().length],[400,0],wrong)
}
for(const role of ['finance','warehouse_uae','driver'])assert.equal((await price({},role)).status,403,role)
// What the database says stays in the server log. Staff read a sentence, not "[object Object]".
{
  const log=console.error,lines=[];console.error=(...x)=>lines.push(x.join(' '))
  fixtures.__insertErrors={pricing_rates:[{code:'23502',message:'null value in column "origin"'}]}
  const failed=await price({})
  console.error=log
  assert.equal(failed.status,500)
  assert.doesNotMatch(failed.body.error,/object|column/)
  assert.ok(lines.some(line=>line.includes('23502')))
}
delete fixtures.__columns;delete fixtures.__insertErrors;fixtures.__writes.length=0
const api=await edgeFunction('staff-production-api')
assert.equal((await api.get('?kind=profile','admin')).body.staff.role,'admin')
assert.equal((await api.get('?kind=shipments','admin')).body.items.length,2)
assert.equal((await api.get('?kind=finance','finance')).body.transactions[0].id,'tx')
assert.equal((await api.get('?kind=activity','finance')).status,403)
assert.equal((await api.get('?kind=profile','off')).status,403)
for(const role of ['warehouse_uae','warehouse_china','driver']){
  for(const kind of ['shipments','shipment','customers','activity','finance']){
    assert.equal((await api.get('?kind='+kind,role)).status,403,kind+' '+role)
  }
}
for(const action of ['fx_set','finance_create','finance_update']){
  assert.equal((await api({action,data:{}},'admin')).status,409)
}
for(const action of ['customer_create','customer_reset_password']){
  assert.equal((await api({action,data:{id:'client'}},'admin')).status,410)
}
assert.equal((await api({action:'customer_update',data:{id:'client',phone:'test'}},'admin')).status,403)
for(const action of ['shipment_update','tracking_add','warehouse_move','customer_chat_send']){
  assert.equal((await api({action,data:{}},'warehouse_uae')).status,403)
}
const tower=await edgeFunction('logistics-control-tower')
const central=await tower.get('','admin')
assert.equal(central.status,200)
assert.equal(central.body.kpis.active,2)
assert.equal(central.body.exceptions.length,3)
for(const [role,id] of [['warehouse_uae','du'],['warehouse_china','cn']]){
  const {body,status}=await tower.get('',role)
  assert.equal(status,200)
  assert.equal(body.kpis.active,1)
  assert.deepEqual(body.exceptions.map(x=>x.shipment_id),[id])
  assert.equal(body.kpis.unverified_documents,null)
  assert.equal(body.kpis.notification_queue,null)
}
const original=fixtures.shipments
fixtures.shipments=Array.from({length:51},(_,i)=>({id:'late'+i,branch:'china',eta:'2021-04-02',status:'in_transit',current_step_index:1}))
const late=await tower.get('','admin')
assert.equal(late.body.kpis.overdue,51)
assert.equal(late.body.risk_shipments.length,40)
fixtures.shipments=original
const docs=await edgeFunction('document-access')
assert.equal((await docs.get('?document_id=doc','client')).body.url,'https://example.invalid/test')
assert.equal((await docs.get('?document_id=doc','unrelated')).status,403)
assert.equal((await docs.get('?document_id=old','client')).status,404)
const registration=await edgeFunction('customer-gc-register')
assert.equal((await registration({},'client')).status,410)
const invoice=await edgeFunction('invoice-ai')
assert.equal((await invoice({},'off')).status,403)
const discord=await edgeFunction('discord-notify')
assert.equal((await discord({},'off')).status,403)
const shipments=await edgeFunction('staff-shipment-control')
assert.equal((await shipments.get('','admin')).status,405)
assert.equal((await shipments({id:'du'},'finance')).status,403)
assert.equal(network.length,0)
// These are local fixture writes, never a production request.
fixtures.shipments[0].updated_at='2026-12-20T07:00:00Z'
const child='00000000-1111-4222-a333-444444444444'
const foreign='00000000-1111-4222-a333-555555555555'
fixtures.shipment_cargo_items=[{id:child,shipment_id:'du'},{id:foreign,shipment_id:'cn'}]
const closed={id:'du',is_public:false}
for(const [actor,extra,status] of [
  ['warehouse_china', {status:'in_transit'},403],
  ['driver',{status:'delivered'},403],
  ['admin',{status:'nonsense'},400],
  ['admin',{expected_updated_at:'2025-01-01T00:00:00Z'},409],
  ['admin',{deleted_cargo_item_ids:[child]},400],
  ['admin',{cargo_items:[],deleted_cargo_item_ids:[foreign]},400],
  ['admin',{cargo_items:[],deleted_cargo_item_ids:[]},409],
  ['admin',{cargo_items:[1,2].map(()=>({id:child,item_name:'BOX',customer_gc_code:'GC-12'}))},409],
]){
  const check=await shipments({...closed,...extra},actor)
  assert.equal(check.status,status,actor+' / '+Object.keys(extra)+' / '+JSON.stringify(check.body))
  assert.equal(fixtures.__writes.length,0)
}
fixtures.shipments[0].archived_at='2026-12-21'
assert.equal((await shipments({...closed,status:'in_transit'},'admin')).status,404)
delete fixtures.shipments[0].archived_at
assert.equal(fixtures.__writes.length,0)
const moved=await shipments({...closed,status:'in_transit',expected_updated_at:fixtures.shipments[0].updated_at},'warehouse_uae')
assert.equal(moved.status,200,JSON.stringify(moved.body))
assert.equal(moved.body.shipment.status,'in_transit')
assert.equal(moved.body.shipment.current_step_index,1)
assert.ok(moved.body.shipment.step_dates.departed)
assert.equal(fixtures.__writes.filter(w=>w.table==='shipment_tracking_events' && w.v.is_public===false).length,1)
assert.deepEqual(fixtures.__writes.map(w=>w.table),['shipments','shipment_tracking_events','staff_activity_log'])
fixtures.__writes=[]
const removed=await shipments({...closed,cargo_items:[],deleted_cargo_item_ids:[child]},'admin')
assert.equal(removed.status,200,JSON.stringify(removed.body))
assert.equal(removed.body.cargo_items_deleted,1)
assert.equal(removed.body.shipment.box_count,0)
assert.deepEqual(fixtures.__writes.filter(w=>w.op==='delete').map(w=>w.table),['shipment_cargo_items'])
assert.ok(fixtures.__writes.every(w=>w.table!=='customer_notifications'))
fixtures.__writes=[]
const fx=await edgeFunction('fx-refresh')
assert.equal((await fx({},'warehouse_uae')).status,401)
assert.equal(network.length,0)
const hour=3_600_000
const timestamp=(age=0)=>new Date(Date.now()-age*hour).toISOString()
const valid={pair:'USDIQD',buy:1687.5,sell:1682.5,mid:1685,deposit:1700,withdraw:1670,updated:timestamp(185)}
let provider={...valid}
let bourse={km:{usd100:{}}}
let published=timestamp(.5),down=false
globalThis.fetch=async (url,init)=>{
  assert.ok(['https://tnfx.co/data/iqd-rate.json','https://tnfx.co/data/kurdistan-market.json'].includes(url))
  assert.equal(init.cache,'no-store')
  assert.equal(init.redirect,'error')
  assert.equal(init.credentials,'omit')
  assert.deepEqual([...new Headers(init.headers).keys()].sort(),['accept','user-agent'])
  assert.equal(init.body,undefined)
  network.push(url)
  if (down) throw new Error('network')
  if (url.endsWith('/kurdistan-market.json')) {
    if(bourse===null) return new Response('down',{status:502})
    return Response.json(bourse)
  }
  return Response.json(provider,{headers:published?{'last-modified':new Date(published).toUTCString()}:{} })
}
fixtures.__rpc=[]
const quote=await fx({apply:false},'admin')
assert.equal(quote.status,200)
assert.equal(quote.body.applied,false)
assert.equal(quote.body.rate,1687.5)
assert.equal(quote.body.sell_100,168750)
assert.equal(quote.body.buy_100,168250)
assert.equal(quote.body.source,'auto:TNFX/IQD')
assert.equal(quote.body.erbil,null)
assert.equal(quote.body.provider_updated_at,valid.updated)
assert.equal(network.length,2)
for(const invalid of [{mid:0},{sell:0},{buy:-5},{buy:168750},{buy:1682.5,sell:1687.5},{pair:'USDEUR'},{buy:'1687.5'},
    {updated:'2000'},{updated:timestamp(-5)},{mid:1687.5},{buy:1687.501},{buy:1690,sell:1400,mid:1545}]) {
  provider={...valid,...invalid}
  assert.equal((await fx({apply:true},'admin')).status,502,JSON.stringify(invalid))
}
provider=valid
published=timestamp(38)
assert.equal((await fx({apply:true},'admin')).body.error,'market_stale')
published=null
assert.equal((await fx({apply:true},'admin')).status,502)
published=timestamp(.5)
down=true
assert.equal((await fx({apply:true},'admin')).body.error,'market_unavailable')
down=false
for (const erbil of [{sell:168000,at:timestamp(25)},{sell:1680,at:timestamp(1)},{sell:168000,at:timestamp(-1)},{sell:168000,at:timestamp(),buy:168100}]){
  bourse={km:{usd100:{erbil,sulaymaniyah:{sell:169000,at:timestamp()}}}}
  assert.equal((await fx({},'admin')).body.erbil,null)
}
bourse=null
assert.equal((await fx({},'admin')).body.rate,1687.5)
bourse={km:{usd100:{erbil:{sell:168100,buy:167900,at:timestamp()}}}}
const both=(await fx({},'admin')).body
assert.equal(both.erbil.sell_100,168100)
assert.equal(both.sell_100,168750)
const id='11111111-1111-4111-8111-111111111111'
assert.equal((await fx({apply:true})).status,409)
assert.equal((await fx({apply:true,expected_rate:1682.5,expected_id:id})).status,409)
assert.equal(fixtures.__rpc.length,0)
fixtures.__rpcResults={gc_apply_usd_iqd:(v)=>({applied:true,changed:true,row:{id,source:v.p_source,rate:v.p_rate,usd_to_iqd:v.p_rate,is_active:true}})}
const result=await fx({apply:true,expected_rate:1687.5,expected_id:id,rate:1,source:'unknown'},'admin')
assert.equal(result.status,200)
assert.equal(result.body.applied,true)
assert.equal(result.body.row.rate,1687.5)
assert.equal(fixtures.__rpc.length,1)
const write=fixtures.__rpc[0]
assert.equal(write.name,'gc_apply_usd_iqd')
assert.equal(write.args.p_actor,'admin')
assert.equal(write.args.p_rate,1687.5)
assert.equal(write.args.p_erbil_sell_100,168100)
assert.equal(write.args.p_resume,true)
assert.equal(write.args.p_expected,id)
assert.equal(fixtures.__writes.length,0)
const op=await edgeFunction('operations-v4')
const save=(v,actor='admin')=>op({action:'fx_update',data:{usd_to_iqd:v,source:'auto:TNFX/IQD',expected_id:id}},actor)
assert.equal((await save(1687.5,'warehouse_uae')).status,403)
for(const v of [168750,'168750','1,687',null,'-12',0,1687.555]) assert.equal((await save(v)).status,400)
assert.equal(fixtures.__rpc.length,1)
assert.equal((await save('1687.5')).body.rate.rate,1687.5)
assert.equal(fixtures.__rpc[1].args.p_source,'manual:fixed')
assert.equal(fixtures.__rpc[1].args.p_actor,'admin')
fixtures.__rpcErrors={gc_apply_usd_iqd:{message:'FX quote changed'}}
assert.equal((await save(1680)).status,409)
assert.equal(fixtures.__writes.length,0)
// Scheduled requests carry no user identity and can never end a manual hold.
fixtures.__rpcErrors={}
fixtures.__rpcResults.verify_fx_worker_secret=args=>args.p_secret==='fixture-only'
const beforeRequest=network.length
assert.equal((await fx.worker('wrong',{apply:true})).status,401)
assert.equal(network.length,beforeRequest)
assert.equal((await fx.worker('fixture-only',{apply:false})).body.applied,false)
const automatic=await fx.worker('fixture-only',{apply:true,provider:'auto',rate:0,expected_id:id})
assert.equal(automatic.status,200)
assert.equal(automatic.body.changed,true)
assert.equal(automatic.body.row.rate,1687.5)
assert.equal(fixtures.__rpc.at(-1).name,'gc_apply_usd_iqd')
assert.equal(fixtures.__rpc.at(-1).args.p_actor,null)
assert.equal(fixtures.__rpc.at(-1).args.p_resume,false)
assert.equal(fixtures.__rpc.at(-1).args.p_expected,null)
fixtures.__rpcResults.gc_apply_usd_iqd={applied:false,changed:false,reason:'manual',row:{id,rate:1690,is_active:true,source:'manual:fixed'}}
const held=await fx.worker('fixture-only',{apply:true})
assert.equal(held.status,200)
assert.equal(held.body.applied,false)
assert.equal(held.body.reason,'manual')
assert.equal(held.body.row.rate,1690)
assert.equal(fixtures.__writes.length,0)
console.log('TNFX selling side, Erbil comparison, fresh file, manual lock, drift, role and failure checks passed.')
console.log('Nine Edge routes preserve staff profiles, limited ledger, branch scope, document ownership and registration controls with isolated local data.')
