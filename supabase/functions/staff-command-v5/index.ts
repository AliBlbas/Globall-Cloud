import { assuredUser } from '../_shared/assured-user.ts'
/*
 * Globall Cloud — Staff command API (V5).
 *
 * Gateway: verify_jwt = true. The function also authenticates the caller in
 * code (getUser + active staff row + role).
 *
 * Access model
 *   ROLES          every active staff role: profile, alerts, shipments
 *   OFFICE_ROLES   pricing read, customer inbox (chats, quote requests), chat send
 *   FINANCE_ROLES  finance read/write, money fields on shipments
 *   WRITE_ROLES    pricing and FX writes
 * Field roles (driver, delivery, warehouse*) never receive customer chats,
 * pricing rules or shipment money fields. Branch-limited staff only see
 * shipments of their own branch (rows without a branch are admin-only), using
 * the same rule as operations-v4: the three warehouse_* roles have a fixed
 * branch whatever the staff row says.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const ROLES = new Set(['super_admin','admin','accountant','finance','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','driver','delivery'])
const OFFICE_ROLES = new Set(['super_admin','admin','accountant','finance','operations'])
const FINANCE_ROLES = new Set(['super_admin','admin','accountant','finance'])
const WRITE_ROLES = new Set(['super_admin','admin','accountant'])
// record_payment_transaction only accepts these actors; checking the same set here gives a clear 403 instead of a masked 500.
const PAYMENT_ROLES = new Set(['super_admin','admin','accountant'])
const NO_BRANCH_LIMIT = new Set(['super_admin','admin','accountant','finance'])
const FIXED_BRANCH: Record<string,string> = { warehouse_china:'china', warehouse_uae:'dubai', warehouse_erbil:'erbil' }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const BUCKET = 'avatars'

const cors = (req: Request) => ({
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '') ? (req.headers.get('origin') || '') : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
})
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) } })
const text = (v: unknown) => String(v ?? '').trim()
const num = (v: unknown) => { const n = Number(v); return Number.isFinite(n) ? n : null }
const cleanGc = (v: unknown) => { const s = text(v).normalize('NFKC').toUpperCase().replace(/[–—−]/g,'-').replace(/\s+/g,''); return /^GC-[A-Z0-9-]{2,30}$/.test(s) ? s : null }
const requireOffice = (staff: any, what: string) => { if (!OFFICE_ROLES.has(String(staff.role))) throw new Error(`${what} permission required`) }
// Same rule as operations-v4.staffShipmentBranch: null means "every branch".
function shipmentBranch(staff: any): string | null {
  const role = String(staff?.role || '').toLowerCase()
  if (NO_BRANCH_LIMIT.has(role)) return null
  if (FIXED_BRANCH[role]) return FIXED_BRANCH[role]
  const branch = String(staff?.branch || 'all').normalize('NFKC').trim().toLowerCase()
  return branch && branch !== 'all' ? branch : null
}

// Our own validation errors are Error instances and are returned as-is.
// Anything else (database errors, unexpected failures) is logged and masked.
function failure(req: Request, e: unknown) {
  const known = e instanceof Error
  const m = known ? (e as Error).message : ''
  const status = !known ? 500
    : /Unauthorized/i.test(m) ? 401
    : /Forbidden|permission/i.test(m) ? 403
    : /required|Invalid|not found|must be/i.test(m) ? 400
    : 500
  if (status === 500) {
    console.error('staff-command-v5 error', known ? m : JSON.stringify(e))
    return json(req, { error: 'Internal server error' }, 500)
  }
  return json(req, { error: m }, status)
}

async function actor(req: Request) {
  const url = Deno.env.get('SUPABASE_URL')!
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')!
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  const auth = req.headers.get('Authorization') || ''
  if (!/^Bearer\s+/i.test(auth)) throw new Error('Unauthorized')
  const authClient = createClient(url, anon, { auth: { persistSession:false, autoRefreshToken:false, detectSessionInUrl:false }, global: { headers: { Authorization: auth } } })
  const { data:userData, error:userError } = await assuredUser(req, authClient.auth.getUser())
  if (userError || !userData.user) throw new Error('Unauthorized')
  const admin = createClient(url, service, { auth:{ persistSession:false, autoRefreshToken:false, detectSessionInUrl:false } })
  const { data:staff, error } = await admin.from('staff').select('id,full_name,role,branch,is_active,email').eq('id', userData.user.id).maybeSingle()
  if (error) throw error
  if (!staff?.is_active || !ROLES.has(String(staff.role))) throw new Error('Forbidden')
  return { admin, user:userData.user, staff }
}

// Both generations of staff pictures live under an owner directory.
// Never use a profile field as an unchecked service-role signing path.
function ownPhotoKey(key:string, owner:string) {
  if (!UUID.test(owner)) return false
  const prefix = key.startsWith('staff/') ? 'staff/'+owner+'/' : owner+'/'
  return key.startsWith(prefix) && /^[a-z0-9_-][a-z0-9._-]{0,240}\.(?:png|webp|jpe?g)$/i.test(key.slice(prefix.length))
}

async function photoExtension(file:File) {
  if (!file.size || file.size>5*1024*1024) throw new Error('Profile image must be 5MB or smaller')
  const bytes=new Uint8Array(await file.slice(0,12).arrayBuffer())
  const starts=(...values:number[])=>values.every((value,i)=>bytes[i]===value)
  if(file.type==='image/jpeg' && starts(255,216,255))return 'jpg'
  if(file.type==='image/png' && starts(137,80,78,71,13,10,26,10))return 'png'
  if(file.type==='image/webp' && starts(82,73,70,70) && String.fromCharCode(...bytes.slice(8,12))==='WEBP')return 'webp'
  throw new Error('Invalid profile image')
}

async function profile(admin:any, staff:any, user:any) {
  const { data, error } = await admin.from('staff_profiles').select('*').eq('staff_id', staff.id).maybeSingle()
  if (error) throw error
  const avatarKey = text(data?.avatar_key)
  let avatarUrl:string|null=null
  if(ownPhotoKey(avatarKey,staff.id)){
    try {
      const signed=await admin.storage.from(BUCKET).createSignedUrls([avatarKey],60)
      const first=signed.data?.[0]
      if(!signed.error && !first?.error && first?.path===avatarKey) avatarUrl=first.signedUrl||null
    } catch { /* Keep the staff profile usable without a photo. */ }
  }
  return { ...staff, email: user?.email ?? staff.email ?? null, profile: data ?? null, avatar_url: avatarUrl, locale: data?.locale ?? 'ckb', timezone: data?.timezone ?? 'Asia/Baghdad' }
}

