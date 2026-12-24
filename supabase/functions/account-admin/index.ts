import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { assuredUser } from '../_shared/assured-user.ts'
import { createClient } from 'npm:@supabase/supabase-js@2'

type Kind = 'customer' | 'customer_match' | 'staff' | 'receipt' | 'log' | 'shipment' | 'task' | 'finance' | 'pricing' | 'quote' | 'quote_requests' | 'notification' | 'notification_delivery' | 'chat'
type Action = 'list' | 'create' | 'update' | 'archive' | 'delete' | 'bind' | 'claim' | 'complete' | 'send' | 'mark_read' | 'invite' | 'import_phones' | 'invites' | 'calculate' | 'approve' | 'reject'
type JsonRecord = Record<string, unknown>

const ALLOWED_ORIGINS = new Set([
  'https://globallcloud.com', 'https://globall-cloud.pages.dev',
])

function corsHeaders(req?: Request) {
  const origin = req?.headers.get('origin') || ''
  const allowOrigin = ALLOWED_ORIGINS.has(origin) ? origin : 'https://globall-cloud.pages.dev'
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Vary': 'Origin',
  }
}

function json(data: unknown, init: ResponseInit = {}, req?: Request) {
  return new Response(JSON.stringify(data), {
    ...init,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...corsHeaders(req),
      ...(init.headers ?? {}),
    },
  })
}

function responseError(message: string, status: number, req?: Request) {
  return json({ error: message }, { status }, req)
}

function secretKey(): string | null {
  const direct = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (direct) return direct
  const raw = Deno.env.get('SUPABASE_SECRET_KEYS')
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed === 'string') return parsed
    if (parsed?.default) return String(parsed.default)
    const first = Object.values(parsed ?? {})[0]
    return first ? String(first) : null
  } catch { return null }
}

function anonKey(): string | null {
  const direct = Deno.env.get('SUPABASE_ANON_KEY')
  if (direct) return direct
  const raw = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS')
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (typeof parsed === 'string') return parsed
    if (parsed?.default) return String(parsed.default)
    const first = Object.values(parsed ?? {})[0]
    return first ? String(first) : null
  } catch { return null }
}

function randomPassword(length = 16): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%'
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  let out = ''
  for (const byte of bytes) out += chars[byte % chars.length]
  return out
}

function txt(value: unknown): string | null {
  if (value === null || value === undefined) return null
  const str = String(value).trim()
  return str.length ? str : null
}

function normalizeWhatsappPhone(value: unknown): string | null {
  const raw = txt(value)
  if (!raw) return null
  const compact = raw.replace(/[^\d+]/g, '')
  if (!/^\+?[1-9]\d{6,14}$/.test(compact)) throw responseError('WhatsApp phone must be an international number (E.164 format).', 400)
  return compact.startsWith('+') ? compact : '+' + compact
}

function normalizeWhatsappGroupId(value: unknown): string | null {
  const raw = txt(value)
  if (!raw) return null
  if (raw.length > 200 || /[\u0000-\u0020]/.test(raw)) throw responseError('WhatsApp group ID must contain 1–200 non-space characters.', 400)
  return raw
}

function normalizeGcCode(value: unknown): string | null {
  const raw = txt(value)
  if (!raw) return null
  const normalized = raw
    .normalize('NFKC')
    .toUpperCase()
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, '')
  return /^GC-[A-Z0-9-]{2,30}$/.test(normalized) ? normalized : null
}

function canonicalCustomerIdentity<T extends Record<string, unknown>>(row: T): T & { code: string | null, gc_code: string | null } {
  const canonical = normalizeGcCode(row.gc_code) ?? normalizeGcCode(row.code) ?? txt(row.gc_code) ?? txt(row.code)
  return { ...row, code: canonical, gc_code: canonical }
}

function bool(value: unknown, fallback = false): boolean {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return ['true', '1', 'yes', 'on'].includes(value.toLowerCase())
  return fallback
}

function decimal(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

// Normalize only genuine WhatsApp invitations; discard share-app query strings.
export function canonicalGroupInvite(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 512) return null
  const match = value.trim().match(/^https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9]{16,64})(?:\?[^#\s]*)?$/)
  return match ? 'https://chat.whatsapp.com/' + match[1] : null
}

function exactGroupCode(value: unknown): string | null {
  const code = String(value ?? '').trim().toUpperCase()
  return /^GCN?-[0-9]{1,12}$/.test(code) ? code : null
}
function isChinaCustomer(row: any): boolean {
  return [row?.code,row?.gc_code,row?.normalized_gc_code].some(v=>/^GCN-/i.test(String(v||'').trim()))
}

// Import a title, not a chat transcript or invite. A separate suffix (e.g. GC-368 Nj)
// is allowed, but a second GC code, joined digits, or a partial code is not.
export function groupTitleReview(value: string): {code:string|null; issue:string|null} {
  const text = value.normalize('NFKC').trim().replace(/[٠-٩۰-۹]/g, c => String(c.charCodeAt(0) - (c.charCodeAt(0) <= 0x669 ? 0x660 : 0x6f0))).replace(/[–—−]/g, '-')
  if (text.length > 160 || /https?:|chat\.whatsapp\.com/i.test(text)) return {code:null,issue:'invalid'}
  const markers = [...text.matchAll(/GCN?\s*-/gi)]
  if (markers.length > 1) return {code:null,issue:'multiple_codes'}
  const match = text.match(/^(GCN?)-([0-9]{1,12})(?:\s+([^0-9\s].*))?$/i)
  if (!match || markers.length !== 1) return {code:null,issue:markers.length?'check_title':'invalid'}
  return {code:match[1].toUpperCase() + '-' + match[2],issue:null}
}

// Bounded exact directory lookup. Three identity columns in one request
// per 100 codes, no more than four requests in flight. Prefix is never discarded.
async function groupDirectoryMatches(client: SupabaseClient, codes: string[]) {
  const wanted=new Set(codes), found=new Map<string,Map<string,any>>()
  const batches:string[][]=[]
  for(let i=0;i<codes.length;i+=100)batches.push(codes.slice(i,i+100))
  for(let i=0;i<batches.length;i+=4){
    const results=await Promise.all(batches.slice(i,i+4).map(batch=>{
      if(batch.some(code=>!/^GCN?-[0-9]{1,12}$/.test(code)))throw new Error('Invalid group code')
      const list=batch.join(',')
      return client.from('customer_directory').select('id,normalized_gc_code,gc_code,code,is_active,auth_user_id')
        .or(['normalized_gc_code','gc_code','code'].map(field=>field+'.in.('+list+')').join(',')).limit(1000)
    }))
    if(results.some(r=>r.error||(r.data||[]).length===1000))throw new Error('Directory review incomplete')
    for(const result of results)for(const row of result.data||[])for(const value of [row.normalized_gc_code,row.gc_code,row.code]){
      const code=String(value||'').trim().toUpperCase()
      if(!wanted.has(code))continue
      if(!found.has(code))found.set(code,new Map())
      found.get(code)!.set(String(row.id),row)
    }
  }
  return found
}

// The bulk invite workflow never replaces existing links or creates an account.
async function reviewGroupInvites(client: SupabaseClient, rows: any[]) {
  const parsed=rows.map((r,line)=>{
    const raw=String(r?.gc_code||'').trim().normalize('NFKC').toUpperCase()
    return {line:line+1,code:/^GCN?-[0-9]{1,12}$/.test(raw)?raw:null,
      invite:canonicalGroupInvite(r?.invite_url),missing:!String(r?.invite_url||'').trim()}
  })
  const codeCounts=new Map<string,number>(), inviteCounts=new Map<string,number>()
  for(const r of parsed){
    if(r.code)codeCounts.set(r.code,(codeCounts.get(r.code)||0)+1)
    if(r.invite)inviteCounts.set(r.invite,(inviteCounts.get(r.invite)||0)+1)
  }
  const byCode=await groupDirectoryMatches(client,[...codeCounts.keys()])
  // Read only the private mapping table inside this privileged server. Do not
  // put bearer invitations into query URLs, audit logs or the review response.
  const byId=new Map<string,any>(), byInvite=new Map<string,string>()
  for(let from=0;;from+=1000){
    const r=await client.from('customer_whatsapp_group_links').select('customer_id,gc_code,invite_url').order('customer_id').range(from,from+999)
    if(r.error)throw new Error('Group review unavailable')
    for(const l of r.data||[]){byId.set(String(l.customer_id),l);byInvite.set(String(l.invite_url),String(l.customer_id))}
    if((r.data||[]).length<1000)break
    if(from>=20000)throw new Error('Group review incomplete')
  }
  return parsed.map(r=>{
    const matches=r.code?[...(byCode.get(r.code)?.values()||[])]:[]
    const clash=matches.some(c=>[c.normalized_gc_code,c.gc_code,c.code].filter(Boolean).some(v=>String(v).trim().toUpperCase()!==r.code))
    const customer=matches.length===1&&!clash?matches[0]:null
    const old=customer?byId.get(String(customer.id)):null, claimed=r.invite?byInvite.get(r.invite):null
    const status=!r.code?'invalid_code':(codeCounts.get(r.code)||0)>1?'duplicate_code':r.code.startsWith('GCN-')&&!matches.length?'china_unmapped':r.code.startsWith('GCN-')&&customer&&(customer.is_active!==false||customer.auth_user_id)?'ambiguous':r.missing?'missing_link':!r.invite?'invalid_link':(inviteCounts.get(r.invite)||0)>1?'duplicate_link':matches.length>1||clash?'ambiguous':!customer?'missing_customer':old&&old.gc_code!==r.code?'ambiguous':claimed&&claimed!==String(customer.id)?'link_used':old?(old.invite_url===r.invite?'same':'existing'):'ready'
    return {...r,status,customerId:customer?.id||null,active:customer?.is_active===true,auth:customer?.auth_user_id||null,old:old?.invite_url||null}
  })
}

function normalizeKind(value: unknown): Kind {
  const kind = String(value || 'customer').toLowerCase()
  if (kind === 'customer_match' || kind === 'staff' || kind === 'receipt' || kind === 'log' || kind === 'shipment' || kind === 'task' || kind === 'finance' || kind === 'pricing' || kind === 'quote' || kind === 'quote_requests' || kind === 'notification' || kind === 'notification_delivery' || kind === 'chat') return kind
  return 'customer'
}

function normalizeAction(value: unknown): Action {
  const action = String(value || 'list').toLowerCase()
  if (action === 'create' || action === 'update' || action === 'archive' || action === 'delete' || action === 'bind' || action === 'claim' || action === 'complete' || action === 'send' || action === 'mark_read' || action === 'invite' || action === 'import_phones' || action === 'invites') return action
  return 'list'
}

// Postgres errors the staff can act on get a clear answer instead of a 500.
// 23505: a unique key is taken, e.g. two "create customer" requests for one GC code.
export function knownDbError(err: unknown): { status: number; message: string } | null {
  const e = (err && typeof err === 'object' ? err : {}) as { code?: unknown; message?: unknown; details?: unknown }
  const code = typeof e.code === 'string' ? e.code : ''
  if (code !== '23505') return null
  const text = `${typeof e.message === 'string' ? e.message : ''} ${typeof e.details === 'string' ? e.details : ''}`
  if (/customer_directory_code_key|\(code\)=/i.test(text)) {
    return { status: 409, message: 'ئەم کۆدی GC ـە پێشتر بۆ کڕیارێک تۆمار کراوە. لیستەکە نوێ بکەرەوە و بیپشکنە.' }
  }
  return { status: 409, message: 'ئەم تۆمارە پێشتر هەیە. لیستەکە نوێ بکەرەوە پێش ئەوەی دووبارە پاشەکەوتی بکەیت.' }
}

function toErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message
  if (typeof err === 'string') return err
  try { return JSON.stringify(err) } catch { return 'Unknown error' }
}

async function getActor(req: Request) {
  const url = Deno.env.get('SUPABASE_URL')
  const anon = anonKey()
  if (!url || !anon) throw new Error('Supabase public keys are missing')

  const authHeader = req.headers.get('Authorization') || ''
  const authClient = createClient(url, anon, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    global: { headers: authHeader ? { Authorization: authHeader } : {} },
  })

  const { data: userData, error: userErr } = await assuredUser(req, authClient.auth.getUser())
  if (userErr || !userData.user) throw responseError('Unauthorized', 401, req)

  const service = secretKey()
  if (!service) throw new Error('SUPABASE_SERVICE_ROLE_KEY is not configured')

  const serviceClient = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data: staffRow, error: staffErr } = await serviceClient
    .from('staff')
    .select('id,full_name,role,branch,is_active')
    .eq('id', userData.user.id)
    .maybeSingle()

  if (staffErr) throw staffErr
  if (!staffRow || staffRow.is_active !== true) throw responseError('Forbidden', 403, req)

  const role = String(staffRow.role || '')
  const isSuperAdmin = role === 'super_admin'
  const canRead = ['admin', 'super_admin', 'accountant'].includes(role)
  const canReadOperations = ['admin', 'super_admin', 'accountant', 'warehouse', 'warehouse_china', 'warehouse_uae', 'warehouse_erbil', 'operations', 'delivery'].includes(role)
  const canWrite = ['admin', 'super_admin'].includes(role)
  const canChat = ['admin', 'super_admin', 'accountant', 'finance', 'warehouse', 'warehouse_china', 'warehouse_uae', 'warehouse_erbil', 'operations', 'driver', 'delivery'].includes(role)

  return { serviceClient, staffRow, role, isSuperAdmin, canRead, canReadOperations, canWrite, canChat }
}

async function logActivity(client: SupabaseClient, staffId: string, staffName: string | null, action: string, targetId: string | null, details: JsonRecord | null = null) {
  try {
    await client.from('staff_activity_log').insert({
      staff_id: staffId,
      staff_name: staffName,
      action,
      target_id: targetId,
      details: details ? JSON.stringify(details) : null,
    })
  } catch { /* best effort */ }
}

async function listCustomers(client: SupabaseClient) {
  const { data: customers, error } = await client
    .from('customer_directory')
    .select('id,code,gc_code,name,phone,phone2,whatsapp_phone,whatsapp_group_name,whatsapp_group_id,purchase_first_name,purchase_last_name,email,city,delivery_location,note,auth_user_id,manager_staff_id,is_active,created_at,updated_at')
    .order('created_at', { ascending: false })
  if (error) throw error

  let stats: any[] = []
  const { data: viewStats, error: statsErr } = await client
    .from('customer_directory_stats')
    .select('directory_customer_id,shipment_count,total_amount,outstanding,last_shipment_at')
    .limit(2000)
  if (!statsErr) {
    stats = viewStats ?? []
  } else {
    // Some production Postgres view grants can lag behind the service-role
    // function deployment. Keep the customer surface usable with a bounded,
    // server-side fallback rather than returning raw database errors.
    const { data: shipmentRows } = await client
      .from('shipments')
      .select('directory_customer_id,total_amount,paid_amount,created_at')
      .not('directory_customer_id', 'is', null)
      .order('created_at', { ascending: false })
      .limit(2000)
    const aggregate = new Map<string, any>()
    for (const shipment of shipmentRows ?? []) {
      const key = String((shipment as any).directory_customer_id)
      const current = aggregate.get(key) ?? { directory_customer_id: key, shipment_count: 0, total_amount: 0, outstanding: 0, last_shipment_at: null }
      current.shipment_count += 1
      current.total_amount += Number((shipment as any).total_amount ?? 0)
      current.outstanding += Math.max(0, Number((shipment as any).total_amount ?? 0) - Number((shipment as any).paid_amount ?? 0))
      if (!current.last_shipment_at || new Date(String((shipment as any).created_at)).getTime() > new Date(String(current.last_shipment_at)).getTime()) current.last_shipment_at = (shipment as any).created_at
      aggregate.set(key, current)
    }
    stats = [...aggregate.values()]
  }
  const statsMap = new Map<string, any>()
  for (const row of stats) statsMap.set(String((row as any).directory_customer_id), row)
  return {
    items: (customers ?? []).map((row: any) => {
      const stat = statsMap.get(String(row.id)) || {}
      return { ...canonicalCustomerIdentity(row), shipment_count: Number(stat.shipment_count ?? 0), total_amount: Number(stat.total_amount ?? 0), outstanding_amount: Number(stat.outstanding ?? 0), last_shipment_at: stat.last_shipment_at ?? null }
    }),
    kind: 'customer',
  }
}

