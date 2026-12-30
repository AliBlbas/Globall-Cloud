import { tripAction } from './trips.ts'
import { attach,preview,PhotoError } from './evidence.ts'
import { scheduled } from './safety.ts'
// The browser supplies a business action, never a table, an actor or a role.
type Row = Record<string, any>
type Db = any
type User = { id: string; role: string; branch: string; directory?: string; confirmedPhone?: string }
const origins = ['https://globallcloud.com','https://globall-cloud.pages.dev']
const money = new Set(['super_admin','admin','finance','accountant'])
const managers = new Set(['super_admin','admin'])
const expenseWriters = new Set([...managers,'accountant'])
const warehouses = new Set([...managers,'operations','warehouse','warehouse_uae','warehouse_china','warehouse_erbil'])
const locations = ['dubai','china','usa']
const catalogColumns = 'id,origin_key,destination_key,transport_mode,product_type,unit,amount,currency,transit_min_days,transit_max_days,effective_from,effective_to,is_active,updated_at'
const transitColumns = 'kind,id,code,origin,mode,status,eta_day,reason,estimated,days_left'
const customerActions = new Set(['catalog','quote','push_status','push_consent','wa_status','wa_consent','financial_document','my_activity','give_rating','arrivals','cases','case_count','case_thread','new_case','case_reply'])
class Fault extends Error { constructor(public status:number, message:string) { super(message) } }
function guard(allowed:unknown) { if (!allowed) throw new Fault(403,'forbidden') }
function reject():never { throw new Fault(400,'invalid') }
function number(value:unknown,positive=false) {
  if ((typeof value!=='string' && typeof value!=='number') || !/^[0-9]{1,14}(?:\.[0-9]{1,6})?$/.test(String(value))) reject()
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0 || (positive && !n)) reject()
  return n
}
function id(value:unknown) {
  if (typeof value!=='string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value)) reject()
  return value
}
function day(value:unknown) {
  if (typeof value!=='string' || !/^(?:19|20|21)\d{2}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0,10)!==value) reject()
  return value
}
function text(value:unknown,max:number) {
  if (typeof value!=='string' || value.trim().length>max || /[\x00-\x08\x0b-\x1f\u202a-\u202e]/u.test(value)) reject()
  return value.trim()
}
export function result(r:Row) {
  if (!r.error) return r.data
  const m=String(r.error.message||'')
  if (r.error.code==='23505' || m==='gc_conflict') throw new Fault(409,'conflict')
  if (m==='gc_duplicate_receipt') throw new Fault(409,'duplicate_receipt')
  if (m==='gc_rate_limit') throw new Fault(429,'rate_limit')
  if (m==='gc_forbidden') throw new Fault(403,'forbidden')
  if (['gc_on_hold','gc_pickup_only','gc_choice_changed','gc_receipt_required','gc_receipt_mismatch','gc_load_closed','gc_reason_required','gc_already_closed','gc_invalid','gc_period_locked','gc_missing_checks','gc_not_in_stock','gc_count_closed','gc_blocked'].includes(m)) throw new Fault(409,m.slice(3))
  if (['23514','23503','22003','22P02'].includes(r.error.code)) reject()
  throw new Fault(503,'unavailable')
}
const today = () => new Date(Date.now()+10800000).toISOString().slice(0,10)
const otherRoles = ['delivery','driver','customer_service','support','staff','viewer','sales','operator']
async function verify(db:Db,req:Request,action:string):Promise<User> {
  const bearer = /^Bearer ([a-zA-Z0-9._-]+)$/i.exec(req.headers.get('authorization')||'')
  if (!bearer) throw new Fault(401,'unauthorized')
  const auth=await db.auth.getUser(bearer[1])
  const u=auth?.data?.user
  if (!u?.id || u.is_anonymous || auth.error) throw new Fault(401,'unauthorized')
  // Only trust claims after Auth has verified the exact token.
  if ((u.factors||[]).some((factor:Row)=>factor.status==='verified')) {
    try {
      const b=bearer[1].split('.')[1].replace(/-/g,'+').replace(/_/g,'/')
      const claims=JSON.parse(atob(b))
      guard(claims.aal==='aal2' && claims.sub===u.id)
    } catch { throw new Fault(403,'mfa_required') }
  }
  const staff=result(await db.from('staff').select('id,role,branch,is_active').eq('id',u.id).maybeSingle())
  if (staff) {
    guard(staff.is_active===true && (money.has(staff.role)||warehouses.has(staff.role)||otherRoles.includes(staff.role)))
    return {id:u.id,role:staff.role,branch:String(staff.branch||'all').toLowerCase()}
  }
  guard(customerActions.has(action))
  const customer=result(await db.from('customer_directory').select('id,is_active').eq('auth_user_id',u.id).maybeSingle())
  guard(customer?.is_active===true)
  return {id:u.id,role:'customer',branch:'',directory:customer.id,
    confirmedPhone:u.phone_confirmed_at&&u.phone?u.phone:undefined}
}
function scopedBranches(who: User) {
  if (managers.has(who.role) || who.role==='warehouse_erbil') return null
  if (who.role==='warehouse_uae') return ['dubai']
  if (who.role==='warehouse_china') return ['china']
  if (['all','erbil','hawler'].includes(who.branch)) return null
  const place = who.branch==='uae'?'dubai':who.branch
  guard(locations.includes(place))
  return [place]
}
export function published(row:Row,d:string) {
  const origin=String(row.origin_key||'').toLowerCase(), mode=String(row.transport_mode||'').toLowerCase()
  const route = (['china'].includes(origin) && ['air','sea'].includes(mode)) ||
    (['dubai','uae'].includes(origin) && ['land','air'].includes(mode)) || (['usa','us'].includes(origin) && mode==='air')
  const unit=String(row.unit||'').toLowerCase()
  return route && String(row.destination_key).toLowerCase()==='erbil' && row.is_active===true && !!row.product_type &&
    row.currency==='USD' && Number(row.amount)>0 && (mode==='sea' ? ['cbm','meter','per cbm'].includes(unit) : unit==='kg') &&
    (!row.effective_from || row.effective_from<=d) && (!row.effective_to || row.effective_to>=d)
}
async function quote(db:Db,input:Row) {
  const amount=number(input.quantity,true)
  if (amount>100000) reject()
  const row=result(await db.from('pricing_rates').select(catalogColumns+',rate_key').eq('id',id(input.rate_id)).maybeSingle())
  if (!row || !row.rate_key || !published(row,today())) throw new Fault(409,'rate_changed')
  const byVolume=String(row.transport_mode).toLowerCase()==='sea'
  const calc=await db.rpc('calculate_logistics_price',{
    p_origin_key:row.origin_key,p_destination_key:'erbil',p_transport_mode:row.transport_mode,
    p_product_type:row.product_type,p_rate_key:row.rate_key,
    p_weight_kg:byVolume?null:amount,p_volume_cbm:byVolume?amount:null,
  })
  const v=calc.data
  if (calc.error||!v?.ok||v.rate_key!==row.rate_key||Number(v.rate_usd)!==Number(row.amount)||
      ![v.usd,v.iqd,v.rate_usd,v.exchange_rate].every(x=>typeof x==='number' && Number.isFinite(x) && x>=0)) {
    throw new Fault(409,'rate_changed')
  }
  return {rate_id:row.id,usd:v.usd,iqd:v.iqd,unit:byVolume?'cbm':'kg',rate:v.rate_usd,
    minimum:v.minimum_applied===true,exchange:v.exchange_rate,quantity:amount,checked_at:new Date().toISOString()}
}
async function pageOf(query:any,input:Row,size=50) {
  const page=number(input.page??0)
  if (!Number.isInteger(page)||page>10000) reject()
  const data=result(await query.range(page*size,page*size+size))
  return {rows:data.slice(0,size),more:data.length>size,page}
}
async function cash(db:Db,d:string,actor:string) {
  const [rows,unassigned,history,cutoff,dayReview]=await Promise.all([
    db.rpc('gc_cash_snapshot',{p_day:d}),
    db.from('ledger_cash_entries').select('id',{head:true,count:'exact'}).is('branch',null),
    db.from('gc_cash_counts').select('id,branch,currency,counted,expected,difference,revision,note,created_at,staff:staff(full_name)')
      .eq('business_day',d).order('created_at',{ascending:false}).limit(100),
    db.rpc('gc_cash_lock_day'),
    db.rpc('gc_day_review_v1',{p_actor:actor,p_day:d,p_key:null,p_version:null}),
  ])
  result(unassigned)
  return {day:d,review:result(dayReview),cutoff:result(cutoff),rows:result(rows),unassigned:unassigned.count,history:result(history)}
}
async function loadCosts(db:Db,loadId:string,write:boolean) {
  const [load,extra,company,waiting]=await Promise.all([
    db.from('gc_cargo_margins').select('*').eq('id',loadId).maybeSingle(),
    db.from('gc_load_expenses').select('id,company_cost_id,description,amount,currency,units_per_usd,usd,created_at')
      .eq('load_id',loadId).order('created_at',{ascending:false}).limit(200),
    write ? db.from('company_cost_entries').select('id,category,description,amount,currency,occurred_at,gc_load_expenses(id)')
      .is('gc_load_expenses',null).gt('amount',0).order('occurred_at',{ascending:false}).limit(100) : {data:[]},
    db.from('gc_finance_requests').select('id,cost_id,amount,currency,description,created_at,gc_finance_decisions(id)')
      .eq('load_id',loadId).is('gc_finance_decisions',null).order('created_at',{ascending:false}).limit(200),
  ])
  const row=result(load)
  if (!row) throw new Fault(404,'not_found')
  const pending=result(waiting).map(({gc_finance_decisions:_,...x}:Row)=>x)
  const linked=new Set(pending.map((x:Row)=>x.cost_id))
  return {load:row,pending,expenses:result(extra),available:result(company).filter((x:Row)=>!linked.has(x.id)).map(({gc_load_expenses:_,...x}:Row)=>x),write:write&&row.status!=='closed'}
}
async function warehouse(db:Db,who:User,input:Row) {
  guard(warehouses.has(who.role))
  const branches=scopedBranches(who)
  let q=db.from('gc_warehouse_flags').select('kind,load_id,code,origin,item_id,gc_code,tracking,expected,actual,days')
  if (branches) q=q.in('origin',branches)
  return pageOf(q.order('kind').order('days',{ascending:false,nullsFirst:false}).order('code').order('item_id').order('tracking'),input)
}
async function scanHistory(db:Db,who:User,input:Row) {
  guard(managers.has(who.role))
  const out=await pageOf(db.from('staff_activity_log').select('id,staff_name,created_at,details')
    .eq('action','cargo.scan_review').order('created_at',{ascending:false}).order('id',{ascending:false}),input)
  out.rows=out.rows.map((r:Row)=>{
    let x:Row={}
    try { x=JSON.parse(r.details) || {} } catch { /* other clients' old entries */ }
    return {staff:r.staff_name,at:r.created_at,tracking:x.tracking,codes:Array.isArray(x.codes)?x.codes.slice(0,8):[],
      reason:x.reason,assigned:x.assigned,selected:x.selected,registered:x.registered,override:x.overrode_registration===true}
  })
  return out
}