async function getPricing(admin:any) {
  const [rates, fx, rules] = await Promise.all([
    admin.from('pricing_rates').select('*').order('origin_key').order('destination_key').order('transport_mode').order('product_type'),
    admin.from('exchange_rates').select('*').order('created_at', { ascending:false }).limit(50),
    admin.from('pricing_rules').select('*').order('created_at', { ascending:false }),
  ])
  if (rates.error) throw rates.error
  if (fx.error) throw fx.error
  if (rules.error) throw rules.error
  return { rates: rates.data ?? [], exchange_rates: fx.data ?? [], rules: rules.data ?? [] }
}

// Totals must cover every row, so read in pages instead of one capped query.
async function allRows(make:(from:number,to:number)=>any, maxRows=20000) {
  const out:any[]=[]
  for (let from=0; from<maxRows; from+=1000) {
    const r=await make(from, from+999)
    if (r.error) throw r.error
    const page=r.data??[]
    out.push(...page)
    if (page.length<1000) return out
  }
  throw new Error('Finance dataset is too large for one summary')
}

async function getFinance(admin:any) {
  const [invoiceRows, costRows, customerRows] = await Promise.all([
    allRows((a,z)=>admin.from('shipment_invoices').select('id,invoice_number,shipment_id,customer_user_id,total,paid_total,currency,status,due_at,issued_at,created_at').order('created_at',{ascending:false}).order('id').range(a,z)),
    allRows((a,z)=>admin.from('company_cost_entries').select('*').order('occurred_at',{ascending:false}).order('id').range(a,z)),
    allRows((a,z)=>admin.from('customer_directory').select('id,gc_code,code,name,auth_user_id,is_active').order('id').range(a,z)),
  ])
  const invoices={data:invoiceRows}, costs={data:costRows}, customers={data:customerRows}
  const map = new Map<string, any>(); for (const c of customers.data ?? []) if (c.auth_user_id) map.set(String(c.auth_user_id), c)
  const revenue:Record<string,number>={}, collected:Record<string,number>={}, outstanding:Record<string,number>={}, expense:Record<string,number>={}
  // Void invoices are cancelled: they count neither as revenue nor as money owed.
  const live = (invoices.data ?? []).filter((r:any) => String(r.status||'').toLowerCase() !== 'void')
  for (const r of live) { const cur=String(r.currency||'USD').toUpperCase(); revenue[cur]=(revenue[cur]||0)+Number(r.total||0); collected[cur]=(collected[cur]||0)+Number(r.paid_total||0); outstanding[cur]=(outstanding[cur]||0)+Math.max(0,Number(r.total||0)-Number(r.paid_total||0)) }
  for (const r of costs.data ?? []) { const cur=String(r.currency||'USD').toUpperCase(); expense[cur]=(expense[cur]||0)+Number(r.amount||0) }
  const profit:Record<string,number>={}; for(const cur of new Set([...Object.keys(revenue),...Object.keys(expense)])) profit[cur]=Math.round(((revenue[cur]||0)-(expense[cur]||0))*100)/100
  // Shipments created by staff have no Auth user, so an invoice may only reach its customer through the shipment.
  const byDirectoryId = new Map<string, any>(); for (const c of customers.data ?? []) byDirectoryId.set(String(c.id), c)
  const owing = live.filter((inv:any) => Number(inv.total||0) - Number(inv.paid_total||0) > 0)
  const viaShipment = [...new Set(owing.filter((inv:any) => !map.has(String(inv.customer_user_id||''))).map((inv:any) => String(inv.shipment_id||'').trim()).filter((id:string) => UUID.test(id)))]
  const shipmentById = new Map<string, any>()
  for (let i = 0; i < viaShipment.length; i += 100) {
    const r = await admin.from('shipments').select('id,directory_customer_id,customer_gc_code,customer_name').in('id', viaShipment.slice(i, i + 100))
    if (r.error) throw r.error
    for (const s of r.data ?? []) shipmentById.set(String(s.id), s)
  }
  const customerDebt:any[]=[]
  for (const inv of owing) {
    const left=Math.max(0,Number(inv.total||0)-Number(inv.paid_total||0))
    const sh=shipmentById.get(String(inv.shipment_id||'').trim())
    const c=map.get(String(inv.customer_user_id||'')) ?? byDirectoryId.get(String(sh?.directory_customer_id||''))
    customerDebt.push({ invoice_id:inv.id, invoice_number:inv.invoice_number, shipment_id:inv.shipment_id, gc_code:c?.gc_code||c?.code||sh?.customer_gc_code||null, customer_name:c?.name||sh?.customer_name||'—', amount:left, currency:inv.currency||'USD', due_at:inv.due_at })
  }
  return { invoices:(invoices.data??[]).slice(0,1000), costs:(costs.data??[]).slice(0,1000), customer_debts:customerDebt, summary:{ revenue, collected, outstanding, costs:expense, profit } }
}