async function listShipments(client: SupabaseClient) {
  const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString()
  const { data, error } = await client.from('shipments').select('id,created_at,total_amount,paid_amount,origin_key,dest_key,branch,customer_name,customer_phone,directory_customer_id,current_step_index,step_dates,eta,type,items_count,weight_kg,volume_cbm').gte('created_at', since).order('created_at', { ascending: false })
  if (error) throw error
  return { items: (data ?? []).map((row: any) => ({ ...row, delivered_at: row.step_dates?.delivered ?? null })), kind: 'shipment' }
}

async function listStaff(client: SupabaseClient) {
  const { data, error } = await client.from('staff').select('id,full_name,email,role,branch,is_active,created_at,updated_at').order('created_at', { ascending: false })
  if (error) throw error
  return { items: data ?? [], kind: 'staff' }
}

async function listTasks(client: SupabaseClient, actor: { id: string, role: string, branch: string | null }) {
  const { data, error } = await client.from('staff_tasks').select('id,title,description,status,priority,branch,assignee_id,created_by,entity_type,entity_id,due_at,blocked_reason,completed_at,created_at,updated_at').order('due_at', { ascending: true, nullsFirst: false }).order('created_at', { ascending: false }).limit(200)
  if (error) throw error
  const staffIds = [...new Set((data ?? []).flatMap((task: any) => [task.assignee_id, task.created_by].filter(Boolean)))]
  const { data: staff, error: staffErr } = staffIds.length ? await client.from('staff').select('id,full_name,role,branch').in('id', staffIds) : { data: [], error: null }
  if (staffErr) throw staffErr
  const staffMap = new Map((staff ?? []).map((row: any) => [String(row.id), row]))
  const isAdmin = actor.role === 'admin' || actor.role === 'super_admin'
  const visible = (data ?? []).filter((task: any) => isAdmin || task.assignee_id === actor.id || task.created_by === actor.id || task.branch === 'all' || task.branch === (actor.branch || 'all'))
  return { items: visible.map((task: any) => ({ ...task, assignee: task.assignee_id ? staffMap.get(String(task.assignee_id)) ?? null : null, creator: staffMap.get(String(task.created_by)) ?? null })), kind: 'task' }
}

function addAmount(target: Record<string, number>, currency: unknown, amount: unknown) { const key = String(currency || 'USD').toUpperCase(); target[key] = Math.round(((target[key] || 0) + Number(amount || 0)) * 100) / 100 }
async function calculateQuote(client: SupabaseClient, data: JsonRecord) { const transport = (txt(data.transport_mode || data.type) || '').toLowerCase(); const origin = txt(data.origin_key || data.origin); const destination = txt(data.destination_key || data.destination); const product = txt(data.product_type || 'General goods / no battery / no screen'); const actual = Number(data.actual_weight ?? data.weight_kg ?? 0); const length = Number(data.length_cm || 0); const width = Number(data.width_cm || 0); const height = Number(data.height_cm || 0); if (!['air','sea','land'].includes(transport) || !origin || !destination || !Number.isFinite(actual) || actual < 0) throw responseError('Invalid quote inputs', 400); const volumeCbm = length > 0 && width > 0 && height > 0 ? (length * width * height) / 1000000 : 0; const volumetricWeight = transport === 'air' || transport === 'sea' ? (length > 0 && width > 0 && height > 0 ? (length * width * height) / 6000 : 0) : 0; const billableWeight = Math.max(actual, volumetricWeight); const unit = transport === 'sea' ? 'cbm' : 'kg'; const { data: rates, error } = await client.from('pricing_rates').select('id,rate_key,origin_key,destination_key,transport_mode,product_type,unit,amount,currency,transit_min_days,transit_max_days,effective_from').eq('is_active', true).eq('origin_key', origin).eq('destination_key', destination).eq('transport_mode', transport).eq('unit', unit).order('effective_from', { ascending: false }).limit(100); if (error) throw error; const exact = (rates ?? []).find((r: any) => r.product_type === product) || (rates ?? []).find((r: any) => r.product_type === 'General goods / no battery / no screen') || (rates ?? [])[0]; if (!exact) throw responseError('No active rate found for this route and product', 404); const billableUnits = unit === 'cbm' ? volumeCbm : billableWeight; const amount = Math.round(billableUnits * Number(exact.amount) * 100) / 100; return { rate_snapshot: exact, actual_weight_kg: actual, volume_cbm: Math.round(volumeCbm * 10000) / 10000, volumetric_weight_kg: Math.round(volumetricWeight * 100) / 100, billable_weight_kg: Math.round(billableWeight * 100) / 100, billable_units: Math.round(billableUnits * 10000) / 10000, total: amount, currency: exact.currency, transit_min_days: exact.transit_min_days, transit_max_days: exact.transit_max_days, formula: 'Volumetric weight = L × W × H ÷ 6000; billable weight = max(actual, volumetric)' } }
async function listQuoteRequests(client: SupabaseClient) { const { data, error } = await client.from('quote_requests').select('id,customer_user_id,customer_name,customer_phone,origin_key,dest_key,transport_mode,weight_kg,volume_cbm,items_count,service_level,request_type,cargo_country,cargo_description,cargo_image_path,dimensional_weight_kg,billable_weight_kg,status,quoted_amount,currency,valid_until,decision_note,created_at,updated_at').order('created_at', { ascending: false }).limit(300); if (error) throw error; return { kind: 'quote_requests', items: data ?? [] }
}
async function decideQuote(client: SupabaseClient, data: JsonRecord, actor: {id:string, name:string|null, role:string}, decision: 'approve'|'reject') {
  const id=txt(data.id); if(!id) throw responseError('Quote id is required',400);
  const allowed=['admin','super_admin','accountant','finance','operations','staff']; if(!allowed.includes(actor.role)) throw responseError('Quote decision permission required',403);
  if(decision==='approve'){
    const amount=Number(data.quoted_amount); if(!Number.isFinite(amount)||amount<=0) throw responseError('A positive quoted amount is required',400);
    const currency=(txt(data.currency)||'USD').toUpperCase(); if(!['USD','IQD','AED','CNY'].includes(currency)) throw responseError('Unsupported quote currency',400);
    const validUntil=txt(data.valid_until)||new Date(Date.now()+7*86400000).toISOString();
    const {data:current,error:readError}=await client.from('quote_requests').select('id,status,customer_user_id,weight_kg,volume_cbm,transport_mode').eq('id',id).maybeSingle(); if(readError) throw readError; if(!current) throw responseError('Quote request not found',404); if(!['pending','reviewing','quoted'].includes(String(current.status))) throw responseError('Quote is not open for decision',409);
    const {data:row,error}=await client.from('quote_requests').update({status:'quoted',quoted_amount:Math.round(amount*100)/100,currency,valid_until:validUntil,decision_note:txt(data.decision_note)||null,quoted_by:actor.id,quoted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',id).in('status',['pending','reviewing','quoted']).select('*').single();
    if(error) throw error; await logActivity(client,actor.id,actor.name,'approve_quote_request',id,{amount:row.quoted_amount,currency:row.currency,valid_until:row.valid_until}); if(row.customer_user_id) await client.from('customer_notifications').insert({customer_user_id:row.customer_user_id,kind:'quote_ready',title:'Quote ready for review',body:`Your quote is ready: ${row.quoted_amount} ${row.currency}.`,action_url:'/customer-portal.html#quotes',event_key:`quote:${row.id}:quoted`}); return {quote:row};
  }
  const note=txt(data.decision_note)||'Quote request was rejected.';
  const {data:row,error}=await client.from('quote_requests').update({status:'rejected',decision_note:note,quoted_by:actor.id,quoted_at:new Date().toISOString(),updated_at:new Date().toISOString()}).eq('id',id).in('status',['pending','reviewing','quoted']).select('*').single();
  if(error) throw error; await logActivity(client,actor.id,actor.name,'reject_quote_request',id,{decision_note:note});
  if(row.customer_user_id) await client.from('customer_notifications').insert({customer_user_id:row.customer_user_id,kind:'quote_rejected',title:'Quote request update',body:note,action_url:'/customer-portal.html#quotes',event_key:`quote:${row.id}:rejected`});
  return {quote:row};
}
async function listStaffNotifications(client: SupabaseClient, staffId: string) { const { data, error } = await client.from('staff_notifications').select('id,kind,title,body,action_url,entity_type,entity_id,read_at,created_at').eq('staff_id', staffId).order('created_at', { ascending: false }).limit(50); if (error) throw error; return { kind: 'notification', items: data ?? [], unread_count: (data ?? []).filter((row: any) => !row.read_at).length } }
async function listNotificationDelivery(client: SupabaseClient) { const { data, error } = await client.from('notification_delivery_events').select('id,provider,provider_message_id,provider_event_id,status,recipient,occurred_at,received_at').order('occurred_at', { ascending: false }).limit(40); if (error) throw error; return { kind: 'notification_delivery', items: data ?? [] } }
async function listChat(client: SupabaseClient, staffId: string) {
  const { data: memberships, error: membershipError } = await client.from('staff_chat_members').select('room_id,last_read_at').eq('staff_id', staffId)
  if (membershipError) throw membershipError
  const roomIds = (memberships ?? []).map((row: any) => String(row.room_id))
  if (!roomIds.length) return { kind: 'chat', rooms: [] }
  const [{ data: rooms, error: roomError }, { data: members, error: membersError }, { data: messages, error: messagesError }] = await Promise.all([
    client.from('staff_chat_rooms').select('id,slug,name,description,updated_at').eq('is_active', true).in('id', roomIds).order('updated_at', { ascending: false }),
    client.from('staff_chat_members').select('room_id,staff_id,last_read_at').in('room_id', roomIds),
    client.from('staff_chat_messages').select('id,room_id,sender_id,body,client_message_id,created_at,edited_at').in('room_id', roomIds).is('deleted_at', null).order('created_at', { ascending: true }).limit(300),
  ])
  if (roomError) throw roomError
  if (membersError) throw membersError
  if (messagesError) throw messagesError
  const staffIds = [...new Set((members ?? []).map((row: any) => String(row.staff_id)))]
  const { data: staff, error: staffError } = staffIds.length ? await client.from('staff').select('id,full_name,role,branch,is_active').in('id', staffIds) : { data: [], error: null }
  if (staffError) throw staffError
  const staffMap = new Map((staff ?? []).map((row: any) => [String(row.id), row]))
  const membersByRoom = new Map<string, any[]>()
  for (const row of members ?? []) { const key = String(row.room_id); if (!membersByRoom.has(key)) membersByRoom.set(key, []); membersByRoom.get(key)!.push({ ...row, staff: staffMap.get(String(row.staff_id)) ?? null }) }
  const messagesByRoom = new Map<string, any[]>()
  for (const row of messages ?? []) { const key = String(row.room_id); if (!messagesByRoom.has(key)) messagesByRoom.set(key, []); messagesByRoom.get(key)!.push({ ...row, sender: staffMap.get(String(row.sender_id)) ?? null }) }
  const membershipMap = new Map((memberships ?? []).map((row: any) => [String(row.room_id), row]))
  return { kind: 'chat', rooms: (rooms ?? []).map((room: any) => { const membership = membershipMap.get(String(room.id)); const roomMessages = messagesByRoom.get(String(room.id)) ?? []; const lastRead = membership?.last_read_at ? new Date(membership.last_read_at).getTime() : 0; return { ...room, members: membersByRoom.get(String(room.id)) ?? [], messages: roomMessages, unread_count: roomMessages.filter((message: any) => String(message.sender_id) !== staffId && new Date(message.created_at).getTime() > lastRead).length } }) }
}
async function sendChatMessage(client: SupabaseClient, staffId: string, staffName: string | null, data: JsonRecord, req: Request) {
  const roomId = txt(data.room_id)
  const body = txt(data.body)
  if (!roomId) throw responseError('Chat room is required', 400, req)
  if (!body || body.length > 4000) throw responseError('Message must be between 1 and 4000 characters', 400, req)
  const { data: membership, error: membershipError } = await client.from('staff_chat_members').select('room_id').eq('room_id', roomId).eq('staff_id', staffId).maybeSingle()
  if (membershipError) throw membershipError
  if (!membership) throw responseError('Chat room access denied', 403, req)
  const clientMessageId = txt(data.client_message_id)
  const { data: row, error } = await client.from('staff_chat_messages').insert({ room_id: roomId, sender_id: staffId, body, client_message_id: clientMessageId }).select('id,room_id,sender_id,body,client_message_id,created_at,edited_at').single()
  if (error) throw error
  await client.from('staff_chat_rooms').update({ updated_at: new Date().toISOString() }).eq('id', roomId)
  return { kind: 'chat', message: { ...row, sender: { id: staffId, full_name: staffName } } }
}
async function markChatRead(client: SupabaseClient, staffId: string, data: JsonRecord, req: Request) {
  const roomId = txt(data.room_id)
  if (!roomId) throw responseError('Chat room is required', 400, req)
  const { data: row, error } = await client.from('staff_chat_members').update({ last_read_at: new Date().toISOString() }).eq('room_id', roomId).eq('staff_id', staffId).select('room_id,staff_id,last_read_at').single()
  if (error) throw error
  return { kind: 'chat', membership: row }
}
async function markStaffNotificationRead(client: SupabaseClient, staffId: string, data: JsonRecord) { const id = txt(data.id); if (!id) throw responseError('Notification id is required', 400); const { data: row, error } = await client.from('staff_notifications').update({ read_at: new Date().toISOString() }).eq('id', id).eq('staff_id', staffId).select('id,read_at').single(); if (error) throw error; return { notification: row } }
async function listPricing(client: SupabaseClient) {
  const [rates, fx, setting] = await Promise.all([
    client.from('pricing_rates')
      .select('id,rate_key,origin_key,destination_key,transport_mode,product_type,unit,amount,currency,transit_min_days,transit_max_days,effective_from,effective_to,is_active,notes,updated_at')
      .order('origin_key').order('transport_mode').order('product_type').order('effective_from', { ascending: false }),
    client.from('exchange_rates')
      .select('id,base_currency,quote_currency,rate,usd_to_iqd,effective_from,effective_to,is_active,source,source_note,updated_at')
      .order('effective_from', { ascending: false }).order('updated_at', { ascending: false }),
    client.from('app_settings').select('value').eq('key', 'usd_iqd_rate').maybeSingle(),
  ]);
  if (rates.error) throw rates.error;
  if (fx.error) throw fx.error;
  const activeFx = (fx.data ?? []).find((row: any) => row.base_currency === 'USD' && row.quote_currency === 'IQD' && row.is_active !== false);
  const anyFx = (fx.data ?? []).find((row: any) => row.base_currency === 'USD' && row.quote_currency === 'IQD');
  const settingsRate = Number(setting.data?.value ?? activeFx?.rate ?? activeFx?.usd_to_iqd ?? anyFx?.rate ?? anyFx?.usd_to_iqd ?? 0) || null;
  return { kind: 'pricing', rates: rates.data ?? [], exchange_rates: fx.data ?? [], settings_rate: settingsRate };
}

function validDateOnly(value: unknown): string | null {
  const valueText = txt(value);
  if (!valueText) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valueText)) throw responseError('Date must use YYYY-MM-DD', 400);
  const parsed = new Date(valueText + 'T00:00:00.000Z');
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== valueText) throw responseError('Invalid calendar date', 400);
  return valueText;
}

