import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

type Json = Record<string, unknown>
const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const FINANCE_ROLES = new Set(['super_admin','admin','accountant','finance'])
const FINANCE_TYPES = new Set(['income','expense','customer_payment','customer_charge','refund','adjustment'])
const PRICING_ROLES = new Set(['super_admin','admin','accountant'])
const PROFILE_ROLES = new Set(['super_admin','admin','accountant','finance','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','delivery','driver'])
const cors=(req:Request)=>({
  'Access-Control-Allow-Origin':ORIGINS.has(req.headers.get('origin')||'')?req.headers.get('origin')!:'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers':'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods':'GET,POST,OPTIONS',
  'Cache-Control':'no-store','Vary':'Origin'
})
const json=(req:Request,b:unknown,status=200)=>new Response(JSON.stringify(b),{status,headers:{'Content-Type':'application/json; charset=utf-8',...cors(req)}})
const txt=(v:unknown)=>{const s=String(v??'').trim();return s||null}
const num=(v:unknown)=>{if(v===null||v===undefined||v==='')return null;const n=Number(v);return Number.isFinite(n)?n:null}
const gc=(v:unknown)=>{const s=txt(v);if(!s)return null;const n=s.normalize('NFKC').toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,'');return /^GC-[A-Z0-9-]{2,30}$/.test(n)?n:null}
async function actor(req:Request){
  const url=Deno.env.get('SUPABASE_URL')||''
  const anon=Deno.env.get('SUPABASE_ANON_KEY')||Deno.env.get('SUPABASE_PUBLISHABLE_KEY')||''
  const service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||Deno.env.get('SUPABASE_SECRET_KEY')||''
  const auth=req.headers.get('Authorization')||''
  if(!url||!anon||!service||!/^Bearer\s+/i.test(auth))throw new Error('Unauthorized')
  const authClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false},global:{headers:{Authorization:auth}}})
  const {data,error}=await assuredUser(req, authClient.auth.getUser());if(error||!data.user)throw new Error('Unauthorized')
  const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}})
  const {data:staff,error:staffError}=await admin.from('staff').select('id,full_name,role,branch,is_active,email').eq('id',data.user.id).maybeSingle()
  if(staffError)throw staffError
  if(!staff?.is_active)throw new Error('Forbidden')
  const role=String(staff.role||'')
  if(!PROFILE_ROLES.has(role))throw new Error('Forbidden')
  return {admin,user:data.user,staff,role}
}
async function audit(admin:any,staff:any,action:string,targetId:string|null,details:Json|null=null){
  await admin.from('staff_activity_log').insert({staff_id:staff.id,staff_name:staff.full_name,action,target_id:targetId,details:details?JSON.stringify(details):null})
}
async function profileUpdate(a:any,data:Json){
  const fullName=txt(data.full_name)
  const {data:staff,error:staffErr}=await a.admin.from('staff').update({full_name:fullName||a.staff.full_name,updated_at:new Date().toISOString()}).eq('id',a.staff.id).select('id,full_name,role,branch,is_active,email,updated_at').single()
  if(staffErr)throw staffErr
  const profilePatch:any={}
  for(const k of ['job_title','phone','locale','timezone']){const value=txt(data[k]);if(value!==null)profilePatch[k]=value}
  if(Object.keys(profilePatch).length){profilePatch.updated_at=new Date().toISOString();const r=await a.admin.from('staff_profiles').upsert({staff_id:a.staff.id,...profilePatch},{onConflict:'staff_id'});if(r.error)throw r.error}
  await audit(a.admin,a.staff,'profile.update',a.staff.id,{fields:Object.keys(profilePatch).concat(fullName?'full_name':[])})
  return {staff}
}
async function pricingCreate(a:any,data:Json){
  if(!PRICING_ROLES.has(a.role))throw new Error('Admin permission required')
  const origin=txt(data.origin_key),destination=txt(data.destination_key),mode=txt(data.transport_mode),product=txt(data.product_type),unit=txt(data.unit)||'kg'
  const amount=num(data.amount)
  if(!origin||!destination||!mode||!product||amount===null||amount<0)throw new Error('Invalid pricing data')
  const rateKey=txt(data.rate_key)||`${mode}_${origin}_${destination}_${product}`.toLowerCase().replace(/[^a-z0-9]+/g,'_')
  const payload={rate_key:rateKey,origin_key:origin,destination_key:destination,transport_mode:mode,product_type:product,unit,currency:txt(data.currency)||'USD',amount,transit_min_days:num(data.transit_min_days),transit_max_days:num(data.transit_max_days),effective_from:txt(data.effective_from)||new Date().toISOString().slice(0,10),is_active:data.is_active!==false,notes:txt(data.notes),markup_percent:num(data.markup_percent)||0,created_by:a.staff.id,updated_by:a.staff.id}
  const {data:row,error}=await a.admin.from('pricing_rates').insert(payload).select('*').single();if(error)throw error
  await audit(a.admin,a.staff,'pricing.create',row.id,{rate_key:rateKey,amount})
  return {rate:row}
}

