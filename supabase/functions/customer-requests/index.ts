import { assuredUser } from '../_shared/assured-user.ts'
/*
 * Globall Cloud — customer requests inbox (customer-requests).
 *
 * The Staff Console "ئاگاداری / داواکاری" page: shipment and price requests
 * customers send from the portal or the public quote form.
 *   GET                 the latest requests, each with the customer who already
 *                       has a GC code (by login, then phone, then e-mail) and
 *                       the name of the staff member who decided it
 *   POST accept         accept the request (optional note to the customer)
 *   POST reject         reject it; a reason is required and shown to the customer
 *   POST approve        send a price (amount, currency, valid until)
 *   POST reopen         admin / Super Admin only: undo a decision, back to pending
 * Every decision is written to staff_activity_log and, when the request came
 * from a signed-in customer, to that customer's portal notifications.
 *
 * Gateway: verify_jwt = true. The caller must also be an active staff member;
 * tables are reached with the service role.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
// Same reach as the old account-admin list, plus finance, who may also decide.
export const READ_ROLES = ['admin', 'super_admin', 'accountant', 'finance', 'operations', 'warehouse', 'warehouse_china', 'warehouse_uae', 'warehouse_erbil', 'delivery']
export const DECIDE_ROLES = ['admin', 'super_admin', 'accountant', 'finance', 'operations']
const REOPEN_ROLES = ['admin', 'super_admin']
const OPEN = ['pending', 'reviewing', 'quoted']
const CURRENCIES = ['USD', 'IQD', 'AED', 'CNY']
const REQUEST_COLUMNS = 'id,customer_user_id,customer_name,customer_phone,customer_email,origin_key,dest_key,transport_mode,weight_kg,volume_cbm,items_count,service_level,request_type,cargo_country,cargo_description,cargo_image_path,dimensional_weight_kg,billable_weight_kg,notes,status,quoted_amount,currency,valid_until,decision_note,quoted_by,quoted_at,accepted_at,created_at,updated_at'
const CUSTOMER_COLUMNS = 'id,code,gc_code,name,phone,phone2,whatsapp_phone,email,auth_user_id,is_active'

class Fail extends Error {
  status: number
  code: string
  constructor(status: number, message: string, code = '') { super(message); this.status = status; this.code = code }
}
const bad = (message: string, code = 'invalid') => new Fail(400, message, code)

const cors = (req: Request) => ({
  'Access-Control-Allow-Origin': ORIGINS.has(req.headers.get('origin') || '') ? (req.headers.get('origin') || '') : 'https://globall-cloud.pages.dev',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-supabase-auth-token',
  'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
  'Cache-Control': 'no-store',
  'Vary': 'Origin',
})
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(req) } })
const text = (v: unknown) => String(v ?? '').trim()

function failure(req: Request, e: unknown) {
  if (e instanceof Fail) return json(req, { error: e.message, ...(e.code ? { code: e.code } : {}) }, e.status)
  const m = e && typeof e === 'object' ? String((e as any).message || '') : String(e)
  console.error('customer-requests error', m)
  return json(req, { error: 'Internal server error' }, 500)
}

async function actor(req: Request) {
  const url = Deno.env.get('SUPABASE_URL')
  const anon = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !anon || !service) throw new Error('Supabase keys are not configured')
  const auth = req.headers.get('Authorization') || ''
  if (!/^Bearer\s+\S/i.test(auth)) throw new Fail(401, 'Unauthorized')
  const authClient = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: auth } } })
  const { data: userData, error: userError } = await assuredUser(req, authClient.auth.getUser())
  if (userError || !userData.user) throw new Fail(401, 'Unauthorized')
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data: staff, error } = await admin.from('staff').select('id,full_name,role,is_active').eq('id', userData.user.id).maybeSingle()
  if (error) throw error
  if (!staff || staff.is_active !== true || !READ_ROLES.includes(String(staff.role))) throw new Fail(403, 'Forbidden', 'forbidden')
  return { admin, staff }
}

async function audit(admin: any, staff: any, action: string, targetId: string, details: Record<string, unknown>) {
  const r = await admin.from('staff_activity_log').insert({ staff_id: staff.id, staff_name: staff.full_name, action, target_id: targetId, details: JSON.stringify(details) })
  if (r?.error) console.error('customer-requests audit failed', r.error.message)
}

// ---------- who sent the request ----------
// Last 10 digits, so 0781 612 4408, +964 781 612 4408 and 9647816124408 all
// compare equal. Shorter numbers are compared whole.
export function phoneKey(value: unknown): string | null {
  const digits = String(value ?? '').replace(/\D+/g, '')
  if (digits.length < 7) return null
  return digits.length > 10 ? digits.slice(-10) : digits
}
const customerView = (row: any, match: 'account' | 'phone' | 'email') => ({ id: row.id, code: text(row.gc_code) || text(row.code) || null, name: text(row.name) || null, is_active: row.is_active !== false, has_login: Boolean(row.auth_user_id), match })

// Links each request to the customer who already has a GC code, so staff are
// not asked to create a second account for them. The login that sent the
// request wins; otherwise the phone number, then the e-mail.
export async function matchCustomers(admin: any, rows: any[]) {
  const matches = new Map<string, ReturnType<typeof customerView>>()
  const userIds = [...new Set(rows.map((row) => text(row.customer_user_id)).filter(Boolean))]
  if (userIds.length) {
    const { data, error } = await admin.from('customer_directory').select(CUSTOMER_COLUMNS).in('auth_user_id', userIds)
    if (error) throw error
    const byUser = new Map((data ?? []).map((row: any) => [String(row.auth_user_id), row]))
    for (const row of rows) { const hit = byUser.get(String(row.customer_user_id)); if (hit) matches.set(String(row.id), customerView(hit, 'account')) }
  }
  const rest = rows.filter((row) => !matches.has(String(row.id)) && (phoneKey(row.customer_phone) || text(row.customer_email)))
  if (!rest.length) return matches
  const directory: any[] = []
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await admin.from('customer_directory').select(CUSTOMER_COLUMNS).order('created_at', { ascending: true }).range(from, from + 999)
    if (error) throw error
    directory.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  const byPhone = new Map<string, any>()
  const byEmail = new Map<string, any>()
  for (const row of directory) {
    for (const value of [row.phone, row.phone2, row.whatsapp_phone]) { const key = phoneKey(value); if (key && !byPhone.has(key)) byPhone.set(key, row) }
    const email = text(row.email).toLowerCase(); if (email && !byEmail.has(email)) byEmail.set(email, row)
  }
  for (const row of rest) {
    const phone = phoneKey(row.customer_phone)
    const email = text(row.customer_email).toLowerCase()
    const byNumber = phone ? byPhone.get(phone) : null
    if (byNumber) { matches.set(String(row.id), customerView(byNumber, 'phone')); continue }
    const byMail = email ? byEmail.get(email) : null
    if (byMail) matches.set(String(row.id), customerView(byMail, 'email'))
  }
  return matches
}

export async function listRequests(admin: any) {
  const { data, error } = await admin.from('quote_requests').select(REQUEST_COLUMNS).order('created_at', { ascending: false }).limit(300)
  if (error) throw error
  const rows = data ?? []
  const matches = await matchCustomers(admin, rows)
  const deciders = [...new Set(rows.map((row: any) => text(row.quoted_by)).filter(Boolean))]
  const names = new Map<string, string>()
  if (deciders.length) {
    const { data: staffRows, error: staffError } = await admin.from('staff').select('id,full_name').in('id', deciders)
    if (staffError) throw staffError
    for (const row of staffRows ?? []) names.set(String(row.id), text(row.full_name) || 'Staff')
  }
  return rows.map((row: any) => ({ ...row, customer: matches.get(String(row.id)) ?? null, decided_by_name: row.quoted_by ? names.get(String(row.quoted_by)) ?? null : null }))
}

// ---------- decisions ----------
function note(v: unknown) {
  const s = text(v).replace(/\s+/g, ' ')
  if (s.length > 500) throw bad('The note must be at most 500 characters', 'note_too_long')
  return s || null
}

async function notify(admin: any, row: any, kind: string, title: string, body: string) {
  if (!row?.customer_user_id) return
  // updated_at changes on every decision, so a request that is reopened and
  // decided again still reaches the customer once per decision.
  const r = await admin.from('customer_notifications').insert({ customer_user_id: row.customer_user_id, kind, title, body, action_url: '/#requests', event_key: `quote:${row.id}:${kind}:${row.updated_at}` })
  if (r?.error) console.error('customer-requests notification failed', r.error.message)
}

export async function decide(admin: any, staff: any, action: string, data: Record<string, unknown>) {
  const role = String(staff.role)
  if (!DECIDE_ROLES.includes(role)) throw new Fail(403, 'Quote decision permission required', 'forbidden')
  const id = text(data.id)
  if (!UUID.test(id)) throw bad('Quote id is required', 'invalid_id')
  const { data: current, error: readError } = await admin.from('quote_requests').select('id,status,customer_user_id,decision_note').eq('id', id).maybeSingle()
  if (readError) throw readError
  if (!current) throw new Fail(404, 'Quote request not found', 'not_found')
  const now = new Date().toISOString()
  const message = note(data.decision_note)
  const status = String(current.status)
  const save = async (patch: Record<string, unknown>, from: string[]) => {
    const r = await admin.from('quote_requests').update({ ...patch, updated_at: now }).eq('id', id).in('status', from).select(REQUEST_COLUMNS).maybeSingle()
    if (r.error) throw r.error
    if (!r.data) throw new Fail(409, 'Quote is not open for decision', 'not_open')
    return r.data
  }

  if (action === 'reopen') {
    if (!REOPEN_ROLES.includes(role)) throw new Fail(403, 'Only an admin can reopen a decided request', 'admin_only')
    if (OPEN.includes(status)) throw new Fail(409, 'Request is already open', 'already_open')
    const row = await save({ status: 'pending', decision_note: null, quoted_by: null, quoted_at: null, accepted_at: null, accepted_by: null }, [status])
    await audit(admin, staff, 'reopen_quote_request', id, { previous_status: status, previous_note: current.decision_note ?? null, reason: message })
    return row
  }
  if (!OPEN.includes(status)) throw new Fail(409, 'Quote is not open for decision', 'not_open')

  if (action === 'accept') {
    const row = await save({ status: 'accepted', decision_note: message, quoted_by: staff.id, quoted_at: now, accepted_at: now }, OPEN)
    await audit(admin, staff, 'accept_quote_request', id, { previous_status: status, decision_note: message })
    await notify(admin, row, 'request_accepted', 'داواکارییەکەت قبوڵکرا', message || 'ستافی Globall Cloud داواکارییەکەتی قبوڵکرد؛ بەم زووانە پەیوەندیت پێوە دەکەین.')
    return row
  }
  if (action === 'reject') {
    if (!message || message.length < 3) throw bad('A rejection reason is required', 'reason_required')
    const row = await save({ status: 'rejected', decision_note: message, quoted_by: staff.id, quoted_at: now }, OPEN)
    await audit(admin, staff, 'reject_quote_request', id, { previous_status: status, decision_note: message })
    await notify(admin, row, 'quote_rejected', 'داواکارییەکەت ڕەتکرایەوە', `هۆکار: ${message}`)
    return row
  }
  // approve: send a price
  const amount = Math.round(Number(data.quoted_amount) * 100) / 100
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) throw bad('A positive quoted amount is required', 'invalid_amount')
  const currency = (text(data.currency) || 'USD').toUpperCase()
  if (!CURRENCIES.includes(currency)) throw bad('Unsupported quote currency', 'invalid_currency')
  const until = text(data.valid_until) ? Date.parse(text(data.valid_until)) : Date.now() + 7 * 86400000
  if (!Number.isFinite(until) || until <= Date.now() || until > Date.now() + 90 * 86400000) throw bad('The price must stay valid for 1 to 90 days', 'invalid_valid_until')
  const row = await save({ status: 'quoted', quoted_amount: amount, currency, valid_until: new Date(until).toISOString(), decision_note: message, quoted_by: staff.id, quoted_at: now }, OPEN)
  await audit(admin, staff, 'approve_quote_request', id, { amount, currency, valid_until: row.valid_until, previous_status: status })
  await notify(admin, row, 'quote_ready', 'نرخی داواکارییەکەت ئامادەیە', `نرخ: ${amount} ${currency}. لە بەشی داواکاری و نرخ پەسەندی بکە.${message ? `\n${message}` : ''}`)
  return row
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  try {
    const { admin, staff } = await actor(req)
    if (req.method === 'GET') return json(req, { ok: true, items: await listRequests(admin) })
    if (req.method !== 'POST') throw new Fail(405, 'Method not allowed')
    let body: any
    try { body = await req.json() } catch { throw bad('Invalid JSON body', 'invalid_json') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Invalid JSON body', 'invalid_json')
    const action = text(body.action)
    const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : {}
    if (!['accept', 'reject', 'approve', 'reopen'].includes(action)) throw bad('Unknown action', 'unknown_action')
    return json(req, { ok: true, quote: await decide(admin, staff, action, data) })
  } catch (e) {
    return failure(req, e)
  }
})