function pricingNumber(value: unknown, field: string, fallback: number | null = null): number | null {
  if (value === undefined) return fallback;
  if (value === null || value === '') return null;
  const number = Number(value);
  if (!Number.isFinite(number)) throw responseError('Invalid ' + field, 400);
  return number;
}

function validatePricingFields(row: JsonRecord) {
  const origin = txt(row.origin_key);
  const destination = txt(row.destination_key);
  const transport = txt(row.transport_mode)?.toLowerCase() ?? '';
  const product = txt(row.product_type);
  const unit = txt(row.unit)?.toLowerCase() ?? '';
  const currency = (txt(row.currency) || 'USD').toUpperCase();
  const amount = Number(row.amount);
  if (!origin || origin.length > 80) throw responseError('Origin is required (max 80 characters)', 400);
  if (!destination || destination.length > 80) throw responseError('Destination is required (max 80 characters)', 400);
  if (!['air', 'sea', 'land'].includes(transport)) throw responseError('Transport must be air, sea or land', 400);
  if (!product || product.length > 120) throw responseError('Product type is required (max 120 characters)', 400);
  if (!['kg', 'cbm'].includes(unit)) throw responseError('Unit must be kg or cbm', 400);
  if (!['USD', 'IQD', 'AED', 'CNY'].includes(currency)) throw responseError('Unsupported pricing currency', 400);
  if (!Number.isFinite(amount) || amount < 0 || amount > 1_000_000_000) throw responseError('Rate must be a valid non-negative amount', 400);
  const minDays = pricingNumber(row.transit_min_days, 'minimum transit days');
  const maxDays = pricingNumber(row.transit_max_days, 'maximum transit days');
  if ((minDays !== null && (!Number.isInteger(minDays) || minDays < 0)) ||
      (maxDays !== null && (!Number.isInteger(maxDays) || maxDays < 0)) ||
      (minDays !== null && maxDays !== null && maxDays < minDays)) {
    throw responseError('Transit days must be non-negative whole numbers and max must not be below min', 400);
  }
  const effectiveFrom = validDateOnly(row.effective_from) || new Date().toISOString().slice(0, 10);
  const effectiveTo = row.effective_to === undefined ? null : validDateOnly(row.effective_to);
  if (effectiveTo && effectiveTo < effectiveFrom) throw responseError('Effective-to date cannot precede effective-from date', 400);
  return { origin, destination, transport, product, unit, currency, amount, minDays, maxDays, effectiveFrom, effectiveTo };
}

async function createPricing(client: SupabaseClient, data: JsonRecord, actor: { id: string, name: string | null }) {
  const fields = validatePricingFields(data);
  let rateKey = txt(data.rate_key);
  if (!rateKey) {
    rateKey = [fields.origin, fields.destination, fields.transport, fields.product]
      .join('_').normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 120);
  }
  if (!rateKey || !/^[a-z0-9][a-z0-9_-]{1,119}$/.test(rateKey)) throw responseError('Rate key may contain lowercase letters, numbers, _ and - only', 400);
  const { data: duplicate, error: duplicateError } = await client.from('pricing_rates')
    .select('id').eq('rate_key', rateKey).eq('effective_from', fields.effectiveFrom).maybeSingle();
  if (duplicateError) throw duplicateError;
  if (duplicate) throw responseError('A rate with this key and effective-from date already exists. Edit the existing rate or choose another effective date.', 409);
  const now = new Date().toISOString();
  const estimatedDays = fields.minDays !== null && fields.maxDays !== null
    ? String(fields.minDays) + '-' + String(fields.maxDays) + ' days'
    : fields.minDays !== null ? String(fields.minDays) + '+ days'
    : fields.maxDays !== null ? 'up to ' + String(fields.maxDays) + ' days' : null;
  const row = {
    // Legacy columns are still NOT NULL in the live database; keep both
    // contracts populated so old clients and the canonical pricing engine agree.
    origin: fields.origin, destination: fields.destination, transport_type: fields.transport,
    item_category: fields.product, price_usd: fields.amount, estimated_days: estimatedDays,
    rate_key: rateKey, origin_key: fields.origin, destination_key: fields.destination,
    transport_mode: fields.transport, product_type: fields.product, unit: fields.unit,
    amount: fields.amount, currency: fields.currency, transit_min_days: fields.minDays,
    transit_max_days: fields.maxDays, effective_from: fields.effectiveFrom,
    effective_to: fields.effectiveTo, is_active: typeof data.is_active === 'boolean' ? data.is_active : bool(data.is_active, true),
    notes: txt(data.notes), created_by: actor.id, updated_by: actor.id, updated_at: now,
  };
  const { data: saved, error } = await client.from('pricing_rates').insert(row)
    .select('id,rate_key,origin_key,destination_key,transport_mode,product_type,unit,amount,currency,transit_min_days,transit_max_days,effective_from,effective_to,is_active,notes,updated_at').single();
  if (error) {
    if (String((error as any).code || '') === '23505') throw responseError('This pricing version already exists for the selected date', 409);
    throw error;
  }
  await logActivity(client, actor.id, actor.name, 'create_pricing_rate', String(saved.id), row as unknown as JsonRecord);
  return { rate: saved };
}

async function updatePricing(client: SupabaseClient, data: JsonRecord, actor: { id: string, name: string | null }) {
  const id = txt(data.id);
  if (!id) throw responseError('Pricing rate id is required', 400);
  const { data: current, error: currentError } = await client.from('pricing_rates')
    .select('id,rate_key,origin_key,destination_key,transport_mode,product_type,unit,amount,currency,transit_min_days,transit_max_days,effective_from,effective_to,is_active,notes')
    .eq('id', id).maybeSingle();
  if (currentError) throw currentError;
  if (!current) throw responseError('Pricing rate not found', 404);

  const merged: JsonRecord = { ...current, ...data };
  const fields = validatePricingFields(merged);
  const updates: JsonRecord = {
    amount: fields.amount, price_usd: fields.amount,
    updated_by: actor.id, updated_at: new Date().toISOString(),
  };
  if (data.origin_key !== undefined) { updates.origin_key = fields.origin; updates.origin = fields.origin; }
  if (data.destination_key !== undefined) { updates.destination_key = fields.destination; updates.destination = fields.destination; }
  if (data.transport_mode !== undefined) { updates.transport_mode = fields.transport; updates.transport_type = fields.transport; }
  if (data.product_type !== undefined) { updates.product_type = fields.product; updates.item_category = fields.product; }
  if (data.unit !== undefined) updates.unit = fields.unit;
  if (data.currency !== undefined) updates.currency = fields.currency;
  if (data.transit_min_days !== undefined) updates.transit_min_days = fields.minDays;
  if (data.transit_max_days !== undefined) updates.transit_max_days = fields.maxDays;
  if (data.transit_min_days !== undefined || data.transit_max_days !== undefined) {
    updates.estimated_days = fields.minDays !== null && fields.maxDays !== null
      ? String(fields.minDays) + '-' + String(fields.maxDays) + ' days'
      : fields.minDays !== null ? String(fields.minDays) + '+ days'
      : fields.maxDays !== null ? 'up to ' + String(fields.maxDays) + ' days' : null;
  }
  if (data.effective_from !== undefined) updates.effective_from = fields.effectiveFrom;
  if (data.effective_to !== undefined) updates.effective_to = fields.effectiveTo;
  if (data.is_active !== undefined) updates.is_active = bool(data.is_active, current.is_active);
  if (data.notes !== undefined) updates.notes = txt(data.notes);
  const { data: saved, error } = await client.from('pricing_rates').update(updates).eq('id', id)
    .select('id,rate_key,origin_key,destination_key,transport_mode,product_type,unit,amount,currency,transit_min_days,transit_max_days,effective_from,effective_to,is_active,notes,updated_at').single();
  if (error) throw error;
  await logActivity(client, actor.id, actor.name, 'update_pricing_rate', id, { old: current, new: saved } as unknown as JsonRecord);
  return { rate: saved };
}

async function updateExchangeRate(client: SupabaseClient, data: JsonRecord, actor: { id: string, name: string | null }) {
  const rate = Number(data.rate);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1_000_000_000) throw responseError('Valid positive exchange rate is required', 400);
  const requestedId = txt(data.id);
  const now = new Date().toISOString();
  const today = now.slice(0, 10);
  let current: any = null;

  if (requestedId) {
    const { data: selected, error } = await client.from('exchange_rates')
      .select('id,base_currency,quote_currency,rate,usd_to_iqd,effective_from,effective_to,is_active,source,source_note')
      .eq('id', requestedId).maybeSingle();
    if (error) throw error;
    current = selected;
  }
  if (!current) {
    const { data: rows, error } = await client.from('exchange_rates')
      .select('id,base_currency,quote_currency,rate,usd_to_iqd,effective_from,effective_to,is_active,source_note')
      .eq('base_currency', 'USD').eq('quote_currency', 'IQD')
      .order('effective_from', { ascending: false }).limit(1);
    if (error) throw error;
    current = rows?.[0] ?? null;
  }

  let exchangeRate: any;
  if (current) {
    if (current.base_currency !== 'USD' || current.quote_currency !== 'IQD') {
      throw responseError('Only the USD/IQD exchange-rate row can be edited here', 400);
    }
    const sourceNote = txt(data.source_note) || current.source_note || 'Super Admin updated USD/IQD';
    const { data: saved, error } = await client.from('exchange_rates').update({
      rate, usd_to_iqd: rate, is_active: true, effective_to: null,
      source_note: sourceNote, source: sourceNote, updated_at: now,
    }).eq('id', current.id)
      .select('id,base_currency,quote_currency,rate,usd_to_iqd,effective_from,effective_to,is_active,source_note,updated_at').single();
    if (error) throw error;
    exchangeRate = saved;
  } else {
    const sourceNote = txt(data.source_note) || 'Super Admin created USD/IQD rate';
    const { data: saved, error } = await client.from('exchange_rates').insert({
      base_currency: 'USD', quote_currency: 'IQD', rate, usd_to_iqd: rate,
      effective_from: today, is_active: true, effective_to: null,
      source_note: sourceNote, source: sourceNote, updated_at: now,
    }).select('id,base_currency,quote_currency,rate,usd_to_iqd,effective_from,effective_to,is_active,source,source_note,updated_at').single();
    if (error) throw error;
    exchangeRate = saved;
  }

  // Keep the legacy public-config / quote fallback synchronized. This table is
  // server-write-only in production, so all writes must stay in this function.
  const { error: settingError } = await client.from('app_settings').upsert({
    key: 'usd_iqd_rate', value: rate, updated_by: actor.id, updated_at: now,
  }, { onConflict: 'key' });
  if (settingError) throw settingError;

  await logActivity(client, actor.id, actor.name, 'update_exchange_rate', String(exchangeRate.id), { rate, synchronized_app_setting: true });
  return { exchange_rate: exchangeRate, settings_rate: rate };
}

async function listFinance(client: SupabaseClient) {
  const [invoiceResult, costResult] = await Promise.all([
    client.from('shipment_invoices').select('id,invoice_number,shipment_id,total,paid_total,currency,status,due_at,issued_at,created_at').order('created_at', { ascending: false }).limit(1000),
    client.from('company_cost_entries').select('id,category,description,amount,currency,branch,route_key,occurred_at,created_at').order('occurred_at', { ascending: false }).limit(1000),
  ])
  if (invoiceResult.error) throw invoiceResult.error
  if (costResult.error) throw costResult.error
  const revenue: Record<string, number> = {}, collected: Record<string, number> = {}, outstanding: Record<string, number> = {}, costs: Record<string, number> = {}
  const byRoute: Record<string, { revenue: number, collected: number, outstanding: number, currency: string }> = {}
  for (const row of invoiceResult.data ?? []) {
    addAmount(revenue, row.currency, row.total); addAmount(collected, row.currency, row.paid_total); addAmount(outstanding, row.currency, Math.max(0, Number(row.total || 0) - Number(row.paid_total || 0)))
    const routeKey = String(row.shipment_id || '—'); const currency = String(row.currency || 'USD').toUpperCase(); const route = byRoute[routeKey] || { revenue: 0, collected: 0, outstanding: 0, currency }; route.revenue += Number(row.total || 0); route.collected += Number(row.paid_total || 0); route.outstanding += Math.max(0, Number(row.total || 0) - Number(row.paid_total || 0)); byRoute[routeKey] = route
  }
  for (const row of costResult.data ?? []) addAmount(costs, row.currency, row.amount)
  const profit: Record<string, number> = {}; for (const currency of new Set([...Object.keys(revenue), ...Object.keys(costs)])) profit[currency] = Math.round(((revenue[currency] || 0) - (costs[currency] || 0)) * 100) / 100
  return { kind: 'finance', period: 'all_available_records', invoices: invoiceResult.data ?? [], costs: costResult.data ?? [], summary: { revenue, collected, outstanding, costs, profit }, byRoute: Object.entries(byRoute).map(([route, values]) => ({ route, ...values })).sort((a, b) => b.revenue - a.revenue) }
}

function taskStatus(value: unknown, fallback = 'todo'): string {
  const status = txt(value) || fallback
  if (!['todo','in_progress','blocked','review','done','cancelled'].includes(status)) throw responseError('Invalid task status', 400)
  return status
}
function taskPriority(value: unknown, fallback = 'normal'): string {
  const priority = txt(value) || fallback
  if (!['critical','high','normal','low'].includes(priority)) throw responseError('Invalid task priority', 400)
  return priority
}
async function createTask(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, role: string, branch: string | null }) {
  if (!['admin','super_admin','accountant'].includes(actor.role)) throw responseError('Task creation is not allowed for this staff role', 403)
  const title = txt(payload.title)
  if (!title || title.length < 2 || title.length > 180) throw responseError('Task title must be between 2 and 180 characters', 400)
  const assigneeId = txt(payload.assignee_id)
  const branch = txt(payload.branch) || actor.branch || 'all'
  const row = { title, description: txt(payload.description), status: taskStatus(payload.status), priority: taskPriority(payload.priority), branch, assignee_id: assigneeId, created_by: actor.id, entity_type: txt(payload.entity_type), entity_id: txt(payload.entity_id), due_at: txt(payload.due_at), blocked_reason: txt(payload.blocked_reason), completed_at: null }
  const { data, error } = await client.from('staff_tasks').insert(row).select('id,title,description,status,priority,branch,assignee_id,created_by,entity_type,entity_id,due_at,blocked_reason,completed_at,created_at,updated_at').single()
  if (error) throw error
  await logActivity(client, actor.id, actor.name, 'create_staff_task', String(data.id), { title, priority: row.priority, assignee_id: assigneeId, due_at: row.due_at })
  return { task: data }
}
async function updateTask(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, role: string, branch: string | null }, action: Action) {
  const id = txt(payload.id)
  if (!id) throw responseError('Missing task id', 400)
  const { data: current, error: currentErr } = await client.from('staff_tasks').select('id,title,description,status,priority,branch,assignee_id,created_by,entity_type,entity_id,due_at,blocked_reason,completed_at').eq('id', id).maybeSingle()
  if (currentErr) throw currentErr
  if (!current) throw responseError('Task not found', 404)
  const isAdmin = actor.role === 'admin' || actor.role === 'super_admin'
  if (!isAdmin && current.assignee_id !== actor.id && current.created_by !== actor.id) throw responseError('You are not allowed to update this task', 403)
  const updates: JsonRecord = {}
  if (action === 'claim') { updates.assignee_id = actor.id; updates.status = current.status === 'todo' ? 'in_progress' : current.status }
  else if (action === 'complete') { updates.status = 'done'; updates.completed_at = new Date().toISOString(); updates.blocked_reason = null }
  else {
    if (payload.title !== undefined) { const title = txt(payload.title); if (!title || title.length < 2 || title.length > 180) throw responseError('Invalid task title', 400); updates.title = title }
    if (payload.description !== undefined) updates.description = txt(payload.description)
    if (payload.status !== undefined) updates.status = taskStatus(payload.status, current.status)
    if (payload.priority !== undefined) updates.priority = taskPriority(payload.priority, current.priority)
    if (payload.assignee_id !== undefined) updates.assignee_id = txt(payload.assignee_id)
    if (payload.branch !== undefined) updates.branch = txt(payload.branch) || actor.branch || 'all'
    if (payload.due_at !== undefined) updates.due_at = txt(payload.due_at)
    if (payload.blocked_reason !== undefined) updates.blocked_reason = txt(payload.blocked_reason)
    if (updates.status === 'done') updates.completed_at = new Date().toISOString()
    if (updates.status && updates.status !== 'blocked') updates.blocked_reason = null
  }
  const { data: saved, error } = await client.from('staff_tasks').update(updates).eq('id', id).select('id,title,description,status,priority,branch,assignee_id,created_by,entity_type,entity_id,due_at,blocked_reason,completed_at,created_at,updated_at').single()
  if (error) throw error
  await logActivity(client, actor.id, actor.name, `${action}_staff_task`, id, { from_status: current.status, to_status: saved.status, updates })
  return { task: saved }
}