const caseStatus=['opened','reviewing','needs_info','resolved','closed']
function customer(who:User) {
  return who.role==='customer' && !!who.directory
}
function caseQuery(db:Db,who:User) {
  const own=customer(who)
  guard(own || managers.has(who.role))
  const select='id,case_no,source,item_id,reference,kind,status,revision,created_at,updated_at'
  const q=db.from('gc_cases').select(own?select:select+',customer:customer_directory(gc_code)')
  return own?q.eq('customer_id',who.directory).eq('customer_user_id',who.id):q
}
async function lists(db:Db,who:User,input:Row) {
  let q=caseQuery(db,who)
  if (input.status) {
    if (input.status==='active') q=q.in('status',['opened','reviewing','needs_info'])
    else if (caseStatus.includes(input.status)) q=q.eq('status',input.status)
    else reject()
  }
  if (input.search) {
    const term=text(input.search,45).replace(/[^a-zA-Z0-9 -]/g,'').trim()
    if (!term) reject()
    q=q.or('case_no.ilike.*'+term+'*,reference.ilike.*'+term+'*')
  }
  return pageOf(q.order('updated_at',{ascending:false}).order('id'),input,25)
}
async function caseThread(db:Db,who:User,input:Row) {
  const record=result(await caseQuery(db,who).eq('id',id(input.id)).maybeSingle())
  if (!record) throw new Fault(404,'not_found')
  const updates=await pageOf(db.from('gc_case_changes').select('sender,status,revision,message,created_at')
    .eq('case_id',record.id).lte('revision',record.revision).order('revision',{ascending:false}),input,40)
  return {record,...updates,rows:updates.rows.reverse()}
}
async function saveCase(db:Db,who:User,action:string,input:Row) {
  const opening=action==='new_case',staff=action==='case_update'
  guard(staff?managers.has(who.role):customer(who))
  if (opening && (!['shipment','cargo','prealert','unlisted'].includes(input.source) || !['missing','damaged','short'].includes(input.kind))) reject()
  if (!opening && !(staff?['reviewing','needs_info','resolved']:['reply','closed']).includes(input.status)) reject()
  const key=id(input.key), message=text(input.message,1500)
  const version=opening?0:number(input.revision)
  if (message.length<(opening?5:1) || !Number.isSafeInteger(version) || version>2147483646 || (!opening && version<1)) reject()
  const record=result(await db.rpc('gc_case_write',{
    p_actor:who.id,p_customer:staff?null:who.directory,p_key:key,p_case:opening?null:id(input.id),
    p_revision:version,p_source:opening?input.source:null,p_item:opening && input.source!=='unlisted'?id(input.item_id):null,
    p_reference:opening && input.source==='unlisted'?text(input.reference,60):null,p_kind:opening?input.kind:null,
    p_status:opening?'opened':input.status,p_message:message,
  }))
  if (!record) throw new Fault(503,'unavailable')
  return {saved:key,id:record}
}
// A missing or stale worker heartbeat can never enable a new subscription.
async function channelHealth(db:Db){
  try{
    const row=result(await db.from('gc_wa_health').select('checked_at,provider,template,webhook,enabled,healthy')
      .eq('singleton',true).maybeSingle())
    if(!row)return {ready:false}
    const age=Date.now()-Date.parse(row.checked_at)
    const fresh=age>=-30000 && age<600000
    const flags={provider:row.provider===true,template:row.template===true,webhook:row.webhook===true,
      enabled:row.enabled===true,healthy:row.healthy===true}
    return {checked_at:row.checked_at,...flags,fresh,ready:fresh&&Object.values(flags).every(Boolean)}
  }catch{return {ready:false}}
}
export async function dispatch(db:Db,who:User,action:string,input:Row):Promise<Row> {
  switch (action) {
    case 'iraq_log':
    case 'iraq_proof':
    case 'iraq_event':
    case 'erbil_attention':
    case 'erbil_board':
    case 'erbil_choice':
    case 'erbil_request': {
      guard(managers.has(who.role)||(['warehouse_erbil','operations','warehouse'].includes(who.role)
        && ['all','hawler','erbil'].includes(who.branch)))
      if(action==='iraq_log'){
        const skip=input.skip??0
        if(!Number.isSafeInteger(skip)||skip<0||skip>1000000)reject()
        return result(await db.rpc('gc_iraq_log_v1',{p_actor:who.id,p_find:text(input.find??'',100),p_skip:skip}))
      }
      if(action==='iraq_proof'){
        const key=id(input.key),request=id(input.request)
        const link=result(await db.rpc('gc_iraq_proof_v1',{p_actor:who.id,p_key:key,p_request:request}))
        if(!['delivery','returned'].includes(link?.purpose))throw new Fault(403,'forbidden')
        return preview(db,key,request,link.purpose)
      }
      if(action==='iraq_event'){
        const kind=input.kind, send=kind==='send',key=id(input.key),request=id(input.request)
        if(!['send','delivered','returned'].includes(kind)||input.confirmed!==true||
          typeof input.photo!=='string'||!input.photo.length||input.photo.length>1400000||
          typeof input.version!=='string'||!/^[a-f0-9]{64}$/.test(input.version))reject()
        const code=input.pin==null?null:text(input.pin,8)
        if(code!==null&&(kind!=='delivered'||!/^\d{8}$/.test(code)))reject()
        const tracking=send?text(input.tracking,64).toUpperCase():null
        const carrier=send?text(input.carrier,80):null
        const note=send?null:text(input.note,120)
        if(send?(!tracking||!/^[A-Z0-9][A-Z0-9._/-]{2,63}$/.test(tracking)||!carrier||carrier.length<2)
          :(!note||note.length<2))reject()
        if(/[\u0000-\u001F\u007F]/.test(carrier||note||''))reject()
        const args={p_actor:who.id,p_key:key,p_request:request,p_shipment:send?null:id(input.shipment),p_action:kind,
          p_version:input.version,p_carrier:carrier,p_tracking:tracking,p_note:note,
          p_pin_item:code?id(input.item):null,p_pin:code}
        const first=result(await db.rpc('gc_iraq_event_v1',{...args,p_commit:false}))
        if(first?.replayed&&first.saved===key)return first
        if(!first?.ready)throw new Fault(409,'choice_changed')
        await attach(db,who.id,key,request,kind==='returned'?'returned':'delivery',input.photo)
        const saved=result(await db.rpc('gc_iraq_event_v1',{...args,p_commit:true}))
        if(saved?.mismatch)throw new Fault(409,'receipt_mismatch')
        if(saved?.saved!==key)throw new Fault(503,'unavailable')
        return saved
      }
      if(action==='erbil_attention')return result(await db.rpc('gc_erbil_attention_v1',{p_actor:who.id}))
      if(action==='erbil_board'){
        const tab=input.tab??'all',skip=input.skip??0,days=input.days??0
        if(!['all','waiting','pickup','forward','hold','next','review','unsent','carrier','returned'].includes(tab)||![0,3,7,14].includes(days)||
          !Number.isSafeInteger(skip)||skip<0||skip>1000000)reject()
        return result(await db.rpc('gc_erbil_board_v2',{p_actor:who.id,p_tab:tab,p_skip:skip,p_days:days,
          p_find:text(input.find??'',100),p_city:text(input.city??'',42)}))
      }
      const save=action==='erbil_request'
      if(save&&(!input.value||typeof input.value!=='object'||Array.isArray(input.value)||
        !['office','phone','whatsapp'].includes(input.value.source)||input.value.confirmed!==true))reject()
      return result(await db.rpc('gc_erbil_choice_v2',{p_user:null,p_customer:null,p_actor:who.id,
        p_item:id(input.item),p_key:save?id(input.key):null,p_value:save?input.value:null}))
    }
    case 'trips':
    case 'trip_plan':
    case 'trip_event':
    case 'trip_proof':
      return await tripAction(db,who,action,input,{guard,reject,id,day,text,number,result})
    case 'push_status':
    case 'push_consent': {
      guard(customer(who))
      const mode=action==='push_status'?'get':input.enable===true?'enable':input.enable===false?'disable':''
      if(!mode)reject()
      if(mode==='enable'&&(input.consent!=='device-v1'||!['ckb','ar','en'].includes(input.language)))reject()
      const endpoint=input.endpoint==null?null:text(input.endpoint,1800)
      if((mode==='enable'&&!endpoint)||(endpoint&&!/^https:\/\/[^\s#\\]+$/.test(endpoint)))reject()
      const settings=result(await db.rpc('gc_push_preferences',{
        p_actor:who.id,p_customer:who.directory,p_action:mode,p_key:mode==='get'?null:id(input.key),
        p_address:endpoint,p_language:mode==='enable'?input.language:null,p_signer:mode==='enable'?text(input.signer,87):null
      }))
      if(!settings||!Array.isArray(settings.devices))throw new Fault(503,'unavailable')
      return {settings}
    }
    case 'wa_status':
    case 'wa_consent': {
      guard(customer(who))
      const mode=action==='wa_status'?'get':input.enable===false?'disable':input.enable===true?'enable':''
      if(!mode)reject()
      const channel=await channelHealth(db)
      if(mode==='enable'){
        if(!channel.ready)throw new Fault(503,'unavailable')
        if(input.consent!=='stages-v1'||!['ckb','ar','en'].includes(input.language)||
           typeof input.digits!=='string'||!/^\d{4}$/.test(input.digits))reject()
      }
      const settings=result(await db.rpc('gc_wa_settings',{
        p_actor:who.id,p_customer:who.directory,p_action:mode,p_prior:mode==='disable'?id(input.prior):null,
        p_locale:mode==='enable'?input.language:null,p_digits:mode==='enable'?input.digits:null,p_verified:who.confirmedPhone||null,
      }))
      if(!settings||!Array.isArray(settings.history))throw new Fault(503,'unavailable')
      return {ready:channel.ready,settings}
    }
    case 'my_activity': {
      guard(customer(who))
      const tab=input.tab??'all',page=number(input.page??0)
      if (!['all','money','cases','parcels','ratings'].includes(tab)||!Number.isInteger(page)||page>10000) reject()
      if ((input.source!=null)!==(input.item!=null)||(input.source!=null&&
          (!['shipment','cargo','prealert'].includes(input.source)||tab==='money'))) reject()
      return result(await db.rpc('gc_customer_activity',{p_actor:who.id,p_customer:who.directory,p_tab:tab,
        p_page:page,p_source:input.source??null,p_item:input.item==null?null:id(input.item)}))
    }
    case 'give_rating': {
      guard(customer(who))
      const score=number(input.score,true)
      if (!Number.isInteger(score)||score>5||!['shipment','cargo'].includes(input.source)) reject()
      return {saved:result(await db.rpc('gc_give_rating',{p_actor:who.id,p_customer:who.directory,p_key:id(input.key),
        p_source:input.source,p_item:id(input.item),p_score:score,p_comment:text(input.comment??'',600)}))}
    }
    case 'rating_queue':
    case 'review_rating': {
      guard(managers.has(who.role)||['support','customer_service'].includes(who.role))
      if(action==='review_rating'){
        const note=text(input.note,300)
        if(note.length<3)reject()
        return {saved:result(await db.rpc('gc_review_rating',{p_actor:who.id,p_key:id(input.key),p_rating:id(input.rating),p_note:note}))}
      }
      const page=number(input.page??0),view=input.view??'open'
      if (!['all','low','open'].includes(view)||!Number.isInteger(page)||page>10000) reject()
      return result(await db.rpc('gc_rating_queue',{p_actor:who.id,p_view:view,p_page:page}))
    }
    case 'financial_document': {
      guard(customer(who))
      if (!['invoice','receipt','cargo_receipt','statement'].includes(input.kind)) reject()
      if (input.kind==='statement' && input.id!=null) reject()
      const recordId=input.kind==='statement'?null:id(input.id)
      const document=result(await db.rpc('gc_finance_document',{
        p_actor:who.id,p_customer:who.directory,p_kind:input.kind,p_id:recordId,
      }))
      if (document?.type!==input.kind || !document.record || (recordId && document.record.id!==recordId))
        throw new Fault(503,'unavailable')
      return {document}
    }
    case 'arrivals': {
      guard(customer(who))
      const q=db.from('gc_customer_targets').select('source,item_id,eta_day,days_left,estimated,reason')
        .eq('customer_id',who.directory).eq('customer_user_id',who.id).in('source',['shipment','cargo'])
        .order('created_at',{ascending:false}).order('item_id').order('source')
      return {...await pageOf(q,input,300),today:today()}
    }
    case 'case_count': {
      const own=customer(who)
      guard(own || managers.has(who.role))
      const q=db.from('gc_cases').select('id',{count:'exact',head:true})
      const summary=await (own?q.eq('customer_id',who.directory).eq('customer_user_id',who.id).in('status',['needs_info','resolved']):
        q.in('status',['opened','reviewing']))
      result(summary)
      if (!Number.isSafeInteger(summary.count)) throw new Fault(503,'unavailable')
      return {count:summary.count}
    }
    case 'cases':return lists(db,who,input)
    case 'case_thread':return caseThread(db,who,input)
    case 'new_case':
    case 'case_reply':
    case 'case_update':return saveCase(db,who,action,input)
    case 'catalog': {
      const d=today()
      const rows=result(await db.from('pricing_rates').select(catalogColumns).eq('is_active',true)
        .order('origin_key').order('transport_mode').order('product_type').limit(1000))
      return {as_of:d,rates:rows.filter((row:Row)=>published(row,d)).map((r:Row)=>({
        id:r.id,origin:r.origin_key.toLowerCase(),mode:r.transport_mode.toLowerCase(),product:r.product_type,unit:r.transport_mode.toLowerCase()==='sea'?'cbm':'kg',
        usd:r.amount,min_days:r.transit_min_days,max_days:r.transit_max_days,updated_at:r.updated_at,
      }))}
    }
    case 'quote': return quote(db,input)
    case 'assurance': {
      guard(who.role==='super_admin')
      const summary=result(await db.rpc('gc_staff_assurance',{p_actor:who.id}))
      if(!Array.isArray(summary?.staff)) throw new Fault(503,'unavailable')
      const [domain,backup]=await Promise.all([scheduled('production-domain-watch.yml'),scheduled('backup.yml')])
      return {...summary,domain,backup}
    }
    case 'management_report': {
      guard(who.role==='super_admin')
      const date=day(input.day)
      if (!['day','month','year'].includes(input.period)||date>today()) reject()
      const report=result(await db.rpc('gc_management_report',{p_actor:who.id,p_period:input.period,p_day:date}))
      if (report?.period!==input.period || report.day!==date || !report.totals?.through) throw new Fault(503,'unavailable')
      return {report}
    }
    case 'owner': {
      guard(who.role==='super_admin')
      const [snapshot,channel]=await Promise.all([db.rpc('gc_owner_snapshot',{p_actor:who.id}),channelHealth(db)])
      return {...result(snapshot),whatsapp:channel}
    }
    case 'warehouse_count': {
      guard(warehouses.has(who.role))
      const branches=scopedBranches(who)
      let q=db.from('gc_warehouse_flags').select('kind',{head:true,count:'exact'})
      if (branches) q=q.in('origin',branches)
      const summary=await q
      result(summary)
      if (!Number.isSafeInteger(summary.count)) throw new Fault(503,'unavailable')
      return {count:summary.count}
    }
    case 'warehouse': return warehouse(db,who,input)
    case 'reviews': return scanHistory(db,who,input)
    case 'transit': {
      guard(managers.has(who.role))
      let q=db.from('gc_transit_board').select(transitColumns)
      if (input.kind) q=q.eq('kind',input.kind==='load'?'load':'shipment')
      if (input.id) q=q.eq('id',id(input.id))
      if (input.search) q=q.ilike('code','%'+text(input.search,45).replace(/[%_\\]/g,'')+'%')
      return pageOf(q.order('days_left',{nullsFirst:false}).order('code').order('id'),input)
    }
    case 'set_transit': {
      guard(managers.has(who.role))
      if (!['load','shipment'].includes(input.kind)) reject()
      const key=id(input.id)
      return {saved:result(await db.rpc('gc_set_transit',{p_actor:who.id,p_id:id(input.key),
        p_load:input.kind==='load'?key:null,p_shipment:input.kind==='shipment'?key:null,
        p_day:input.day?day(input.day):null,p_reason:input.reason?text(input.reason,20):null}))}
    }
    case 'stock': {
      guard(warehouses.has(who.role))
      const p_page=number(input.page??0),p_days=number(input.days??30,true)
      if (!Number.isInteger(p_page)||p_page>100000||!Number.isInteger(p_days)||p_days>3650) reject()
      return result(await db.rpc('gc_stock_board',{p_actor:who.id,p_depot:input.depot?text(input.depot,10):null,
        p_kind:text(input.kind||'carrier',10),p_tab:text(input.tab||'stock',15),p_page,p_days,
        p_bin:text(input.bin||'',30),p_match:text(input.match||'',60),
        p_session:input.session?id(input.session):null,p_unit:input.parcel?id(input.parcel):null}))
    }
    case 'stock_event': {
      guard(warehouses.has(who.role))
      const p_id=id(input.key),p_parcel=id(input.parcel),p_kind=text(input.kind,12),p_depot=text(input.depot,10)
      const p_reason=text(input.reason||'',300),p_bin=text(input.bin||'',30)
      if(!['damage','move','hold','resolved'].includes(p_kind)||p_kind!=='move'&&p_reason.length<3||
        p_kind==='move'&&!/^[A-Z0-9][A-Z0-9./_-]{0,29}$/i.test(p_bin))reject()
      const p_move=input.move?id(input.move):null,p_condition=input.condition?id(input.condition):null
      let p_photo=null
      if(p_kind==='damage'){
        const authorized=result(await db.rpc('gc_stock_board',{p_actor:who.id,p_depot,p_kind:'carrier',p_tab:'unit',
          p_match:'',p_bin:'',p_days:30,p_session:null,p_unit:p_parcel,p_page:0}))
        guard(authorized?.meta?.parcel_id===p_parcel&&authorized.meta.depot===p_depot)
        if(authorized.meta.condition_id!==p_id&&(authorized.meta.movement_id!==p_move||authorized.meta.condition_id!==p_condition))
          throw new Fault(409,'conflict')
        p_photo=await attach(db,who.id,p_id,p_parcel,'damage',input.photo)
      } else if (input.photo) reject()
      return {saved:result(await db.rpc('gc_stock_write',{p_actor:who.id,p_id,p_parcel,p_kind,p_depot,p_move,p_condition,p_bin,p_reason,p_photo}))}
    }
    case 'stock_photo': {
      guard(warehouses.has(who.role))
      const depots=result(await db.rpc('gc_depots',{p_actor:who.id}))
      const row=result(await db.from('gc_stock_events').select('id,parcel_id,photo,depot')
        .eq('id',id(input.event)).in('depot',depots).eq('kind','damage').maybeSingle())
      guard(row?.photo&&row.photo===row.id&&depots.includes(row.depot))
      return preview(db,row.photo,row.parcel_id,'damage')
    }
    case 'stocktake': {
      guard(warehouses.has(who.role))
      const event=text(input.event,10),key=id(input.key)
      if(!['begin','scan','finish'].includes(event))reject()
      const code=event==='scan'?text(input.tracking,60).toUpperCase():null
      if(event==='scan'&&!/^[A-Z0-9][A-Z0-9./_-]{3,59}$/.test(code||''))reject()
      const total=event==='finish'?number(input.total):null
      if(total!=null&&(!Number.isInteger(total)||total>2147483647))reject()
      return result(await db.rpc('gc_stocktake_action',{p_actor:who.id,p_key:key,p_action:event,
        p_depot:text(input.depot,10),p_id:event==='begin'?key:id(input.session),
        p_kind:event==='begin'?text(input.kind,10):null,p_bin:event==='begin'?text(input.bin||'',30):null,
        p_tracking:code,p_reason:event==='finish'?text(input.reason||'',300):null,p_total:total}))
    }
    case 'carrier_cash_board': {
      guard(money.has(who.role))
      const tab=text(input.tab??'all',12),page=input.page??0
      if(!['all','due','unpriced','transit','partial','settled','review','returned'].includes(tab)||
        !Number.isInteger(page)||page<0||page>100000)reject()
      return result(await db.rpc('gc_carrier_cash_board_v1',{
        p_actor:who.id,p_shipment:input.shipment==null?null:id(input.shipment),p_tab:tab,
        p_find:text(input.find??'',80),p_carrier:text(input.carrier??'',80)||null,p_page:page
      }))
    }
    case 'carrier_cash_event': {
      guard(expenseWriters.has(who.role))
      const kind=text(input.kind,10),delivery=text(input.delivery,10),revision=input.revision
      const undo=kind==='void'
      if(undo)guard(managers.has(who.role))
      // Merchandise only, in whole Iraqi dinars. No client-supplied fee,
      // balance or exchange-rate calculation is part of the journal.
      if(input.confirmed!==true||!['expected','received','void'].includes(kind)||
        !['carrier','delivered','review','returned'].includes(delivery)||
        !Number.isInteger(revision)||revision<0||revision>2147483646||
        Object.keys(input).some(k=>!['key','shipment','revision','delivery','kind','iqd','reference','reverses','confirmed'].includes(k))||
        (undo?input.iqd!=null:input.reverses!=null||!Number.isSafeInteger(input.iqd)||input.iqd<1||input.iqd>9999999999))reject()
      const raw=text(input.reference,80).replace(/[٠-٩۰-۹]/g,d=>String(d.charCodeAt(0)&15))
      // A receipt copied on a phone can include direction marks or narrow
      // spaces. Keep a single identifier across keyboard layouts and retries.
      const reference=kind==='received'
        ?raw.replace(/[\u061c\u200b-\u200f\u2060\ufeff]/g,'').replace(/\p{Zs}/gu,' ').trim()
        :raw
      if(reference.length<(undo?6:2)||/[\x00-\x1f\x7f\u2066-\u2069]/.test(reference))reject()
      return result(await db.rpc('gc_carrier_cash_event_v1',{
        p_actor:who.id,p_key:id(input.key),p_shipment:id(input.shipment),p_revision:revision,p_delivery:delivery,
        p_kind:kind,p_iqd:undo?null:input.iqd,p_reference:reference,p_reverses:undo?id(input.reverses):null
      }))
    }
    case 'finance_review': {
      guard(money.has(who.role))
      const tab=text(input.tab||'pending',16),page=number(input.page??0)
      if (!['pending','history','reconcile','gaps','month','margins','loans','company'].includes(tab) ||
          !Number.isInteger(page) || page>10000) reject()
      return result(await db.rpc('gc_finance_review',{p_actor:who.id,p_tab:tab,p_page:page,
        p_day:tab==='month'||tab==='margins'?day(input.day):null}))
    }
    case 'propose_cash':
    case 'propose_company': {
      guard(money.has(who.role))
      const cash=action==='propose_cash'
      const currency=text(input.currency,3), amount=number(input.amount,true)
      const evidence=text(input.evidence,300),branch=text(input.branch,10)
      if (evidence.length<4 || !['USD','IQD','AED','CNY'].includes(currency) ||
          !(cash?['hawler','dubai']:['hawler','dubai','china','usa']).includes(branch) ||
          Number(amount.toFixed(currency==='IQD'?0:2))!==amount || !Number.isSafeInteger(Math.round(amount*100))) reject()
      const fingerprint=cash?text(input.version,32):null
      if (cash&&!/^[0-9a-f]{32}$/.test(fingerprint||'')) reject()
      return {saved:result(await db.rpc('gc_submit_review',{p_actor:who.id,p_key:id(input.key),
        p_kind:cash?'reconcile':'company',p_cash:cash?id(input.cash_id):null,p_load:null,p_cost:null,
        p_day:cash?null:day(input.day),p_branch:branch,p_description:cash?null:text(input.description,180),p_amount:amount,
        p_currency:currency,p_units:cash?number(input.units,true):null,p_evidence:evidence,p_version:fingerprint}))}
    }
    case 'decide_finance': {
      guard(managers.has(who.role))
      const reason=text(input.reason,300)
      if (typeof input.approve!=='boolean'||reason.length<4||input.confirm!==true) reject()
      return {saved:result(await db.rpc('gc_decide_review',{p_actor:who.id,p_key:id(input.key),p_request:id(input.request_id),
        p_approve:input.approve,p_reason:reason}))}
    }
    case 'cash_period': {
      guard(who.role==='super_admin')
      const d=day(input.day),reason=text(input.reason,300),version=text(input.version,32)
      if (input.confirm!==true||input.month!==d.slice(0,7)||reason.length<4||!/^[0-9a-f]{32}$/.test(version)||
          !['lock','reopen'].includes(input.change)) reject()
      return {saved:result(await db.rpc('gc_change_cash_lock',{p_actor:who.id,p_key:id(input.key),p_day:d,
        p_reopens:input.change==='reopen'?id(input.reopens):null,p_version:version,p_reason:reason}))}
    }
    case 'cash': guard(money.has(who.role)); return cash(db,input.day?day(input.day):today(),who.id)
    case 'sign_day': {
      guard(managers.has(who.role))
      const stamp=text(input.version,64)
      if(input.confirm!==true || !/^[0-9a-f]{64}$/.test(stamp))reject()
      return result(await db.rpc('gc_day_review_v1',{p_actor:who.id,p_day:day(input.day),p_key:id(input.key),p_version:stamp}))
    }
    case 'close_cash': {
      guard(money.has(who.role))
      const d=day(input.day)
      const key=result(await db.rpc('gc_close_cash',{p_actor:who.id,p_id:id(input.key),p_day:d,
        p_branch:text(input.branch,10),p_currency:text(input.currency,3),p_counted:number(input.counted),
        p_version:text(input.version,32),p_revision:number(input.revision),p_note:text(input.note||'',400)}))
      return {saved:key}
    }
    case 'aging': {
      guard(money.has(who.role))
      let q=db.from('gc_debt_aging').select('source,account,label,gc_code,currency,total,current_due,under30,days30,days60,days90,undated,due7,due15,due30,reminder,oldest_days')
      if(input.reminder!=null){
        if(![7,15,30].includes(input.reminder))reject()
        q=q.eq('reminder',input.reminder)
      }
      if (input.period) {
        if (!['current_due','under30','days30','days60','days90','undated'].includes(input.period)) reject()
        q=q.gt(input.period,0)
      }
      if (input.search) {
        const term=text(input.search,60).replace(/[^\p{L}\p{N} -]/gu,'').trim()
        if (!term) reject()
        q=q.or('label.ilike.*'+term+'*,gc_code.ilike.*'+term+'*')
      }
      const [out,tallies]=await Promise.all([
        pageOf(q.order('oldest_days',{ascending:false,nullsFirst:false}).order('total',{ascending:false})
          .order('account').order('source').order('currency'),input),
        db.from('gc_due_reminders').select('reminder,currency,accounts,overdue').order('reminder',{ascending:false}).order('currency'),
      ])
      return {...out,reminders:result(tallies),rows:out.rows.map(({account:_,...row}:Row)=>row)}
    }
    case 'loads': {
      guard(money.has(who.role))
      let q=db.from('gc_cargo_margins').select('*')
      if (input.search) q=q.ilike('load_code','%'+text(input.search,40).replace(/[%_\\]/g,'')+'%')
      const [list,month]=await Promise.all([
        pageOf(q.order('closed_at',{ascending:false,nullsFirst:true}).order('load_code').order('id'),input),
        db.rpc('gc_branch_month_v1',{p_actor:who.id,p_day:input.day?day(input.day):today()}),
      ])
      return {...list,report:result(month)}
    }
    case 'expenses': {
      guard(money.has(who.role))
      return loadCosts(db,id(input.load_id),expenseWriters.has(who.role))
    }
    case 'add_expense': {
      guard(expenseWriters.has(who.role))
      const n=number(input.amount,true),currency=text(input.currency,3)
      if (!['USD','IQD','AED','CNY'].includes(currency)||Number(n.toFixed(currency==='IQD'?0:2))!==n||
          !Number.isSafeInteger(Math.round(n*100))) reject()
      const key=result(await db.rpc('gc_add_load_expense',{p_actor:who.id,p_id:id(input.key),p_load:id(input.load_id),
        p_cost:input.cost_id?id(input.cost_id):null,p_description:text(input.description,180),
        p_amount:n,p_currency:currency,p_rate:number(input.rate,true)}))
      return {saved:key,pending:true}
    }
    default: return reject()
  }
}
export async function handle(req:Request,createDb:()=>Db) {
  const origin=req.headers.get('origin')||''
  const headers={
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin',
    'Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info',
    'Access-Control-Allow-Methods':'GET,POST,OPTIONS','X-Content-Type-Options':'nosniff',
    ...(origins.includes(origin)?{'Access-Control-Allow-Origin':origin}:{}),
  }
  const response=(body:Row,status=200)=>new Response(JSON.stringify(body),{status,headers})
  try {
    if (origin && !origins.includes(origin)) throw new Fault(403,'forbidden')
    if (req.method==='OPTIONS') return new Response(null,{status:204,headers})
    if (req.method==='GET') {
      const search=new URL(req.url).search
      const action=['warehouse_count','case_count','erbil_attention'].find(key=>search==='?'+key+'=1')
      if (!action) throw new Fault(405,'method')
      const db=createDb(),who=await verify(db,req,action)
      return response({ok:true,...await dispatch(db,who,action,{})})
    }
    if (req.method!=='POST') throw new Fault(405,'method')
    if (!/^application\/json\b/i.test(req.headers.get('content-type')||'') || Number(req.headers.get('content-length'))>2812000) reject()
    const raw=await req.text()
    if (raw.length>2812000) reject()
    let payload
    try { payload=JSON.parse(raw) } catch { reject() }
    const {action,data={}}=payload||{}
    if (raw.length>12000) {
      const trip=action==='trip_event'&&['delivered','returned'].includes(data?.kind)
      const image=trip||action==='iraq_event'||(action==='stock_event'&&data?.kind==='damage')
      const photo=image&&typeof data?.photo==='string'?data.photo.length:0
      const signature=trip&&data.kind==='delivered'&&typeof data?.signature==='string'?data.signature.length:0
      if (photo>1400000||signature>1400000||raw.length-photo-signature>12000) reject()
    }
    if (!action || typeof action!=='string' || typeof data!=='object' || !data || Array.isArray(data)) reject()
    const db=createDb(), who=await verify(db,req,action)
    return response({ok:true,...await dispatch(db,who,action,data)})
  } catch (e) {
    if(e instanceof PhotoError)return response({error:e.message},e.message==='conflict'?409:e.message==='invalid_photo'?400:503)
    return e instanceof Fault?response({error:e.message},e.status):response({error:'unavailable'},503)
  }
}