async function getCustomers(admin:any) {
  const { data:customers, error } = await admin.from('customer_directory').select('id,code,gc_code,name,phone,phone2,email,city,delivery_location,note,auth_user_id,manager_staff_id,is_active,created_at,updated_at,preferred_language,preferred_contact_channel,customer_status,total_shipments,total_spend,last_shipment_at').order('created_at',{ascending:false}).limit(2000)
  if (error) throw error
  const ids=(customers??[]).map((r:any)=>String(r.id)); const stats=new Map<string,any>()
  if(ids.length){const wanted=new Set(ids); const shipments=await allRows((a,z)=>admin.from('shipments').select('id,directory_customer_id,total_amount,paid_amount,currency,created_at').not('directory_customer_id','is',null).order('id').range(a,z)); for(const s of shipments){const k=String(s.directory_customer_id);if(!wanted.has(k))continue;const cur=stats.get(k)||{shipment_count:0,by:{} as Record<string,{total:number,paid:number}>,last:null};const code=String(s.currency||'USD').toUpperCase();const b=cur.by[code]||(cur.by[code]={total:0,paid:0});b.total+=Number(s.total_amount||0);b.paid+=Number(s.paid_amount||0);cur.shipment_count++;if(!cur.last||new Date(s.created_at).getTime()>new Date(cur.last).getTime())cur.last=s.created_at;stats.set(k,cur)}}
  // customer_directory.total_shipments/total_spend default to 0 and nothing keeps them current, so the figures computed from the
  // shipments win; the stored counters are only used for customers that have no linked shipment at all.
  // Amounts in different currencies are never added together: outstanding_by_currency has one entry per currency, and the
  // single outstanding_amount is only filled when the customer has shipments in at most one currency (null otherwise).
  return (customers??[]).map((c:any)=>{const s=stats.get(String(c.id))||{};const hasStats=s.shipment_count!=null;const by:Record<string,{total:number,paid:number}>=s.by||{};const codes=Object.keys(by);const single=codes.length<=1;const outstandingBy:Record<string,number>={};for(const k of codes)outstandingBy[k]=Math.max(0,Math.round((by[k].total-by[k].paid)*100)/100);const only=codes[0];return {...c,code:cleanGc(c.gc_code||c.code)||c.gc_code||c.code||null,gc_code:cleanGc(c.gc_code||c.code)||c.gc_code||c.code||null,shipment_count:hasStats?s.shipment_count:Number(c.total_shipments??0),total_spend:hasStats?(single?Math.round(Number(only?by[only].total:0)*100)/100:null):Number(c.total_spend??0),outstanding_amount:single?(only?outstandingBy[only]:0):null,outstanding_by_currency:outstandingBy,mixed_currencies:!single,last_shipment_at:c.last_shipment_at||s.last||null}})
}