const WAREHOUSE_RECEIPT_BUCKET = 'warehouse-receipts';
const WAREHOUSE_RECEIPT_SIGNED_URL_TTL = 60 * 60;

function warehouseReceiptObjectPath(value: unknown): string | null {
  const raw = String(value ?? '').trim();
  if (!raw) return null;
  let path = raw;
  if (/^https?:\/\//i.test(raw)) {
    const markers = [
      `/storage/v1/object/public/${WAREHOUSE_RECEIPT_BUCKET}/`,
      `/storage/v1/object/sign/${WAREHOUSE_RECEIPT_BUCKET}/`,
      `/storage/v1/object/authenticated/${WAREHOUSE_RECEIPT_BUCKET}/`
    ];
    const marker = markers.find((candidate) => raw.includes(candidate));
    if (!marker) return null;
    path = raw.slice(raw.indexOf(marker) + marker.length).split('?')[0];
  }
  try { path = decodeURIComponent(path.replace(/^\/+/, '')); } catch { return null; }
  if (!path || path.split('/').some((part) => part === '..' || part === '.')) return null;
  return path;
}

async function secureWarehouseReceiptPhotos(client: SupabaseClient, receipt: Record<string, any>) {
  const values = Array.isArray(receipt.photos) ? receipt.photos : [];
  const paths = values.map(warehouseReceiptObjectPath).filter((value): value is string => Boolean(value));
  if (!paths.length) return { ...receipt, photos: [] };
  try {
    const { data, error } = await client.storage.from(WAREHOUSE_RECEIPT_BUCKET)
      .createSignedUrls(paths, WAREHOUSE_RECEIPT_SIGNED_URL_TTL);
    if (error) throw error;
    const photos = (data || [])
      .map((item: any) => item?.signedUrl || null)
      .filter((value: unknown): value is string => typeof value === 'string' && /^https?:\/\//i.test(value));
    return { ...receipt, photos };
  } catch (error) {
    console.warn('[account-admin] warehouse receipt photo signing failed', error instanceof Error ? error.message : String(error));
    return { ...receipt, photos: [] };
  }
}

async function listReceipts(client: SupabaseClient) {
  const { data, error } = await client.from('warehouse_receipts')
    .select('id,batch_code,location,stage,latitude,longitude,photo_taken_at,gc_code_detected,gc_code,customer_name,barcode,label_metadata,ocr_text,ocr_confidence,ai_detected_items,auto_assigned,notes,received_at,created_by_name,directory_customer_id,directory_phone,consolidated,photos,shipment_id,scan_code,scan_type,verification_status,created_at:received_at')
    .order('received_at', { ascending: false }).limit(100);
  if (error) throw error;
  const items = await Promise.all((data ?? []).map((receipt: any) => secureWarehouseReceiptPhotos(client, receipt)));
  return { items, kind: 'receipt' };
}

async function listLogs(client: SupabaseClient) {
  const { data, error } = await client.from('staff_activity_log').select('id,staff_id,staff_name,action,target_id,details,created_at').order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return { items: data ?? [], kind: 'log' }
}

async function findCustomerRow(client: SupabaseClient, payload: JsonRecord) {
  const id = txt(payload.id)
  const phone = txt(payload.phone)
  const email = txt(payload.email)
  const code = normalizeGcCode(payload.gc_code ?? payload.code)
  if (id) {
    const { data, error } = await client.from('customer_directory').select('*').eq('id', id).maybeSingle()
    if (error) throw error
    if (data) return data as any
  }
  if (code) {
    const { data, error } = await client.from('customer_directory').select('*').or(`code.ilike.${code},gc_code.ilike.${code}`).limit(1).maybeSingle()
    if (error) throw error
    if (data) return data as any
  }
  if (phone) {
    const { data, error } = await client.from('customer_directory').select('*').or(`phone.eq.${phone},phone2.eq.${phone}`).maybeSingle()
    if (error) throw error
    if (data) return data as any
  }
  if (email) {
    const { data, error } = await client.from('customer_directory').select('*').ilike('email', email).maybeSingle()
    if (error) throw error
    if (data) return data as any
  }
  return null
}

async function createCustomerAuth(client: SupabaseClient, payload: JsonRecord, existingAuthUserId: string | null) {
  if (existingAuthUserId) {
    return { userId: existingAuthUserId, warning: null, loginEmail: null, temporaryPassword: null, invited: false }
  }

  const name = txt(payload.name) || 'Customer'
  const email = txt(payload.email)
  const loginEmail = email || 'gc-' + crypto.randomUUID() + '@customers.globall-cloud.internal'
  const phone = txt(payload.phone)
  const phone2 = txt(payload.phone2)
  // Only a real customer email can receive an invitation. Without one, create
  // a confirmed synthetic Auth email so GC-code/password login still works.
  const invite = Boolean(email) && bool(payload.send_invite, Boolean(email))
  const password = txt(payload.password) || randomPassword()

  try {
    if (invite && email) {
      const { data, error } = await client.auth.admin.inviteUserByEmail(email, {
        data: { full_name: name, phone: phone ?? '', phone2: phone2 ?? '', account_kind: 'customer' },
      })
      if (error) throw error
      const userId = data.user?.id ?? null
      if (!userId) throw new Error('Customer Auth invitation did not return a user')
      return { userId, warning: null, loginEmail: email, temporaryPassword: null, invited: true }
    }

    const attrs: Record<string, unknown> = {
      email: loginEmail,
      email_confirm: true,
      user_metadata: { full_name: name, phone: phone ?? '', phone2: phone2 ?? '', account_kind: 'customer' },
      password,
    }
    if (phone) {
      attrs.phone = phone
      attrs.phone_confirm = true
    }
    const { data, error } = await client.auth.admin.createUser(attrs as never)
    if (error) throw error
    const userId = data.user?.id ?? null
    if (!userId) throw new Error('Customer Auth account was not created')
    return { userId, warning: null, loginEmail, temporaryPassword: password, invited: false }
  } catch (err) {
    return {
      userId: null as string | null,
      warning: 'Customer Auth account was not created: ' + toErrorMessage(err),
      loginEmail: null,
      temporaryPassword: null,
      invited: false,
    }
  }
}

async function upsertCustomer(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, isSuperAdmin: boolean }) {
  if (!actor.isSuperAdmin) throw responseError('Only Super Admin can create customer accounts', 403)
  const name = txt(payload.name) || txt(payload.phone) || txt(payload.email) || 'Customer'
  const email = txt(payload.email)
  const phone = txt(payload.phone)
  const phone2 = txt(payload.phone2)
  const city = txt(payload.city)
  const deliveryLocation = txt(payload.delivery_location)
  const note = txt(payload.note)
  const managerStaffId = txt(payload.manager_staff_id)
  const existing = await findCustomerRow(client, payload)
  if (isChinaCustomer(existing)) throw responseError('China customer is staged inactive; use its dedicated registration workflow', 409)
  const requestedCode = payload.gc_code !== undefined || payload.code !== undefined ? normalizeGcCode(payload.gc_code ?? payload.code) : null
  if ((payload.gc_code !== undefined || payload.code !== undefined) && !requestedCode) throw responseError('GC code must match GC-### or GC-* format', 400)
  if (existing?.id && requestedCode) {
    const currentCode = normalizeGcCode(existing.code ?? existing.gc_code)
    if (currentCode && currentCode !== requestedCode) throw responseError('GC code is immutable after customer creation', 409)
  }
  const authResult = await createCustomerAuth(client, payload, existing?.auth_user_id ?? null)
  const newlyCreatedAuthUserId = authResult.userId && !existing?.auth_user_id ? authResult.userId : null
  const identity = requestedCode && !existing?.id ? { code: requestedCode, gc_code: requestedCode } : {}
  const base: JsonRecord = {
    name, email, phone, phone2, city, delivery_location: deliveryLocation,
    note, manager_staff_id: managerStaffId,
    is_active: typeof payload.is_active === 'boolean' ? payload.is_active : true,
    ...identity,
  }
  if (Object.prototype.hasOwnProperty.call(payload, 'whatsapp_phone')) base.whatsapp_phone = normalizeWhatsappPhone(payload.whatsapp_phone)
  if (Object.prototype.hasOwnProperty.call(payload, 'whatsapp_group_id')) base.whatsapp_group_id = normalizeWhatsappGroupId(payload.whatsapp_group_id)
  let saved: any
  try {
    const write = existing?.id
      ? client.from('customer_directory').update({ ...base, auth_user_id: authResult.userId ?? null }).eq('id', existing.id)
      : client.from('customer_directory').insert({ ...base, auth_user_id: authResult.userId ?? null })
    const result = await write.select('id,code,gc_code,name,phone,phone2,whatsapp_phone,whatsapp_group_name,whatsapp_group_id,purchase_first_name,purchase_last_name,email,city,delivery_location,note,auth_user_id,manager_staff_id,is_active,created_at,updated_at').single()
    if (result.error) throw result.error
    saved = result.data
  } catch (error) {
    if (newlyCreatedAuthUserId) await client.auth.admin.deleteUser(newlyCreatedAuthUserId).catch(() => undefined)
    throw error
  }
  await logActivity(client, actor.id, actor.name, existing?.id ? 'update_customer_account' : 'create_customer_account', String(saved.id), {
    email, phone, gc_code: saved.gc_code || saved.code || null,
    manager_staff_id: managerStaffId,
    auth_user_created: Boolean(authResult.userId && !existing?.auth_user_id),
    auth_invitation_sent: authResult.invited,
  })
  return {
    customer: canonicalCustomerIdentity(saved),
    auth_user_id: authResult.userId,
    warning: authResult.warning,
    status: authResult.userId ? 'linked' : 'saved_without_auth',
    login_email: authResult.loginEmail,
    temporary_password: authResult.temporaryPassword,
    invited: authResult.invited,
  }
}

async function queueExistingWarehouseReceiptNotifications(
  client: SupabaseClient,
  customerDirectoryId: string,
  customerUserId: string,
  gcCode: string
): Promise<{ checked: number; queued: number; skippedGcMismatch: number; disabled: boolean; warning: string | null }> {
  let checked = 0
  let queued = 0
  let eligible = 0
  let skippedGcMismatch = 0
  const pageSize = 100

  try {
    const { data: preferences, error: preferenceError } = await client
      .from('customer_notification_preferences')
      .select('in_app_enabled')
      .eq('customer_user_id', customerUserId)
      .maybeSingle()
    if (preferenceError) throw preferenceError
    if (preferences?.in_app_enabled === false) {
      return { checked: 0, queued: 0, skippedGcMismatch: 0, disabled: true, warning: null }
    }

    for (let offset = 0; ; offset += pageSize) {
      const { data: receipts, error: receiptError } = await client
        .from('warehouse_receipts')
        .select('id,batch_code,location,source_warehouse,warehouse,received_at,carton_count,weight_actual,photos,shipment_id,gc_code,gc_code_detected')
        .eq('directory_customer_id', customerDirectoryId)
        .order('received_at', { ascending: false })
        .range(offset, offset + pageSize - 1)
      if (receiptError) throw receiptError
      const rows = receipts || []
      if (!rows.length) break
      checked += rows.length

      const receiptIds = rows.map((receipt: JsonRecord) => txt(receipt.id)).filter((id): id is string => Boolean(id))
      const cartonByReceipt = new Map<string, Array<JsonRecord>>()
      if (receiptIds.length) {
        const { data: cartons, error: cartonError } = await client
          .from('warehouse_receipt_cartons')
          .select('receipt_id,gc_code,carton_code,carton_index,carton_total')
          .eq('customer_directory_id', customerDirectoryId)
          .in('receipt_id', receiptIds)
          .order('carton_index', { ascending: true })
        if (cartonError) throw cartonError
        for (const carton of cartons || []) {
          const receiptId = String(carton.receipt_id || '')
          if (!receiptId) continue
          const list = cartonByReceipt.get(receiptId) || []
          list.push(carton)
          cartonByReceipt.set(receiptId, list)
        }
      }

      const notifications: JsonRecord[] = []
      for (const receipt of rows as JsonRecord[]) {
        const receiptId = txt(receipt.id)
        if (!receiptId) continue
        const receiptCode = normalizeGcCode(receipt.gc_code_detected || receipt.gc_code || gcCode)
        // Never route old evidence to this login if its GC identity disagrees with the canonical directory account.
        if (!receiptCode || receiptCode !== gcCode) {
          skippedGcMismatch += 1
          continue
        }

        const cartonRows = (cartonByReceipt.get(receiptId) || []).filter((carton) => {
          const cartonCode = txt(carton.gc_code)
          return !cartonCode || normalizeGcCode(cartonCode) === gcCode
        })
        const cartonCodes = cartonRows.map((carton) => txt(carton.carton_code)).filter((value): value is string => Boolean(value))
        const metadataCount = Number(receipt.carton_count || 0)
        const cartonCount = Math.max(1, Number.isFinite(metadataCount) && metadataCount > 0 ? metadataCount : (cartonRows.length || 1))
        const weight = Number(receipt.weight_actual || 0) || 0
        const photoCount = Array.isArray(receipt.photos) ? receipt.photos.length : 0
        const receivedAtValue = receipt.received_at ? new Date(String(receipt.received_at)) : new Date()
        const receivedAt = Number.isFinite(receivedAtValue.getTime()) ? receivedAtValue : new Date()
        const localTime = new Intl.DateTimeFormat('ku-IQ', {
          dateStyle: 'medium',
          timeStyle: 'short',
          timeZone: 'Asia/Baghdad',
        }).format(receivedAt)
        const warehouse = String(receipt.location || receipt.source_warehouse || receipt.warehouse || 'warehouse')
        const cartonLine = cartonCodes.length
          ? `کۆدی کارتۆنەکان: ${cartonCodes.slice(0, 15).join(', ')}${cartonCodes.length > 15 ? ` و ${cartonCodes.length - 15} دانەی تر` : ''}`
          : 'کۆدی تاکەکارتۆن: لە تۆماری وەرگرتندا بەردەست نییە'
        const isDubaiWarehouse = /^(dubai|uae|united arab emirates|دوبەی|دوبی)$/i.test(warehouse.trim())
        const notificationBody = isDubaiWarehouse
          ? 'وردەکاری، وێنە و ژمارەی کارتۆن لە بەشی بارەکان ببینە.'
          : 'وردەکاری و بەڵگەی کاڵاکەت لە بەشی بارەکان ببینە.'

        notifications.push({
          customer_user_id: customerUserId,
          shipment_id: receipt.shipment_id ? String(receipt.shipment_id) : null,
          kind: 'warehouse_received',
          event_key: `warehouse_received:${receiptId}`,
          title: isDubaiWarehouse ? 'کاڵاکەت لە کۆگای دوبەی وەرگیرا' : 'کاڵاکەت لە کۆگا وەرگیرا',
          body: notificationBody,
          action_url: '/#shipmentsSection',
          read_at: null,
        })
      }

      eligible += notifications.length
      for (let start = 0; start < notifications.length; start += pageSize) {
        const batch = notifications.slice(start, start + pageSize)
        const { data: inserted, error: insertError } = await client
          .from('customer_notifications')
          .upsert(batch, { onConflict: 'customer_user_id,event_key', ignoreDuplicates: true })
          .select('id')
        if (insertError) throw insertError
        queued += inserted?.length || 0
      }
      if (rows.length < pageSize) break
    }
    return { checked, queued, skippedGcMismatch, disabled: false, warning: null }
  } catch (error) {
    const warning = error instanceof Error ? error.message : String(error)
    console.error('[account-admin] existing warehouse notification backfill failed:', warning)
    return { checked, queued, skippedGcMismatch, disabled: false, warning }
  }
}