async function notifyCustomerFinance(a:any, transaction:any, eventType:'created'|'updated') {
  const type=String(transaction?.type || '');
  if (!['customer_charge','customer_payment','refund','adjustment'].includes(type)) return {status:'not_customer_facing'};
  const code=gc(transaction?.gc_code);
  if (!code) return {status:'missing_gc_code'};
  try {
    let lookup=await a.admin.from('customer_directory').select('id,auth_user_id,name,is_active,preferred_language,gc_code,code').eq('gc_code',code).maybeSingle();
    if (lookup.error) throw lookup.error;
    if (!lookup.data) {
      lookup=await a.admin.from('customer_directory').select('id,auth_user_id,name,is_active,preferred_language,gc_code,code').eq('code',code).maybeSingle();
      if (lookup.error) throw lookup.error;
    }
    const customer=lookup.data;
    if (!customer || customer.is_active!==true || !customer.auth_user_id) return {status:customer?'customer_login_not_linked_or_inactive':'gc_customer_not_found'};
    const language=String(customer.preferred_language||'ckb').toLowerCase();
    const english:Record<string,[string,string]>={
      customer_charge:['New customer charge','A new customer charge has been recorded on your account.'],
      customer_payment:['Customer payment recorded','A customer payment has been recorded on your account.'],
      refund:['Refund recorded','A refund has been recorded on your account.'],
      adjustment:['Account balance updated','A customer-account adjustment has been recorded.']
    };
    const arabic:Record<string,[string,string]>={
      customer_charge:['تم تسجيل مبلغ مستحق جديد','تم تسجيل مبلغ مستحق جديد على حسابك.'],
      customer_payment:['تم تسجيل دفعة','تم تسجيل دفعة على حسابك.'],
      refund:['تم تسجيل استرداد','تم تسجيل استرداد على حسابك.'],
      adjustment:['تم تحديث رصيد الحساب','تم تسجيل تعديل على حسابك.']
    };
    const kurdish:Record<string,[string,string]>={
      customer_charge:['قەرزی نوێ تۆمار کرا','بڕێکی نوێ لەسەر هەژماری کڕیاری تۆ تۆمار کرا.'],
      customer_payment:['پارەدان تۆمار کرا','پارەدانێک لە هەژماری کڕیاری تۆ تۆمار کرا.'],
      refund:['گەڕاندنەوەی پارە تۆمار کرا','گەڕاندنەوەیەک لە هەژماری کڕیاری تۆ تۆمار کرا.'],
      adjustment:['باڵانسی هەژمار نوێکرایەوە','ڕێکخستنێک لە باڵانسی هەژماری تۆ تۆمار کرا.']
    };
    const copy=(language.startsWith('en')?english:language.startsWith('ar')?arabic:kurdish)[type]||kurdish[type];
    const amount=Number(transaction.amount_usd||0);
    const body=copy[1]+' · '+amount.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})+' USD';
    const eventKey='finance:'+String(transaction.id)+':'+eventType+':'+type+':'+amount.toFixed(2);
    const saved=await a.admin.from('customer_notifications').upsert({
      customer_user_id:customer.auth_user_id,shipment_id:null,kind:'customer_finance_'+type,
      title:copy[0],body,action_url:'/#payments',event_key:eventKey
    },{onConflict:'customer_user_id,event_key',ignoreDuplicates:true});
    if(saved.error)throw saved.error;
    return {status:'queued',customer_id:customer.id};
  } catch(error) {
    console.warn('Customer finance notification could not be saved:',error instanceof Error?error.message:String(error));
    return {status:'warning',warning:error instanceof Error?error.message:String(error)};
  }
}