async function getShipments(admin:any, staff:any) {
  // The branch filter runs in the query so other branches' rows cannot use up the 1000-row window.
  const branch = shipmentBranch(staff)
  let query = admin.from('shipments').select('id,tracking_id,tracking_number,route,type,status,operational_status,created_at,updated_at,customer_name,customer_phone,customer_user_id,directory_customer_id,customer_gc_code,origin_key,dest_key,branch,batch_code,total_amount,paid_amount,current_step_index,step_dates,eta,items_count,weight_kg,volume_cbm,transport_mode,origin_warehouse,destination_warehouse,cargo_description,carton_count,actual_weight_kg,length_cm,width_cm,height_cm,volumetric_weight_kg,chargeable_weight_kg,current_location_label,current_lat,current_lng,tracking_updated_at,priority,assigned_staff_id,service_level,origin_hub,transit_hub,destination_hub,source,external_reference').order('created_at',{ascending:false}).limit(1000)
  if (branch) query = query.eq('branch', branch)
  const { data, error } = await query
  if(error) throw error
  const seesMoney = FINANCE_ROLES.has(String(staff.role))
  return (data ?? [])
    .map((r:any) => { if (seesMoney) return r; const rest = { ...r }; delete rest.total_amount; delete rest.paid_amount; return rest })
}