async function findAuthUserByEmail(client: SupabaseClient, email: string) {
  const wanted = email.trim().toLowerCase()
  for (let page = 1; page <= 25; page += 1) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage: 1000 })
    if (error) throw error
    const users = data?.users || []
    const matches = users.filter((user: any) => String(user.email || '').trim().toLowerCase() === wanted)
    if (matches.length > 1) throw responseError('More than one Auth account matches this email; manual review is required', 409)
    if (matches.length === 1) return matches[0]
    if (users.length < 1000) return null
  }
  throw responseError('Auth account lookup exceeded the safe search limit; no customer data was changed', 503)
}

// opts.invite: the account is created for an activation link sent to the phone on file
// (inviteCustomers); the random password is never shown to anyone.
async function bindCustomerAuth(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, isSuperAdmin: boolean }, opts: { invite?: boolean } = {}) {
  if (!actor.isSuperAdmin) throw responseError('Only Super Admin can bind customer accounts', 403)
  const id = txt(payload.id)
  if (!id) throw responseError('Missing customer id', 400)
  const { data: customer, error: customerError } = await client.from('customer_directory').select('id,code,gc_code,name,email,phone,auth_user_id,is_active').eq('id', id).maybeSingle()
  if (customerError) throw customerError
  if (!customer) throw responseError('Customer not found', 404)
  if (customer.auth_user_id) throw responseError('This customer already has a linked Auth account. Re-binding is blocked to protect the existing password and session.', 409)
  if (customer.is_active !== true) throw responseError('Inactive customers cannot be bound', 400)
  const code = normalizeGcCode(customer.gc_code ?? customer.code)
  if (!code) throw responseError('Customer has no valid GC code', 400)
  const confirmedCode = normalizeGcCode(payload.confirmed_gc_code)
  if (payload.identity_verified !== true || confirmedCode !== code) {
    throw responseError('Verify the customer identity and re-enter the exact GC code before binding this account', 400)
  }

  let userId = ''
  let email = ''
  let password: string | null = null
  let linkMode: 'existing_auth' | 'new_auth' = 'new_auth'
  const existingAuthEmail = txt(payload.existing_auth_email)?.toLowerCase() || ''

  if (existingAuthEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(existingAuthEmail)) {
      throw responseError('Enter a valid existing customer login email', 400)
    }
    const existingUser = await findAuthUserByEmail(client, existingAuthEmail)
    if (!existingUser?.id || !existingUser.email) {
      throw responseError('No existing Auth account was found for this email. Clear the existing-email field only if a new GC login should be created.', 404)
    }
    if (!existingUser.email_confirmed_at) {
      throw responseError('This email account is not verified in Auth. Ask the customer to verify the email before linking it.', 409)
    }
    const accountKind = String(existingUser.user_metadata?.account_kind || existingUser.app_metadata?.account_kind || '').toLowerCase()
    if (accountKind === 'staff' || accountKind === 'admin' || accountKind === 'super_admin') {
      throw responseError('Staff Auth accounts cannot be linked to customer records', 403)
    }
    const { data: staffTarget, error: staffTargetError } = await client.from('staff').select('id').eq('id', String(existingUser.id)).maybeSingle()
    if (staffTargetError) throw staffTargetError
    if (staffTarget) throw responseError('This Auth account belongs to a staff record and cannot be linked as a customer', 403)
    const { data: otherCustomer, error: otherCustomerError } = await client.from('customer_directory').select('id').eq('auth_user_id', String(existingUser.id)).maybeSingle()
    if (otherCustomerError) throw otherCustomerError
    if (otherCustomer && String(otherCustomer.id) !== id) {
      throw responseError('This Auth account is already linked to another customer record', 409)
    }
    userId = String(existingUser.id)
    email = String(existingUser.email).trim().toLowerCase()
    linkMode = 'existing_auth'
  } else {
    password = txt(payload.password) || randomPassword(16)
    if (password.length < 12) throw responseError('Password must be at least 12 characters', 400)
    email = code.toLowerCase() + '@customers.globall-cloud.internal'
    const { data, error } = await client.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: customer.name || 'Customer', phone: customer.phone || '', account_kind: 'customer' },
    } as never)
    if (error) throw error
    userId = data.user?.id ?? ''
    if (!userId) throw new Error('Customer Auth account was not created')
  }

  const { data: linkedCustomer, error: linkError } = await client
    .from('customer_directory')
    .update({ auth_user_id: userId, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('is_active', true)
    .is('auth_user_id', null)
    .select('id')
    .maybeSingle()
  if (linkError || !linkedCustomer) {
    if (linkMode === 'new_auth' && userId) await client.auth.admin.deleteUser(userId).catch(() => undefined)
    if (linkError) throw linkError
    throw responseError('This customer was linked or deactivated by another staff member. Refresh the customer record before continuing.', 409)
  }

  const linkedRows = await client.from('shipment_customer_links').update({customer_user_id:userId,customer_gc_code:code,updated_at:new Date().toISOString()}).eq('customer_directory_id',id).select('shipment_id')
  const linkSyncWarning = linkedRows.error ? linkedRows.error.message : null
  if (linkSyncWarning) console.error('Customer account linked, but shipment memberships need repair:', linkSyncWarning)
  const receiptNotifications = await queueExistingWarehouseReceiptNotifications(client, id, userId, code)
  await logActivity(client, actor.id, actor.name, 'bind_customer_auth_account', id, {
    gc_code: code,
    auth_user_id: userId,
    link_mode: linkMode,
    auth_email_verified: linkMode === 'existing_auth',
    identity_verified: !opts.invite,
    identity_verified_by: actor.id,
    identity_verified_at: new Date().toISOString(),
    delivery: opts.invite ? 'activation_link_to_phone_on_file' : 'temporary_password',
    synthetic_email: email.endsWith('@customers.globall-cloud.internal'),
    shipment_links_updated: linkedRows.data?.length || 0,
    shipment_link_sync_warning: linkSyncWarning,
    existing_receipts_checked: receiptNotifications.checked,
    existing_receipt_notifications_queued: receiptNotifications.queued,
    existing_receipts_gc_mismatch_skipped: receiptNotifications.skippedGcMismatch,
    existing_receipt_notification_warning: receiptNotifications.warning,
    existing_receipt_notifications_disabled_by_preference: receiptNotifications.disabled,
  })
  return {
    ok: true,
    status: 'linked',
    link_mode: linkMode,
    identity_verified: true,
    customer_id: id,
    gc_code: code,
    auth_user_id: userId,
    login_email: email,
    temporary_password: password,
    shipment_links_updated: linkedRows.data?.length || 0,
    receipt_notifications_checked: receiptNotifications.checked,
    receipt_notifications_queued: receiptNotifications.queued,
    receipt_notifications_skipped_gc_mismatch: receiptNotifications.skippedGcMismatch,
    receipt_notifications_disabled: receiptNotifications.disabled,
    receipt_notification_warning: receiptNotifications.warning,
    warning: linkSyncWarning,
    note: linkMode === 'existing_auth'
      ? 'Existing verified Auth account linked. Password and existing sessions were not changed.'
      : 'Deliver this password securely; it is not shown again.',
  }
}

// ---------- onboarding: phone import and activation links (Super Admin) ----------
// Customers get their portal account through a single-use link sent on WhatsApp
// to the phone on file; the link lets them choose their own password
// (customer-activate). Only the SHA-256 of the link's token is stored.
const PORTAL_URL = 'https://globallcloud.com'
const ACTIVATION_DAYS = 7
const MAX_INVITES_PER_CALL = 25
const MAX_PHONE_ROWS = 2000
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Arabic-Indic and Persian digits, as typed on Kurdish and Arabic keyboards.
function asciiDigits(value: string): string {
  return Array.from(value, (ch) => {
    const c = ch.codePointAt(0) ?? 0
    if (c >= 0x660 && c <= 0x669) return String(c - 0x660)
    if (c >= 0x6F0 && c <= 0x6F9) return String(c - 0x6F0)
    return ch
  }).join('')
}

// A phone from a pasted list or a spreadsheet, as an international number.
// Local numbers are read as Iraqi (07xx / 7xx, also without the 0 that Excel
// drops), UAE (05x) or Chinese (1xx) mobiles; anything else needs its country code.
export function importPhone(value: unknown): string | null {
  const raw = asciiDigits(String(value ?? '').slice(0, 60).normalize('NFKC')).trim()
  if (!raw) return null
  let s = raw.replace(/[^\d+]/g, '')
  if (s.startsWith('00')) s = '+' + s.slice(2)
  if (s.lastIndexOf('+') > 0) return null
  if (!s.startsWith('+')) {
    if (/^07\d{9}$/.test(s)) s = '+964' + s.slice(1)
    else if (/^7\d{9}$/.test(s)) s = '+964' + s
    else if (/^9647\d{9}$/.test(s)) s = '+' + s
    else if (/^05\d{8}$/.test(s)) s = '+971' + s.slice(1)
    else if (/^9715\d{8}$/.test(s)) s = '+' + s
    else if (/^1[3-9]\d{9}$/.test(s)) s = '+86' + s
    else if (/^861[3-9]\d{9}$/.test(s)) s = '+' + s
    else return null
  }
  return /^\+[1-9]\d{7,14}$/.test(s) ? s : null
}

// GC code written loosely: GC370, gc-370, GC 0370, 370, ٣٧٠ -> GC-370.
export function importGc(value: unknown): string | null {
  const s = asciiDigits(String(value ?? '').slice(0, 40).normalize('NFKC')).toUpperCase().replace(/\s+/g, '')
  if (!s) return null
  const m = /^(?:G[^A-Z0-9]{0,2}C|CG)?[^A-Z0-9]{0,3}0*([1-9]\d{0,7})$/.exec(s)
  return m ? 'GC-' + m[1] : null
}

function activationToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32))
  let bin = ''
  for (const b of bytes) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}

const customerKey = (row: Record<string, unknown>) => importGc(row.gc_code) ?? importGc(row.code) ?? importGc(row.normalized_gc_code)

async function onboardingCustomers(client: SupabaseClient) {
  const rows: any[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await client.from('customer_directory')
      .select('id,code,gc_code,normalized_gc_code,name,phone,whatsapp_phone,auth_user_id,is_active,created_at')
      .order('created_at', { ascending: true }).order('id').range(from, from + 999)
    if (error) throw error
    rows.push(...(data ?? []))
    if ((data ?? []).length < 1000) break
  }
  return rows
}

// Preview (apply: false) or save (apply: true) a list of GC code + phone rows.
// A phone already on file is only replaced with overwrite: true.
async function importCustomerPhones(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null }, req: Request) {
  const input = Array.isArray(payload.rows) ? payload.rows : null
  if (!input || !input.length) throw responseError('Add at least one row (GC code and phone).', 400, req)
  if (input.length > MAX_PHONE_ROWS) throw responseError(`At most ${MAX_PHONE_ROWS} rows at a time.`, 400, req)
  const apply = payload.apply === true
  const overwrite = payload.overwrite === true
  const customers = await onboardingCustomers(client)
  const byGc = new Map<string, any>()
  const owners = new Map<string, Set<string>>()
  const own = (phone: string | null, gc: string | null) => { if (phone && gc) { if (!owners.has(phone)) owners.set(phone, new Set()); owners.get(phone)!.add(gc) } }
  for (const c of customers) {
    const k = customerKey(c)
    if (!k) continue
    // Two directory records can normalize to the same code (e.g. leading zeros).
    // Do not pick the first one when that happens.
    byGc.set(k, byGc.has(k) ? null : c)
    own(importPhone(c.phone), k); own(importPhone(c.whatsapp_phone), k)
  }
  const parsed = input.map((r: any, i: number) => {
    // Validate the entire cell before limiting what is echoed in an error row.
    // Keep legitimate local formatting, but never join two values or a formula.
    const rawGc = String(r?.gc_code ?? r?.code ?? '').trim()
    const rawPhone = String(r?.phone ?? '').trim()
    const multiple = r?.multiple_values === true
    const gc = !multiple && rawGc.length <= 40 && !/[\r\n=]/.test(rawGc) ? importGc(rawGc) : null
    const validCell = !multiple && rawPhone.length <= 60 && /^[0-9+(). \u200e\u200f\u061c\u2010-\u2015-]+$/.test(asciiDigits(rawPhone.normalize('NFKC')))
    return { line: Number.isInteger(r?.line) ? r.line : i + 1, rawGc: rawGc.slice(0, 40), rawPhone: rawPhone.slice(0, 60),
      gc, phone: validCell ? importPhone(rawPhone) : null, multiple }
  })
  const filePhones = new Map<string, Set<string>>()
  for (const p of parsed) {
    if (!p.gc || !p.phone) continue
    if (!filePhones.has(p.gc)) filePhones.set(p.gc, new Set())
    filePhones.get(p.gc)!.add(p.phone)
    own(p.phone, p.gc)
  }
  const seen = new Set<string>()
  const rows = parsed.map((p) => {
    const customer = p.gc ? byGc.get(p.gc) ?? null : null
    let status: string
    if (p.multiple) status = 'multiple_values'
    else if (!p.gc) status = 'invalid_gc'
    else if (!p.phone) status = 'invalid_phone'
    else if ((filePhones.get(p.gc)?.size ?? 0) > 1) status = 'conflict'
    else if (seen.has(p.gc)) status = 'duplicate'
    else if (!customer) status = byGc.has(p.gc) ? 'ambiguous_gc' : 'not_found'
    else {
      seen.add(p.gc)
      const current = importPhone(customer.phone)
      if (current === p.phone || (!txt(customer.phone) && importPhone(customer.whatsapp_phone) === p.phone)) status = 'same'
      else if (!txt(customer.phone)) status = 'new'
      else status = overwrite ? 'change' : 'different'
    }
    const shared = p.phone ? [...(owners.get(p.phone) ?? [])].filter((g) => g !== p.gc) : []
    const whatsapp = importPhone(customer?.whatsapp_phone)
    return {
      line: p.line, gc_code: normalizeGcCode(customer?.gc_code ?? customer?.code) ?? p.gc ?? p.rawGc,
      phone: p.phone ?? p.rawPhone, status,
      customer_id: customer?.id ?? null, name: customer?.name ?? null, current_phone: customer?.phone ?? null,
      inactive: customer ? customer.is_active !== true : false, shared_with: shared.slice(0, 5),
      separate_whatsapp: Boolean(whatsapp && whatsapp !== p.phone),
      _before: customer ? {
        phone: customer.phone ?? null, whatsapp_phone: customer.whatsapp_phone ?? null,
        gc_code: customer.gc_code ?? null, code: customer.code ?? null, normalized_gc_code: customer.normalized_gc_code ?? null,
        is_active: customer.is_active ?? null, auth_user_id: customer.auth_user_id ?? null,
      } : null,
    }
  })
  // Bind the preview to the operator, inputs, overwrite setting and the directory
  // values that produced it. Reject a stale batch before starting any updates.
  // The digest is a revision check only. Authorization remains Super Admin only.
  const reviewId = await sha256Hex(JSON.stringify([actor.id, overwrite, parsed, rows]))
  if (apply && payload.review_id !== reviewId) {
    throw responseError('The contact list changed or the review is missing. Refresh and review again.', 409, req)
  }
  if (apply) {
    const todo = rows.filter((r) => r.status === 'new' || r.status === 'change')
    for (let i = 0; i < todo.length; i += 20) {
      await Promise.all(todo.slice(i, i + 20).map(async (r) => {
        // Also protect the interval between checking the batch and writing this row.
        if (!r._before || !r.customer_id) { r.status = 'changed_meanwhile'; return }
        let q = client.from('customer_directory').update({ phone: r.phone }).eq('id', r.customer_id)
        for (const [column, value] of Object.entries(r._before)) {
          q = value === null ? q.is(column, null) : q.eq(column, value)
        }
        const { data, error } = await q.select('id')
        if (error) { r.status = 'failed'; console.error('phone import row failed', toErrorMessage(error)); return }
        r.status = (data ?? []).length ? (r.status === 'new' ? 'set' : 'changed') : 'changed_meanwhile'
      }))
    }
  }
  const out = rows.map(({ _before, ...r }) => r)
  const summary: Record<string, number> = {}
  for (const r of out) summary[r.status] = (summary[r.status] ?? 0) + 1
  if (apply) await logActivity(client, actor.id, actor.name, 'import_customer_phones', null, { rows: out.length, overwrite, ...summary })
  return { ok: true, applied: apply, overwrite, review_id: reviewId, summary, rows: out }
}