async function getFinance(a:any){
  if(!FINANCE_ROLES.has(a.role)) throw new Error('Finance permission required')
  const [txQ,shipQ,customerQ,costEntryQ,legacyCostQ,fxQ]=await Promise.all([
    a.admin.from('finance_transactions').select('id,type,gc_code,amount_usd,reference,note,created_at').order('created_at',{ascending:false}).limit(5000),
    a.admin.from('shipments').select('id,customer_gc_code,directory_customer_id,total_amount,paid_amount,currency,status,created_at,archived_at').order('created_at',{ascending:false}).limit(5000),
    a.admin.from('customer_directory').select('id,code,gc_code,name,phone,is_active').order('created_at',{ascending:false}).limit(5000),
    a.admin.from('company_cost_entries').select('id,category,description,amount,currency,branch,route_key,occurred_at,created_at').order('occurred_at',{ascending:false}).limit(5000),
    a.admin.from('company_costs').select('id,description,amount_iqd,origin_key,dest_key,branch,occurred_at,created_at').order('occurred_at',{ascending:false}).limit(5000),
    a.admin.from('exchange_rates').select('rate,usd_to_iqd,is_active,created_at').order('created_at',{ascending:false}).limit(20)
  ])
  for(const q of [txQ,shipQ,customerQ]) if(q.error) throw q.error
  const tx=txQ.data||[], shipments=(shipQ.data||[]).filter((x:any)=>!x.archived_at), customers=customerQ.data||[]
  const fx=Number((fxQ.data||[]).find((x:any)=>x.is_active)?.rate||(fxQ.data||[])[0]?.rate||(fxQ.data||[])[0]?.usd_to_iqd||0)
  const costs:any[]=[]
  if(!costEntryQ.error) for(const x of costEntryQ.data||[]) costs.push({...x,source:'company_cost_entries'})
  if(!legacyCostQ.error) for(const x of legacyCostQ.data||[]) costs.push({id:x.id,category:'legacy_operating_cost',description:x.description,amount:Number(x.amount_iqd||0),currency:'IQD',branch:x.branch,route_key:x.origin_key&&x.dest_key?`${x.origin_key} → ${x.dest_key}`:null,occurred_at:x.occurred_at,created_at:x.created_at,source:'company_costs'})
  const byType=(types:string[])=>tx.filter((x:any)=>types.includes(String(x.type||'').toLowerCase())).reduce((n:number,x:any)=>n+Number(x.amount_usd||0),0)
  const revenue=shipments.reduce((n:number,x:any)=>n+Number(x.total_amount||0),0)
  const collected=shipments.reduce((n:number,x:any)=>n+Number(x.paid_amount||0),0)
  const outstanding=Math.max(0,revenue-collected)
  const otherIncome=byType(['income'])
  const manualExpense=byType(['expense','cost','out'])
  const customerLedger=byType(['customer_charge','customer_payment','refund','adjustment'])
  const costsByCurrency:any={}
  for(const c of costs){const cur=String(c.currency||'USD').toUpperCase();costsByCurrency[cur]=(costsByCurrency[cur]||0)+Number(c.amount||0)}
  const operatingCostUsd=Number(costsByCurrency.USD||0)+(fx>0?Number(costsByCurrency.IQD||0)/fx:0)
  const profit=revenue+otherIncome-manualExpense-operatingCostUsd
  const balances=new Map<string,any>()
  for(const c of customers){const code=String(c.gc_code||c.code||'').toUpperCase();if(code)balances.set(code,{gc_code:code,name:c.name||'—',phone:c.phone||'',is_active:c.is_active!==false,shipment_count:0,shipment_total:0,shipment_paid:0,shipment_outstanding:0,ledger_delta:0,account_balance:0})}
  for(const x of shipments){const code=String(x.customer_gc_code||'').toUpperCase();if(!code)continue;const r=balances.get(code)||{gc_code:code,name:'—',phone:'',is_active:true,shipment_count:0,shipment_total:0,shipment_paid:0,shipment_outstanding:0,ledger_delta:0,account_balance:0};r.shipment_count++;r.shipment_total+=Number(x.total_amount||0);r.shipment_paid+=Number(x.paid_amount||0);r.shipment_outstanding+=Math.max(0,Number(x.total_amount||0)-Number(x.paid_amount||0));balances.set(code,r)}
  for(const x of tx){const code=String(x.gc_code||'').toUpperCase();if(!code)continue;const r=balances.get(code)||{gc_code:code,name:'—',phone:'',is_active:true,shipment_count:0,shipment_total:0,shipment_paid:0,shipment_outstanding:0,ledger_delta:0,account_balance:0};const type=String(x.type||'').toLowerCase();const amount=Number(x.amount_usd||0);if(type==='customer_charge')r.ledger_delta+=amount;else if(type==='customer_payment'||type==='refund')r.ledger_delta-=amount;else if(type==='adjustment')r.ledger_delta+=amount;balances.set(code,r)}
  const customer_balances=[...balances.values()].map((r:any)=>({...r,account_balance:Number(Math.max(0,r.shipment_outstanding+r.ledger_delta).toFixed(2)),ledger_delta:Number(r.ledger_delta.toFixed(2)),shipment_total:Number(r.shipment_total.toFixed(2)),shipment_paid:Number(r.shipment_paid.toFixed(2)),shipment_outstanding:Number(r.shipment_outstanding.toFixed(2))})).sort((a:any,b:any)=>b.account_balance-a.account_balance)
  return {kind:'finance',transactions:tx,customers:customer_balances,company_costs:costs,exchange_rate_usd_iqd:fx,summary:{revenue_usd:Number(revenue.toFixed(2)),collected_usd:Number(collected.toFixed(2)),outstanding_usd:Number(outstanding.toFixed(2)),other_income_usd:Number(otherIncome.toFixed(2)),manual_expense_usd:Number(manualExpense.toFixed(2)),operating_cost_usd:Number(operatingCostUsd.toFixed(2)),profit_usd:Number(profit.toFixed(2)),customer_ledger_delta_usd:Number(customerLedger.toFixed(2)),costs_by_currency:costsByCurrency},period:'all_available_records'}
}
async function financeCreate(a:any,data:Json){
  if(!FINANCE_ROLES.has(a.role))throw new Error('Finance permission required')
  const type=txt(data.type)||'income',amount=num(data.amount_usd)
  if(!FINANCE_TYPES.has(type))throw new Error('Invalid finance type')
  if(amount===null||amount<0)throw new Error('Invalid finance amount')
  if(data.gc_code!==undefined&&txt(data.gc_code)!==null&&!gc(data.gc_code))throw new Error('Invalid GC code')
  const row={type,gc_code:gc(data.gc_code),amount_usd:amount,reference:txt(data.reference),note:txt(data.note),created_at:txt(data.created_at)||new Date().toISOString()}
  const {data:created,error}=await a.admin.from('finance_transactions').insert(row).select('*').single();if(error)throw error
  await audit(a.admin,a.staff,'finance.create',created.id,{type,amount_usd:amount,gc_code:row.gc_code,reference:row.reference,note:row.note})
  const notification=await notifyCustomerFinance(a,created,'created')
  return {transaction:created,customer_notification:notification}
}
async function financeUpdate(a:any,data:Json){
  if(!FINANCE_ROLES.has(a.role))throw new Error('Finance permission required')
  const id=txt(data.id),type=txt(data.type)||'income',amount=num(data.amount_usd)
  if(!FINANCE_TYPES.has(type))throw new Error('Invalid finance type')
  if(!id||amount===null||amount<0)throw new Error('Invalid finance data')
  const existing=await a.admin.from('finance_transactions').select('reference,note,type,gc_code,amount_usd').eq('id',id).maybeSingle();if(existing.error)throw existing.error;if(!existing.data)throw new Error('Finance transaction not found')
  const patch={type,gc_code:gc(data.gc_code),amount_usd:amount,reference:Object.prototype.hasOwnProperty.call(data,'reference')?txt(data.reference):existing.data.reference,note:Object.prototype.hasOwnProperty.call(data,'note')?txt(data.note):existing.data.note}
  const {data:updated,error}=await a.admin.from('finance_transactions').update(patch).eq('id',id).select('*').single();if(error)throw error
  await audit(a.admin,a.staff,'finance.update',id,{before:{type:existing.data.type,gc_code:existing.data.gc_code,amount_usd:existing.data.amount_usd},after:{type,amount_usd:amount,gc_code:patch.gc_code,reference:txt(data.reference),note:txt(data.note)}})
  const notification=await notifyCustomerFinance(a,updated,'updated')
  return {transaction:updated,customer_notification:notification}
}
Deno.serve(async(req:Request)=>{
  if(req.method==='OPTIONS')return new Response(null,{headers:cors(req)})
  try{
    const a=await actor(req)
    if(req.method==='GET'){
      const u=new URL(req.url);const kind=txt(u.searchParams.get('kind'))||'profile'
      if(kind==='profile'){
        const {data:profile}=await a.admin.from('staff_profiles').select('staff_id,job_title,phone,avatar_key,locale,timezone,notification_preferences,updated_at').eq('staff_id',a.staff.id).maybeSingle()
        return json(req,{profile:{...a.staff,settings:profile||null}})
      }
      if(kind==='monthly_report'){
        if(!FINANCE_ROLES.has(a.role)) return json(req,{error:'Finance permission required'},403)
        const from=txt(u.searchParams.get('from')) || new Date(new Date().getFullYear(),new Date().getMonth(),1).toISOString().slice(0,10)
        const to=txt(u.searchParams.get('to')) || new Date(new Date().getFullYear(),new Date().getMonth()+1,0).toISOString().slice(0,10)
        if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to) throw new Error('Invalid reporting period')
        const next=new Date(`${to}T00:00:00Z`); next.setUTCDate(next.getUTCDate()+1); const until=next.toISOString()
        const [shipmentsQ,financeQ]=await Promise.all([
          a.admin.from('shipments').select('id,origin_key,dest_key,transport_mode,total_amount,paid_amount,weight_kg,volume_cbm,carton_count,created_at,operational_status').gte('created_at',`${from}T00:00:00Z`).lt('created_at',until).limit(5000),
          a.admin.from('finance_transactions').select('id,type,amount_usd,created_at').gte('created_at',`${from}T00:00:00`).lt('created_at',until.replace('Z','')).limit(5000)
        ])
        if(shipmentsQ.error) throw shipmentsQ.error
        if(financeQ.error) throw financeQ.error
        const shipments=shipmentsQ.data||[], tx=financeQ.data||[]
        const sum=(rows:any[],key:string)=>rows.reduce((n,x)=>n+Number(x[key]||0),0)
        const income=tx.filter((x:any)=>['income','customer_payment','payment','customer_charge'].includes(String(x.type))).reduce((n,x)=>n+Number(x.amount_usd||0),0)
        const expense=tx.filter((x:any)=>['expense','cost'].includes(String(x.type))).reduce((n,x)=>n+Number(x.amount_usd||0),0)
        const routes=new Map<string,any>(), modes=new Map<string,any>()
        for(const x of shipments){
          const route=`${x.origin_key||'—'} → ${x.dest_key||'—'}`; const r=routes.get(route)||{route,shipments:0,weight_kg:0,volume_cbm:0,cartons:0,revenue_usd:0}; r.shipments++;r.weight_kg+=Number(x.weight_kg||0);r.volume_cbm+=Number(x.volume_cbm||0);r.cartons+=Number(x.carton_count||0);r.revenue_usd+=Number(x.total_amount||0);routes.set(route,r)
          const mode=String(x.transport_mode||'other'); const m=modes.get(mode)||{mode,shipments:0,weight_kg:0,volume_cbm:0,cartons:0};m.shipments++;m.weight_kg+=Number(x.weight_kg||0);m.volume_cbm+=Number(x.volume_cbm||0);m.cartons+=Number(x.carton_count||0);modes.set(mode,m)
        }
        return json(req,{period:{from,to},summary:{shipment_count:shipments.length,revenue_usd:sum(shipments,'total_amount'),collected_usd:sum(shipments,'paid_amount'),outstanding_usd:Math.max(0,sum(shipments,'total_amount')-sum(shipments,'paid_amount')),weight_kg:sum(shipments,'weight_kg'),volume_cbm:sum(shipments,'volume_cbm'),cartons:sum(shipments,'carton_count'),ledger_income_usd:income,ledger_expense_usd:expense,ledger_net_usd:income-expense},routes:[...routes.values()].sort((a,b)=>b.revenue_usd-a.revenue_usd),modes:[...modes.values()].sort((a,b)=>b.shipments-a.shipments),transactions:tx.length})
      }
      if(kind==='finance'){
        if(!FINANCE_ROLES.has(a.role)) return json(req,{error:'Finance permission required'},403)
        return json(req,await getFinance(a))
      }
      return json(req,{ok:true})
    }
    const body=await req.json().catch(()=>({})) as Json
    const action=txt(body.action)
    const data=(body.data||{}) as Json
    if(action==='profile_update')return json(req,await profileUpdate(a,data))
    if(action==='pricing_create')return json(req,await pricingCreate(a,data))
    if(action==='finance_create')return json(req,await financeCreate(a,data))
    if(action==='finance_update')return json(req,await financeUpdate(a,data))
    throw new Error('Unsupported action')
  }catch(e){const m=e instanceof Error?e.message:String(e);const s=/Unauthorized/i.test(m)?401:/Forbidden|permission/i.test(m)?403:/Invalid|required|Unsupported/i.test(m)?400:500;return json(req,{error:m},s)}
})