async function getAlerts(admin:any, staffId:string, role:string) {
  const { data, error } = await admin.from('staff_alerts').select('*').order('created_at',{ascending:false}).limit(300)
  if(error) throw error
  return (data??[]).filter((a:any)=>!a.audience_role||String(a.audience_role)===role).map((a:any)=>({...a,read:Boolean((a.read_by||[]).some((x:any)=>String(x)===String(staffId)))}))
}

async function getInbox(admin:any) {
  const [threads, quotes] = await Promise.all([
    admin.from('customer_chat_threads').select('*').order('last_message_at',{ascending:false}).limit(200),
    admin.from('quote_requests').select('id,customer_user_id,customer_name,customer_phone,origin_key,dest_key,transport_mode,weight_kg,volume_cbm,billable_weight_kg,status,quoted_amount,currency,valid_until,decision_note,created_at,updated_at').order('created_at',{ascending:false}).limit(200),
  ])
  if(threads.error) throw threads.error
  if(quotes.error) throw quotes.error
  const ids=(threads.data??[]).map((t:any)=>t.id)
  let messages:any[]=[]
  if(ids.length){const r=await admin.from('customer_chat_messages').select('id,thread_id,sender_user_id,sender_type,body,attachments,read_at,created_at').in('thread_id',ids).order('created_at',{ascending:false}).limit(1000);if(r.error)throw r.error;messages=(r.data??[]).slice().reverse()}
  const by=new Map<string,any[]>(); for(const m of messages){const k=String(m.thread_id);if(!by.has(k))by.set(k,[]);by.get(k)!.push(m)}
  return { threads:(threads.data??[]).map((t:any)=>({...t,messages:by.get(String(t.id))??[],last_message:(by.get(String(t.id))??[]).at(-1)||null})), quote_requests:quotes.data??[] }
}

async function savePricing(admin:any, staff:any, data:any) {
  if(!WRITE_ROLES.has(String(staff.role))) throw new Error('Pricing write permission required')
  const amount=num(data.amount); if(amount===null||amount<0)throw new Error('Valid amount required')
  const origin=text(data.origin_key), destination=text(data.destination_key), mode=text(data.transport_mode), product=text(data.product_type), unit=text(data.unit)|| (mode==='sea'?'cbm':'kg')
  if(!origin||!destination||!mode||!product)throw new Error('Route, mode and product type are required')
  const patch:any={rate_key:text(data.rate_key)||`${origin.toLowerCase()}-${destination.toLowerCase()}-${mode}-${product.toLowerCase().replace(/[^a-z0-9]+/g,'-')}`,origin_key:origin,destination_key:destination,transport_mode:mode,product_type:product,unit,amount,currency:text(data.currency)||'USD',transit_min_days:data.transit_min_days===''||data.transit_min_days==null?null:Number(data.transit_min_days),transit_max_days:data.transit_max_days===''||data.transit_max_days==null?null:Number(data.transit_max_days),effective_from:text(data.effective_from)||new Date().toISOString().slice(0,10),is_active:data.is_active!==false,notes:text(data.notes)||null,display_name_ku:text(data.display_name_ku)||product,display_name_en:text(data.display_name_en)||product,markup_percent:num(data.markup_percent)||0,source:text(data.source)||'staff-console-v5',updated_by:staff.id,updated_at:new Date().toISOString()}
  if(data.id){const {data:row,error}=await admin.from('pricing_rates').update(patch).eq('id',text(data.id)).select('*').single();if(error)throw error;return row}
  const {data:row,error}=await admin.from('pricing_rates').insert({...patch,created_by:staff.id}).select('*').single();if(error)throw error;return row
}