// Customers for the onboarding screen, with their activation-link history.
// A single customer may have the same number twice. Only distinct owners count.
// Include inactive records, since their old phone numbers may still be on file.
function sharedInviteNumbers(customers: any[]) {
  const owners = new Map<string, string>()
  const shared = new Set<string>()
  for (const c of customers) {
    for (const phone of [importPhone(c.whatsapp_phone), importPhone(c.phone)]) {
      if (!phone) continue
      if (owners.has(phone) && owners.get(phone) !== c.id) shared.add(phone)
      else owners.set(phone, c.id)
    }
  }
  return shared
}

async function invitationHistory(client: SupabaseClient, ids?: string[]) {
  const links = new Map<string, any>()
  const now = Date.now()
  for (let from = 0; ; from += 1000) {
    let query = client.from('customer_activation_links')
      .select('directory_customer_id,created_at,expires_at,used_at,revoked_at')
    if (ids) query = query.in('directory_customer_id', ids)
    const { data, error } = await query.order('created_at', { ascending: false }).order('id', { ascending: false }).range(from, from + 999)
    if (error) throw error
    for (const r of data ?? []) {
      const k = String(r.directory_customer_id)
      // The newest link decides whether one is still waiting to be opened.
      const cur = links.get(k) ?? { links: 0, last_sent_at: r.created_at, expires_at: r.expires_at, open: !r.used_at && !r.revoked_at && Date.parse(String(r.expires_at)) > now, activated_at: null }
      cur.links += 1
      if (r.used_at && (!cur.activated_at || String(r.used_at) > String(cur.activated_at))) cur.activated_at = r.used_at
      links.set(k, cur)
    }
    if ((data ?? []).length < 1000) break
  }
  return links
}

async function listInvites(client: SupabaseClient) {
  const customers = await onboardingCustomers(client)
  const links = await invitationHistory(client)
  const shared = sharedInviteNumbers(customers)
  return {
    ok: true, expires_in_days: ACTIVATION_DAYS,
    customers: customers.map((c) => ({
      // Use the exact login code, including leading zeros, as in bindCustomerAuth.
      id: c.id, gc_code: normalizeGcCode(c.gc_code ?? c.code), name: c.name ?? null,
      phone: importPhone(c.whatsapp_phone) ?? importPhone(c.phone), raw_phone: txt(c.phone),
      shared_phone: shared.has(importPhone(c.whatsapp_phone) ?? importPhone(c.phone) ?? ''),
      has_account: Boolean(c.auth_user_id), is_active: c.is_active === true,
      invite: links.get(String(c.id)) ?? null,
    })),
  }
}

async function inviteOne(client: SupabaseClient, customer: any, id: string, actor: { id: string, name: string | null }) {
  const code = customer ? normalizeGcCode(customer.gc_code ?? customer.code) : null
  const base = { id, gc_code: code, name: customer?.name ?? null }
  if (!customer) return { ...base, status: 'skipped', reason: 'not_found' }
  if (customer.is_active !== true) return { ...base, status: 'skipped', reason: 'inactive' }
  if (!code) return { ...base, status: 'skipped', reason: 'no_gc' }
  const phone = importPhone(customer.whatsapp_phone) ?? importPhone(customer.phone)
  if (!phone) return { ...base, status: 'skipped', reason: 'no_phone' }
  try {
    let userId = txt(customer.auth_user_id)
    let created = false
    if (!userId) {
      const bound = await bindCustomerAuth(client, { id, identity_verified: true, confirmed_gc_code: code, password: randomPassword(32) },
        { id: actor.id, name: actor.name, isSuperAdmin: true }, { invite: true })
      userId = txt((bound as JsonRecord).auth_user_id)
      if (!userId) throw new Error('Customer account was not created')
      created = true
    } else {
      const { data: staffTarget, error } = await client.from('staff').select('id').eq('id', userId).maybeSingle()
      if (error) throw error
      if (staffTarget) return { ...base, phone, status: 'skipped', reason: 'staff_account' }
    }
    const now = new Date()
    // One open link per customer: a new link replaces the one not used yet.
    const revoked = await client.from('customer_activation_links').update({ revoked_at: now.toISOString() })
      .eq('directory_customer_id', id).is('used_at', null).is('revoked_at', null)
    if (revoked.error) throw revoked.error
    const token = activationToken()
    const expiresAt = new Date(now.getTime() + ACTIVATION_DAYS * 86400_000).toISOString()
    const saved = await client.from('customer_activation_links').insert({
      directory_customer_id: id, auth_user_id: userId, token_hash: await sha256Hex(token), phone,
      expires_at: expiresAt, created_by: actor.id, created_at: now.toISOString(),
    }).select('id').single()
    if (saved.error) throw saved.error
    await logActivity(client, actor.id, actor.name, 'customer_activation_link_created', id, { gc_code: code, created_account: created, expires_at: expiresAt, phone_end: phone.slice(-4) })
    return { ...base, phone, status: 'invited', created_account: created, link: `${PORTAL_URL}/#activate=${token}`, expires_at: expiresAt }
  } catch (err) {
    let message = toErrorMessage(err)
    if (err instanceof Response) message = await err.clone().json().then((b: any) => String(b?.error || 'failed')).catch(() => 'failed')
    console.error('customer invite failed', id, message)
    return { ...base, phone, status: 'failed', reason: message.slice(0, 200) }
  }
}

// Create the portal account where missing and a fresh activation link, for up to
// 25 customers per call. The links are returned once; only their hashes are kept.
async function inviteCustomers(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null }) {
  const ids = Array.isArray(payload.ids) ? [...new Set(payload.ids.map((v) => String(v ?? '').trim().toLowerCase()).filter((v) => UUID_RE.test(v)))] : []
  if (!ids.length) throw responseError('Choose at least one customer.', 400)
  if (ids.length > MAX_INVITES_PER_CALL) throw responseError(`At most ${MAX_INVITES_PER_CALL} customers per request.`, 400)
  // Recheck before binding an account or replacing an outstanding link.
  // Older consoles may omit the preview for unambiguous destinations only.
  const review = new Map<string, JsonRecord>()
  if (payload.review !== undefined) {
    if (!Array.isArray(payload.review) || payload.review.length !== ids.length) throw responseError('Review the selected customers again.', 400)
    for (const entry of payload.review) {
      if (!entry || !ids.includes(entry.id) || review.has(entry.id)) throw responseError('Invalid recipient review.', 400)
      review.set(entry.id, entry)
    }
  }
  const customers = await onboardingCustomers(client)
  const shared = sharedInviteNumbers(customers)
  const byId = new Map(customers.map(c => [String(c.id).toLowerCase(), c]))
  const history = await invitationHistory(client, ids)
  const results = []
  for (const id of ids) {
    const c = byId.get(id)
    const current = history.get(id)
    const expected = review.get(id)
    const gc = c ? normalizeGcCode(c.gc_code ?? c.code) : null
    const phone = importPhone(c?.whatsapp_phone) ?? importPhone(c?.phone)
    const skip = (reason: string) => ({ id, gc_code: gc, status: 'skipped', reason })
    if (current?.activated_at) results.push(skip('already_activated'))
    else if (expected && (!c || expected.gc_code !== gc || expected.phone !== phone ||
      expected.has_account !== Boolean(c.auth_user_id) || expected.last_link_at !== (current?.last_sent_at ?? null))) {
      results.push(skip('recipient_changed'))
    } else if (phone && shared.has(phone) && !(ids.length === 1 && expected && payload.confirm_shared === true)) {
      results.push(skip('shared_phone'))
    } else results.push(await inviteOne(client, c ?? null, id, actor))
  }
  const summary: Record<string, number> = {}
  for (const r of results) summary[r.status] = (summary[r.status] ?? 0) + 1
  return { ok: true, results, summary, expires_in_days: ACTIVATION_DAYS }
}

async function updateCustomer(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, isSuperAdmin: boolean }) {
  const id = txt(payload.id)
  if (!id) throw responseError('Missing customer id', 400)
  if (!actor.isSuperAdmin && (
    txt(payload.email) !== null || txt(payload.password) !== null ||
    payload.gc_code !== undefined || payload.code !== undefined ||
    Object.prototype.hasOwnProperty.call(payload, 'whatsapp_phone') ||
    Object.prototype.hasOwnProperty.call(payload, 'whatsapp_group_id')
  )) {
    throw responseError('Email, password, GC code, and WhatsApp identity are managed by Super Admin only', 403)
  }
  const updates: JsonRecord = {}
  for (const key of ['name', 'email', 'phone', 'phone2', 'city', 'delivery_location', 'note', 'manager_staff_id'] as const) {
    if (!actor.isSuperAdmin && key === 'email') continue
    const value = txt(payload[key])
    if (value !== null) updates[key] = value
  }
  if (typeof payload.is_active === 'boolean') updates.is_active = payload.is_active
  if (actor.isSuperAdmin && Object.prototype.hasOwnProperty.call(payload, 'whatsapp_phone')) updates.whatsapp_phone = normalizeWhatsappPhone(payload.whatsapp_phone)
  if (actor.isSuperAdmin && Object.prototype.hasOwnProperty.call(payload, 'whatsapp_group_id')) updates.whatsapp_group_id = normalizeWhatsappGroupId(payload.whatsapp_group_id)
  let requestedCode: string | null = null
  if (actor.isSuperAdmin && (payload.gc_code !== undefined || payload.code !== undefined)) {
    requestedCode = normalizeGcCode(payload.gc_code ?? payload.code)
    if (!requestedCode) throw responseError('GC code must match GC-### or GC-* format', 400)
  }

  const { data: current, error: currentErr } = await client.from('customer_directory').select('id,auth_user_id,code,gc_code').eq('id', id).maybeSingle()
  if (currentErr) throw currentErr
  if (!current) throw responseError('Customer not found', 404)
  if (isChinaCustomer(current) && (payload.is_active === true || txt(payload.password) || requestedCode)) throw responseError('China customer activation is not yet available', 409)
  if (requestedCode) {
    const currentCode = normalizeGcCode(current.code ?? current.gc_code)
    if (currentCode && currentCode !== requestedCode) throw responseError('GC code is immutable after customer creation', 409)
  }

  if (current.auth_user_id && actor.isSuperAdmin) {
    const authUpdate: Record<string, unknown> = {}
    const name = txt(payload.name)
    const email = txt(payload.email)
    const phone = txt(payload.phone)
    const phone2 = txt(payload.phone2)
    const whatsappPhoneWasUpdated = Object.prototype.hasOwnProperty.call(updates, 'whatsapp_phone')
    if (name || phone || phone2 || whatsappPhoneWasUpdated) {
      authUpdate.user_metadata = {
        full_name: name, phone: phone ?? '', phone2: phone2 ?? '',
        ...(whatsappPhoneWasUpdated ? { whatsapp_phone: String(updates.whatsapp_phone ?? '') } : {}),
        account_kind: 'customer'
      }
    }
    if (email) authUpdate.email = email
    if (phone) authUpdate.phone = phone
    const password = txt(payload.password)
    if (password) authUpdate.password = password
    if (Object.keys(authUpdate).length) {
      const { error } = await client.auth.admin.updateUserById(String(current.auth_user_id), authUpdate as never)
      if (error) throw error
    }
  }

  const { data: updated, error } = await client.from('customer_directory').update(updates).eq('id', id).select('id,code,gc_code,name,phone,phone2,whatsapp_phone,whatsapp_group_name,whatsapp_group_id,purchase_first_name,purchase_last_name,email,city,delivery_location,note,auth_user_id,manager_staff_id,is_active,created_at,updated_at').single()
  if (error) throw error
  const auditDetails: JsonRecord = { ...updates }
  if (Object.prototype.hasOwnProperty.call(auditDetails, 'whatsapp_phone')) {
    auditDetails.whatsapp_phone_updated = true
    delete auditDetails.whatsapp_phone
  }
  if (Object.prototype.hasOwnProperty.call(auditDetails, 'whatsapp_group_id')) {
    auditDetails.whatsapp_group_linked = Boolean(auditDetails.whatsapp_group_id)
    delete auditDetails.whatsapp_group_id
  }
  await logActivity(client, actor.id, actor.name, 'update_customer_account', id, auditDetails)
  return canonicalCustomerIdentity(updated)
}

async function archiveCustomer(client: SupabaseClient, payload: JsonRecord, staffId: string, staffName: string | null) {
  const id = txt(payload.id)
  if (!id) throw responseError('Missing customer id', 400)
  const hardDeleteAuth = bool(payload.hard_delete_auth, false)
  const { data: current, error: currentErr } = await client.from('customer_directory').select('id,auth_user_id').eq('id', id).maybeSingle()
  if (currentErr) throw currentErr
  if (!current) throw responseError('Customer not found', 404)
  let authWarning: string | null = null
  if (hardDeleteAuth && current.auth_user_id) {
    try { const { error } = await client.auth.admin.deleteUser(String(current.auth_user_id)); if (error) throw error } catch (err) { authWarning = `Linked Auth user deletion failed: ${toErrorMessage(err)}` }
  }
  const { data: updated, error } = await client.from('customer_directory').update({ is_active: false, auth_user_id: hardDeleteAuth ? null : current.auth_user_id ?? null }).eq('id', id).select('id,code,name,phone,phone2,email,city,delivery_location,note,auth_user_id,manager_staff_id,is_active,created_at,updated_at').single()
  if (error) throw error
  await logActivity(client, staffId, staffName, 'archive_customer_account', id, { hard_delete_auth: hardDeleteAuth })
  return { ...updated, warning: authWarning }
}

