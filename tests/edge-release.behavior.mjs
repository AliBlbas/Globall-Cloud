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
const fx=await edgeFunction('fx-refresh')
assert.equal((await fx({},'warehouse_uae')).status,401)
assert.equal(network.length,0)
let provider={base:'USD',quote:'IQD',rate:1666,date:'2026-01-01'}
globalThis.fetch=async url=>{
  assert.equal(url,'https://api.frankfurter.dev/v2/rate/USD/IQD?providers=CBI')
  network.push('local provider')
  return Response.json(provider)
}
const quote=await fx({apply:false},'admin')
assert.equal(quote.status,200)
assert.equal(quote.body.applied,false)
assert.equal(quote.body.rate,1666)
assert.equal(quote.body.source,'Frankfurter/CBI')
for(const invalid of [{rate:0},{rate:-5},{rate:9,quote:'AED'},{rate:9,base:'EUR'}]){
  provider=invalid
  assert.equal((await fx({apply:true},'admin')).status,502)
}
assert.equal(network.length,5)
assert.equal(fixtures.__writes.length,0)
console.log('Nine Edge routes preserve staff profiles, limited ledger, branch scope, document ownership and registration controls without writes.')