async function setFx(admin:any, staff:any, data:any) {
  if(!WRITE_ROLES.has(String(staff.role))) throw new Error('FX write permission required')
  const value=num(data.usd_to_iqd); if(value===null||value<=0)throw new Error('Invalid USD/IQD rate')
  const {data:row,error}=await admin.from('exchange_rates').insert({usd_to_iqd:value,source:text(data.source)||'manual',created_at:new Date().toISOString()}).select('*').single();if(error)throw error
  return row
}

async function refreshFx(admin:any, staff:any) {
  if(!WRITE_ROLES.has(String(staff.role))) throw new Error('FX refresh permission required')
  const r=await fetch('https://api.frankfurter.dev/v2/rate/USD/IQD?providers=CBI',{headers:{Accept:'application/json','User-Agent':'Globall-Cloud-FX/2.0'},cache:'no-store'});if(!r.ok)throw new Error(`FX provider HTTP ${r.status}`)
  const d=await r.json();const value=Number(d?.rate);if(!Number.isFinite(value)||value<=0)throw new Error('FX provider returned an invalid rate')
  const {data:row,error}=await admin.from('exchange_rates').insert({usd_to_iqd:value,source:`auto:${d?.provider||'Frankfurter/CBI'}`,created_at:new Date().toISOString()}).select('*').single();if(error)throw error
  return {row,provider:d?.provider||'Frankfurter/CBI',rate:value,date:d?.date||null}
}

async function addCost(admin:any, staff:any, data:any) {
  if(!FINANCE_ROLES.has(String(staff.role))) throw new Error('Finance permission required')
  const amount=num(data.amount); if(amount===null||amount<=0)throw new Error('Valid positive amount required')
  const {data:row,error}=await admin.from('company_cost_entries').insert({category:text(data.category)||'general',description:text(data.description)||null,amount,currency:text(data.currency)||'USD',branch:text(data.branch)||staff.branch||'all',route_key:text(data.route_key)||null,occurred_at:text(data.occurred_at)||new Date().toISOString(),recorded_by:staff.id,created_at:new Date().toISOString(),updated_at:new Date().toISOString()}).select('*').single();if(error)throw error;return row
}

async function recordPayment(admin:any, staff:any, data:any) {
  if(!PAYMENT_ROLES.has(String(staff.role))) throw new Error('Finance permission required')
  const invoiceId=text(data.invoice_id);const amount=num(data.amount);if(!invoiceId||amount===null||amount<=0)throw new Error('Invoice and positive amount are required')
  // The client creates the key once per payment form and resends it on a retry; a key made here would be new on every attempt.
  const clientKey=text(data.idempotency_key)
  if(clientKey.length<8||clientKey.length>120)throw new Error('A stable idempotency_key of 8-120 characters is required so a retry cannot record the payment twice')
  const idempotency=`v5:${invoiceId}:${clientKey}`;
  if(!UUID.test(invoiceId))throw new Error('Invalid invoice id')
  // A void invoice is cancelled and must not take money. The balance cap is left to record_payment_transaction (and the
  // paid_total <= total constraint), because checking it here would also reject a legitimate retry of a payment that already went through.
  const inv=await admin.from('shipment_invoices').select('id,status').eq('id',invoiceId).maybeSingle()
  if(inv.error)throw inv.error
  if(!inv.data)throw new Error('Invoice not found')
  if(String(inv.data.status||'').toLowerCase()==='void')throw new Error('Invalid invoice: a void invoice cannot take payments')
  const {data:row,error}=await admin.rpc('record_payment_transaction',{p_actor_id:staff.id,p_invoice_id:invoiceId,p_amount:amount,p_transaction_type:'payment',p_status:'succeeded',p_provider:'manual',p_provider_reference:text(data.reference)||null,p_method:text(data.method)||'cash',p_idempotency_key:idempotency,p_metadata:{source:'staff-console-v5',note:text(data.note)||null}});if(error){const m=String((error as any).message||'');if(/exceeds invoice total/i.test(m))throw new Error('Payment must be at most the invoice balance');if(/Invoice not found/i.test(m))throw new Error('Invoice not found');throw error};return row
}

