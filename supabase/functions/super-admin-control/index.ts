/*
 * Globall Cloud — Super Admin corrections (super-admin-control).
 *
 * The changes only the Super Admin may make. Every request is checked again
 * here (getUser, then an active staff row whose role is super_admin), every
 * change is written to staff_activity_log, and nothing that carries money,
 * goods or shipment history is ever deleted:
 *   GET  ?view=customer_impact&id=…  what is linked to a customer
 *   POST purge_customer               delete a customer with no history, and its login
 *   POST clear_contacts               remove phone numbers, e-mail or other contact fields
 *   POST invoice_correct              change an invoice's number, or its shipment while unpaid
 *   POST invoice_void                 cancel an invoice that has nothing paid on it
 *   POST invoice_restore              bring a cancelled invoice back
 *   POST invoice_delete               delete an invoice that never had a payment
 * Ordinary edits (names, amounts, lines, dates, payments) keep using
 * account-admin and logistics-control-plane, which other roles share.
 *
 * Gateway: verify_jwt = true. All tables are reached with the service role.
 */
import { createClient } from 'npm:@supabase/supabase-js@2'

const ORIGINS = new Set(['https://globallcloud.com', 'https://globall-cloud.pages.dev'])
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const CLEARABLE = ['phone', 'phone2', 'whatsapp_phone', 'whatsapp_group_id', 'email', 'city', 'delivery_location', 'note'] as const
// Contact fields that customer-admin also copies into the login's metadata.
const LOGIN_COPY_FIELDS = ['phone', 'phone2', 'whatsapp_phone']
const INVOICE_NUMBER = /^[\p{L}\p{N}][\p{L}\p{N} ./_#-]{0,119}$/u
const HISTORY_MESSAGE = 'This customer has shipments, goods, receipts, invoices or payments. Deactivate the customer instead, or remove those records first.'

// Everything that keeps a customer's business history. A customer with any of
// these is deactivated, never deleted, so no record loses its owner and the GC
// code is never handed to someone else with old records still attached.
const HISTORY: ReadonlyArray<readonly [string, string, string, 'id' | 'code' | 'login']> = [
  ['shipments', 'shipments', 'directory_customer_id', 'id'],
  ['shipments_by_code', 'shipments', 'customer_gc_code', 'code'],
  ['shipment_links', 'shipment_customer_links', 'customer_directory_id', 'id'],
  ['shipment_goods', 'shipment_cargo_items', 'customer_directory_id', 'id'],
  ['warehouse_receipts', 'warehouse_receipts', 'directory_customer_id', 'id'],
  ['receipt_cartons', 'warehouse_receipt_cartons', 'customer_directory_id', 'id'],
  ['load_lines', 'cargo_load_items', 'directory_customer_id', 'id'],
  ['invoices', 'shipment_invoices', 'customer_user_id', 'login'],
  ['shop_orders', 'shop_orders', 'customer_user_id', 'login'],
  ['finance_entries', 'finance_transactions', 'gc_code', 'code'],
]

class Fail extends Error {
  status: number
  code: string
  extra: Record<string, unknown>
  constructor(status: number, message: string, code = '', extra: Record<string, unknown> = {}) {
    super(message); this.status = status; this.code = code; this.extra = extra
  }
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
const money = (v: unknown) => Math.round(Number(v || 0) * 100) / 100

function uuid(v: unknown, label: string) {
  const s = text(v)
  if (!UUID.test(s)) throw bad(`${label} is required`, 'invalid_id')
  return s.toLowerCase()
}
export function cleanGc(v: unknown) {
  const s = text(v).normalize('NFKC').toUpperCase().replace(/[–—−]/g, '-').replace(/\s+/g, '')
  if (!s) return null
  const withPrefix = /^GC-/.test(s) ? s : /^GC\d/.test(s) ? 'GC-' + s.slice(2) : /^\d{1,8}$/.test(s) ? 'GC-' + s : s
  return /^GC-[A-Z0-9-]{2,30}$/.test(withPrefix) ? withPrefix : null
}
function reason(v: unknown, required: boolean) {
  const s = text(v).replace(/\s+/g, ' ')
  if (s.length > 300) throw bad('The reason must be at most 300 characters', 'reason_too_long')
  if (required && s.length < 3) throw bad('Write a short reason (at least 3 characters)', 'reason_required')
  return s || null
}
const invoiceKey = (v: unknown) => text(v).normalize('NFKC').toUpperCase().replace(/\s+/g, ' ')
export function invoiceNumber(v: unknown) {
  const s = invoiceKey(v)
  if (!INVOICE_NUMBER.test(s)) throw bad('An invoice number is 1 to 120 letters, digits, spaces or . / _ # -', 'invalid_invoice_number')
  return s
}

function failure(req: Request, e: unknown) {
  if (e instanceof Fail) return json(req, { error: e.message, ...(e.code ? { code: e.code } : {}), ...e.extra }, e.status)
  const code = e && typeof e === 'object' ? String((e as any).code || '') : ''
  if (code === '23505') return json(req, { error: 'Already exists', code: 'duplicate' }, 409)
  if (code === '23503') return json(req, { error: 'Other records still point to this one', code: 'still_referenced' }, 409)
  if (code === '23514' || code === '22P02' || code === '22003') return json(req, { error: 'A value is out of range', code: 'invalid_value' }, 400)
  const m = e && typeof e === 'object' ? String((e as any).message || '') : String(e)
  console.error('super-admin-control error', m)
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
  const { data: userData, error: userError } = await authClient.auth.getUser()
  if (userError || !userData.user) throw new Fail(401, 'Unauthorized')
  const admin = createClient(url, service, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
  const { data: staff, error } = await admin.from('staff').select('id,full_name,role,is_active').eq('id', userData.user.id).maybeSingle()
  if (error) throw error
  if (!staff || staff.is_active !== true || String(staff.role) !== 'super_admin') throw new Fail(403, 'Only the Super Admin can make this change', 'super_admin_only')
  return { admin, staff }
}

async function audit(admin: any, staff: any, action: string, targetId: string, details: Record<string, unknown>) {
  const r = await admin.from('staff_activity_log').insert({ staff_id: staff.id, staff_name: staff.full_name, action: `super_admin.${action}`, target_id: String(targetId), details: JSON.stringify(details) })
  if (r?.error) console.error('super-admin-control audit failed', r.error.message)
}

async function count(admin: any, table: string, column: string, value: unknown) {
  if (value === null || value === undefined || value === '') return 0
  const r = await admin.from(table).select('*', { count: 'exact', head: true }).eq(column, value)
  if (r.error) throw r.error
  return typeof r.count === 'number' ? r.count : (r.data ?? []).length
}

// ---------- customers ----------
export async function customerImpact(admin: any, id: string) {
  const { data: customer, error } = await admin.from('customer_directory').select('id,code,gc_code,name,auth_user_id,is_active').eq('id', id).maybeSingle()
  if (error) throw error
  if (!customer) throw new Fail(404, 'Customer not found', 'not_found')
  const code = cleanGc(customer.gc_code ?? customer.code)
  const keys = { id: String(customer.id), code, login: customer.auth_user_id ? String(customer.auth_user_id) : null }
  const counts = await Promise.all(HISTORY.map(([, table, column, key]) => count(admin, table, column, keys[key])))
  const history: Record<string, number> = {}
  HISTORY.forEach(([name], i) => { history[name] = counts[i] })
  return {
    customer: { id: String(customer.id), gc_code: code, name: customer.name ?? null, is_active: customer.is_active !== false, auth_user_id: keys.login },
    history,
    deletable: counts.every((n) => n === 0),
  }
}

async function purgeCustomer(admin: any, staff: any, data: Record<string, unknown>) {
  const id = uuid(data.id, 'Customer id')
  const why = reason(data.reason, false)
  const impact = await customerImpact(admin, id)
  const code = impact.customer.gc_code
  const confirmed = code ? cleanGc(data.confirm_gc_code) === code : text(data.confirm_gc_code).toUpperCase() === 'DELETE'
  if (!confirmed) throw bad('Type the customer GC code exactly to confirm', 'confirm_mismatch')
  if (!impact.deletable) throw new Fail(409, HISTORY_MESSAGE, 'customer_has_history', { impact })
  const login = impact.customer.auth_user_id
  // A login that also belongs to a staff member is never removed from here.
  let loginIsStaff = false
  if (login) {
    const s = await admin.from('staff').select('id').eq('id', login).maybeSingle()
    if (s.error) throw s.error
    loginIsStaff = Boolean(s.data)
  }
  const removed = await admin.from('customer_directory').delete().eq('id', id).select('id')
  if (removed.error) {
    if (String(removed.error.code || '') === '23503') throw new Fail(409, HISTORY_MESSAGE, 'customer_has_history', { impact })
    throw removed.error
  }
  if (!(removed.data ?? []).length) throw new Fail(404, 'Customer not found', 'not_found')
  let loginDeleted = false
  let warning: string | null = null
  if (login && !loginIsStaff) {
    const r = await admin.auth.admin.deleteUser(login)
    if (r?.error) {
      warning = 'The customer was deleted, but their login could not be removed. Try again from Supabase Auth.'
      console.error('super-admin-control login delete failed', String(r.error.message || r.error))
    } else loginDeleted = true
  }
  await audit(admin, staff, 'purge_customer', id, { gc_code: code, name: impact.customer.name, had_login: Boolean(login), login_deleted: loginDeleted, login_is_staff: loginIsStaff, reason: why })
  return { deleted: { id, gc_code: code, name: impact.customer.name }, login_deleted: loginDeleted, warning }
}

async function clearContacts(admin: any, staff: any, data: Record<string, unknown>) {
  const id = uuid(data.id, 'Customer id')
  const fields = [...new Set((Array.isArray(data.fields) ? data.fields : []).map((f: unknown) => text(f)))]
  if (!fields.length || fields.some((f) => !(CLEARABLE as readonly string[]).includes(f))) throw bad('Choose the contact fields to clear: ' + CLEARABLE.join(', '), 'invalid_fields')
  const { data: current, error } = await admin.from('customer_directory').select('id,code,gc_code,auth_user_id').eq('id', id).maybeSingle()
  if (error) throw error
  if (!current) throw new Fail(404, 'Customer not found', 'not_found')
  const patch: Record<string, null> = {}
  for (const f of fields) patch[f] = null
  const saved = await admin.from('customer_directory').update(patch).eq('id', id).select('id').maybeSingle()
  if (saved.error) throw saved.error
  if (!saved.data) throw new Fail(404, 'Customer not found', 'not_found')
  let warning: string | null = null
  let loginPhoneKept = false
  const copied = fields.filter((f) => LOGIN_COPY_FIELDS.includes(f))
  if (current.auth_user_id && copied.length) {
    try {
      const got = await admin.auth.admin.getUserById(String(current.auth_user_id))
      if (got.error) throw got.error
      const user = got.data?.user ?? {}
      const metadata: Record<string, unknown> = { ...(user.user_metadata ?? {}) }
      for (const f of copied) metadata[f] = ''
      const put = await admin.auth.admin.updateUserById(String(current.auth_user_id), { user_metadata: metadata })
      if (put.error) throw put.error
      // Supabase Auth cannot blank a login's own phone through its admin API.
      loginPhoneKept = copied.includes('phone') && Boolean(user.phone)
    } catch (e) {
      warning = 'The numbers were removed from the customer, but the copy on their login could not be updated.'
      console.error('super-admin-control login metadata update failed', String((e as any)?.message ?? e))
    }
  }
  await audit(admin, staff, 'clear_contacts', id, { gc_code: cleanGc(current.gc_code ?? current.code), fields })
  return {
    customer: { id, cleared: fields },
    login_email_kept: fields.includes('email') && Boolean(current.auth_user_id),
    login_phone_kept: loginPhoneKept,
    warning,
  }
}

// ---------- invoices ----------
const INVOICE_FIELDS = 'id,invoice_number,shipment_id,customer_user_id,line_items,subtotal,discount,previous_debt,additional_charges,tax,total,paid_total,currency,status,invoice_date,due_at,receipt_no,bill_to_name,bill_to_address,notes,created_at'
const INVOICE_OUT = 'id,invoice_number,shipment_id,status,total,paid_total,currency'

async function invoiceRow(admin: any, id: string) {
  const { data, error } = await admin.from('shipment_invoices').select(INVOICE_FIELDS).eq('id', id).maybeSingle()
  if (error) throw error
  if (!data) throw new Fail(404, 'Invoice not found', 'not_found')
  return data
}
async function paymentsOn(admin: any, invoiceId: string) {
  const r = await admin.from('payment_transactions').select('id,status,transaction_type,amount').eq('invoice_id', invoiceId).limit(500)
  if (r.error) throw r.error
  return (r.data ?? []) as Array<Record<string, unknown>>
}
const hasPayments = () => new Fail(409, 'Refund the payments on this invoice first (amount paid must be 0).', 'invoice_has_payments')

async function invoiceCorrect(admin: any, staff: any, data: Record<string, unknown>) {
  const id = uuid(data.id, 'Invoice id')
  const why = reason(data.reason, true)
  const invoice = await invoiceRow(admin, id)
  const patch: Record<string, unknown> = {}
  const before: Record<string, unknown> = {}
  if (text(data.invoice_number)) {
    const number = invoiceNumber(data.invoice_number)
    if (number !== String(invoice.invoice_number)) {
      const taken = await admin.from('shipment_invoices').select('id').eq('invoice_number', number).maybeSingle()
      if (taken.error) throw taken.error
      if (taken.data && String(taken.data.id) !== id) throw new Fail(409, 'Another invoice already has this number', 'duplicate_number')
      patch.invoice_number = number
      before.invoice_number = invoice.invoice_number
    }
  }
  if (text(data.shipment_id)) {
    const shipmentId = uuid(data.shipment_id, 'Shipment')
    if (shipmentId !== String(invoice.shipment_id).toLowerCase()) {
      // Payments are posted to the shipment as well, so a paid invoice stays where it is.
      if (money(invoice.paid_total) > 0) throw hasPayments()
      if ((await paymentsOn(admin, id)).some((p) => p.status === 'succeeded')) throw hasPayments()
      const ship = await admin.from('shipments').select('id,customer_user_id').eq('id', shipmentId).maybeSingle()
      if (ship.error) throw ship.error
      if (!ship.data) throw new Fail(404, 'Shipment not found', 'shipment_not_found')
      patch.shipment_id = String(ship.data.id)
      patch.customer_user_id = ship.data.customer_user_id ?? null
      before.shipment_id = invoice.shipment_id
    }
  }
  if (!Object.keys(patch).length) throw bad('Nothing to change', 'no_change')
  const saved = await admin.from('shipment_invoices').update({ ...patch, updated_by: staff.id }).eq('id', id).select(INVOICE_OUT).maybeSingle()
  if (saved.error) {
    if (String(saved.error.code || '') === '23505') throw new Fail(409, 'Another invoice already has this number', 'duplicate_number')
    throw saved.error
  }
  if (!saved.data) throw new Fail(404, 'Invoice not found', 'not_found')
  await audit(admin, staff, 'invoice_correct', id, { before, after: { invoice_number: patch.invoice_number, shipment_id: patch.shipment_id }, reason: why })
  return { invoice: saved.data }
}

async function invoiceVoid(admin: any, staff: any, data: Record<string, unknown>) {
  const id = uuid(data.id, 'Invoice id')
  const why = reason(data.reason, true)
  const invoice = await invoiceRow(admin, id)
  if (invoice.status === 'void') return { invoice: { id, invoice_number: invoice.invoice_number, status: 'void' }, unchanged: true }
  if (money(invoice.paid_total) > 0) throw hasPayments()
  const saved = await admin.from('shipment_invoices').update({ status: 'void', updated_by: staff.id }).eq('id', id).eq('paid_total', 0).select(INVOICE_OUT).maybeSingle()
  if (saved.error) throw saved.error
  if (!saved.data) throw new Fail(409, 'The invoice changed meanwhile. Refresh and try again.', 'changed')
  await audit(admin, staff, 'invoice_void', id, { invoice_number: invoice.invoice_number, status_before: invoice.status, total: money(invoice.total), currency: invoice.currency, reason: why })
  return { invoice: saved.data }
}

async function invoiceRestore(admin: any, staff: any, data: Record<string, unknown>) {
  const id = uuid(data.id, 'Invoice id')
  const why = reason(data.reason, true)
  const invoice = await invoiceRow(admin, id)
  if (invoice.status !== 'void') throw new Fail(409, 'Only a cancelled invoice can be brought back', 'not_void')
  const saved = await admin.from('shipment_invoices').update({ status: 'issued', updated_by: staff.id }).eq('id', id).eq('status', 'void').select(INVOICE_OUT).maybeSingle()
  if (saved.error) throw saved.error
  if (!saved.data) throw new Fail(409, 'The invoice changed meanwhile. Refresh and try again.', 'changed')
  await audit(admin, staff, 'invoice_restore', id, { invoice_number: invoice.invoice_number, reason: why })
  return { invoice: saved.data }
}

async function invoiceDelete(admin: any, staff: any, data: Record<string, unknown>) {
  const id = uuid(data.id, 'Invoice id')
  const why = reason(data.reason, true)
  const invoice = await invoiceRow(admin, id)
  if (invoiceKey(data.confirm_number) !== invoiceKey(invoice.invoice_number)) throw bad('Type the invoice number exactly to confirm', 'confirm_mismatch')
  if (money(invoice.paid_total) > 0) throw hasPayments()
  if ((await paymentsOn(admin, id)).length || await count(admin, 'payment_sessions', 'invoice_id', id)) {
    throw new Fail(409, 'This invoice has payment records. Cancel it instead of deleting it.', 'invoice_has_payment_records')
  }
  const removed = await admin.from('shipment_invoices').delete().eq('id', id).eq('paid_total', 0).select('id')
  if (removed.error) {
    if (String(removed.error.code || '') === '23503') throw new Fail(409, 'This invoice has payment records. Cancel it instead of deleting it.', 'invoice_has_payment_records')
    throw removed.error
  }
  if (!(removed.data ?? []).length) throw new Fail(409, 'The invoice changed meanwhile. Refresh and try again.', 'changed')
  // The whole invoice is kept in the log, so a deleted invoice can be read back.
  await audit(admin, staff, 'invoice_delete', id, { snapshot: invoice, reason: why })
  return { deleted: { id, invoice_number: invoice.invoice_number } }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) })
  try {
    const { admin, staff } = await actor(req)
    if (req.method === 'GET') {
      const url = new URL(req.url)
      const view = text(url.searchParams.get('view'))
      if (view === 'customer_impact') return json(req, { ok: true, ...(await customerImpact(admin, uuid(url.searchParams.get('id'), 'Customer id'))) })
      throw bad('Unknown view', 'unknown_view')
    }
    if (req.method !== 'POST') throw new Fail(405, 'Method not allowed')
    let body: any
    try { body = await req.json() } catch { throw bad('Invalid JSON body', 'invalid_json') }
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw bad('Invalid JSON body', 'invalid_json')
    const action = text(body.action)
    const data = body.data && typeof body.data === 'object' && !Array.isArray(body.data) ? body.data : {}
    if (action === 'purge_customer') return json(req, { ok: true, ...(await purgeCustomer(admin, staff, data)) })
    if (action === 'clear_contacts') return json(req, { ok: true, ...(await clearContacts(admin, staff, data)) })
    if (action === 'invoice_correct') return json(req, { ok: true, ...(await invoiceCorrect(admin, staff, data)) })
    if (action === 'invoice_void') return json(req, { ok: true, ...(await invoiceVoid(admin, staff, data)) })
    if (action === 'invoice_restore') return json(req, { ok: true, ...(await invoiceRestore(admin, staff, data)) })
    if (action === 'invoice_delete') return json(req, { ok: true, ...(await invoiceDelete(admin, staff, data)) })
    throw bad('Unknown action', 'unknown_action')
  } catch (e) {
    return failure(req, e)
  }
})