async function createStaff(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, isSuperAdmin: boolean }) {
  if (!actor.isSuperAdmin) throw responseError('Only Super Admin can create staff accounts', 403)
  const email = txt(payload.email)
  const fullName = txt(payload.full_name) || txt(payload.name) || email || 'Staff member'
  const branch = txt(payload.branch) || 'all'
  const role = txt(payload.role) || 'admin'
  const password = txt(payload.password) || randomPassword()
  const invite = bool(payload.send_invite, Boolean(email))
  if (!email) throw responseError('Staff email is required', 400)
  if (!['admin','accountant','super_admin','finance','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','driver','delivery'].includes(role)) throw responseError('Invalid staff role', 400)
  let userId: string | null = txt(payload.id)
  if (!userId) {
    if (invite) {
      const { data, error } = await client.auth.admin.inviteUserByEmail(email, { data: { full_name: fullName, role, branch, account_kind: 'staff' } })
      if (error) throw error
      userId = data.user?.id ?? null
    } else {
      const { data, error } = await client.auth.admin.createUser({ email, password, email_confirm: true, user_metadata: { full_name: fullName, role, branch, account_kind: 'staff' } } as never)
      if (error) throw error
      userId = data.user?.id ?? null
    }
  }
  if (!userId) throw new Error('Failed to create staff auth user')
  const { data: row, error } = await client.from('staff').upsert({ id: userId, full_name: fullName, email, role, branch, is_active: true }, { onConflict: 'id' }).select('id,full_name,email,role,branch,is_active,created_at,updated_at').single()
  if (error) throw error
  await logActivity(client, actor.id, actor.name, 'create_staff_account', row.id, { email, role, branch })
  return { staff: row, auth_user_id: userId, status: invite ? 'invited' : 'created' }
}

async function updateStaff(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, isSuperAdmin: boolean }) {
  const id = txt(payload.id)
  if (!id) throw responseError('Missing staff id', 400)
  const { data: current, error: currentErr } = await client.from('staff').select('id,full_name,email,role,branch,is_active').eq('id', id).maybeSingle()
  if (currentErr) throw currentErr
  if (!current) throw responseError('Staff member not found', 404)
  if (!actor.isSuperAdmin && (txt(payload.password) !== null || (txt(payload.email) !== null && txt(payload.email) !== txt(current.email)))) {
    throw responseError('Email and password are managed by Super Admin only', 403)
  }
  if (current.role === 'super_admin' && !actor.isSuperAdmin) throw responseError('Only Super Admin can modify a Super Admin', 403)
  if (id === actor.id && payload.is_active === false) throw responseError('You cannot deactivate your own Super Admin session', 400)
  const nextRole = txt(payload.role)
  if (nextRole && !['admin','accountant','super_admin','finance','warehouse','warehouse_china','warehouse_uae','warehouse_erbil','operations','driver','delivery'].includes(nextRole)) throw responseError('Invalid staff role', 400)
  if (id === actor.id && nextRole && nextRole !== current.role) throw responseError('You cannot change your own role', 400)
  if (nextRole === 'super_admin' && !actor.isSuperAdmin) throw responseError('Only Super Admin can grant Super Admin role', 403)
  const updates: JsonRecord = {}
  for (const key of ['full_name', 'role', 'branch'] as const) { const value = txt(payload[key]); if (value !== null) updates[key] = value }
  if (typeof payload.is_active === 'boolean') updates.is_active = payload.is_active
  const email = txt(payload.email)
  const password = txt(payload.password)
  if (actor.isSuperAdmin && email) updates.email = email
  if (actor.isSuperAdmin && (email || password || txt(payload.full_name) || txt(payload.role) || txt(payload.branch))) {
    const authUpdate: JsonRecord = {}
    const metadata: JsonRecord = { account_kind: 'staff' }
    const nextName = txt(payload.full_name)
    const nextRole = txt(payload.role)
    const nextBranch = txt(payload.branch)
    if (nextName) metadata.full_name = nextName
    if (nextRole) metadata.role = nextRole
    if (nextBranch) metadata.branch = nextBranch
    if (Object.keys(metadata).length) authUpdate.user_metadata = metadata
    if (email) authUpdate.email = email
    if (password) authUpdate.password = password
    const { error } = await client.auth.admin.updateUserById(id, authUpdate as never)
    if (error) throw error
  }
  const { data: row, error } = await client.from('staff').update(updates).eq('id', id).select('id,full_name,email,role,branch,is_active,created_at,updated_at').single()
  if (error) throw error
  await logActivity(client, actor.id, actor.name, 'update_staff_account', id, { old: { full_name: current.full_name, role: current.role, branch: current.branch, is_active: current.is_active }, new: row })
  return row
}

async function deleteStaff(client: SupabaseClient, payload: JsonRecord, actor: { id: string, name: string | null, isSuperAdmin: boolean }) {
  const id = txt(payload.id)
  if (!id) throw responseError('Missing staff id', 400)
  if (id === actor.id) throw responseError('You cannot deactivate your own account', 400)
  const { data: current, error: currentErr } = await client.from('staff').select('id,role,is_active').eq('id', id).maybeSingle()
  if (currentErr) throw currentErr
  if (!current) throw responseError('Staff member not found', 404)
  if (current.role === 'super_admin' && !actor.isSuperAdmin) throw responseError('Only Super Admin can deactivate a Super Admin', 403)
  let authWarning: string | null = null
  try { await client.auth.admin.deleteUser(id) } catch (err) { authWarning = `Auth user deletion failed: ${toErrorMessage(err)}` }
  const { error } = await client.from('staff').update({ is_active: false }).eq('id', id)
  if (error) throw error
  await logActivity(client, actor.id, actor.name, 'deactivate_staff_account', id, null)
  return { ok: true, warning: authWarning }
}

async function lookupCustomer(client: SupabaseClient, payload: JsonRecord) {
  const id = txt(payload.directory_customer_id)
  const phone = txt(payload.customer_phone)
  const code = normalizeGcCode(payload.customer_code)
  if (id) { const { data, error } = await client.from('customer_directory').select('id,name,code,gc_code,phone,auth_user_id').eq('id', id).maybeSingle(); if (error) throw error; return data ? canonicalCustomerIdentity(data) : null }
  if (code) {
    const { data, error } = await client.from('customer_directory').select('id,name,code,gc_code,phone,auth_user_id').or(`code.ilike.${code},gc_code.ilike.${code}`).limit(1).maybeSingle()
    if (error) throw error
    if (data) return canonicalCustomerIdentity(data)
  }
  if (phone) { const { data, error } = await client.from('customer_directory').select('id,name,code,gc_code,phone,auth_user_id').or(`phone.eq.${phone},phone2.eq.${phone}`).maybeSingle(); if (error) throw error; return data ? canonicalCustomerIdentity(data) : null }
  return null
}

async function createReceipt(client: SupabaseClient, payload: JsonRecord, files: File[], actor: { id: string, name: string | null }) {
  const batchCode = txt(payload.batch_code)
  const location = txt(payload.location) || 'Dubai'
  const notes = txt(payload.notes)
  const shipmentId = txt(payload.shipment_id)
  const idempotencyKey = txt(payload.idempotency_key)
  const stage = txt(payload.stage) || 'received'
  const stageValues = ['received', 'china_received', 'uae_arrived', 'erbil_arrived', 'delivery_proof']
  const latitude = decimal(payload.latitude)
  const longitude = decimal(payload.longitude)
  const ocrConfidence = decimal(payload.ocr_confidence)
  const gcCode = normalizeGcCode(payload.gc_code_detected || payload.scan_code || payload.customer_code)
  const ocrText = txt(payload.ocr_text)
  const photoTakenAt = txt(payload.photo_taken_at) || new Date().toISOString()
  if (!batchCode) throw responseError('Missing batch_code', 400)
  if (!stageValues.includes(stage)) throw responseError('Unsupported receipt stage', 400)
  if ((latitude === null) !== (longitude === null) || (latitude !== null && (latitude < -90 || latitude > 90 || longitude! < -180 || longitude! > 180))) throw responseError('Invalid receipt coordinates', 400)
  if (ocrConfidence !== null && (ocrConfidence < 0 || ocrConfidence > 100)) throw responseError('Invalid OCR confidence', 400)
  if (files.length > 8) throw responseError('Maximum 8 photos per receipt', 400)
  if (idempotencyKey) {
    const { data: existing, error: existingError } = await client.from('warehouse_receipts').select('id,batch_code,location,stage,latitude,longitude,photo_taken_at,gc_code_detected,ocr_text,ocr_confidence,ai_detected_items,auto_assigned,notes,received_at,created_by_name,directory_customer_id,directory_phone,consolidated,photos,shipment_id,scan_code,scan_type,verification_status,created_at').eq('idempotency_key', idempotencyKey).maybeSingle()
    if (existingError) throw existingError
    if (existing) { const receipt = await secureWarehouseReceiptPhotos(client, existing); return { receipt, customer: null, uploaded_urls: receipt.photos || [], notification_created: false, reused: true } }
  }
  const customer = await lookupCustomer(client, payload)
  const bucket = 'warehouse-receipts'
  const uploadedPaths: string[] = []
  for (const file of files) {
    if (!file.type.startsWith('image/')) throw responseError('Only image uploads are allowed', 400)
    if (file.size > 10 * 1024 * 1024) throw responseError('Each receipt photo must be 10MB or smaller', 400)
    const safeName = (file.name || 'photo').replace(/[^a-zA-Z0-9._-]+/g, '_')
    const path = `${batchCode}/${stage}/${crypto.randomUUID()}-${safeName}`
    const { error: uploadErr } = await client.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false })
    if (uploadErr) throw uploadErr
    uploadedPaths.push(path)
  }
  const { data: row, error } = await client.from('warehouse_receipts').insert({ batch_code: batchCode, location, stage, latitude, longitude, photo_taken_at: photoTakenAt, gc_code_detected: gcCode, ocr_text: ocrText, ocr_confidence: ocrConfidence, ai_detected_items: [], auto_assigned: Boolean(gcCode && customer), idempotency_key: idempotencyKey, shipment_id: shipmentId, scan_code: gcCode, scan_type: gcCode ? 'barcode' : 'qr', notes, directory_customer_id: customer?.id ?? null, directory_phone: customer?.phone ?? txt(payload.customer_phone) ?? null, created_by: actor.id, created_by_name: actor.name, photos: uploadedPaths, consolidated: false }).select('id,batch_code,location,stage,latitude,longitude,photo_taken_at,gc_code_detected,ocr_text,ocr_confidence,ai_detected_items,auto_assigned,notes,received_at,created_by_name,directory_customer_id,directory_phone,consolidated,photos,shipment_id,scan_code,scan_type,verification_status,created_at').single()
  if (error) throw error
  let notificationCreated = false
  if (customer?.auth_user_id) {
    const { error: notificationError } = await client.from('customer_notifications').insert({ customer_user_id: customer.auth_user_id, shipment_id: shipmentId, kind: 'warehouse_received', title: 'کارگۆکەت لە کۆگا وەرگیرا', body: `کارگۆکەت ${gcCode || batchCode} لە ${location} وەرگیرا. ${uploadedPaths.length} وێنە بەردەستە.`, action_url: shipmentId ? `/tracking-integration.html?id=${encodeURIComponent(shipmentId)}` : null, event_key: `warehouse_received:${row.id}` })
    if (notificationError) console.error('warehouse receipt notification failed', notificationError.message)
    else notificationCreated = true
  }
  await logActivity(client, actor.id, actor.name, 'create_warehouse_receipt', String(row.id), { batch_code: batchCode, location, stage, photo_count: uploadedPaths.length, gc_code_detected: gcCode, notification_created: notificationCreated })
  const receipt = await secureWarehouseReceiptPhotos(client, row)
  return { receipt, customer, uploaded_urls: receipt.photos || [], notification_created: notificationCreated }
}


async function searchCustomerDirectory(client: SupabaseClient, rawQuery: unknown) {
  const raw = txt(rawQuery)
  if (!raw) return []
  const query = raw.normalize('NFKC').replace(/\s+/g, ' ').slice(0, 80)
  if (query.length < 2) return []
  // Escape LIKE wildcards so a typed %, _ or \ is matched literally.
  const escaped = query.replace(/[\\%_]/g, (ch) => '\\' + ch)
  const pattern = '%' + escaped + '%'
  const columns = 'id,code,gc_code,normalized_gc_code,name,phone,phone2,whatsapp_phone,city,delivery_location,is_active,auth_user_id'
  const fields = ['name', 'code', 'gc_code', 'normalized_gc_code', 'phone', 'phone2', 'whatsapp_phone']
  const results = await Promise.all(fields.map((field) =>
    client.from('customer_directory').select(columns).eq('is_active', true).ilike(field, pattern).limit(8)
  ))
  const found = new Map<string, any>()
  for (const result of results) {
    if (result.error) throw result.error
    for (const row of result.data || []) found.set(String((row as any).id), canonicalCustomerIdentity(row as any))
  }
  return [...found.values()].slice(0, 12)
}