async function profileUpdate(req:Request, admin:any, staff:any, parsed:any) {
  const contentType=req.headers.get('content-type')||''; let data:any={}; let avatar:File|null=null
  if(contentType.includes('multipart/form-data')){const form=await req.formData();for(const [k,v] of form.entries()){if(k==='avatar'&&v instanceof File){avatar=v}else if(typeof v==='string')data[k]=v}} else data=parsed||{}
  const updates:any={}
  for(const key of ['job_title','phone','locale','timezone'])if(data[key]!==undefined)updates[key]=text(data[key])||null
  if(data.notification_preferences){try{updates.notification_preferences=typeof data.notification_preferences==='string'?JSON.parse(data.notification_preferences):data.notification_preferences}catch{throw new Error('Invalid notification preferences')}}
  if(avatar){
    const ext=await photoExtension(avatar)
    const path=`${staff.id}/profile-${crypto.randomUUID()}.${ext}`
    const up=await admin.storage.from(BUCKET).upload(path,await avatar.arrayBuffer(),{
      contentType:avatar.type,upsert:false,cacheControl:'0'
    })
    if(up.error)throw new Error('Profile image upload failed')
    updates.avatar_key=path
  }
  if(data.full_name!==undefined){const name=text(data.full_name);if(!name)throw new Error('Name is required');const {error}=await admin.from('staff').update({full_name:name,updated_at:new Date().toISOString()}).eq('id',staff.id);if(error)throw error}
  // A photo or job-title edit must not reset an existing language or zone.
  // Let the table supply its defaults only when a new profile is inserted.
  if(!updates.locale)delete updates.locale
  if(!updates.timezone)delete updates.timezone
  const {data:row,error}=await admin.from('staff_profiles')
    .upsert({staff_id:staff.id,...updates,updated_at:new Date().toISOString()},{onConflict:'staff_id',defaultToNull:false})
    .select('*').single()
  if(error)throw error
  return row
}

async function chatSend(admin:any, staff:any, data:any) {
  requireOffice(staff, 'Inbox')
  const threadId=text(data.thread_id);const customerUserId=text(data.customer_user_id);const bodyText=text(data.body)
  if(!bodyText||bodyText.length>4000)throw new Error('Message must be 1-4000 characters')
  let id=threadId
  if(!id){
    // Customers only read threads where customer_user_id is their own, so a thread needs an owner.
    let owner=customerUserId
    if(owner&&!UUID.test(owner))throw new Error('Invalid customer_user_id')
    if(!owner){
      const gc=cleanGc(data.gc_code)
      if(!gc)throw new Error('A customer (customer_user_id or gc_code) is required to open a chat thread')
      const found=await admin.from('customer_directory').select('auth_user_id').or(`gc_code.eq.${gc},code.eq.${gc}`).limit(2)
      if(found.error)throw found.error
      const owners=[...new Set<string>((found.data??[]).map((r:any)=>String(r.auth_user_id||'')).filter(Boolean))]
      if(owners.length!==1)throw new Error('Customer account not found or ambiguous')
      owner=owners[0]
    }
    const created=await admin.from('customer_chat_threads').insert({customer_user_id:owner,gc_code:cleanGc(data.gc_code),subject:text(data.subject)||'Support',status:'open',priority:text(data.priority)||'normal',assigned_staff_id:staff.id,last_message_at:new Date().toISOString(),updated_at:new Date().toISOString()}).select('id').single()
    if(created.error)throw created.error
    id=created.data.id
  } else {
    const exists=await admin.from('customer_chat_threads').select('id,status').eq('id',id).maybeSingle()
    if(exists.error)throw exists.error
    if(!exists.data)throw new Error('Chat thread not found')
    if(String(exists.data.status||'').toLowerCase()==='closed')throw new Error('Chat thread is closed and must be reopened before replying')
  }
  const m=await admin.from('customer_chat_messages').insert({thread_id:id,sender_user_id:staff.id,sender_type:'staff',body:bodyText,attachments:Array.isArray(data.attachments)?data.attachments:[]}).select('*').single()
  if(m.error)throw m.error
  await admin.from('customer_chat_threads').update({last_message_at:new Date().toISOString(),updated_at:new Date().toISOString(),assigned_staff_id:staff.id}).eq('id',id)
  return {message:m.data,thread_id:id}
}