async function listActiveCustomerShipments(client: SupabaseClient, customer: Record<string, any>) {
  const customerId = String(customer.id || '')
  if (!customerId) return []
  const code = normalizeGcCode(customer.gc_code ?? customer.code)
  let query = client.from('shipments')
    .select('id,tracking_id,tracking_number,created_at,status,operational_status,origin_key,dest_key,external_reference,eta')
    .is('archived_at', null)
    .order('created_at', { ascending: false })
    .limit(40)
  if (code) query = query.or('directory_customer_id.eq.' + customerId + ',customer_gc_code.eq.' + code)
  else query = query.eq('directory_customer_id', customerId)
  const result = await query
  if (result.error) throw result.error
  const terminal = new Set(['delivered', 'completed', 'cancelled', 'archived', 'void'])
  return (result.data || []).filter((row: any) => {
    const status = String(row.operational_status || row.status || '').toLowerCase()
    return !terminal.has(status)
  })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) })
  try {
    const actor = await getActor(req)
    const { serviceClient, staffRow, canRead, canReadOperations, canWrite, canChat, isSuperAdmin } = actor
    const url = new URL(req.url)
    if (req.method === 'GET') {
      const kind = normalizeKind(url.searchParams.get('kind'))
      if (kind === 'receipt' && canReadOperations) return json(await listReceipts(serviceClient), {}, req)
      if (kind === 'customer_match' && canReadOperations) {
        const query = txt(url.searchParams.get('q') || url.searchParams.get('code'))
        if (!query || query.length < 2) return json({ customer: null, customers: [], shipments: [], error: 'Enter at least 2 characters' }, { status: 400 }, req)
        const customers = await searchCustomerDirectory(serviceClient, query)
        const customer = customers.length === 1 ? customers[0] : null
        const shipments = customer ? await listActiveCustomerShipments(serviceClient, customer) : []
        return json({ customer, customers, shipments, query }, {}, req)
      }
      if (kind === 'task' && canReadOperations) return json(await listTasks(serviceClient, { id: staffRow.id, role: String(staffRow.role || ''), branch: staffRow.branch }), {}, req)
      if (kind === 'finance' && canRead) return json(await listFinance(serviceClient), {}, req)
      if (kind === 'pricing' && canRead) return json(await listPricing(serviceClient), {}, req)
      if (kind === 'quote_requests' && canReadOperations) return json(await listQuoteRequests(serviceClient), {}, req)
      if (kind === 'notification' && canReadOperations) return json(await listStaffNotifications(serviceClient, staffRow.id), {}, req)
      if (kind === 'notification_delivery' && canReadOperations) return json(await listNotificationDelivery(serviceClient), {}, req)
      if (kind === 'chat' && canChat) return json(await listChat(serviceClient, staffRow.id), {}, req)
      // Staff OS bootstrap asks for the current staff row after Supabase sign-in.
      // Non-admin roles must be able to identify themselves without gaining access
      // to the full staff directory. Admin, Super Admin and Accountant keep the
      // existing full-directory read permission.
      if (kind === 'staff') {
        if (!canRead) return json({ items: [staffRow], kind: 'staff', scope: 'self' }, {}, req)
        return json(await listStaff(serviceClient), {}, req)
      }
      if (!canRead) return json({ error: 'Forbidden' }, { status: 403 }, req)
      if (kind === 'log') return json(await listLogs(serviceClient), {}, req)
      if (kind === 'shipment') return json(await listShipments(serviceClient), {}, req)
      return json(await listCustomers(serviceClient), {}, req)
    }
    if (req.method !== 'POST') return json({ error: 'Method not allowed' }, { status: 405 }, req)
    const contentType = req.headers.get('content-type') || ''
    let body: JsonRecord = {}
    let files: File[] = []
    if (contentType.includes('multipart/form-data')) {
      const formData = await req.formData()
      const data: JsonRecord = {}
      for (const [key, value] of formData.entries()) {
        if (value instanceof File) { if (value.size > 0) files.push(value); continue }
        if (key === 'photos') continue
        data[key] = String(value)
      }
      body = data
    } else {
      body = (await req.json().catch(() => ({}))) as JsonRecord
    }
    const kind = normalizeKind(body.kind)
    const action = normalizeAction(body.action)
    const data = body.data && typeof body.data === 'object' ? (body.data as JsonRecord) : body
    if (kind === 'receipt' && action === 'create') {
      if (!canReadOperations) return json({ error: 'Forbidden' }, { status: 403 }, req)
      return json(await createReceipt(serviceClient, data, files, { id: staffRow.id, name: staffRow.full_name }), {}, req)
    }
    if (kind === 'quote' && action === 'calculate') { if (!canReadOperations) return json({ error: 'Operations access required' }, { status: 403 }, req); return json(await calculateQuote(serviceClient, data), {}, req) }
    if (kind === 'quote_requests' && (action === 'approve' || action === 'reject')) return json(await decideQuote(serviceClient, data, {id:staffRow.id, name:staffRow.full_name, role:String(staffRow.role||'')}, action === 'approve' ? 'approve' : 'reject'), {}, req)
    // The admin frontend submits list requests as POST (kind/action/data), so
    // support that contract explicitly instead of returning "Unsupported action"
    // after a successful create/update when the UI refreshes.
    // A separate two-step bulk assignment. Only new, operator-verified links
    // can be written; no overwrite, invitation dispatch, contact or Auth update.
    if(kind==='customer'&&(body.action==='group_link_import_preview'||body.action==='group_link_import_apply')){
      const reply=(value:unknown,status=200)=>json(value,{status,headers:{'Cache-Control':'no-store'}},req)
      if(!isSuperAdmin)return reply({error:'Only Super Admin can manage group links'},403)
      if(!Array.isArray(data.rows)||!data.rows.length||data.rows.length>2000||JSON.stringify(data.rows).length>1200000)return reply({error:'Invalid group link list'},400)
      try{
        const rows=await reviewGroupInvites(serviceClient,data.rows)
        const review_id=await sha256Hex(JSON.stringify([staffRow.id,rows]))
        const summary:Record<string,number>={}
        for(const r of rows)summary[r.status]=(summary[r.status]||0)+1
        const view=rows.map(r=>({line:r.line,gc_code:r.code,status:r.status,active:r.active,has_account:Boolean(r.auth)}))
        if(body.action==='group_link_import_preview')return reply({ok:true,review_id,summary,rows:view})
        if(data.review_id!==review_id||data.confirmed!==true||!Array.isArray(data.selection)||!data.selection.length||data.selection.length>25)return reply({error:'Refresh review and confirm up to 25 verified groups'},409)
        const chosen=new Set(data.selection)
        const selected=rows.filter(r=>chosen.has(r.line))
        if(chosen.size!==data.selection.length||selected.length!==chosen.size||selected.some(r=>r.status!=='ready'||!r.customerId||!r.invite))return reply({error:'Only verified ready rows can be saved'},409)
        const values=selected.map(r=>({customer_id:r.customerId,gc_code:r.code,invite_url:r.invite}))
        // One insert, no upsert: unique constraints reject collisions atomically.
        const {data:saved,error}=await serviceClient.from('customer_whatsapp_group_links').insert(values).select('customer_id')
        if(error||saved?.length!==values.length)return reply({error:'Save not confirmed. Refresh and review; do not retry blindly.'},409)
        await logActivity(serviceClient,staffRow.id,staffRow.full_name,'import_customer_whatsapp_group_links',null,{count:values.length,codes:selected.map(r=>r.code)})
        return reply({ok:true,saved:values.length})
      }catch{return reply({error:'Group review unavailable. Refresh before trying again.'},503)}
    }
    // Register one verified China customer without any Auth creation, contact or invite.
    if (kind === 'customer' && body.action === 'china_customer_register') {
      const reply=(value:unknown,status=200)=>json(value,{status,headers:{'Cache-Control':'no-store'}},req)
      if(!isSuperAdmin)return reply({error:'Only Super Admin can register China customers'},403)
      const code=exactGroupCode(data.gc_code)
      if(!code||!code.startsWith('GCN-')||exactGroupCode(data.confirm_code)!==code||data.identity_verified!==true||data.is_active!==false)
        return reply({error:'Confirm the exact GCN code and inactive registration'},400)
      const name=txt(data.name)
      if(!name||name.length>160)return reply({error:'Enter the verified customer name'},400)
      try {
        const matches=await groupDirectoryMatches(serviceClient,[code])
        if(matches.get(code)?.size)return reply({error:'GCN customer already exists; review it instead'},409)
        const {data:saved,error}=await serviceClient.from('customer_directory').insert({
          code,gc_code:code,normalized_gc_code:code,name,is_active:false,auth_user_id:null,customer_status:'inactive'
        }).select('id,code,gc_code,is_active,auth_user_id').single()
        if(error||!saved||saved.gc_code!==code||saved.is_active!==false||saved.auth_user_id)
          return reply({error:'Registration not confirmed; refresh before retrying'},409)
        await logActivity(serviceClient,staffRow.id,staffRow.full_name,'register_inactive_china_customer',String(saved.id),{gc_code:code})
        return reply({ok:true,gc_code:code,is_active:false})
      }catch{return reply({error:'China directory review unavailable'},503)}
    }
    // Review-only roster for existing WhatsApp group titles. No customer or link writes.
    if (kind === 'customer' && body.action === 'group_link_preview') {
      const reply = (value: unknown, status = 200) => json(value, { status, headers: { 'Cache-Control': 'no-store' } }, req)
      if (!isSuperAdmin) return reply({error:'Only Super Admin can review group titles'},403)
      if (typeof data.titles !== 'string' || data.titles.length > 200000 || data.titles.split(/\r?\n/).length > 2000) return reply({error:'Use up to 2000 group titles'},400)
      const rows = data.titles.split(/\r?\n/).map((title,line)=>({line:line+1, title:title.trim(), ...groupTitleReview(title)})).filter(r=>r.title)
      const counts = new Map<string, number>()
      for (const row of rows) if (row.code) counts.set(row.code,(counts.get(row.code)||0)+1)
      let found:Map<string,Map<string,any>>
      try{found=await groupDirectoryMatches(serviceClient,[...counts.keys()])}
      catch{return reply({error:'Directory review incomplete; try a smaller batch'},503)}
      const summary: Record<string,number> = {}
      const output=rows.map(r=>{
        const matches=r.code?Array.from(found.get(r.code)?.values()||[]):[]
        const conflicted=matches.some(c=>[c.normalized_gc_code,c.gc_code,c.code].filter(Boolean).some(v=>String(v).trim().toUpperCase()!==r.code))
        const status=!r.code?(r.issue||'invalid'):(counts.get(r.code)||0)>1?'duplicate':matches.length>1||conflicted?'ambiguous':matches.length===0?(r.code.startsWith('GCN-')?'china_unmapped':'missing'):r.code.startsWith('GCN-')&&(matches[0].is_active!==false||matches[0].auth_user_id)?'ambiguous':'matched'
        summary[status]=(summary[status]||0)+1
        const customer=status==='matched'?matches[0]:null
        return {line:r.line,gc_code:r.code,status,active:customer?customer.is_active===true:null,has_account:customer?Boolean(customer.auth_user_id):null}
      })
      return reply({ok:true,summary,rows:output})
    }
    // Private group links are fetched one at a time. Never include invite URLs in directory lists or audit details.
    if (kind === 'customer' && (body.action === 'group_link_get' || body.action === 'group_link_set')) {
      const reply = (value: unknown, status = 200) => json(value, { status, headers: { 'Cache-Control': 'no-store' } }, req)
      if (!isSuperAdmin) return reply({ error: 'Only Super Admin can manage group links' }, 403)
      const id = txt(data.id)
      const requestedCode = exactGroupCode(data.gc_code)
      if (!id || !requestedCode) return reply({ error: 'Invalid GC code' }, 400)
      const { data: customer, error: customerError } = await serviceClient.from('customer_directory').select('id,gc_code,code,normalized_gc_code,is_active,auth_user_id').eq('id', id).maybeSingle()
      if (customerError || !customer || exactGroupCode(customer.gc_code || customer.code) !== requestedCode || [customer.gc_code,customer.code,customer.normalized_gc_code].filter(Boolean).some(v=>exactGroupCode(v)!==requestedCode) || (requestedCode.startsWith('GCN-')&&(customer.is_active!==false||customer.auth_user_id)))
        return reply({ error: 'Customer identity changed or is unavailable' }, 409)
      const { data: old, error: oldError } = await serviceClient.from('customer_whatsapp_group_links').select('gc_code,invite_url').eq('customer_id', id).maybeSingle()
      if (oldError) return reply({ error: 'Group link unavailable' }, 503)
      if (old && old.gc_code !== requestedCode) return reply({ error: 'Group identity changed; review is required' }, 409)
      if (body.action === 'group_link_get') return reply({ ok: true, gc_code: requestedCode, invite_url: old?.invite_url || null })
      if (data.expected !== (old?.invite_url || null) || exactGroupCode(data.confirm_code) !== requestedCode)
        return reply({ error: 'Confirm exact GC code and refresh the group link' }, 409)
      const value = data.invite_url === null ? null : canonicalGroupInvite(data.invite_url)
      if (data.invite_url !== null && !value) return reply({ error: 'Use a valid https://chat.whatsapp.com/ invitation link' }, 400)
      if (value === (old?.invite_url || null)) return reply({ ok: true, gc_code: requestedCode, invite_url: value })
      const table = serviceClient.from('customer_whatsapp_group_links')
      const change = old
        ? (value ? table.update({ invite_url: value, updated_at: new Date().toISOString() }) : table.delete())
            .eq('customer_id', id).eq('gc_code', requestedCode).eq('invite_url', old.invite_url)
        : table.insert({ customer_id: id, gc_code: requestedCode, invite_url: value })
      const { data: saved, error: saveError } = await change.select('customer_id')
      if (saveError || saved?.length !== 1) return reply({ error: 'Group link conflicts with another record or changed; recheck before saving' }, 409)
      await logActivity(serviceClient, staffRow.id, staffRow.full_name, 'customer_whatsapp_group_link', id, { gc_code: requestedCode, linked: Boolean(value) })
      return reply({ ok: true, gc_code: requestedCode, invite_url: value })
    }
    if (action === 'list') {
      if (kind === 'staff') {
        if (!canRead) return json({ error: 'Forbidden' }, { status: 403 }, req);
        return json(await listStaff(serviceClient), {}, req);
      }
      if (kind === 'customer') {
        if (!canRead) return json({ error: 'Forbidden' }, { status: 403 }, req);
        return json(await listCustomers(serviceClient), {}, req);
      }
      if (kind === 'pricing') {
        if (!['admin', 'super_admin', 'accountant'].includes(String(staffRow.role || ''))) return json({ error: 'Finance role required' }, { status: 403 }, req);
        return json(await listPricing(serviceClient), {}, req);
      }
    }
    if (kind === 'pricing') {
      const financeRole = ['admin', 'super_admin', 'accountant'].includes(String(staffRow.role || ''));
      if (!financeRole) return json({ error: 'Finance role required' }, { status: 403 }, req);
      const pricingActor = { id: staffRow.id, name: staffRow.full_name };
      if (data.rate_type === 'exchange' && action === 'update') return json(await updateExchangeRate(serviceClient, data, pricingActor), {}, req);
      if (action === 'create') return json(await createPricing(serviceClient, data, pricingActor), {}, req);
      if (action === 'update') return json(await updatePricing(serviceClient, data, pricingActor), {}, req);
      return json({ error: 'Unsupported pricing action' }, { status: 400 }, req);
    }
    if (kind === 'notification' && action === 'update' && canReadOperations) return json(await markStaffNotificationRead(serviceClient, staffRow.id, data), {}, req)
    if (kind === 'chat' && canChat) {
      if (action === 'send') return json(await sendChatMessage(serviceClient, staffRow.id, staffRow.full_name, data, req), {}, req)
      if (action === 'mark_read') return json(await markChatRead(serviceClient, staffRow.id, data, req), {}, req)
      return json({ error: 'Unsupported chat action' }, { status: 400 }, req)
    }
    if (kind === 'task') {
      if (!canRead && !canReadOperations) return json({ error: 'Forbidden' }, { status: 403 }, req)
      const taskActor = { id: staffRow.id, name: staffRow.full_name, role: String(staffRow.role || ''), branch: staffRow.branch }
      if (action === 'create') return json(await createTask(serviceClient, data, taskActor), {}, req)
      if (action === 'update' || action === 'claim' || action === 'complete') return json(await updateTask(serviceClient, data, taskActor, action), {}, req)
      return json({ error: 'Unsupported task action' }, { status: 400 }, req)
    }
    if (!canWrite) return json({ error: 'Forbidden' }, { status: 403 }, req)
    if (kind === 'customer' && (action === 'invite' || action === 'import_phones' || action === 'invites')) {
      if (!isSuperAdmin) return json({ error: 'Only Super Admin can onboard customers' }, { status: 403 }, req)
      const onboardingActor = { id: staffRow.id, name: staffRow.full_name }
      if (action === 'invites') return json(await listInvites(serviceClient), {}, req)
      if (action === 'import_phones') return json(await importCustomerPhones(serviceClient, data, onboardingActor, req), {}, req)
      return json(await inviteCustomers(serviceClient, data, onboardingActor), {}, req)
    }
    if ((kind === 'customer' || kind === 'staff') && action === 'create' && !isSuperAdmin) return json({ error: 'Only Super Admin can create accounts' }, { status: 403 }, req)
    if (kind === 'customer') {
      if (action === 'create') return json(await upsertCustomer(serviceClient, data, { id: staffRow.id, name: staffRow.full_name, isSuperAdmin }), {}, req)
      if (action === 'update') return json(await updateCustomer(serviceClient, data, { id: staffRow.id, name: staffRow.full_name, isSuperAdmin }), {}, req)
      if (action === 'bind') return json(await bindCustomerAuth(serviceClient, data, { id: staffRow.id, name: staffRow.full_name, isSuperAdmin }), {}, req)
      if (action === 'archive' || action === 'delete') return json(await archiveCustomer(serviceClient, data, staffRow.id, staffRow.full_name), {}, req)
    }
    if (kind === 'staff') {
      if (action === 'create') return json(await createStaff(serviceClient, data, { id: staffRow.id, name: staffRow.full_name, isSuperAdmin }), {}, req)
      if (action === 'update') return json(await updateStaff(serviceClient, data, { id: staffRow.id, name: staffRow.full_name, isSuperAdmin }), {}, req)
      if (action === 'archive' || action === 'delete') return json(await deleteStaff(serviceClient, data, { id: staffRow.id, name: staffRow.full_name, isSuperAdmin }), {}, req)
    }
    return json({ error: 'Unsupported action' }, { status: 400 }, req)
  } catch (error) {
    if (error instanceof Response) return error
    const known = knownDbError(error)
    if (known) {
      console.warn('account-admin conflict', toErrorMessage(error))
      return json({ error: known.message }, { status: known.status }, req)
    }
    console.error('account-admin error', error)
    return json({ error: toErrorMessage(error) }, { status: 500 }, req)
  }
})