async function alertRead(admin:any, staff:any, data:any) {
  const id=text(data.id);if(!id)throw new Error('Alert id is required')
  const current=await admin.from('staff_alerts').select('read_by').eq('id',id).single();if(current.error)throw current.error
  const readBy=Array.isArray(current.data?.read_by)?[...current.data.read_by]:[]
  if(!readBy.some((x:any)=>String(x)===String(staff.id)))readBy.push(staff.id)
  const saved=await admin.from('staff_alerts').update({read_by:readBy}).eq('id',id);if(saved.error)throw saved.error
  return {ok:true}
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req) })
  try {
    const a = await actor(req)
    const u = new URL(req.url)

    if (req.method === 'GET') {
      const kind = text(u.searchParams.get('kind')) || 'overview'
      if (kind === 'profile') return json(req, { profile: await profile(a.admin, a.staff, a.user) })
      if (kind === 'pricing') { requireOffice(a.staff, 'Pricing'); return json(req, await getPricing(a.admin)) }
      if (kind === 'finance') { if (!FINANCE_ROLES.has(String(a.staff.role))) throw new Error('Finance permission required'); return json(req, await getFinance(a.admin)) }
      if (kind === 'customers') { if (!['super_admin','admin','accountant'].includes(String(a.staff.role))) throw new Error('Customer permission required'); return json(req, { items: await getCustomers(a.admin) }) }
      if (kind === 'shipments') return json(req, { items: await getShipments(a.admin, a.staff) })
      if (kind === 'alerts') return json(req, { items: await getAlerts(a.admin, a.staff.id, String(a.staff.role)) })
      if (kind === 'inbox') { requireOffice(a.staff, 'Inbox'); return json(req, await getInbox(a.admin)) }
      return json(req, { ok: true, service: 'staff-command-v5', staff: { id: a.staff.id, role: a.staff.role, branch: a.staff.branch }, time: new Date().toISOString() })
    }

    if (req.method !== 'POST') return json(req, { error: 'Method not allowed' }, 405)
    const ct = req.headers.get('content-type') || ''
    const body = ct.includes('multipart/form-data') ? null : ((await req.json().catch(() => ({}))) as any)
    const action = body?.action || u.searchParams.get('action') || ''
    const data = body?.data || body || {}

    if (action === 'pricing_save') return json(req, { rate: await savePricing(a.admin, a.staff, data) })
    if (action === 'fx_set') return json(req, { rate: await setFx(a.admin, a.staff, data) })
    if (action === 'fx_refresh') return json(req, await refreshFx(a.admin, a.staff))
    if (action === 'finance_cost_add') return json(req, { cost: await addCost(a.admin, a.staff, data) })
    if (action === 'finance_payment') return json(req, { payment: await recordPayment(a.admin, a.staff, data) })
    if (action === 'profile_update') return json(req, { profile: await profileUpdate(req, a.admin, a.staff, data) })
    if (action === 'alert_read') return json(req, await alertRead(a.admin, a.staff, data))
    if (action === 'customer_chat_send') return json(req, await chatSend(a.admin, a.staff, data))
    return json(req, { error: 'Unsupported action' }, 400)
  } catch (e) {
    return failure(req, e)
  }
})
